import React, { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Copy,
  Loader2,
  MonitorDown,
  RefreshCw,
  Smartphone,
  Wifi,
  X,
} from 'lucide-react';
import {
  PhotoSyncProgress,
  PhotoSyncSession,
  startReceiverPhotoSync,
  startSenderPhotoSync,
} from '../utils/webrtcPhotoSync';
import { listLocalRemarkPhotos } from '../utils/localRemarkPhotos';

interface PhotoSyncModalProps {
  open: boolean;
  onClose: () => void;
  ownerUid: string;
  projectFilter?: string;
  projectLabel?: string;
  missingPhotoIds: string[];
  initialMode?: 'receive' | 'send';
  initialCode?: string;
  onPhotoReceived: (rec: {
    ownerUid: string;
    photoId: string;
    dataUrl: string;
  }) => void;
}

export const PhotoSyncModal: React.FC<PhotoSyncModalProps> = ({
  open,
  onClose,
  ownerUid,
  projectFilter = '',
  projectLabel = 'Tous les chantiers',
  missingPhotoIds,
  initialMode,
  initialCode = '',
  onPhotoReceived,
}) => {
  const defaultMode = (): 'receive' | 'send' => {
    if (initialCode) return 'send';
    if (initialMode) return initialMode;
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      return 'send';
    }
    return 'receive';
  };

  const [mode, setMode] = useState<'receive' | 'send'>(defaultMode);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [roomCode, setRoomCode] = useState<string>('');
  const [inputCode, setInputCode] = useState<string>(initialCode);
  const [copied, setCopied] = useState(false);
  const [localPhotoCount, setLocalPhotoCount] = useState<number>(0);
  const [progress, setProgress] = useState<PhotoSyncProgress>({
    phase: 'idle',
    message: '',
    transferred: 0,
    total: 0,
  });

  const receiverSessionRef = useRef<PhotoSyncSession | null>(null);
  const senderCancelRef = useRef<(() => Promise<void>) | null>(null);
  const onPhotoReceivedRef = useRef(onPhotoReceived);
  onPhotoReceivedRef.current = onPhotoReceived;
  const missingIdsRef = useRef(missingPhotoIds);
  missingIdsRef.current = missingPhotoIds;

  const stopAll = useCallback(async () => {
    if (receiverSessionRef.current) {
      const s = receiverSessionRef.current;
      receiverSessionRef.current = null;
      await s.cancel();
    }
    if (senderCancelRef.current) {
      const c = senderCancelRef.current;
      senderCancelRef.current = null;
      await c();
    }
  }, []);

  const launchReceiver = useCallback(async () => {
    await stopAll();
    setRoomCode('');
    setQrDataUrl('');
    try {
      const session = await startReceiverPhotoSync({
        ownerUid,
        missingPhotoIds: missingIdsRef.current,
        projectFilter,
        onProgress: setProgress,
        onPhotoReceived: (rec) => onPhotoReceivedRef.current(rec),
      });
      receiverSessionRef.current = session;
      setRoomCode(session.code);
      const url = `${window.location.origin}${window.location.pathname}?bocPhotoSync=${session.code}`;
      const qr = await QRCode.toDataURL(url, {
        width: 220,
        margin: 1,
        color: { dark: '#0f172a', light: '#ffffff' },
      });
      setQrDataUrl(qr);
    } catch {
      // erreur déjà affichée via setProgress
    }
  }, [ownerUid, projectFilter, stopAll]);

  const handleStartSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    await stopAll();
    const res = await startSenderPhotoSync({
      ownerUid,
      rawCode: inputCode,
      onProgress: setProgress,
    });
    senderCancelRef.current = res.cancel;
  };

  useEffect(() => {
    if (!open) {
      void stopAll();
      setProgress({ phase: 'idle', message: '', transferred: 0, total: 0 });
      setRoomCode('');
      setQrDataUrl('');
      return;
    }
    const m = defaultMode();
    setMode(m);
    if (initialCode) setInputCode(initialCode.replace(/\D/g, '').slice(0, 6));
    void listLocalRemarkPhotos(ownerUid, projectFilter || undefined).then((list) =>
      setLocalPhotoCount(list.length)
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ownerUid, projectFilter, initialCode]);

  useEffect(() => {
    if (!open) return;
    if (mode === 'receive') {
      void launchReceiver();
    } else {
      void stopAll();
      setRoomCode('');
      setQrDataUrl('');
      setProgress({ phase: 'idle', message: '', transferred: 0, total: 0 });
    }
    return () => {
      void stopAll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode]);

  if (!open) return null;

  const formattedCode =
    roomCode.length === 6 ? `${roomCode.slice(0, 3)} ${roomCode.slice(3)}` : roomCode;

  const handleCopyCode = async () => {
    if (!roomCode) return;
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const pct =
    progress.total > 0
      ? Math.min(100, Math.round((progress.transferred / progress.total) * 100))
      : 0;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <ArrowRightLeft className="w-5 h-5 text-teal-700 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900">
                Transfert direct GSM → PC
              </h2>
              <p className="text-[11px] text-slate-500 truncate">
                {projectLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              void stopAll();
              onClose();
            }}
            className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sélecteur de mode */}
        <div className="px-5 pt-4">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 border border-slate-200">
            <button
              type="button"
              onClick={() => setMode('receive')}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                mode === 'receive'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <MonitorDown className="w-3.5 h-3.5" />
              Recevoir (PC)
            </button>
            <button
              type="button"
              onClick={() => setMode('send')}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                mode === 'send'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              Envoyer (GSM)
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {mode === 'receive' ? (
            <>
              <div className="rounded-xl border border-teal-200 bg-teal-50/70 px-3 py-2.5 text-xs text-teal-900 flex items-center justify-between gap-2">
                <span>
                  {missingPhotoIds.length > 0
                    ? `${missingPhotoIds.length} photo${missingPhotoIds.length > 1 ? 's' : ''} manquante${missingPhotoIds.length > 1 ? 's' : ''} sur ce PC`
                    : 'Toutes les photos connues sont déjà présentes sur ce PC'}
                </span>
                <Wifi className="w-4 h-4 text-teal-700 shrink-0" />
              </div>

              {(progress.phase === 'creating' || progress.phase === 'waiting') && (
                <div className="flex flex-col items-center gap-3 py-1">
                  {qrDataUrl ? (
                    <div className="p-2.5 rounded-2xl border border-slate-200 bg-white shadow-xs">
                      <img
                        src={qrDataUrl}
                        alt="QR code transfert photos"
                        className="w-44 h-44 block"
                      />
                    </div>
                  ) : (
                    <div className="w-44 h-44 rounded-2xl border border-slate-200 bg-slate-50 flex items-center justify-center">
                      <Loader2 className="w-7 h-7 text-teal-600 animate-spin" />
                    </div>
                  )}

                  {roomCode && (
                    <div className="flex flex-col items-center gap-1">
                      <span className="text-[11px] font-semibold text-slate-500">
                        Ou saisissez ce code dans B.O.C sur le GSM :
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-2xl font-extrabold tracking-widest text-slate-900 bg-slate-100 border border-slate-200 rounded-xl px-4 py-1.5 select-all">
                          {formattedCode}
                        </span>
                        <button
                          type="button"
                          onClick={handleCopyCode}
                          title="Copier le code"
                          className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer"
                        >
                          {copied ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                          ) : (
                            <Copy className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  <p className="text-[11px] text-slate-500 text-center">
                    Scannez le QR code ou ouvrez <strong>Remarques → Transférer</strong> sur le GSM.
                  </p>
                </div>
              )}

              {(progress.phase === 'connecting' || progress.phase === 'transferring') && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3 text-center">
                  <Loader2 className="w-6 h-6 text-teal-600 animate-spin mx-auto" />
                  <p className="text-xs font-bold text-slate-800">{progress.message}</p>
                  {progress.total > 0 && (
                    <div className="space-y-1">
                      <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                        <div
                          className="h-full bg-teal-600 transition-all duration-200"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <p className="text-[11px] font-mono text-slate-600">
                        {progress.transferred} / {progress.total} ({pct}%)
                      </p>
                    </div>
                  )}
                </div>
              )}

              {progress.phase === 'done' && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-center space-y-2">
                  <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
                  <p className="text-xs font-bold text-emerald-900">{progress.message}</p>
                  <p className="text-[11px] text-emerald-700">
                    Vous pouvez maintenant exporter le fichier Excel complet avec les miniatures photo.
                  </p>
                </div>
              )}

              {progress.phase === 'error' && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 space-y-2 text-center">
                  <AlertTriangle className="w-6 h-6 text-rose-600 mx-auto" />
                  <p className="text-xs font-bold text-rose-900">{progress.message}</p>
                  {progress.error && (
                    <p className="text-[11px] text-rose-700">{progress.error}</p>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void launchReceiver()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Nouveau code
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void stopAll();
                    onClose();
                  }}
                  className="px-4 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-xs font-bold text-white cursor-pointer"
                >
                  Fermer
                </button>
              </div>
            </>
          ) : (
            <form onSubmit={handleStartSend} className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-700 flex items-center justify-between gap-2">
                <span>
                  <strong>{localPhotoCount}</strong> photo{localPhotoCount > 1 ? 's' : ''} stockée{localPhotoCount > 1 ? 's' : ''} sur cet appareil
                </span>
                <Smartphone className="w-4 h-4 text-slate-500 shrink-0" />
              </div>

              {(progress.phase === 'idle' || progress.phase === 'error') && (
                <>
                  <label className="block space-y-1.5">
                    <span className="text-xs font-bold text-slate-800">
                      Code à 6 chiffres affiché sur le PC
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={7}
                      value={inputCode}
                      onChange={(e) =>
                        setInputCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                      placeholder="Ex. 482915"
                      className="w-full text-center font-mono text-2xl font-extrabold tracking-widest rounded-xl border border-slate-300 bg-white px-4 py-3 text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                  </label>
                  <p className="text-[11px] text-slate-500 text-center">
                    Les photos passent directement du GSM vers le PC (seules celles manquantes sur le PC sont envoyées).
                  </p>
                </>
              )}

              {(progress.phase === 'connecting' || progress.phase === 'transferring') && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3 text-center">
                  <Loader2 className="w-6 h-6 text-teal-600 animate-spin mx-auto" />
                  <p className="text-xs font-bold text-slate-800">{progress.message}</p>
                  {progress.total > 0 && (
                    <div className="space-y-1">
                      <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                        <div
                          className="h-full bg-teal-600 transition-all duration-200"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <p className="text-[11px] font-mono text-slate-600">
                        {progress.transferred} / {progress.total} ({pct}%)
                      </p>
                    </div>
                  )}
                </div>
              )}

              {progress.phase === 'done' && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-center space-y-2">
                  <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
                  <p className="text-xs font-bold text-emerald-900">{progress.message}</p>
                </div>
              )}

              {progress.phase === 'error' && progress.error && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800">
                  {progress.error}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    void stopAll();
                    onClose();
                  }}
                  className="px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Fermer
                </button>
                {(progress.phase === 'idle' || progress.phase === 'error') && (
                  <button
                    type="submit"
                    disabled={inputCode.replace(/\D/g, '').length !== 6}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-xs font-bold text-white cursor-pointer"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    Connecter et envoyer
                  </button>
                )}
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
