import {
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  listLocalRemarkPhotos,
  LocalRemarkPhotoRecord,
  saveLocalRemarkPhoto,
} from './localRemarkPhotos';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

const CHUNK_SIZE = 16 * 1024; // 16 KB (sûr sur Chrome, Safari iOS, Android WebView)

export interface PhotoSyncProgress {
  phase:
    | 'idle'
    | 'creating'
    | 'waiting'
    | 'connecting'
    | 'transferring'
    | 'done'
    | 'error';
  message: string;
  transferred: number;
  total: number;
  error?: string;
}

export interface PhotoSyncSession {
  code: string;
  cancel: () => Promise<void>;
}

interface DataChannelMsgNeedIds {
  type: 'need_ids';
  photoIds: string[];
  projectFilter: string;
}

interface DataChannelMsgManifest {
  type: 'manifest';
  total: number;
}

interface DataChannelMsgPhotoMeta {
  type: 'photo_meta';
  photoId: string;
  projectId: string;
  remarkId: string;
  stage: 'creation' | 'resolution';
  totalChunks: number;
}

interface DataChannelMsgPhotoChunk {
  type: 'photo_chunk';
  photoId: string;
  index: number;
  data: string;
}

interface DataChannelMsgDone {
  type: 'done';
  savedCount: number;
}

type SyncMessage =
  | DataChannelMsgNeedIds
  | DataChannelMsgManifest
  | DataChannelMsgPhotoMeta
  | DataChannelMsgPhotoChunk
  | DataChannelMsgDone;

export const generateSixDigitCode = (): string => {
  const arr = new Uint32Array(1);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
    return String(100000 + (arr[0] % 900000));
  }
  return String(Math.floor(100000 + Math.random() * 900000));
};

function waitForIceGathering(
  pc: RTCPeerConnection,
  timeoutMs = 4000
): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      pc.removeEventListener('icegatheringstatechange', onState);
      resolve();
    };
    const onState = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    const timer = window.setTimeout(finish, timeoutMs);
    pc.addEventListener('icegatheringstatechange', onState);
  });
}

function getRoomRef(ownerUid: string, code: string) {
  return doc(db, 'controllers', ownerUid, 'photoSyncRooms', code);
}

/**
 * Côté PC (Récepteur) : crée une salle éphémère 6 chiffres, attend l'offre du GSM,
 * ouvre le canal direct WebRTC, demande uniquement les photos manquantes sur le PC,
 * les enregistre dans IndexedDB et supprime la salle Firestore à la fin.
 */
export async function startReceiverPhotoSync(opts: {
  ownerUid: string;
  missingPhotoIds: string[];
  projectFilter?: string;
  onProgress: (p: PhotoSyncProgress) => void;
  onPhotoReceived: (rec: {
    ownerUid: string;
    photoId: string;
    dataUrl: string;
  }) => void;
}): Promise<PhotoSyncSession> {
  const { ownerUid, missingPhotoIds, projectFilter = '', onProgress, onPhotoReceived } = opts;
  const code = generateSixDigitCode();
  const roomRef = getRoomRef(ownerUid, code);

  let closed = false;
  let pc: RTCPeerConnection | null = null;
  let unsubRoom: (() => void) | null = null;
  let connectTimer: number | null = null;

  const cleanup = async (deleteRoom: boolean) => {
    if (closed) return;
    closed = true;
    if (connectTimer !== null) {
      window.clearTimeout(connectTimer);
      connectTimer = null;
    }
    if (unsubRoom) {
      unsubRoom();
      unsubRoom = null;
    }
    if (pc) {
      try {
        pc.close();
      } catch {
        // ignore
      }
      pc = null;
    }
    if (deleteRoom) {
      await deleteDoc(roomRef).catch(() => {});
    }
  };

  onProgress({
    phase: 'creating',
    message: 'Création du code de transfert sécurisé…',
    transferred: 0,
    total: 0,
  });

  try {
    await setDoc(roomRef, {
      ownerUid,
      code,
      status: 'waiting',
      offerSdp: '',
      answerSdp: '',
      projectFilter: projectFilter.slice(0, 128),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : 'Impossible de créer la session de transfert.';
    onProgress({
      phase: 'error',
      message: 'Erreur d’initialisation du transfert.',
      transferred: 0,
      total: 0,
      error: msg,
    });
    throw err;
  }

  onProgress({
    phase: 'waiting',
    message: 'En attente du scan QR code ou du code sur le GSM…',
    transferred: 0,
    total: 0,
  });

  let answerSent = false;
  let totalExpected = 0;
  let receivedCount = 0;
  const inflight = new Map<
    string,
    {
      meta: DataChannelMsgPhotoMeta;
      chunks: string[];
      got: number;
    }
  >();

  unsubRoom = onSnapshot(
    roomRef,
    async (snap) => {
      if (closed || !snap.exists()) return;
      const data = snap.data() as Record<string, unknown>;
      if (data.status === 'offer_ready' && !answerSent && typeof data.offerSdp === 'string' && data.offerSdp) {
        answerSent = true;
        onProgress({
          phase: 'connecting',
          message: 'GSM détecté — ouverture du canal direct…',
          transferred: 0,
          total: 0,
        });

        try {
          pc = new RTCPeerConnection(RTC_CONFIG);

          connectTimer = window.setTimeout(() => {
            if (!closed && receivedCount === 0 && totalExpected === 0) {
              onProgress({
                phase: 'error',
                message: 'La connexion directe a expiré.',
                transferred: 0,
                total: 0,
                error:
                  'Votre réseau bloque peut-être la liaison directe (pare-feu strict). Essayez avec les deux appareils sur le même Wi-Fi ou en partage de connexion 4G.',
              });
              void cleanup(true);
            }
          }, 15000);

          pc.oniceconnectionstatechange = () => {
            if (!pc || closed) return;
            if (pc.iceConnectionState === 'failed') {
              onProgress({
                phase: 'error',
                message: 'Connexion directe impossible sur ce réseau.',
                transferred: receivedCount,
                total: totalExpected,
                error:
                  'Essayez de connecter le PC et le GSM sur le même Wi-Fi ou via le partage de connexion du GSM.',
              });
              void cleanup(true);
            }
          };

          pc.ondatachannel = (ev) => {
            const dc = ev.channel;
            dc.onopen = () => {
              if (connectTimer !== null) {
                window.clearTimeout(connectTimer);
                connectTimer = null;
              }
              const ask: DataChannelMsgNeedIds = {
                type: 'need_ids',
                photoIds: missingPhotoIds,
                projectFilter,
              };
              dc.send(JSON.stringify(ask));
              onProgress({
                phase: 'transferring',
                message: 'Vérification des photos manquantes…',
                transferred: 0,
                total: 0,
              });
            };

            dc.onmessage = async (msgEv) => {
              if (closed) return;
              let msg: SyncMessage;
              try {
                msg = JSON.parse(String(msgEv.data)) as SyncMessage;
              } catch {
                return;
              }

              if (msg.type === 'manifest') {
                totalExpected = msg.total;
                if (msg.total === 0) {
                  dc.send(JSON.stringify({ type: 'done', savedCount: 0 } satisfies DataChannelMsgDone));
                  onProgress({
                    phase: 'done',
                    message: 'Déjà à jour ! Aucune nouvelle photo manquante à transférer.',
                    transferred: 0,
                    total: 0,
                  });
                  await updateDoc(roomRef, {
                    status: 'done',
                    updatedAt: serverTimestamp(),
                  }).catch(() => {});
                  window.setTimeout(() => void cleanup(true), 400);
                  return;
                }
                onProgress({
                  phase: 'transferring',
                  message: `Réception de ${msg.total} photo${msg.total > 1 ? 's' : ''} en direct…`,
                  transferred: 0,
                  total: msg.total,
                });
                return;
              }

              if (msg.type === 'photo_meta') {
                inflight.set(msg.photoId, {
                  meta: msg,
                  chunks: new Array(msg.totalChunks).fill(''),
                  got: 0,
                });
                return;
              }

              if (msg.type === 'photo_chunk') {
                const entry = inflight.get(msg.photoId);
                if (!entry) return;
                if (!entry.chunks[msg.index]) {
                  entry.chunks[msg.index] = msg.data;
                  entry.got += 1;
                }
                if (entry.got === entry.meta.totalChunks) {
                  const dataUrl = entry.chunks.join('');
                  inflight.delete(msg.photoId);
                  await saveLocalRemarkPhoto({
                    ownerUid,
                    photoId: entry.meta.photoId,
                    projectId: entry.meta.projectId,
                    remarkId: entry.meta.remarkId,
                    stage: entry.meta.stage,
                    dataUrl,
                  });
                  onPhotoReceived({
                    ownerUid,
                    photoId: entry.meta.photoId,
                    dataUrl,
                  });
                  receivedCount += 1;
                  onProgress({
                    phase: 'transferring',
                    message: `Réception : ${receivedCount} / ${totalExpected} photo${totalExpected > 1 ? 's' : ''}…`,
                    transferred: receivedCount,
                    total: totalExpected,
                  });
                  if (receivedCount >= totalExpected) {
                    dc.send(
                      JSON.stringify({
                        type: 'done',
                        savedCount: receivedCount,
                      } satisfies DataChannelMsgDone)
                    );
                    await updateDoc(roomRef, {
                      status: 'done',
                      updatedAt: serverTimestamp(),
                    }).catch(() => {});
                    onProgress({
                      phase: 'done',
                      message: `${receivedCount} photo${receivedCount > 1 ? 's' : ''} reçue${receivedCount > 1 ? 's' : ''} et prête${receivedCount > 1 ? 's' : ''} pour l’export Excel !`,
                      transferred: receivedCount,
                      total: totalExpected,
                    });
                    window.setTimeout(() => void cleanup(true), 400);
                  }
                }
              }
            };
          };

          const offerDesc = JSON.parse(data.offerSdp) as RTCSessionDescriptionInit;
          await pc.setRemoteDescription(offerDesc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await waitForIceGathering(pc, 4000);

          if (!closed && pc.localDescription) {
            await updateDoc(roomRef, {
              answerSdp: JSON.stringify(pc.localDescription),
              status: 'answer_ready',
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          const msg =
            err instanceof Error
              ? err.message
              : 'Impossible d’établir la connexion directe.';
          onProgress({
            phase: 'error',
            message: 'Échec de la connexion directe.',
            transferred: receivedCount,
            total: totalExpected,
            error: msg,
          });
          await cleanup(true);
        }
      }
    },
    (err) => {
      if (closed) return;
      onProgress({
        phase: 'error',
        message: 'Erreur de synchronisation.',
        transferred: 0,
        total: 0,
        error: err.message,
      });
    }
  );

  return {
    code,
    cancel: () => cleanup(true),
  };
}

/**
 * Côté GSM (Émetteur) : lit la salle créée par le PC via son code 6 chiffres,
 * envoie son offre WebRTC, ouvre le DataChannel direct, et diffuse uniquement
 * les photos locales demandées par le PC (aucune photo ne passe par Firestore).
 */
export async function startSenderPhotoSync(opts: {
  ownerUid: string;
  rawCode: string;
  onProgress: (p: PhotoSyncProgress) => void;
}): Promise<{ cancel: () => Promise<void> }> {
  const { ownerUid, rawCode, onProgress } = opts;
  const code = rawCode.replace(/\D/g, '').slice(0, 6);
  if (code.length !== 6) {
    const errMsg = 'Veuillez saisir un code à 6 chiffres valide.';
    onProgress({
      phase: 'error',
      message: errMsg,
      transferred: 0,
      total: 0,
      error: errMsg,
    });
    return { cancel: async () => {} };
  }

  const roomRef = getRoomRef(ownerUid, code);
  let closed = false;
  let pc: RTCPeerConnection | null = null;
  let unsubRoom: (() => void) | null = null;
  let connectTimer: number | null = null;

  const cleanup = async () => {
    if (closed) return;
    closed = true;
    if (connectTimer !== null) {
      window.clearTimeout(connectTimer);
      connectTimer = null;
    }
    if (unsubRoom) {
      unsubRoom();
      unsubRoom = null;
    }
    if (pc) {
      try {
        pc.close();
      } catch {
        // ignore
      }
      pc = null;
    }
  };

  onProgress({
    phase: 'connecting',
    message: 'Recherche du PC avec ce code…',
    transferred: 0,
    total: 0,
  });

  const snap = await getDoc(roomRef).catch(() => null);
  if (!snap || !snap.exists()) {
    const errMsg =
      'Code introuvable ou expiré. Vérifiez que la fenêtre « Recevoir du GSM » est bien ouverte sur le PC.';
    onProgress({
      phase: 'error',
      message: 'Code introuvable',
      transferred: 0,
      total: 0,
      error: errMsg,
    });
    return { cancel: async () => {} };
  }

  const roomData = snap.data() as Record<string, unknown>;
  if (roomData.status !== 'waiting') {
    const errMsg =
      'Ce code est déjà utilisé. Générez un nouveau code sur le PC.';
    onProgress({
      phase: 'error',
      message: 'Code déjà utilisé',
      transferred: 0,
      total: 0,
      error: errMsg,
    });
    return { cancel: async () => {} };
  }

  try {
    pc = new RTCPeerConnection(RTC_CONFIG);
    const dc = pc.createDataChannel('boc-photos', { ordered: true });
    dc.bufferedAmountLowThreshold = 64 * 1024;

    const waitBufferLow = async () => {
      while (dc.bufferedAmount > 256 * 1024 && dc.readyState === 'open' && !closed) {
        await new Promise<void>((resolve) => {
          const onLow = () => {
            dc.removeEventListener('bufferedamountlow', onLow);
            window.clearTimeout(t);
            resolve();
          };
          const t = window.setTimeout(() => {
            dc.removeEventListener('bufferedamountlow', onLow);
            resolve();
          }, 150);
          dc.addEventListener('bufferedamountlow', onLow);
        });
      }
    };

    connectTimer = window.setTimeout(() => {
      if (!closed && dc.readyState !== 'open') {
        onProgress({
          phase: 'error',
          message: 'La connexion directe avec le PC a expiré.',
          transferred: 0,
          total: 0,
          error:
            'Votre réseau bloque peut-être la liaison directe (pare-feu strict). Connectez le PC et le GSM sur le même Wi-Fi ou partage 4G.',
        });
        void cleanup();
      }
    }, 15000);

    let sentCount = 0;
    let totalToSend = 0;

    dc.onopen = () => {
      if (connectTimer !== null) {
        window.clearTimeout(connectTimer);
        connectTimer = null;
      }
      onProgress({
        phase: 'transferring',
        message: 'Canal direct ouvert — préparation des photos…',
        transferred: 0,
        total: 0,
      });
    };

    dc.onmessage = async (ev) => {
      if (closed) return;
      let msg: SyncMessage;
      try {
        msg = JSON.parse(String(ev.data)) as SyncMessage;
      } catch {
        return;
      }

      if (msg.type === 'need_ids') {
        const localPhotos = await listLocalRemarkPhotos(
          ownerUid,
          msg.projectFilter || undefined
        );
        const wanted = new Set(msg.photoIds);
        const toSend: LocalRemarkPhotoRecord[] =
          wanted.size > 0
            ? localPhotos.filter((p) => wanted.has(p.photoId))
            : [];
        totalToSend = toSend.length;
        dc.send(
          JSON.stringify({
            type: 'manifest',
            total: totalToSend,
          } satisfies DataChannelMsgManifest)
        );
        if (totalToSend === 0) {
          onProgress({
            phase: 'done',
            message: 'Le PC possède déjà toutes les photos de ce téléphone.',
            transferred: 0,
            total: 0,
          });
          return;
        }
        onProgress({
          phase: 'transferring',
          message: `Envoi de ${totalToSend} photo${totalToSend > 1 ? 's' : ''} vers le PC…`,
          transferred: 0,
          total: totalToSend,
        });

        for (const rec of toSend) {
          if (closed || dc.readyState !== 'open') break;
          const totalChunks = Math.max(1, Math.ceil(rec.dataUrl.length / CHUNK_SIZE));
          dc.send(
            JSON.stringify({
              type: 'photo_meta',
              photoId: rec.photoId,
              projectId: rec.projectId,
              remarkId: rec.remarkId,
              stage: rec.stage,
              totalChunks,
            } satisfies DataChannelMsgPhotoMeta)
          );
          for (let i = 0; i < totalChunks; i += 1) {
            if (closed || dc.readyState !== 'open') break;
            const slice = rec.dataUrl.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
            dc.send(
              JSON.stringify({
                type: 'photo_chunk',
                photoId: rec.photoId,
                index: i,
                data: slice,
              } satisfies DataChannelMsgPhotoChunk)
            );
            if (i % 4 === 0) await waitBufferLow();
          }
          sentCount += 1;
          onProgress({
            phase: 'transferring',
            message: `Envoi : ${sentCount} / ${totalToSend} photo${totalToSend > 1 ? 's' : ''}…`,
            transferred: sentCount,
            total: totalToSend,
          });
        }
        return;
      }

      if (msg.type === 'done') {
        onProgress({
          phase: 'done',
          message:
            msg.savedCount > 0
              ? `${msg.savedCount} photo${msg.savedCount > 1 ? 's' : ''} transférée${msg.savedCount > 1 ? 's' : ''} sur le PC !`
              : 'Aucune nouvelle photo manquante à transférer.',
          transferred: msg.savedCount,
          total: msg.savedCount,
        });
        window.setTimeout(() => void cleanup(), 350);
      }
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await waitForIceGathering(pc, 4000);

    if (!pc.localDescription) {
      throw new Error('Impossible de générer l’offre WebRTC.');
    }

    await updateDoc(roomRef, {
      offerSdp: JSON.stringify(pc.localDescription),
      status: 'offer_ready',
      updatedAt: serverTimestamp(),
    });

    onProgress({
      phase: 'connecting',
      message: 'Connexion directe au PC en cours…',
      transferred: 0,
      total: 0,
    });

    let answerApplied = false;
    unsubRoom = onSnapshot(roomRef, async (s) => {
      if (closed || !s.exists() || !pc) return;
      const d = s.data() as Record<string, unknown>;
      if (d.status === 'answer_ready' && !answerApplied && typeof d.answerSdp === 'string' && d.answerSdp) {
        answerApplied = true;
        try {
          const answerDesc = JSON.parse(d.answerSdp) as RTCSessionDescriptionInit;
          await pc.setRemoteDescription(answerDesc);
        } catch {
          // ignore
        }
      }
    });
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : 'Impossible de se connecter au PC.';
    onProgress({
      phase: 'error',
      message: 'Échec de l’envoi.',
      transferred: 0,
      total: 0,
      error: msg,
    });
    await cleanup();
  }

  return { cancel: cleanup };
}
