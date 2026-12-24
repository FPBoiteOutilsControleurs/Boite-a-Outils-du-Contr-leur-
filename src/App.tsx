import React, { useEffect, useRef, useState } from 'react';
import {
  Calendar,
  CheckSquare,
  ClipboardList,
  FolderKanban,
  GanttChartSquare,
  LayoutGrid,
  Menu,
  NotebookPen,
  Settings,
} from 'lucide-react';
import {
  onAuthStateChanged,
  sendEmailVerification,
  signOut,
  User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';
import {
  INITIAL_CALENDAR_ENTRIES,
  INITIAL_NOTEBOOKS,
  INITIAL_PROJECTS,
  INITIAL_TODOS,
  POSTIT_COLOR_PALETTE,
  PROJECT_COLOR_PALETTE,
} from './data/initialData';
import {
  AccessControlEntry,
  AccessRole,
  CalendarEntry,
  ControllerProfile,
  JdtChantierStatus,
  JdtEntry,
  JdtOuvrierRow,
  JdtSignatureMethod,
  JdtSpecialType,
  JdtStandbyPeriod,
  JdtStatus,
  ModuleTab,
  NotebookItem,
  PcBudgetKind,
  PcBudgetLine,
  PcCarnetState,
  PcCarnetStateType,
  PcDelayEvent,
  PcDelayEventKind,
  PcDelayUnit,
  PcDossierMeta,
  PcEaStatement,
  PcEaStatus,
  PcMeasurement,
  PcTroncon,
  Project,
  ConductorGrant,
  SiteRemark,
  SiteRemarkActorRole,
  TodoItem,
} from './types';
import {
  computeAllowedApps,
  isAccessEntryAdmin,
  isAccessEntryAuthorized,
  isRootAdminEmail,
  isValidControllerUid,
  normalizeAccessEmail,
  ROOT_ADMIN_CONFIGS,
} from './utils/accessControl';
import { LoginGate } from './components/LoginGate';
import { Sidebar } from './components/Sidebar';
import { OverviewView } from './components/OverviewView';
import {
  JdtWorkspaceView,
  JdtWorkspaceViewMode,
} from './components/JdtWorkspaceView';
import {
  PcWorkspaceMode,
  PcWorkspaceSubTab,
  ProjectControlerWorkspaceView,
} from './components/ProjectControlerWorkspaceView';
import { PlanningView } from './components/PlanningView';
import { TodoView } from './components/TodoView';
import { CalendarView } from './components/CalendarView';
import { NotesView } from './components/NotesView';
import { AppsConnectorView } from './components/AppsConnectorView';
import { LiveAppEmbedView } from './components/LiveAppEmbedView';
import { RemarksWorkspaceView } from './components/RemarksWorkspaceView';
import { ConductorPortalView } from './components/ConductorPortalView';
import { ConductorAccessModal } from './components/ConductorAccessModal';
import {
  buildConductorGrantDocId,
  normalizeEmailLower,
  todayIsoLocal,
} from './utils/siteRemarks';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { useLocalAutoBackup } from './hooks/useLocalAutoBackup';
import {
  deleteLocalRemarkPhoto,
  getLocalRemarkPhoto,
  saveLocalRemarkPhoto,
} from './utils/localRemarkPhotos';
import {
  extractJsonFileVersionIso,
  recordJsonVersion,
} from './utils/jsonVersionTracker';
import {
  computeProjectControlerDelais,
  PcDelaisInput,
} from './utils/walloonHolidays';
import {
  computeProjectDelaySummary,
  prependPriorityHeaderLine,
  reconcileProjectPriorityCascade,
  sanitizeFirestoreId,
} from './utils/unifiedSync';
import { addDaysIsoLocal, normalizeTimeStr } from './utils/jdtHelpers';
import type { BocArchiveBundleV2 } from './utils/pcArchiveExport';

const LEGACY_BROKEN_PROJECT_CONTROLER_URL =
  'https://doudoufab.github.io/Project-Controler-Fabien.PIRQUIN/';

const PERMANENT_URLS = {
  jtd: 'https://doudoufab.github.io/JTD/',
  inasep: 'https://doudoufab.github.io/Project-Controler-V2/',
  sitesnap: 'https://doudoufab.github.io/Appli-Photo/',
};

const TAB_LABELS: Record<ModuleTab, string> = {
  overview: 'Accueil',
  jdt: 'Mes JDT',
  'project-controler': 'Les Chantiers',
  remarques: 'Remarques de chantier',
  planning: 'Planning (Gantt)',
  todo: 'To-Do Liste',
  calendar: 'Calendrier',
  notes: 'Prise de notes',
  connector: 'Paramètres',
};

const safeDateStr = (val: unknown, fallback: string): string => {
  if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val)) {
    return val;
  }
  return fallback;
};

const toLocalIso = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const addDaysFromToday = (days: number): string => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + Math.round(days));
  return toLocalIso(d);
};

const safeHexColor = (val: unknown, fallback: string): string => {
  if (typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val)) {
    return val;
  }
  return fallback;
};

const sliceCodepoints = (val: unknown, max: number): string => {
  const str = typeof val === 'string' ? val : String(val ?? '');
  return Array.from(str).slice(0, max).join('');
};

const finiteNum = (val: unknown, fallback = 0): number => {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
};

const dedupeDocId = (
  used: Set<string>,
  rawId: string,
  prefix: string
): string => {
  const base = sanitizeFirestoreId(rawId, prefix);
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate)) {
    const tag = `-${suffix}`;
    candidate = `${base.slice(0, 128 - tag.length)}${tag}`;
    suffix += 1;
  }
  used.add(candidate);
  return candidate;
};

const ALLOWED_PC_BUDGET_KEYS = new Set([
  'ownerUid',
  'projectId',
  'kind',
  'poste',
  'libelle',
  'unite',
  'qtePrevue',
  'pu',
  'qteRealisee',
  'sortOrder',
  'ref',
  'code',
  'remarques',
  'avenantType',
  'createdAt',
  'updatedAt',
]);

const ALLOWED_PC_TRONCON_KEYS = new Set([
  'ownerUid',
  'projectId',
  'ref',
  'ordreEncodage',
  'de',
  'a',
  'long',
  'p_amo',
  'p_ava',
  'sf',
  'fond',
  'rev',
  'epExist',
  'natureTuyau',
  'dn',
  'diamExt',
  'milieu',
  'remblaiType',
  'chauxPourcent',
  'd9000Type',
  'fait',
  'lt_force',
  'insp_porter',
  'insp_qte',
  'cet_porter',
  'cet_qte',
  'cet_porteeA',
  'hasRocheux',
  'rocheuxL',
  'rocheuxP',
  'hasCompact',
  'compactL',
  'compactP',
  'hasRemplacement',
  'remplacementL',
  'remplacementP',
  'hasBlindage',
  'blindageL',
  'blindageP',
  'avecEnrobage',
  'cvAmoDint',
  'cvAmoH',
  'cvAvaDint',
  'cvAvaH',
  'createdAt',
  'updatedAt',
]);

const ALLOWED_PC_CARNET_KEYS = new Set([
  'ownerUid',
  'projectId',
  'stateType',
  'key',
  'posteId',
  'libelle',
  'unite',
  'formuleTxt',
  'quantite',
  'qteSnapshot',
  'valNum',
  'valNum2',
  'porteeA',
  'coche',
  'deverrouille',
  'ignored',
  'posteIdSnapshot',
  'annotation',
  'formuleSupplement',
  'textValue',
  'layerKey',
  'lExpr',
  'wExpr',
  'eExpr',
  'l',
  'w',
  'e',
  'sortOrder',
  'createdAt',
  'updatedAt',
]);

const ALLOWED_PC_EA_KEYS = new Set([
  'ownerUid',
  'projectId',
  'numero',
  'indice',
  'date',
  'montant',
  'statut',
  'note',
  'createdAt',
  'updatedAt',
]);

const ALLOWED_PC_DELAY_KEYS = new Set([
  'ownerUid',
  'projectId',
  'kind',
  'startDate',
  'endDate',
  'durationDays',
  'unite',
  'motif',
  'observation',
  'createdAt',
  'updatedAt',
]);

const ALLOWED_PC_DOSSIER_KEYS = new Set([
  'ownerUid',
  'projectId',
  'entrepriseNom',
  'entrepriseAdresse',
  'adresseChantier',
  'preposeSurveillance',
  'horaireDebut',
  'horaireFin',
  'osDate',
  'baseDelai',
  'uniteDelai',
  'dateMes',
  'tvaRate',
  'notesAdmin',
  'references',
  'pseudo',
  'mo',
  'auteur',
  'controleur',
  'jdtStatus',
  'standbySince',
  'closedAt',
  'mesDuree',
  'mesUnite',
  'finCalendrier',
  'compteurTroncons',
  'ordreTroncons',
  'standbyPeriods',
  'createdAt',
  'updatedAt',
]);

const isExistingDocUpdateCompatible = (
  data: Record<string, unknown> | undefined,
  uid: string,
  projectId: string,
  allowedKeys: Set<string>
): boolean => {
  if (!data) return false;
  if (data.ownerUid !== uid || data.projectId !== projectId) return false;
  const createdAt = data.createdAt as
    | { seconds?: unknown; toDate?: unknown }
    | undefined;
  const hasValidCreatedAt =
    typeof createdAt?.seconds === 'number' ||
    typeof createdAt?.toDate === 'function';
  if (!hasValidCreatedAt) return false;
  return Object.keys(data).every((k) => allowedKeys.has(k));
};

type SplitBatchOp =
  | ((b: ReturnType<typeof writeBatch>) => void)
  | {
      id?: string;
      write: (b: ReturnType<typeof writeBatch>) => void;
      recover?: () => Promise<void>;
      debugPayload?: () => unknown;
    };

const getFirestoreErrCode = (err: unknown): string =>
  err && typeof err === 'object' && 'code' in err
    ? String((err as { code?: unknown }).code || '')
    : '';

const commitSplitBatchActions = async (
  updateOps: SplitBatchOp[],
  createOps: SplitBatchOp[],
  preDeleteOps: SplitBatchOp[] = [],
  opts?: {
    continueOnSingleError?: boolean;
    label?: string;
    updateChunkSize?: number;
    createChunkSize?: number;
    onFailedId?: (id: string) => void;
    onPermissionDeniedDiag?: (id: string) => Promise<unknown>;
  }
): Promise<number> => {
  let failedSingles = 0;
  let loggedPermDiag = false;
  const toFn = (op: SplitBatchOp) =>
    typeof op === 'function' ? op : op.write;
  const runBatchList = async (
    ops: SplitBatchOp[],
    chunkSize: number,
    waveSize: number
  ) => {
    const chunks: SplitBatchOp[][] = [];
    for (let i = 0; i < ops.length; i += chunkSize) {
      chunks.push(ops.slice(i, i + chunkSize));
    }
    let abortedPermissionDenied = false;
    let totalSucceeded = 0;
    let totalPermDenied = 0;

    for (let w = 0; w < chunks.length; w += waveSize) {
      if (abortedPermissionDenied) {
        chunks.slice(w, w + waveSize).forEach((skippedChunk) => {
          skippedChunk.forEach((op) => {
            failedSingles += 1;
            if (typeof op !== 'function' && op.id) opts?.onFailedId?.(op.id);
          });
        });
        continue;
      }

      await Promise.all(
        chunks.slice(w, w + waveSize).map(async (chunk) => {
          if (abortedPermissionDenied) {
            chunk.forEach((op) => {
              failedSingles += 1;
              if (typeof op !== 'function' && op.id) opts?.onFailedId?.(op.id);
            });
            return;
          }
          const b = writeBatch(db);
          chunk.forEach((op) => toFn(op)(b));
          try {
            await b.commit();
            totalSucceeded += chunk.length;
          } catch (batchErr) {
            console.warn(
              `[B.O.C] Lot ${opts?.label || 'batch'} (${chunk.length} ops) rejeté, récupération doc par doc :`,
              batchErr
            );
            for (let i = 0; i < chunk.length; i += 1) {
              const op = chunk[i];
              const opId = typeof op === 'function' ? undefined : op.id;
              if (abortedPermissionDenied) {
                failedSingles += 1;
                if (opId) opts?.onFailedId?.(opId);
                continue;
              }
              try {
                const sb = writeBatch(db);
                toFn(op)(sb);
                await sb.commit();
                totalSucceeded += 1;
              } catch (singleErr) {
                if (typeof op !== 'function' && op.recover) {
                  try {
                    await op.recover();
                    totalSucceeded += 1;
                    continue;
                  } catch (recoverErr) {
                    singleErr = recoverErr;
                  }
                }
                failedSingles += 1;
                if (opId) opts?.onFailedId?.(opId);
                const code = getFirestoreErrCode(singleErr);
                if (code === 'permission-denied') {
                  totalPermDenied += 1;
                  if (!loggedPermDiag && opId && opts?.onPermissionDeniedDiag) {
                    loggedPermDiag = true;
                    try {
                      const diag = await opts.onPermissionDeniedDiag(opId);
                      console.error(
                        `[B.O.C] Diagnostic permission (${opts?.label || 'batch'} · ${opId}) :`,
                        diag
                      );
                    } catch {
                      // ignore diagnostic fetch errors
                    }
                  }
                }
                if (!opts?.continueOnSingleError) {
                  throw singleErr;
                }
                console.error(
                  `[B.O.C] Document ignoré (${opts?.label || 'batch'}${opId ? ` · ${opId}` : ''}) :`,
                  singleErr,
                  typeof op !== 'function' && op.debugPayload ? op.debugPayload() : undefined
                );
                if (totalSucceeded === 0 && totalPermDenied >= 4) {
                  abortedPermissionDenied = true;
                }
              }
            }
          }
        })
      );
    }
  };

  if (preDeleteOps.length > 0) await runBatchList(preDeleteOps, 100, 1);
  if (updateOps.length > 0) {
    const uSize = Math.max(1, opts?.updateChunkSize ?? 1);
    await runBatchList(updateOps, uSize, uSize === 1 ? 8 : 2);
  }
  if (createOps.length > 0) {
    const cSize = Math.max(1, opts?.createChunkSize ?? 1);
    await runBatchList(createOps, cSize, cSize === 1 ? 8 : 2);
  }
  return failedSingles;
};

const commitDeleteRefsWithFallback = async (
  refs: Array<ReturnType<typeof doc>>,
  continueOnSingleError = false
): Promise<number> => {
  let failedDeletes = 0;
  for (let i = 0; i < refs.length; i += 400) {
    const chunk = refs.slice(i, i + 400);
    const b = writeBatch(db);
    chunk.forEach((ref) => b.delete(ref));
    try {
      await b.commit();
    } catch {
      for (const ref of chunk) {
        try {
          await deleteDoc(ref);
        } catch (err) {
          failedDeletes += 1;
          if (!continueOnSingleError) throw err;
          console.error('[B.O.C] Suppression document ignorée :', ref.path, err);
        }
      }
    }
  }
  return failedDeletes;
};

const VALID_JDT_SPECIAL_TYPES: readonly JdtSpecialType[] = [
  'normal',
  'intemperie',
  'conge',
  'statage',
  'ferie',
];

const VALID_JDT_STATUSES: readonly JdtStatus[] = [
  'draft',
  'completed',
  'signed',
];

const normalizeJdtSigMethod = (val: unknown): JdtSignatureMethod | '' =>
  val === 'internal-sha256' || val === 'eid-pdf' ? val : '';

const isFirestorePermissionError = (err: unknown): boolean => {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: string }).code)
      : '';
  const msg = err instanceof Error ? err.message : String(err);
  return (
    code === 'permission-denied' ||
    msg.includes('Missing or insufficient permissions')
  );
};

const mergeAtmoIntoMeteo = (meteo: string, atmo: string[]): string => {
  const parts: string[] = [];
  const seen = new Set<string>();
  const push = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    parts.push(clean);
  };
  atmo.forEach(push);
  String(meteo || '')
    .split(',')
    .forEach(push);
  return sliceCodepoints(parts.join(', '), 200);
};

const serializeOuvriersSummaryFallback = (
  rows: JdtOuvrierRow[]
): { ouvriersCount: number; ouvriersSummary: string } => {
  const cleaned = rows.slice(0, 15).map((r) => ({
    firme: sliceCodepoints(String(r.firme || '').trim(), 120),
    metier: sliceCodepoints(String(r.metier || '').trim(), 120),
    nbre: Math.max(0, Math.min(5000, Math.round(Number(r.nbre) || 0))),
  }));
  const ouvriersCount = Math.min(
    5000,
    cleaned.reduce((sum, r) => sum + r.nbre, 0)
  );
  const ouvriersSummary = sliceCodepoints(
    cleaned
      .map((r) => `${r.firme || 'Entreprise'} : ${r.metier || 'Équipe'} (${r.nbre})`)
      .join('\n'),
    1000
  );
  return { ouvriersCount, ouvriersSummary };
};

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [accessChecked, setAccessChecked] = useState(false);
  const [ownAccessEntry, setOwnAccessEntry] = useState<AccessControlEntry | null>(
    null
  );
  const [accessEntries, setAccessEntries] = useState<AccessControlEntry[]>([]);
  const [controller, setController] = useState<ControllerProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyFeedback, setVerifyFeedback] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [projects, setProjects] = useState<Project[]>([]);
  const [todos, setTodos] = useState<TodoItem[]>([]);
  const [calendarEntries, setCalendarEntries] = useState<CalendarEntry[]>([]);
  const [notebooks, setNotebooks] = useState<NotebookItem[]>([]);
  const [pcDossiers, setPcDossiers] = useState<PcDossierMeta[]>([]);
  const [pcBudgetLines, setPcBudgetLines] = useState<PcBudgetLine[]>([]);
  const [pcTroncons, setPcTroncons] = useState<PcTroncon[]>([]);
  const [pcCarnetStates, setPcCarnetStates] = useState<PcCarnetState[]>([]);
  const [pcMeasurements, setPcMeasurements] = useState<PcMeasurement[]>([]);
  const [pcEaStatements, setPcEaStatements] = useState<PcEaStatement[]>([]);
  const [pcDelayEvents, setPcDelayEvents] = useState<PcDelayEvent[]>([]);
  const [jdtEntries, setJdtEntries] = useState<JdtEntry[]>([]);
  const [siteRemarks, setSiteRemarks] = useState<SiteRemark[]>([]);
  const [conductorGrants, setConductorGrants] = useState<ConductorGrant[]>([]);
  const [incomingConductorGrants, setIncomingConductorGrants] = useState<
    ConductorGrant[]
  >([]);
  const [incomingGrantsChecked, setIncomingGrantsChecked] = useState(false);
  const [jdtConductorModalOpen, setJdtConductorModalOpen] = useState(false);
  const [jdtConductorModalProjectId, setJdtConductorModalProjectId] =
    useState<string>('');

  const [photoSyncCode, setPhotoSyncCode] = useState<string>(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      const raw = (sp.get('bocPhotoSync') || '').replace(/\D/g, '').slice(0, 6);
      if (raw.length === 6) {
        sp.delete('bocPhotoSync');
        const nextSearch = sp.toString();
        const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
        window.history.replaceState({}, '', nextUrl);
        return raw;
      }
    } catch {
      // ignore
    }
    return '';
  });
  const [activeTab, setActiveTab] = useState<ModuleTab>(() =>
    photoSyncCode ? 'remarques' : 'overview'
  );
  const [pcViewMode, setPcViewMode] = useState<PcWorkspaceMode>('cards');
  const [jdtViewMode, setJdtViewMode] = useState<JdtWorkspaceViewMode>('cards');
  const [pcFocusProjectId, setPcFocusProjectId] = useState<string | null>(null);
  const [pcInitialSubTab, setPcInitialSubTab] =
    useState<PcWorkspaceSubTab>('delais');
  const [liveAppId, setLiveAppId] = useState<'jtd' | 'inasep' | 'sitesnap' | null>(
    null
  );
  const [selectedProjectId, setSelectedProjectId] = useState<string>('all');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const syncPayloadRef = useRef<(raw: unknown) => Promise<void>>(async () => {});
  const syncLockRef = useRef<Promise<void>>(Promise.resolve());
  const liveIframeRef = useRef<HTMLIFrameElement | null>(null);
  const latestMetaByProjRef = useRef<Map<string, PcDossierMeta>>(new Map());
  const remarkPhotoCacheRef = useRef<Map<string, string | null>>(new Map());
  const cleanedExpiredTodoIdsRef = useRef<Set<string>>(new Set());
  const activeAuthUidRef = useRef<string | null>(null);
  const jdtDiagProbeDoneRef = useRef(false);

  const userEmailNormalized = normalizeAccessEmail(user?.email);
  const isAuthorizedUser = Boolean(
    user &&
      user.emailVerified &&
      accessChecked &&
      isAccessEntryAuthorized(ownAccessEntry, userEmailNormalized)
  );
  const isAdminUser = Boolean(
    user &&
      user.emailVerified &&
      accessChecked &&
      isAccessEntryAdmin(ownAccessEntry, userEmailNormalized)
  );
  const workspaceUid =
    user &&
    ownAccessEntry?.linkedOwnerUid &&
    isValidControllerUid(ownAccessEntry.linkedOwnerUid)
      ? ownAccessEntry.linkedOwnerUid.trim()
      : user?.uid ?? '';
  const allowedApps = computeAllowedApps(ownAccessEntry, userEmailNormalized);
  const allowedAppsCount =
    Number(allowedApps.jtd) +
    Number(allowedApps.inasep) +
    Number(allowedApps.sitesnap);

  const showNotice = (msg: string, durationMs = 3500) => {
    setNotice(msg);
    setTimeout(() => {
      setNotice((curr) => (curr === msg ? null : curr));
    }, durationMs);
  };

  const buildBackupJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      controller,
      projects,
      todos,
      calendarEntries,
      notebooks,
      pcDossiers,
      pcBudgetLines,
      pcTroncons,
      pcCarnetStates,
      pcMeasurements,
      pcEaStatements,
      pcDelayEvents,
      jdtEntries,
    };
    return JSON.stringify(payload, null, 2);
  };

  const getBackupFileName = (useFixedFileName: boolean) => {
    if (useFixedFileName) {
      return 'boc_sauvegarde.json';
    }
    const datePart = toLocalIso(new Date());
    const rawSlug = (controller?.displayName || controller?.email || 'controleur')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32);
    return `boc_${rawSlug || 'controleur'}_${datePart}.json`;
  };

  const handleExportBackup = () => {
    if (!controller) return;
    const json = buildBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const fileName = getBackupFileName(false);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    recordJsonVersion('export', { uid: controller.uid, fileName });
    showNotice('Sauvegarde JSON téléchargée.');
  };

  const dataSignature = JSON.stringify({
    controller,
    projects,
    todos,
    calendarEntries,
    notebooks,
    pcDossiers,
    pcBudgetLines,
    pcTroncons,
    pcCarnetStates,
    pcMeasurements,
    pcEaStatements,
    pcDelayEvents,
    jdtEntries,
  });

  const localBackup = useLocalAutoBackup({
    uid: workspaceUid || user?.uid || null,
    isReady: Boolean(authReady && user && controller && !loadingProfile),
    buildBackupJson,
    getBackupFileName,
    dataSignature,
    onFallbackDownload: handleExportBackup,
    onNotify: showNotice,
  });

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);

      if (!nextUser) {
        activeAuthUidRef.current = null;
        setAccessChecked(false);
        setOwnAccessEntry(null);
        setAccessEntries([]);
        setController(null);
        setProjects([]);
        setTodos([]);
        setCalendarEntries([]);
        setNotebooks([]);
        setPcDossiers([]);
        setPcBudgetLines([]);
        setPcTroncons([]);
        setPcCarnetStates([]);
        setPcMeasurements([]);
        setPcEaStatements([]);
        setPcDelayEvents([]);
        setJdtEntries([]);
        setSiteRemarks([]);
        setConductorGrants([]);
        setIncomingConductorGrants([]);
        setIncomingGrantsChecked(false);
        setLiveAppId(null);
        setActiveTab('overview');
        return;
      }

      const isSameUid = activeAuthUidRef.current === nextUser.uid;
      activeAuthUidRef.current = nextUser.uid;
      if (!isSameUid) {
        setLoadingProfile(true);
        setProfileError(null);
        setAccessChecked(false);
      }
      const authUid = nextUser.uid;
      const normalizedEmail = normalizeAccessEmail(nextUser.email);
      const isRoot = isRootAdminEmail(normalizedEmail);

      if (!nextUser.emailVerified) {
        setOwnAccessEntry(null);
        setAccessEntries([]);
        setController(null);
        setAccessChecked(false);
        setLoadingProfile(false);
        return;
      }

      try {
        let fetchedEntry: AccessControlEntry | null = null;
        if (normalizedEmail) {
          try {
            const accessSnap = await getDoc(
              doc(db, 'accessControl', normalizedEmail)
            );
            if (accessSnap.exists()) {
              const ad = accessSnap.data();
              fetchedEntry = {
                email: ad.email || normalizedEmail,
                displayName: ad.displayName || normalizedEmail,
                role: isRoot ? 'admin' : 'controller',
                enabled: Boolean(ad.enabled),
                allowJtd: ad.allowJtd !== false,
                allowInasep: ad.allowInasep !== false,
                allowSitesnap: ad.allowSitesnap !== false,
                allowRemarques: ad.allowRemarques !== false,
                allowSuiteprog: ad.allowSuiteprog !== false,
                allowPlanning: ad.allowPlanning !== false,
                allowTodo: ad.allowTodo !== false,
                allowCalendar: ad.allowCalendar !== false,
                allowNotes: ad.allowNotes !== false,
                linkedToEmail:
                  typeof ad.linkedToEmail === 'string'
                    ? normalizeAccessEmail(ad.linkedToEmail)
                    : '',
                linkedOwnerUid:
                  typeof ad.linkedOwnerUid === 'string'
                    ? ad.linkedOwnerUid.trim()
                    : '',
                lastUid:
                  typeof ad.lastUid === 'string' ? ad.lastUid.trim() : '',
                updatedByEmail: ad.updatedByEmail || normalizedEmail,
                isRootAdmin: isRootAdminEmail(normalizedEmail),
              };
            }
          } catch (accessErr) {
            if (!isRoot) {
              throw accessErr;
            }
          }
        }

        setOwnAccessEntry(fetchedEntry);
        setAccessChecked(true);

        if (!isAccessEntryAuthorized(fetchedEntry, normalizedEmail)) {
          setController(null);
          setLoadingProfile(false);
          return;
        }

        if (isRoot) {
          await Promise.all([
            ...ROOT_ADMIN_CONFIGS.map(async (cfg) => {
              try {
                const ref = doc(db, 'accessControl', cfg.email);
                const existing = await getDoc(ref);
                if (!existing.exists()) {
                  await setDoc(ref, {
                    email: cfg.email,
                    displayName: cfg.displayName,
                    role: 'admin',
                    enabled: true,
                    allowJtd: true,
                    allowInasep: true,
                    allowSitesnap: true,
                    allowRemarques: true,
                    allowSuiteprog: true,
                    allowPlanning: true,
                    allowTodo: true,
                    allowCalendar: true,
                    allowNotes: true,
                    linkedToEmail: '',
                    linkedOwnerUid: '',
                    lastUid: cfg.email === normalizedEmail ? authUid : '',
                    updatedByEmail: normalizedEmail,
                    createdAt: serverTimestamp(),
                    updatedAt: serverTimestamp(),
                  });
                }
              } catch {
                // Non bloquant : les règles Firestore protègent déjà les admins racines
              }
            }),
            deleteDoc(doc(db, 'accessControl', 'fabien.pirquin@insaep.be')).catch(
              () => {}
            ),
          ]);
        }

        if (
          normalizedEmail &&
          fetchedEntry &&
          fetchedEntry.enabled &&
          fetchedEntry.lastUid !== authUid
        ) {
          updateDoc(doc(db, 'accessControl', normalizedEmail), {
            lastUid: authUid,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        } else if (isRoot && normalizedEmail && !fetchedEntry) {
          updateDoc(doc(db, 'accessControl', normalizedEmail), {
            lastUid: authUid,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }

        const uid =
          fetchedEntry?.linkedOwnerUid &&
          isValidControllerUid(fetchedEntry.linkedOwnerUid)
            ? fetchedEntry.linkedOwnerUid.trim()
            : authUid;

        const controllerRef = doc(db, 'controllers', uid);
        const snap = await getDoc(controllerRef);
        if (!snap.exists()) {
          if (uid !== authUid) {
            setProfileError(
              `Le compte principal lié (${fetchedEntry?.linkedToEmail || uid}) ne s’est pas encore connecté une première fois à B.O.C.`
            );
            return;
          }
          const email = nextUser.email ?? 'controleur@inasep.local';
          const displayName = (
            nextUser.displayName ??
            email.split('@')[0] ??
            'Contrôleur'
          ).slice(0, 120);

          await setDoc(controllerRef, {
            uid,
            email,
            displayName,
            jtdUrl: PERMANENT_URLS.jtd,
            inasepUrl: PERMANENT_URLS.inasep,
            sitesnapUrl: PERMANENT_URLS.sitesnap,
            linksLocked: true,
            calendarInviteEmails: [],
            boundAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          await Promise.all(
            INITIAL_PROJECTS.map((p) =>
              setDoc(doc(db, 'controllers', uid, 'projects', p.id), {
                ownerUid: uid,
                code: p.code,
                name: p.name,
                commune: p.commune,
                color: p.color,
                marcheTotalReviseEur: p.marcheTotalReviseEur,
                cumulEaValidesEur: p.cumulEaValidesEur,
                eaEnCoursEur: p.eaEnCoursEur,
                eaEnCoursCoche: p.eaEnCoursCoche,
                delaiRestantJours: p.delaiRestantJours,
                startDate: p.startDate,
                contractualEndDate: p.contractualEndDate,
                estimatedEndDate: p.estimatedEndDate,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
            )
          );

          const batch = writeBatch(db);
          INITIAL_TODOS.forEach((t) => {
            batch.set(doc(db, 'controllers', uid, 'todos', t.id), {
              ownerUid: uid,
              projectId: t.projectId,
              title: t.title,
              details: t.details || '',
              priority: t.priority,
              done: t.done,
              dueDate: t.dueDate,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          });

          INITIAL_CALENDAR_ENTRIES.forEach((ev) => {
            batch.set(doc(db, 'controllers', uid, 'calendarEntries', ev.id), {
              ownerUid: uid,
              projectId: ev.projectId,
              date: ev.date,
              title: ev.title,
              details: ev.details,
              startTime: ev.allDay ? '' : ev.startTime,
              durationMinutes: ev.durationMinutes,
              allDay: Boolean(ev.allDay),
              location: ev.location,
              entryType: ev.entryType,
              source: ev.source,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          });

          INITIAL_NOTEBOOKS.forEach((n) => {
            batch.set(doc(db, 'controllers', uid, 'notebooks', n.id), {
              ownerUid: uid,
              projectId: n.projectId,
              title: n.title,
              content: n.content,
              color: n.color,
              pinned: n.pinned,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          });

          await batch.commit();
        }
      } catch (error) {
        const message =
          error instanceof Error ? error.message : String(error);
        console.error('Erreur chargement profil B.O.C :', message);
        setProfileError(
          'Impossible de charger votre espace B.O.C pour le moment. Vérifiez votre connexion puis réessayez.'
        );
      } finally {
        setLoadingProfile(false);
      }
    });

    return () => unsub();
  }, []);

  useEffect(() => {
    if (!authReady || !user || !user.emailVerified || !userEmailNormalized) return;

    const path = `accessControl/${userEmailNormalized}`;
    const unsubOwnAccess = onSnapshot(
      doc(db, 'accessControl', userEmailNormalized),
      (snap) => {
        if (snap.exists()) {
          const ad = snap.data();
          setOwnAccessEntry({
            email: ad.email || userEmailNormalized,
            displayName: ad.displayName || userEmailNormalized,
            role: isRootAdminEmail(userEmailNormalized) ? 'admin' : 'controller',
            enabled: Boolean(ad.enabled),
            allowJtd: ad.allowJtd !== false,
            allowInasep: ad.allowInasep !== false,
            allowSitesnap: ad.allowSitesnap !== false,
            allowRemarques: ad.allowRemarques !== false,
            allowSuiteprog: ad.allowSuiteprog !== false,
            allowPlanning: ad.allowPlanning !== false,
            allowTodo: ad.allowTodo !== false,
            allowCalendar: ad.allowCalendar !== false,
            allowNotes: ad.allowNotes !== false,
            linkedToEmail:
              typeof ad.linkedToEmail === 'string'
                ? normalizeAccessEmail(ad.linkedToEmail)
                : '',
            linkedOwnerUid:
              typeof ad.linkedOwnerUid === 'string'
                ? ad.linkedOwnerUid.trim()
                : '',
            lastUid: typeof ad.lastUid === 'string' ? ad.lastUid.trim() : '',
            updatedByEmail: ad.updatedByEmail || userEmailNormalized,
            isRootAdmin: isRootAdminEmail(userEmailNormalized),
          });
        } else {
          setOwnAccessEntry(null);
        }
        setAccessChecked(true);
      },
      (error) => {
        if (!isRootAdminEmail(userEmailNormalized)) {
          handleFirestoreError(error, OperationType.GET, path);
        }
      }
    );

    return () => unsubOwnAccess();
  }, [authReady, user, userEmailNormalized]);

  useEffect(() => {
    if (!authReady || !user || !isAdminUser) {
      setAccessEntries([]);
      return;
    }

    const unsubAllAccess = onSnapshot(
      query(collection(db, 'accessControl'), limit(200)),
      (snap) => {
        const byEmail = new Map<string, AccessControlEntry>();
        ROOT_ADMIN_CONFIGS.forEach((cfg) => {
          byEmail.set(cfg.email, {
            email: cfg.email,
            displayName: cfg.displayName,
            role: 'admin',
            enabled: true,
            allowJtd: true,
            allowInasep: true,
            allowSitesnap: true,
            allowRemarques: true,
            allowSuiteprog: true,
            allowPlanning: true,
            allowTodo: true,
            allowCalendar: true,
            allowNotes: true,
            updatedByEmail: cfg.email,
            isRootAdmin: true,
          });
        });

        snap.docs.forEach((d) => {
          const ad = d.data();
          const email = normalizeAccessEmail(ad.email || d.id);
          const isRoot = isRootAdminEmail(email);
          byEmail.set(email, {
            email,
            displayName: ad.displayName || email,
            role: isRoot ? 'admin' : 'controller',
            enabled: isRoot ? true : Boolean(ad.enabled),
            allowJtd: isRoot ? true : ad.allowJtd !== false,
            allowInasep: isRoot ? true : ad.allowInasep !== false,
            allowSitesnap: isRoot ? true : ad.allowSitesnap !== false,
            allowRemarques: isRoot ? true : ad.allowRemarques !== false,
            allowSuiteprog: ad.allowSuiteprog !== false,
            allowPlanning: isRoot ? true : ad.allowPlanning !== false,
            allowTodo: isRoot ? true : ad.allowTodo !== false,
            allowCalendar: isRoot ? true : ad.allowCalendar !== false,
            allowNotes: isRoot ? true : ad.allowNotes !== false,
            linkedToEmail:
              typeof ad.linkedToEmail === 'string'
                ? normalizeAccessEmail(ad.linkedToEmail)
                : '',
            linkedOwnerUid:
              typeof ad.linkedOwnerUid === 'string'
                ? ad.linkedOwnerUid.trim()
                : '',
            lastUid: typeof ad.lastUid === 'string' ? ad.lastUid.trim() : '',
            updatedByEmail: ad.updatedByEmail || email,
            isRootAdmin: isRoot,
          });
        });

        const sorted = Array.from(byEmail.values()).sort((a, b) => {
          if (Boolean(a.isRootAdmin) !== Boolean(b.isRootAdmin)) {
            return a.isRootAdmin ? -1 : 1;
          }
          return a.email.localeCompare(b.email, 'fr');
        });
        setAccessEntries(sorted);
      },
      (error) =>
        handleFirestoreError(error, OperationType.LIST, 'accessControl')
    );

    return () => unsubAllAccess();
  }, [authReady, user, isAdminUser]);

  useEffect(() => {
    if (liveAppId && !allowedApps[liveAppId]) {
      setLiveAppId(null);
    }
    if (activeTab === 'jdt' && !allowedApps.jtd) {
      setActiveTab('overview');
    }
    if (activeTab === 'project-controler' && !allowedApps.inasep) {
      setActiveTab('overview');
    }
    if (activeTab === 'remarques' && !allowedApps.remarques) {
      setActiveTab('overview');
    }
    if (activeTab === 'planning' && !allowedApps.planning) {
      setActiveTab('overview');
    }
    if (activeTab === 'todo' && !allowedApps.todo) {
      setActiveTab('overview');
    }
    if (activeTab === 'calendar' && !allowedApps.calendar) {
      setActiveTab('overview');
    }
    if (activeTab === 'notes' && !allowedApps.notes) {
      setActiveTab('overview');
    }
  }, [
    liveAppId,
    activeTab,
    allowedApps.jtd,
    allowedApps.inasep,
    allowedApps.sitesnap,
    allowedApps.remarques,
    allowedApps.planning,
    allowedApps.todo,
    allowedApps.calendar,
    allowedApps.notes,
  ]);

  useEffect(() => {
    if (!authReady || !user || !user.emailVerified || !accessChecked || !isAuthorizedUser) {
      latestMetaByProjRef.current.clear();
      return;
    }
    const uid = workspaceUid || user.uid;

    const unsubProfile = onSnapshot(
      doc(db, 'controllers', uid),
      (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          const rawInasepUrl = d.inasepUrl || '';
          const needsMigration =
            rawInasepUrl === LEGACY_BROKEN_PROJECT_CONTROLER_URL;
          const resolvedInasepUrl = needsMigration
            ? PERMANENT_URLS.inasep
            : rawInasepUrl || PERMANENT_URLS.inasep;

          if (needsMigration) {
            updateDoc(doc(db, 'controllers', uid), {
              inasepUrl: PERMANENT_URLS.inasep,
              updatedAt: serverTimestamp(),
            }).catch(() => {});
          }

          const inviteEmails = Array.isArray(d.calendarInviteEmails)
            ? d.calendarInviteEmails
                .filter((em): em is string => typeof em === 'string' && em.trim().length >= 3)
                .slice(0, 3)
            : [];

          setController({
            uid: d.uid,
            email: d.email,
            displayName: d.displayName,
            jtdUrl: d.jtdUrl || PERMANENT_URLS.jtd,
            inasepUrl: resolvedInasepUrl,
            sitesnapUrl: d.sitesnapUrl || PERMANENT_URLS.sitesnap,
            linksLocked: Boolean(d.linksLocked),
            calendarInviteEmails: inviteEmails,
          });
          setProfileError(null);
        }
      },
      (error) => {
        const message =
          error instanceof Error ? error.message : String(error);
        console.error('Erreur écoute profil B.O.C :', message);
        setProfileError(
          'Connexion à votre profil B.O.C interrompue. Veuillez réessayer ou vous reconnecter.'
        );
      }
    );

    const unsubProjects = onSnapshot(
      query(
        collection(db, 'controllers', uid, 'projects'),
        where('ownerUid', '==', uid),
        limit(100)
      ),
      (snap) => {
        setProjects(
          snap.docs.map((d) => {
            const delaiRestant = Number(d.data().delaiRestantJours) || 0;
            const estEnd = safeDateStr(d.data().estimatedEndDate, '2027-02-28');
            const fallbackContractual =
              delaiRestant !== 0 ? addDaysFromToday(delaiRestant) : estEnd;
            return {
              id: d.id,
              code: d.data().code,
              name: d.data().name,
              commune: d.data().commune,
              color: safeHexColor(d.data().color, PROJECT_COLOR_PALETTE[0].hex),
              marcheTotalReviseEur: Number(d.data().marcheTotalReviseEur) || 0,
              cumulEaValidesEur: Number(d.data().cumulEaValidesEur) || 0,
              eaEnCoursEur: Number(d.data().eaEnCoursEur) || 0,
              eaEnCoursCoche: Boolean(d.data().eaEnCoursCoche),
              delaiRestantJours: delaiRestant,
              startDate: safeDateStr(d.data().startDate, '2026-09-01'),
              contractualEndDate: safeDateStr(
                d.data().contractualEndDate,
                fallbackContractual
              ),
              estimatedEndDate: estEnd,
              updatedAtMs:
                d.data().updatedAt && typeof d.data().updatedAt.toMillis === 'function'
                  ? d.data().updatedAt.toMillis()
                  : d.data().createdAt && typeof d.data().createdAt.toMillis === 'function'
                  ? d.data().createdAt.toMillis()
                  : 0,
            };
          })
        );
      },
      (error) =>
        handleFirestoreError(
          error,
          OperationType.LIST,
          `controllers/${uid}/projects`
        )
    );

    const unsubTodos = allowedApps.todo
      ? onSnapshot(
          query(
            collection(db, 'controllers', uid, 'todos'),
            where('ownerUid', '==', uid),
            limit(300)
          ),
          (snap) => {
            const cutoffMs = Date.now() - 30 * 24 * 60 * 60 * 1000;
            const visibleTodos: TodoItem[] = [];
            snap.docs.forEach((d) => {
              const data = d.data();
              const rawUpdated = data.updatedAt;
              const rawCreated = data.createdAt;
              const updatedAtMs =
                rawUpdated && typeof rawUpdated.toMillis === 'function'
                  ? rawUpdated.toMillis()
                  : rawCreated && typeof rawCreated.toMillis === 'function'
                  ? rawCreated.toMillis()
                  : 0;
              const done = Boolean(data.done);
              const isExpired =
                !d.metadata.hasPendingWrites &&
                done &&
                updatedAtMs > 0 &&
                updatedAtMs < cutoffMs;
              if (isExpired) {
                if (!cleanedExpiredTodoIdsRef.current.has(d.id)) {
                  cleanedExpiredTodoIdsRef.current.add(d.id);
                  deleteDoc(doc(db, 'controllers', uid, 'todos', d.id)).catch(
                    () => {
                      cleanedExpiredTodoIdsRef.current.delete(d.id);
                    }
                  );
                }
                return;
              }
              visibleTodos.push({
                id: d.id,
                projectId: data.projectId,
                title: data.title,
                details: data.details || '',
                priority: data.priority,
                done,
                dueDate: data.dueDate || '',
                updatedAtMs,
              });
            });
            setTodos(visibleTodos);
          },
          (error) =>
            handleFirestoreError(error, OperationType.LIST, `controllers/${uid}/todos`)
        )
      : (() => {
          setTodos([]);
          return () => {};
        })();

    const unsubCalendar =
      allowedApps.calendar || allowedApps.planning
        ? onSnapshot(
            query(
              collection(db, 'controllers', uid, 'calendarEntries'),
              where('ownerUid', '==', uid),
              limit(500)
            ),
      (snap) => {
        setCalendarEntries(
          snap.docs
            .map((d) => {
              const entryType = d.data().entryType;
              const source = d.data().source;
              const isAllDay =
                Boolean(d.data().allDay) ||
                source === 'project-controler' ||
                entryType === 'Intempérie' ||
                entryType === 'JC';
              return {
                id: d.id,
                projectId: d.data().projectId,
                date: d.data().date,
                title: d.data().title,
                details: d.data().details || '',
                startTime: isAllDay ? '' : d.data().startTime || '09:00',
                durationMinutes: isAllDay
                  ? 480
                  : typeof d.data().durationMinutes === 'number'
                  ? d.data().durationMinutes
                  : 60,
                allDay: isAllDay,
                location: d.data().location || '',
                entryType,
                source,
              };
            })
            .sort((a, b) => a.date.localeCompare(b.date))
        );
      },
      (error) =>
        handleFirestoreError(
          error,
          OperationType.LIST,
          `controllers/${uid}/calendarEntries`
        )
        )
        : (() => {
            setCalendarEntries([]);
            return () => {};
          })();

    const unsubNotebooks = allowedApps.notes
      ? onSnapshot(
          query(
            collection(db, 'controllers', uid, 'notebooks'),
            where('ownerUid', '==', uid),
            limit(200)
          ),
      (snap) => {
        setNotebooks(
          snap.docs.map((d) => ({
            id: d.id,
            projectId: d.data().projectId,
            title: d.data().title,
            content: d.data().content || '',
            color: safeHexColor(d.data().color, POSTIT_COLOR_PALETTE[0].hex),
            pinned: Boolean(d.data().pinned),
            updatedAt: d.data().updatedAt?.toDate
              ? d.data().updatedAt.toDate().toISOString().slice(0, 10)
              : new Date().toISOString().slice(0, 10),
          }))
        );
      },
      (error) =>
        handleFirestoreError(
          error,
          OperationType.LIST,
          `controllers/${uid}/notebooks`
        )
      )
      : (() => {
          setNotebooks([]);
          return () => {};
        })();

    const unsubPcDossiers = onSnapshot(
      query(
        collection(db, 'controllers', uid, 'pcDossiers'),
        where('ownerUid', '==', uid),
        limit(100)
      ),
      (snap) => {
        const mappedDossiers: PcDossierMeta[] = snap.docs.map((d) => {
          const raw = d.data();
          const rawPeriods = Array.isArray(raw.standbyPeriods)
            ? (raw.standbyPeriods as Array<Record<string, unknown>>).map((sp) => ({
                id: String(sp.id || ''),
                kind: (sp.kind === 'jc' ? 'jc' : 'standby') as 'jc' | 'standby',
                startDate: String(sp.startDate || ''),
                endDate: String(sp.endDate || ''),
                resumeDate: String(sp.resumeDate || ''),
                note: String(sp.note || ''),
              }))
            : [];
          return {
            id: d.id,
            projectId: String(raw.projectId || d.id),
            entrepriseNom: String(raw.entrepriseNom || ''),
            entrepriseAdresse: String(raw.entrepriseAdresse || ''),
            adresseChantier: String(raw.adresseChantier || ''),
            preposeSurveillance: String(raw.preposeSurveillance || ''),
            horaireDebut: String(raw.horaireDebut || '07:30'),
            horaireFin: String(raw.horaireFin || '16:00'),
            osDate: String(raw.osDate || ''),
            baseDelai: Number(raw.baseDelai) || 0,
            uniteDelai: raw.uniteDelai === 'JC' ? 'JC' : 'JO',
            dateMes: String(raw.dateMes || ''),
            tvaRate: typeof raw.tvaRate === 'number' ? raw.tvaRate : 21,
            notesAdmin: String(raw.notesAdmin || ''),
            references: typeof raw.references === 'string' ? raw.references : '',
            pseudo: typeof raw.pseudo === 'string' ? raw.pseudo : '',
            mo: typeof raw.mo === 'string' ? raw.mo : '',
            auteur: typeof raw.auteur === 'string' ? raw.auteur : '',
            controleur: typeof raw.controleur === 'string' ? raw.controleur : '',
            jdtStatus: (
              raw.jdtStatus === 'standby' || raw.jdtStatus === 'archived'
                ? raw.jdtStatus
                : 'active'
            ) as JdtChantierStatus,
            standbySince: typeof raw.standbySince === 'string' ? raw.standbySince : '',
            closedAt: typeof raw.closedAt === 'string' ? raw.closedAt : '',
            mesDuree: typeof raw.mesDuree === 'number' ? raw.mesDuree : 0,
            mesUnite: raw.mesUnite === 'JC' ? 'JC' : 'JO',
            finCalendrier: typeof raw.finCalendrier === 'string' ? raw.finCalendrier : '',
            compteurTroncons:
              typeof raw.compteurTroncons === 'number' ? raw.compteurTroncons : 0,
            ordreTroncons:
              typeof raw.ordreTroncons === 'number' ? raw.ordreTroncons : 0,
            standbyPeriods: rawPeriods,
            updatedAtMs:
              raw.updatedAt && typeof raw.updatedAt.toMillis === 'function'
                ? raw.updatedAt.toMillis()
                : raw.createdAt && typeof raw.createdAt.toMillis === 'function'
                ? raw.createdAt.toMillis()
                : 0,
          };
        });
        mappedDossiers.forEach((m) => latestMetaByProjRef.current.set(m.projectId, m));
        setPcDossiers(mappedDossiers);
      },
      (error) =>
        handleFirestoreError(
          error,
          OperationType.LIST,
          `controllers/${uid}/pcDossiers`
        )
    );

    const unsubPcBudgetLines = allowedApps.inasep
      ? onSnapshot(
          query(
            collection(db, 'controllers', uid, 'pcBudgetLines'),
            where('ownerUid', '==', uid),
            limit(2000)
          ),
      (snap) => {
        setPcBudgetLines(
          snap.docs.map((d) => {
            const raw = d.data();
            return {
              id: d.id,
              projectId: String(raw.projectId || ''),
              kind: raw.kind === 'avenant' ? 'avenant' : '3p',
              poste: String(raw.poste || ''),
              libelle: String(raw.libelle || ''),
              unite: String(raw.unite || ''),
              qtePrevue: Number(raw.qtePrevue) || 0,
              pu: Number(raw.pu) || 0,
              qteRealisee: Number(raw.qteRealisee) || 0,
              sortOrder: Number(raw.sortOrder) || 0,
              ...(typeof raw.ref === 'string' && raw.ref ? { ref: raw.ref } : {}),
              ...(typeof raw.code === 'string' && raw.code ? { code: raw.code } : {}),
              ...(typeof raw.remarques === 'string' && raw.remarques
                ? { remarques: raw.remarques }
                : {}),
              ...(typeof raw.avenantType === 'string' && raw.avenantType
                ? { avenantType: raw.avenantType }
                : {}),
            };
          })
        );
      },
      (error) =>
        handleFirestoreError(
          error,
          OperationType.LIST,
          `controllers/${uid}/pcBudgetLines`
        )
      )
      : (() => {
          setPcBudgetLines([]);
          return () => {};
        })();

    const unsubPcTroncons = allowedApps.inasep
      ? onSnapshot(
          query(
            collection(db, 'controllers', uid, 'pcTroncons'),
            where('ownerUid', '==', uid),
            limit(1000)
          ),
      (snap) => {
        setPcTroncons(
          snap.docs.map((d) => {
            const raw = d.data();
            return {
              id: d.id,
              projectId: String(raw.projectId || ''),
              ref: String(raw.ref || ''),
              ordreEncodage: Number(raw.ordreEncodage) || 0,
              de: String(raw.de || ''),
              a: String(raw.a || ''),
              long: Number(raw.long) || 0,
              p_amo: Number(raw.p_amo) || 0,
              p_ava: Number(raw.p_ava) || 0,
              sf: Number(raw.sf) || 0,
              fond: Number(raw.fond) || 0,
              rev: Number(raw.rev) || 0,
              epExist: Number(raw.epExist) || 0,
              natureTuyau: String(raw.natureTuyau || 'BA'),
              dn: Number(raw.dn) || 300,
              diamExt: Number(raw.diamExt) || 380,
              milieu: String(raw.milieu || 'TN'),
              remblaiType: String(raw.remblaiType || 'Terrain Naturel'),
              chauxPourcent: Number(raw.chauxPourcent) || 0,
              d9000Type: String(raw.d9000Type || ''),
              fait: raw.fait !== false,
              lt_force:
                typeof raw.lt_force === 'number' ? raw.lt_force : null,
              insp_porter: Boolean(raw.insp_porter),
              insp_qte:
                typeof raw.insp_qte === 'number' ? raw.insp_qte : null,
              cet_porter: Boolean(raw.cet_porter),
              cet_qte:
                typeof raw.cet_qte === 'number' ? raw.cet_qte : null,
              cet_porteeA: String(raw.cet_porteeA || ''),
              hasRocheux: Boolean(raw.hasRocheux),
              rocheuxL: Number(raw.rocheuxL) || 0,
              rocheuxP: Number(raw.rocheuxP) || 0,
              hasCompact: Boolean(raw.hasCompact),
              compactL: Number(raw.compactL) || 0,
              compactP: Number(raw.compactP) || 0,
              hasRemplacement: Boolean(raw.hasRemplacement),
              remplacementL: Number(raw.remplacementL) || 0,
              remplacementP: Number(raw.remplacementP) || 0,
              hasBlindage: Boolean(raw.hasBlindage),
              blindageL: Number(raw.blindageL) || 0,
              blindageP: Number(raw.blindageP) || 0,
              avecEnrobage: Boolean(raw.avecEnrobage),
              cvAmoDint: Number(raw.cvAmoDint) || 0,
              cvAmoH: Number(raw.cvAmoH) || 0,
              cvAvaDint: Number(raw.cvAvaDint) || 0,
              cvAvaH: Number(raw.cvAvaH) || 0,
            };
          })
        );
      },
      (error) =>
        handleFirestoreError(
          error,
          OperationType.LIST,
          `controllers/${uid}/pcTroncons`
        )
      )
      : (() => {
          setPcTroncons([]);
          return () => {};
        })();

    const unsubPcCarnetStates = allowedApps.inasep
      ? onSnapshot(
          query(
            collection(db, 'controllers', uid, 'pcCarnetStates'),
            where('ownerUid', '==', uid),
            limit(2000)
          ),
      (snap) => {
        setPcCarnetStates(
          snap.docs.map((d) => {
            const raw = d.data();
            return {
              id: d.id,
              projectId: String(raw.projectId || ''),
              stateType: String(raw.stateType || 'override') as PcCarnetStateType,
              key: String(raw.key || ''),
              posteId: String(raw.posteId || ''),
              libelle: String(raw.libelle || ''),
              unite: String(raw.unite || ''),
              formuleTxt: String(raw.formuleTxt || ''),
              quantite: Number(raw.quantite) || 0,
              qteSnapshot: Number(raw.qteSnapshot) || 0,
              valNum: Number(raw.valNum) || 0,
              valNum2: Number(raw.valNum2) || 0,
              porteeA: String(raw.porteeA || ''),
              coche: Boolean(raw.coche),
              deverrouille: Boolean(raw.deverrouille),
              ignored: Boolean(raw.ignored),
              posteIdSnapshot: String(raw.posteIdSnapshot || ''),
              annotation: String(raw.annotation || ''),
              formuleSupplement: String(raw.formuleSupplement || ''),
              textValue: String(raw.textValue || ''),
              layerKey: String(raw.layerKey || ''),
              lExpr: String(raw.lExpr || ''),
              wExpr: String(raw.wExpr || ''),
              eExpr: String(raw.eExpr || ''),
              l: Number(raw.l) || 0,
              w: Number(raw.w) || 0,
              e: Number(raw.e) || 0,
              sortOrder: Number(raw.sortOrder) || 0,
            };
          })
        );
      },
      (error) =>
        handleFirestoreError(
          error,
          OperationType.LIST,
          `controllers/${uid}/pcCarnetStates`
        )
      )
      : (() => {
          setPcCarnetStates([]);
          return () => {};
        })();

    const unsubPcMeasurements = allowedApps.inasep
      ? onSnapshot(
          query(
            collection(db, 'controllers', uid, 'pcMeasurements'),
            where('ownerUid', '==', uid),
            limit(2000)
          ),
      (snap) => {
        setPcMeasurements(
          snap.docs.map((d) => ({
            id: d.id,
            projectId: String(d.data().projectId || ''),
            lineId: String(d.data().lineId || ''),
            poste: String(d.data().poste || ''),
            troncon: String(d.data().troncon || ''),
            longueur: Number(d.data().longueur) || 0,
            largeur: Number(d.data().largeur) || 0,
            hauteur: Number(d.data().hauteur) || 0,
            quantite: Number(d.data().quantite) || 0,
            date: String(d.data().date || ''),
            note: String(d.data().note || ''),
          }))
        );
      },
      (error) =>
        handleFirestoreError(
          error,
          OperationType.LIST,
          `controllers/${uid}/pcMeasurements`
        )
      )
      : (() => {
          setPcMeasurements([]);
          return () => {};
        })();

    const unsubPcEaStatements = allowedApps.inasep
      ? onSnapshot(
          query(
            collection(db, 'controllers', uid, 'pcEaStatements'),
            where('ownerUid', '==', uid),
            limit(500)
          ),
      (snap) => {
        setPcEaStatements(
          snap.docs.map((d) => ({
            id: d.id,
            projectId: String(d.data().projectId || ''),
            numero: Number(d.data().numero) || 1,
            indice: typeof d.data().indice === 'string' ? d.data().indice : '',
            date: String(d.data().date || ''),
            montant: Number(d.data().montant) || 0,
            statut: d.data().statut === 'valide' ? 'valide' : 'en_cours',
            note: String(d.data().note || ''),
          }))
        );
      },
      (error) =>
        handleFirestoreError(
          error,
          OperationType.LIST,
          `controllers/${uid}/pcEaStatements`
        )
      )
      : (() => {
          setPcEaStatements([]);
          return () => {};
        })();

    const unsubPcDelayEvents = allowedApps.inasep
      ? onSnapshot(
          query(
            collection(db, 'controllers', uid, 'pcDelayEvents'),
            where('ownerUid', '==', uid),
            limit(1000)
          ),
      (snap) => {
        setPcDelayEvents(
          snap.docs.map((d) => ({
            id: d.id,
            projectId: String(d.data().projectId || ''),
            kind: (d.data().kind || 'intemperie') as PcDelayEventKind,
            startDate: String(d.data().startDate || ''),
            endDate: String(d.data().endDate || ''),
            durationDays: Number(d.data().durationDays) || 0,
            unite: d.data().unite === 'JC' ? 'JC' : 'JO',
            motif: String(d.data().motif || ''),
            observation: String(d.data().observation || ''),
          }))
        );
      },
      (error) =>
        handleFirestoreError(
          error,
          OperationType.LIST,
          `controllers/${uid}/pcDelayEvents`
        )
      )
      : (() => {
          setPcDelayEvents([]);
          return () => {};
        })();

    const unsubJdtEntries =
      allowedApps.jtd || allowedApps.inasep
        ? onSnapshot(
            query(
              collection(db, 'controllers', uid, 'jdtEntries'),
              where('ownerUid', '==', uid),
              limit(1000)
            ),
      (snap) => {
        setJdtEntries(
          snap.docs.map((d) => {
            const raw = d.data();
            const rawAtmo = Array.isArray(raw.etatAtmo)
              ? raw.etatAtmo.map((x) => String(x || '')).filter(Boolean)
              : [];
            const rawOuvriers: JdtOuvrierRow[] = Array.isArray(raw.ouvriersList)
              ? (raw.ouvriersList as Array<Record<string, unknown>>).map((row) => ({
                  firme: String(row.firme || ''),
                  metier: String(row.metier || ''),
                  nbre: Math.max(0, Number(row.nbre) || 0),
                }))
              : [];
            return {
              id: d.id,
              projectId: String(raw.projectId || 'general'),
              date: String(raw.date || ''),
              periodStart:
                typeof raw.periodStart === 'string' ? raw.periodStart : '',
              periodEnd: String(raw.periodEnd || ''),
              journalNum: Number(raw.journalNum) || 0,
              horaireDebut: String(raw.horaireDebut || '07:30'),
              horaireFin: String(raw.horaireFin || '16:00'),
              prepose: String(raw.prepose || ''),
              tempMatin: String(raw.tempMatin || ''),
              tempApresMidi: String(raw.tempApresMidi || ''),
              meteo: String(raw.meteo || ''),
              etatAtmo: rawAtmo,
              specialType: (raw.specialType || 'normal') as JdtSpecialType,
              prioritySource:
                raw.prioritySource === 'feuille-delai'
                  ? 'feuille-delai'
                  : 'manual',
              ouvriersCount: Number(raw.ouvriersCount) || 0,
              ouvriersSummary: String(raw.ouvriersSummary || ''),
              ouvriersList: rawOuvriers,
              travaux: String(raw.travaux || ''),
              materiel: String(raw.materiel || ''),
              materiaux: String(raw.materiaux || ''),
              essais: String(raw.essais || ''),
              evenements: String(raw.evenements || ''),
              decisions: String(raw.decisions || ''),
              visites: String(raw.visites || ''),
              status: (raw.status || 'draft') as JdtStatus,
              sigEntrepreneur: String(raw.sigEntrepreneur || ''),
              sigSurveillant: String(raw.sigSurveillant || ''),
              signedControleurAt:
                typeof raw.signedControleurAt === 'string'
                  ? raw.signedControleurAt
                  : '',
              signedControleurName:
                typeof raw.signedControleurName === 'string'
                  ? raw.signedControleurName
                  : '',
              signedControleurHash:
                typeof raw.signedControleurHash === 'string'
                  ? raw.signedControleurHash
                  : '',
              signedControleurMethod: normalizeJdtSigMethod(raw.signedControleurMethod),
              signedControleurEidVerified: Boolean(raw.signedControleurEidVerified),
              signedControleurCertSubject:
                typeof raw.signedControleurCertSubject === 'string'
                  ? raw.signedControleurCertSubject
                  : '',
              signedControleurCertIssuer:
                typeof raw.signedControleurCertIssuer === 'string'
                  ? raw.signedControleurCertIssuer
                  : '',
              signedControleurCertSerial:
                typeof raw.signedControleurCertSerial === 'string'
                  ? raw.signedControleurCertSerial
                  : '',
              signedControleurCertThumbprint:
                typeof raw.signedControleurCertThumbprint === 'string'
                  ? raw.signedControleurCertThumbprint
                  : '',
              signedControleurCertValidTo:
                typeof raw.signedControleurCertValidTo === 'string'
                  ? raw.signedControleurCertValidTo
                  : '',
              signedControleurPdfSha256:
                typeof raw.signedControleurPdfSha256 === 'string'
                  ? raw.signedControleurPdfSha256
                  : '',
              signedLecteurAt:
                typeof raw.signedLecteurAt === 'string'
                  ? raw.signedLecteurAt
                  : '',
              signedLecteurName:
                typeof raw.signedLecteurName === 'string'
                  ? raw.signedLecteurName
                  : '',
              signedLecteurHash:
                typeof raw.signedLecteurHash === 'string'
                  ? raw.signedLecteurHash
                  : '',
              signedLecteurMethod: normalizeJdtSigMethod(raw.signedLecteurMethod),
              signedLecteurEidVerified: Boolean(raw.signedLecteurEidVerified),
              signedLecteurCertSubject:
                typeof raw.signedLecteurCertSubject === 'string'
                  ? raw.signedLecteurCertSubject
                  : '',
              signedLecteurCertIssuer:
                typeof raw.signedLecteurCertIssuer === 'string'
                  ? raw.signedLecteurCertIssuer
                  : '',
              signedLecteurCertSerial:
                typeof raw.signedLecteurCertSerial === 'string'
                  ? raw.signedLecteurCertSerial
                  : '',
              signedLecteurCertThumbprint:
                typeof raw.signedLecteurCertThumbprint === 'string'
                  ? raw.signedLecteurCertThumbprint
                  : '',
              signedLecteurCertValidTo:
                typeof raw.signedLecteurCertValidTo === 'string'
                  ? raw.signedLecteurCertValidTo
                  : '',
            };
          })
        );
      },
      (error) =>
        handleFirestoreError(
          error,
          OperationType.LIST,
          `controllers/${uid}/jdtEntries`
        )
        )
        : (() => {
            setJdtEntries([]);
            return () => {};
          })();

    const unsubSiteRemarks = allowedApps.remarques
      ? onSnapshot(
          query(
            collection(db, 'controllers', uid, 'siteRemarks'),
            where('ownerUid', '==', uid),
            limit(1000)
          ),
      (snap) => {
        setSiteRemarks(
          snap.docs.map((d) => {
            const raw = d.data() as Record<string, unknown>;
            return {
              id: d.id,
              ownerUid: String(raw.ownerUid || uid),
              projectId: String(raw.projectId || ''),
              chainId: String(raw.chainId || d.id),
              chainNumber: Number(raw.chainNumber) || 1,
              chainOrder: Number(raw.chainOrder) || 1,
              parentRemarkId: String(raw.parentRemarkId || ''),
              status: (raw.status === 'levee' || raw.status === 'cloturee'
                ? raw.status
                : 'a_corriger') as SiteRemark['status'],
              location: String(raw.location || ''),
              createdDate: String(raw.createdDate || ''),
              createdText: String(raw.createdText || ''),
              createdPhotoId: String(raw.createdPhotoId || ''),
              createdByName: String(raw.createdByName || ''),
              createdByEmail: String(raw.createdByEmail || ''),
              resolutionDate: String(raw.resolutionDate || ''),
              resolutionText: String(raw.resolutionText || ''),
              resolutionPhotoId: String(raw.resolutionPhotoId || ''),
              resolvedByRole:
                raw.resolvedByRole === 'controleur' ||
                raw.resolvedByRole === 'conducteur'
                  ? raw.resolvedByRole
                  : '',
              resolvedByName: String(raw.resolvedByName || ''),
              resolvedByEmail: String(raw.resolvedByEmail || ''),
              closedDate: String(raw.closedDate || ''),
              closedByName: String(raw.closedByName || ''),
              createdAtMs:
                raw.createdAt &&
                typeof (raw.createdAt as { toMillis?: () => number }).toMillis ===
                  'function'
                  ? (raw.createdAt as { toMillis: () => number }).toMillis()
                  : 0,
              updatedAtMs:
                raw.updatedAt &&
                typeof (raw.updatedAt as { toMillis?: () => number }).toMillis ===
                  'function'
                  ? (raw.updatedAt as { toMillis: () => number }).toMillis()
                  : 0,
            };
          })
        );
      },
      (error) =>
        handleFirestoreError(
          error,
          OperationType.LIST,
          `controllers/${uid}/siteRemarks`
        )
      )
      : (() => {
          setSiteRemarks([]);
          return () => {};
        })();

    const unsubConductorGrants =
      isAdminUser || allowedApps.remarques || allowedApps.jtd
        ? onSnapshot(
            query(
              collection(db, 'conductorDirectory'),
              where('ownerUid', '==', uid),
              limit(300)
            ),
      (snap) => {
        setConductorGrants(
          snap.docs.map((d) => {
            const raw = d.data() as Record<string, unknown>;
            return {
              id: d.id,
              ownerUid: String(raw.ownerUid || uid),
              projectId: String(raw.projectId || ''),
              projectCode: String(raw.projectCode || ''),
              projectName: String(raw.projectName || ''),
              controllerName: String(raw.controllerName || ''),
              conductorEmail: String(raw.conductorEmail || ''),
              conductorName: String(raw.conductorName || ''),
              allowRemarks: Boolean(raw.allowRemarks),
              allowJdt: Boolean(raw.allowJdt),
              jdtRole:
                raw.jdtRole === 'co-redacteur' || raw.jdtRole === 'none'
                  ? raw.jdtRole
                  : raw.allowJdt
                  ? 'controleur'
                  : 'none',
              enabled: Boolean(raw.enabled),
              expiresAtMs:
                raw.expiresAt &&
                typeof (raw.expiresAt as { toMillis?: () => number }).toMillis ===
                  'function'
                  ? (raw.expiresAt as { toMillis: () => number }).toMillis()
                  : 0,
            };
          })
        );
      },
      (error) =>
        handleFirestoreError(error, OperationType.LIST, 'conductorDirectory')
        )
        : (() => {
            setConductorGrants([]);
            return () => {};
          })();

    return () => {
      unsubProfile();
      unsubProjects();
      unsubTodos();
      unsubCalendar();
      unsubNotebooks();
      unsubPcDossiers();
      unsubPcBudgetLines();
      unsubPcTroncons();
      unsubPcCarnetStates();
      unsubPcMeasurements();
      unsubPcEaStatements();
      unsubPcDelayEvents();
      unsubJdtEntries();
      unsubSiteRemarks();
      unsubConductorGrants();
    };
  }, [
    authReady,
    user,
    workspaceUid,
    accessChecked,
    isAuthorizedUser,
    isAdminUser,
    allowedApps.jtd,
    allowedApps.inasep,
    allowedApps.remarques,
    allowedApps.planning,
    allowedApps.todo,
    allowedApps.calendar,
    allowedApps.notes,
  ]);

  useEffect(() => {
    if (!authReady || !user || !user.emailVerified || !accessChecked || isAuthorizedUser || !userEmailNormalized) {
      setIncomingGrantsChecked(true);
      return;
    }
    setIncomingGrantsChecked(false);
    const q = query(
      collection(db, 'conductorDirectory'),
      where('conductorEmail', '==', userEmailNormalized),
      limit(100)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: ConductorGrant[] = snap.docs.map((d) => {
          const raw = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            ownerUid: String(raw.ownerUid || ''),
            projectId: String(raw.projectId || ''),
            projectCode: String(raw.projectCode || ''),
            projectName: String(raw.projectName || ''),
            controllerName: String(raw.controllerName || ''),
            conductorEmail: String(raw.conductorEmail || ''),
            conductorName: String(raw.conductorName || ''),
            allowRemarks: Boolean(raw.allowRemarks),
            allowJdt: Boolean(raw.allowJdt),
            jdtRole:
              raw.jdtRole === 'co-redacteur' || raw.jdtRole === 'none'
                ? raw.jdtRole
                : raw.allowJdt
                ? 'controleur'
                : 'none',
            enabled: Boolean(raw.enabled),
            expiresAtMs:
              raw.expiresAt &&
              typeof (raw.expiresAt as { toMillis?: () => number }).toMillis ===
                'function'
                ? (raw.expiresAt as { toMillis: () => number }).toMillis()
                : 0,
          };
        });
        setIncomingConductorGrants(list);
        setIncomingGrantsChecked(true);
      },
      () => {
        setIncomingConductorGrants([]);
        setIncomingGrantsChecked(true);
      }
    );
    return () => unsub();
  }, [authReady, user, accessChecked, isAuthorizedUser, userEmailNormalized]);

  useEffect(() => {
    if (!authReady || !user || !accessChecked || !isAuthorizedUser) return;
    if (jdtEntries.length === 0) return;
    const uid = workspaceUid || user.uid;
    const migKey = `boc_jdt_fd_draft_migrated_v1_${uid}`;
    try {
      if (localStorage.getItem(migKey) === '1') return;
    } catch {
      return;
    }
    const toFix = jdtEntries.filter(
      (j) =>
        j.id.startsWith('pcjdt-') &&
        j.prioritySource === 'feuille-delai' &&
        j.status === 'completed' &&
        !j.signedControleurHash
    );
    try {
      localStorage.setItem(migKey, '1');
    } catch {
      // ignore storage quota errors
    }
    if (toFix.length === 0) return;
    void (async () => {
      for (let i = 0; i < toFix.length; i += 8) {
        const wave = toFix.slice(i, i + 8);
        try {
          await Promise.all(
            wave.map((j) =>
              updateDoc(doc(db, 'controllers', uid, 'jdtEntries', j.id), {
                status: 'draft',
                updatedAt: serverTimestamp(),
              })
            )
          );
        } catch (err) {
          handleFirestoreError(
            err,
            OperationType.WRITE,
            `controllers/${uid}/jdtEntries`
          );
        }
      }
    })();
  }, [authReady, user, workspaceUid, accessChecked, isAuthorizedUser, jdtEntries]);

  useEffect(() => {
    if (!authReady || !user) return;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== 'https://doudoufab.github.io') return;
      const expectedSource = liveIframeRef.current?.contentWindow;
      if (!expectedSource || event.source !== expectedSource) return;

      const data = event.data as Record<string, unknown> | null;
      if (!data || typeof data !== 'object') return;
      if (
        typeof data.userEmail === 'string' &&
        user.email &&
        data.userEmail.toLowerCase() !== user.email.toLowerCase()
      ) {
        return;
      }

      if (data.type === 'PC_SYNC_DOSSIER' && data.payload) {
        void syncPayloadRef.current(data.payload);
      } else if (
        'nomProjet' in data ||
        'infosAdministratives' in data ||
        'delais' in data
      ) {
        void syncPayloadRef.current(data);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [authReady, user]);

  if (authReady && user && !user.emailVerified) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-[#071430] via-[#0E275E] to-[#081A42] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-2xl border border-white/20 p-7 space-y-5 text-center">
          <div className="w-14 h-14 mx-auto rounded-2xl overflow-hidden ring-2 ring-blue-200 shadow-md bg-[#0A4AB2]">
            <img
              src="src/assets/images/boc_travaux_emblem_v3_1798018384356.jpg"
              alt="Logo B.O.C"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="space-y-2">
            <h1 className="text-lg font-bold text-slate-900">
              Vérifiez votre adresse e-mail
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              Un lien de confirmation a été envoyé à{' '}
              <span className="font-mono font-semibold text-slate-900">
                {user.email}
              </span>
              . Cliquez dessus pour activer votre accès sécurisé à B.O.C.
            </p>
          </div>
          {verifyFeedback && (
            <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900">
              {verifyFeedback}
            </div>
          )}
          <div className="space-y-2">
            <button
              type="button"
              disabled={verifyBusy}
              onClick={() => {
                setVerifyBusy(true);
                setVerifyFeedback(null);
                void (async () => {
                  try {
                    await user.reload();
                    if (auth.currentUser?.emailVerified) {
                      await auth.currentUser.getIdToken(true);
                      window.location.reload();
                    } else {
                      setVerifyFeedback(
                        'Adresse pas encore confirmée. Ouvrez le lien reçu dans votre messagerie (pensez aux courriers indésirables).'
                      );
                    }
                  } catch {
                    setVerifyFeedback(
                      'Impossible de vérifier le statut pour le moment. Réessayez.'
                    );
                  } finally {
                    setVerifyBusy(false);
                  }
                })();
              }}
              className="w-full px-4 py-2.5 rounded-xl bg-gradient-to-r from-blue-700 to-sky-600 text-xs font-semibold text-white hover:from-blue-800 hover:to-sky-700 disabled:opacity-60 transition-all cursor-pointer"
            >
              J’ai validé mon e-mail — Continuer
            </button>
            <button
              type="button"
              disabled={verifyBusy}
              onClick={() => {
                setVerifyBusy(true);
                setVerifyFeedback(null);
                void (async () => {
                  try {
                    await sendEmailVerification(user);
                    setVerifyFeedback('Nouveau lien de confirmation envoyé.');
                  } catch {
                    setVerifyFeedback(
                      'Impossible de renvoyer l’e-mail immédiatement. Patientez une minute.'
                    );
                  } finally {
                    setVerifyBusy(false);
                  }
                })();
              }}
              className="w-full px-4 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 disabled:opacity-60 transition-colors cursor-pointer"
            >
              Renvoyer le lien de confirmation
            </button>
            <button
              type="button"
              onClick={() => void signOut(auth)}
              className="w-full px-4 py-2 rounded-xl text-xs font-semibold text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
            >
              Changer de compte / Se déconnecter
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (
    !authReady ||
    (user &&
      (!accessChecked ||
        (!isAuthorizedUser && !incomingGrantsChecked) ||
        (loadingProfile && !profileError && isAuthorizedUser)))
  ) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-[#071430] via-[#0B1F4D] to-[#08173A] flex flex-col items-center justify-center gap-4 p-6">
        <div className="w-16 h-16 rounded-2xl overflow-hidden ring-1 ring-sky-300/40 bg-[#0A4AB2] shadow-xl">
          <img
            src="src/assets/images/boc_travaux_emblem_v3_1798018384356.jpg"
            alt="Logo B.O.C"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
        <div className="text-sm font-medium text-sky-100">
          Chargement de B.O.C...
        </div>
      </div>
    );
  }

  if (user && accessChecked && !isAuthorizedUser) {
    const activeIncomingGrants = incomingConductorGrants.filter(
      (g) => g.enabled && g.expiresAtMs > Date.now()
    );
    if (activeIncomingGrants.length > 0) {
      return (
        <ConductorPortalView
          userEmail={user.email || ''}
          userDisplayName={user.displayName || user.email || 'Conducteur'}
          grants={activeIncomingGrants}
          onSignOut={() => {
            void signOut(auth);
          }}
        />
      );
    }
    const isBlocked = Boolean(ownAccessEntry && !ownAccessEntry.enabled);
    return (
      <div className="min-h-screen bg-gradient-to-br from-[#071430] via-[#0E275E] to-[#081A42] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-2xl border border-white/20 p-7 space-y-5 text-center">
          <div className="w-14 h-14 mx-auto rounded-2xl overflow-hidden ring-2 ring-red-200 shadow-md bg-[#0A4AB2]">
            <img
              src="src/assets/images/boc_travaux_emblem_v3_1798018384356.jpg"
              alt="Logo B.O.C"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-bold text-slate-900">
              {isBlocked
                ? 'Accès B.O.C suspendu'
                : 'Accès B.O.C non autorisé'}
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              Le compte{' '}
              <span className="font-mono font-semibold text-slate-900">
                {user.email}
              </span>{' '}
              {isBlocked
                ? 'a été temporairement bloqué par un administrateur.'
                : 'n’est pas encore autorisé dans les paramètres d’accès B.O.C.'}
            </p>
            <p className="text-[11px] text-slate-500">
              Demandez à un administrateur ({ROOT_ADMIN_CONFIGS.map((c) => c.email).join(' / ')}) d’activer cette adresse dans B.O.C → Paramètres → Gestion des accès.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void signOut(auth)}
            className="w-full px-4 py-2.5 rounded-xl bg-gradient-to-r from-blue-700 to-sky-600 text-xs font-semibold text-white hover:from-blue-800 hover:to-sky-700 shadow-sm transition-all"
          >
            Changer de compte / Se déconnecter
          </button>
        </div>
      </div>
    );
  }

  if (user && !controller) {
    if (profileError) {
      return (
        <div className="min-h-screen bg-gradient-to-br from-[#071430] via-[#0B1F4D] to-[#08173A] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-2xl shadow-2xl p-6 space-y-4 text-center">
            <h2 className="text-base font-bold text-slate-900">
              Chargement interrompu
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              {profileError}
            </p>
            <div className="flex items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 rounded-xl bg-blue-700 text-xs font-semibold text-white hover:bg-blue-800 transition-colors"
              >
                Réessayer
              </button>
              <button
                type="button"
                onClick={() => void signOut(auth)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
              >
                Se déconnecter
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="min-h-screen bg-gradient-to-br from-[#071430] via-[#0B1F4D] to-[#08173A] flex flex-col items-center justify-center gap-4 p-6">
        <div className="w-16 h-16 rounded-2xl overflow-hidden ring-1 ring-sky-300/40 bg-[#0A4AB2] shadow-xl">
          <img
            src="src/assets/images/boc_travaux_emblem_v3_1798018384356.jpg"
            alt="Logo B.O.C"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
        <div className="text-sm font-medium text-sky-100">
          Chargement de B.O.C...
        </div>
      </div>
    );
  }

  if (!user || !controller) {
    return <LoginGate />;
  }

  const uid = workspaceUid || user.uid;
  const effectiveDisplayName =
    ownAccessEntry?.displayName?.trim() ||
    (isRootAdminEmail(userEmailNormalized)
      ? 'Fabien Pirquin'
      : controller.displayName || controller.email);
  const effectiveController: ControllerProfile = {
    ...controller,
    displayName: effectiveDisplayName,
  };

  const filterByProject = <T extends { projectId: string }>(items: T[]): T[] =>
    selectedProjectId === 'all'
      ? items
      : items.filter(
          (item) =>
            item.projectId === selectedProjectId || item.projectId === 'general'
        );

  const handleAddTodo = async (todo: Omit<TodoItem, 'id'>) => {
    const id = `todo-${Date.now()}`;
    const path = `controllers/${uid}/todos/${id}`;
    try {
      await setDoc(doc(db, 'controllers', uid, 'todos', id), {
        ownerUid: uid,
        projectId: todo.projectId || 'general',
        title: todo.title.slice(0, 240),
        details: (todo.details || '').slice(0, 1000),
        priority: todo.priority,
        done: todo.done,
        dueDate: todo.dueDate.slice(0, 20),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      showNotice('Tâche ajoutée.');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  };

  const handleUpdateTodo = async (
    id: string,
    patch: Partial<
      Pick<
        TodoItem,
        'projectId' | 'title' | 'details' | 'priority' | 'done' | 'dueDate'
      >
    >
  ) => {
    const path = `controllers/${uid}/todos/${id}`;
    try {
      await updateDoc(doc(db, 'controllers', uid, 'todos', id), {
        ...(patch.projectId !== undefined
          ? { projectId: patch.projectId || 'general' }
          : {}),
        ...(patch.title !== undefined
          ? { title: patch.title.slice(0, 240) }
          : {}),
        ...(patch.details !== undefined
          ? { details: patch.details.slice(0, 1000) }
          : {}),
        ...(patch.priority !== undefined ? { priority: patch.priority } : {}),
        ...(patch.done !== undefined ? { done: patch.done } : {}),
        ...(patch.dueDate !== undefined
          ? { dueDate: patch.dueDate.slice(0, 20) }
          : {}),
        updatedAt: serverTimestamp(),
      });
      showNotice('Tâche mise à jour.');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  };

  const handleToggleTodoDone = async (id: string, done: boolean) => {
    const path = `controllers/${uid}/todos/${id}`;
    try {
      await updateDoc(doc(db, 'controllers', uid, 'todos', id), {
        done,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  };

  const handleDeleteTodo = async (id: string) => {
    const path = `controllers/${uid}/todos/${id}`;
    try {
      await deleteDoc(doc(db, 'controllers', uid, 'todos', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  };

  const handleChangeProjectColor = async (projectId: string, color: string) => {
    const path = `controllers/${uid}/projects/${projectId}`;
    try {
      await updateDoc(doc(db, 'controllers', uid, 'projects', projectId), {
        color: safeHexColor(color, PROJECT_COLOR_PALETTE[0].hex),
        updatedAt: serverTimestamp(),
      });
      showNotice('Couleur du chantier mise à jour.');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  };

  const handleUpdateProjectDates = async (
    projectId: string,
    startDate: string,
    estimatedEndDate: string
  ) => {
    const path = `controllers/${uid}/projects/${projectId}`;
    try {
      await updateDoc(doc(db, 'controllers', uid, 'projects', projectId), {
        startDate: safeDateStr(startDate, '2026-09-01'),
        estimatedEndDate: safeDateStr(estimatedEndDate, '2027-02-28'),
        updatedAt: serverTimestamp(),
      });
      showNotice('Dates du planning mises à jour.');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  };

  const handleUpsertProject = async (
    proj: Omit<Project, 'id'> & { id?: string },
    options?: { silent?: boolean }
  ): Promise<string | null> => {
    const id = sanitizeFirestoreId(proj.id || `proj-${Date.now()}`, 'proj');
    let isExisting = Boolean(proj.id && projects.some((p) => p.id === proj.id));
    const path = `controllers/${uid}/projects/${id}`;
    const start = safeDateStr(proj.startDate, '2026-09-01');
    const end = safeDateStr(proj.estimatedEndDate, '2027-02-28');
    const remainingDays = Math.max(
      -3650,
      Math.min(10000, Math.round(finiteNum(proj.delaiRestantJours, 0)))
    );
    const contractualEnd = safeDateStr(
      proj.contractualEndDate,
      remainingDays !== 0 ? addDaysFromToday(remainingDays) : end
    );
    const safeCode = (proj.code || 'CH').trim().slice(0, 64) || 'CH';
    const safeName = (proj.name || safeCode).trim().slice(0, 180) || safeCode;
    const safeCommune = (proj.commune || 'Chantier').trim().slice(0, 100) || 'Chantier';
    const safeMarche = Math.max(0, finiteNum(proj.marcheTotalReviseEur, 0));
    const safeCumul = Math.max(0, finiteNum(proj.cumulEaValidesEur, 0));
    const safeEa = Math.max(0, finiteNum(proj.eaEnCoursEur, 0));
    try {
      const projRef = doc(db, 'controllers', uid, 'projects', id);
      if (proj.id) {
        const snap = await getDoc(projRef);
        isExisting = snap.exists();
      } else {
        isExisting = false;
      }
      if (isExisting) {
        await updateDoc(projRef, {
          code: safeCode,
          name: safeName,
          commune: safeCommune,
          color: safeHexColor(proj.color, PROJECT_COLOR_PALETTE[0].hex),
          marcheTotalReviseEur: safeMarche,
          cumulEaValidesEur: safeCumul,
          eaEnCoursEur: safeEa,
          eaEnCoursCoche: Boolean(proj.eaEnCoursCoche),
          delaiRestantJours: remainingDays,
          startDate: start,
          contractualEndDate: contractualEnd,
          estimatedEndDate: end,
          updatedAt: serverTimestamp(),
        });
        if (!options?.silent) showNotice(`Chantier ${safeCode} mis à jour.`);
      } else {
        await setDoc(projRef, {
          ownerUid: uid,
          code: safeCode,
          name: safeName,
          commune: safeCommune,
          color: safeHexColor(proj.color, PROJECT_COLOR_PALETTE[0].hex),
          marcheTotalReviseEur: safeMarche,
          cumulEaValidesEur: safeCumul,
          eaEnCoursEur: safeEa,
          eaEnCoursCoche: Boolean(proj.eaEnCoursCoche),
          delaiRestantJours: remainingDays,
          startDate: start,
          contractualEndDate: contractualEnd,
          estimatedEndDate: end,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        if (!options?.silent) showNotice(`Chantier ${safeCode} ajouté.`);
      }
      return id;
    } catch (error) {
      handleFirestoreError(
        error,
        isExisting ? OperationType.UPDATE : OperationType.CREATE,
        path
      );
      return null;
    }
  };

  const handleDeleteProject = async (projectId: string) => {
    const path = `controllers/${uid}/projects/${projectId}`;
    try {
      const refsToDelete = [
        ...pcBudgetLines
          .filter((l) => l.projectId === projectId)
          .map((l) => doc(db, 'controllers', uid, 'pcBudgetLines', l.id)),
        ...pcTroncons
          .filter((t) => t.projectId === projectId)
          .map((t) => doc(db, 'controllers', uid, 'pcTroncons', t.id)),
        ...pcCarnetStates
          .filter((s) => s.projectId === projectId)
          .map((s) => doc(db, 'controllers', uid, 'pcCarnetStates', s.id)),
        ...pcMeasurements
          .filter((m) => m.projectId === projectId)
          .map((m) => doc(db, 'controllers', uid, 'pcMeasurements', m.id)),
        ...pcEaStatements
          .filter((e) => e.projectId === projectId)
          .map((e) => doc(db, 'controllers', uid, 'pcEaStatements', e.id)),
        ...pcDelayEvents
          .filter((d) => d.projectId === projectId)
          .map((d) => doc(db, 'controllers', uid, 'pcDelayEvents', d.id)),
        ...(pcDossiers.some((d) => d.projectId === projectId)
          ? [doc(db, 'controllers', uid, 'pcDossiers', projectId)]
          : []),
        ...calendarEntries
          .filter((c) => c.projectId === projectId && c.source === 'project-controler')
          .map((c) => doc(db, 'controllers', uid, 'calendarEntries', c.id)),
        ...jdtEntries
          .filter((j) => j.projectId === projectId)
          .map((j) => doc(db, 'controllers', uid, 'jdtEntries', j.id)),
        ...conductorGrants
          .filter((g) => g.projectId === projectId)
          .flatMap((g) => [
            doc(
              db,
              'controllers',
              uid,
              'projects',
              projectId,
              'conductorAccess',
              normalizeEmailLower(g.conductorEmail)
            ),
            doc(db, 'conductorDirectory', g.id),
          ]),
        doc(db, 'controllers', uid, 'projects', projectId),
      ];
      for (let i = 0; i < refsToDelete.length; i += 400) {
        const batch = writeBatch(db);
        refsToDelete.slice(i, i + 400).forEach((r) => batch.delete(r));
        await batch.commit();
      }

      if (selectedProjectId === projectId) {
        setSelectedProjectId('all');
      }
      showNotice('Chantier retiré du suivi.');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  };

  // --- Handlers natifs Project-Controler & Mes JDT + Cascade Prioritaire ---

  const triggerCascadeForProject = async (
    targetProject: Project,
    overrides?: {
      meta?: PcDossierMeta;
      delayEvents?: PcDelayEvent[];
      budgetLines?: PcBudgetLine[];
      eaStatements?: PcEaStatement[];
      recalcFinancials?: boolean;
    }
  ) => {
    const meta =
      overrides?.meta ??
      latestMetaByProjRef.current.get(targetProject.id) ??
      pcDossiers.find((d) => d.projectId === targetProject.id);
    const delayEvents =
      overrides?.delayEvents ??
      pcDelayEvents.filter((d) => d.projectId === targetProject.id);
    const budgetLines =
      overrides?.budgetLines ??
      pcBudgetLines.filter((l) => l.projectId === targetProject.id);
    const eaStatements =
      overrides?.eaStatements ??
      pcEaStatements.filter((e) => e.projectId === targetProject.id);

    return reconcileProjectPriorityCascade({
      uid,
      project: targetProject,
      meta,
      delayEvents,
      budgetLines,
      eaStatements,
      recalcFinancials: overrides?.recalcFinancials,
    });
  };

  const handleSaveDossierMeta = async (
    projectId: string,
    meta: Omit<PcDossierMeta, 'id' | 'projectId'>,
    options?: { silent?: boolean; skipCascade?: boolean }
  ) => {
    const safeProjectId = sanitizeFirestoreId(projectId, 'proj');
    const path = `controllers/${uid}/pcDossiers/${safeProjectId}`;
    const existingMeta = pcDossiers.find((d) => d.projectId === safeProjectId || d.projectId === projectId);
    const fullMeta: PcDossierMeta = {
      id: safeProjectId,
      projectId: safeProjectId,
      ...meta,
    };
    try {
      const ref = doc(db, 'controllers', uid, 'pcDossiers', safeProjectId);
      const snap = await getDoc(ref);
      const snapData = snap.exists() ? (snap.data() as Record<string, unknown>) : undefined;
      const cleanPeriods: JdtStandbyPeriod[] = (meta.standbyPeriods ?? existingMeta?.standbyPeriods ?? [])
        .slice(0, 20)
        .map((sp, i) => ({
          id: sanitizeFirestoreId(sp.id || `sp-${i}`, 'sp'),
          kind: (sp.kind === 'jc' ? 'jc' : 'standby') as 'jc' | 'standby',
          startDate: /^\d{4}-\d{2}-\d{2}$/.test(sp.startDate) ? sp.startDate : '',
          endDate: /^\d{4}-\d{2}-\d{2}$/.test(sp.endDate) ? sp.endDate : '',
          resumeDate: /^\d{4}-\d{2}-\d{2}$/.test(sp.resumeDate) ? sp.resumeDate : '',
          note: String(sp.note || '').slice(0, 200),
        }));
      const payload = {
        entrepriseNom: (meta.entrepriseNom ?? '').slice(0, 160),
        entrepriseAdresse: (meta.entrepriseAdresse ?? '').slice(0, 240),
        adresseChantier: (meta.adresseChantier ?? '').slice(0, 240),
        preposeSurveillance: (meta.preposeSurveillance ?? '').slice(0, 120),
        horaireDebut: normalizeTimeStr(meta.horaireDebut, '07:30'),
        horaireFin: normalizeTimeStr(meta.horaireFin, '16:00'),
        osDate: /^\d{4}-\d{2}-\d{2}$/.test(meta.osDate || '') ? meta.osDate : '',
        baseDelai: Math.max(0, Math.min(10000, Math.round(finiteNum(meta.baseDelai, 0)))),
        uniteDelai: meta.uniteDelai === 'JC' ? 'JC' : 'JO',
        dateMes: /^\d{4}-\d{2}-\d{2}$/.test(meta.dateMes || '') ? meta.dateMes : '',
        tvaRate: Math.max(0, Math.min(100, finiteNum(meta.tvaRate, 21))),
        notesAdmin: (meta.notesAdmin ?? '').slice(0, 2000),
        references: (meta.references ?? existingMeta?.references ?? '').slice(0, 250),
        pseudo: (meta.pseudo ?? existingMeta?.pseudo ?? '').slice(0, 80),
        mo: (meta.mo ?? existingMeta?.mo ?? '').slice(0, 180),
        auteur: (meta.auteur ?? existingMeta?.auteur ?? '').slice(0, 180),
        controleur: (meta.controleur ?? existingMeta?.controleur ?? '').slice(0, 120),
        jdtStatus: (
          meta.jdtStatus ?? existingMeta?.jdtStatus ?? 'active'
        ) as JdtChantierStatus,
        standbySince: /^\d{4}-\d{2}-\d{2}$/.test(
          meta.standbySince ?? existingMeta?.standbySince ?? ''
        )
          ? (meta.standbySince ?? existingMeta?.standbySince ?? '')
          : '',
        closedAt: /^\d{4}-\d{2}-\d{2}$/.test(
          meta.closedAt ?? existingMeta?.closedAt ?? ''
        )
          ? (meta.closedAt ?? existingMeta?.closedAt ?? '')
          : '',
        mesDuree: Math.max(
          0,
          Math.min(5000, finiteNum(meta.mesDuree ?? existingMeta?.mesDuree, 0))
        ),
        mesUnite: (meta.mesUnite ?? existingMeta?.mesUnite) === 'JC' ? 'JC' : 'JO',
        finCalendrier: /^\d{4}-\d{2}-\d{2}$/.test(
          meta.finCalendrier ?? existingMeta?.finCalendrier ?? ''
        )
          ? (meta.finCalendrier ?? existingMeta?.finCalendrier ?? '')
          : '',
        compteurTroncons: Math.max(
          0,
          Math.min(
            100000,
            Math.round(finiteNum(meta.compteurTroncons ?? existingMeta?.compteurTroncons, 0))
          )
        ),
        ordreTroncons: Math.max(
          0,
          Math.min(
            100000,
            Math.round(finiteNum(meta.ordreTroncons ?? existingMeta?.ordreTroncons, 0))
          )
        ),
        standbyPeriods: cleanPeriods,
        updatedAt: serverTimestamp(),
      };
      if (
        snap.exists() &&
        isExistingDocUpdateCompatible(
          snapData,
          uid,
          safeProjectId,
          ALLOWED_PC_DOSSIER_KEYS
        )
      ) {
        try {
          await updateDoc(ref, payload);
        } catch {
          await deleteDoc(ref).catch(() => {});
          await setDoc(ref, {
            ownerUid: uid,
            projectId: safeProjectId,
            ...payload,
            createdAt: serverTimestamp(),
          });
        }
      } else {
        if (snap.exists()) {
          await deleteDoc(ref).catch(() => {});
        }
        await setDoc(ref, {
          ownerUid: uid,
          projectId: safeProjectId,
          ...payload,
          createdAt: serverTimestamp(),
        });
      }
      latestMetaByProjRef.current.set(safeProjectId, fullMeta);
      let stoppedGrantsCount = 0;
      if (fullMeta.jdtStatus === 'archived') {
        const grantsToStop = conductorGrants.filter(
          (g) => (g.projectId === safeProjectId || g.projectId === projectId) && g.enabled
        );
        if (grantsToStop.length > 0) {
          const stopBatch = writeBatch(db);
          grantsToStop.forEach((g) => {
            const emailLower = normalizeEmailLower(g.conductorEmail);
            stopBatch.update(
              doc(
                db,
                'controllers',
                uid,
                'projects',
                g.projectId,
                'conductorAccess',
                emailLower
              ),
              { enabled: false, updatedAt: serverTimestamp() }
            );
            stopBatch.update(doc(db, 'conductorDirectory', g.id), {
              enabled: false,
              updatedAt: serverTimestamp(),
            });
          });
          await stopBatch.commit();
          stoppedGrantsCount = grantsToStop.length;
        }
      }
      const proj = projects.find((p) => p.id === safeProjectId || p.id === projectId);
      if (proj && !options?.skipCascade) {
        await enqueueSync(() =>
          triggerCascadeForProject(proj, { meta: fullMeta })
        );
      }
      if (!options?.silent) {
        showNotice(
          stoppedGrantsCount > 0
            ? `Dossier archivé et ${stoppedGrantsCount} accès conducteur${stoppedGrantsCount > 1 ? 's' : ''} stoppé${stoppedGrantsCount > 1 ? 's' : ''}.`
            : 'Dossier synchronisé.'
        );
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  };

  const handleUpsertBudgetLine = async (
    line: Omit<PcBudgetLine, 'id'> & { id?: string }
  ) => {
    const id = sanitizeFirestoreId(line.id || `pcline-${Date.now()}`, 'pcline');
    let isExisting = Boolean(
      line.id && pcBudgetLines.some((l) => l.id === id || l.id === line.id)
    );
    const path = `controllers/${uid}/pcBudgetLines/${id}`;
    const savedLine: PcBudgetLine = { ...line, id };
    try {
      const ref = doc(db, 'controllers', uid, 'pcBudgetLines', id);
      if (!isExisting && line.id) {
        const snap = await getDoc(ref);
        isExisting = snap.exists();
      }
      const safePoste = (line.poste || '').trim().slice(0, 40) || 'P';
      const safeLibelle = (line.libelle || safePoste).trim().slice(0, 300) || safePoste;
      const common = {
        kind: (line.kind === 'avenant' ? 'avenant' : '3p') as PcBudgetKind,
        poste: safePoste,
        libelle: safeLibelle,
        unite: (line.unite || 'u').slice(0, 24),
        qtePrevue: Math.max(0, finiteNum(line.qtePrevue, 0)),
        pu: Math.max(0, finiteNum(line.pu, 0)),
        qteRealisee: Math.max(0, finiteNum(line.qteRealisee, 0)),
        sortOrder: Math.max(0, finiteNum(line.sortOrder, 0)),
        ref: (line.ref || '').slice(0, 80),
        code: (line.code || '').slice(0, 80),
        remarques: (line.remarques || '').slice(0, 2000),
        avenantType: (line.avenantType || '').slice(0, 24),
        updatedAt: serverTimestamp(),
      };
      if (isExisting) {
        await updateDoc(ref, common);
      } else {
        await setDoc(ref, {
          ownerUid: uid,
          projectId: line.projectId,
          ...common,
          createdAt: serverTimestamp(),
        });
      }
      const proj = projects.find((p) => p.id === line.projectId);
      if (proj) {
        const nextLines = [
          ...pcBudgetLines.filter((l) => l.projectId === line.projectId && l.id !== id),
          savedLine,
        ];
        await enqueueSync(() =>
          triggerCascadeForProject(proj, {
            budgetLines: nextLines,
            recalcFinancials: true,
          })
        );
      }
      showNotice('Bordereau mis à jour.');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  };

  const handleReplaceProjectBudgetLines = async (
    projectId: string,
    lines: PcBudgetLine[]
  ) => {
    const path = `controllers/${uid}/pcBudgetLines`;
    try {
      const liveSnap = await getDocs(
        query(
          collection(db, 'controllers', uid, 'pcBudgetLines'),
          where('ownerUid', '==', uid)
        )
      );
      const existingById = new Map<string, Record<string, unknown>>();
      const projectExistingIds = new Set<string>();
      liveSnap.docs.forEach((d) => {
        const data = d.data() as Record<string, unknown>;
        existingById.set(d.id, data);
        if (data.projectId === projectId) projectExistingIds.add(d.id);
      });
      const usedLineIds = new Set<string>();
      const normalizedLines = lines.map((l, idx) => ({
        ...l,
        id: dedupeDocId(usedLineIds, l.id || `pcline-${projectId}-${idx}`, 'pcline'),
      }));
      const newIds = new Set(normalizedLines.map((l) => l.id));
      const preDeleteOps: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
      const updateOps: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
      const createOps: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
      normalizedLines.forEach((l, idx) => {
        const ref = doc(db, 'controllers', uid, 'pcBudgetLines', l.id);
        const safePoste = sliceCodepoints((l.poste || '').trim(), 40) || 'P';
        const safeLibelle =
          sliceCodepoints((l.libelle || safePoste).trim(), 300) || safePoste;
        const common = {
          kind: (l.kind === 'avenant' ? 'avenant' : '3p') as PcBudgetKind,
          poste: safePoste,
          libelle: safeLibelle,
          unite: sliceCodepoints(l.unite || 'u', 24),
          qtePrevue: Math.max(0, finiteNum(l.qtePrevue, 0)) || 0,
          pu: Math.max(0, finiteNum(l.pu, 0)) || 0,
          qteRealisee: Math.max(0, finiteNum(l.qteRealisee, 0)) || 0,
          sortOrder: Math.max(0, finiteNum(l.sortOrder, idx + 1)) || 0,
          ref: sliceCodepoints(l.ref || '', 80),
          code: sliceCodepoints(l.code || '', 80),
          remarques: sliceCodepoints(l.remarques || '', 2000),
          avenantType: sliceCodepoints(l.avenantType || '', 24),
          updatedAt: serverTimestamp(),
        };
        const prevData = existingById.get(l.id);
        if (
          isExistingDocUpdateCompatible(
            prevData,
            uid,
            projectId,
            ALLOWED_PC_BUDGET_KEYS
          )
        ) {
          updateOps.push((b) => b.update(ref, common));
        } else {
          if (prevData) {
            preDeleteOps.push((b) => b.delete(ref));
          }
          createOps.push((b) =>
            b.set(ref, {
              ownerUid: uid,
              projectId,
              ...common,
              createdAt: serverTimestamp(),
            })
          );
        }
      });
      await commitSplitBatchActions(updateOps, createOps, preDeleteOps);
      const delOps = Array.from(projectExistingIds)
        .filter((eid) => !newIds.has(eid))
        .map((eid) => (b: ReturnType<typeof writeBatch>) =>
          b.delete(doc(db, 'controllers', uid, 'pcBudgetLines', eid))
        );
      for (let i = 0; i < delOps.length; i += 400) {
        const b = writeBatch(db);
        delOps.slice(i, i + 400).forEach((fn) => fn(b));
        await b.commit();
      }
      const proj = projects.find((p) => p.id === projectId);
      if (proj) {
        await enqueueSync(() =>
          triggerCascadeForProject(proj, {
            budgetLines: normalizedLines,
            recalcFinancials: true,
          })
        );
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  };

  const handleDeleteBudgetLine = async (id: string, projectId: string) => {
    const path = `controllers/${uid}/pcBudgetLines/${id}`;
    try {
      await deleteDoc(doc(db, 'controllers', uid, 'pcBudgetLines', id));
      const proj = projects.find((p) => p.id === projectId);
      if (proj) {
        const nextLines = pcBudgetLines.filter(
          (l) => l.projectId === projectId && l.id !== id
        );
        await enqueueSync(() =>
          triggerCascadeForProject(proj, {
            budgetLines: nextLines,
            recalcFinancials: true,
          })
        );
      }
      showNotice('Poste retiré du bordereau.');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  };

  const toTronconPayload = (
    t: Omit<PcTroncon, 'id'>,
    prevData?: Record<string, unknown>
  ) => {
    const numPos = (v: unknown, fb = 0) => Math.max(0, finiteNum(v, fb)) || 0;
    const nullablePos = (v: unknown) => {
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return null;
      return v === 0 ? 0 : v;
    };
    const ltVal = nullablePos(t.lt_force);
    const inspVal = nullablePos(t.insp_qte);
    const cetVal = nullablePos(t.cet_qte);
    return {
      ref: sliceCodepoints((t.ref || '').trim(), 40) || 'L1',
      ordreEncodage:
        Math.max(0, Math.min(100000, Math.round(finiteNum(t.ordreEncodage, 0)))) ||
        0,
      de: sliceCodepoints(t.de || '', 40),
      a: sliceCodepoints(t.a || '', 40),
      long: Math.max(0, Math.min(100000, finiteNum(t.long, 0))) || 0,
      p_amo: numPos(t.p_amo, 0),
      p_ava: numPos(t.p_ava, 0),
      sf: numPos(t.sf, 0),
      fond: numPos(t.fond, 0),
      rev: numPos(t.rev, 0),
      epExist: numPos(t.epExist, 0),
      natureTuyau: sliceCodepoints(t.natureTuyau || 'BA', 40) || 'BA',
      dn: numPos(t.dn, 0),
      diamExt: numPos(t.diamExt, 0),
      milieu: sliceCodepoints(t.milieu || 'TN', 40) || 'TN',
      remblaiType:
        sliceCodepoints(t.remblaiType || 'Terrain Naturel', 60) ||
        'Terrain Naturel',
      chauxPourcent:
        Math.max(0, Math.min(100, finiteNum(t.chauxPourcent, 0))) || 0,
      d9000Type: sliceCodepoints(t.d9000Type || '', 40),
      fait: t.fait !== false,
      ...(ltVal !== null
        ? { lt_force: ltVal }
        : prevData && 'lt_force' in prevData
        ? { lt_force: deleteField() }
        : {}),
      insp_porter: Boolean(t.insp_porter),
      ...(inspVal !== null
        ? { insp_qte: inspVal }
        : prevData && 'insp_qte' in prevData
        ? { insp_qte: deleteField() }
        : {}),
      cet_porter: Boolean(t.cet_porter),
      ...(cetVal !== null
        ? { cet_qte: cetVal }
        : prevData && 'cet_qte' in prevData
        ? { cet_qte: deleteField() }
        : {}),
      cet_porteeA: sliceCodepoints(t.cet_porteeA || '', 32),
      hasRocheux: Boolean(t.hasRocheux),
      rocheuxL: numPos(t.rocheuxL, 0),
      rocheuxP: numPos(t.rocheuxP, 0),
      hasCompact: Boolean(t.hasCompact),
      compactL: numPos(t.compactL, 0),
      compactP: numPos(t.compactP, 0),
      hasRemplacement: Boolean(t.hasRemplacement),
      remplacementL: numPos(t.remplacementL, 0),
      remplacementP: numPos(t.remplacementP, 0),
      hasBlindage: Boolean(t.hasBlindage),
      blindageL: numPos(t.blindageL, 0),
      blindageP: numPos(t.blindageP, 0),
      avecEnrobage: Boolean(t.avecEnrobage),
      cvAmoDint: numPos(t.cvAmoDint, 0),
      cvAmoH: numPos(t.cvAmoH, 0),
      cvAvaDint: numPos(t.cvAvaDint, 0),
      cvAvaH: numPos(t.cvAvaH, 0),
      updatedAt: serverTimestamp(),
    };
  };

  const ensureControllerProfileExists = async () => {
    const controllerRef = doc(db, 'controllers', uid);
    const snap = await getDoc(controllerRef);
    if (!snap.exists()) {
      const email = user?.email ?? 'controleur@inasep.local';
      const displayName = sliceCodepoints(
        user?.displayName ?? email.split('@')[0] ?? 'Contrôleur',
        120
      );
      await setDoc(controllerRef, {
        uid,
        email,
        displayName,
        jtdUrl: PERMANENT_URLS.jtd,
        inasepUrl: PERMANENT_URLS.inasep,
        sitesnapUrl: PERMANENT_URLS.sitesnap,
        linksLocked: true,
        calendarInviteEmails: [],
        boundAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  };

  const handleUpsertTroncon = async (
    troncon: Omit<PcTroncon, 'id'> & { id?: string }
  ) => {
    const id = sanitizeFirestoreId(troncon.id || `pctr-${Date.now()}`, 'pctr');
    const path = `controllers/${uid}/pcTroncons/${id}`;
    try {
      const ref = doc(db, 'controllers', uid, 'pcTroncons', id);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        const snapData = snap.data() as Record<string, unknown>;
        if (
          isExistingDocUpdateCompatible(
            snapData,
            uid,
            troncon.projectId,
            ALLOWED_PC_TRONCON_KEYS
          )
        ) {
          await updateDoc(ref, toTronconPayload(troncon, snapData));
          return;
        }
        await deleteDoc(ref);
      }
      await ensureControllerProfileExists();
      await setDoc(ref, {
        ownerUid: uid,
        projectId: troncon.projectId,
        ...toTronconPayload(troncon),
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  };

  const handleDeleteTroncon = async (id: string) => {
    const path = `controllers/${uid}/pcTroncons/${id}`;
    try {
      await deleteDoc(doc(db, 'controllers', uid, 'pcTroncons', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  };

  const areTronconPayloadsEqual = (
    prevData: Record<string, unknown> | undefined,
    payload: ReturnType<typeof toTronconPayload>
  ): boolean => {
    if (!prevData) return false;
    const optionalNumKeys: Array<'lt_force' | 'insp_qte' | 'cet_qte'> = [
      'lt_force',
      'insp_qte',
      'cet_qte',
    ];
    const payloadObj = payload as Record<string, unknown>;
    for (const key of optionalNumKeys) {
      const nextVal = payloadObj[key];
      const prevVal = prevData[key];
      if (typeof nextVal === 'number') {
        if (typeof prevVal !== 'number' || Math.abs(prevVal - nextVal) > 1e-9) {
          return false;
        }
      } else if (prevVal !== null && prevVal !== undefined) {
        return false;
      }
    }
    for (const [key, nextVal] of Object.entries(payload)) {
      if (
        key === 'updatedAt' ||
        key === 'lt_force' ||
        key === 'insp_qte' ||
        key === 'cet_qte'
      ) {
        continue;
      }
      const prevVal = prevData[key];
      if (typeof nextVal === 'number') {
        if (typeof prevVal !== 'number' || Math.abs(prevVal - nextVal) > 1e-9) {
          return false;
        }
      } else if (prevVal !== nextVal) {
        return false;
      }
    }
    return true;
  };

  const handleReplaceProjectTroncons = async (
    projectId: string,
    troncons: PcTroncon[],
    options?: { continueOnSingleError?: boolean }
  ): Promise<number> => {
    const path = `controllers/${uid}/pcTroncons`;
    try {
      await ensureControllerProfileExists();
      const tronconsQuery = query(
        collection(db, 'controllers', uid, 'pcTroncons'),
        where('ownerUid', '==', uid)
      );
      const liveSnap = await getDocs(tronconsQuery);
      const existingById = new Map<string, Record<string, unknown>>();
      const projectExistingIds = new Set<string>();
      liveSnap.docs.forEach((d) => {
        const data = d.data() as Record<string, unknown>;
        existingById.set(d.id, data);
        if (data.projectId === projectId) projectExistingIds.add(d.id);
      });
      const safeProj = sanitizeFirestoreId(projectId, 'proj');
      const usedTronconIds = new Set<string>();
      const normalizedTroncons = troncons.map((t, idx) => {
        const cleanRef = String(t.ref || `L${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '');
        const fallbackId = `pctr-${safeProj}-${cleanRef || idx}`;
        return {
          ...t,
          id: dedupeDocId(usedTronconIds, t.id || fallbackId, 'pctr'),
        };
      });
      const newIds = new Set(normalizedTroncons.map((t) => t.id));
      const preDeleteOps: SplitBatchOp[] = [];
      const updateOps: SplitBatchOp[] = [];
      const createOps: SplitBatchOp[] = [];

      normalizedTroncons.forEach((t) => {
        const ref = doc(db, 'controllers', uid, 'pcTroncons', t.id);
        const prevData = existingById.get(t.id);
        const compatible = isExistingDocUpdateCompatible(
          prevData,
          uid,
          projectId,
          ALLOWED_PC_TRONCON_KEYS
        );
        const createPayload = toTronconPayload(t);
        if (compatible && areTronconPayloadsEqual(prevData, createPayload)) {
          return;
        }
        if (compatible) {
          const updatePayload = toTronconPayload(t, prevData);
          updateOps.push({
            id: t.id,
            write: (b) => b.update(ref, updatePayload),
            recover: async () => {
              await deleteDoc(ref).catch(() => {});
              await setDoc(ref, {
                ownerUid: uid,
                projectId,
                ...createPayload,
                createdAt: serverTimestamp(),
              });
            },
            debugPayload: () => ({ mode: 'update', projectId, ...updatePayload }),
          });
        } else {
          if (prevData) {
            preDeleteOps.push({ id: t.id, write: (b) => b.delete(ref) });
          }
          createOps.push({
            id: t.id,
            write: (b) =>
              b.set(ref, {
                ownerUid: uid,
                projectId,
                ...createPayload,
                createdAt: serverTimestamp(),
              }),
            debugPayload: () => ({ mode: 'create', projectId, ...createPayload }),
          });
        }
      });

      if (createOps.length > 0) {
        const projRef = doc(db, 'controllers', uid, 'projects', projectId);
        const projServerSnap = await getDoc(projRef);
        if (!projServerSnap.exists()) {
          const localProj = projects.find((p) => p.id === projectId);
          await handleUpsertProject(
            localProj ?? {
              id: projectId,
              code: projectId.slice(0, 64),
              name: projectId.slice(0, 180),
              commune: 'Chantier',
              color: PROJECT_COLOR_PALETTE[0].hex,
              marcheTotalReviseEur: 0,
              cumulEaValidesEur: 0,
              eaEnCoursEur: 0,
              eaEnCoursCoche: false,
              delaiRestantJours: 0,
              startDate: '2026-09-01',
              contractualEndDate: '2027-02-28',
              estimatedEndDate: '2027-02-28',
            },
            { silent: true }
          );
        }
      }

      const failedIds = new Set<string>();
      const failedCount = await commitSplitBatchActions(
        updateOps,
        createOps,
        preDeleteOps,
        {
          continueOnSingleError: options?.continueOnSingleError,
          label: 'pcTroncons',
          createChunkSize: 1,
          onFailedId: (id) => failedIds.add(id),
          onPermissionDeniedDiag: async (failedDocId) => {
            const [cSnap, pSnap, tSnap] = await Promise.all([
              getDocFromServer(doc(db, 'controllers', uid)).catch(() => null),
              getDocFromServer(doc(db, 'controllers', uid, 'projects', projectId)).catch(() => null),
              getDocFromServer(doc(db, 'controllers', uid, 'pcTroncons', failedDocId)).catch(() => null),
            ]);
            return {
              uid,
              authUid: auth.currentUser?.uid || null,
              emailVerified: auth.currentUser?.emailVerified ?? null,
              projectId,
              failedDocId,
              controllerExistsOnServer: cSnap ? cSnap.exists() : 'err',
              projectExistsOnServer: pSnap ? pSnap.exists() : 'err',
              tronconExistsOnServer: tSnap ? tSnap.exists() : 'err',
            };
          },
        }
      );

      const skipWipeOnTotalFailure =
        normalizedTroncons.length > 0 && failedCount >= normalizedTroncons.length;
      const dels = skipWipeOnTotalFailure
        ? []
        : Array.from(projectExistingIds)
            .filter((eid) => !newIds.has(eid) && !failedIds.has(eid))
            .map((eid) => doc(db, 'controllers', uid, 'pcTroncons', eid));
      const failedDels =
        dels.length > 0
          ? await commitDeleteRefsWithFallback(
              dels,
              options?.continueOnSingleError
            )
          : 0;
      return failedCount + failedDels;
    } catch (error) {
      if (options?.continueOnSingleError) {
        console.warn('[B.O.C] Erreur handleReplaceProjectTroncons :', error);
        return troncons.length || 1;
      }
      handleFirestoreError(error, OperationType.WRITE, path);
      return 0;
    }
  };

  const toCarnetStatePayload = (s: Omit<PcCarnetState, 'id'>) => ({
    stateType: s.stateType,
    key: sliceCodepoints((s.key || '').trim(), 140) || 'state',
    posteId: sliceCodepoints(s.posteId || '', 80),
    libelle: sliceCodepoints(s.libelle || '', 300),
    unite: sliceCodepoints(s.unite || '', 24),
    formuleTxt: sliceCodepoints(s.formuleTxt || '', 600),
    quantite: finiteNum(s.quantite, 0) || 0,
    qteSnapshot: finiteNum(s.qteSnapshot, 0) || 0,
    valNum: finiteNum(s.valNum, 0) || 0,
    valNum2: finiteNum(s.valNum2, 0) || 0,
    porteeA: sliceCodepoints(s.porteeA || '', 32),
    coche: Boolean(s.coche),
    deverrouille: Boolean(s.deverrouille),
    ignored: Boolean(s.ignored),
    posteIdSnapshot: sliceCodepoints(s.posteIdSnapshot || '', 80),
    annotation: sliceCodepoints(s.annotation || '', 500),
    formuleSupplement: sliceCodepoints(s.formuleSupplement || '', 500),
    textValue: sliceCodepoints(s.textValue || '', 1000),
    layerKey: sliceCodepoints(s.layerKey || '', 60),
    lExpr: sliceCodepoints(s.lExpr || '', 120),
    wExpr: sliceCodepoints(s.wExpr || '', 120),
    eExpr: sliceCodepoints(s.eExpr || '', 120),
    l: finiteNum(s.l, 0) || 0,
    w: finiteNum(s.w, 0) || 0,
    e: finiteNum(s.e, 0) || 0,
    sortOrder: Math.max(0, finiteNum(s.sortOrder, 0)) || 0,
    updatedAt: serverTimestamp(),
  });

  const handleUpsertCarnetStates = async (
    projectId: string,
    states: PcCarnetState[],
    options?: {
      continueOnSingleError?: boolean;
      existingById?: Map<string, Record<string, unknown>>;
    }
  ): Promise<number> => {
    if (states.length === 0) return 0;
    const path = `controllers/${uid}/pcCarnetStates`;
    try {
      let existingById: Map<string, Record<string, unknown>>;
      if (options?.existingById) {
        existingById = options.existingById;
      } else {
        const liveSnap = await getDocs(
          query(
            collection(db, 'controllers', uid, 'pcCarnetStates'),
            where('ownerUid', '==', uid)
          )
        );
        existingById = new Map<string, Record<string, unknown>>();
        liveSnap.docs.forEach((d) => {
          existingById.set(d.id, d.data() as Record<string, unknown>);
        });
      }
      const usedStateIds = new Set<string>();
      const dedupedStates = states.map((s, idx) => ({
        ...s,
        id: dedupeDocId(usedStateIds, s.id || `pccs-${projectId}-${idx}`, 'pccs'),
      }));
      const preDeleteOps: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
      const updateOps: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
      const createOps: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
      dedupedStates.forEach((s) => {
        const ref = doc(db, 'controllers', uid, 'pcCarnetStates', s.id);
        const payload = toCarnetStatePayload(s);
        const prevData = existingById.get(s.id);
        if (
          isExistingDocUpdateCompatible(
            prevData,
            uid,
            projectId,
            ALLOWED_PC_CARNET_KEYS
          )
        ) {
          updateOps.push((b) => b.update(ref, payload));
        } else {
          if (prevData) {
            preDeleteOps.push((b) => b.delete(ref));
          }
          createOps.push((b) =>
            b.set(ref, {
              ownerUid: uid,
              projectId,
              ...payload,
              createdAt: serverTimestamp(),
            })
          );
        }
      });
      return await commitSplitBatchActions(updateOps, createOps, preDeleteOps, {
        continueOnSingleError: options?.continueOnSingleError,
        label: 'pcCarnetStates',
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
      return 0;
    }
  };

  const handleDeleteCarnetStates = async (
    ids: string[],
    options?: { continueOnSingleError?: boolean }
  ): Promise<number> => {
    if (ids.length === 0) return 0;
    const path = `controllers/${uid}/pcCarnetStates`;
    try {
      const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
      return await commitDeleteRefsWithFallback(
        uniqueIds.map((id) => doc(db, 'controllers', uid, 'pcCarnetStates', id)),
        options?.continueOnSingleError
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
      return 0;
    }
  };

  const handleSaveCheckCvState = async (state: PcCarnetState): Promise<void> => {
    const path = `controllers/${uid}/pcCarnetStates/${state.id}`;
    try {
      const ref = doc(db, 'controllers', uid, 'pcCarnetStates', state.id);
      const payload = toCarnetStatePayload(state);
      const existsInState = pcCarnetStates.some(
        (s) => s.id === state.id && s.projectId === state.projectId
      );
      if (existsInState) {
        await updateDoc(ref, payload);
      } else {
        await setDoc(ref, {
          ownerUid: uid,
          projectId: state.projectId,
          ...payload,
          createdAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  };

  const handleDeleteCheckCvState = async (stateId: string): Promise<void> => {
    const path = `controllers/${uid}/pcCarnetStates/${stateId}`;
    try {
      await deleteDoc(doc(db, 'controllers', uid, 'pcCarnetStates', stateId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  };

  const handleSaveCheckCvStatesBatch = async (states: PcCarnetState[]): Promise<void> => {
    if (states.length === 0) return;
    const path = `controllers/${uid}/pcCarnetStates`;
    try {
      const existingIds = new Set(pcCarnetStates.map((s) => `${s.id}::${s.projectId}`));
      const CHUNK = 400;
      for (let i = 0; i < states.length; i += CHUNK) {
        const slice = states.slice(i, i + CHUNK);
        const batch = writeBatch(db);
        for (const s of slice) {
          const ref = doc(db, 'controllers', uid, 'pcCarnetStates', s.id);
          const payload = toCarnetStatePayload(s);
          if (existingIds.has(`${s.id}::${s.projectId}`)) {
            batch.update(ref, payload);
          } else {
            batch.set(ref, {
              ownerUid: uid,
              projectId: s.projectId,
              ...payload,
              createdAt: serverTimestamp(),
            });
          }
        }
        await batch.commit();
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  };

  const handleUpsertMeasurement = async (
    meas: Omit<PcMeasurement, 'id'> & { id?: string }
  ) => {
    const id = sanitizeFirestoreId(meas.id || `pcmeas-${Date.now()}`, 'pcmeas');
    let isExisting = Boolean(
      meas.id && pcMeasurements.some((m) => m.id === id || m.id === meas.id)
    );
    const path = `controllers/${uid}/pcMeasurements/${id}`;
    try {
      const ref = doc(db, 'controllers', uid, 'pcMeasurements', id);
      if (!isExisting && meas.id) {
        const snap = await getDoc(ref);
        isExisting = snap.exists();
      }
      const common = {
        lineId: (meas.lineId || 'L').slice(0, 128),
        poste: (meas.poste || '').slice(0, 40),
        troncon: (meas.troncon || '').trim().slice(0, 160) || 'Tronçon',
        longueur: Math.max(0, finiteNum(meas.longueur, 0)),
        largeur: Math.max(0, finiteNum(meas.largeur, 0)),
        hauteur: Math.max(0, finiteNum(meas.hauteur, 0)),
        quantite: Math.max(0, finiteNum(meas.quantite, 0)),
        date: /^\d{4}-\d{2}-\d{2}$/.test(meas.date) ? meas.date : '',
        note: (meas.note || '').slice(0, 500),
        updatedAt: serverTimestamp(),
      };
      if (isExisting) {
        await updateDoc(ref, common);
      } else {
        await setDoc(ref, {
          ownerUid: uid,
          projectId: meas.projectId,
          ...common,
          createdAt: serverTimestamp(),
        });
      }
      showNotice('Mesure enregistrée.');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  };

  const handleDeleteMeasurement = async (id: string) => {
    const path = `controllers/${uid}/pcMeasurements/${id}`;
    try {
      await deleteDoc(doc(db, 'controllers', uid, 'pcMeasurements', id));
      showNotice('Mesure supprimée.');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  };

  const handleUpsertEaStatement = async (
    ea: Omit<PcEaStatement, 'id'> & { id?: string }
  ) => {
    const id = sanitizeFirestoreId(ea.id || `pcea-${Date.now()}`, 'pcea');
    let isExisting = Boolean(
      ea.id && pcEaStatements.some((e) => e.id === id || e.id === ea.id)
    );
    const path = `controllers/${uid}/pcEaStatements/${id}`;
    const savedEa: PcEaStatement = { ...ea, id };
    try {
      const ref = doc(db, 'controllers', uid, 'pcEaStatements', id);
      if (!isExisting && ea.id) {
        const snap = await getDoc(ref);
        isExisting = snap.exists();
      }
      const safeNum = Math.max(1, Math.min(10000, Math.round(finiteNum(ea.numero, 1))));
      const common = {
        numero: safeNum,
        indice: (ea.indice || `EA ${String(safeNum).padStart(2, '0')}`).slice(
          0,
          24
        ),
        date: /^\d{4}-\d{2}-\d{2}$/.test(ea.date) ? ea.date : '',
        montant: Math.max(0, finiteNum(ea.montant, 0)),
        statut: (ea.statut === 'valide' ? 'valide' : 'en_cours') as PcEaStatus,
        note: (ea.note || '').slice(0, 500),
        updatedAt: serverTimestamp(),
      };
      if (isExisting) {
        await updateDoc(ref, common);
      } else {
        await setDoc(ref, {
          ownerUid: uid,
          projectId: ea.projectId,
          ...common,
          createdAt: serverTimestamp(),
        });
      }

      if (Array.isArray(ea.detailParPoste)) {
        const oldDetails = pcCarnetStates.filter(
          (s) =>
            s.projectId === ea.projectId &&
            s.stateType === 'ea_detail' &&
            s.key === id
        );
        const usedDetailIds = new Set<string>();
        const detailStates: PcCarnetState[] = ea.detailParPoste.map((d, idx) => ({
          id: dedupeDocId(usedDetailIds, `eadet-${id}-${d.posteId}-${idx}`, 'eadet'),
          projectId: ea.projectId,
          stateType: 'ea_detail',
          key: id,
          posteId: (d.posteId || '').slice(0, 80),
          libelle: (d.posteLabel || '').slice(0, 300),
          unite: '',
          formuleTxt: '',
          quantite: finiteNum(d.qte, 0),
          qteSnapshot: finiteNum(d.qteOrigine ?? d.qte, 0),
          valNum: finiteNum(d.pu, 0),
          valNum2: finiteNum(d.montant, 0),
          porteeA: common.indice,
          coche: false,
          deverrouille: false,
          ignored: false,
          posteIdSnapshot: '',
          annotation: '',
          formuleSupplement: '',
          textValue: '',
          layerKey: '',
          lExpr: '',
          wExpr: '',
          eExpr: '',
          l: 0,
          w: 0,
          e: 0,
          sortOrder: idx + 1,
        }));
        const nextIds = new Set(detailStates.map((s) => s.id));
        const delIds = oldDetails.filter((o) => !nextIds.has(o.id)).map((o) => o.id);
        if (delIds.length > 0) await handleDeleteCarnetStates(delIds);
        if (detailStates.length > 0) {
          await handleUpsertCarnetStates(ea.projectId, detailStates);
        }
      }

      const proj = projects.find((p) => p.id === ea.projectId);
      if (proj) {
        const nextEas = [
          ...pcEaStatements.filter((e) => e.projectId === ea.projectId && e.id !== id),
          savedEa,
        ];
        await enqueueSync(() =>
          triggerCascadeForProject(proj, {
            eaStatements: nextEas,
            recalcFinancials: true,
          })
        );
      }
      showNotice('État d’avancement mis à jour.');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  };

  const handleDeleteEaStatement = async (id: string, projectId: string) => {
    const path = `controllers/${uid}/pcEaStatements/${id}`;
    try {
      await deleteDoc(doc(db, 'controllers', uid, 'pcEaStatements', id));
      const delIds = pcCarnetStates
        .filter(
          (s) =>
            s.projectId === projectId &&
            s.stateType === 'ea_detail' &&
            s.key === id
        )
        .map((s) => s.id);
      if (delIds.length > 0) {
        await handleDeleteCarnetStates(delIds);
      }
      const proj = projects.find((p) => p.id === projectId);
      if (proj) {
        const nextEas = pcEaStatements.filter(
          (e) => e.projectId === projectId && e.id !== id
        );
        await enqueueSync(() =>
          triggerCascadeForProject(proj, {
            eaStatements: nextEas,
            recalcFinancials: true,
          })
        );
      }
      showNotice('EA supprimé.');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  };

  const handleUpsertDelayEvent = async (
    ev: Omit<PcDelayEvent, 'id'> & { id?: string }
  ) => {
    const id = sanitizeFirestoreId(ev.id || `pcdel-${Date.now()}`, 'pcdel');
    let isExisting = Boolean(
      ev.id && pcDelayEvents.some((d) => d.id === id || d.id === ev.id)
    );
    const path = `controllers/${uid}/pcDelayEvents/${id}`;
    const savedEv: PcDelayEvent = { ...ev, id };
    try {
      const ref = doc(db, 'controllers', uid, 'pcDelayEvents', id);
      if (!isExisting && ev.id) {
        const snap = await getDoc(ref);
        isExisting = snap.exists();
      }
      const common = {
        kind: ev.kind,
        startDate: /^\d{4}-\d{2}-\d{2}$/.test(ev.startDate) ? ev.startDate : '',
        endDate: /^\d{4}-\d{2}-\d{2}$/.test(ev.endDate) ? ev.endDate : '',
        durationDays: Math.max(0, Math.min(5000, Math.round(finiteNum(ev.durationDays, 0)))),
        unite: (ev.unite === 'JC' ? 'JC' : 'JO') as PcDelayUnit,
        motif: (ev.motif || '').slice(0, 240),
        observation: (ev.observation || '').slice(0, 600),
        updatedAt: serverTimestamp(),
      };
      if (isExisting) {
        await updateDoc(ref, common);
      } else {
        await setDoc(ref, {
          ownerUid: uid,
          projectId: ev.projectId,
          ...common,
          createdAt: serverTimestamp(),
        });
      }
      const proj = projects.find((p) => p.id === ev.projectId);
      if (proj) {
        const nextEvents = [
          ...pcDelayEvents.filter((d) => d.projectId === ev.projectId && d.id !== id),
          savedEv,
        ];
        const cascadeRes = await enqueueSync(() =>
          triggerCascadeForProject(proj, { delayEvents: nextEvents })
        );
        showNotice(
          `Feuille de délai synchronisée (${cascadeRes.jdtUpdated} JDT, ${cascadeRes.calendarUpdated} Calendrier).`
        );
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  };

  const handleDeleteDelayEvent = async (id: string, projectId: string) => {
    const path = `controllers/${uid}/pcDelayEvents/${id}`;
    try {
      await deleteDoc(doc(db, 'controllers', uid, 'pcDelayEvents', id));
      const proj = projects.find((p) => p.id === projectId);
      if (proj) {
        const nextEvents = pcDelayEvents.filter(
          (d) => d.projectId === projectId && d.id !== id
        );
        await enqueueSync(() =>
          triggerCascadeForProject(proj, { delayEvents: nextEvents })
        );
      }
      showNotice('Feuille de délai mise à jour et retranscrite.');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  };

  const handleReplaceProjectDelayEvents = async (
    projectId: string,
    events: PcDelayEvent[]
  ) => {
    const path = `controllers/${uid}/pcDelayEvents`;
    try {
      const liveSnap = await getDocs(
        query(
          collection(db, 'controllers', uid, 'pcDelayEvents'),
          where('ownerUid', '==', uid)
        )
      );
      const existingById = new Map<string, PcDelayEvent>();
      const existingRawById = new Map<string, Record<string, unknown>>();
      liveSnap.docs.forEach((d) => {
        const data = d.data() as Record<string, unknown>;
        existingRawById.set(d.id, data);
        if (data.projectId === projectId) {
          existingById.set(d.id, {
            id: d.id,
            projectId,
            kind: data.kind as PcDelayEventKind,
            startDate: String(data.startDate || ''),
            endDate: String(data.endDate || ''),
            durationDays: Number(data.durationDays) || 0,
            unite: data.unite === 'JC' ? 'JC' : 'JO',
            motif: String(data.motif || ''),
            observation: String(data.observation || ''),
          });
        }
      });
      const usedIds = new Set<string>();
      const normalizedEvents: PcDelayEvent[] = events.map((ev, idx) => ({
        id: dedupeDocId(usedIds, ev.id || `pcdel-${projectId}-${idx}`, 'pcdel'),
        projectId,
        kind: ev.kind,
        startDate: /^\d{4}-\d{2}-\d{2}$/.test(ev.startDate) ? ev.startDate : '',
        endDate: /^\d{4}-\d{2}-\d{2}$/.test(ev.endDate) ? ev.endDate : '',
        durationDays: Math.max(0, Math.min(5000, Math.round(finiteNum(ev.durationDays, 0)))) || 0,
        unite: (ev.unite === 'JC' ? 'JC' : 'JO') as PcDelayUnit,
        motif: sliceCodepoints(ev.motif || '', 240),
        observation: sliceCodepoints(ev.observation || '', 600),
      }));
      const desiredIds = new Set(normalizedEvents.map((ev) => ev.id));

      const preDeleteOps: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
      const updateOps: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
      const createOps: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
      normalizedEvents.forEach((ev) => {
        const prev = existingById.get(ev.id);
        const prevRaw = existingRawById.get(ev.id);
        const compatible = isExistingDocUpdateCompatible(
          prevRaw,
          uid,
          projectId,
          ALLOWED_PC_DELAY_KEYS
        );
        if (
          compatible &&
          prev &&
          prev.kind === ev.kind &&
          prev.startDate === ev.startDate &&
          prev.endDate === ev.endDate &&
          prev.durationDays === ev.durationDays &&
          prev.unite === ev.unite &&
          prev.motif === ev.motif &&
          prev.observation === ev.observation
        ) {
          return;
        }
        const ref = doc(db, 'controllers', uid, 'pcDelayEvents', ev.id);
        const common = {
          kind: ev.kind,
          startDate: ev.startDate,
          endDate: ev.endDate,
          durationDays: ev.durationDays,
          unite: ev.unite,
          motif: ev.motif,
          observation: ev.observation,
          updatedAt: serverTimestamp(),
        };
        if (compatible) {
          updateOps.push((b) => b.update(ref, common));
        } else {
          if (prevRaw) preDeleteOps.push((b) => b.delete(ref));
          createOps.push((b) =>
            b.set(ref, {
              ownerUid: uid,
              projectId,
              ...common,
              createdAt: serverTimestamp(),
            })
          );
        }
      });

      await commitSplitBatchActions(updateOps, createOps, preDeleteOps);

      const delIds = Array.from(existingById.keys()).filter((id) => !desiredIds.has(id));
      for (let i = 0; i < delIds.length; i += 400) {
        const b = writeBatch(db);
        delIds.slice(i, i + 400).forEach((id) => {
          b.delete(doc(db, 'controllers', uid, 'pcDelayEvents', id));
        });
        await b.commit();
      }

      const proj = projects.find((p) => p.id === projectId);
      if (proj) {
        const cascadeRes = await enqueueSync(() =>
          triggerCascadeForProject(proj, { delayEvents: normalizedEvents })
        );
        if (cascadeRes.jdtUpdated > 0 || cascadeRes.calendarUpdated > 0) {
          showNotice(
            `Feuille de délai synchronisée (${cascadeRes.jdtUpdated} JDT, ${cascadeRes.calendarUpdated} Calendrier).`
          );
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  };

  const handleCreateJdt = async (entry: Omit<JdtEntry, 'id'>): Promise<string> => {
    const targetProjectId = (entry.projectId || 'general').trim() || 'general';
    const proj = projects.find((p) => p.id === targetProjectId);
    const meta = pcDossiers.find((d) => d.projectId === targetProjectId);
    const projDelays = pcDelayEvents.filter(
      (d) => d.projectId === targetProjectId
    );
    const priorityTarget = proj
      ? computeProjectDelaySummary(
          proj,
          meta,
          projDelays
        ).priorityJdtDesired.get(entry.date)
      : undefined;

    const id = priorityTarget
      ? sanitizeFirestoreId(`pcjdt-${targetProjectId}-${entry.date}`, 'pcjdt')
      : sanitizeFirestoreId(`jdt-${Date.now()}-${Math.floor(Math.random() * 1000)}`, 'jdt');
    const path = `controllers/${uid}/jdtEntries/${id}`;

    const cleanAtmo = Array.isArray(entry.etatAtmo)
      ? entry.etatAtmo
          .map((x) => sliceCodepoints(x, 60))
          .filter(Boolean)
          .slice(0, 12)
      : [];
    const cleanOuvriers = Array.isArray(entry.ouvriersList)
      ? entry.ouvriersList.slice(0, 15).map((r) => ({
          firme: sliceCodepoints(r.firme, 120),
          metier: sliceCodepoints(r.metier, 120),
          nbre: Math.max(0, Math.min(5000, Math.round(Number(r.nbre) || 0))),
        }))
      : [];
    const rawSpecial = priorityTarget
      ? priorityTarget.specialType
      : entry.specialType;
    const safeSpecialType: JdtSpecialType = VALID_JDT_SPECIAL_TYPES.includes(
      rawSpecial
    )
      ? rawSpecial
      : 'normal';
    const safeStatus: JdtStatus = VALID_JDT_STATUSES.includes(entry.status)
      ? entry.status
      : 'draft';

    let lastSigKeys: string[] = [];
    let lastBaseFields: Record<string, unknown> | null = null;
    try {
      const docRef = doc(db, 'controllers', uid, 'jdtEntries', id);
      const existingSnap = await getDoc(docRef);
      const baseFields = {
        date: safeDateStr(entry.date, toLocalIso(new Date())),
        ...(/^\d{4}-\d{2}-\d{2}$/.test(entry.periodStart || '')
          ? { periodStart: entry.periodStart || '' }
          : {}),
        periodEnd: /^\d{4}-\d{2}-\d{2}$/.test(entry.periodEnd || '')
          ? entry.periodEnd || ''
          : '',
        journalNum: Math.max(
          0,
          Math.min(100000, Math.round(Number(entry.journalNum) || 0))
        ),
        horaireDebut: normalizeTimeStr(entry.horaireDebut, '07:30'),
        horaireFin: normalizeTimeStr(entry.horaireFin, '16:00'),
        prepose: sliceCodepoints(entry.prepose, 120),
        tempMatin: sliceCodepoints(entry.tempMatin, 20),
        tempApresMidi: sliceCodepoints(entry.tempApresMidi, 20),
        meteo: sliceCodepoints(entry.meteo, 200),
        ...(cleanAtmo.length > 0 ? { etatAtmo: cleanAtmo } : {}),
        specialType: safeSpecialType,
        prioritySource: (priorityTarget ? 'feuille-delai' : 'manual') as
          | 'feuille-delai'
          | 'manual',
        ouvriersCount: Math.max(
          0,
          Math.min(5000, Math.round(Number(entry.ouvriersCount) || 0))
        ),
        ouvriersSummary: sliceCodepoints(entry.ouvriersSummary, 1000),
        ...(cleanOuvriers.length > 0 ? { ouvriersList: cleanOuvriers } : {}),
        travaux: sliceCodepoints(
          priorityTarget
            ? prependPriorityHeaderLine(entry.travaux, priorityTarget.travauxText, 5000)
            : entry.travaux,
          5000
        ),
        materiel: sliceCodepoints(entry.materiel, 2000),
        materiaux: sliceCodepoints(entry.materiaux, 2000),
        essais: sliceCodepoints(entry.essais, 2000),
        evenements: sliceCodepoints(entry.evenements, 2000),
        decisions: sliceCodepoints(entry.decisions, 2000),
        visites: sliceCodepoints(entry.visites, 1000),
        status: safeStatus,
        sigEntrepreneur: sliceCodepoints(entry.sigEntrepreneur, 120),
        sigSurveillant: sliceCodepoints(entry.sigSurveillant, 120),
        ...(entry.signedControleurAt
          ? { signedControleurAt: sliceCodepoints(entry.signedControleurAt, 40) }
          : {}),
        ...(entry.signedControleurName
          ? { signedControleurName: sliceCodepoints(entry.signedControleurName, 120) }
          : {}),
        ...(entry.signedControleurHash
          ? { signedControleurHash: sliceCodepoints(entry.signedControleurHash, 128) }
          : {}),
        ...(entry.signedControleurMethod &&
        normalizeJdtSigMethod(entry.signedControleurMethod)
          ? { signedControleurMethod: normalizeJdtSigMethod(entry.signedControleurMethod) }
          : {}),
        ...(entry.signedControleurEidVerified === true
          ? { signedControleurEidVerified: true }
          : {}),
        ...(entry.signedControleurCertSubject
          ? { signedControleurCertSubject: sliceCodepoints(entry.signedControleurCertSubject, 160) }
          : {}),
        ...(entry.signedControleurCertIssuer
          ? { signedControleurCertIssuer: sliceCodepoints(entry.signedControleurCertIssuer, 160) }
          : {}),
        ...(entry.signedControleurCertSerial
          ? { signedControleurCertSerial: sliceCodepoints(entry.signedControleurCertSerial, 80) }
          : {}),
        ...(entry.signedControleurCertThumbprint
          ? { signedControleurCertThumbprint: sliceCodepoints(entry.signedControleurCertThumbprint, 64) }
          : {}),
        ...(entry.signedControleurCertValidTo
          ? { signedControleurCertValidTo: sliceCodepoints(entry.signedControleurCertValidTo, 40) }
          : {}),
        ...(entry.signedControleurPdfSha256
          ? { signedControleurPdfSha256: sliceCodepoints(entry.signedControleurPdfSha256, 64) }
          : {}),
        ...(entry.signedLecteurAt
          ? { signedLecteurAt: sliceCodepoints(entry.signedLecteurAt, 40) }
          : {}),
        ...(entry.signedLecteurName
          ? { signedLecteurName: sliceCodepoints(entry.signedLecteurName, 120) }
          : {}),
        ...(entry.signedLecteurHash
          ? { signedLecteurHash: sliceCodepoints(entry.signedLecteurHash, 128) }
          : {}),
        ...(entry.signedLecteurMethod &&
        normalizeJdtSigMethod(entry.signedLecteurMethod)
          ? { signedLecteurMethod: normalizeJdtSigMethod(entry.signedLecteurMethod) }
          : {}),
        ...(entry.signedLecteurEidVerified === true
          ? { signedLecteurEidVerified: true }
          : {}),
        ...(entry.signedLecteurCertSubject
          ? { signedLecteurCertSubject: sliceCodepoints(entry.signedLecteurCertSubject, 160) }
          : {}),
        ...(entry.signedLecteurCertIssuer
          ? { signedLecteurCertIssuer: sliceCodepoints(entry.signedLecteurCertIssuer, 160) }
          : {}),
        ...(entry.signedLecteurCertSerial
          ? { signedLecteurCertSerial: sliceCodepoints(entry.signedLecteurCertSerial, 80) }
          : {}),
        ...(entry.signedLecteurCertThumbprint
          ? { signedLecteurCertThumbprint: sliceCodepoints(entry.signedLecteurCertThumbprint, 64) }
          : {}),
        ...(entry.signedLecteurCertValidTo
          ? { signedLecteurCertValidTo: sliceCodepoints(entry.signedLecteurCertValidTo, 40) }
          : {}),
        updatedAt: serverTimestamp(),
      };
      lastSigKeys = Object.keys(baseFields).filter((k) => k.startsWith('signed'));
      lastBaseFields = baseFields;
      const writePayload = async (fields: Record<string, unknown>) => {
        if (existingSnap?.exists()) {
          await updateDoc(docRef, fields);
        } else {
          await setDoc(docRef, {
            ownerUid: uid,
            projectId: targetProjectId,
            ...fields,
            createdAt: serverTimestamp(),
          });
        }
      };

      try {
        await writePayload(baseFields);
      } catch (primaryErr) {
        if (
          isFirestorePermissionError(primaryErr) &&
          (cleanOuvriers.length >= 2 || cleanAtmo.length >= 2)
        ) {
          const compatFields: Record<string, unknown> = { ...baseFields };
          if (cleanOuvriers.length >= 2) {
            const fb = serializeOuvriersSummaryFallback(cleanOuvriers);
            compatFields.ouvriersCount = fb.ouvriersCount;
            compatFields.ouvriersSummary = fb.ouvriersSummary;
            delete compatFields.ouvriersList;
          }
          if (cleanAtmo.length >= 2) {
            compatFields.meteo = mergeAtmoIntoMeteo(
              String(baseFields.meteo || ''),
              cleanAtmo
            );
            delete compatFields.etatAtmo;
          }
          await writePayload(compatFields);
        } else {
          throw primaryErr;
        }
      }
      showNotice(
        priorityTarget
          ? 'JDT enregistré (qualifié en priorité par la Feuille de Délai).'
          : 'JDT enregistré.'
      );
      return id;
    } catch (error) {
      let enrichedError: unknown = error;
      try {
        const [ctrlSnap, projSnap, entrySnap] = await Promise.all([
          getDocFromServer(doc(db, 'controllers', uid))
            .catch(() => getDoc(doc(db, 'controllers', uid)))
            .catch(() => null),
          targetProjectId === 'general'
            ? Promise.resolve(null)
            : getDocFromServer(doc(db, 'controllers', uid, 'projects', targetProjectId))
                .catch(() => getDoc(doc(db, 'controllers', uid, 'projects', targetProjectId)))
                .catch(() => null),
          getDocFromServer(doc(db, 'controllers', uid, 'jdtEntries', id))
            .catch(() => getDoc(doc(db, 'controllers', uid, 'jdtEntries', id)))
            .catch(() => null),
        ]);
        const baseMsg = error instanceof Error ? error.message : String(error);
        const entryExists = entrySnap ? entrySnap.exists() : 'err';
        const op = entrySnap?.exists() ? 'updateDoc' : 'setDoc';
        let probeSummary = '';
        if (
          !jdtDiagProbeDoneRef.current &&
          isFirestorePermissionError(error) &&
          lastBaseFields
        ) {
          jdtDiagProbeDoneRef.current = true;
          const bare: Record<string, unknown> = { ...lastBaseFields };
          delete bare.etatAtmo;
          delete bare.ouvriersList;
          bare.tempMatin = '';
          bare.tempApresMidi = '';
          bare.meteo = '';
          const withoutSig: Record<string, unknown> = { ...lastBaseFields };
          Object.keys(withoutSig).forEach((k) => {
            if (k.startsWith('signed')) delete withoutSig[k];
          });
          const variants: Array<[string, Record<string, unknown>]> = [
            ['bare', bare],
            [
              'temp',
              {
                ...bare,
                tempMatin: lastBaseFields.tempMatin,
                tempApresMidi: lastBaseFields.tempApresMidi,
                meteo: lastBaseFields.meteo,
              },
            ],
            [
              'atmo',
              lastBaseFields.etatAtmo
                ? { ...bare, etatAtmo: lastBaseFields.etatAtmo }
                : bare,
            ],
            [
              'ouv',
              lastBaseFields.ouvriersList
                ? { ...bare, ouvriersList: lastBaseFields.ouvriersList }
                : bare,
            ],
            ['nosig', withoutSig],
          ];
          const results: string[] = [];
          for (const [label, vFields] of variants) {
            const pId = sanitizeFirestoreId(
              `jdt-probe-${label}-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
              'jdt-probe'
            );
            const pRef = doc(db, 'controllers', uid, 'jdtEntries', pId);
            try {
              await setDoc(pRef, {
                ownerUid: uid,
                projectId: targetProjectId,
                ...vFields,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
              results.push(`${label}:OK`);
              await deleteDoc(pRef).catch(() => {});
            } catch {
              results.push(`${label}:FAIL`);
            }
          }
          probeSummary = `,probe=${results.join('|')}`;
        }
        const authUid = auth.currentUser?.uid || '';
        const authEmail = auth.currentUser?.email || '';
        const diag = `${probeSummary ? probeSummary.slice(1) + ',' : ''}op=${op},id=${id},projId=${targetProjectId},entryExists=${entryExists},prio=${Boolean(
          priorityTarget
        )},authUid=${authUid},wsUid=${uid},sameUid=${authUid === uid},email=${authEmail},emailVerified=${Boolean(
          auth.currentUser?.emailVerified
        )},ctrlExists=${
          ctrlSnap ? ctrlSnap.exists() : 'err'
        },projExists=${
          targetProjectId === 'general'
            ? 'general'
            : projSnap
            ? projSnap.exists()
            : 'err'
        },atmoLen=${cleanAtmo.length},ouvLen=${cleanOuvriers.length},status=${safeStatus},specialType=${safeSpecialType},sigKeys=${lastSigKeys.join('+') || 'none'}`;
        enrichedError = new Error(`${baseMsg} [diag: ${diag}]`);
      } catch {
        // fallback to original error
      }
      handleFirestoreError(enrichedError, OperationType.CREATE, path);
    }
  };

  const handleUpdateJdt = async (id: string, patch: Partial<JdtEntry>) => {
    const existing = jdtEntries.find((j) => j.id === id);
    const targetProjectId = patch.projectId ?? existing?.projectId ?? 'general';
    const targetDate = patch.date ?? existing?.date ?? '';
    const proj = projects.find((p) => p.id === targetProjectId);
    const meta = pcDossiers.find((d) => d.projectId === targetProjectId);
    const projDelays = pcDelayEvents.filter(
      (d) => d.projectId === targetProjectId
    );
    const priorityTarget =
      proj && targetDate
        ? computeProjectDelaySummary(
            proj,
            meta,
            projDelays
          ).priorityJdtDesired.get(targetDate)
        : undefined;

    const path = `controllers/${uid}/jdtEntries/${id}`;
    const cleanPatchAtmo = Array.isArray(patch.etatAtmo)
      ? patch.etatAtmo
          .map((x) => sliceCodepoints(x, 60))
          .filter(Boolean)
          .slice(0, 12)
      : [];
    const cleanPatchOuvriers = Array.isArray(patch.ouvriersList)
      ? patch.ouvriersList.slice(0, 15).map((r) => ({
          firme: sliceCodepoints(r.firme, 120),
          metier: sliceCodepoints(r.metier, 120),
          nbre: Math.max(0, Math.min(5000, Math.round(Number(r.nbre) || 0))),
        }))
      : [];
    let compatTried = false;
    let lastSentFields: Record<string, unknown> = {};
    const compatDeletedKeys: string[] = [];
    let primaryErrMsg = '';
    try {
      const updateDocRef = doc(db, 'controllers', uid, 'jdtEntries', id);
      const updateFields: Record<string, unknown> = {
        ...(patch.projectId !== undefined && !priorityTarget
          ? { projectId: patch.projectId || 'general' }
          : {}),
        ...(patch.date !== undefined && !priorityTarget
          ? { date: safeDateStr(patch.date, toLocalIso(new Date())) }
          : {}),
        ...(patch.periodStart !== undefined &&
        (/^\d{4}-\d{2}-\d{2}$/.test(patch.periodStart || '') ||
          Boolean(existing?.periodStart))
          ? {
              periodStart: /^\d{4}-\d{2}-\d{2}$/.test(patch.periodStart || '')
                ? patch.periodStart || ''
                : '',
            }
          : {}),
        ...(patch.periodEnd !== undefined
          ? {
              periodEnd: /^\d{4}-\d{2}-\d{2}$/.test(patch.periodEnd || '')
                ? patch.periodEnd || ''
                : '',
            }
          : {}),
        ...(patch.journalNum !== undefined
          ? {
              journalNum: Math.max(
                0,
                Math.min(100000, Math.round(Number(patch.journalNum) || 0))
              ),
            }
          : {}),
        ...(patch.horaireDebut !== undefined
          ? { horaireDebut: normalizeTimeStr(patch.horaireDebut, '07:30') }
          : {}),
        ...(patch.horaireFin !== undefined
          ? { horaireFin: normalizeTimeStr(patch.horaireFin, '16:00') }
          : {}),
        ...(patch.prepose !== undefined
          ? { prepose: sliceCodepoints(patch.prepose, 120) }
          : {}),
        ...(patch.tempMatin !== undefined
          ? { tempMatin: sliceCodepoints(patch.tempMatin, 20) }
          : {}),
        ...(patch.tempApresMidi !== undefined
          ? { tempApresMidi: sliceCodepoints(patch.tempApresMidi, 20) }
          : {}),
        ...(patch.meteo !== undefined
          ? { meteo: sliceCodepoints(patch.meteo, 200) }
          : {}),
        ...(patch.etatAtmo !== undefined
          ? {
              etatAtmo: patch.etatAtmo
                .map((x) => sliceCodepoints(x, 60))
                .filter(Boolean)
                .slice(0, 12),
            }
          : {}),
        ...(priorityTarget
          ? {
              specialType: priorityTarget.specialType,
              prioritySource: 'feuille-delai',
            }
          : patch.specialType !== undefined
          ? {
              specialType: VALID_JDT_SPECIAL_TYPES.includes(patch.specialType)
                ? patch.specialType
                : 'normal',
            }
          : {}),
        ...(patch.ouvriersCount !== undefined
          ? {
              ouvriersCount: Math.max(
                0,
                Math.min(5000, Math.round(Number(patch.ouvriersCount) || 0))
              ),
            }
          : {}),
        ...(patch.ouvriersSummary !== undefined
          ? { ouvriersSummary: sliceCodepoints(patch.ouvriersSummary, 1000) }
          : {}),
        ...(patch.ouvriersList !== undefined
          ? {
              ouvriersList: patch.ouvriersList.slice(0, 15).map((r) => ({
                firme: sliceCodepoints(r.firme, 120),
                metier: sliceCodepoints(r.metier, 120),
                nbre: Math.max(0, Math.min(5000, Math.round(Number(r.nbre) || 0))),
              })),
            }
          : {}),
        ...(patch.travaux !== undefined
          ? {
              travaux: sliceCodepoints(
                priorityTarget
                  ? prependPriorityHeaderLine(patch.travaux, priorityTarget.travauxText, 5000)
                  : patch.travaux,
                5000
              ),
            }
          : {}),
        ...(patch.materiel !== undefined
          ? { materiel: sliceCodepoints(patch.materiel, 2000) }
          : {}),
        ...(patch.materiaux !== undefined
          ? { materiaux: sliceCodepoints(patch.materiaux, 2000) }
          : {}),
        ...(patch.essais !== undefined
          ? { essais: sliceCodepoints(patch.essais, 2000) }
          : {}),
        ...(patch.evenements !== undefined
          ? { evenements: sliceCodepoints(patch.evenements, 2000) }
          : {}),
        ...(patch.decisions !== undefined
          ? { decisions: sliceCodepoints(patch.decisions, 2000) }
          : {}),
        ...(patch.visites !== undefined
          ? { visites: sliceCodepoints(patch.visites, 1000) }
          : {}),
        ...(patch.status !== undefined
          ? {
              status: VALID_JDT_STATUSES.includes(patch.status)
                ? patch.status
                : 'draft',
            }
          : {}),
        ...(patch.sigEntrepreneur !== undefined
          ? { sigEntrepreneur: sliceCodepoints(patch.sigEntrepreneur, 120) }
          : {}),
        ...(patch.sigSurveillant !== undefined
          ? { sigSurveillant: sliceCodepoints(patch.sigSurveillant, 120) }
          : {}),
        ...(patch.signedControleurAt !== undefined &&
        (patch.signedControleurAt || existing?.signedControleurAt)
          ? { signedControleurAt: sliceCodepoints(patch.signedControleurAt, 40) }
          : {}),
        ...(patch.signedControleurName !== undefined &&
        (patch.signedControleurName || existing?.signedControleurName)
          ? { signedControleurName: sliceCodepoints(patch.signedControleurName, 120) }
          : {}),
        ...(patch.signedControleurHash !== undefined &&
        (patch.signedControleurHash || existing?.signedControleurHash)
          ? { signedControleurHash: sliceCodepoints(patch.signedControleurHash, 128) }
          : {}),
        ...(patch.signedControleurMethod !== undefined &&
        (normalizeJdtSigMethod(patch.signedControleurMethod) ||
          existing?.signedControleurMethod)
          ? { signedControleurMethod: normalizeJdtSigMethod(patch.signedControleurMethod) }
          : {}),
        ...(patch.signedControleurEidVerified !== undefined &&
        (Boolean(patch.signedControleurEidVerified) ||
          Boolean(existing?.signedControleurEidVerified))
          ? { signedControleurEidVerified: Boolean(patch.signedControleurEidVerified) }
          : {}),
        ...(patch.signedControleurCertSubject !== undefined &&
        (patch.signedControleurCertSubject || existing?.signedControleurCertSubject)
          ? { signedControleurCertSubject: sliceCodepoints(patch.signedControleurCertSubject, 160) }
          : {}),
        ...(patch.signedControleurCertIssuer !== undefined &&
        (patch.signedControleurCertIssuer || existing?.signedControleurCertIssuer)
          ? { signedControleurCertIssuer: sliceCodepoints(patch.signedControleurCertIssuer, 160) }
          : {}),
        ...(patch.signedControleurCertSerial !== undefined &&
        (patch.signedControleurCertSerial || existing?.signedControleurCertSerial)
          ? { signedControleurCertSerial: sliceCodepoints(patch.signedControleurCertSerial, 80) }
          : {}),
        ...(patch.signedControleurCertThumbprint !== undefined &&
        (patch.signedControleurCertThumbprint || existing?.signedControleurCertThumbprint)
          ? { signedControleurCertThumbprint: sliceCodepoints(patch.signedControleurCertThumbprint, 64) }
          : {}),
        ...(patch.signedControleurCertValidTo !== undefined &&
        (patch.signedControleurCertValidTo || existing?.signedControleurCertValidTo)
          ? { signedControleurCertValidTo: sliceCodepoints(patch.signedControleurCertValidTo, 40) }
          : {}),
        ...(patch.signedControleurPdfSha256 !== undefined &&
        (patch.signedControleurPdfSha256 || existing?.signedControleurPdfSha256)
          ? { signedControleurPdfSha256: sliceCodepoints(patch.signedControleurPdfSha256, 64) }
          : {}),
        ...(patch.signedLecteurAt !== undefined &&
        (patch.signedLecteurAt || existing?.signedLecteurAt)
          ? { signedLecteurAt: sliceCodepoints(patch.signedLecteurAt, 40) }
          : {}),
        ...(patch.signedLecteurName !== undefined &&
        (patch.signedLecteurName || existing?.signedLecteurName)
          ? { signedLecteurName: sliceCodepoints(patch.signedLecteurName, 120) }
          : {}),
        ...(patch.signedLecteurHash !== undefined &&
        (patch.signedLecteurHash || existing?.signedLecteurHash)
          ? { signedLecteurHash: sliceCodepoints(patch.signedLecteurHash, 128) }
          : {}),
        ...(patch.signedLecteurMethod !== undefined &&
        (normalizeJdtSigMethod(patch.signedLecteurMethod) ||
          existing?.signedLecteurMethod)
          ? { signedLecteurMethod: normalizeJdtSigMethod(patch.signedLecteurMethod) }
          : {}),
        ...(patch.signedLecteurEidVerified !== undefined &&
        (Boolean(patch.signedLecteurEidVerified) ||
          Boolean(existing?.signedLecteurEidVerified))
          ? { signedLecteurEidVerified: Boolean(patch.signedLecteurEidVerified) }
          : {}),
        ...(patch.signedLecteurCertSubject !== undefined &&
        (patch.signedLecteurCertSubject || existing?.signedLecteurCertSubject)
          ? { signedLecteurCertSubject: sliceCodepoints(patch.signedLecteurCertSubject, 160) }
          : {}),
        ...(patch.signedLecteurCertIssuer !== undefined &&
        (patch.signedLecteurCertIssuer || existing?.signedLecteurCertIssuer)
          ? { signedLecteurCertIssuer: sliceCodepoints(patch.signedLecteurCertIssuer, 160) }
          : {}),
        ...(patch.signedLecteurCertSerial !== undefined &&
        (patch.signedLecteurCertSerial || existing?.signedLecteurCertSerial)
          ? { signedLecteurCertSerial: sliceCodepoints(patch.signedLecteurCertSerial, 80) }
          : {}),
        ...(patch.signedLecteurCertThumbprint !== undefined &&
        (patch.signedLecteurCertThumbprint || existing?.signedLecteurCertThumbprint)
          ? { signedLecteurCertThumbprint: sliceCodepoints(patch.signedLecteurCertThumbprint, 64) }
          : {}),
        ...(patch.signedLecteurCertValidTo !== undefined &&
        (patch.signedLecteurCertValidTo || existing?.signedLecteurCertValidTo)
          ? { signedLecteurCertValidTo: sliceCodepoints(patch.signedLecteurCertValidTo, 40) }
          : {}),
        updatedAt: serverTimestamp(),
      };
      lastSentFields = updateFields;
      try {
        await updateDoc(updateDocRef, updateFields);
      } catch (primaryErr) {
        primaryErrMsg =
          primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
        if (isFirestorePermissionError(primaryErr)) {
          const freshSnap = await getDocFromServer(updateDocRef)
            .catch(() => getDoc(updateDocRef))
            .catch(() => null);
          const freshData =
            freshSnap && freshSnap.exists()
              ? (freshSnap.data() as Record<string, unknown>)
              : null;
          const freshAtmo = Array.isArray(freshData?.etatAtmo)
            ? (freshData!.etatAtmo as unknown[])
                .map((x) => sliceCodepoints(x, 60))
                .filter(Boolean)
            : [];
          const freshOuv = Array.isArray(freshData?.ouvriersList)
            ? (freshData!.ouvriersList as JdtOuvrierRow[])
            : [];
          const hasAnyOuv =
            'ouvriersList' in updateFields || freshOuv.length > 0;
          const hasAnyAtmo =
            'etatAtmo' in updateFields || freshAtmo.length > 0;
          if (hasAnyOuv || hasAnyAtmo) {
            compatTried = true;
            const compatFields: Record<string, unknown> = { ...updateFields };
            if (hasAnyOuv) {
              const rowsToKeep =
                cleanPatchOuvriers.length > 0 ? cleanPatchOuvriers : freshOuv;
              if (rowsToKeep.length > 0) {
                const fb = serializeOuvriersSummaryFallback(rowsToKeep);
                compatFields.ouvriersCount = fb.ouvriersCount;
                compatFields.ouvriersSummary = fb.ouvriersSummary;
              }
              if (freshOuv.length > 0) {
                compatFields.ouvriersList = deleteField();
                compatDeletedKeys.push('ouvriersList');
              } else {
                delete compatFields.ouvriersList;
              }
            }
            if (hasAnyAtmo) {
              const tagsToKeep =
                cleanPatchAtmo.length > 0 ? cleanPatchAtmo : freshAtmo;
              if (tagsToKeep.length > 0) {
                compatFields.meteo = mergeAtmoIntoMeteo(
                  String(
                    updateFields.meteo ??
                      freshData?.meteo ??
                      existing?.meteo ??
                      ''
                  ),
                  tagsToKeep
                );
              }
              if (freshAtmo.length > 0) {
                compatFields.etatAtmo = deleteField();
                compatDeletedKeys.push('etatAtmo');
              } else {
                delete compatFields.etatAtmo;
              }
            }
            lastSentFields = compatFields;
            await updateDoc(updateDocRef, compatFields);
          } else {
            throw primaryErr;
          }
        } else {
          throw primaryErr;
        }
      }
      showNotice('JDT mis à jour.');
    } catch (error) {
      let enrichedError: unknown = error;
      try {
        const docRef = doc(db, 'controllers', uid, 'jdtEntries', id);
        let srvErr = '';
        const srvDocSnap = await getDocFromServer(docRef).catch((e: unknown) => {
          srvErr = e instanceof Error ? e.message : String(e);
          return null;
        });
        const [docSnap, ctrlSnap, projSnap, tokenRes] = await Promise.all([
          srvDocSnap ? Promise.resolve(srvDocSnap) : getDoc(docRef).catch(() => null),
          getDocFromServer(doc(db, 'controllers', uid))
            .catch(() => getDoc(doc(db, 'controllers', uid)))
            .catch(() => null),
          targetProjectId === 'general'
            ? Promise.resolve(null)
            : getDocFromServer(doc(db, 'controllers', uid, 'projects', targetProjectId))
                .catch(() => getDoc(doc(db, 'controllers', uid, 'projects', targetProjectId)))
                .catch(() => null),
          auth.currentUser?.getIdTokenResult().catch(() => null) ?? Promise.resolve(null),
        ]);
        const allowedKeys = new Set([
          'ownerUid', 'projectId', 'date', 'periodStart', 'periodEnd', 'journalNum',
          'horaireDebut', 'horaireFin', 'prepose', 'tempMatin', 'tempApresMidi',
          'meteo', 'etatAtmo', 'specialType', 'prioritySource', 'ouvriersCount',
          'ouvriersSummary', 'ouvriersList',
          'travaux', 'materiel', 'materiaux', 'essais', 'evenements',
          'decisions', 'visites', 'status', 'sigEntrepreneur', 'sigSurveillant',
          'signedControleurAt', 'signedControleurName', 'signedControleurHash',
          'signedControleurMethod', 'signedControleurEidVerified',
          'signedControleurCertSubject', 'signedControleurCertIssuer',
          'signedControleurCertSerial', 'signedControleurCertThumbprint',
          'signedControleurCertValidTo', 'signedControleurPdfSha256',
          'signedLecteurAt', 'signedLecteurName', 'signedLecteurHash',
          'signedLecteurMethod', 'signedLecteurEidVerified',
          'signedLecteurCertSubject', 'signedLecteurCertIssuer',
          'signedLecteurCertSerial', 'signedLecteurCertThumbprint',
          'signedLecteurCertValidTo',
          'createdAt', 'updatedAt',
        ]);
        const requiredKeys = [
          'ownerUid', 'projectId', 'date', 'periodEnd', 'journalNum',
          'horaireDebut', 'horaireFin', 'prepose', 'tempMatin', 'tempApresMidi',
          'meteo', 'specialType', 'prioritySource', 'ouvriersCount', 'ouvriersSummary',
          'travaux', 'materiel', 'materiaux', 'essais', 'evenements',
          'decisions', 'visites', 'status', 'sigEntrepreneur', 'sigSurveillant',
          'createdAt', 'updatedAt',
        ];
        const rawData =
          docSnap && docSnap.exists() ? (docSnap.data() as Record<string, unknown>) : null;
        const postDoc: Record<string, unknown> = { ...(rawData || {}) };
        for (const [k, v] of Object.entries(lastSentFields)) {
          if (compatDeletedKeys.includes(k)) {
            delete postDoc[k];
          } else {
            postDoc[k] = v;
          }
        }
        const extraKeys = rawData
          ? Object.keys(rawData).filter((k) => !allowedKeys.has(k))
          : [];
        const postExtraKeys = Object.keys(postDoc).filter((k) => !allowedKeys.has(k));
        const missingKeys = rawData
          ? requiredKeys.filter((k) => !(k in rawData))
          : [];
        const postMissingKeys = requiredKeys.filter((k) => !(k in postDoc));
        const hasCreatedAtTs = Boolean(
          rawData &&
            rawData.createdAt &&
            typeof rawData.createdAt === 'object' &&
            'toMillis' in rawData.createdAt
        );
        const ownerMatch = rawData ? rawData.ownerUid === uid : false;
        const exAtmoLen = Array.isArray(rawData?.etatAtmo)
          ? rawData!.etatAtmo.length
          : 0;
        const exOuvLen = Array.isArray(rawData?.ouvriersList)
          ? rawData!.ouvriersList.length
          : 0;
        const exSigKeys = rawData
          ? Object.keys(rawData).filter(
              (k) =>
                (k.startsWith('signed') || k === 'periodStart') &&
                rawData[k] !== '' &&
                rawData[k] !== false &&
                rawData[k] !== undefined
            )
          : [];
        const sentKeys = Object.keys(lastSentFields);
        const badFields: string[] = [];
        const utf8Len = (s: string) => new TextEncoder().encode(s).length;
        const checkAllRules = (obj: Record<string, unknown>, prefix: string) => {
          const checkStr = (key: string, maxLen: number) => {
            if (!(key in obj)) return;
            const v = obj[key];
            if (typeof v !== 'string') {
              badFields.push(`${prefix}${key}:type=${v === null ? 'null' : typeof v}`);
              return;
            }
            const cp = Array.from(v).length;
            const b = utf8Len(v);
            if (cp > maxLen || b > maxLen) {
              badFields.push(`${prefix}${key}:cp=${cp}/b=${b}>${maxLen}`);
            }
          };
          checkStr('prepose', 120);
          checkStr('tempMatin', 20);
          checkStr('tempApresMidi', 20);
          checkStr('meteo', 200);
          checkStr('ouvriersSummary', 1000);
          checkStr('travaux', 5000);
          checkStr('materiel', 2000);
          checkStr('materiaux', 2000);
          checkStr('essais', 2000);
          checkStr('evenements', 2000);
          checkStr('decisions', 2000);
          checkStr('visites', 1000);
          checkStr('sigEntrepreneur', 120);
          checkStr('sigSurveillant', 120);
          checkStr('signedControleurAt', 40);
          checkStr('signedControleurName', 120);
          checkStr('signedControleurHash', 128);
          checkStr('signedControleurCertSubject', 160);
          checkStr('signedControleurCertIssuer', 160);
          checkStr('signedControleurCertSerial', 80);
          checkStr('signedControleurCertThumbprint', 64);
          checkStr('signedControleurCertValidTo', 40);
          checkStr('signedControleurPdfSha256', 64);
          checkStr('signedLecteurAt', 40);
          checkStr('signedLecteurName', 120);
          checkStr('signedLecteurHash', 128);
          checkStr('signedLecteurCertSubject', 160);
          checkStr('signedLecteurCertIssuer', 160);
          checkStr('signedLecteurCertSerial', 80);
          checkStr('signedLecteurCertThumbprint', 64);
          checkStr('signedLecteurCertValidTo', 40);
          const dt = obj.date;
          if (typeof dt !== 'string' || dt.length !== 10 || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(dt)) {
            badFields.push(`${prefix}date:${String(dt)}`);
          }
          for (const hk of ['horaireDebut', 'horaireFin']) {
            const hv = obj[hk];
            if (typeof hv !== 'string' || hv.length > 5 || (hv !== '' && !/^[0-9]{2}:[0-9]{2}$/.test(hv))) {
              badFields.push(`${prefix}${hk}:${String(hv)}`);
            }
          }
          for (const dk of ['periodStart', 'periodEnd']) {
            if (dk in obj) {
              const dv = obj[dk];
              if (typeof dv !== 'string' || (dv !== '' && (dv.length !== 10 || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(dv)))) {
                badFields.push(`${prefix}${dk}:${String(dv)}`);
              }
            }
          }
          const jn = obj.journalNum;
          if (typeof jn !== 'number' || !Number.isFinite(jn) || jn < 0 || jn > 100000) {
            badFields.push(`${prefix}journalNum:${typeof jn}=${String(jn)}`);
          }
          const oc = obj.ouvriersCount;
          if (typeof oc !== 'number' || !Number.isFinite(oc) || oc < 0 || oc > 5000) {
            badFields.push(`${prefix}ouvriersCount:${typeof oc}=${String(oc)}`);
          }
          const st = obj.specialType;
          if (!['normal', 'intemperie', 'conge', 'statage', 'ferie'].includes(String(st))) {
            badFields.push(`${prefix}specialType:${typeof st}=${String(st)}`);
          }
          const ps = obj.prioritySource;
          if (!['manual', 'feuille-delai'].includes(String(ps))) {
            badFields.push(`${prefix}prioritySource:${typeof ps}=${String(ps)}`);
          }
          const stu = obj.status;
          if (!['draft', 'completed', 'signed'].includes(String(stu))) {
            badFields.push(`${prefix}status:${typeof stu}=${String(stu)}`);
          }
          for (const mk of ['signedControleurMethod', 'signedLecteurMethod']) {
            if (mk in obj) {
              const mv = obj[mk];
              if (typeof mv !== 'string' || !['', 'internal-sha256', 'eid-pdf'].includes(mv)) {
                badFields.push(`${prefix}${mk}:${typeof mv}=${String(mv)}`);
              }
            }
          }
          for (const bk of ['signedControleurEidVerified', 'signedLecteurEidVerified']) {
            if (bk in obj && typeof obj[bk] !== 'boolean') {
              badFields.push(`${prefix}${bk}:${typeof obj[bk]}`);
            }
          }
          const pr = obj.projectId;
          if (typeof pr !== 'string' || pr.includes('/') || pr.length < 1 || pr.length > 128) {
            badFields.push(`${prefix}projectId:${typeof pr}=${String(pr)}`);
          }
          if ('etatAtmo' in obj) {
            const ea = obj.etatAtmo;
            if (!Array.isArray(ea) || ea.length > 12) {
              badFields.push(`${prefix}etatAtmo:${Array.isArray(ea) ? `len=${ea.length}` : typeof ea}`);
            } else {
              ea.forEach((item, i) => {
                if (typeof item !== 'string' || utf8Len(item) > 60) {
                  badFields.push(`${prefix}etatAtmo[${i}]:${typeof item}=${String(item).slice(0, 20)}`);
                }
              });
            }
          }
          if ('ouvriersList' in obj) {
            const ol = obj.ouvriersList;
            if (!Array.isArray(ol) || ol.length > 15) {
              badFields.push(`${prefix}ouvriersList:${Array.isArray(ol) ? `len=${ol.length}` : typeof ol}`);
            } else {
              ol.forEach((row, i) => {
                if (!row || typeof row !== 'object' || Array.isArray(row)) {
                  badFields.push(`${prefix}ouvriersList[${i}]:type=${typeof row}`);
                  return;
                }
                const rk = Object.keys(row as Record<string, unknown>);
                const extraR = rk.filter((x) => !['firme', 'metier', 'nbre'].includes(x));
                const missR = ['firme', 'metier', 'nbre'].filter((x) => !rk.includes(x));
                if (extraR.length || missR.length) {
                  badFields.push(`${prefix}ouv[${i}]:extra=${extraR.join('/')},miss=${missR.join('/')}`);
                }
                const rr = row as Record<string, unknown>;
                if (typeof rr.firme !== 'string' || utf8Len(rr.firme) > 120) {
                  badFields.push(`${prefix}ouv[${i}].firme:${typeof rr.firme}`);
                }
                if (typeof rr.metier !== 'string' || utf8Len(rr.metier) > 120) {
                  badFields.push(`${prefix}ouv[${i}].metier:${typeof rr.metier}`);
                }
                if (typeof rr.nbre !== 'number' || !Number.isFinite(rr.nbre) || rr.nbre < 0 || rr.nbre > 5000) {
                  badFields.push(`${prefix}ouv[${i}].nbre:${typeof rr.nbre}=${String(rr.nbre)}`);
                }
              });
            }
          }
        };
        if (rawData) {
          checkAllRules(rawData, 'ex:');
          checkAllRules(postDoc, 'post:');
        }
        const tokVer = tokenRes ? String(tokenRes.claims?.email_verified ?? 'missing') : 'err';
        const tokEmail = tokenRes ? String(tokenRes.claims?.email ?? 'missing') : 'err';
        const rawNullKeys = rawData
          ? Object.keys(rawData).filter((k) => rawData[k] === null)
          : [];
        const baseMsg = error instanceof Error ? error.message : String(error);
        const diag = `srvOk=${Boolean(srvDocSnap)},srvErr=${srvErr.slice(0, 80)},tokVer=${tokVer},tokEmail=${tokEmail},docExists=${docSnap ? docSnap.exists() : 'err'},ownerMatch=${ownerMatch},hasCreatedAtTs=${hasCreatedAtTs},extraKeys=[${extraKeys.join(',')}],postExtra=[${postExtraKeys.join(',')}],missingKeys=[${missingKeys.join(',')}],postMiss=[${postMissingKeys.join(',')}],nullKeys=[${rawNullKeys.join(',')}],badFields=[${badFields.join(',')}],sent=[${sentKeys.join(',')}],del=[${compatDeletedKeys.join(',')}],exAtmo=${exAtmoLen},exOuv=${exOuvLen},exSig=[${exSigKeys.join(',')}],compat=${compatTried},primErr=${primaryErrMsg.slice(0, 60)},ctrlExists=${ctrlSnap ? ctrlSnap.exists() : 'err'},projExists=${targetProjectId === 'general' ? 'general' : projSnap ? projSnap.exists() : 'err'},priorityTarget=${Boolean(priorityTarget)},projMatch=${rawData ? rawData.projectId === targetProjectId : 'na'},exProj=${String(rawData?.projectId ?? '')},tgtProj=${targetProjectId}`;
        enrichedError = new Error(`${baseMsg} [diag: ${diag}]`);
      } catch {
        // fallback to original error
      }
      handleFirestoreError(enrichedError, OperationType.UPDATE, path);
    }
  };

  const handleDeleteJdt = async (id: string) => {
    const path = `controllers/${uid}/jdtEntries/${id}`;
    try {
      await deleteDoc(doc(db, 'controllers', uid, 'jdtEntries', id));
      showNotice('JDT supprimé.');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  };

  const handleAddAnnotation = async (entry: {
    projectId: string;
    date: string;
    title: string;
    details: string;
    startTime?: string;
    durationMinutes?: number;
    location?: string;
  }): Promise<string> => {
    const id = `cal-${Date.now()}`;
    const path = `controllers/${uid}/calendarEntries/${id}`;
    try {
      await setDoc(doc(db, 'controllers', uid, 'calendarEntries', id), {
        ownerUid: uid,
        projectId: entry.projectId || 'general',
        date: safeDateStr(entry.date, new Date().toISOString().slice(0, 10)),
        title: entry.title.slice(0, 200),
        details: (entry.details || '').slice(0, 600),
        startTime: (entry.startTime || '09:00').slice(0, 5),
        durationMinutes: Math.max(
          0,
          Math.min(1440, Number(entry.durationMinutes ?? 60))
        ),
        location: (entry.location || '').slice(0, 160),
        entryType: 'Annotation',
        source: 'boc',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      showNotice('Événement ajouté au calendrier.');
      return id;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  };

  const handleAddAnnotationSeries = async (
    entry: {
      projectId: string;
      title: string;
      details: string;
      startTime?: string;
      durationMinutes?: number;
      location?: string;
    },
    dates: string[]
  ): Promise<number> => {
    const uniqueDates = Array.from(
      new Set(
        dates
          .map((d) => safeDateStr(d, ''))
          .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      )
    ).slice(0, 104);

    if (uniqueDates.length === 0) return 0;
    if (uniqueDates.length === 1) {
      await handleAddAnnotation({ ...entry, date: uniqueDates[0] });
      return 1;
    }

    const baseTs = Date.now();
    const path = `controllers/${uid}/calendarEntries`;
    try {
      const CHUNK = 4;
      for (let i = 0; i < uniqueDates.length; i += CHUNK) {
        const batch = writeBatch(db);
        const slice = uniqueDates.slice(i, i + CHUNK);
        slice.forEach((dateStr, idx) => {
          const id = `cal-${baseTs}-${i + idx}`;
          batch.set(doc(db, 'controllers', uid, 'calendarEntries', id), {
            ownerUid: uid,
            projectId: entry.projectId || 'general',
            date: dateStr,
            title: entry.title.slice(0, 200),
            details: (entry.details || '').slice(0, 600),
            startTime: (entry.startTime || '09:00').slice(0, 5),
            durationMinutes: Math.max(
              0,
              Math.min(1440, Number(entry.durationMinutes ?? 60))
            ),
            location: (entry.location || '').slice(0, 160),
            entryType: 'Annotation',
            source: 'boc',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      }
      showNotice(
        `${uniqueDates.length} occurrences ajoutées au calendrier.`
      );
      return uniqueDates.length;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  };

  const handleUpdateCalendarEntry = async (
    id: string,
    patch: Partial<
      Pick<
        CalendarEntry,
        | 'projectId'
        | 'date'
        | 'title'
        | 'details'
        | 'startTime'
        | 'durationMinutes'
        | 'location'
      >
    >
  ) => {
    const path = `controllers/${uid}/calendarEntries/${id}`;
    try {
      await updateDoc(doc(db, 'controllers', uid, 'calendarEntries', id), {
        ...(patch.projectId !== undefined
          ? { projectId: patch.projectId || 'general' }
          : {}),
        ...(patch.date !== undefined
          ? {
              date: safeDateStr(
                patch.date,
                new Date().toISOString().slice(0, 10)
              ),
            }
          : {}),
        ...(patch.title !== undefined
          ? { title: patch.title.slice(0, 200) }
          : {}),
        ...(patch.details !== undefined
          ? { details: patch.details.slice(0, 600) }
          : {}),
        ...(patch.startTime !== undefined
          ? { startTime: patch.startTime.slice(0, 5) }
          : {}),
        ...(patch.durationMinutes !== undefined
          ? {
              durationMinutes: Math.max(
                0,
                Math.min(1440, Number(patch.durationMinutes))
              ),
            }
          : {}),
        ...(patch.location !== undefined
          ? { location: patch.location.slice(0, 160) }
          : {}),
        updatedAt: serverTimestamp(),
      });
      showNotice('Paramètres du rendez-vous enregistrés.');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  };

  const handleDeleteCalendarEntry = async (id: string) => {
    const path = `controllers/${uid}/calendarEntries/${id}`;
    try {
      await deleteDoc(doc(db, 'controllers', uid, 'calendarEntries', id));
      showNotice('Événement supprimé.');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  };

  const syncProjectControlerPayload = async (
    raw: unknown,
    opts?: { manual?: boolean; fallbackName?: string }
  ): Promise<{
    created: number;
    updated: number;
    events: number;
    recognized: boolean;
    lastProjectId?: string;
    warnings: string[];
    stats: {
      budget: number;
      troncons: number;
      ea: number;
      carnet: number;
      delais: number;
    };
  }> => {
    type PcLineItem = {
      id?: string;
      poste?: string;
      numero?: string;
      ref?: string;
      code?: string;
      remarques?: string;
      type?: string;
      libelle?: string;
      desc?: string;
      designation?: string;
      description?: string;
      unite?: string;
      u?: string;
      qte?: number;
      quantite?: number;
      pu?: number;
      prixUnitaire?: number;
      qteRealisee?: number;
      total?: number;
      montant?: number;
    };
    type PcEaItem = {
      numero?: number;
      indice?: string;
      date?: string;
      montant?: number;
      enCours?: boolean;
      statut?: string;
      note?: string;
      remarque?: string;
      detailParPoste?: Array<{
        posteId?: string;
        posteLabel?: string;
        qte?: number;
        qteOrigine?: number;
        pu?: number;
        montant?: number;
      }>;
    };
    type PcProjectData = {
      nomProjet?: string;
      pseudo?: string;
      compteurTroncons?: number;
      ordreTroncons?: number;
      infosAdministratives?: {
        intitule?: string;
        marche?: string;
        lieu?: string;
        mo?: string;
        auteur?: string;
        controleur?: string;
        entrepreneur?: string;
        entreprise?: string;
        entrepriseAdresse?: string;
        adresseChantier?: string;
        preposeSurveillance?: string;
        horaireDebut?: string;
        horaireFin?: string;
        notes?: string;
      };
      marche3P?: PcLineItem[];
      avenants?: PcLineItem[];
      tronconsEgout?: Array<{
        ref?: string;
        ordreEncodage?: number;
        de?: string;
        a?: string;
        long?: number;
        p_amo?: number;
        p_ava?: number;
        sf?: number;
        fond?: number;
        rev?: number;
        epExist?: number;
        natureTuyau?: string;
        dn?: number;
        diamExt?: number;
        milieu?: string;
        remblaiType?: string;
        chauxPourcent?: number;
        d9000Type?: string;
        fait?: boolean;
        lt_force?: number | null;
        insp_porter?: boolean;
        insp_qte?: number | null;
        cet_porter?: boolean;
        cet_qte?: number | null;
        cet_porteeA?: string;
        rocheux?: { l?: number; p?: number } | null;
        compact?: { l?: number; p?: number } | null;
        remplacement?: { l?: number; p?: number } | null;
        blindage?: { l?: number; p?: number } | null;
        avecEnrobage?: boolean;
        cvAmo?: { dint?: number; h?: number };
        cvAva?: { dint?: number; h?: number };
      }>;
      carnetMesurage?: {
        lignesManuelles?: Array<{
          id?: string;
          posteId?: string;
          libelle?: string;
          unite?: string;
          quantite?: number;
          detailFormule?: string;
          porteeA?: string | null;
        }>;
        statutsLignes?: Record<
          string,
          {
            porteeA?: string | null;
            coche?: boolean;
            deverrouille?: boolean;
            qteSnapshot?: number;
            posteIdSnapshot?: string | null;
            annotation?: string;
            formuleSupplement?: string;
          }
        >;
        overrides?: Record<
          string,
          {
            posteId?: string | null;
            quantite?: number | null;
            annotation?: string;
            formuleSupplement?: string;
            _ignore?: boolean;
          }
        >;
        cvAutoGeneres?: string[];
      };
      configVoirie?: {
        parTroncon?: Record<string, Record<string, unknown>>;
        extras?: Record<
          string,
          Array<{
            id?: string;
            posteId?: string | null;
            l?: number;
            w?: number;
            e?: number;
            lExpr?: string;
            wExpr?: string;
            eExpr?: string;
            qte?: number;
          }>
        >;
      };
      configDemolition?: {
        parTroncon?: Record<string, Record<string, unknown>>;
        extras?: Record<
          string,
          Array<{
            id?: string;
            posteId?: string | null;
            l?: number;
            w?: number;
            e?: number;
            lExpr?: string;
            wExpr?: string;
            eExpr?: string;
            qte?: number;
          }>
        >;
      };
      mrPostes?: Array<Record<string, unknown>>;
      metreRecapMeta?: { fileName?: string };
      justificationsCumul?: Record<string, string>;
      historiqueEA?: PcEaItem[];
      delais?: PcDelaisInput & {
        mesDuree?: number;
        mesUnite?: string;
        finCalendrier?: string;
        observationsOverrides?: Record<string, string>;
        delaisCompl?: Array<{
          valeur?: number;
          duree?: number;
          unite?: string;
          motif?: string;
          libelle?: string;
        }>;
        arrets?: Array<{
          dateDebut?: string;
          debut?: string;
          dateReprise?: string;
          fin?: string;
          motif?: string;
        }>;
      };
      troncons?: PcProjectData['tronconsEgout'];
    };

    const safeStr = (val: unknown): string => {
      if (typeof val === 'string') return val.trim();
      if (typeof val === 'number' && Number.isFinite(val)) return String(val);
      return '';
    };

    const parsePcNum = (val: unknown, fallback = 0): number => {
      if (typeof val === 'number') return Number.isFinite(val) ? val : fallback;
      if (typeof val === 'string') {
        const cleaned = val.replace(/\s+/g, '').replace(',', '.');
        if (!cleaned) return fallback;
        const n = Number(cleaned);
        return Number.isFinite(n) ? n : fallback;
      }
      return fallback;
    };

    const normMatchKey = (val: string): string =>
      val.toLowerCase().replace(/[_\s]+/g, ' ').trim();

    const normalizeDateStr = (val: unknown, fallback: string): string => {
      if (typeof val !== 'string') return fallback;
      const trimmed = val.trim();
      if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
        return trimmed.slice(0, 10);
      }
      if (/^\d{4}-\d{2}$/.test(trimmed)) {
        return `${trimmed}-01`;
      }
      const frMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
      if (frMatch) {
        return `${frMatch[3]}-${frMatch[2]}-${frMatch[1]}`;
      }
      const frMonthMatch = /^(\d{2})\/(\d{4})$/.exec(trimmed);
      if (frMonthMatch) {
        return `${frMonthMatch[2]}-${frMonthMatch[1]}-01`;
      }
      return fallback;
    };

    const isNativePcDossier = (obj: unknown): obj is PcProjectData =>
      Boolean(
        obj &&
          typeof obj === 'object' &&
          ('nomProjet' in obj ||
            'infosAdministratives' in obj ||
            'delais' in obj ||
            'marche3P' in obj ||
            'tronconsEgout' in obj ||
            'troncons' in obj ||
            'historiqueEA' in obj)
      );

    let createdProjectsCount = 0;
    let updatedProjectsCount = 0;
    let importedEventsCount = 0;
    let recognized = false;
    let lastProjectId: string | undefined;
    const allWarnings: string[] = [];
    const syncStats = {
      budget: 0,
      troncons: 0,
      ea: 0,
      carnet: 0,
      delais: 0,
    };
    const knownProjects: Project[] = [...projects];

    const pcCalendarDocs: Array<{
      id: string;
      projectId: string;
      date: string;
      title: string;
      details: string;
      startTime: string;
      durationMinutes: number;
      allDay: boolean;
      location: string;
      entryType: string;
      source: string;
    }> = calendarEntries
      .filter((e) => e.source === 'project-controler')
      .map((e) => ({
        id: e.id,
        projectId: e.projectId,
        date: e.date,
        title: e.title,
        details: e.details || '',
        startTime: e.startTime || '',
        durationMinutes: e.durationMinutes ?? 480,
        allDay: e.allDay ?? true,
        location: e.location || '',
        entryType: e.entryType,
        source: e.source || 'project-controler',
      }));

    const upsertPcDossier = async (d: PcProjectData) => {
      recognized = true;
      const fallbackBaseName = opts?.fallbackName
        ? opts.fallbackName
            .replace(/\.json$/i, '')
            .replace(/_sauvegarde$/i, '')
            .trim()
        : '';

      const rawNomCandidate = safeStr(d.nomProjet);
      const rawNomProjet =
        rawNomCandidate && rawNomCandidate !== 'Nouveau_Chantier_Vierge'
          ? rawNomCandidate
          : '';
      const rawCode = safeStr(d.infosAdministratives?.marche);
      const rawName = safeStr(d.infosAdministratives?.intitule);

      const rawTronconsSource = Array.isArray(d.tronconsEgout)
        ? d.tronconsEgout
        : Array.isArray(d.troncons)
        ? d.troncons
        : null;

      const hasContent =
        Boolean(rawCode) ||
        Boolean(rawName) ||
        Boolean(rawNomProjet) ||
        (Array.isArray(d.marche3P) && d.marche3P.length > 0) ||
        (Array.isArray(d.avenants) && d.avenants.length > 0) ||
        (Boolean(rawTronconsSource) && rawTronconsSource!.length > 0) ||
        (Array.isArray(d.historiqueEA) && d.historiqueEA.length > 0) ||
        Boolean(d.delais?.os) ||
        Object.keys(d.delais?.joursMarques ?? {}).length > 0;

      if (!opts?.manual && !hasContent) {
        return;
      }

      const code = (
        rawCode ||
        rawNomProjet ||
        fallbackBaseName ||
        'PC-DOSSIER'
      ).slice(0, 64);
      const name = (
        rawName ||
        rawNomProjet ||
        fallbackBaseName ||
        code
      ).slice(0, 180);
      const commune = (
        safeStr(d.infosAdministratives?.lieu) || 'Chantier'
      ).slice(0, 100);

      const sumLines = (rows?: PcLineItem[]) =>
        (Array.isArray(rows) ? rows : []).reduce((acc, r) => {
          if (!r || typeof r !== 'object') return acc;
          const qte = parsePcNum(r.qte ?? r.quantite, 0);
          const pu = parsePcNum(r.pu ?? r.prixUnitaire, 0);
          const direct = parsePcNum(r.total ?? r.montant, 0);
          const lineVal = qte * pu > 0 ? qte * pu : direct;
          return acc + Math.max(0, lineVal);
        }, 0);

      const hasBudgetPayload =
        Array.isArray(d.marche3P) || Array.isArray(d.avenants);
      const marcheTotalReviseEur = Math.max(
        0,
        Math.round((sumLines(d.marche3P) + sumLines(d.avenants)) * 100) / 100
      );

      const hasEaPayload = Array.isArray(d.historiqueEA);
      let cumulEaValidesEur = 0;
      let eaEnCoursEur = 0;
      for (const ea of hasEaPayload ? d.historiqueEA! : []) {
        if (!ea || typeof ea !== 'object') continue;
        const amt = Math.max(0, parsePcNum(ea.montant, 0));
        if (ea.enCours || ea.statut === 'en_cours') {
          eaEnCoursEur += amt;
        } else {
          cumulEaValidesEur += amt;
        }
      }
      cumulEaValidesEur = Math.round(cumulEaValidesEur * 100) / 100;
      eaEnCoursEur = Math.round(eaEnCoursEur * 100) / 100;

      const existingMatch = knownProjects.find((p) => {
        const pCodeNorm = normMatchKey(p.code);
        const pNameNorm = normMatchKey(p.name);
        if (rawCode && (p.code.toLowerCase() === rawCode.toLowerCase() || pCodeNorm === normMatchKey(rawCode))) {
          return true;
        }
        if (rawName && (p.name.toLowerCase() === rawName.toLowerCase() || pNameNorm === normMatchKey(rawName))) {
          return true;
        }
        if (
          rawNomProjet &&
          (p.code.toLowerCase() === rawNomProjet.toLowerCase() ||
            p.name.toLowerCase() === rawNomProjet.toLowerCase() ||
            pCodeNorm === normMatchKey(rawNomProjet) ||
            pNameNorm === normMatchKey(rawNomProjet))
        ) {
          return true;
        }
        if (
          !rawCode &&
          !rawName &&
          !rawNomProjet &&
          fallbackBaseName &&
          (pCodeNorm === normMatchKey(fallbackBaseName) ||
            pNameNorm === normMatchKey(fallbackBaseName))
        ) {
          return true;
        }
        return false;
      });

      const opIndex = createdProjectsCount + updatedProjectsCount;
      let targetProjId =
        existingMatch?.id ||
        sanitizeFirestoreId(`proj-${Date.now()}-${opIndex}`, 'proj');

      const startDate = normalizeDateStr(
        d.delais?.os,
        existingMatch?.startDate ?? '2026-09-01'
      );

      const computedDelais = computeProjectControlerDelais(d.delais);

      const contractualEndDate =
        computedDelais.hasComputedRemaining && computedDelais.contractualEndDate
          ? computedDelais.contractualEndDate
          : normalizeDateStr(d.delais?.finCalendrier, '') ||
            existingMatch?.contractualEndDate ||
            existingMatch?.estimatedEndDate ||
            '2027-02-28';

      const delaiRestantJours = computedDelais.hasComputedRemaining
        ? computedDelais.remainingDays
        : /^\d{4}-\d{2}-\d{2}$/.test(contractualEndDate)
        ? Math.max(
            -3650,
            Math.min(
              10000,
              Math.ceil(
                (new Date(contractualEndDate).getTime() - Date.now()) /
                  (1000 * 60 * 60 * 24)
              )
            )
          )
        : existingMatch?.delaiRestantJours ?? 0;

      const estimatedEndDate =
        existingMatch?.estimatedEndDate &&
        existingMatch.estimatedEndDate !== existingMatch.contractualEndDate
          ? existingMatch.estimatedEndDate
          : contractualEndDate;

      const nextProjectData: Project = {
        id: targetProjId,
        code,
        name,
        commune,
        color:
          existingMatch?.color ??
          PROJECT_COLOR_PALETTE[
            knownProjects.length % PROJECT_COLOR_PALETTE.length
          ].hex,
        marcheTotalReviseEur: hasBudgetPayload
          ? marcheTotalReviseEur
          : existingMatch?.marcheTotalReviseEur ?? 0,
        cumulEaValidesEur: hasEaPayload
          ? cumulEaValidesEur
          : existingMatch?.cumulEaValidesEur ?? 0,
        eaEnCoursEur: hasEaPayload
          ? eaEnCoursEur
          : existingMatch?.eaEnCoursEur ?? 0,
        eaEnCoursCoche: hasEaPayload
          ? eaEnCoursEur > 0
          : existingMatch?.eaEnCoursCoche ?? true,
        delaiRestantJours,
        startDate,
        contractualEndDate,
        estimatedEndDate,
      };

      const projectChanged =
        !existingMatch ||
        existingMatch.code !== nextProjectData.code ||
        existingMatch.name !== nextProjectData.name ||
        existingMatch.commune !== nextProjectData.commune ||
        existingMatch.marcheTotalReviseEur !== nextProjectData.marcheTotalReviseEur ||
        existingMatch.cumulEaValidesEur !== nextProjectData.cumulEaValidesEur ||
        existingMatch.eaEnCoursEur !== nextProjectData.eaEnCoursEur ||
        existingMatch.delaiRestantJours !== nextProjectData.delaiRestantJours ||
        existingMatch.startDate !== nextProjectData.startDate ||
        existingMatch.contractualEndDate !== nextProjectData.contractualEndDate ||
        existingMatch.estimatedEndDate !== nextProjectData.estimatedEndDate;

      if (!existingMatch) {
        const upsertedId = await handleUpsertProject(nextProjectData, { silent: true });
        if (!upsertedId) {
          throw new Error(`Impossible de créer le chantier ${code}.`);
        }
        targetProjId = upsertedId;
        nextProjectData.id = upsertedId;
        createdProjectsCount += 1;
        knownProjects.push(nextProjectData);
      } else {
        if (projectChanged) {
          const upsertedId = await handleUpsertProject(nextProjectData, { silent: true });
          if (!upsertedId) {
            throw new Error(`Impossible de mettre à jour le chantier ${code}.`);
          }
          targetProjId = upsertedId;
          nextProjectData.id = upsertedId;
        }
        const idxKnown = knownProjects.findIndex((p) => p.id === targetProjId);
        if (idxKnown >= 0) knownProjects[idxKnown] = nextProjectData;
      }

      await ensureControllerProfileExists();
      const projDocRef = doc(db, 'controllers', uid, 'projects', targetProjId);
      const projCheckSnap = await getDoc(projDocRef);
      if (!projCheckSnap.exists()) {
        const ensuredId = await handleUpsertProject(nextProjectData, {
          silent: true,
        });
        if (!ensuredId) {
          throw new Error(`Impossible de vérifier le chantier ${code}.`);
        }
        targetProjId = ensuredId;
        nextProjectData.id = ensuredId;
      }

      // Hydrater les collections natives Project-Controler (Meta, 3P, EA, Feuille de délai)
      const existingMeta = pcDossiers.find((m) => m.projectId === targetProjId);
      const metaRef = doc(db, 'controllers', uid, 'pcDossiers', targetProjId);
      const metaSnap = await getDoc(metaRef);
      const entrepriseVal =
        safeStr(d.infosAdministratives?.entrepreneur) ||
        safeStr(d.infosAdministratives?.entreprise) ||
        existingMeta?.entrepriseNom ||
        '';
      const preposeVal =
        safeStr(d.infosAdministratives?.preposeSurveillance) ||
        safeStr(d.infosAdministratives?.controleur) ||
        existingMeta?.preposeSurveillance ||
        controller.displayName ||
        '';
      const rawBaseDelai = parsePcNum(
        d.delais?.base,
        existingMeta?.baseDelai ?? Math.max(0, delaiRestantJours)
      );
      const hydratedMeta: PcDossierMeta = {
        id: targetProjId,
        projectId: targetProjId,
        entrepriseNom: entrepriseVal.slice(0, 160),
        entrepriseAdresse: (
          safeStr(d.infosAdministratives?.entrepriseAdresse) ||
          existingMeta?.entrepriseAdresse ||
          ''
        ).slice(0, 240),
        adresseChantier: (
          safeStr(d.infosAdministratives?.adresseChantier) ||
          commune ||
          existingMeta?.adresseChantier ||
          ''
        ).slice(0, 240),
        preposeSurveillance: preposeVal.slice(0, 120),
        horaireDebut: normalizeTimeStr(
          safeStr(d.infosAdministratives?.horaireDebut) || existingMeta?.horaireDebut,
          '07:30'
        ),
        horaireFin: normalizeTimeStr(
          safeStr(d.infosAdministratives?.horaireFin) || existingMeta?.horaireFin,
          '16:00'
        ),
        osDate: normalizeDateStr(d.delais?.os, startDate),
        baseDelai: Math.max(0, Math.min(10000, Math.round(rawBaseDelai))),
        uniteDelai: d.delais?.unite === 'JC' ? 'JC' : 'JO',
        dateMes: normalizeDateStr(
          d.delais?.dateMes,
          existingMeta?.dateMes || ''
        ),
        tvaRate: Math.max(0, Math.min(100, finiteNum(existingMeta?.tvaRate, 21))),
        notesAdmin: (
          safeStr(d.infosAdministratives?.notes) ||
          existingMeta?.notesAdmin ||
          ''
        ).slice(0, 2000),
        references: (rawCode || existingMeta?.references || '').slice(0, 250),
        pseudo: (safeStr(d.pseudo) || existingMeta?.pseudo || '').slice(0, 80),
        mo: (safeStr(d.infosAdministratives?.mo) || existingMeta?.mo || 'I.N.A.S.E.P.').slice(
          0,
          180
        ),
        auteur: (
          safeStr(d.infosAdministratives?.auteur) ||
          existingMeta?.auteur ||
          'I.N.A.S.E.P.'
        ).slice(0, 180),
        controleur: (
          safeStr(d.infosAdministratives?.controleur) ||
          existingMeta?.controleur ||
          controller.displayName ||
          ''
        ).slice(0, 120),
        jdtStatus: existingMeta?.jdtStatus || 'active',
        standbySince: existingMeta?.standbySince || '',
        closedAt: existingMeta?.closedAt || '',
        mesDuree: Math.max(
          0,
          Math.min(
            5000,
            Math.round(parsePcNum(d.delais?.mesDuree, existingMeta?.mesDuree ?? 0))
          )
        ),
        mesUnite: d.delais?.mesUnite === 'JC' ? 'JC' : 'JO',
        finCalendrier: normalizeDateStr(
          d.delais?.finCalendrier,
          existingMeta?.finCalendrier || ''
        ),
        compteurTroncons: Math.max(
          0,
          Math.min(
            100000,
            Math.round(
              parsePcNum(
                d.compteurTroncons,
                Array.isArray(d.tronconsEgout) ? d.tronconsEgout.length : 0
              )
            )
          )
        ),
        ordreTroncons: Math.max(
          0,
          Math.min(
            100000,
            Math.round(
              parsePcNum(
                d.ordreTroncons,
                Array.isArray(d.tronconsEgout) ? d.tronconsEgout.length : 0
              )
            )
          )
        ),
        standbyPeriods: existingMeta?.standbyPeriods || [],
      };

      const metaFields = {
        entrepriseNom: hydratedMeta.entrepriseNom,
        entrepriseAdresse: hydratedMeta.entrepriseAdresse,
        adresseChantier: hydratedMeta.adresseChantier,
        preposeSurveillance: hydratedMeta.preposeSurveillance,
        horaireDebut: hydratedMeta.horaireDebut,
        horaireFin: hydratedMeta.horaireFin,
        osDate: hydratedMeta.osDate,
        baseDelai: hydratedMeta.baseDelai,
        uniteDelai: hydratedMeta.uniteDelai,
        dateMes: hydratedMeta.dateMes,
        tvaRate: hydratedMeta.tvaRate,
        notesAdmin: hydratedMeta.notesAdmin,
        references: hydratedMeta.references || '',
        pseudo: hydratedMeta.pseudo || '',
        mo: hydratedMeta.mo || '',
        auteur: hydratedMeta.auteur || '',
        controleur: hydratedMeta.controleur || '',
        mesDuree: hydratedMeta.mesDuree || 0,
        mesUnite: hydratedMeta.mesUnite || 'JO',
        finCalendrier: hydratedMeta.finCalendrier || '',
        compteurTroncons: hydratedMeta.compteurTroncons || 0,
        ordreTroncons: hydratedMeta.ordreTroncons || 0,
        updatedAt: serverTimestamp(),
      };
      const metaData = metaSnap.exists()
        ? (metaSnap.data() as Record<string, unknown>)
        : undefined;
      if (
        metaSnap.exists() &&
        isExistingDocUpdateCompatible(
          metaData,
          uid,
          targetProjId,
          ALLOWED_PC_DOSSIER_KEYS
        )
      ) {
        try {
          await updateDoc(metaRef, metaFields);
        } catch {
          await deleteDoc(metaRef).catch(() => {});
          await setDoc(metaRef, {
            ownerUid: uid,
            projectId: targetProjId,
            ...metaFields,
            createdAt: serverTimestamp(),
          });
        }
      } else {
        if (metaSnap.exists()) {
          await deleteDoc(metaRef).catch(() => {});
        }
        await setDoc(metaRef, {
          ownerUid: uid,
          projectId: targetProjId,
          ...metaFields,
          createdAt: serverTimestamp(),
        });
      }

      lastProjectId = targetProjId;
      if (Array.isArray(d.mrPostes) && d.mrPostes.length > 0) {
        try {
          const normalizedMr = d.mrPostes
            .filter((mp): mp is Record<string, unknown> => Boolean(mp && typeof mp === 'object'))
            .map((mp) => {
              const qVal = parsePcNum(mp.quantite ?? mp.qte, 0);
              const tp = safeStr(mp.typePrix).toUpperCase();
              const u = safeStr(mp.unite);
              return {
                numero: safeStr(mp.numero),
                code: safeStr(mp.code),
                chapitre: safeStr(mp.chapitre),
                typePrix: tp,
                libelle: safeStr(mp.libelle),
                unite: u,
                qte: qVal,
                quantite: qVal,
                qteUnitaire: /^(QF|PM)$/i.test(tp) || (qVal === 0 && /^(QF|PM)$/i.test(u)),
                section: safeStr(mp.section),
                remarques: safeStr(mp.remarques),
              };
            });
          window.localStorage.setItem(
            `boc_pc_mr_${targetProjId}`,
            JSON.stringify({
              fileName: safeStr(d.metreRecapMeta?.fileName) || 'Métré Récapitulatif (JSON)',
              postes: normalizedMr,
            })
          );
          window.dispatchEvent(
            new CustomEvent('boc-mr-updated', { detail: { projectId: targetProjId } })
          );
        } catch {
          // ignore localStorage errors
        }
      }
      const importWarnings: string[] = [];

      // Hydrater les lignes 3P & Avenants si présentes
      const importedLines: PcBudgetLine[] = [];
      const usedImportLineIds = new Set<string>();
      const pushLines = (rows: PcLineItem[] | undefined, kind: PcBudgetKind) => {
        if (!Array.isArray(rows)) return;
        rows.forEach((r, idx) => {
          if (!r || typeof r !== 'object') return;
          const fallbackPoste = `${kind.toUpperCase()}-${idx + 1}`;
          const poste =
            (
              safeStr(r.id) ||
              safeStr(r.poste) ||
              safeStr(r.numero) ||
              fallbackPoste
            )
              .trim()
              .slice(0, 40) || fallbackPoste;
          const libelle =
            (
              safeStr(r.desc) ||
              safeStr(r.libelle) ||
              safeStr(r.designation) ||
              safeStr(r.description) ||
              `Poste ${poste}`
            )
              .trim()
              .slice(0, 300) || `Poste ${poste}`;
          const qtePrevue = Math.max(0, parsePcNum(r.qte ?? r.quantite, 0));
          const pu = Math.max(0, parsePcNum(r.pu ?? r.prixUnitaire, 0));
          const direct = Math.max(0, parsePcNum(r.total ?? r.montant, 0));
          const effectiveQte =
            qtePrevue === 0 && pu === 0 && direct > 0 ? 1 : qtePrevue;
          const effectivePu =
            qtePrevue === 0 && pu === 0 && direct > 0 ? direct : pu;
          const lineId = dedupeDocId(
            usedImportLineIds,
            `imp-${targetProjId}-${kind}-${idx}`,
            'pcline'
          );
          importedLines.push({
            id: lineId,
            projectId: targetProjId,
            kind,
            poste,
            libelle,
            unite: (safeStr(r.u) || safeStr(r.unite) || 'fft').slice(0, 24),
            qtePrevue: effectiveQte,
            pu: effectivePu,
            qteRealisee: Math.max(0, parsePcNum(r.qteRealisee, 0)),
            sortOrder: importedLines.length + 1,
            ref: safeStr(r.ref).slice(0, 80),
            code: safeStr(r.code).slice(0, 80),
            remarques: safeStr(r.remarques).slice(0, 2000),
            avenantType: safeStr(r.type).slice(0, 24),
          });
        });
      };
      pushLines(d.marche3P, '3p');
      pushLines(d.avenants, 'avenant');

      if (hasBudgetPayload) {
        try {
          const liveLineSnap = await getDocs(
            query(
              collection(db, 'controllers', uid, 'pcBudgetLines'),
              where('ownerUid', '==', uid)
            )
          );
          const existingByLineId = new Map<string, Record<string, unknown>>();
          const existingLineIds = new Set<string>();
          liveLineSnap.docs.forEach((docSnap) => {
            const data = docSnap.data() as Record<string, unknown>;
            existingByLineId.set(docSnap.id, data);
            if (data.projectId === targetProjId) existingLineIds.add(docSnap.id);
          });
          const newIds = new Set(importedLines.map((l) => l.id));
          const budgetPreDeleteOps: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
          const budgetUpdateOps: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
          const budgetCreateOps: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
          importedLines.forEach((l) => {
            const ref = doc(db, 'controllers', uid, 'pcBudgetLines', l.id);
            const payload = {
              kind: l.kind,
              poste: sliceCodepoints(l.poste, 40) || 'P',
              libelle: sliceCodepoints(l.libelle, 300) || sliceCodepoints(l.poste, 40) || 'P',
              unite: sliceCodepoints(l.unite || 'fft', 24),
              qtePrevue: Math.max(0, finiteNum(l.qtePrevue, 0)) || 0,
              pu: Math.max(0, finiteNum(l.pu, 0)) || 0,
              qteRealisee: Math.max(0, finiteNum(l.qteRealisee, 0)) || 0,
              sortOrder: Math.max(0, finiteNum(l.sortOrder, 0)) || 0,
              ref: sliceCodepoints(l.ref || '', 80),
              code: sliceCodepoints(l.code || '', 80),
              remarques: sliceCodepoints(l.remarques || '', 2000),
              avenantType: sliceCodepoints(l.avenantType || '', 24),
              updatedAt: serverTimestamp(),
            };
            const prevData = existingByLineId.get(l.id);
            if (
              isExistingDocUpdateCompatible(
                prevData,
                uid,
                targetProjId,
                ALLOWED_PC_BUDGET_KEYS
              )
            ) {
              budgetUpdateOps.push((b) => b.update(ref, payload));
            } else {
              if (prevData) budgetPreDeleteOps.push((b) => b.delete(ref));
              budgetCreateOps.push((b) =>
                b.set(ref, {
                  ownerUid: uid,
                  projectId: targetProjId,
                  ...payload,
                  createdAt: serverTimestamp(),
                })
              );
            }
          });
          const failedBudget = await commitSplitBatchActions(
            budgetUpdateOps,
            budgetCreateOps,
            budgetPreDeleteOps,
            { continueOnSingleError: true, label: 'pcBudgetLines' }
          );
          const delLineIds = Array.from(existingLineIds).filter(
            (id) => !newIds.has(id)
          );
          const failedBudgetDel = await commitDeleteRefsWithFallback(
            delLineIds.map((id) => doc(db, 'controllers', uid, 'pcBudgetLines', id)),
            true
          );
          if (failedBudget > 0 || failedBudgetDel > 0) {
            importWarnings.push(`Bordereau 3P (${failedBudget + failedBudgetDel} élément(s))`);
          }
          syncStats.budget += Math.max(0, importedLines.length - failedBudget);
        } catch (budgetErr) {
          console.warn('[B.O.C] Avertissement étape Bordereau 3P :', budgetErr);
          importWarnings.push('Bordereau 3P');
        }
      }

      // Hydrater les tronçons Project-Controler V2
      if (Array.isArray(rawTronconsSource)) {
        const usedImportTronconIds = new Set<string>();
        const safeProjSlug = sanitizeFirestoreId(targetProjId, 'proj');
        const importedTroncons: PcTroncon[] = rawTronconsSource
          .filter((t): t is NonNullable<typeof t> => Boolean(t && typeof t === 'object'))
          .map((t, idx) => {
            const dnVal = Math.max(0, parsePcNum(t.dn, 300) || 300);
            const rawAmoDint = Math.max(0, parsePcNum(t.cvAmo?.dint, 0));
            const rawAvaDint = Math.max(0, parsePcNum(t.cvAva?.dint, 0));
            const refStr = (safeStr(t.ref).trim() || `L${idx + 1}`).slice(0, 40) || `L${idx + 1}`;
            const cleanRef = refStr.replace(/[^a-zA-Z0-9_-]/g, '');
            return {
              id: dedupeDocId(
                usedImportTronconIds,
                `pctr-${safeProjSlug}-${cleanRef || idx}`,
                'pctr'
              ),
              projectId: targetProjId,
              ref: refStr,
              ordreEncodage: Math.max(
                0,
                Math.min(100000, Math.round(parsePcNum(t.ordreEncodage, idx + 1)))
              ),
              de: safeStr(t.de).slice(0, 40),
              a: safeStr(t.a).slice(0, 40),
              long: Math.max(0, Math.min(100000, parsePcNum(t.long, 0))),
              p_amo: Math.max(0, parsePcNum(t.p_amo, 0)),
              p_ava: Math.max(0, parsePcNum(t.p_ava, 0)),
              sf: Math.max(0, parsePcNum(t.sf, 0)),
              fond: Math.max(0, parsePcNum(t.fond, 0)),
              rev:
                t.rev !== undefined && t.rev !== null
                  ? Math.max(0, parsePcNum(t.rev, 0.3))
                  : 0.3,
              epExist: Math.max(0, parsePcNum(t.epExist, 0)),
              natureTuyau: (safeStr(t.natureTuyau) || 'BA').slice(0, 40),
              dn: dnVal,
              diamExt: Math.max(0, parsePcNum(t.diamExt, dnVal) || dnVal),
              milieu: (safeStr(t.milieu) || 'TN').slice(0, 40),
              remblaiType: (safeStr(t.remblaiType) || 'Terrain Naturel').slice(0, 60),
              chauxPourcent: Math.max(0, Math.min(100, parsePcNum(t.chauxPourcent, 0))),
              d9000Type: safeStr(t.d9000Type).slice(0, 40),
              fait: t.fait !== false,
              lt_force:
                t.lt_force !== undefined &&
                t.lt_force !== null &&
                parsePcNum(t.lt_force, 0) > 0
                  ? parsePcNum(t.lt_force, 0)
                  : null,
              insp_porter: Boolean(t.insp_porter),
              insp_qte:
                t.insp_qte !== undefined && t.insp_qte !== null
                  ? Math.max(0, parsePcNum(t.insp_qte, 0))
                  : null,
              cet_porter: Boolean(t.cet_porter),
              cet_qte:
                t.cet_qte !== undefined && t.cet_qte !== null
                  ? Math.max(0, parsePcNum(t.cet_qte, 0))
                  : null,
              cet_porteeA: safeStr(t.cet_porteeA).slice(0, 32),
              hasRocheux: Boolean(
                t.rocheux &&
                  (parsePcNum(t.rocheux.l, 0) > 0 || parsePcNum(t.rocheux.p, 0) > 0)
              ),
              rocheuxL: Math.max(0, parsePcNum(t.rocheux?.l, 0)),
              rocheuxP: Math.max(0, parsePcNum(t.rocheux?.p, 0)),
              hasCompact: Boolean(
                t.compact &&
                  (parsePcNum(t.compact.l, 0) > 0 || parsePcNum(t.compact.p, 0) > 0)
              ),
              compactL: Math.max(0, parsePcNum(t.compact?.l, 0)),
              compactP: Math.max(0, parsePcNum(t.compact?.p, 0)),
              hasRemplacement: Boolean(
                t.remplacement &&
                  (parsePcNum(t.remplacement.l, 0) > 0 ||
                    parsePcNum(t.remplacement.p, 0) > 0)
              ),
              remplacementL: Math.max(0, parsePcNum(t.remplacement?.l, 0)),
              remplacementP: Math.max(0, parsePcNum(t.remplacement?.p, 0)),
              hasBlindage: Boolean(
                t.blindage &&
                  (parsePcNum(t.blindage.l, 0) > 0 || parsePcNum(t.blindage.p, 0) > 0)
              ),
              blindageL: Math.max(0, parsePcNum(t.blindage?.l, 0)),
              blindageP: Math.max(0, parsePcNum(t.blindage?.p, 0)),
              avecEnrobage: Boolean(t.avecEnrobage),
              cvAmoDint: rawAmoDint > 20 ? rawAmoDint / 1000 : rawAmoDint,
              cvAmoH: Math.max(0, parsePcNum(t.cvAmo?.h, 0)),
              cvAvaDint: rawAvaDint > 20 ? rawAvaDint / 1000 : rawAvaDint,
              cvAvaH: Math.max(0, parsePcNum(t.cvAva?.h, 0)),
            };
          });
        try {
          const failedTroncons = await handleReplaceProjectTroncons(
            targetProjId,
            importedTroncons,
            { continueOnSingleError: true }
          );
          if (failedTroncons > 0) {
            importWarnings.push(`Tronçons (${failedTroncons} élément(s))`);
          }
          syncStats.troncons += Math.max(0, importedTroncons.length - failedTroncons);
        } catch (tronconErr) {
          console.warn('[B.O.C] Avertissement étape Tronçons :', tronconErr);
          importWarnings.push('Tronçons');
        }
      }

      // Hydrater les EA si présents (y compris tableau vide lors d'une mise à jour)
      const importedEas: PcEaStatement[] = [];
      const eaDetailStates: PcCarnetState[] = [];
      const usedImportEaIds = new Set<string>();
      const usedEaDetailIds = new Set<string>();
      if (hasEaPayload) {
        d.historiqueEA!.forEach((ea, idx) => {
          if (!ea || typeof ea !== 'object') return;
          const eaId = dedupeDocId(usedImportEaIds, `impea-${targetProjId}-${idx}`, 'pcea');
          const indiceMatch = safeStr(ea.indice).match(/\d+/);
          const parsedEaNum = parsePcNum(
            ea.numero ?? (indiceMatch ? Number(indiceMatch[0]) : undefined),
            idx + 1
          );
          const num = Math.max(
            1,
            Math.min(10000, Math.round(parsedEaNum || idx + 1))
          );
          const indice = (
            safeStr(ea.indice) || `EA ${String(num).padStart(2, '0')}`
          ).slice(0, 24);
          importedEas.push({
            id: eaId,
            projectId: targetProjId,
            numero: num,
            indice,
            date: normalizeDateStr(ea.date, startDate),
            montant: Math.max(0, parsePcNum(ea.montant, 0)),
            statut:
              ea.enCours || ea.statut === 'en_cours' ? 'en_cours' : 'valide',
            note: (safeStr(ea.remarque) || safeStr(ea.note)).slice(0, 500),
          });
          if (Array.isArray(ea.detailParPoste)) {
            const budgetByPoste = new Map<string, PcBudgetLine>();
            const budgetSource = hasBudgetPayload
              ? importedLines
              : pcBudgetLines.filter((l) => l.projectId === targetProjId);
            budgetSource.forEach((bl) => {
              if (bl.poste && !budgetByPoste.has(bl.poste)) {
                budgetByPoste.set(bl.poste, bl);
              }
            });
            ea.detailParPoste.forEach((dp, dpIdx) => {
              if (!dp || typeof dp !== 'object') return;
              const posteId = safeStr(dp.posteId).slice(0, 80);
              if (!posteId) return;
              const matchedLine = budgetByPoste.get(posteId);
              const qteVal = parsePcNum(dp.qte, 0);
              const montantVal = parsePcNum(dp.montant, 0);
              const rawPu = parsePcNum(dp.pu, 0);
              const resolvedPu =
                rawPu > 0
                  ? rawPu
                  : matchedLine && matchedLine.pu > 0
                  ? matchedLine.pu
                  : qteVal !== 0 && montantVal !== 0
                  ? Math.round((montantVal / qteVal) * 10000) / 10000
                  : 0;
              eaDetailStates.push({
                id: dedupeDocId(
                  usedEaDetailIds,
                  `eadet-${eaId}-${posteId}-${dpIdx}`,
                  'eadet'
                ),
                projectId: targetProjId,
                stateType: 'ea_detail',
                key: eaId,
                posteId,
                libelle: (safeStr(dp.posteLabel) || matchedLine?.libelle || '').slice(0, 300),
                unite: '',
                formuleTxt: '',
                quantite: qteVal,
                qteSnapshot: parsePcNum(dp.qteOrigine ?? dp.qte, 0),
                valNum: resolvedPu,
                valNum2: montantVal,
                porteeA: indice,
                coche: false,
                deverrouille: false,
                ignored: false,
                posteIdSnapshot: '',
                annotation: '',
                formuleSupplement: '',
                textValue: '',
                layerKey: '',
                lExpr: '',
                wExpr: '',
                eExpr: '',
                l: 0,
                w: 0,
                e: 0,
                sortOrder: dpIdx + 1,
              });
            });
          }
        });

        try {
          const liveEaSnap = await getDocs(
            query(
              collection(db, 'controllers', uid, 'pcEaStatements'),
              where('ownerUid', '==', uid)
            )
          );
          const existingByEaId = new Map<string, Record<string, unknown>>();
          const existingEaIds = new Set<string>();
          liveEaSnap.docs.forEach((docSnap) => {
            const data = docSnap.data() as Record<string, unknown>;
            existingByEaId.set(docSnap.id, data);
            if (data.projectId === targetProjId) existingEaIds.add(docSnap.id);
          });
          const newEaIds = new Set(importedEas.map((e) => e.id));
          const eaPreDeleteOps: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
          const eaUpdateOps: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
          const eaCreateOps: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
          importedEas.forEach((ea) => {
            const ref = doc(db, 'controllers', uid, 'pcEaStatements', ea.id);
            const payload = {
              numero: ea.numero,
              indice:
                sliceCodepoints(ea.indice || `EA ${String(ea.numero).padStart(2, '0')}`, 24) ||
                `EA ${String(ea.numero).padStart(2, '0')}`,
              date: ea.date,
              montant: ea.montant,
              statut: ea.statut,
              note: sliceCodepoints(ea.note || '', 500),
              updatedAt: serverTimestamp(),
            };
            const prevData = existingByEaId.get(ea.id);
            if (
              isExistingDocUpdateCompatible(
                prevData,
                uid,
                targetProjId,
                ALLOWED_PC_EA_KEYS
              )
            ) {
              eaUpdateOps.push((b) => b.update(ref, payload));
            } else {
              if (prevData) eaPreDeleteOps.push((b) => b.delete(ref));
              eaCreateOps.push((b) =>
                b.set(ref, {
                  ownerUid: uid,
                  projectId: targetProjId,
                  ...payload,
                  createdAt: serverTimestamp(),
                })
              );
            }
          });
          const failedEa = await commitSplitBatchActions(eaUpdateOps, eaCreateOps, eaPreDeleteOps, {
            continueOnSingleError: true,
            label: 'pcEaStatements',
          });
          const delEaIds = Array.from(existingEaIds).filter(
            (id) => !newEaIds.has(id)
          );
          const failedEaDel = await commitDeleteRefsWithFallback(
            delEaIds.map((id) => doc(db, 'controllers', uid, 'pcEaStatements', id)),
            true
          );
          if (failedEa > 0 || failedEaDel > 0) {
            importWarnings.push(`Historique EA (${failedEa + failedEaDel} élément(s))`);
          }
          syncStats.ea += Math.max(0, importedEas.length - failedEa);
        } catch (eaErr) {
          console.warn('[B.O.C] Avertissement étape EA :', eaErr);
          importWarnings.push('Historique EA');
        }
      }

      // Hydrater les états du carnet de mesurage (manuelles, statuts, overrides, voirie, démolition, justifications, observations)
      const carnetMesurageObj =
        d.carnetMesurage &&
        typeof d.carnetMesurage === 'object' &&
        !Array.isArray(d.carnetMesurage)
          ? d.carnetMesurage
          : null;
      const hasCarnetPayload = Boolean(
        carnetMesurageObj ||
          d.configVoirie ||
          d.configDemolition ||
          d.justificationsCumul ||
          d.delais?.observationsOverrides ||
          hasEaPayload
      );

      const rawCarnetStates: PcCarnetState[] = [...eaDetailStates];
      const baseState = (
        idSuffix: string,
        stateType: PcCarnetState['stateType'],
        key: string,
        sortOrder = 0
      ): PcCarnetState => ({
        id: sanitizeFirestoreId(`pccs-${targetProjId}-${idSuffix}`, 'pccs'),
        projectId: targetProjId,
        stateType,
        key: sliceCodepoints(key.trim(), 140) || 'state',
        posteId: '',
        libelle: '',
        unite: '',
        formuleTxt: '',
        quantite: 0,
        qteSnapshot: 0,
        valNum: 0,
        valNum2: 0,
        porteeA: '',
        coche: false,
        deverrouille: false,
        ignored: false,
        posteIdSnapshot: '',
        annotation: '',
        formuleSupplement: '',
        textValue: '',
        layerKey: '',
        lExpr: '',
        wExpr: '',
        eExpr: '',
        l: 0,
        w: 0,
        e: 0,
        sortOrder,
      });

      (Array.isArray(carnetMesurageObj?.lignesManuelles)
        ? carnetMesurageObj!.lignesManuelles!
        : []
      ).forEach((lm, idx) => {
        if (!lm || typeof lm !== 'object') return;
        const lid = safeStr(lm.id) || `lm-${idx}`;
        rawCarnetStates.push({
          ...baseState(`man-${lid}`, 'manual_line', lid, idx + 1),
          posteId: safeStr(lm.posteId).slice(0, 80),
          libelle: (safeStr(lm.libelle) || 'Ligne manuelle').slice(0, 300),
          unite: safeStr(lm.unite).slice(0, 24),
          quantite: parsePcNum(lm.quantite, 0),
          formuleTxt: safeStr(lm.detailFormule).slice(0, 600),
          porteeA: safeStr(lm.porteeA).slice(0, 32),
        });
      });

      if (
        carnetMesurageObj?.statutsLignes &&
        typeof carnetMesurageObj.statutsLignes === 'object'
      ) {
        Object.entries(carnetMesurageObj.statutsLignes).forEach(
          ([key, st], idx) => {
            if (!st || typeof st !== 'object') return;
            const matchingOv =
              carnetMesurageObj.overrides &&
              typeof carnetMesurageObj.overrides === 'object'
                ? carnetMesurageObj.overrides[key]
                : undefined;
            const hasSnap =
              st.qteSnapshot !== undefined && st.qteSnapshot !== null;
            rawCarnetStates.push({
              ...baseState(`st-${key}`, 'statut_ligne', key, idx + 1),
              porteeA: safeStr(st.porteeA).slice(0, 32),
              coche: Boolean(st.coche),
              deverrouille: Boolean(st.deverrouille),
              valNum: hasSnap ? 1 : 0,
              qteSnapshot: hasSnap ? parsePcNum(st.qteSnapshot, 0) : 0,
              posteIdSnapshot: safeStr(st.posteIdSnapshot).slice(0, 80),
              annotation: (
                safeStr(st.annotation) || safeStr(matchingOv?.annotation)
              ).slice(0, 500),
              formuleSupplement: (
                safeStr(st.formuleSupplement) ||
                safeStr(matchingOv?.formuleSupplement)
              ).slice(0, 500),
            });
          }
        );
      }

      if (
        carnetMesurageObj?.overrides &&
        typeof carnetMesurageObj.overrides === 'object'
      ) {
        Object.entries(carnetMesurageObj.overrides).forEach(([key, ov], idx) => {
          if (!ov || typeof ov !== 'object') return;
          rawCarnetStates.push({
            ...baseState(`ov-${key}`, 'override', key, idx + 1),
            posteId: safeStr(ov.posteId).slice(0, 80),
            quantite:
              ov.quantite !== undefined && ov.quantite !== null
                ? parsePcNum(ov.quantite, 0)
                : 0,
            ignored: Boolean(ov._ignore),
            coche: ov.quantite !== undefined && ov.quantite !== null,
            annotation: safeStr(ov.annotation).slice(0, 500),
            formuleSupplement: safeStr(ov.formuleSupplement).slice(0, 500),
          });
        });
      }

      (Array.isArray(carnetMesurageObj?.cvAutoGeneres)
        ? carnetMesurageObj!.cvAutoGeneres!
        : []
      ).forEach((cvKeyRaw, idx) => {
        const cvKey = safeStr(cvKeyRaw);
        if (!cvKey) return;
        rawCarnetStates.push(
          baseState(`cva-${idx}-${cvKey}`, 'cv_auto', cvKey, idx + 1)
        );
      });

      const pushLayerConfigStates = (
        cfgSection: PcProjectData['configVoirie'] | undefined,
        stateType: 'voirie_config' | 'demolition_config',
        idPrefix: 'voirie' | 'demol'
      ) => {
        if (!cfgSection || typeof cfgSection !== 'object') return;
        const extrasMap =
          cfgSection.extras && typeof cfgSection.extras === 'object'
            ? cfgSection.extras
            : {};

        if (cfgSection.parTroncon && typeof cfgSection.parTroncon === 'object') {
          Object.entries(cfgSection.parTroncon).forEach(([tRefRaw, layers]) => {
            const tRef = tRefRaw.trim();
            if (!tRef || !layers || typeof layers !== 'object') return;

            // Collect union of layer base keys from direct entries, *_dims, and *_detache
            const layerKeySet = new Set<string>();
            Object.keys(layers).forEach((rawKey) => {
              if (rawKey === '_extras') return;
              let baseKey = rawKey;
              if (rawKey.endsWith('_dims')) baseKey = rawKey.slice(0, -5);
              else if (rawKey.endsWith('_detache')) baseKey = rawKey.slice(0, -8);
              const trimmed = baseKey.trim();
              if (trimmed) layerKeySet.add(trimmed);
            });

            layerKeySet.forEach((layerKey) => {
              const rawVal = layers[layerKey];
              let posteId = '';
              let detache = Boolean(layers[`${layerKey}_detache`]);
              let lVal = 0;
              let wVal = 0;
              let eVal = 0;
              let lExpr = '';
              let wExpr = '';
              let eExpr = '';
              let qte = 0;
              let hasL = false;
              let hasW = false;
              let hasE = false;
              let hasQte = false;

              if (typeof rawVal === 'string') {
                posteId = rawVal.trim();
              } else if (rawVal && typeof rawVal === 'object') {
                const obj = rawVal as Record<string, unknown>;
                posteId = safeStr(obj.posteId);
                if (typeof obj.detache === 'boolean') detache = obj.detache;
                if (obj.l !== undefined && obj.l !== null) {
                  hasL = true;
                  lVal = parsePcNum(obj.l, 0);
                }
                if (obj.w !== undefined && obj.w !== null) {
                  hasW = true;
                  wVal = parsePcNum(obj.w, 0);
                }
                if (obj.e !== undefined && obj.e !== null) {
                  hasE = true;
                  eVal = parsePcNum(obj.e, 0);
                }
                lExpr = safeStr(obj.lExpr);
                wExpr = safeStr(obj.wExpr);
                eExpr = safeStr(obj.eExpr);
                if (obj.qte !== undefined && obj.qte !== null) {
                  hasQte = true;
                  qte = parsePcNum(obj.qte, 0);
                }
              }

              const siblingDims = layers[`${layerKey}_dims`];
              if (siblingDims && typeof siblingDims === 'object') {
                const dims = siblingDims as Record<string, unknown>;
                if (dims.l !== undefined && dims.l !== null) {
                  hasL = true;
                  lVal = parsePcNum(dims.l, lVal);
                }
                if (dims.w !== undefined && dims.w !== null) {
                  hasW = true;
                  wVal = parsePcNum(dims.w, wVal);
                }
                if (dims.e !== undefined && dims.e !== null) {
                  hasE = true;
                  eVal = parsePcNum(dims.e, eVal);
                }
                if (dims.qte !== undefined && dims.qte !== null) {
                  hasQte = true;
                  qte = parsePcNum(dims.qte, qte);
                }
                if (dims.lExpr !== undefined) lExpr = safeStr(dims.lExpr) || lExpr;
                if (dims.wExpr !== undefined) wExpr = safeStr(dims.wExpr) || wExpr;
                if (dims.eExpr !== undefined) eExpr = safeStr(dims.eExpr) || eExpr;
              }

              rawCarnetStates.push({
                ...baseState(
                  `${idPrefix}-${tRef}-${layerKey}`,
                  stateType,
                  `${tRef}::${layerKey}`
                ),
                posteId: posteId.slice(0, 80),
                layerKey: layerKey.slice(0, 60),
                coche: detache,
                lExpr: lExpr.slice(0, 120),
                wExpr: wExpr.slice(0, 120),
                eExpr: eExpr.slice(0, 120),
                l: lVal,
                w: wVal,
                e: eVal,
                quantite: qte,
                valNum: hasQte ? 1 : 0,
                valNum2: 8 | (hasL ? 1 : 0) | (hasW ? 2 : 0) | (hasE ? 4 : 0),
                textValue: tRef.slice(0, 1000),
              });
            });

            // Support PC-V2 `_extras` array inside parTroncon[tRef]
            const inlineExtras = Array.isArray(layers._extras)
              ? (layers._extras as Array<Record<string, unknown>>)
              : [];
            inlineExtras.forEach((ex, exIdx) => {
              if (!ex || typeof ex !== 'object') return;
              const exId = safeStr(ex.id) || `ex_${exIdx + 1}`;
              const dims =
                ex.dims && typeof ex.dims === 'object'
                  ? (ex.dims as Record<string, unknown>)
                  : ex;
              const hasL = dims.l !== undefined && dims.l !== null;
              const hasW = dims.w !== undefined && dims.w !== null;
              const hasE = dims.e !== undefined && dims.e !== null;
              const hasQte = ex.qte !== undefined && ex.qte !== null;
              rawCarnetStates.push({
                ...baseState(
                  `${idPrefix}-${tRef}-ex-${exId}`,
                  stateType,
                  `${tRef}::__extra__${exId}`,
                  exIdx + 1
                ),
                posteId: safeStr(ex.posteId).slice(0, 80),
                layerKey: '__extra__',
                libelle: exId.slice(0, 300),
                lExpr: safeStr(dims.lExpr).slice(0, 120),
                wExpr: safeStr(dims.wExpr).slice(0, 120),
                eExpr: safeStr(dims.eExpr).slice(0, 120),
                l: hasL ? parsePcNum(dims.l, 0) : 0,
                w: hasW ? parsePcNum(dims.w, 0) : 0,
                e: hasE ? parsePcNum(dims.e, 0) : 0,
                quantite: hasQte ? parsePcNum(ex.qte, 0) : 0,
                valNum: hasQte ? 1 : 0,
                valNum2: 8 | (hasL ? 1 : 0) | (hasW ? 2 : 0) | (hasE ? 4 : 0),
                textValue: tRef.slice(0, 1000),
              });
            });
          });
        }

        // Support B.O.C `configVoirie.extras[tRef]`
        Object.entries(extrasMap).forEach(([tRefRaw, list]) => {
          const tRef = tRefRaw.trim();
          if (!tRef || !Array.isArray(list)) return;
          list.forEach((ex, exIdx) => {
            if (!ex || typeof ex !== 'object') return;
            const exId = safeStr(ex.id) || `ex_${exIdx + 1}`;
            const hasL = ex.l !== undefined && ex.l !== null;
            const hasW = ex.w !== undefined && ex.w !== null;
            const hasE = ex.e !== undefined && ex.e !== null;
            const hasQte = ex.qte !== undefined && ex.qte !== null;
            rawCarnetStates.push({
              ...baseState(
                `${idPrefix}-${tRef}-ex-${exId}`,
                stateType,
                `${tRef}::__extra__${exId}`,
                exIdx + 1
              ),
              posteId: safeStr(ex.posteId).slice(0, 80),
              layerKey: '__extra__',
              libelle: exId.slice(0, 300),
              lExpr: safeStr(ex.lExpr).slice(0, 120),
              wExpr: safeStr(ex.wExpr).slice(0, 120),
              eExpr: safeStr(ex.eExpr).slice(0, 120),
              l: hasL ? parsePcNum(ex.l, 0) : 0,
              w: hasW ? parsePcNum(ex.w, 0) : 0,
              e: hasE ? parsePcNum(ex.e, 0) : 0,
              quantite: hasQte ? parsePcNum(ex.qte, 0) : 0,
              valNum: hasQte ? 1 : 0,
              valNum2: 8 | (hasL ? 1 : 0) | (hasW ? 2 : 0) | (hasE ? 4 : 0),
              textValue: tRef.slice(0, 1000),
            });
          });
        });
      };

      pushLayerConfigStates(d.configVoirie, 'voirie_config', 'voirie');
      pushLayerConfigStates(d.configDemolition, 'demolition_config', 'demol');

      if (d.justificationsCumul && typeof d.justificationsCumul === 'object') {
        Object.entries(d.justificationsCumul).forEach(([posteId, txt], idx) => {
          const txtStr = safeStr(txt);
          if (!txtStr) return;
          rawCarnetStates.push({
            ...baseState(`justif-${posteId}`, 'justif_cumul', posteId, idx + 1),
            posteId: posteId.slice(0, 80),
            textValue: txtStr.slice(0, 1000),
          });
        });
      }

      if (
        d.delais?.observationsOverrides &&
        typeof d.delais.observationsOverrides === 'object'
      ) {
        Object.entries(d.delais.observationsOverrides).forEach(
          ([monthKey, txt], idx) => {
            rawCarnetStates.push({
              ...baseState(
                `obs-${monthKey}`,
                'observation_override',
                monthKey,
                idx + 1
              ),
              textValue: safeStr(txt).slice(0, 1000),
            });
          }
        );
      }

      // Garantir l'unicité stricte des IDs dans le batch Firestore (évite toute collision après troncature à 128 caractères)
      const usedStateIds = new Set<string>();
      const importedCarnetStates: PcCarnetState[] = rawCarnetStates.map((st) => {
        let candidate = st.id;
        if (usedStateIds.has(candidate)) {
          let suffix = 2;
          while (
            usedStateIds.has(
              `${candidate.slice(0, 120)}-${suffix}`.slice(0, 128)
            )
          ) {
            suffix += 1;
          }
          candidate = `${candidate.slice(0, 120)}-${suffix}`.slice(0, 128);
        }
        usedStateIds.add(candidate);
        return candidate === st.id ? st : { ...st, id: candidate };
      });

      if (hasCarnetPayload) {
        try {
          const presentStateTypes = new Set<PcCarnetState['stateType']>();
          if (carnetMesurageObj) {
            if (Array.isArray(carnetMesurageObj.lignesManuelles)) presentStateTypes.add('manual_line');
            if (carnetMesurageObj.statutsLignes && typeof carnetMesurageObj.statutsLignes === 'object') {
              presentStateTypes.add('statut_ligne');
            }
            if (carnetMesurageObj.overrides && typeof carnetMesurageObj.overrides === 'object') {
              presentStateTypes.add('override');
            }
            if (Array.isArray(carnetMesurageObj.cvAutoGeneres)) presentStateTypes.add('cv_auto');
          }
          if (d.configVoirie && typeof d.configVoirie === 'object') presentStateTypes.add('voirie_config');
          if (d.configDemolition && typeof d.configDemolition === 'object') presentStateTypes.add('demolition_config');
          if (d.justificationsCumul && typeof d.justificationsCumul === 'object') presentStateTypes.add('justif_cumul');
          if (d.delais?.observationsOverrides && typeof d.delais.observationsOverrides === 'object') {
            presentStateTypes.add('observation_override');
          }
          if (hasEaPayload) presentStateTypes.add('ea_detail');

          const liveStateSnap = await getDocs(
            query(
              collection(db, 'controllers', uid, 'pcCarnetStates'),
              where('ownerUid', '==', uid)
            )
          );
          const preloadedStatesById = new Map<string, Record<string, unknown>>();
          liveStateSnap.docs.forEach((d) => {
            preloadedStatesById.set(d.id, d.data() as Record<string, unknown>);
          });
          const newStateIds = new Set(importedCarnetStates.map((s) => s.id));
          let failedCarnetUpsert = 0;
          if (importedCarnetStates.length > 0) {
            failedCarnetUpsert = await handleUpsertCarnetStates(
              targetProjId,
              importedCarnetStates,
              {
                continueOnSingleError: true,
                existingById: preloadedStatesById,
              }
            );
          }
          const delIds = liveStateSnap.docs
            .filter((docSnap) => {
              const data = docSnap.data();
              return (
                data.projectId === targetProjId &&
                presentStateTypes.has(data.stateType as PcCarnetState['stateType']) &&
                !newStateIds.has(docSnap.id)
              );
            })
            .map((docSnap) => docSnap.id);
          let failedCarnetDel = 0;
          if (delIds.length > 0) {
            failedCarnetDel = await handleDeleteCarnetStates(delIds, {
              continueOnSingleError: true,
            });
          }
          if (failedCarnetUpsert > 0 || failedCarnetDel > 0) {
            importWarnings.push(
              `Carnet / Voirie (${failedCarnetUpsert + failedCarnetDel} état(s))`
            );
          }
          syncStats.carnet += Math.max(0, importedCarnetStates.length - failedCarnetUpsert);
        } catch (carnetErr) {
          console.warn('[B.O.C] Avertissement étape Carnet/Voirie :', carnetErr);
          importWarnings.push('Carnet / Voirie');
        }
      }

      // Hydrater les événements de Feuille de Délai & déclencher la cascade prioritaire (Calendrier + JDT)
      let cascadeDelayEvents: PcDelayEvent[] | undefined;
      if (d.delais && typeof d.delais === 'object') {
        const importedDelayEvents: PcDelayEvent[] = [];
        const usedDelayEventIds = new Set<string>();
        const joursMarques =
          d.delais.joursMarques && typeof d.delais.joursMarques === 'object'
            ? d.delais.joursMarques
            : {};
        const overrides =
          d.delais.observationsOverrides &&
          typeof d.delais.observationsOverrides === 'object'
            ? d.delais.observationsOverrides
            : {};

        for (const [idx, compl] of (
          Array.isArray(d.delais.delaisCompl) ? d.delais.delaisCompl : []
        ).entries()) {
          if (!compl || typeof compl !== 'object') continue;
          const val = Math.max(
            0,
            Math.min(
              5000,
              Math.round(parsePcNum(compl.valeur ?? compl.duree, 0))
            )
          );
          if (val <= 0) continue;
          importedDelayEvents.push({
            id: dedupeDocId(usedDelayEventIds, `pcdel-prol-${targetProjId}-${idx}`, 'pcdel'),
            projectId: targetProjId,
            kind: 'prolongation',
            startDate: '',
            endDate: '',
            durationDays: val,
            unite: compl.unite === 'JC' ? 'JC' : 'JO',
            motif: (
              safeStr(compl.motif) ||
              safeStr((compl as { libelle?: string }).libelle) ||
              'Prolongation importée'
            ).slice(0, 240),
            observation: '',
          });
        }

        for (const [idx, arret] of (
          Array.isArray(d.delais.arrets) ? d.delais.arrets : []
        ).entries()) {
          if (!arret || typeof arret !== 'object') continue;
          const arretRec = arret as {
            dateDebut?: string;
            debut?: string;
            dateReprise?: string;
            fin?: string;
            motif?: string;
          };
          const sDate = normalizeDateStr(arretRec.dateDebut ?? arretRec.debut, '');
          if (!sDate) continue;
          const rawEDate = normalizeDateStr(arretRec.dateReprise ?? arretRec.fin, '');
          const eDate = rawEDate && rawEDate >= sDate ? rawEDate : '';
          importedDelayEvents.push({
            id: dedupeDocId(usedDelayEventIds, `pcdel-arret-${targetProjId}-${idx}`, 'pcdel'),
            projectId: targetProjId,
            kind: 'arret',
            startDate: sDate,
            endDate: eDate,
            durationDays: 0,
            unite: 'JO',
            motif: (safeStr(arretRec.motif) || 'Chantier staté (Arrêt)').slice(0, 240),
            observation: '',
          });
        }

        const joursMarquesByDate = new Map<string, Omit<PcDelayEvent, 'id'>>();
        for (const [rawDateKey, rawKind] of Object.entries(joursMarques)) {
          const dateStr = normalizeDateStr(rawDateKey, '');
          if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
          const kindRaw = safeStr(rawKind)
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .trim();
          let evKind: PcDelayEventKind | null = null;
          if (
            kindRaw === 'intemperie' ||
            kindRaw === 'intemperies' ||
            kindRaw === 'int' ||
            kindRaw === 'i'
          ) {
            evKind = 'intemperie';
          } else if (
            kindRaw === 'conge' ||
            kindRaw === 'conges' ||
            kindRaw === 'conge_entreprise' ||
            kindRaw === 'conge entreprise' ||
            kindRaw === 'jc' ||
            kindRaw === 'j.c.' ||
            kindRaw === 'j_c' ||
            kindRaw === 'jour_chome' ||
            kindRaw === 'jour chome' ||
            kindRaw === 'chome' ||
            kindRaw === 'repos' ||
            kindRaw === 'c'
          ) {
            evKind = 'conge';
          } else if (
            kindRaw === 'ferie' ||
            kindRaw === 'feries' ||
            kindRaw === 'jf' ||
            kindRaw === 'j.f.' ||
            kindRaw === 'j_f' ||
            kindRaw === 'jour_ferie' ||
            kindRaw === 'jour ferie' ||
            kindRaw === 'fete' ||
            kindRaw === 'f'
          ) {
            evKind = 'ferie';
          } else if (
            kindRaw === 'statage' ||
            kindRaw === 'arret' ||
            kindRaw === 'arrets' ||
            kindRaw === 'chantier_state' ||
            kindRaw === 'chantier state' ||
            kindRaw === 's'
          ) {
            evKind = 'arret';
          }
          if (!evKind) continue;
          const motif = (
            safeStr(overrides[rawDateKey]) ||
            safeStr(overrides[dateStr]) ||
            (evKind === 'intemperie'
              ? 'Intempérie'
              : evKind === 'conge'
              ? 'Congé Entreprise (JC)'
              : evKind === 'arret'
              ? 'Chantier staté (Arrêt)'
              : 'Jour férié')
          ).slice(0, 240);

          joursMarquesByDate.set(dateStr, {
            projectId: targetProjId,
            kind: evKind,
            startDate: dateStr,
            endDate: evKind === 'arret' ? addDaysIsoLocal(dateStr, 1) : dateStr,
            durationDays: 1,
            unite: 'JO',
            motif,
            observation: '',
          });
        }
        joursMarquesByDate.forEach((ev, dateStr) => {
          importedDelayEvents.push({
            id: dedupeDocId(usedDelayEventIds, `impdel-mk-${targetProjId}-${dateStr}`, 'pcdel'),
            ...ev,
          });
        });

        try {
          const liveDelSnap = await getDocs(
            query(
              collection(db, 'controllers', uid, 'pcDelayEvents'),
              where('ownerUid', '==', uid)
            )
          );
          const existingByDelId = new Map<string, Record<string, unknown>>();
          const existingDelIds = new Set<string>();
          liveDelSnap.docs.forEach((docSnap) => {
            const data = docSnap.data() as Record<string, unknown>;
            existingByDelId.set(docSnap.id, data);
            if (data.projectId === targetProjId) existingDelIds.add(docSnap.id);
          });
          const newDelIds = new Set(importedDelayEvents.map((ev) => ev.id));

          const delPreDeleteOps: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
          const delUpdateOps: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
          const delCreateOps: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
          importedDelayEvents.forEach((ev) => {
            const ref = doc(db, 'controllers', uid, 'pcDelayEvents', ev.id);
            const payload = {
              kind: ev.kind,
              startDate: ev.startDate,
              endDate: ev.endDate,
              durationDays: ev.durationDays,
              unite: ev.unite,
              motif: sliceCodepoints(ev.motif, 240),
              observation: sliceCodepoints(ev.observation, 600),
              updatedAt: serverTimestamp(),
            };
            const prevData = existingByDelId.get(ev.id);
            if (
              isExistingDocUpdateCompatible(
                prevData,
                uid,
                targetProjId,
                ALLOWED_PC_DELAY_KEYS
              )
            ) {
              delUpdateOps.push((b) => b.update(ref, payload));
            } else {
              if (prevData) delPreDeleteOps.push((b) => b.delete(ref));
              delCreateOps.push((b) =>
                b.set(ref, {
                  ownerUid: uid,
                  projectId: targetProjId,
                  ...payload,
                  createdAt: serverTimestamp(),
                })
              );
            }
          });
          const failedDel = await commitSplitBatchActions(delUpdateOps, delCreateOps, delPreDeleteOps, {
            continueOnSingleError: true,
            label: 'pcDelayEvents',
          });

          const delDelayIds = Array.from(existingDelIds).filter(
            (id) => !newDelIds.has(id)
          );
          const failedDelRem = await commitDeleteRefsWithFallback(
            delDelayIds.map((id) => doc(db, 'controllers', uid, 'pcDelayEvents', id)),
            true
          );
          if (failedDel > 0 || failedDelRem > 0) {
            importWarnings.push(`Feuille de délai (${failedDel + failedDelRem} événement(s))`);
          }
          syncStats.delais += Math.max(0, importedDelayEvents.length - failedDel);

          cascadeDelayEvents = importedDelayEvents;
        } catch (delErr) {
          console.warn('[B.O.C] Avertissement étape Feuille de délai :', delErr);
          importWarnings.push('Feuille de délai');
        }
      }

      let cascadeRes = { calendarUpdated: 0, jdtUpdated: 0, projectUpdated: false };
      try {
        cascadeRes = await reconcileProjectPriorityCascade({
          uid,
          project: nextProjectData,
          meta: hydratedMeta,
          delayEvents:
            cascadeDelayEvents ??
            pcDelayEvents.filter((ev) => ev.projectId === targetProjId),
          budgetLines: hasBudgetPayload
            ? importedLines
            : pcBudgetLines.filter((l) => l.projectId === targetProjId),
          eaStatements: hasEaPayload
            ? importedEas
            : pcEaStatements.filter((e) => e.projectId === targetProjId),
          recalcFinancials: hasBudgetPayload || hasEaPayload,
        });
        importedEventsCount +=
          cascadeRes.calendarUpdated + cascadeRes.jdtUpdated;
      } catch (cascadeErr) {
        console.warn('[B.O.C] Avertissement cascade JDT/Calendrier :', cascadeErr);
        importWarnings.push('Cascade JDT/Calendrier');
      }

      if (importWarnings.length > 0) {
        console.warn('[B.O.C] Avertissements import dossier :', importWarnings);
        allWarnings.push(...importWarnings);
      }

      if (
        existingMatch &&
        (projectChanged ||
          cascadeRes.projectUpdated ||
          hasBudgetPayload ||
          Array.isArray(rawTronconsSource) ||
          hasEaPayload ||
          hasCarnetPayload ||
          Boolean(d.delais))
      ) {
        updatedProjectsCount += 1;
      }
    };

    const rawObj =
      raw && typeof raw === 'object' && !Array.isArray(raw)
        ? (raw as Record<string, unknown>)
        : null;

    const unwrappedSingle =
      rawObj &&
      !isNativePcDossier(rawObj) &&
      (isNativePcDossier(rawObj.dossier)
        ? rawObj.dossier
        : isNativePcDossier(rawObj.project)
        ? rawObj.project
        : isNativePcDossier(rawObj.projectData)
        ? rawObj.projectData
        : isNativePcDossier(rawObj.data)
        ? rawObj.data
        : null);

    const unwrappedList =
      rawObj &&
      (Array.isArray(rawObj.dossiers)
        ? rawObj.dossiers
        : Array.isArray(rawObj.projets)
        ? rawObj.projets
        : null);

    if (Array.isArray(raw)) {
      for (const item of raw) {
        if (isNativePcDossier(item)) {
          await upsertPcDossier(item);
        }
      }
    } else if (unwrappedList) {
      for (const item of unwrappedList) {
        if (isNativePcDossier(item)) {
          await upsertPcDossier(item);
        }
      }
    } else if (isNativePcDossier(raw)) {
      await upsertPcDossier(raw);
    } else if (unwrappedSingle) {
      await upsertPcDossier(unwrappedSingle);
    } else {
      const parsed = raw as {
        projects?: Array<Partial<Project>>;
        chantiers?: Array<Partial<Project>>;
        intemperies?: Array<{
          date?: string;
          projectId?: string;
          code?: string;
          title?: string;
          motif?: string;
          type?: 'Intempérie' | 'JC';
        }>;
      };

      const incomingProjects = parsed?.projects ?? parsed?.chantiers ?? [];
      if (incomingProjects.length > 0 || (parsed?.intemperies?.length ?? 0) > 0) {
        recognized = true;
      }

      for (const item of incomingProjects) {
        if (!item.code && !item.name) continue;
        const code = (item.code || item.name || 'PC-DOSSIER').slice(0, 64);
        const name = (item.name || item.code || 'Chantier').slice(0, 180);
        const existingMatch = knownProjects.find(
          (p) =>
            p.code.toLowerCase() === code.toLowerCase() ||
            p.name.toLowerCase() === name.toLowerCase()
        );
        const opIndex = createdProjectsCount + updatedProjectsCount;
        const targetId =
          existingMatch?.id ||
          sanitizeFirestoreId(`proj-${Date.now()}-${opIndex}`, 'proj');
        lastProjectId = targetId;
        const nextProj: Project = {
          id: targetId,
          code,
          name,
          commune: (safeStr(item.commune) || existingMatch?.commune || 'Chantier').slice(0, 100),
          color:
            existingMatch?.color ??
            PROJECT_COLOR_PALETTE[
              knownProjects.length % PROJECT_COLOR_PALETTE.length
            ].hex,
          marcheTotalReviseEur: Math.max(
            0,
            finiteNum(item.marcheTotalReviseEur ?? existingMatch?.marcheTotalReviseEur, 0)
          ),
          cumulEaValidesEur: Math.max(
            0,
            finiteNum(item.cumulEaValidesEur ?? existingMatch?.cumulEaValidesEur, 0)
          ),
          eaEnCoursEur: Math.max(
            0,
            finiteNum(item.eaEnCoursEur ?? existingMatch?.eaEnCoursEur, 0)
          ),
          eaEnCoursCoche: Boolean(
            item.eaEnCoursCoche ?? existingMatch?.eaEnCoursCoche ?? true
          ),
          delaiRestantJours: Math.max(
            -3650,
            Math.min(
              10000,
              Math.round(finiteNum(item.delaiRestantJours ?? existingMatch?.delaiRestantJours, 0))
            )
          ),
          startDate: normalizeDateStr(
            item.startDate,
            existingMatch?.startDate ?? '2026-09-01'
          ),
          contractualEndDate: normalizeDateStr(
            item.contractualEndDate,
            existingMatch?.contractualEndDate ??
              normalizeDateStr(
                item.estimatedEndDate,
                existingMatch?.estimatedEndDate ?? '2027-02-28'
              )
          ),
          estimatedEndDate: normalizeDateStr(
            item.estimatedEndDate,
            existingMatch?.estimatedEndDate ?? '2027-02-28'
          ),
        };
        const upsertedId = await handleUpsertProject(nextProj);
        if (upsertedId) {
          nextProj.id = upsertedId;
          lastProjectId = upsertedId;
        }
        if (!existingMatch) {
          createdProjectsCount += 1;
          knownProjects.push(nextProj);
        } else {
          const idxKnown = knownProjects.findIndex((p) => p.id === nextProj.id);
          if (idxKnown >= 0) knownProjects[idxKnown] = nextProj;
          updatedProjectsCount += 1;
        }
      }

      const incomingEvents = parsed?.intemperies ?? [];
      for (const ev of incomingEvents) {
        const normDate = normalizeDateStr(ev.date, '');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(normDate)) continue;
        const matchedProj = knownProjects.find(
          (p) => p.id === ev.projectId || p.code === ev.code
        );
        const targetProjId = matchedProj?.id ?? 'general';
        const rawEvType = safeStr(ev.type)
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase();
        const isJcOrJf =
          rawEvType === 'jc' ||
          rawEvType === 'jf' ||
          rawEvType === 'conge' ||
          rawEvType === 'conges' ||
          rawEvType === 'ferie' ||
          rawEvType === 'feries' ||
          rawEvType === 'jour ferie' ||
          rawEvType === 'jour_ferie' ||
          rawEvType === 'jour chome' ||
          rawEvType === 'jour_chome' ||
          rawEvType === 'statage' ||
          rawEvType === 'arret';
        const entryType: 'Intempérie' | 'JC' = isJcOrJf ? 'JC' : 'Intempérie';
        const title = (
          ev.title ||
          ev.motif ||
          (entryType === 'JC'
            ? 'Jour chômé / férié Project-Controler'
            : 'Intempérie Project-Controler')
        ).slice(0, 200);
        const canonicalId = `pc-${targetProjId}-${normDate}`.slice(0, 128);

        const duplicates = pcCalendarDocs.filter(
          (e) =>
            e.projectId === targetProjId &&
            e.date === normDate &&
            (e.id !== canonicalId || e.entryType !== entryType)
        );
        for (const dup of duplicates) {
          await deleteDoc(doc(db, 'controllers', uid, 'calendarEntries', dup.id));
          const idx = pcCalendarDocs.findIndex((x) => x.id === dup.id);
          if (idx !== -1) pcCalendarDocs.splice(idx, 1);
        }

        const existingCanonical = pcCalendarDocs.find(
          (e) => e.id === canonicalId && e.projectId === targetProjId
        );

        if (existingCanonical) {
          await updateDoc(
            doc(db, 'controllers', uid, 'calendarEntries', canonicalId),
            {
              title,
              startTime: '',
              durationMinutes: 480,
              allDay: true,
              location: (matchedProj?.commune ?? '').slice(0, 160),
              updatedAt: serverTimestamp(),
            }
          );
          existingCanonical.title = title;
        } else {
          await setDoc(doc(db, 'controllers', uid, 'calendarEntries', canonicalId), {
            ownerUid: uid,
            projectId: targetProjId,
            date: normDate,
            title,
            details: 'Info journée entière · Synchronisé depuis Project-Controler.',
            startTime: '',
            durationMinutes: 480,
            allDay: true,
            location: (matchedProj?.commune ?? '').slice(0, 160),
            entryType,
            source: 'project-controler',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          pcCalendarDocs.push({
            id: canonicalId,
            projectId: targetProjId,
            date: normDate,
            title,
            details: 'Info journée entière · Synchronisé depuis Project-Controler.',
            startTime: '',
            durationMinutes: 480,
            allDay: true,
            location: (matchedProj?.commune ?? '').slice(0, 160),
            entryType,
            source: 'project-controler',
          });
        }
        importedEventsCount += 1;
      }
    }

    if (!opts?.manual) {
      if (allWarnings.length > 0) {
        showNotice(
          `Import partiel Project-Controler (${Array.from(new Set(allWarnings)).join(', ')}).`,
          8000
        );
      } else if (
        createdProjectsCount > 0 ||
        updatedProjectsCount > 0 ||
        importedEventsCount > 0
      ) {
        showNotice(
          `Sync Project-Controler : ${createdProjectsCount} créé(s), ${updatedProjectsCount} mis à jour, ${importedEventsCount} intempérie(s)/JC.`
        );
      }
    }

    return {
      created: createdProjectsCount,
      updated: updatedProjectsCount,
      events: importedEventsCount,
      recognized,
      lastProjectId,
      warnings: Array.from(new Set(allWarnings)),
      stats: syncStats,
    };
  };

  const enqueueSync = <T,>(task: () => Promise<T>): Promise<T> => {
    const next = syncLockRef.current.then(task, task);
    syncLockRef.current = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  };

  syncPayloadRef.current = async (raw: unknown) => {
    await enqueueSync(() => syncProjectControlerPayload(raw));
  };

  const handleImportProjectControlerFile = async (
    fileOrFiles: File | FileList | File[]
  ): Promise<string | null> => {
    const files: File[] =
      fileOrFiles instanceof File ? [fileOrFiles] : Array.from(fileOrFiles);
    if (files.length === 0) return null;

    showNotice('Import Project-Controler en cours...', 20000);

    let importedProjId: string | null = null;
    await enqueueSync(async () => {
      let totalCreated = 0;
      let totalUpdated = 0;
      let totalEvents = 0;
      let anyRecognized = false;
      let parseErrors = 0;
      let syncErrorMsg: string | null = null;
      const warningsAcc: string[] = [];
      const statsAcc = { budget: 0, troncons: 0, ea: 0, carnet: 0, delais: 0 };

      for (const file of files) {
        let parsed: unknown;
        try {
          const text = (await file.text()).replace(/^\uFEFF/, '');
          parsed = JSON.parse(text);
        } catch {
          parseErrors += 1;
          continue;
        }
        try {
          const res = await syncProjectControlerPayload(parsed, {
            manual: true,
            fallbackName: file.name,
          });
          totalCreated += res.created;
          totalUpdated += res.updated;
          totalEvents += res.events;
          statsAcc.budget += res.stats.budget;
          statsAcc.troncons += res.stats.troncons;
          statsAcc.ea += res.stats.ea;
          statsAcc.carnet += res.stats.carnet;
          statsAcc.delais += res.stats.delais;
          if (res.warnings.length > 0) warningsAcc.push(...res.warnings);
          if (res.lastProjectId) importedProjId = res.lastProjectId;
          if (res.recognized) {
            anyRecognized = true;
            recordJsonVersion('import', {
              uid,
              projectId: res.lastProjectId || undefined,
              fileName: file.name,
              at: extractJsonFileVersionIso(parsed, file),
            });
          }
        } catch (err) {
          console.error('[B.O.C] Erreur synchronisation import JSON Project-Controler :', err);
          syncErrorMsg =
            err instanceof Error
              ? err.message
              : 'Erreur lors de l’enregistrement du chantier.';
        }
      }

      if (syncErrorMsg) {
        showNotice(`Erreur mise à jour chantier (${syncErrorMsg}).`, 8000);
      } else if (parseErrors === files.length) {
        showNotice('Fichier JSON Project-Controler invalide ou illisible.', 6000);
      } else if (!anyRecognized) {
        showNotice(
          'Format JSON non reconnu : utilisez un fichier exporté depuis Project-Controler.',
          6000
        );
      } else if (warningsAcc.length > 0) {
        showNotice(
          `Import partiel — échec sur : ${Array.from(new Set(warningsAcc)).join(', ')}.`,
          9000
        );
      } else if (totalCreated === 0 && totalUpdated === 0 && totalEvents === 0) {
        showNotice('Chantier déjà présent et à jour dans B.O.C.', 4500);
      } else {
        const parts: string[] = [];
        if (statsAcc.budget > 0) parts.push(`${statsAcc.budget} postes`);
        if (statsAcc.troncons > 0) parts.push(`${statsAcc.troncons} tronçons`);
        if (statsAcc.carnet > 0) parts.push(`${statsAcc.carnet} états carnet`);
        if (statsAcc.ea > 0) parts.push(`${statsAcc.ea} EA`);
        if (statsAcc.delais > 0) parts.push(`${statsAcc.delais} délais`);
        const detail = parts.length > 0 ? ` (${parts.join(', ')})` : '';
        showNotice(
          `Import Project-Controler : ${totalCreated} créé(s), ${totalUpdated} mis à jour${detail}.`,
          6000
        );
      }
    });
    if (importedProjId) {
      setPcFocusProjectId(importedProjId);
      setSelectedProjectId(importedProjId);
    }
    return importedProjId;
  };

  const handleRestoreArchiveBundle = async (
    bundle: BocArchiveBundleV2
  ): Promise<string | null> => {
    let targetProjId: string | null = null;
    await enqueueSync(async () => {
      const fallbackLabel =
        bundle.project?.code || bundle.project?.name || 'Archive';
      const payloadToSync =
        bundle.legacyPcV2 ||
        ({
          nomProjet: bundle.project?.name || fallbackLabel,
          infosAdministratives: {
            intitule: bundle.project?.name || fallbackLabel,
            marche: bundle.project?.code || fallbackLabel,
            lieu: bundle.project?.commune || 'Chantier',
          },
          marche3P: [],
          avenants: [],
          tronconsEgout: [],
          carnetMesurage: {
            lignesManuelles: [],
            statutsLignes: {},
            overrides: {},
            cvAutoGeneres: [],
          },
          historiqueEA: [],
          delais: {
            os: bundle.project?.startDate || '',
            base: bundle.meta?.baseDelai ?? 60,
            unite: bundle.meta?.uniteDelai || 'JO',
            joursMarques: {},
            delaisCompl: [],
            arrets: [],
          },
        } as unknown);

      const res = await syncProjectControlerPayload(payloadToSync, {
        manual: true,
        fallbackName: fallbackLabel,
      });
      targetProjId = res.lastProjectId ?? null;
      if (!targetProjId) return;

      // Réactiver explicitement le dossier si précédemment clôturé/archivé
      try {
        await updateDoc(doc(db, 'controllers', uid, 'pcDossiers', targetProjId), {
          jdtStatus: 'active',
          closedAt: '',
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Ignore si meta non encore présente
      }

      // Restaurer les mesures liées au chantier
      const measurements = Array.isArray(bundle.measurements)
        ? bundle.measurements
        : [];
      const usedArchiveMeasIds = new Set<string>();
      for (let i = 0; i < measurements.length; i += 2) {
        const chunk = measurements.slice(i, i + 2);
        const batch = writeBatch(db);
        for (let k = 0; k < chunk.length; k++) {
          const m = chunk[k];
          if (!m || typeof m !== 'object') continue;
          const mid = dedupeDocId(
            usedArchiveMeasIds,
            m.id || `pcmeas-${targetProjId}-${i + k}`,
            'pcmeas'
          );
          const ref = doc(db, 'controllers', uid, 'pcMeasurements', mid);
          const exists = await getDoc(ref);
          const safeTroncon =
            String(m.troncon || '').trim().slice(0, 160) || 'Tronçon';
          const common = {
            lineId: String(m.lineId || '').slice(0, 128),
            poste: String(m.poste || '').slice(0, 40),
            troncon: safeTroncon,
            longueur: Math.max(0, finiteNum(m.longueur, 0)),
            largeur: Math.max(0, finiteNum(m.largeur, 0)),
            hauteur: Math.max(0, finiteNum(m.hauteur, 0)),
            quantite: Math.max(0, finiteNum(m.quantite, 0)),
            date: safeDateStr(m.date, toLocalIso(new Date())),
            note: String(m.note || '').slice(0, 500),
            updatedAt: serverTimestamp(),
          };
          if (exists.exists()) {
            batch.update(ref, common);
          } else {
            batch.set(ref, {
              ownerUid: uid,
              projectId: targetProjId,
              ...common,
              createdAt: serverTimestamp(),
            });
          }
        }
        await batch.commit();
      }

      // Restaurer l'ensemble des JDT de l'archive (y compris signatures SHA-256)
      const archivedJdts = Array.isArray(bundle.jdtEntries)
        ? bundle.jdtEntries
        : [];
      const usedArchiveJdtIds = new Set<string>();
      for (let i = 0; i < archivedJdts.length; i += 1) {
        const chunk = archivedJdts.slice(i, i + 1);
        const batch = writeBatch(db);
        for (let k = 0; k < chunk.length; k++) {
          const j = chunk[k];
          if (!j || typeof j !== 'object') continue;
          const dateStr = safeDateStr(j.date, toLocalIso(new Date()));
          const rawJid =
            j.prioritySource === 'feuille-delai' || String(j.id || '').startsWith('pcjdt-')
              ? `pcjdt-${targetProjId}-${dateStr}`
              : j.id || `jdt-${targetProjId}-${i + k}`;
          const jid = dedupeDocId(usedArchiveJdtIds, rawJid, 'jdt');
          const ref = doc(db, 'controllers', uid, 'jdtEntries', jid);
          const exists = await getDoc(ref);
          const specialType =
            j.specialType === 'intemperie' ||
            j.specialType === 'conge' ||
            j.specialType === 'statage' ||
            j.specialType === 'ferie'
              ? j.specialType
              : 'normal';
          const prioritySource =
            j.prioritySource === 'feuille-delai' ? 'feuille-delai' : 'manual';
          const status =
            j.status === 'signed' || j.status === 'completed' ? j.status : 'draft';
          const etatAtmo = Array.isArray(j.etatAtmo)
            ? j.etatAtmo
                .map((x) => String(x || '').slice(0, 60))
                .filter(Boolean)
                .slice(0, 12)
            : [];
          const ouvriersList = Array.isArray(j.ouvriersList)
            ? j.ouvriersList
                .filter((r) => Boolean(r && typeof r === 'object'))
                .slice(0, 15)
                .map((r) => ({
                  firme: String(r.firme || '').slice(0, 120),
                  metier: String(r.metier || '').slice(0, 120),
                  nbre: Math.max(0, Math.min(5000, Math.round(finiteNum(r.nbre, 0)))),
                }))
            : [];
          const fields = {
            projectId: targetProjId,
            date: dateStr,
            periodStart: safeDateStr(j.periodStart, ''),
            periodEnd: safeDateStr(j.periodEnd, ''),
            journalNum: Math.max(
              0,
              Math.min(100000, Math.round(finiteNum(j.journalNum, 0)))
            ),
            horaireDebut: normalizeTimeStr(j.horaireDebut, '07:30'),
            horaireFin: normalizeTimeStr(j.horaireFin, '16:00'),
            prepose: String(j.prepose || '').slice(0, 120),
            tempMatin: String(j.tempMatin || '').slice(0, 20),
            tempApresMidi: String(j.tempApresMidi || '').slice(0, 20),
            meteo: String(j.meteo || '').slice(0, 200),
            etatAtmo,
            specialType,
            prioritySource,
            ouvriersCount: Math.max(
              0,
              Math.min(5000, Math.round(finiteNum(j.ouvriersCount, 0)))
            ),
            ouvriersSummary: String(j.ouvriersSummary || '').slice(0, 1000),
            ouvriersList,
            travaux: String(j.travaux || '').slice(0, 5000),
            materiel: String(j.materiel || '').slice(0, 2000),
            materiaux: String(j.materiaux || '').slice(0, 2000),
            essais: String(j.essais || '').slice(0, 2000),
            evenements: String(j.evenements || '').slice(0, 2000),
            decisions: String(j.decisions || '').slice(0, 2000),
            visites: String(j.visites || '').slice(0, 1000),
            status,
            sigEntrepreneur: String(j.sigEntrepreneur || '').slice(0, 120),
            sigSurveillant: String(j.sigSurveillant || '').slice(0, 120),
            signedControleurAt: sliceCodepoints(j.signedControleurAt, 40),
            signedControleurName: sliceCodepoints(j.signedControleurName, 120),
            signedControleurHash: sliceCodepoints(j.signedControleurHash, 128),
            signedControleurMethod: normalizeJdtSigMethod(j.signedControleurMethod),
            signedControleurEidVerified: Boolean(j.signedControleurEidVerified),
            signedControleurCertSubject: sliceCodepoints(j.signedControleurCertSubject, 160),
            signedControleurCertIssuer: sliceCodepoints(j.signedControleurCertIssuer, 160),
            signedControleurCertSerial: sliceCodepoints(j.signedControleurCertSerial, 80),
            signedControleurCertThumbprint: sliceCodepoints(j.signedControleurCertThumbprint, 64),
            signedControleurCertValidTo: sliceCodepoints(j.signedControleurCertValidTo, 40),
            signedControleurPdfSha256: sliceCodepoints(j.signedControleurPdfSha256, 64),
            signedLecteurAt: sliceCodepoints(j.signedLecteurAt, 40),
            signedLecteurName: sliceCodepoints(j.signedLecteurName, 120),
            signedLecteurHash: sliceCodepoints(j.signedLecteurHash, 128),
            signedLecteurMethod: normalizeJdtSigMethod(j.signedLecteurMethod),
            signedLecteurEidVerified: Boolean(j.signedLecteurEidVerified),
            signedLecteurCertSubject: sliceCodepoints(j.signedLecteurCertSubject, 160),
            signedLecteurCertIssuer: sliceCodepoints(j.signedLecteurCertIssuer, 160),
            signedLecteurCertSerial: sliceCodepoints(j.signedLecteurCertSerial, 80),
            signedLecteurCertThumbprint: sliceCodepoints(j.signedLecteurCertThumbprint, 64),
            signedLecteurCertValidTo: sliceCodepoints(j.signedLecteurCertValidTo, 40),
            updatedAt: serverTimestamp(),
          };
          if (exists.exists()) {
            batch.update(ref, fields);
          } else {
            batch.set(ref, {
              ownerUid: uid,
              ...fields,
              createdAt: serverTimestamp(),
            });
          }
        }
        await batch.commit();
      }
    });

    if (targetProjId) {
      setPcFocusProjectId(targetProjId);
      setSelectedProjectId(targetProjId);
      showNotice(
        `Archive synchronisée avec les chantiers en cours (${bundle.jdtEntries?.length || 0} JDT restauré(s)).`
      );
    }
    return targetProjId;
  };

  const handleCreateNotebook = async (
    note: Omit<NotebookItem, 'id' | 'updatedAt'>
  ): Promise<string> => {
    const id = `note-${Date.now()}`;
    const path = `controllers/${uid}/notebooks/${id}`;
    try {
      await setDoc(doc(db, 'controllers', uid, 'notebooks', id), {
        ownerUid: uid,
        projectId: note.projectId || 'general',
        title: note.title.slice(0, 180),
        content: note.content.slice(0, 25000),
        color: safeHexColor(note.color, POSTIT_COLOR_PALETTE[0].hex),
        pinned: note.pinned,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      showNotice('Post-it créé.');
      return id;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  };

  const handleUpdateNotebook = async (
    id: string,
    patch: Partial<
      Pick<NotebookItem, 'title' | 'content' | 'projectId' | 'color' | 'pinned'>
    >
  ) => {
    const path = `controllers/${uid}/notebooks/${id}`;
    try {
      await updateDoc(doc(db, 'controllers', uid, 'notebooks', id), {
        ...(patch.title !== undefined
          ? { title: patch.title.slice(0, 180) }
          : {}),
        ...(patch.content !== undefined
          ? { content: patch.content.slice(0, 25000) }
          : {}),
        ...(patch.projectId !== undefined
          ? { projectId: patch.projectId || 'general' }
          : {}),
        ...(patch.color !== undefined
          ? { color: safeHexColor(patch.color, POSTIT_COLOR_PALETTE[0].hex) }
          : {}),
        ...(patch.pinned !== undefined ? { pinned: patch.pinned } : {}),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  };

  const handleDeleteNotebook = async (id: string) => {
    const path = `controllers/${uid}/notebooks/${id}`;
    try {
      await deleteDoc(doc(db, 'controllers', uid, 'notebooks', id));
      showNotice('Post-it supprimé.');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  };

  const handleLockLinks = async (urls: {
    jtdUrl: string;
    inasepUrl: string;
    sitesnapUrl: string;
  }) => {
    const path = `controllers/${uid}`;
    try {
      await updateDoc(doc(db, 'controllers', uid), {
        jtdUrl: urls.jtdUrl.slice(0, 500),
        inasepUrl: urls.inasepUrl.slice(0, 500),
        sitesnapUrl: urls.sitesnapUrl.slice(0, 500),
        linksLocked: true,
        updatedAt: serverTimestamp(),
      });
      showNotice('Liens enregistrés et verrouillés.');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  };

  const handleSaveCalendarInviteEmails = async (emails: string[]) => {
    const path = `controllers/${uid}`;
    const cleaned = emails
      .map((e) => e.trim())
      .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
      .slice(0, 3);
    try {
      await updateDoc(doc(db, 'controllers', uid), {
        calendarInviteEmails: cleaned,
        updatedAt: serverTimestamp(),
      });
      showNotice('Adresses e-mail d’invitation enregistrées.');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  };

  const handleUpsertAccessEntry = async (entry: {
    email: string;
    displayName: string;
    role: AccessRole;
    enabled: boolean;
    allowJtd: boolean;
    allowInasep: boolean;
    allowSitesnap: boolean;
    allowRemarques?: boolean;
    allowSuiteprog?: boolean;
    allowPlanning?: boolean;
    allowTodo?: boolean;
    allowCalendar?: boolean;
    allowNotes?: boolean;
    linkedToEmail?: string;
    linkedOwnerUid?: string;
  }) => {
    const targetEmail = normalizeAccessEmail(entry.email);
    const path = `accessControl/${targetEmail}`;
    const isRoot = isRootAdminEmail(targetEmail);
    const actorEmail = userEmailNormalized || controller.email;
    const cleanLinkedEmail = normalizeAccessEmail(entry.linkedToEmail);
    const cleanLinkedUid =
      cleanLinkedEmail &&
      cleanLinkedEmail !== targetEmail &&
      isValidControllerUid(entry.linkedOwnerUid)
        ? entry.linkedOwnerUid!.trim()
        : '';
    try {
      const ref = doc(db, 'accessControl', targetEmail);
      const snap = await getDoc(ref);
      const payload: Record<string, unknown> = {
        displayName: (entry.displayName || targetEmail).trim().slice(0, 120),
        role: isRoot ? 'admin' : 'controller',
        enabled: isRoot ? true : Boolean(entry.enabled),
        allowJtd: isRoot ? true : Boolean(entry.allowJtd),
        allowInasep: isRoot ? true : Boolean(entry.allowInasep),
        allowSitesnap: isRoot ? true : Boolean(entry.allowSitesnap),
        allowRemarques: isRoot ? true : entry.allowRemarques !== false,
        allowSuiteprog: entry.allowSuiteprog !== false,
        allowPlanning: isRoot ? true : entry.allowPlanning !== false,
        allowTodo: isRoot ? true : entry.allowTodo !== false,
        allowCalendar: isRoot ? true : entry.allowCalendar !== false,
        allowNotes: isRoot ? true : entry.allowNotes !== false,
        updatedByEmail: actorEmail,
        updatedAt: serverTimestamp(),
      };
      if (entry.linkedToEmail !== undefined || entry.linkedOwnerUid !== undefined) {
        payload.linkedToEmail = cleanLinkedUid ? cleanLinkedEmail : '';
        payload.linkedOwnerUid = cleanLinkedUid;
      }
      if (snap.exists()) {
        await updateDoc(ref, payload);
      } else {
        await setDoc(ref, {
          email: targetEmail,
          linkedToEmail: cleanLinkedUid ? cleanLinkedEmail : '',
          linkedOwnerUid: cleanLinkedUid,
          lastUid: '',
          ...payload,
          createdAt: serverTimestamp(),
        });
      }
      showNotice(`Accès mis à jour pour ${targetEmail}.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  };

  const handleDeleteAccessEntry = async (email: string) => {
    const targetEmail = normalizeAccessEmail(email);
    if (isRootAdminEmail(targetEmail)) return;
    const path = `accessControl/${targetEmail}`;
    try {
      await deleteDoc(doc(db, 'accessControl', targetEmail));
      showNotice(`Accès retiré pour ${targetEmail}.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  };

  const handleRestoreBackup = async (
    file: File
  ): Promise<{ ok: boolean; message: string }> => {
    return enqueueSync(async () => {
      let parsed: unknown;
      try {
        const text = (await file.text()).replace(/^\uFEFF/, '');
        parsed = JSON.parse(text);
      } catch {
        return {
          ok: false,
          message: 'Fichier JSON invalide ou illisible.',
        };
      }

      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return {
          ok: false,
          message: 'Format de fichier non reconnu pour une sauvegarde B.O.C.',
        };
      }

      const data = parsed as Record<string, unknown>;
      const looksLikeProjectControler =
        'nomProjet' in data ||
        'infosAdministratives' in data ||
        'marche3P' in data ||
        'delais' in data;

      const hasBocCollections =
        Array.isArray(data.projects) ||
        Array.isArray(data.todos) ||
        Array.isArray(data.calendarEntries) ||
        Array.isArray(data.notebooks);

      if (!hasBocCollections) {
        return {
          ok: false,
          message: looksLikeProjectControler
            ? 'Ce fichier provient de Project-Controler : utilisez « Importer / Sync (.JSON) » sur l’Accueil ou le Calendrier.'
            : 'Sauvegarde B.O.C non reconnue : utilisez un fichier boc_*.json exporté depuis B.O.C.',
        };
      }

      const sanitizeId = (rawId: unknown, prefix: string, idx: number): string => {
        if (typeof rawId === 'string') {
          const cleaned = rawId
            .trim()
            .replace(/[^a-zA-Z0-9_-]/g, '-')
            .slice(0, 128);
          if (cleaned.length >= 1) return cleaned;
        }
        return `${prefix}-${Date.now()}-${idx}`.slice(0, 128);
      };

      const rawProjects = Array.isArray(data.projects) ? data.projects : [];
      const rawTodos = Array.isArray(data.todos) ? data.todos : [];
      const rawCal = Array.isArray(data.calendarEntries)
        ? data.calendarEntries
        : [];
      const rawNotes = Array.isArray(data.notebooks) ? data.notebooks : [];

      const [projSnap, todoSnap, calSnap, noteSnap] = await Promise.all([
        getDocs(
          query(
            collection(db, 'controllers', uid, 'projects'),
            where('ownerUid', '==', uid)
          )
        ),
        getDocs(
          query(
            collection(db, 'controllers', uid, 'todos'),
            where('ownerUid', '==', uid)
          )
        ),
        getDocs(
          query(
            collection(db, 'controllers', uid, 'calendarEntries'),
            where('ownerUid', '==', uid)
          )
        ),
        getDocs(
          query(
            collection(db, 'controllers', uid, 'notebooks'),
            where('ownerUid', '==', uid)
          )
        ),
      ]);

      const existingProjectIds = new Set(projSnap.docs.map((d) => d.id));
      const existingTodoIds = new Set(todoSnap.docs.map((d) => d.id));
      const existingCalMeta = new Map(
        calSnap.docs.map((d) => [
          d.id,
          {
            entryType: String(d.data().entryType || ''),
            source: String(d.data().source || ''),
          },
        ])
      );
      const existingNoteIds = new Set(noteSnap.docs.map((d) => d.id));

      const projectIdMap = new Map<string, string>();
      const validProjectIds = new Set<string>(existingProjectIds);

      type BatchAction = (batch: ReturnType<typeof writeBatch>) => void;
      const runBatched = async (actions: BatchAction[]) => {
        for (let i = 0; i < actions.length; i += 2) {
          const batch = writeBatch(db);
          actions.slice(i, i + 2).forEach((fn) => fn(batch));
          await batch.commit();
        }
      };

      let restoredProjects = 0;
      const projectActions: BatchAction[] = [];
      const usedProjIds = new Set<string>();

      rawProjects.forEach((item, idx) => {
        if (!item || typeof item !== 'object') return;
        const p = item as Record<string, unknown>;
        const origId = typeof p.id === 'string' ? p.id : '';
        const id = dedupeDocId(usedProjIds, sanitizeId(origId, 'proj', idx), 'proj');
        if (origId) projectIdMap.set(origId, id);
        validProjectIds.add(id);

        const code = (
          typeof p.code === 'string' && p.code.trim() ? p.code.trim() : 'CHANTIER'
        ).slice(0, 64);
        const name = (
          typeof p.name === 'string' && p.name.trim() ? p.name.trim() : code
        ).slice(0, 180);
        const commune = (
          typeof p.commune === 'string' && p.commune.trim()
            ? p.commune.trim()
            : 'Chantier'
        ).slice(0, 100);
        const color = safeHexColor(p.color, PROJECT_COLOR_PALETTE[0].hex);
        const marcheTotalReviseEur = Math.max(
          0,
          finiteNum(p.marcheTotalReviseEur, 0)
        );
        const cumulEaValidesEur = Math.max(
          0,
          finiteNum(p.cumulEaValidesEur, 0)
        );
        const eaEnCoursEur = Math.max(0, finiteNum(p.eaEnCoursEur, 0));
        const eaEnCoursCoche =
          typeof p.eaEnCoursCoche === 'boolean' ? p.eaEnCoursCoche : true;
        const delaiRestantJours = Math.max(
          -3650,
          Math.min(10000, Math.round(finiteNum(p.delaiRestantJours, 0)))
        );
        const startDate = safeDateStr(p.startDate, '2026-09-01');
        const estimatedEndDate = safeDateStr(p.estimatedEndDate, '2027-02-28');
        const contractualEndDate = safeDateStr(
          p.contractualEndDate,
          delaiRestantJours !== 0
            ? addDaysFromToday(delaiRestantJours)
            : estimatedEndDate
        );

        const ref = doc(db, 'controllers', uid, 'projects', id);
        if (existingProjectIds.has(id)) {
          projectActions.push((batch) =>
            batch.update(ref, {
              code,
              name,
              commune,
              color,
              marcheTotalReviseEur,
              cumulEaValidesEur,
              eaEnCoursEur,
              eaEnCoursCoche,
              delaiRestantJours,
              startDate,
              contractualEndDate,
              estimatedEndDate,
              updatedAt: serverTimestamp(),
            })
          );
        } else {
          projectActions.push((batch) =>
            batch.set(ref, {
              ownerUid: uid,
              code,
              name,
              commune,
              color,
              marcheTotalReviseEur,
              cumulEaValidesEur,
              eaEnCoursEur,
              eaEnCoursCoche,
              delaiRestantJours,
              startDate,
              contractualEndDate,
              estimatedEndDate,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        }
        restoredProjects += 1;
      });

      try {
        await runBatched(projectActions);
      } catch (error) {
        handleFirestoreError(
          error,
          OperationType.WRITE,
          `controllers/${uid}/projects`
        );
      }

      const resolveProjectRef = (rawProjId: unknown): string => {
        if (typeof rawProjId === 'string') {
          const mapped = projectIdMap.get(rawProjId) ?? rawProjId.trim();
          if (mapped === 'general' || validProjectIds.has(mapped)) {
            return mapped;
          }
        }
        return 'general';
      };

      let restoredTodos = 0;
      const todoActions: BatchAction[] = [];
      const usedTodoIds = new Set<string>();
      rawTodos.forEach((item, idx) => {
        if (!item || typeof item !== 'object') return;
        const t = item as Record<string, unknown>;
        const title = (
          typeof t.title === 'string' && t.title.trim() ? t.title.trim() : ''
        ).slice(0, 240);
        if (!title) return;
        const id = dedupeDocId(usedTodoIds, sanitizeId(t.id, 'todo', idx), 'todo');
        const details = (typeof t.details === 'string' ? t.details : '').slice(
          0,
          1000
        );
        const priority =
          t.priority === 'Haute' ||
          t.priority === 'Normale' ||
          t.priority === 'Basse'
            ? t.priority
            : 'Normale';
        const done = Boolean(t.done);
        const dueDate = (typeof t.dueDate === 'string' ? t.dueDate : '').slice(
          0,
          20
        );
        const projectId = resolveProjectRef(t.projectId);
        const ref = doc(db, 'controllers', uid, 'todos', id);
        if (existingTodoIds.has(id)) {
          todoActions.push((batch) =>
            batch.update(ref, {
              projectId,
              title,
              details,
              priority,
              done,
              dueDate,
              updatedAt: serverTimestamp(),
            })
          );
        } else {
          todoActions.push((batch) =>
            batch.set(ref, {
              ownerUid: uid,
              projectId,
              title,
              details,
              priority,
              done,
              dueDate,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        }
        restoredTodos += 1;
      });

      let restoredEvents = 0;
      const calDeleteActions: BatchAction[] = [];
      const calWriteActions: BatchAction[] = [];
      const usedCalIds = new Set<string>();
      rawCal.forEach((item, idx) => {
        if (!item || typeof item !== 'object') return;
        const ev = item as Record<string, unknown>;
        const title = (
          typeof ev.title === 'string' && ev.title.trim() ? ev.title.trim() : ''
        ).slice(0, 200);
        if (!title) return;
        const id = dedupeDocId(usedCalIds, sanitizeId(ev.id, 'cal', idx), 'cal');
        const date = safeDateStr(ev.date, toLocalIso(new Date()));
        const details = (typeof ev.details === 'string' ? ev.details : '').slice(
          0,
          600
        );
        const entryType =
          ev.entryType === 'Intempérie' ||
          ev.entryType === 'JC' ||
          ev.entryType === 'Annotation'
            ? ev.entryType
            : 'Annotation';
        const source =
          ev.source === 'project-controler' ? 'project-controler' : 'boc';
        const allDay =
          Boolean(ev.allDay) ||
          source === 'project-controler' ||
          entryType === 'Intempérie' ||
          entryType === 'JC';
        const startTime = allDay
          ? ''
          : (typeof ev.startTime === 'string' ? ev.startTime : '09:00').slice(
              0,
              5
            );
        const durationMinutes = allDay
          ? 480
          : Math.max(0, Math.min(1440, finiteNum(ev.durationMinutes, 60)));
        const location = (
          typeof ev.location === 'string' ? ev.location : ''
        ).slice(0, 160);
        const projectId = resolveProjectRef(ev.projectId);

        const ref = doc(db, 'controllers', uid, 'calendarEntries', id);
        const prev = existingCalMeta.get(id);
        if (prev && prev.entryType === entryType && prev.source === source) {
          calWriteActions.push((batch) =>
            batch.update(ref, {
              projectId,
              date,
              title,
              details,
              startTime,
              durationMinutes,
              allDay,
              location,
              updatedAt: serverTimestamp(),
            })
          );
        } else {
          if (prev) {
            calDeleteActions.push((batch) => batch.delete(ref));
          }
          calWriteActions.push((batch) =>
            batch.set(ref, {
              ownerUid: uid,
              projectId,
              date,
              title,
              details,
              startTime,
              durationMinutes,
              allDay,
              location,
              entryType,
              source,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        }
        restoredEvents += 1;
      });

      let restoredNotes = 0;
      const noteActions: BatchAction[] = [];
      const usedNoteIds = new Set<string>();
      rawNotes.forEach((item, idx) => {
        if (!item || typeof item !== 'object') return;
        const n = item as Record<string, unknown>;
        const id = dedupeDocId(usedNoteIds, sanitizeId(n.id, 'note', idx), 'note');
        const title = (
          typeof n.title === 'string' && n.title.trim()
            ? n.title.trim()
            : 'Note restaurée'
        ).slice(0, 180);
        const content = (typeof n.content === 'string' ? n.content : '').slice(
          0,
          25000
        );
        const color = safeHexColor(n.color, POSTIT_COLOR_PALETTE[0].hex);
        const pinned = Boolean(n.pinned);
        const projectId = resolveProjectRef(n.projectId);
        const ref = doc(db, 'controllers', uid, 'notebooks', id);
        if (existingNoteIds.has(id)) {
          noteActions.push((batch) =>
            batch.update(ref, {
              projectId,
              title,
              content,
              color,
              pinned,
              updatedAt: serverTimestamp(),
            })
          );
        } else {
          noteActions.push((batch) =>
            batch.set(ref, {
              ownerUid: uid,
              projectId,
              title,
              content,
              color,
              pinned,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        }
        restoredNotes += 1;
      });

      try {
        if (calDeleteActions.length > 0) {
          await runBatched(calDeleteActions);
        }
        await runBatched([...todoActions, ...calWriteActions, ...noteActions]);
      } catch (error) {
        handleFirestoreError(
          error,
          OperationType.WRITE,
          `controllers/${uid}/restore`
        );
      }

      const rawJdts = Array.isArray(data.jdtEntries) ? data.jdtEntries : [];
      const rawPcDossiers = Array.isArray(data.pcDossiers)
        ? data.pcDossiers
        : [];
      const rawPcBudget = Array.isArray(data.pcBudgetLines)
        ? data.pcBudgetLines
        : [];
      const rawPcMeas = Array.isArray(data.pcMeasurements)
        ? data.pcMeasurements
        : [];
      const rawPcEas = Array.isArray(data.pcEaStatements)
        ? data.pcEaStatements
        : [];
      const rawPcTroncons = Array.isArray(data.pcTroncons) ? data.pcTroncons : [];
      const rawPcCarnetStates = Array.isArray(data.pcCarnetStates)
        ? data.pcCarnetStates
        : [];
      const rawPcDelays = Array.isArray(data.pcDelayEvents)
        ? data.pcDelayEvents
        : [];

      const [
        liveDossierSnap,
        liveBudgetSnap,
        liveTronconSnap,
        liveCarnetSnap,
        liveMeasSnap,
        liveEaSnap,
        liveDelaySnap,
        liveJdtSnap,
      ] = await Promise.all([
        getDocs(query(collection(db, 'controllers', uid, 'pcDossiers'), where('ownerUid', '==', uid))),
        getDocs(query(collection(db, 'controllers', uid, 'pcBudgetLines'), where('ownerUid', '==', uid))),
        getDocs(query(collection(db, 'controllers', uid, 'pcTroncons'), where('ownerUid', '==', uid))),
        getDocs(query(collection(db, 'controllers', uid, 'pcCarnetStates'), where('ownerUid', '==', uid))),
        getDocs(query(collection(db, 'controllers', uid, 'pcMeasurements'), where('ownerUid', '==', uid))),
        getDocs(query(collection(db, 'controllers', uid, 'pcEaStatements'), where('ownerUid', '==', uid))),
        getDocs(query(collection(db, 'controllers', uid, 'pcDelayEvents'), where('ownerUid', '==', uid))),
        getDocs(query(collection(db, 'controllers', uid, 'jdtEntries'), where('ownerUid', '==', uid))),
      ]);
      const liveDossierIds = new Set(liveDossierSnap.docs.map((d) => d.id));
      const liveBudgetIds = new Set(liveBudgetSnap.docs.map((d) => d.id));
      const liveTronconById = new Map(
        liveTronconSnap.docs.map((d) => [d.id, d.data() as Record<string, unknown>])
      );
      const liveCarnetIds = new Set(liveCarnetSnap.docs.map((d) => d.id));
      const liveMeasIds = new Set(liveMeasSnap.docs.map((d) => d.id));
      const liveEaIds = new Set(liveEaSnap.docs.map((d) => d.id));
      const liveDelayIds = new Set(liveDelaySnap.docs.map((d) => d.id));
      const liveJdtIds = new Set(liveJdtSnap.docs.map((d) => d.id));

      const extraActions: BatchAction[] = [];
      const usedDossierProjIds = new Set<string>();
      const usedBudgetIds = new Set<string>();
      const usedTronconIds = new Set<string>();
      const usedCarnetIds = new Set<string>();
      const usedMeasIds = new Set<string>();
      const usedEaIds = new Set<string>();
      const usedDelayIds = new Set<string>();
      const usedJdtIds = new Set<string>();

      rawPcDossiers.forEach((item) => {
        if (!item || typeof item !== 'object') return;
        const m = item as Record<string, unknown>;
        const projectId = resolveProjectRef(m.projectId ?? m.id);
        if (projectId === 'general' || usedDossierProjIds.has(projectId)) return;
        usedDossierProjIds.add(projectId);
        const ref = doc(db, 'controllers', uid, 'pcDossiers', projectId);
        const already = liveDossierIds.has(projectId);
        const standbyPeriods = Array.isArray(m.standbyPeriods)
          ? m.standbyPeriods
              .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
              .slice(0, 20)
              .map((p, pidx) => ({
                id: sanitizeId(p.id, 'sbp', pidx),
                kind: (p.kind === 'jc' ? 'jc' : 'standby') as 'standby' | 'jc',
                startDate: safeDateStr(p.startDate, ''),
                endDate: safeDateStr(p.endDate, ''),
                resumeDate: safeDateStr(p.resumeDate, ''),
                note: String(p.note || '').slice(0, 200),
              }))
          : [];
        const jdtStatus =
          m.jdtStatus === 'standby' || m.jdtStatus === 'archived'
            ? m.jdtStatus
            : 'active';
        const fields = {
          entrepriseNom: String(m.entrepriseNom || '').slice(0, 160),
          entrepriseAdresse: String(m.entrepriseAdresse || '').slice(0, 240),
          adresseChantier: String(m.adresseChantier || '').slice(0, 240),
          preposeSurveillance: String(m.preposeSurveillance || '').slice(0, 120),
          horaireDebut: normalizeTimeStr(m.horaireDebut, '07:30'),
          horaireFin: normalizeTimeStr(m.horaireFin, '16:00'),
          osDate: safeDateStr(m.osDate, ''),
          baseDelai: Math.max(0, Math.min(10000, Math.round(finiteNum(m.baseDelai, 0)))),
          uniteDelai: m.uniteDelai === 'JC' ? 'JC' : 'JO',
          dateMes: safeDateStr(m.dateMes, ''),
          tvaRate: Math.max(0, Math.min(100, finiteNum(m.tvaRate, 21))),
          notesAdmin: String(m.notesAdmin || '').slice(0, 2000),
          references: String(m.references || '').slice(0, 250),
          pseudo: String(m.pseudo || '').slice(0, 80),
          mo: String(m.mo || '').slice(0, 180),
          auteur: String(m.auteur || '').slice(0, 180),
          controleur: String(m.controleur || '').slice(0, 120),
          jdtStatus,
          standbySince: safeDateStr(m.standbySince, ''),
          closedAt: safeDateStr(m.closedAt, ''),
          mesDuree: Math.max(0, Math.min(5000, Math.round(finiteNum(m.mesDuree, 0)))),
          mesUnite: m.mesUnite === 'JC' ? 'JC' : 'JO',
          finCalendrier: safeDateStr(m.finCalendrier, ''),
          compteurTroncons: Math.max(
            0,
            Math.min(100000, Math.round(finiteNum(m.compteurTroncons, 0)))
          ),
          ordreTroncons: Math.max(
            0,
            Math.min(100000, Math.round(finiteNum(m.ordreTroncons, 0)))
          ),
          standbyPeriods,
          updatedAt: serverTimestamp(),
        };
        if (already) {
          extraActions.push((b) => b.update(ref, fields));
        } else {
          extraActions.push((b) =>
            b.set(ref, {
              ownerUid: uid,
              projectId,
              ...fields,
              createdAt: serverTimestamp(),
            })
          );
        }
      });

      rawPcBudget.forEach((item, idx) => {
        if (!item || typeof item !== 'object') return;
        const l = item as Record<string, unknown>;
        const projectId = resolveProjectRef(l.projectId);
        if (projectId === 'general') return;
        const id = dedupeDocId(usedBudgetIds, sanitizeId(l.id, 'pcline', idx), 'pcline');
        const ref = doc(db, 'controllers', uid, 'pcBudgetLines', id);
        const already = liveBudgetIds.has(id);
        const safePoste = String(l.poste || '').trim().slice(0, 40) || `P${idx + 1}`;
        const safeLibelle = String(l.libelle || '').trim().slice(0, 300) || safePoste;
        const fields = {
          kind: l.kind === 'avenant' ? 'avenant' : '3p',
          poste: safePoste,
          libelle: safeLibelle,
          unite: String(l.unite || 'fft').slice(0, 24),
          qtePrevue: Math.max(0, finiteNum(l.qtePrevue, 0)),
          pu: Math.max(0, finiteNum(l.pu, 0)),
          qteRealisee: Math.max(0, finiteNum(l.qteRealisee, 0)),
          sortOrder: Math.max(0, finiteNum(l.sortOrder, idx + 1)),
          ref: String(l.ref || '').slice(0, 80),
          code: String(l.code || '').slice(0, 80),
          remarques: String(l.remarques || '').slice(0, 2000),
          avenantType: String(l.avenantType || '').slice(0, 24),
          updatedAt: serverTimestamp(),
        };
        if (already) extraActions.push((b) => b.update(ref, fields));
        else {
          extraActions.push((b) =>
            b.set(ref, {
              ownerUid: uid,
              projectId,
              ...fields,
              createdAt: serverTimestamp(),
            })
          );
        }
      });

      rawPcTroncons.forEach((item, idx) => {
        if (!item || typeof item !== 'object') return;
        const t = item as Record<string, unknown>;
        const projectId = resolveProjectRef(t.projectId);
        if (projectId === 'general') return;
        const id = dedupeDocId(usedTronconIds, sanitizeId(t.id, 'pctr', idx), 'pctr');
        const ref = doc(db, 'controllers', uid, 'pcTroncons', id);
        const prevData = liveTronconById.get(id);
        const tronconInput: Omit<PcTroncon, 'id'> = {
          projectId,
          ref: String(t.ref || '').trim() || `L${idx + 1}`,
          ordreEncodage: finiteNum(t.ordreEncodage, idx + 1),
          de: String(t.de || ''),
          a: String(t.a || ''),
          long: finiteNum(t.long, 0),
          p_amo: finiteNum(t.p_amo, 0),
          p_ava: finiteNum(t.p_ava, 0),
          sf: finiteNum(t.sf, 0),
          fond: finiteNum(t.fond, 0),
          rev: finiteNum(t.rev, 0),
          epExist: finiteNum(t.epExist, 0),
          natureTuyau: String(t.natureTuyau || 'BA'),
          dn: finiteNum(t.dn, 300),
          diamExt: finiteNum(t.diamExt, 380),
          milieu: String(t.milieu || 'TN'),
          remblaiType: String(t.remblaiType || 'Terrain Naturel'),
          chauxPourcent: finiteNum(t.chauxPourcent, 0),
          d9000Type: String(t.d9000Type || ''),
          fait: t.fait !== false,
          lt_force: typeof t.lt_force === 'number' && Number.isFinite(t.lt_force) ? t.lt_force : null,
          insp_porter: Boolean(t.insp_porter),
          insp_qte: typeof t.insp_qte === 'number' && Number.isFinite(t.insp_qte) ? t.insp_qte : null,
          cet_porter: Boolean(t.cet_porter),
          cet_qte: typeof t.cet_qte === 'number' && Number.isFinite(t.cet_qte) ? t.cet_qte : null,
          cet_porteeA: String(t.cet_porteeA || ''),
          hasRocheux: Boolean(t.hasRocheux),
          rocheuxL: finiteNum(t.rocheuxL, 0),
          rocheuxP: finiteNum(t.rocheuxP, 0),
          hasCompact: Boolean(t.hasCompact),
          compactL: finiteNum(t.compactL, 0),
          compactP: finiteNum(t.compactP, 0),
          hasRemplacement: Boolean(t.hasRemplacement),
          remplacementL: finiteNum(t.remplacementL, 0),
          remplacementP: finiteNum(t.remplacementP, 0),
          hasBlindage: Boolean(t.hasBlindage),
          blindageL: finiteNum(t.blindageL, 0),
          blindageP: finiteNum(t.blindageP, 0),
          avecEnrobage: Boolean(t.avecEnrobage),
          cvAmoDint: finiteNum(t.cvAmoDint, 0),
          cvAmoH: finiteNum(t.cvAmoH, 0),
          cvAvaDint: finiteNum(t.cvAvaDint, 0),
          cvAvaH: finiteNum(t.cvAvaH, 0),
        };
        if (prevData) {
          const fields = toTronconPayload(tronconInput, prevData);
          extraActions.push((b) => b.update(ref, fields));
        } else {
          const fields = toTronconPayload(tronconInput);
          extraActions.push((b) =>
            b.set(ref, {
              ownerUid: uid,
              projectId,
              ...fields,
              createdAt: serverTimestamp(),
            })
          );
        }
      });

      const validStateTypes = new Set<PcCarnetState['stateType']>([
        'manual_line',
        'statut_ligne',
        'override',
        'cv_auto',
        'voirie_config',
        'demolition_config',
        'observation_override',
        'justif_cumul',
        'ea_detail',
      ]);
      rawPcCarnetStates.forEach((item, idx) => {
        if (!item || typeof item !== 'object') return;
        const s = item as Record<string, unknown>;
        const projectId = resolveProjectRef(s.projectId);
        if (projectId === 'general') return;
        const stateType = validStateTypes.has(s.stateType as PcCarnetState['stateType'])
          ? (s.stateType as PcCarnetState['stateType'])
          : 'statut_ligne';
        const id = dedupeDocId(usedCarnetIds, sanitizeId(s.id, 'pccs', idx), 'pccs');
        const ref = doc(db, 'controllers', uid, 'pcCarnetStates', id);
        const already = liveCarnetIds.has(id);
        const fields = toCarnetStatePayload({
          projectId,
          stateType,
          key: String(s.key || '').trim() || id,
          posteId: String(s.posteId || ''),
          libelle: String(s.libelle || ''),
          unite: String(s.unite || ''),
          formuleTxt: String(s.formuleTxt || ''),
          quantite: finiteNum(s.quantite, 0),
          qteSnapshot: finiteNum(s.qteSnapshot, 0),
          valNum: finiteNum(s.valNum, 0),
          valNum2: finiteNum(s.valNum2, 0),
          porteeA: String(s.porteeA || ''),
          coche: Boolean(s.coche),
          deverrouille: Boolean(s.deverrouille),
          ignored: Boolean(s.ignored),
          posteIdSnapshot: String(s.posteIdSnapshot || ''),
          annotation: String(s.annotation || ''),
          formuleSupplement: String(s.formuleSupplement || ''),
          textValue: String(s.textValue || ''),
          layerKey: String(s.layerKey || ''),
          lExpr: String(s.lExpr || ''),
          wExpr: String(s.wExpr || ''),
          eExpr: String(s.eExpr || ''),
          l: finiteNum(s.l, 0),
          w: finiteNum(s.w, 0),
          e: finiteNum(s.e, 0),
          sortOrder: finiteNum(s.sortOrder, idx + 1),
        });
        if (already) extraActions.push((b) => b.update(ref, fields));
        else {
          extraActions.push((b) =>
            b.set(ref, {
              ownerUid: uid,
              projectId,
              ...fields,
              createdAt: serverTimestamp(),
            })
          );
        }
      });

      rawPcMeas.forEach((item, idx) => {
        if (!item || typeof item !== 'object') return;
        const m = item as Record<string, unknown>;
        const projectId = resolveProjectRef(m.projectId);
        if (projectId === 'general') return;
        const id = dedupeDocId(usedMeasIds, sanitizeId(m.id, 'pcmeas', idx), 'pcmeas');
        const ref = doc(db, 'controllers', uid, 'pcMeasurements', id);
        const already = liveMeasIds.has(id);
        const fields = {
          lineId: String(m.lineId || '').slice(0, 128),
          poste: String(m.poste || '').slice(0, 40),
          troncon: String(m.troncon || '').trim().slice(0, 160) || 'Tronçon',
          longueur: Math.max(0, finiteNum(m.longueur, 0)),
          largeur: Math.max(0, finiteNum(m.largeur, 0)),
          hauteur: Math.max(0, finiteNum(m.hauteur, 0)),
          quantite: Math.max(0, finiteNum(m.quantite, 0)),
          date: safeDateStr(m.date, toLocalIso(new Date())),
          note: String(m.note || '').slice(0, 500),
          updatedAt: serverTimestamp(),
        };
        if (already) extraActions.push((b) => b.update(ref, fields));
        else {
          extraActions.push((b) =>
            b.set(ref, {
              ownerUid: uid,
              projectId,
              ...fields,
              createdAt: serverTimestamp(),
            })
          );
        }
      });

      rawPcEas.forEach((item, idx) => {
        if (!item || typeof item !== 'object') return;
        const e = item as Record<string, unknown>;
        const projectId = resolveProjectRef(e.projectId);
        if (projectId === 'general') return;
        const id = dedupeDocId(usedEaIds, sanitizeId(e.id, 'pcea', idx), 'pcea');
        const ref = doc(db, 'controllers', uid, 'pcEaStatements', id);
        const already = liveEaIds.has(id);
        const num = Math.max(1, Math.min(10000, Math.round(finiteNum(e.numero, idx + 1))));
        const fields = {
          numero: num,
          indice: String(e.indice || '').trim().slice(0, 24) || `EA ${String(num).padStart(2, '0')}`,
          date: safeDateStr(e.date, toLocalIso(new Date())),
          montant: Math.max(0, finiteNum(e.montant, 0)),
          statut: e.statut === 'valide' ? 'valide' : 'en_cours',
          note: String(e.note || '').slice(0, 500),
          updatedAt: serverTimestamp(),
        };
        if (already) extraActions.push((b) => b.update(ref, fields));
        else {
          extraActions.push((b) =>
            b.set(ref, {
              ownerUid: uid,
              projectId,
              ...fields,
              createdAt: serverTimestamp(),
            })
          );
        }
      });

      rawPcDelays.forEach((item, idx) => {
        if (!item || typeof item !== 'object') return;
        const d = item as Record<string, unknown>;
        const projectId = resolveProjectRef(d.projectId);
        if (projectId === 'general') return;
        const id = dedupeDocId(usedDelayIds, sanitizeId(d.id, 'pcdel', idx), 'pcdel');
        const ref = doc(db, 'controllers', uid, 'pcDelayEvents', id);
        const already = liveDelayIds.has(id);
        const kind =
          d.kind === 'intemperie' ||
          d.kind === 'conge' ||
          d.kind === 'ferie' ||
          d.kind === 'arret' ||
          d.kind === 'prolongation'
            ? d.kind
            : 'intemperie';
        const fields = {
          kind,
          startDate: safeDateStr(d.startDate, ''),
          endDate: safeDateStr(d.endDate, ''),
          durationDays: Math.max(0, Math.min(5000, Math.round(finiteNum(d.durationDays, 0)))),
          unite: d.unite === 'JC' ? 'JC' : 'JO',
          motif: String(d.motif || '').slice(0, 240),
          observation: String(d.observation || '').slice(0, 600),
          updatedAt: serverTimestamp(),
        };
        if (already) extraActions.push((b) => b.update(ref, fields));
        else {
          extraActions.push((b) =>
            b.set(ref, {
              ownerUid: uid,
              projectId,
              ...fields,
              createdAt: serverTimestamp(),
            })
          );
        }
      });

      rawJdts.forEach((item, idx) => {
        if (!item || typeof item !== 'object') return;
        const j = item as Record<string, unknown>;
        const id = dedupeDocId(usedJdtIds, sanitizeId(j.id, 'jdt', idx), 'jdt');
        const projectId = resolveProjectRef(j.projectId);
        const ref = doc(db, 'controllers', uid, 'jdtEntries', id);
        const already = liveJdtIds.has(id);
        const specialType =
          j.specialType === 'intemperie' ||
          j.specialType === 'conge' ||
          j.specialType === 'statage' ||
          j.specialType === 'ferie'
            ? j.specialType
            : 'normal';
        const prioritySource =
          j.prioritySource === 'feuille-delai' ? 'feuille-delai' : 'manual';
        const status =
          j.status === 'signed' || j.status === 'completed' ? j.status : 'draft';
        const etatAtmo = Array.isArray(j.etatAtmo)
          ? j.etatAtmo
              .map((x) => String(x || '').slice(0, 60))
              .filter(Boolean)
              .slice(0, 12)
          : [];
        const ouvriersList = Array.isArray(j.ouvriersList)
          ? j.ouvriersList
              .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
              .slice(0, 15)
              .map((r) => ({
                firme: String(r.firme || '').slice(0, 120),
                metier: String(r.metier || '').slice(0, 120),
                nbre: Math.max(0, Math.min(5000, Math.round(finiteNum(r.nbre, 0)))),
              }))
          : [];
        const fields = {
          projectId,
          date: safeDateStr(j.date, toLocalIso(new Date())),
          periodStart: safeDateStr(j.periodStart, ''),
          periodEnd: safeDateStr(j.periodEnd, ''),
          journalNum: Math.max(0, Math.min(100000, Math.round(finiteNum(j.journalNum, 0)))),
          horaireDebut: normalizeTimeStr(j.horaireDebut, '07:30'),
          horaireFin: normalizeTimeStr(j.horaireFin, '16:00'),
          prepose: String(j.prepose || '').slice(0, 120),
          tempMatin: String(j.tempMatin || '').slice(0, 20),
          tempApresMidi: String(j.tempApresMidi || '').slice(0, 20),
          meteo: String(j.meteo || '').slice(0, 200),
          etatAtmo,
          specialType,
          prioritySource,
          ouvriersCount: Math.max(0, Math.min(5000, Math.round(finiteNum(j.ouvriersCount, 0)))),
          ouvriersSummary: String(j.ouvriersSummary || '').slice(0, 1000),
          ouvriersList,
          travaux: String(j.travaux || '').slice(0, 5000),
          materiel: String(j.materiel || '').slice(0, 2000),
          materiaux: String(j.materiaux || '').slice(0, 2000),
          essais: String(j.essais || '').slice(0, 2000),
          evenements: String(j.evenements || '').slice(0, 2000),
          decisions: String(j.decisions || '').slice(0, 2000),
          visites: String(j.visites || '').slice(0, 1000),
          status,
          sigEntrepreneur: String(j.sigEntrepreneur || '').slice(0, 120),
          sigSurveillant: String(j.sigSurveillant || '').slice(0, 120),
          signedControleurAt: sliceCodepoints(j.signedControleurAt, 40),
          signedControleurName: sliceCodepoints(j.signedControleurName, 120),
          signedControleurHash: sliceCodepoints(j.signedControleurHash, 128),
          signedControleurMethod: normalizeJdtSigMethod(j.signedControleurMethod),
          signedControleurEidVerified: Boolean(j.signedControleurEidVerified),
          signedControleurCertSubject: sliceCodepoints(j.signedControleurCertSubject, 160),
          signedControleurCertIssuer: sliceCodepoints(j.signedControleurCertIssuer, 160),
          signedControleurCertSerial: sliceCodepoints(j.signedControleurCertSerial, 80),
          signedControleurCertThumbprint: sliceCodepoints(j.signedControleurCertThumbprint, 64),
          signedControleurCertValidTo: sliceCodepoints(j.signedControleurCertValidTo, 40),
          signedControleurPdfSha256: sliceCodepoints(j.signedControleurPdfSha256, 64),
          signedLecteurAt: sliceCodepoints(j.signedLecteurAt, 40),
          signedLecteurName: sliceCodepoints(j.signedLecteurName, 120),
          signedLecteurHash: sliceCodepoints(j.signedLecteurHash, 128),
          signedLecteurMethod: normalizeJdtSigMethod(j.signedLecteurMethod),
          signedLecteurEidVerified: Boolean(j.signedLecteurEidVerified),
          signedLecteurCertSubject: sliceCodepoints(j.signedLecteurCertSubject, 160),
          signedLecteurCertIssuer: sliceCodepoints(j.signedLecteurCertIssuer, 160),
          signedLecteurCertSerial: sliceCodepoints(j.signedLecteurCertSerial, 80),
          signedLecteurCertThumbprint: sliceCodepoints(j.signedLecteurCertThumbprint, 64),
          signedLecteurCertValidTo: sliceCodepoints(j.signedLecteurCertValidTo, 40),
          updatedAt: serverTimestamp(),
        };
        if (already) extraActions.push((b) => b.update(ref, fields));
        else {
          extraActions.push((b) =>
            b.set(ref, {
              ownerUid: uid,
              ...fields,
              createdAt: serverTimestamp(),
            })
          );
        }
      });

      if (extraActions.length > 0) {
        try {
          await runBatched(extraActions);
        } catch (error) {
          handleFirestoreError(
            error,
            OperationType.WRITE,
            `controllers/${uid}/restore-integrated`
          );
        }
      }

      const rawController =
        data.controller && typeof data.controller === 'object'
          ? (data.controller as Record<string, unknown>)
          : null;
      if (rawController && Array.isArray(rawController.calendarInviteEmails)) {
        const cleanedEmails = rawController.calendarInviteEmails
          .filter((em): em is string => typeof em === 'string')
          .map((em) => em.trim())
          .filter((em) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em))
          .slice(0, 3);
        try {
          await updateDoc(doc(db, 'controllers', uid), {
            calendarInviteEmails: cleanedEmails,
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(
            error,
            OperationType.UPDATE,
            `controllers/${uid}`
          );
        }
      }

      recordJsonVersion('import', {
        uid,
        fileName: file.name,
        at: extractJsonFileVersionIso(parsed, file),
      });
      const summary = `Sauvegarde restaurée : ${restoredProjects} chantier(s), ${restoredTodos} tâche(s), ${restoredEvents} événement(s), ${restoredNotes} note(s), ${rawJdts.length} JDT.`;
      showNotice('Sauvegarde B.O.C restaurée.');
      return { ok: true, message: summary };
    });
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const setCachedRemarkPhoto = (ownerUid: string, photoId: string, dataUrl: string | null) => {
    if (!photoId) return;
    const key = `${ownerUid}:${photoId}`;
    const cache = remarkPhotoCacheRef.current;
    if (cache.has(key)) cache.delete(key);
    cache.set(key, dataUrl);
    if (cache.size > 80) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey) cache.delete(oldestKey);
    }
  };

  const deleteCachedRemarkPhoto = (ownerUid: string, photoId: string) => {
    if (!photoId) return;
    remarkPhotoCacheRef.current.delete(`${ownerUid}:${photoId}`);
  };

  const handleLoadRemarkPhoto = async (
    ownerUid: string,
    photoId: string
  ): Promise<string | null> => {
    if (!photoId) return null;
    const key = `${ownerUid}:${photoId}`;
    if (remarkPhotoCacheRef.current.has(key)) {
      return remarkPhotoCacheRef.current.get(key) ?? null;
    }
    // 1. Priorité au stockage local IndexedDB (0 lecture Firestore)
    const localUrl = await getLocalRemarkPhoto(ownerUid, photoId);
    if (localUrl) {
      setCachedRemarkPhoto(ownerUid, photoId, localUrl);
      return localUrl;
    }
    // 2. Fallback unique pour d'anciennes photos encore présentes dans Firestore
    try {
      const snap = await getDoc(
        doc(db, 'controllers', ownerUid, 'siteRemarkPhotos', photoId)
      );
      const dataUrl =
        snap.exists() && typeof snap.data().dataUrl === 'string'
          ? (snap.data().dataUrl as string)
          : null;
      if (dataUrl) {
        void saveLocalRemarkPhoto({
          ownerUid,
          photoId,
          projectId: String(snap.data()?.projectId || ''),
          remarkId: String(snap.data()?.remarkId || ''),
          stage: snap.data()?.stage === 'resolution' ? 'resolution' : 'creation',
          dataUrl,
        });
      }
      setCachedRemarkPhoto(ownerUid, photoId, dataUrl);
      return dataUrl;
    } catch {
      setCachedRemarkPhoto(ownerUid, photoId, null);
      return null;
    }
  };

  const handleCreateSiteRemark = async (input: {
    projectId: string;
    location: string;
    createdDate: string;
    createdText: string;
    photoDataUrl?: string | null;
    parentRemark?: SiteRemark | null;
  }) => {
    const safeProjectId = sanitizeFirestoreId(input.projectId, 'proj');
    const remarkId = sanitizeFirestoreId(
      `rmk-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      'rmk'
    );
    const parent = input.parentRemark || null;
    const projRemarks = siteRemarks.filter((r) => r.projectId === safeProjectId);
    const nextChainNumber = parent
      ? parent.chainNumber
      : projRemarks.reduce((m, r) => Math.max(m, r.chainNumber || 0), 0) + 1;
    const chainId = parent ? parent.chainId : remarkId;
    const chainOrder = parent
      ? Math.min(
          100,
          siteRemarks
            .filter((r) => r.chainId === chainId)
            .reduce((m, r) => Math.max(m, r.chainOrder || 1), parent.chainOrder) + 1
        )
      : 1;

    const batch = writeBatch(db);
    let photoId = '';
    if (input.photoDataUrl) {
      photoId = sanitizeFirestoreId(
        `rmp-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
        'rmp'
      );
      await saveLocalRemarkPhoto({
        ownerUid: uid,
        photoId,
        projectId: safeProjectId,
        remarkId,
        stage: 'creation',
        dataUrl: input.photoDataUrl,
      });
    }

    batch.set(doc(db, 'controllers', uid, 'siteRemarks', remarkId), {
      ownerUid: uid,
      projectId: safeProjectId,
      chainId,
      chainNumber: nextChainNumber,
      chainOrder,
      parentRemarkId: parent ? parent.id : '',
      status: 'a_corriger',
      location: sliceCodepoints(input.location, 180),
      createdDate: safeDateStr(input.createdDate, todayIsoLocal()),
      createdText: sliceCodepoints(input.createdText, 2000),
      createdPhotoId: photoId,
      createdByName: sliceCodepoints(controller.displayName, 120),
      createdByEmail: normalizeEmailLower(controller.email),
      resolutionDate: '',
      resolutionText: '',
      resolutionPhotoId: '',
      resolvedByRole: '',
      resolvedByName: '',
      resolvedByEmail: '',
      closedDate: '',
      closedByName: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    try {
      await batch.commit();
      if (photoId && input.photoDataUrl) {
        setCachedRemarkPhoto(uid, photoId, input.photoDataUrl);
      }
      showNotice(
        parent
          ? 'Contre-remarque ajoutée et liée à la chaîne.'
          : 'Remarque ajoutée (À corriger).'
      );
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.CREATE,
        `controllers/${uid}/siteRemarks/${remarkId}`
      );
    }
  };

  const handleLiftSiteRemark = async (input: {
    remark: SiteRemark;
    resolutionDate: string;
    resolutionText: string;
    photoDataUrl?: string | null;
    role: SiteRemarkActorRole;
  }) => {
    const { remark, resolutionDate, resolutionText, photoDataUrl } = input;
    const cleanDate = safeDateStr(resolutionDate, todayIsoLocal());
    const batch = writeBatch(db);
    let photoId = '';

    if (photoDataUrl) {
      photoId = sanitizeFirestoreId(
        `rmp-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
        'rmp'
      );
      await saveLocalRemarkPhoto({
        ownerUid: uid,
        photoId,
        projectId: remark.projectId,
        remarkId: remark.id,
        stage: 'resolution',
        dataUrl: photoDataUrl,
      });
    }

    batch.update(doc(db, 'controllers', uid, 'siteRemarks', remark.id), {
      status: 'cloturee',
      resolutionDate: cleanDate,
      resolutionText: sliceCodepoints(resolutionText, 2000),
      resolutionPhotoId: photoId,
      resolvedByRole: 'controleur',
      resolvedByName: sliceCodepoints(controller.displayName, 120),
      resolvedByEmail: normalizeEmailLower(controller.email),
      closedDate: cleanDate,
      closedByName: sliceCodepoints(controller.displayName, 120),
      updatedAt: serverTimestamp(),
    });

    // Clôturer toutes les autres remarques liées dans la même chaîne
    const linkedSiblings = siteRemarks.filter(
      (r) =>
        r.chainId === remark.chainId &&
        r.id !== remark.id &&
        r.status !== 'cloturee'
    );
    linkedSiblings.forEach((sib) => {
      batch.update(doc(db, 'controllers', uid, 'siteRemarks', sib.id), {
        status: 'cloturee',
        closedDate: cleanDate,
        closedByName: sliceCodepoints(controller.displayName, 120),
        updatedAt: serverTimestamp(),
      });
    });

    try {
      await batch.commit();
      if (photoId && photoDataUrl) {
        setCachedRemarkPhoto(uid, photoId, photoDataUrl);
      }
      showNotice(
        linkedSiblings.length > 0
          ? 'Remarque et chaîne liée clôturées.'
          : 'Remarque levée et clôturée.'
      );
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `controllers/${uid}/siteRemarks/${remark.id}`
      );
    }
  };

  const handleValidateRemarkChain = async (remark: SiteRemark) => {
    const cleanDate = todayIsoLocal();
    const chainItems = siteRemarks.filter(
      (r) => r.chainId === remark.chainId && r.status !== 'cloturee'
    );
    if (chainItems.length === 0) return;

    const batch = writeBatch(db);
    chainItems.forEach((item) => {
      batch.update(doc(db, 'controllers', uid, 'siteRemarks', item.id), {
        status: 'cloturee',
        closedDate: cleanDate,
        closedByName: sliceCodepoints(controller.displayName, 120),
        updatedAt: serverTimestamp(),
      });
    });
    try {
      await batch.commit();
      showNotice(
        chainItems.length > 1
          ? `Chaîne clôturée (${chainItems.length} remarques liées).`
          : 'Levée validée : remarque clôturée.'
      );
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `controllers/${uid}/siteRemarks/${remark.id}`
      );
    }
  };

  const handleUpdateSiteRemark = async (input: {
    remark: SiteRemark;
    location: string;
    status: SiteRemark['status'];
    createdDate: string;
    createdText: string;
    createdPhotoDataUrl?: string | null;
    removeCreatedPhoto?: boolean;
    resolutionDate: string;
    resolutionText: string;
    resolutionPhotoDataUrl?: string | null;
    removeResolutionPhoto?: boolean;
  }) => {
    const { remark } = input;
    const batch = writeBatch(db);
    let nextCreatedPhotoId = remark.createdPhotoId;
    let nextResolutionPhotoId = remark.resolutionPhotoId;

    if (input.createdPhotoDataUrl) {
      if (remark.createdPhotoId) {
        await deleteLocalRemarkPhoto(uid, remark.createdPhotoId);
      }
      nextCreatedPhotoId = sanitizeFirestoreId(
        `rmp-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
        'rmp'
      );
      await saveLocalRemarkPhoto({
        ownerUid: uid,
        photoId: nextCreatedPhotoId,
        projectId: remark.projectId,
        remarkId: remark.id,
        stage: 'creation',
        dataUrl: input.createdPhotoDataUrl,
      });
    } else if (input.removeCreatedPhoto && remark.createdPhotoId) {
      await deleteLocalRemarkPhoto(uid, remark.createdPhotoId);
      nextCreatedPhotoId = '';
    }

    if (input.resolutionPhotoDataUrl) {
      if (remark.resolutionPhotoId) {
        await deleteLocalRemarkPhoto(uid, remark.resolutionPhotoId);
      }
      nextResolutionPhotoId = sanitizeFirestoreId(
        `rmp-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
        'rmp'
      );
      await saveLocalRemarkPhoto({
        ownerUid: uid,
        photoId: nextResolutionPhotoId,
        projectId: remark.projectId,
        remarkId: remark.id,
        stage: 'resolution',
        dataUrl: input.resolutionPhotoDataUrl,
      });
    } else if (input.removeResolutionPhoto && remark.resolutionPhotoId) {
      await deleteLocalRemarkPhoto(uid, remark.resolutionPhotoId);
      nextResolutionPhotoId = '';
    }

    const cleanCreatedDate = safeDateStr(input.createdDate, remark.createdDate || todayIsoLocal());
    const cleanResolutionDate = input.resolutionDate
      ? safeDateStr(input.resolutionDate, todayIsoLocal())
      : '';
    const hasResolutionContent = Boolean(
      cleanResolutionDate || input.resolutionText.trim() || nextResolutionPhotoId
    );
    const closedDate =
      input.status === 'cloturee'
        ? remark.closedDate || cleanResolutionDate || todayIsoLocal()
        : '';
    const closedByName =
      input.status === 'cloturee'
        ? remark.closedByName || sliceCodepoints(controller.displayName, 120)
        : '';

    batch.update(doc(db, 'controllers', uid, 'siteRemarks', remark.id), {
      status: input.status,
      location: sliceCodepoints(input.location, 180),
      createdDate: cleanCreatedDate,
      createdText: sliceCodepoints(input.createdText, 2000),
      createdPhotoId: nextCreatedPhotoId,
      resolutionDate: cleanResolutionDate,
      resolutionText: sliceCodepoints(input.resolutionText, 2000),
      resolutionPhotoId: nextResolutionPhotoId,
      resolvedByRole: hasResolutionContent
        ? remark.resolvedByRole || 'controleur'
        : '',
      resolvedByName: hasResolutionContent
        ? remark.resolvedByName || sliceCodepoints(controller.displayName, 120)
        : '',
      resolvedByEmail: hasResolutionContent
        ? remark.resolvedByEmail || normalizeEmailLower(controller.email)
        : '',
      closedDate,
      closedByName,
      updatedAt: serverTimestamp(),
    });

    try {
      await batch.commit();
      if (input.createdPhotoDataUrl) {
        if (remark.createdPhotoId) deleteCachedRemarkPhoto(uid, remark.createdPhotoId);
        setCachedRemarkPhoto(uid, nextCreatedPhotoId, input.createdPhotoDataUrl);
      } else if (input.removeCreatedPhoto && remark.createdPhotoId) {
        deleteCachedRemarkPhoto(uid, remark.createdPhotoId);
      }
      if (input.resolutionPhotoDataUrl) {
        if (remark.resolutionPhotoId) deleteCachedRemarkPhoto(uid, remark.resolutionPhotoId);
        setCachedRemarkPhoto(uid, nextResolutionPhotoId, input.resolutionPhotoDataUrl);
      } else if (input.removeResolutionPhoto && remark.resolutionPhotoId) {
        deleteCachedRemarkPhoto(uid, remark.resolutionPhotoId);
      }
      showNotice('Remarque mise à jour.');
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `controllers/${uid}/siteRemarks/${remark.id}`
      );
    }
  };

  const handleDeleteSiteRemark = async (remark: SiteRemark) => {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'controllers', uid, 'siteRemarks', remark.id));
    if (remark.createdPhotoId) {
      batch.delete(
        doc(db, 'controllers', uid, 'siteRemarkPhotos', remark.createdPhotoId)
      );
    }
    if (remark.resolutionPhotoId) {
      batch.delete(
        doc(db, 'controllers', uid, 'siteRemarkPhotos', remark.resolutionPhotoId)
      );
    }
    try {
      await batch.commit();
      if (remark.createdPhotoId) {
        deleteCachedRemarkPhoto(uid, remark.createdPhotoId);
        void deleteLocalRemarkPhoto(uid, remark.createdPhotoId);
      }
      if (remark.resolutionPhotoId) {
        deleteCachedRemarkPhoto(uid, remark.resolutionPhotoId);
        void deleteLocalRemarkPhoto(uid, remark.resolutionPhotoId);
      }
      showNotice('Remarque supprimée.');
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.DELETE,
        `controllers/${uid}/siteRemarks/${remark.id}`
      );
    }
  };

  const handleSaveConductorGrant = async (input: {
    projectId: string;
    conductorEmail: string;
    conductorName: string;
    allowRemarks: boolean;
    allowJdt: boolean;
    jdtRole?: 'none' | 'co-redacteur' | 'controleur';
    enabled: boolean;
    expiresDate: string;
  }) => {
    const proj = projects.find((p) => p.id === input.projectId);
    if (!proj) throw new Error('Chantier introuvable.');
    const emailLower = normalizeEmailLower(input.conductorEmail);
    const grantId = buildConductorGrantDocId(uid, proj.id, emailLower);
    const [y, m, d] = input.expiresDate.split('-').map(Number);
    const expiresAt = Timestamp.fromDate(new Date(y, (m || 1) - 1, d || 1, 23, 59, 59));

    const accessRef = doc(
      db,
      'controllers',
      uid,
      'projects',
      proj.id,
      'conductorAccess',
      emailLower
    );
    const dirRef = doc(db, 'conductorDirectory', grantId);
    const existingAccess = await getDoc(accessRef);
    const existingDir = await getDoc(dirRef);

    const normalizedJdtRole: 'none' | 'co-redacteur' | 'controleur' = !input.allowJdt
      ? 'none'
      : input.jdtRole === 'co-redacteur'
      ? 'co-redacteur'
      : 'controleur';

    const commonFields = {
      projectCode: sliceCodepoints(proj.code, 64),
      projectName: sliceCodepoints(proj.name, 180),
      controllerName: sliceCodepoints(controller.displayName, 120),
      conductorName: sliceCodepoints(input.conductorName, 120),
      allowRemarks: Boolean(input.allowRemarks),
      allowJdt: normalizedJdtRole !== 'none',
      jdtRole: normalizedJdtRole,
      enabled: Boolean(input.enabled),
      expiresAt,
      updatedAt: serverTimestamp(),
    };

    const batch = writeBatch(db);
    if (existingAccess.exists()) {
      batch.update(accessRef, commonFields);
    } else {
      batch.set(accessRef, {
        ownerUid: uid,
        projectId: proj.id,
        conductorEmail: emailLower,
        ...commonFields,
        createdAt: serverTimestamp(),
      });
    }
    if (existingDir.exists()) {
      batch.update(dirRef, commonFields);
    } else {
      batch.set(dirRef, {
        ownerUid: uid,
        projectId: proj.id,
        conductorEmail: emailLower,
        ...commonFields,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
    showNotice(`Accès temporaire accordé à ${emailLower}.`);
  };

  const handleToggleConductorGrantEnabled = async (
    grant: ConductorGrant,
    enabled: boolean
  ) => {
    if (grant.enabled === enabled) return;
    const emailLower = normalizeEmailLower(grant.conductorEmail);
    const accessRef = doc(
      db,
      'controllers',
      uid,
      'projects',
      grant.projectId,
      'conductorAccess',
      emailLower
    );
    const dirRef = doc(db, 'conductorDirectory', grant.id);
    const batch = writeBatch(db);
    batch.update(accessRef, { enabled, updatedAt: serverTimestamp() });
    batch.update(dirRef, { enabled, updatedAt: serverTimestamp() });
    try {
      await batch.commit();
      showNotice(enabled ? 'Accès réactivé.' : 'Accès suspendu.');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `conductorDirectory/${grant.id}`);
    }
  };

  const handleUpdateConductorGrantExpiry = async (
    grant: ConductorGrant,
    expiresDate: string
  ) => {
    const prevDt = grant.expiresAtMs ? new Date(grant.expiresAtMs) : null;
    const prevIso = prevDt
      ? `${prevDt.getFullYear()}-${String(prevDt.getMonth() + 1).padStart(2, '0')}-${String(
          prevDt.getDate()
        ).padStart(2, '0')}`
      : '';
    if (prevIso === expiresDate) return;
    const [y, m, d] = expiresDate.split('-').map(Number);
    const expiresAt = Timestamp.fromDate(new Date(y, (m || 1) - 1, d || 1, 23, 59, 59));
    const emailLower = normalizeEmailLower(grant.conductorEmail);
    const accessRef = doc(
      db,
      'controllers',
      uid,
      'projects',
      grant.projectId,
      'conductorAccess',
      emailLower
    );
    const dirRef = doc(db, 'conductorDirectory', grant.id);
    const batch = writeBatch(db);
    batch.update(accessRef, { expiresAt, updatedAt: serverTimestamp() });
    batch.update(dirRef, { expiresAt, updatedAt: serverTimestamp() });
    try {
      await batch.commit();
      showNotice('Date de validité mise à jour.');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `conductorDirectory/${grant.id}`);
    }
  };

  const handleDeleteConductorGrant = async (grant: ConductorGrant) => {
    const emailLower = normalizeEmailLower(grant.conductorEmail);
    const accessRef = doc(
      db,
      'controllers',
      uid,
      'projects',
      grant.projectId,
      'conductorAccess',
      emailLower
    );
    const dirRef = doc(db, 'conductorDirectory', grant.id);
    const batch = writeBatch(db);
    batch.delete(accessRef);
    batch.delete(dirRef);
    try {
      await batch.commit();
      showNotice('Accès conducteur révoqué.');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `conductorDirectory/${grant.id}`);
    }
  };

  const activeProject =
    selectedProjectId === 'all'
      ? null
      : projects.find((p) => p.id === selectedProjectId) ?? null;

  const archivedProjectIds = pcDossiers
    .filter((d) => d.jdtStatus === 'archived')
    .map((d) => d.projectId);

  const getLiveAppInfo = (id: 'jtd' | 'inasep' | 'sitesnap') => {
    if (id === 'jtd') {
      return { title: 'JDT', url: controller.jtdUrl || PERMANENT_URLS.jtd };
    }
    if (id === 'inasep') {
      return {
        title: 'Project-Controler — INASEP',
        url: controller.inasepUrl || PERMANENT_URLS.inasep,
      };
    }
    return {
      title: 'Appli-Photo',
      url: controller.sitesnapUrl || PERMANENT_URLS.sitesnap,
    };
  };

  return (
    <>
      <div id="boc-app-shell" className="min-h-screen flex bg-[#f1f5fb] text-slate-900">
        <Sidebar
          activeTab={activeTab}
          activeLiveAppId={liveAppId}
          onOpenLiveApp={(id) => {
            if (!allowedApps[id]) return;
            setLiveAppId(id);
          }}
          onSelectTab={(tab) => {
            setLiveAppId(null);
            setPcFocusProjectId(null);
            if (tab === 'project-controler') {
              setSelectedProjectId('all');
              setPcViewMode('cards');
            } else if (tab === 'jdt') {
              setSelectedProjectId('all');
              setJdtViewMode('cards');
            }
            setActiveTab(tab);
          }}
          projects={projects}
          selectedProjectId={selectedProjectId}
          onSelectProject={setSelectedProjectId}
          onExportBackup={() => void localBackup.saveNow()}
          localBackupFolderName={localBackup.metadata?.folderName ?? null}
          localBackupNeedsReactivation={Boolean(
            localBackup.metadata && localBackup.permission === 'prompt'
          )}
          onReactivateLocalBackup={() => void localBackup.reactivateFolder()}
          onSignOut={handleSignOut}
          controller={effectiveController}
          allowedApps={allowedApps}
          allowedAppsCount={allowedAppsCount}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />

        <div className="flex-1 min-w-0 flex flex-col">
          <header className="h-16 bg-white/90 backdrop-blur-md border-b border-slate-200/90 px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-6 sticky top-0 z-30">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Ouvrir la navigation"
                className="lg:hidden p-2 -ml-1 rounded-xl text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-2 text-sm min-w-0 truncate">
                <button
                  type="button"
                  onClick={() => {
                    setLiveAppId(null);
                    setActiveTab('overview');
                  }}
                  title="Retour à l'accueil B.O.C"
                  className="inline-flex items-center gap-1.5 font-medium text-slate-600 hover:text-blue-700 transition-colors whitespace-nowrap cursor-pointer rounded-lg px-1.5 py-1 -ml-1.5 hover:bg-slate-100"
                >
                  <span className="lg:hidden w-5 h-5 rounded-md overflow-hidden bg-[#0A4AB2] shrink-0 inline-block">
                    <img
                      src="src/assets/images/boc_travaux_emblem_v3_1798018384356.jpg"
                      alt="Logo B.O.C"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </span>
                  {activeProject && (
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: activeProject.color }}
                      aria-hidden="true"
                    />
                  )}
                  <span>{activeProject ? activeProject.code : 'B.O.C'}</span>
                </button>
                <span aria-hidden="true" className="text-slate-300">
                  /
                </span>
                <span className="font-semibold text-slate-900 truncate">
                  {liveAppId
                    ? getLiveAppInfo(liveAppId).title
                    : TAB_LABELS[activeTab]}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              {notice && (
                <span
                  title={notice}
                  className={`hidden md:inline max-w-md truncate text-xs font-semibold whitespace-nowrap ${
                    /^(Erreur|Import partiel|Fichier JSON|Format JSON)/i.test(notice)
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                  }`}
                >
                  {notice}
                </span>
              )}
              <PWAInstallButton compact />
              <button
                type="button"
                onClick={() => {
                  setLiveAppId(null);
                  setActiveTab(
                    activeTab === 'connector' ? 'overview' : 'connector'
                  );
                }}
                className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:border-slate-300 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
              >
                <Settings className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                <span className="hidden sm:inline">
                  {activeTab === 'connector' ? 'Retour Accueil' : 'Paramètres'}
                </span>
                <span className="sm:hidden">
                  {activeTab === 'connector' ? 'Accueil' : 'Paramètres'}
                </span>
              </button>
            </div>
          </header>

          <main
            className={
              liveAppId
                ? 'flex-1 min-w-0'
                : 'flex-1 px-3.5 sm:px-6 lg:px-8 pt-5 sm:py-6 pb-24 lg:pb-8 max-w-[1440px] w-full mx-auto'
            }
          >
            {notice && !liveAppId && (
              <div
                className={`md:hidden mb-4 rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                  /^(Erreur|Import partiel|Fichier JSON|Format JSON)/i.test(notice)
                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                }`}
              >
                {notice}
              </div>
            )}
            {liveAppId ? (
              <LiveAppEmbedView
                appId={liveAppId}
                title={getLiveAppInfo(liveAppId).title}
                url={getLiveAppInfo(liveAppId).url}
                iframeRef={liveAppId === 'inasep' ? liveIframeRef : undefined}
                allowedApps={allowedApps}
                onBackHome={() => {
                  setLiveAppId(null);
                  setActiveTab('overview');
                }}
                onSwitchApp={(nextId) => {
                  if (!allowedApps[nextId]) {
                    showNotice(
                      'Cette application n’est pas autorisée pour votre compte.'
                    );
                    return;
                  }
                  if (nextId === 'jtd') {
                    setLiveAppId(null);
                    setSelectedProjectId('all');
                    setJdtViewMode('cards');
                    setActiveTab('jdt');
                  } else if (nextId === 'inasep') {
                    setLiveAppId(null);
                    setSelectedProjectId('all');
                    setPcFocusProjectId(null);
                    setPcViewMode('cards');
                    setPcInitialSubTab('delais');
                    setActiveTab('project-controler');
                  } else {
                    setLiveAppId(nextId);
                  }
                }}
              />
            ) : (
              <>
                {activeTab === 'overview' && (
                  <OverviewView
                    controller={effectiveController}
                    projects={projects}
                    selectedProjectId={selectedProjectId}
                    todos={filterByProject(todos)}
                    calendarEntries={filterByProject(calendarEntries)}
                    notebooks={filterByProject(notebooks)}
                    siteRemarks={filterByProject(siteRemarks)}
                    allowedApps={allowedApps}
                    onOpenRemarquesForProject={(projId) => {
                      setLiveAppId(null);
                      setSelectedProjectId(projId);
                      setActiveTab('remarques');
                    }}
                    onNavigate={(tab) => {
                      setLiveAppId(null);
                      setPcFocusProjectId(null);
                      if (tab === 'project-controler') {
                        setSelectedProjectId('all');
                        setPcViewMode('cards');
                        setPcInitialSubTab('delais');
                      } else if (tab === 'jdt') {
                        setSelectedProjectId('all');
                        setJdtViewMode('cards');
                      }
                      setActiveTab(tab);
                    }}
                    onOpenProjectDossier={(projId) => {
                      setLiveAppId(null);
                      setSelectedProjectId(projId);
                      setPcFocusProjectId(projId);
                      setPcInitialSubTab('delais');
                      setPcViewMode('gestion');
                      setActiveTab('project-controler');
                    }}
                    onOpenLiveApp={(appId) => {
                      if (!allowedApps[appId]) {
                        showNotice(
                          'Cette application n’est pas autorisée pour votre compte.'
                        );
                        return;
                      }
                      if (appId === 'jtd') {
                        setLiveAppId(null);
                        setSelectedProjectId('all');
                        setJdtViewMode('cards');
                        setActiveTab('jdt');
                      } else if (appId === 'inasep') {
                        setLiveAppId(null);
                        setSelectedProjectId('all');
                        setPcViewMode('cards');
                        setPcInitialSubTab('delais');
                        setActiveTab('project-controler');
                      } else {
                        setLiveAppId(appId);
                      }
                    }}
                    onChangeProjectColor={handleChangeProjectColor}
                    onUpsertProject={handleUpsertProject}
                    onDeleteProject={handleDeleteProject}
                    onImportProjectControlerFile={async (files) => {
                      await handleImportProjectControlerFile(files);
                    }}
                  />
                )}

                {activeTab === 'jdt' && allowedApps.jtd && (
                  <JdtWorkspaceView
                    projects={projects}
                    selectedProjectId={selectedProjectId}
                    viewMode={jdtViewMode}
                    onChangeViewMode={setJdtViewMode}
                    onSelectProject={setSelectedProjectId}
                    jdtEntries={jdtEntries}
                    pcDossiers={pcDossiers}
                    pcBudgetLines={pcBudgetLines}
                    pcDelayEvents={pcDelayEvents}
                    controllerName={controller.displayName}
                    controllerEmail={controller.email}
                    allowProjectControler={allowedApps.inasep}
                    onCreateJdt={handleCreateJdt}
                    onUpdateJdt={handleUpdateJdt}
                    onDeleteJdt={handleDeleteJdt}
                    onUpsertProject={handleUpsertProject}
                    onSaveDossierMeta={handleSaveDossierMeta}
                    onDeleteProject={handleDeleteProject}
                    onImportProjectControlerFile={handleImportProjectControlerFile}
                    onOpenProjectControlerDelay={(projId) => {
                      setSelectedProjectId(projId);
                      setPcFocusProjectId(projId);
                      setPcInitialSubTab('delais');
                      setPcViewMode('gestion');
                      setLiveAppId(null);
                      setActiveTab('project-controler');
                    }}
                    onOpenConductorAccess={(projId) => {
                      setJdtConductorModalProjectId(
                        projId || (selectedProjectId !== 'all' ? selectedProjectId : '')
                      );
                      setJdtConductorModalOpen(true);
                    }}
                  />
                )}

                {activeTab === 'remarques' && allowedApps.remarques && (
                  <RemarksWorkspaceView
                    role="controleur"
                    actorName={controller.displayName}
                    actorEmail={controller.email}
                    ownerUid={controller.uid}
                    initialPhotoSyncCode={photoSyncCode}
                    onClearPhotoSyncCode={() => setPhotoSyncCode('')}
                    onPhotoSynced={(targetOwnerUid, photoId, dataUrl) =>
                      setCachedRemarkPhoto(targetOwnerUid, photoId, dataUrl)
                    }
                    projects={projects}
                    selectedProjectId={selectedProjectId}
                    onSelectProject={setSelectedProjectId}
                    remarks={siteRemarks}
                    onLoadPhoto={handleLoadRemarkPhoto}
                    onCreateRemark={handleCreateSiteRemark}
                    onLiftRemark={handleLiftSiteRemark}
                    onUpdateRemark={handleUpdateSiteRemark}
                    onValidateChain={handleValidateRemarkChain}
                    onDeleteRemark={handleDeleteSiteRemark}
                    onUpsertProject={handleUpsertProject}
                    conductorGrants={conductorGrants}
                    archivedProjectIds={archivedProjectIds}
                    onSaveConductorGrant={handleSaveConductorGrant}
                    onUpdateConductorGrantExpiry={handleUpdateConductorGrantExpiry}
                    onToggleConductorGrantEnabled={handleToggleConductorGrantEnabled}
                    onDeleteConductorGrant={handleDeleteConductorGrant}
                    canGrantRemarks={allowedApps.remarques}
                    canGrantJdt={allowedApps.jtd}
                    pcTroncons={pcTroncons}
                    pcCarnetStates={pcCarnetStates}
                    onSaveCheckCvState={handleSaveCheckCvState}
                    onSaveCheckCvStatesBatch={handleSaveCheckCvStatesBatch}
                    onDeleteCheckCvState={handleDeleteCheckCvState}
                  />
                )}

                {activeTab === 'project-controler' && allowedApps.inasep && (
                  <ProjectControlerWorkspaceView
                    projects={projects}
                    selectedProjectId={selectedProjectId}
                    viewMode={pcViewMode}
                    onChangeViewMode={(mode) => {
                      if (mode === 'cards') setPcFocusProjectId(null);
                      setPcViewMode(mode);
                    }}
                    initialSubTab={pcInitialSubTab}
                    initialFocusProjectId={pcFocusProjectId}
                    onClearFocusProject={() => setPcFocusProjectId(null)}
                    pcDossiers={pcDossiers}
                    pcBudgetLines={pcBudgetLines}
                    pcTroncons={pcTroncons}
                    pcCarnetStates={pcCarnetStates}
                    pcMeasurements={pcMeasurements}
                    pcEaStatements={pcEaStatements}
                    pcDelayEvents={pcDelayEvents}
                    jdtEntries={jdtEntries}
                    controllerName={controller.displayName}
                    controllerUid={controller.uid}
                    allowJdt={allowedApps.jtd}
                    allowRemarques={allowedApps.remarques}
                    siteRemarks={siteRemarks}
                    onLoadRemarkPhoto={handleLoadRemarkPhoto}
                    conductorGrants={conductorGrants}
                    remarksCountByProject={siteRemarks.reduce<Record<string, number>>(
                      (acc, r) => {
                        if (r.status !== 'cloturee') {
                          acc[r.projectId] = (acc[r.projectId] || 0) + 1;
                        }
                        return acc;
                      },
                      {}
                    )}
                    onSelectProject={(projId) => {
                      setPcFocusProjectId(null);
                      setSelectedProjectId(projId);
                    }}
                    onUpsertProject={handleUpsertProject}
                    onSaveDossierMeta={handleSaveDossierMeta}
                    onUpsertBudgetLine={handleUpsertBudgetLine}
                    onReplaceProjectBudgetLines={handleReplaceProjectBudgetLines}
                    onDeleteBudgetLine={handleDeleteBudgetLine}
                    onUpsertTroncon={handleUpsertTroncon}
                    onDeleteTroncon={handleDeleteTroncon}
                    onReplaceProjectTroncons={handleReplaceProjectTroncons}
                    onUpsertCarnetStates={async (projectId, states) => {
                      await handleUpsertCarnetStates(projectId, states);
                    }}
                    onDeleteCarnetStates={async (ids) => {
                      await handleDeleteCarnetStates(ids);
                    }}
                    onUpsertMeasurement={handleUpsertMeasurement}
                    onDeleteMeasurement={handleDeleteMeasurement}
                    onUpsertEaStatement={handleUpsertEaStatement}
                    onDeleteEaStatement={handleDeleteEaStatement}
                    onUpsertDelayEvent={handleUpsertDelayEvent}
                    onDeleteDelayEvent={handleDeleteDelayEvent}
                    onReplaceProjectDelayEvents={handleReplaceProjectDelayEvents}
                    onImportProjectControlerFile={handleImportProjectControlerFile}
                    onDeleteProject={handleDeleteProject}
                    onRestoreArchiveBundle={handleRestoreArchiveBundle}
                    onNotify={showNotice}
                    onOpenJdtForProject={(projId) => {
                      setSelectedProjectId(projId);
                      setJdtViewMode('project');
                      setLiveAppId(null);
                      setActiveTab('jdt');
                    }}
                    onOpenRemarquesForProject={(projId) => {
                      setSelectedProjectId(projId);
                      setLiveAppId(null);
                      setActiveTab('remarques');
                    }}
                  />
                )}

              {activeTab === 'planning' && allowedApps.planning && (
                <PlanningView
                  projects={
                    selectedProjectId === 'all'
                      ? projects
                      : projects.filter((p) => p.id === selectedProjectId)
                  }
                  onUpdateProjectDates={handleUpdateProjectDates}
                  onChangeProjectColor={handleChangeProjectColor}
                />
              )}

              {activeTab === 'todo' && allowedApps.todo && (
                <TodoView
                  projects={projects}
                  selectedProjectId={selectedProjectId}
                  todos={filterByProject(todos)}
                  onAddTodo={handleAddTodo}
                  onUpdateTodo={handleUpdateTodo}
                  onToggleDone={handleToggleTodoDone}
                  onDeleteTodo={handleDeleteTodo}
                />
              )}

              {activeTab === 'calendar' && allowedApps.calendar && (
                <CalendarView
                  projects={projects}
                  entries={filterByProject(calendarEntries)}
                  projectControlerUrl={
                    controller.inasepUrl || PERMANENT_URLS.inasep
                  }
                  calendarInviteEmails={controller.calendarInviteEmails}
                  controllerName={controller.displayName}
                  controllerEmail={controller.email}
                  onAddAnnotation={handleAddAnnotation}
                  onAddAnnotationSeries={handleAddAnnotationSeries}
                  onUpdateEntry={handleUpdateCalendarEntry}
                  onDeleteEntry={handleDeleteCalendarEntry}
                  onChangeProjectColor={handleChangeProjectColor}
                  onCreateManualProject={handleUpsertProject}
                  onImportProjectControlerFile={async (files) => {
                    await handleImportProjectControlerFile(files);
                  }}
                  onNotify={showNotice}
                  allowProjectControler={allowedApps.inasep}
                  onOpenProjectControlerDelay={(projId) => {
                    if (projId) {
                      setSelectedProjectId(projId);
                      setPcFocusProjectId(projId);
                      setPcViewMode('gestion');
                    } else {
                      setPcViewMode('cards');
                    }
                    setPcInitialSubTab('delais');
                    setLiveAppId(null);
                    setActiveTab('project-controler');
                  }}
                />
              )}

              {activeTab === 'notes' && allowedApps.notes && (
                <NotesView
                  projects={projects}
                  selectedProjectId={selectedProjectId}
                  notebooks={filterByProject(notebooks)}
                  onCreateNotebook={handleCreateNotebook}
                  onUpdateNotebook={handleUpdateNotebook}
                  onDeleteNotebook={handleDeleteNotebook}
                />
              )}

              {activeTab === 'connector' && (
                <AppsConnectorView
                  controller={effectiveController}
                  currentUserEmail={user.email || ''}
                  currentUserUid={user.uid}
                  isAdmin={isAdminUser}
                  allowedApps={allowedApps}
                  accessEntries={accessEntries}
                  onUpsertAccessEntry={handleUpsertAccessEntry}
                  onDeleteAccessEntry={handleDeleteAccessEntry}
                  onLockLinks={handleLockLinks}
                  onSaveCalendarInviteEmails={handleSaveCalendarInviteEmails}
                  onExportBackup={handleExportBackup}
                  onRestoreBackup={handleRestoreBackup}
                  projects={projects}
                  conductorGrants={conductorGrants}
                  archivedProjectIds={archivedProjectIds}
                  onSaveConductorGrant={handleSaveConductorGrant}
                  onUpdateConductorGrantExpiry={handleUpdateConductorGrantExpiry}
                  onToggleConductorGrantEnabled={handleToggleConductorGrantEnabled}
                  onDeleteConductorGrant={handleDeleteConductorGrant}
                  localBackup={{
                    supported: localBackup.supported,
                    inEmbeddedFrame: localBackup.inEmbeddedFrame,
                    metadata: localBackup.metadata,
                    settings: localBackup.settings,
                    permission: localBackup.permission,
                    saving: localBackup.saving,
                    error: localBackup.error,
                    onChooseFolder: localBackup.chooseFolder,
                    onReactivateFolder: localBackup.reactivateFolder,
                    onSaveNow: localBackup.saveNow,
                    onRemoveFolder: localBackup.removeFolder,
                    onUpdateSettings: localBackup.updateSettings,
                  }}
                />
              )}

              <ConductorAccessModal
                open={jdtConductorModalOpen}
                onClose={() => setJdtConductorModalOpen(false)}
                projects={projects}
                initialProjectId={jdtConductorModalProjectId}
                archivedProjectIds={archivedProjectIds}
                grants={conductorGrants}
                canGrantRemarks={allowedApps.remarques}
                canGrantJdt={allowedApps.jtd}
                onSaveGrant={handleSaveConductorGrant}
                onUpdateGrantExpiry={handleUpdateConductorGrantExpiry}
                onToggleGrantEnabled={handleToggleConductorGrantEnabled}
                onDeleteGrant={handleDeleteConductorGrant}
                senderName={controller?.displayName}
                senderEmail={user.email || controller?.email}
              />
            </>
          )}
        </main>

        {!liveAppId && (
          <nav
            aria-label="Navigation mobile"
            className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200/90 px-1.5 pt-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))] flex items-stretch justify-around gap-1 shadow-[0_-4px_16px_rgba(15,23,42,0.06)]"
          >
            {(
              [
                { id: 'overview', label: 'Accueil', icon: LayoutGrid, show: true },
                { id: 'jdt', label: 'JDT', icon: ClipboardList, show: allowedApps.jtd },
                {
                  id: 'project-controler',
                  label: 'Chantiers',
                  icon: FolderKanban,
                  show: allowedApps.inasep,
                },
                { id: 'calendar', label: 'Calendrier', icon: Calendar, show: allowedApps.calendar },
                { id: 'planning', label: 'Planning', icon: GanttChartSquare, show: allowedApps.planning },
              ] as const
            )
              .filter((item) => item.show)
              .map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setLiveAppId(null);
                      if (item.id === 'project-controler') {
                        setSelectedProjectId('all');
                        setPcViewMode('cards');
                      } else if (item.id === 'jdt') {
                        setSelectedProjectId('all');
                        setJdtViewMode('cards');
                      }
                      setActiveTab(item.id);
                    }}
                    className={`flex-1 flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[11px] font-semibold transition-all ${
                      isActive
                        ? 'text-blue-700 bg-blue-50/90 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate max-w-full px-0.5">{item.label}</span>
                  </button>
                );
              })}
          </nav>
        )}

        <OfflineIndicator />
      </div>
    </div>
    <div id="jdtPrintRoot" />
    </>
  );
}
