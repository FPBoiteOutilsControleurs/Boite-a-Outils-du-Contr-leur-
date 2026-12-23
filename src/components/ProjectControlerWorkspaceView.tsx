import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpen,
  Building2,
  Calculator,
  Calendar,
  CalendarPlus,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Clock,
  CloudRain,
  Copy,
  Download,
  Edit3,
  Eraser,
  Eye,
  EyeOff,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  FolderOpen,
  HardDrive,
  Info,
  Layers,
  Link2,
  Lock,
  MessageSquare,
  MessageSquareWarning,
  PauseCircle,
  Plus,
  Printer,
  Redo2,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  TrendingUp,
  Undo2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import { PROJECT_COLOR_PALETTE } from '../data/initialData';
import {
  JdtEntry,
  PcBudgetLine,
  PcCarnetState,
  PcDelayEvent,
  PcDelayUnit,
  PcDossierMeta,
  PcEaDetailItem,
  PcEaStatement,
  ConductorGrant,
  PcMeasurement,
  PcTroncon,
  Project,
  SiteRemark,
} from '../types';
import {
  buildCarnetStatesFromPcV2,
  buildCumulConcordanceRows,
  buildInasepDelaySheetHtml,
  buildPcProjectV2FromFirestore,
  calcLtAuto,
  calcMt,
  calcTotalAvenants,
  calcTotalBudget3P,
  calcTronconMetrics,
  checkUnitType,
  computeDelaySheetTable,
  defaultLayerThickness,
  defaultLayerWidth,
  DEMOLITION_LAYERS,
  evalMathExpr,
  fmtFr,
  formatIsoYmd,
  generateCarnetLines,
  getAllPostes,
  getDemolPostes,
  getLegalAndWalloonHolidaysForYear,
  getMonthObservationLines,
  getNextEaNumber,
  getVoiriePostes,
  isCvOrDo,
  mapPcTronconV2ToFirestore,
  mkManualKey,
  MOIS_FR,
  normalizePcTroncon,
  normSearch,
  parseExcel3PBuffer,
  PcCarnetManualLine,
  PcCarnetRow,
  PcLayerConfig,
  PcLayerExtra,
  PcPosteItem,
  PcProjectV2,
  PcTronconV2,
  printHtmlIframe,
  TYPES_TERRES_D9000,
  VOIRIE_LAYERS,
} from '../utils/pcEngine';
import {
  EaSyntheseGroup,
  exportCarnetExcel,
  exportCumulConcordanceExcel,
  exportDossierCompletExcel,
  exportEaEnCoursExcel,
  exportEaValidesExcel,
  exportEncodageTronconsExcel,
  exportFeuilleDelaisExcel,
} from '../utils/pcExcelExport';
import {
  analyserRapprochement3PMR,
  lierMetreRecapAuMarche3P,
  MetreRecapPoste,
  parseMetreRecapPdf,
} from '../utils/metreRecapParser';
import {
  BocArchiveBundleV2,
  BocStorageReport,
  downloadBlobFile as downloadRawBlob,
  formatBytesFr,
  getBocStorageReport,
  parseProjectArchivePayload,
} from '../utils/pcArchiveExport';
import { getWalloonHolidayByDate } from '../utils/walloonHolidays';
import { QualiroutesModal } from './pc/QualiroutesModal';
import { RapprochementMrModal } from './pc/RapprochementMrModal';
import { InspectionCetModal } from './pc/InspectionCetModal';
import { CvPreEncodeModal } from './pc/CvPreEncodeModal';
import { ConfigVoirieDemolModal } from './pc/ConfigVoirieDemolModal';
import { CloseArchiveModal } from './pc/CloseArchiveModal';
import { ArchiveViewerModal } from './pc/ArchiveViewerModal';
import {
  extractJsonFileVersionIso,
  formatJsonVersionDate,
  recordJsonVersion,
  useJsonVersionStore,
} from '../utils/jsonVersionTracker';

export type PcWorkspaceSubTab = 'delais' | 'bordereau' | 'mesurage' | 'ea' | 'infos';
export type PcWorkspaceMode = 'cards' | 'gestion';

interface ProjectControlerWorkspaceViewProps {
  projects: Project[];
  selectedProjectId: string;
  viewMode: PcWorkspaceMode;
  onChangeViewMode: (mode: PcWorkspaceMode) => void;
  initialSubTab?: PcWorkspaceSubTab;
  initialFocusProjectId?: string | null;
  onClearFocusProject?: () => void;
  pcDossiers: PcDossierMeta[];
  pcBudgetLines: PcBudgetLine[];
  pcTroncons: PcTroncon[];
  pcCarnetStates: PcCarnetState[];
  pcMeasurements: PcMeasurement[];
  pcEaStatements: PcEaStatement[];
  pcDelayEvents: PcDelayEvent[];
  jdtEntries: JdtEntry[];
  controllerName?: string;
  controllerUid?: string;
  allowJdt?: boolean;
  allowRemarques?: boolean;
  remarksCountByProject?: Record<string, number>;
  siteRemarks?: SiteRemark[];
  onLoadRemarkPhoto?: (ownerUid: string, photoId: string) => Promise<string | null>;
  conductorGrants?: ConductorGrant[];
  onSelectProject: (projectId: string) => void;
  onUpsertProject: (
    project: Omit<Project, 'id'> & { id?: string },
    options?: { silent?: boolean }
  ) => Promise<string | null | void>;
  onSaveDossierMeta: (
    projectId: string,
    meta: Omit<PcDossierMeta, 'id' | 'projectId'>,
    options?: { silent?: boolean; skipCascade?: boolean }
  ) => Promise<void>;
  onUpsertBudgetLine: (
    line: Omit<PcBudgetLine, 'id'> & { id?: string }
  ) => Promise<void>;
  onReplaceProjectBudgetLines: (
    projectId: string,
    lines: PcBudgetLine[]
  ) => Promise<void>;
  onDeleteBudgetLine: (id: string, projectId: string) => Promise<void>;
  onUpsertTroncon: (
    troncon: Omit<PcTroncon, 'id'> & { id?: string }
  ) => Promise<void>;
  onDeleteTroncon: (id: string) => Promise<void>;
  onReplaceProjectTroncons: (
    projectId: string,
    troncons: PcTroncon[]
  ) => Promise<number | void>;
  onUpsertCarnetStates: (
    projectId: string,
    states: PcCarnetState[]
  ) => Promise<void>;
  onDeleteCarnetStates: (ids: string[]) => Promise<void>;
  onUpsertMeasurement: (
    meas: Omit<PcMeasurement, 'id'> & { id?: string }
  ) => Promise<void>;
  onDeleteMeasurement: (id: string) => Promise<void>;
  onUpsertEaStatement: (
    ea: Omit<PcEaStatement, 'id'> & { id?: string }
  ) => Promise<void>;
  onDeleteEaStatement: (id: string, projectId: string) => Promise<void>;
  onUpsertDelayEvent: (
    ev: Omit<PcDelayEvent, 'id'> & { id?: string }
  ) => Promise<void>;
  onDeleteDelayEvent: (id: string, projectId: string) => Promise<void>;
  onReplaceProjectDelayEvents?: (
    projectId: string,
    events: PcDelayEvent[]
  ) => Promise<void>;
  onImportProjectControlerFile: (files: File | FileList | File[]) => Promise<string | null | void>;
  onDeleteProject?: (projectId: string) => Promise<void>;
  onRestoreArchiveBundle?: (bundle: BocArchiveBundleV2) => Promise<string | null>;
  onNotify?: (message: string) => void;
  onOpenJdtForProject?: (projectId: string) => void;
  onOpenRemarquesForProject?: (projectId: string) => void;
}

type PcTabNum = 1 | 2 | 3 | 4 | 5 | 6 | 7;
type PersistKind = 'meta' | 'budget' | 'troncons' | 'carnet' | 'delais' | 'all';

const TAB_DEFS: Array<{
  id: PcTabNum;
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
  defaultOrientation: 'portrait' | 'landscape';
}> = [
  { id: 1, label: '1. Global & Bordereau', shortLabel: '1. Global', icon: FileSpreadsheet, defaultOrientation: 'portrait' },
  { id: 2, label: '2. Encodage Tronçons', shortLabel: '2. Tronçons', icon: Layers, defaultOrientation: 'landscape' },
  { id: 3, label: '3. Carnet de Mesurage', shortLabel: '3. Carnet', icon: ClipboardList, defaultOrientation: 'landscape' },
  { id: 4, label: '4. EA en Cours', shortLabel: '4. EA en cours', icon: Calculator, defaultOrientation: 'landscape' },
  { id: 5, label: '5. EA Validés', shortLabel: '5. EA validés', icon: ClipboardCheck, defaultOrientation: 'landscape' },
  { id: 6, label: '6. Cumul & Concordance', shortLabel: '6. Cumul', icon: TrendingUp, defaultOrientation: 'landscape' },
  { id: 7, label: '7. Délais', shortLabel: '7. Délais', icon: Calendar, defaultOrientation: 'portrait' },
];

const mapSubTabToNum = (sub?: PcWorkspaceSubTab): PcTabNum => {
  switch (sub) {
    case 'bordereau':
    case 'infos':
      return 1;
    case 'mesurage':
      return 3;
    case 'ea':
      return 4;
    case 'delais':
    default:
      return 7;
  }
};

const todayIso = () => formatIsoYmd(new Date());

const fmtEur = (v: number) => `${fmtFr(v, 2)} €`;

const downloadTextFile = (content: string, filename: string, mime = 'application/json') => {
  downloadRawBlob(new Blob([content], { type: mime }), filename);
};

const normalizeMilieuCode = (val: string | undefined | null): string => {
  const raw = (val || '').trim();
  const low = raw.toLowerCase();
  if (low === 'tn' || low.includes('naturel')) return 'TN';
  if (low === 've' || low.includes('enrob') || low.includes('hydro')) return 'VE';
  if (low === 'vc' || low === 'voirie' || low.includes('empierrement') || low.includes('courante')) return 'VC';
  return raw || 'VC';
};

const createEmptyTronconForm = (ref = 'L1', ord = 1): PcTronconV2 =>
  normalizePcTroncon(
    {
      ref,
      ordreEncodage: ord,
      de: '',
      a: '',
      long: 0,
      p_amo: 2.0,
      p_ava: 2.0,
      sf: 0.25,
      fond: 0.2,
      rev: 0.14,
      epExist: 0.15,
      natureTuyau: 'BA',
      dn: 300,
      diamExt: 380,
      milieu: 'VC',
      remblaiType: 'Terre chaulée',
      chauxPourcent: 2.5,
      d9000Type: 'Type II',
      fait: true,
      lt_force: null,
      insp_porter: false,
      insp_qte: null,
      cet_porter: false,
      cet_qte: null,
      rocheux: null,
      compact: null,
      remplacement: null,
      blindage: null,
      avecEnrobage: false,
      cvAmo: { dint: 1, h: 0 },
      cvAva: { dint: 1, h: 0 },
    },
    ord - 1
  );

const blurActiveInput = () => {
  if (typeof document === 'undefined') return;
  const el = document.activeElement as HTMLElement | null;
  if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) {
    el.blur();
  }
};

const carnetStatesEqual = (a: PcCarnetState, b: PcCarnetState): boolean =>
  a.stateType === b.stateType &&
  (a.key || '').trim().slice(0, 140) === (b.key || '').trim().slice(0, 140) &&
  (a.posteId || '').slice(0, 80) === (b.posteId || '').slice(0, 80) &&
  (a.libelle || '').slice(0, 300) === (b.libelle || '').slice(0, 300) &&
  (a.unite || '').slice(0, 24) === (b.unite || '').slice(0, 24) &&
  (a.formuleTxt || '').slice(0, 600) === (b.formuleTxt || '').slice(0, 600) &&
  Number(a.quantite || 0) === Number(b.quantite || 0) &&
  Number(a.qteSnapshot || 0) === Number(b.qteSnapshot || 0) &&
  Number(a.valNum || 0) === Number(b.valNum || 0) &&
  Number(a.valNum2 || 0) === Number(b.valNum2 || 0) &&
  (a.porteeA || '').slice(0, 32) === (b.porteeA || '').slice(0, 32) &&
  Boolean(a.coche) === Boolean(b.coche) &&
  Boolean(a.deverrouille) === Boolean(b.deverrouille) &&
  Boolean(a.ignored) === Boolean(b.ignored) &&
  (a.posteIdSnapshot || '').slice(0, 80) === (b.posteIdSnapshot || '').slice(0, 80) &&
  (a.annotation || '').slice(0, 500) === (b.annotation || '').slice(0, 500) &&
  (a.formuleSupplement || '').slice(0, 500) === (b.formuleSupplement || '').slice(0, 500) &&
  (a.textValue || '').slice(0, 1000) === (b.textValue || '').slice(0, 1000) &&
  (a.layerKey || '').slice(0, 60) === (b.layerKey || '').slice(0, 60) &&
  (a.lExpr || '').slice(0, 120) === (b.lExpr || '').slice(0, 120) &&
  (a.wExpr || '').slice(0, 120) === (b.wExpr || '').slice(0, 120) &&
  (a.eExpr || '').slice(0, 120) === (b.eExpr || '').slice(0, 120) &&
  Number(a.l || 0) === Number(b.l || 0) &&
  Number(a.w || 0) === Number(b.w || 0) &&
  Number(a.e || 0) === Number(b.e || 0) &&
  Math.max(0, Number(a.sortOrder || 0)) === Math.max(0, Number(b.sortOrder || 0));

export const ProjectControlerWorkspaceView: React.FC<ProjectControlerWorkspaceViewProps> = ({
  projects,
  selectedProjectId,
  viewMode,
  onChangeViewMode,
  initialSubTab = 'delais',
  initialFocusProjectId,
  onClearFocusProject,
  pcDossiers,
  pcBudgetLines,
  pcTroncons,
  pcCarnetStates,
  pcMeasurements,
  pcEaStatements,
  pcDelayEvents,
  jdtEntries,
  controllerName = '',
  controllerUid,
  allowJdt = true,
  allowRemarques = true,
  remarksCountByProject,
  siteRemarks = [],
  onLoadRemarkPhoto,
  conductorGrants = [],
  onSelectProject,
  onUpsertProject,
  onSaveDossierMeta,
  onReplaceProjectBudgetLines,
  onReplaceProjectTroncons,
  onUpsertCarnetStates,
  onDeleteCarnetStates,
  onUpsertEaStatement,
  onDeleteEaStatement,
  onUpsertDelayEvent,
  onDeleteDelayEvent,
  onReplaceProjectDelayEvents,
  onImportProjectControlerFile,
  onDeleteProject,
  onRestoreArchiveBundle,
  onNotify,
  onOpenJdtForProject,
  onOpenRemarquesForProject,
}) => {
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const excel3PInputRef = useRef<HTMLInputElement | null>(null);
  const mrPdfInputRef = useRef<HTMLInputElement | null>(null);
  const archiveReopenInputRef = useRef<HTMLInputElement | null>(null);
  const gestionJsonImportRef = useRef<HTMLInputElement | null>(null);
  const jsonVersions = useJsonVersionStore(controllerUid);

  const [cardsSearch, setCardsSearch] = useState('');
  const [showCreateProjectModal, setShowCreateProjectModal] = useState(false);
  const [newProjCode, setNewProjCode] = useState('');
  const [newProjName, setNewProjName] = useState('');
  const [newProjCommune, setNewProjCommune] = useState('');
  const [newProjEntrepreneur, setNewProjEntrepreneur] = useState('');
  const [newProjOs, setNewProjOs] = useState(todayIso());
  const [newProjDelai, setNewProjDelai] = useState(60);
  const [newProjUnite, setNewProjUnite] = useState<PcDelayUnit>('JO');
  const [newProjColor, setNewProjColor] = useState<string>(PROJECT_COLOR_PALETTE[0].hex);
  const [creatingProject, setCreatingProject] = useState(false);

  const [activeProjectId, setActiveProjectId] = useState<string>(() => {
    if (initialFocusProjectId && projects.some((p) => p.id === initialFocusProjectId)) {
      return initialFocusProjectId;
    }
    if (selectedProjectId !== 'all' && projects.some((p) => p.id === selectedProjectId)) {
      return selectedProjectId;
    }
    return projects[0]?.id || '';
  });

  const lastAppliedFocusRef = useRef<string | null>(initialFocusProjectId || null);
  const lastAppliedSelectedRef = useRef<string>(selectedProjectId);
  const pendingImportedIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (
      pendingImportedIdRef.current &&
      projects.some((p) => p.id === pendingImportedIdRef.current)
    ) {
      pendingImportedIdRef.current = null;
    }

    if (!initialFocusProjectId) {
      lastAppliedFocusRef.current = null;
    } else if (
      initialFocusProjectId !== lastAppliedFocusRef.current &&
      projects.some((p) => p.id === initialFocusProjectId)
    ) {
      lastAppliedFocusRef.current = initialFocusProjectId;
      lastAppliedSelectedRef.current = initialFocusProjectId;
      setActiveProjectId(initialFocusProjectId);
      return;
    }

    if (
      selectedProjectId !== 'all' &&
      selectedProjectId !== lastAppliedSelectedRef.current &&
      projects.some((p) => p.id === selectedProjectId)
    ) {
      lastAppliedSelectedRef.current = selectedProjectId;
      setActiveProjectId(selectedProjectId);
      return;
    }

    if (selectedProjectId === 'all') {
      lastAppliedSelectedRef.current = 'all';
    }

    if (
      !pendingImportedIdRef.current &&
      !projects.some((p) => p.id === activeProjectId) &&
      projects[0]
    ) {
      setActiveProjectId(projects[0].id);
    }
  }, [initialFocusProjectId, selectedProjectId, projects, activeProjectId]);

  const [activeTab, setActiveTab] = useState<PcTabNum>(() => mapSubTabToNum(initialSubTab));
  useEffect(() => {
    if (initialSubTab) setActiveTab(mapSubTabToNum(initialSubTab));
  }, [initialSubTab]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || projects[0] || null,
    [projects, activeProjectId]
  );

  const activeMeta = useMemo(
    () => pcDossiers.find((d) => d.projectId === activeProject?.id),
    [pcDossiers, activeProject]
  );

  const firestoreV2 = useMemo(() => {
    if (!activeProject) return null;
    return buildPcProjectV2FromFirestore({
      project: activeProject,
      meta: activeMeta,
      budgetLines: pcBudgetLines,
      troncons: pcTroncons,
      carnetStates: pcCarnetStates,
      eaStatements: pcEaStatements,
      delayEvents: pcDelayEvents,
      controllerName,
    });
  }, [
    activeProject,
    activeMeta,
    pcBudgetLines,
    pcTroncons,
    pcCarnetStates,
    pcEaStatements,
    pcDelayEvents,
    controllerName,
  ]);

  // Local optimistic state synced from Firestore, allowing zero-latency UI editing + Undo/Redo
  const [v2, setV2] = useState<PcProjectV2 | null>(firestoreV2);
  const v2Ref = useRef<PcProjectV2 | null>(v2);
  v2Ref.current = v2;
  const [undoStack, setUndoStack] = useState<PcProjectV2[]>([]);
  const undoStackRef = useRef<PcProjectV2[]>(undoStack);
  undoStackRef.current = undoStack;
  const [redoStack, setRedoStack] = useState<PcProjectV2[]>([]);
  const redoStackRef = useRef<PcProjectV2[]>(redoStack);
  redoStackRef.current = redoStack;

  const localDirtyUntilRef = useRef<number>(0);
  const dirtyUntilByProjRef = useRef<Map<string, number>>(new Map());
  const busyCountByProjRef = useRef<Map<string, number>>(new Map());
  const pendingTimersByProjRef = useRef<Map<string, Partial<Record<'meta' | 'carnet' | 'delais', number>>>>(new Map());
  const latestV2ByProjRef = useRef<Map<string, PcProjectV2>>(new Map());
  const knownCarnetStatesByProjRef = useRef<Map<string, Map<string, PcCarnetState>>>(new Map());
  const firestoreV2Ref = useRef<{ pid: string; v2: PcProjectV2 } | null>(null);
  firestoreV2Ref.current = firestoreV2 && activeProject ? { pid: activeProject.id, v2: firestoreV2 } : null;
  const hydrationRetryTimerRef = useRef<number | null>(null);

  const bumpProjBusy = (pid: string, delta: number) => {
    const next = Math.max(0, (busyCountByProjRef.current.get(pid) || 0) + delta);
    if (next === 0) busyCountByProjRef.current.delete(pid);
    else busyCountByProjRef.current.set(pid, next);
  };

  const clearPendingTimersForProject = (pid: string) => {
    const timers = pendingTimersByProjRef.current.get(pid);
    if (timers) {
      (['meta', 'carnet', 'delais'] as const).forEach((k) => {
        if (timers[k] !== undefined) {
          window.clearTimeout(timers[k]);
          delete timers[k];
          bumpProjBusy(pid, -1);
        }
      });
      pendingTimersByProjRef.current.delete(pid);
    }
    dirtyUntilByProjRef.current.delete(pid);
    knownCarnetStatesByProjRef.current.delete(pid);
    latestV2ByProjRef.current.delete(pid);
  };

  useEffect(() => {
    setUndoStack([]);
    setRedoStack([]);
    undoStackRef.current = [];
    redoStackRef.current = [];
    localDirtyUntilRef.current = 0;
  }, [activeProjectId]);

  useEffect(() => {
    if (hydrationRetryTimerRef.current !== null) {
      window.clearTimeout(hydrationRetryTimerRef.current);
      hydrationRetryTimerRef.current = null;
    }
    if (!firestoreV2 || !activeProject) {
      v2Ref.current = null;
      setV2(null);
      return;
    }
    const pid = activeProject.id;
    const now = Date.now();
    const projBusy = (busyCountByProjRef.current.get(pid) || 0) > 0;
    const projDirtyUntil = dirtyUntilByProjRef.current.get(pid) || 0;
    const blockedUntil = Math.max(projDirtyUntil, localDirtyUntilRef.current);
    if (projBusy || now < blockedUntil) {
      const waitMs = Math.max(250, blockedUntil - now + 60);
      const scheduleRetry = (delayMs: number) => {
        hydrationRetryTimerRef.current = window.setTimeout(() => {
          hydrationRetryTimerRef.current = null;
          const cur = firestoreV2Ref.current;
          const curPid = activeProjectRef.current?.id;
          if (!cur || !curPid || cur.pid !== curPid) return;
          const n = Date.now();
          const stillBusy = (busyCountByProjRef.current.get(curPid) || 0) > 0;
          const stillBlocked = Math.max(
            dirtyUntilByProjRef.current.get(curPid) || 0,
            localDirtyUntilRef.current
          );
          if (stillBusy || n < stillBlocked) {
            scheduleRetry(Math.max(300, stillBlocked - n + 80));
            return;
          }
          knownCarnetStatesByProjRef.current.delete(curPid);
          v2Ref.current = cur.v2;
          latestV2ByProjRef.current.set(curPid, cur.v2);
          setV2(cur.v2);
        }, delayMs);
      };
      scheduleRetry(waitMs);
      return;
    }
    knownCarnetStatesByProjRef.current.delete(pid);
    v2Ref.current = firestoreV2;
    latestV2ByProjRef.current.set(pid, firestoreV2);
    setV2(firestoreV2);
  }, [firestoreV2, activeProject?.id]);

  const projectsRef = useRef(projects);
  projectsRef.current = projects;
  const activeProjectRef = useRef(activeProject);
  activeProjectRef.current = activeProject;
  const pcDossiersRef = useRef(pcDossiers);
  pcDossiersRef.current = pcDossiers;
  const pcBudgetLinesRef = useRef(pcBudgetLines);
  pcBudgetLinesRef.current = pcBudgetLines;
  const pcCarnetStatesRef = useRef(pcCarnetStates);
  pcCarnetStatesRef.current = pcCarnetStates;
  const pcDelayEventsRef = useRef(pcDelayEvents);
  pcDelayEventsRef.current = pcDelayEvents;
  const pcEaStatementsRef = useRef(pcEaStatements);
  pcEaStatementsRef.current = pcEaStatements;
  const persistQueueRef = useRef<Promise<void>>(Promise.resolve());

  const persistV2Delta = useCallback(
    async (next: PcProjectV2, kind: PersistKind, pid: string) => {
      const curProject = projectsRef.current.find((p) => p.id === pid);
      const curMeta = pcDossiersRef.current.find((d) => d.projectId === pid);
      if (!curProject) return;

      const saveMeta = async (metaOpts?: { silent?: boolean; skipCascade?: boolean }) => {
        const nextName = (next.infosAdministratives.intitule || curProject.name).trim();
        const nextCode = (next.infosAdministratives.marche || curProject.code).trim();
        const nextCommune = (next.infosAdministratives.lieu || curProject.commune).trim();
        if (
          nextName !== curProject.name ||
          nextCode !== curProject.code ||
          nextCommune !== curProject.commune
        ) {
          await onUpsertProject(
            {
              ...curProject,
              name: nextName || curProject.name,
              code: nextCode || curProject.code,
              commune: nextCommune || curProject.commune,
            },
            { silent: true }
          );
        }
        await onSaveDossierMeta(
          pid,
          {
            entrepriseNom: next.infosAdministratives.entrepreneur || '',
            entrepriseAdresse: next.infosAdministratives.entrepriseAdresse || '',
            adresseChantier: next.infosAdministratives.adresseChantier || '',
            preposeSurveillance: next.infosAdministratives.controleur || '',
            horaireDebut: next.infosAdministratives.horaireDebut || '07:30',
            horaireFin: next.infosAdministratives.horaireFin || '16:00',
            osDate: next.delais.os || '',
            baseDelai: Number(next.delais.base) || 0,
            uniteDelai: next.delais.unite || 'JO',
            dateMes: next.delais.dateMes || '',
            tvaRate: curMeta?.tvaRate ?? 21,
            notesAdmin: next.infosAdministratives.notes || '',
            references: curMeta?.references || '',
            pseudo: next.pseudo || curMeta?.pseudo || '',
            mo: next.infosAdministratives.mo || 'I.N.A.S.E.P.',
            auteur: next.infosAdministratives.auteur || 'I.N.A.S.E.P.',
            controleur: next.infosAdministratives.controleur || '',
            jdtStatus: curMeta?.jdtStatus || 'active',
            standbySince: curMeta?.standbySince || '',
            closedAt: curMeta?.closedAt || '',
            mesDuree: Number(next.delais.mesDuree) || 0,
            mesUnite: next.delais.mesUnite || 'JO',
            finCalendrier: next.delais.finCalendrier || '',
            compteurTroncons: next.compteurTroncons || 0,
            ordreTroncons: next.ordreTroncons || 0,
            standbyPeriods: curMeta?.standbyPeriods || [],
          },
          metaOpts
        );
      };

      const syncLiveKpis = async () => {
        const latestProj = projectsRef.current.find((p) => p.id === pid);
        if (!latestProj) return;
        const allP = getAllPostes(next);
        const liveBudget =
          Math.round(allP.reduce((s, p) => s + calcMt(p.qte, p.pu), 0) * 100) / 100;
        const hasExplicitOpenEa = pcEaStatementsRef.current.some(
          (e) => e.projectId === pid && e.statut === 'en_cours'
        );
        let liveEa = latestProj.eaEnCoursEur;
        let liveEaCoche = latestProj.eaEnCoursCoche;
        if (!hasExplicitOpenEa) {
          const rows = generateCarnetLines(next);
          const qByPoste = new Map<string, { pu: number; qte: number }>();
          rows.forEach((r) => {
            if (!r.coche || r.porteeA || !r.posteId || !Number.isFinite(r.qEff) || r.qEff === 0) return;
            const p = allP.find((x) => x.id === r.posteId) || r.posteEff;
            if (!p) return;
            const acc = qByPoste.get(p.id) || { pu: p.pu, qte: 0 };
            acc.qte += r.qEff;
            qByPoste.set(p.id, acc);
          });
          let totalEa = 0;
          qByPoste.forEach((acc) => {
            const qRounded = Math.round(acc.qte * 1000) / 1000;
            totalEa += calcMt(qRounded, acc.pu);
          });
          liveEa = Math.round(totalEa * 100) / 100;
          liveEaCoche = liveEa > 0;
        }
        const nextBudget = allP.length > 0 ? liveBudget : latestProj.marcheTotalReviseEur;
        if (
          Math.abs(nextBudget - latestProj.marcheTotalReviseEur) > 0.005 ||
          Math.abs(liveEa - latestProj.eaEnCoursEur) > 0.005 ||
          liveEaCoche !== latestProj.eaEnCoursCoche
        ) {
          await onUpsertProject(
            {
              ...latestProj,
              marcheTotalReviseEur: nextBudget,
              eaEnCoursEur: liveEa,
              eaEnCoursCoche: liveEaCoche,
            },
            { silent: true }
          );
        }
      };

      const saveBudget = async () => {
        const existingLines = pcBudgetLinesRef.current.filter((l) => l.projectId === pid);
        const existingByPoste = new Map(existingLines.map((l) => [`${l.kind}::${l.poste}`, l]));
        const usedLineIds = new Set<string>();
        const claimLineId = (rawId: string, prefix: string): string => {
          const base =
            rawId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128) || prefix;
          let candidate = base;
          let suffix = 2;
          while (usedLineIds.has(candidate)) {
            candidate = `${base.slice(0, 118)}-${suffix}`.slice(0, 128);
            suffix += 1;
          }
          usedLineIds.add(candidate);
          return candidate;
        };
        const nextLines: PcBudgetLine[] = [];
        let order = 1;
        for (const p of next.marche3P) {
          const poste = String(p.id || '').trim().slice(0, 40) || `3P-${order}`;
          const libelle = String(p.desc || '').trim().slice(0, 300) || `Poste ${poste}`;
          const prev = existingByPoste.get(`3p::${poste}`);
          nextLines.push({
            id: claimLineId(
              prev?.id || `pcline-${pid}-3p-${poste.replace(/[^a-zA-Z0-9_-]/g, '')}-${order}`,
              'pcline'
            ),
            projectId: pid,
            kind: '3p',
            poste,
            libelle,
            unite: p.u || 'fft',
            qtePrevue: Number.isFinite(Number(p.qte)) ? Number(p.qte) : 0,
            pu: Number.isFinite(Number(p.pu)) ? Number(p.pu) : 0,
            qteRealisee: prev?.qteRealisee || 0,
            sortOrder: order++,
            ref: p.ref || '',
            code: p.code || '',
            remarques: p.remarques || '',
          });
        }
        for (const a of next.avenants) {
          const poste = String(a.id || '').trim().slice(0, 40) || `AV-${order}`;
          const libelle = String(a.desc || '').trim().slice(0, 300) || `Poste ${poste}`;
          const prev = existingByPoste.get(`avenant::${poste}`);
          nextLines.push({
            id: claimLineId(
              prev?.id || `pcline-${pid}-av-${poste.replace(/[^a-zA-Z0-9_-]/g, '')}-${order}`,
              'pcline'
            ),
            projectId: pid,
            kind: 'avenant',
            poste,
            libelle,
            unite: a.u || 'fft',
            qtePrevue: Number.isFinite(Number(a.qte)) ? Number(a.qte) : 0,
            pu: Number.isFinite(Number(a.pu)) ? Number(a.pu) : 0,
            qteRealisee: prev?.qteRealisee || 0,
            sortOrder: order++,
            ref: a.ref || '',
            code: a.code || '',
            remarques: a.remarques || '',
            avenantType: a.type || '',
          });
        }
        await onReplaceProjectBudgetLines(pid, nextLines);
        await syncLiveKpis();
      };

      const saveTroncons = async () => {
        const usedIds = new Set<string>();
        const mapped = next.tronconsEgout.map((t, idx) => {
          const item = mapPcTronconV2ToFirestore(pid, t, idx);
          let cand = item.id;
          let suffix = 2;
          while (usedIds.has(cand)) {
            const tag = `-${suffix}`;
            cand = `${item.id.slice(0, 128 - tag.length)}${tag}`;
            suffix += 1;
          }
          usedIds.add(cand);
          return cand === item.id ? item : { ...item, id: cand };
        });
        await onReplaceProjectTroncons(pid, mapped);
      };

      const saveCarnet = async () => {
        const existingMap = new Map<string, PcCarnetState>();
        pcCarnetStatesRef.current
          .filter((s) => s.projectId === pid && s.stateType !== 'ea_detail')
          .forEach((s) => existingMap.set(s.id, s));
        const cachedProjStates = knownCarnetStatesByProjRef.current.get(pid);
        if (cachedProjStates) {
          cachedProjStates.forEach((s, id) => existingMap.set(id, s));
        }

        const desired = buildCarnetStatesFromPcV2(pid, next);
        const desiredMap = new Map(desired.map((s) => [s.id, s]));
        const changedStates = desired.filter((s) => {
          const prev = existingMap.get(s.id);
          return !prev || !carnetStatesEqual(prev, s);
        });
        const delIds = Array.from(existingMap.keys()).filter((id) => !desiredMap.has(id));

        if (changedStates.length > 0) {
          await onUpsertCarnetStates(pid, changedStates);
        }
        if (delIds.length > 0) {
          await onDeleteCarnetStates(delIds);
        }
        knownCarnetStatesByProjRef.current.set(pid, desiredMap);
        await syncLiveKpis();
      };

      const saveDelais = async () => {
        const existingEvents = pcDelayEventsRef.current.filter((d) => d.projectId === pid);
        const desiredEvents: PcDelayEvent[] = [];

        // Group contiguous calendar dates of same mark kind
        const byKind = new Map<'intemperie' | 'conge' | 'ferie', string[]>();
        Object.entries(next.delais.joursMarques || {}).forEach(([iso, k]) => {
          if (k === 'intemperie' || k === 'conge' || k === 'ferie') {
            const arr = byKind.get(k) || [];
            arr.push(iso);
            byKind.set(k, arr);
          }
        });

        byKind.forEach((dates, k) => {
          const sorted = [...dates].sort();
          let segStart = '';
          let segEnd = '';
          let segCount = 0;
          const flush = () => {
            if (!segStart) return;
            const id = `pcdel-grid-${pid}-${k}-${segStart}`.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
            desiredEvents.push({
              id,
              projectId: pid,
              kind: k,
              startDate: segStart,
              endDate: segEnd,
              durationDays: segCount,
              unite: 'JO',
              motif:
                k === 'intemperie'
                  ? 'Intempérie (Feuille de délai)'
                  : k === 'conge'
                  ? 'Congé entreprise (Feuille de délai)'
                  : 'Jour férié',
              observation: '',
            });
          };
          sorted.forEach((iso) => {
            if (!segStart) {
              segStart = iso;
              segEnd = iso;
              segCount = 1;
            } else {
              const prevD = new Date(`${segEnd}T00:00:00`);
              prevD.setDate(prevD.getDate() + 1);
              if (formatIsoYmd(prevD) === iso) {
                segEnd = iso;
                segCount += 1;
              } else {
                flush();
                segStart = iso;
                segEnd = iso;
                segCount = 1;
              }
            }
          });
          flush();
        });

        (next.delais.delaisCompl || []).forEach((c, idx) => {
          const dur = Number(c.valeur ?? c.duree) || 0;
          if (dur <= 0) return;
          desiredEvents.push({
            id: `pcdel-prol-${pid}-${idx}`.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128),
            projectId: pid,
            kind: 'prolongation',
            startDate: '',
            endDate: '',
            durationDays: dur,
            unite: c.unite === 'JC' ? 'JC' : 'JO',
            motif: c.motif || c.libelle || 'Prolongation de délai',
            observation: '',
          });
        });

        (next.delais.arrets || []).forEach((a, idx) => {
          if (!a.dateDebut) return;
          desiredEvents.push({
            id: `pcdel-arret-${pid}-${idx}`.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128),
            projectId: pid,
            kind: 'arret',
            startDate: a.dateDebut,
            endDate: a.dateReprise || '',
            durationDays: 0,
            unite: 'JO',
            motif: a.motif || 'Arrêt / chantier staté',
            observation: '',
          });
        });

        if (onReplaceProjectDelayEvents) {
          await onReplaceProjectDelayEvents(pid, desiredEvents);
          return;
        }

        const desiredMap = new Map(desiredEvents.map((e) => [e.id, e]));
        for (const ev of desiredEvents) {
          const prev = existingEvents.find((x) => x.id === ev.id);
          if (
            !prev ||
            prev.kind !== ev.kind ||
            prev.startDate !== ev.startDate ||
            prev.endDate !== ev.endDate ||
            prev.durationDays !== ev.durationDays ||
            prev.unite !== ev.unite ||
            prev.motif !== ev.motif
          ) {
            await onUpsertDelayEvent(ev);
          }
        }
        for (const oldEv of existingEvents) {
          if (!desiredMap.has(oldEv.id)) {
            await onDeleteDelayEvent(oldEv.id, pid);
          }
        }
      };

      if (kind === 'meta' || kind === 'all') await saveMeta();
      if (kind === 'budget' || kind === 'all') await saveBudget();
      if (kind === 'troncons' || kind === 'all') {
        await saveTroncons();
        if (kind === 'troncons') {
          if (
            (curMeta?.compteurTroncons ?? 0) !== (next.compteurTroncons || 0) ||
            (curMeta?.ordreTroncons ?? 0) !== (next.ordreTroncons || 0)
          ) {
            await saveMeta({ silent: true, skipCascade: true });
          }
          await syncLiveKpis();
        }
      }
      if (kind === 'carnet' || kind === 'all') await saveCarnet();
      if (kind === 'delais') {
        const delayMetaChanged =
          !curMeta ||
          (curMeta.osDate || '') !== (next.delais.os || '') ||
          (Number(curMeta.baseDelai) || 0) !== (Number(next.delais.base) || 0) ||
          (curMeta.uniteDelai || 'JO') !== (next.delais.unite || 'JO') ||
          (curMeta.dateMes || '') !== (next.delais.dateMes || '') ||
          (Number(curMeta.mesDuree) || 0) !== (Number(next.delais.mesDuree) || 0) ||
          (curMeta.mesUnite || 'JO') !== (next.delais.mesUnite || 'JO') ||
          (curMeta.finCalendrier || '') !== (next.delais.finCalendrier || '');
        if (delayMetaChanged) {
          await saveMeta({ silent: true, skipCascade: true });
        }
        await saveCarnet();
        await saveDelais();
      } else if (kind === 'all') {
        await saveDelais();
      }
    },
    [
      onUpsertProject,
      onSaveDossierMeta,
      onReplaceProjectBudgetLines,
      onReplaceProjectTroncons,
      onUpsertCarnetStates,
      onDeleteCarnetStates,
      onUpsertDelayEvent,
      onDeleteDelayEvent,
      onReplaceProjectDelayEvents,
    ]
  );

  const enqueuePersistForProject = useCallback(
    (targetPid: string, targetNext: PcProjectV2, targetKind: PersistKind) => {
      dirtyUntilByProjRef.current.set(targetPid, Date.now() + 3000);
      bumpProjBusy(targetPid, 1);
      const nextJob = persistQueueRef.current
        .catch(() => undefined)
        .then(() => persistV2Delta(targetNext, targetKind, targetPid))
        .catch((err) => {
          console.error('[B.O.C] Erreur persistance Project-Controler :', err);
          const rawMsg =
            err instanceof Error ? err.message : 'Erreur de sauvegarde Firestore.';
          const friendlyMsg = rawMsg.includes('Missing or insufficient permissions')
            ? 'Permissions Firestore insuffisantes pour enregistrer cette modification.'
            : rawMsg;
          onNotify?.(`Erreur de sauvegarde : ${friendlyMsg}`);
        })
        .finally(() => {
          bumpProjBusy(targetPid, -1);
          dirtyUntilByProjRef.current.set(targetPid, Date.now() + 1800);
        });
      persistQueueRef.current = nextJob;
    },
    [persistV2Delta, onNotify]
  );

  const flushPendingPersists = useCallback(
    (onlyPid?: string) => {
      const pids = onlyPid ? [onlyPid] : Array.from(pendingTimersByProjRef.current.keys());
      pids.forEach((targetPid) => {
        const timers = pendingTimersByProjRef.current.get(targetPid);
        if (!timers) return;
        const kindsToFlush: Array<'meta' | 'carnet' | 'delais'> = [];
        (['meta', 'carnet', 'delais'] as const).forEach((k) => {
          if (timers[k] !== undefined) {
            window.clearTimeout(timers[k]);
            delete timers[k];
            bumpProjBusy(targetPid, -1);
            kindsToFlush.push(k);
          }
        });
        pendingTimersByProjRef.current.delete(targetPid);
        const latestNext =
          latestV2ByProjRef.current.get(targetPid) ||
          (activeProjectRef.current?.id === targetPid ? v2Ref.current : null);
        if (latestNext && kindsToFlush.length > 0) {
          kindsToFlush.forEach((k) => enqueuePersistForProject(targetPid, latestNext, k));
        }
      });
    },
    [enqueuePersistForProject]
  );

  const commitAndFlushBeforeNav = useCallback(
    (pid?: string) => {
      const target = pid || activeProjectRef.current?.id;
      blurActiveInput();
      flushPendingPersists(target);
      window.setTimeout(() => {
        flushPendingPersists(target);
      }, 0);
    },
    [flushPendingPersists]
  );

  useEffect(() => {
    return () => {
      flushPendingPersists();
      if (hydrationRetryTimerRef.current !== null) {
        window.clearTimeout(hydrationRetryTimerRef.current);
        hydrationRetryTimerRef.current = null;
      }
    };
  }, [flushPendingPersists]);

  const schedulePersist = useCallback(
    (next: PcProjectV2, kind: PersistKind, debounceMs = 250) => {
      const targetPid = activeProjectRef.current?.id;
      if (!targetPid) return;
      latestV2ByProjRef.current.set(targetPid, next);
      dirtyUntilByProjRef.current.set(
        targetPid,
        Date.now() + Math.max(3000, debounceMs + 2500)
      );
      if (kind === 'meta' || kind === 'carnet' || kind === 'delais') {
        let projTimers = pendingTimersByProjRef.current.get(targetPid);
        if (!projTimers) {
          projTimers = {};
          pendingTimersByProjRef.current.set(targetPid, projTimers);
        }
        if (projTimers[kind] !== undefined) {
          window.clearTimeout(projTimers[kind]);
          bumpProjBusy(targetPid, -1);
        }
        bumpProjBusy(targetPid, 1);
        projTimers[kind] = window.setTimeout(() => {
          const curTimers = pendingTimersByProjRef.current.get(targetPid);
          if (curTimers) delete curTimers[kind];
          bumpProjBusy(targetPid, -1);
          const latestNext = latestV2ByProjRef.current.get(targetPid) || next;
          enqueuePersistForProject(targetPid, latestNext, kind);
        }, debounceMs);
      } else {
        if (kind === 'all') {
          const timers = pendingTimersByProjRef.current.get(targetPid);
          if (timers) {
            (['meta', 'carnet', 'delais'] as const).forEach((k) => {
              if (timers[k] !== undefined) {
                window.clearTimeout(timers[k]);
                delete timers[k];
                bumpProjBusy(targetPid, -1);
              }
            });
            pendingTimersByProjRef.current.delete(targetPid);
          }
        }
        enqueuePersistForProject(targetPid, next, kind);
      }
    },
    [enqueuePersistForProject]
  );

  const updateV2 = useCallback(
    (
      updater: (prev: PcProjectV2) => PcProjectV2,
      kind: PersistKind,
      options?: { skipUndo?: boolean; debounceMs?: number }
    ) => {
      const prev = v2Ref.current;
      if (!prev) return;
      const next = updater(prev);
      v2Ref.current = next;
      setV2(next);
      if (!options?.skipUndo) {
        const nextUndo = [...undoStackRef.current.slice(-24), prev];
        undoStackRef.current = nextUndo;
        redoStackRef.current = [];
        setUndoStack(nextUndo);
        setRedoStack([]);
      }
      schedulePersist(next, kind, options?.debounceMs ?? 250);
    },
    [schedulePersist]
  );

  const handleUndo = useCallback(() => {
    const stack = undoStackRef.current;
    const currentV2 = v2Ref.current;
    if (stack.length === 0 || !currentV2) return;
    const target = stack[stack.length - 1];
    const nextUndo = stack.slice(0, -1);
    const nextRedo = [...redoStackRef.current, currentV2];
    undoStackRef.current = nextUndo;
    redoStackRef.current = nextRedo;
    v2Ref.current = target;
    setUndoStack(nextUndo);
    setRedoStack(nextRedo);
    setV2(target);
    schedulePersist(target, 'all', 50);
    onNotify?.('Dernière modification annulée.');
  }, [schedulePersist, onNotify]);

  const handleRedo = useCallback(() => {
    const stack = redoStackRef.current;
    const currentV2 = v2Ref.current;
    if (stack.length === 0 || !currentV2) return;
    const target = stack[stack.length - 1];
    const nextRedo = stack.slice(0, -1);
    const nextUndo = [...undoStackRef.current, currentV2];
    redoStackRef.current = nextRedo;
    undoStackRef.current = nextUndo;
    v2Ref.current = target;
    setRedoStack(nextRedo);
    setUndoStack(nextUndo);
    setV2(target);
    schedulePersist(target, 'all', 50);
    onNotify?.('Modification rétablie.');
  }, [schedulePersist, onNotify]);

  useEffect(() => {
    if (viewMode !== 'gestion') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isText =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT');
      if (isText) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))
      ) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewMode, handleUndo, handleRedo]);

  // Derived computations for Gestion
  const carnetRows = useMemo(() => (v2 ? generateCarnetLines(v2) : []), [v2]);
  const delayComp = useMemo(() => (v2 ? computeDelaySheetTable(v2) : null), [v2]);
  const cumulData = useMemo(() => (v2 ? buildCumulConcordanceRows(v2) : null), [v2]);

  const headerKpi = useMemo(() => {
    if (!v2) {
      return { budget: 0, cumulValide: 0, pctValide: 0, nextEa: 1, consumedExec: 0, totalExec: 0 };
    }
    const allPostes = getAllPostes(v2);
    const budget = allPostes.reduce((s, p) => s + calcMt(p.qte, p.pu), 0);
    const cumulValide = (v2.historiqueEA || []).reduce((s, e) => s + (e.montant || 0), 0);
    const pctValide = budget > 0 ? (cumulValide / budget) * 100 : 0;
    const nextEa = getNextEaNumber(v2);
    return {
      budget,
      cumulValide,
      pctValide,
      nextEa,
      consumedExec: delayComp?.consumedExec ?? 0,
      totalExec: delayComp?.totalExec ?? 0,
    };
  }, [v2, delayComp]);

  // Print states
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [showDelaySheetModal, setShowDelaySheetModal] = useState(false);
  const [hideBordereauPrint, setHideBordereauPrint] = useState(false);
  const [sansCalendrierPrint, setSansCalendrierPrint] = useState(false);
  const [printLotTabs, setPrintLotTabs] = useState<
    Array<{ id: PcTabNum; label: string; checked: boolean; orientation: 'portrait' | 'landscape' }>
  >(
    TAB_DEFS.map((t) => ({
      id: t.id,
      label: t.id === 7 ? '7. Délais (calendriers & tableau)' : t.label,
      checked: t.id === 1 || t.id === 4,
      orientation: t.defaultOrientation,
    }))
  );
  const [lotPrintConfig, setLotPrintConfig] = useState<{
    tabs: PcTabNum[];
    orient: 'portrait' | 'landscape';
  } | null>(null);
  const [pendingSecondLot, setPendingSecondLot] = useState<{
    tabs: PcTabNum[];
    orient: 'portrait' | 'landscape';
  } | null>(null);

  const printSingleTab = (orient: 'portrait' | 'landscape') => {
    blurActiveInput();
    setLotPrintConfig({ tabs: [activeTab], orient });
    window.setTimeout(() => {
      window.print();
    }, 90);
  };

  useEffect(() => {
    const handleAfterPrint = () => {
      setLotPrintConfig(null);
    };
    window.addEventListener('afterprint', handleAfterPrint);
    return () => window.removeEventListener('afterprint', handleAfterPrint);
  }, []);

  const launchLotPrint = () => {
    blurActiveInput();
    const selected = printLotTabs.filter((t) => t.checked);
    if (selected.length === 0) return;
    const portraits = selected.filter((t) => t.orientation === 'portrait').map((t) => t.id);
    const landscapes = selected.filter((t) => t.orientation === 'landscape').map((t) => t.id);
    setShowPrintModal(false);
    if (portraits.length > 0 && landscapes.length > 0) {
      setLotPrintConfig({ tabs: portraits, orient: 'portrait' });
      setPendingSecondLot({ tabs: landscapes, orient: 'landscape' });
      window.setTimeout(() => window.print(), 110);
    } else if (portraits.length > 0) {
      setLotPrintConfig({ tabs: portraits, orient: 'portrait' });
      window.setTimeout(() => window.print(), 110);
    } else {
      setLotPrintConfig({ tabs: landscapes, orient: 'landscape' });
      window.setTimeout(() => window.print(), 110);
    }
  };

  // Tab 1 state (Poste modal / form)
  const [showPosteModal, setShowPosteModal] = useState<{
    open: boolean;
    kind: '3p' | 'avenant';
    editingId?: string;
  }>({ open: false, kind: '3p' });
  const [posteForm, setPosteForm] = useState<PcPosteItem>({
    id: '',
    ref: '',
    code: '',
    desc: '',
    u: 'm³',
    qte: 0,
    pu: 0,
    remarques: '',
    type: 'Travail supplémentaire',
  });
  const [bordereauFilter, setBordereauFilter] = useState('');
  const [editingRemarqueKey, setEditingRemarqueKey] = useState<string | null>(null);
  const [remarqueDraft, setRemarqueDraft] = useState('');

  const savePosteModal = (e: React.FormEvent) => {
    e.preventDefault();
    const pid = posteForm.id.trim();
    if (!pid) return;
    if ((Number(posteForm.qte) || 0) < 0 || (Number(posteForm.pu) || 0) < 0) {
      onNotify?.(
        'La quantité prévue et le P.U. d’un poste doivent être positifs ou nuls (≥ 0). Pour déduire une quantité, utilisez une ligne manuelle ou correction du carnet.'
      );
      return;
    }
    updateV2((prev) => {
      const listKey = showPosteModal.kind === 'avenant' ? 'avenants' : 'marche3P';
      const list = [...prev[listKey]];
      if (showPosteModal.editingId) {
        const i = list.findIndex((x) => x.id === showPosteModal.editingId);
        if (i >= 0) list[i] = { ...posteForm, id: pid };
        else list.push({ ...posteForm, id: pid });
      } else {
        list.push({ ...posteForm, id: pid });
      }
      return { ...prev, [listKey]: list };
    }, 'budget');
    setShowPosteModal({ open: false, kind: '3p' });
  };

  // Tab 2 state (Troncon editor + Voirie/Demolition modal)
  const [editingTronconIdx, setEditingTronconIdx] = useState<number | null>(null);
  const [tronconDraft, setTronconDraft] = useState<PcTronconV2 | null>(null);
  const [tronconSearch, setTronconSearch] = useState('');
  const [syncLongueur, setSyncLongueur] = useState(true);
  const [editingTronconRef, setEditingTronconRef] = useState<string | null>(null);
  const [tronconForm, setTronconForm] = useState<PcTronconV2>(() => createEmptyTronconForm('L1', 1));
  const lastTronconInitPidRef = useRef<string>('');
  useEffect(() => {
    if (!activeProject || !v2) return;
    const tronconsList = v2.tronconsEgout || [];
    const computeNext = () => {
      let c = Math.max(v2.compteurTroncons || 0, tronconsList.length) + 1;
      while (tronconsList.some((x) => x.ref === `L${c}`)) c++;
      const ord = Math.max(v2.ordreTroncons || 0, tronconsList.length) + 1;
      return { ref: `L${c}`, ord };
    };
    if (lastTronconInitPidRef.current !== activeProject.id) {
      lastTronconInitPidRef.current = activeProject.id;
      const { ref, ord } = computeNext();
      setEditingTronconRef(null);
      setTronconForm(createEmptyTronconForm(ref, ord));
      return;
    }
    if (
      !editingTronconRef &&
      !tronconForm.de.trim() &&
      !tronconForm.a.trim() &&
      !tronconForm.long &&
      tronconsList.some((x) => x.ref === tronconForm.ref)
    ) {
      const { ref, ord } = computeNext();
      setTronconForm(createEmptyTronconForm(ref, ord));
    }
  }, [activeProject, v2, editingTronconRef, tronconForm.de, tronconForm.a, tronconForm.long, tronconForm.ref]);
  const [layerModal, setLayerModal] = useState<{
    open: boolean;
    kind: 'voirie' | 'demolition';
    tRef: string;
  }>({ open: false, kind: 'voirie', tRef: '' });

  // Tab 3 state (Carnet filters + manual line modal)
  const [carnetSearch, setCarnetSearch] = useState('');
  const [carnetFilterTroncon, setCarnetFilterTroncon] = useState('all');
  const [carnetFilterStatut, setCarnetFilterStatut] = useState<'all' | 'a_porter' | 'portee' | 'ignored'>('all');
  const [carnetFilterPoste, setCarnetFilterPoste] = useState('all');
  const [masquerFacturees, setMasquerFacturees] = useState(false);
  const [showOnlyCochees, setShowOnlyCochees] = useState(false);
  const [showAnnotations, setShowAnnotations] = useState(true);
  const [collapsedPosteGroups, setCollapsedPosteGroups] = useState<Record<string, boolean>>({});
  const [posteDrafts, setPosteDrafts] = useState<Record<string, string>>({});
  const [qteDrafts, setQteDrafts] = useState<Record<string, string>>({});
  const [showManualLineModal, setShowManualLineModal] = useState(false);
  const [manualLineDraft, setManualLineDraft] = useState<PcCarnetManualLine>({
    id: '',
    posteId: '',
    libelle: '',
    unite: 'fft',
    quantite: 1,
    detailFormule: '',
  });
  const [editingNoteKey, setEditingNoteKey] = useState<string | null>(null);

  // Tab 4 state (EA en cours closing)
  const [eaCloseDate, setEaCloseDate] = useState(todayIso());
  const [eaCloseRemarque, setEaCloseRemarque] = useState('');

  // Tab 5 state (EA Validés expand)
  const [expandedEaIdx, setExpandedEaIdx] = useState<number | null>(null);
  const [confirmDevaliderIdx, setConfirmDevaliderIdx] = useState<number | null>(null);

  // Tab 7 state (Delais painting)
  const [paintTool, setPaintTool] = useState<'intemperie' | 'conge' | 'ferie' | 'clear'>('intemperie');
  const [isPainting, setIsPainting] = useState(false);
  const [selectedCalYear, setSelectedCalYear] = useState<number>(() => new Date().getFullYear());
  const [newProlVal, setNewProlVal] = useState(5);
  const [newProlUnit, setNewProlUnit] = useState<PcDelayUnit>('JO');
  const [newProlMotif, setNewProlMotif] = useState('');
  const [newArretDebut, setNewArretDebut] = useState(todayIso());
  const [newArretReprise, setNewArretReprise] = useState('');
  const [newArretMotif, setNewArretMotif] = useState('');

  // Qualiroutes, MR PDF, Inspection/CET, CV, Config Bulk, Archive & Storage states
  const [qualiroutesState, setQualiroutesState] = useState<{ open: boolean; query: string }>({
    open: false,
    query: '',
  });
  const [mrPostes, setMrPostes] = useState<MetreRecapPoste[]>([]);
  const [mrFileName, setMrFileName] = useState<string>('');
  const [showRapprochementModal, setShowRapprochementModal] = useState(false);
  const [bordereauOnlyRemarques, setBordereauOnlyRemarques] = useState(false);
  const [isDragging3P, setIsDragging3P] = useState(false);

  const [tronconSort, setTronconSort] = useState<'ordre' | 'ref_asc' | 'ref_desc' | 'de_asc'>('ordre');
  const [selectedTronconRefs, setSelectedTronconRefs] = useState<string[]>([]);
  const [batchEdit, setBatchEdit] = useState({
    milieu: '',
    remblaiType: '',
    d9000Type: '',
    avecEnrobage: '',
    fait: '',
  });

  const [carnetSort, setCarnetSort] = useState<'troncon' | 'poste_asc' | 'poste_desc'>('poste_asc');
  const [inspCetModal, setInspCetModal] = useState<{
    open: boolean;
    mode: 'inspection' | 'cet';
  }>({ open: false, mode: 'inspection' });
  const [showCvPreEncodeModal, setShowCvPreEncodeModal] = useState(false);
  const [showConfigBulkModal, setShowConfigBulkModal] = useState<{
    open: boolean;
    kind: 'voirie' | 'demolition';
  }>({ open: false, kind: 'voirie' });
  const [manualCalc, setManualCalc] = useState({ L: '', l: '', H: '' });

  const [expandedEaGroupPostes, setExpandedEaGroupPostes] = useState<Record<string, boolean>>({});
  const [eaSortMode, setEaSortMode] = useState<'poste_asc' | 'poste_desc'>('poste_asc');
  const [eaShowRemarques, setEaShowRemarques] = useState<boolean>(true);
  const [showQAvantEa, setShowQAvantEa] = useState(true);
  const [showQCumuleeEa, setShowQCumuleeEa] = useState(true);

  const [confirmDeleteEaIdx, setConfirmDeleteEaIdx] = useState<number | null>(null);

  const [cumulFilterMode, setCumulFilterMode] = useState<
    | 'all'
    | 'mouvements'
    | 'depassement'
    | 'dep_110'
    | 'dep_110_et_1000'
    | 'dep_110_ou_1000'
    | 'non_entames'
    | '3p'
    | 'avenants'
  >('all');
  const [cumulSearch, setCumulSearch] = useState('');
  const [cumulShowRemarques, setCumulShowRemarques] = useState(true);
  const [cumulSortPct, setCumulSortPct] = useState<'none' | 'desc' | 'asc'>('none');
  const [cumulCols, setCumulCols] = useState({
    qPrevue: true,
    budget: true,
    qAvant: true,
    qEa: true,
    mEa: true,
    qCumul: true,
    mReel: true,
    solde: true,
    pct: true,
    ecart: true,
    justif: true,
  });

  const [delaySubTab, setDelaySubTab] = useState<'calendrier' | 'inasep'>('calendrier');
  const [rangeIntStart, setRangeIntStart] = useState('');
  const [rangeIntEnd, setRangeIntEnd] = useState('');
  const [rangeIntKind, setRangeIntKind] = useState<'intemperie' | 'conge' | 'ferie'>('intemperie');
  const [rangeIntSkipWe, setRangeIntSkipWe] = useState(true);

  const [storageReport, setStorageReport] = useState<BocStorageReport | null>(null);
  const [showStorageDetails, setShowStorageDetails] = useState(false);
  const [closeArchiveProjectId, setCloseArchiveProjectId] = useState<string | null>(null);
  const [openedArchiveBundle, setOpenedArchiveBundle] = useState<BocArchiveBundleV2 | null>(null);

  useEffect(() => {
    const up = () => setIsPainting(false);
    window.addEventListener('mouseup', up);
    return () => window.removeEventListener('mouseup', up);
  }, []);

  useEffect(() => {
    const loadMr = () => {
      if (!activeProjectId) {
        setMrPostes([]);
        setMrFileName('');
        return;
      }
      try {
        const raw = window.localStorage.getItem(`boc_pc_mr_${activeProjectId}`);
        if (raw) {
          const parsed = JSON.parse(raw) as { fileName?: string; postes?: MetreRecapPoste[] };
          setMrPostes(Array.isArray(parsed.postes) ? parsed.postes : []);
          setMrFileName(parsed.fileName || '');
        } else {
          setMrPostes([]);
          setMrFileName('');
        }
      } catch {
        setMrPostes([]);
        setMrFileName('');
      }
    };
    loadMr();
    const handleMrEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ projectId?: string }>).detail;
      if (!detail?.projectId || detail.projectId === activeProjectId) {
        loadMr();
      }
    };
    window.addEventListener('boc-mr-updated', handleMrEvent);
    setSelectedTronconRefs([]);
    setEditingTronconRef(null);
    setPosteDrafts({});
    setQteDrafts({});
    return () => {
      window.removeEventListener('boc-mr-updated', handleMrEvent);
    };
  }, [activeProjectId]);

  useEffect(() => {
    if (viewMode !== 'cards') return;
    let alive = true;
    void getBocStorageReport({
      projects,
      pcDossiers,
      pcBudgetLines,
      pcTroncons,
      pcCarnetStates,
      pcMeasurements,
      pcEaStatements,
      pcDelayEvents,
      jdtEntries,
    }).then((rep) => {
      if (alive) setStorageReport(rep);
    });
    return () => {
      alive = false;
    };
  }, [
    viewMode,
    projects,
    pcDossiers,
    pcBudgetLines,
    pcTroncons,
    pcCarnetStates,
    pcMeasurements,
    pcEaStatements,
    pcDelayEvents,
    jdtEntries,
  ]);

  // Create new project handler
  const handleCreateNewChantier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjCode.trim() || !newProjName.trim()) return;
    setCreatingProject(true);
    try {
      const createdId = await onUpsertProject({
        code: newProjCode.trim(),
        name: newProjName.trim(),
        commune: newProjCommune.trim() || 'Chantier',
        color: newProjColor,
        marcheTotalReviseEur: 0,
        cumulEaValidesEur: 0,
        eaEnCoursEur: 0,
        eaEnCoursCoche: true,
        delaiRestantJours: newProjDelai,
        startDate: newProjOs,
        contractualEndDate: '',
        estimatedEndDate: '',
      });
      if (createdId) {
        await onSaveDossierMeta(createdId, {
          entrepriseNom: newProjEntrepreneur.trim(),
          entrepriseAdresse: '',
          adresseChantier: '',
          preposeSurveillance: controllerName,
          horaireDebut: '07:30',
          horaireFin: '16:00',
          osDate: newProjOs,
          baseDelai: Number(newProjDelai) || 60,
          uniteDelai: newProjUnite,
          dateMes: '',
          tvaRate: 21,
          notesAdmin: '',
          mo: 'I.N.A.S.E.P.',
          auteur: 'I.N.A.S.E.P.',
          controleur: controllerName,
          jdtStatus: 'active',
        });
        lastAppliedSelectedRef.current = createdId;
        onClearFocusProject?.();
        setActiveProjectId(createdId);
        onSelectProject(createdId);
        onChangeViewMode('gestion');
      }
      setShowCreateProjectModal(false);
      setNewProjCode('');
      setNewProjName('');
      setNewProjCommune('');
      setNewProjEntrepreneur('');
    } finally {
      setCreatingProject(false);
    }
  };

  // Cards summaries (Niveau 1: Les Chantiers)
  const chantierCards = useMemo(() => {
    const q = cardsSearch.trim().toLowerCase();
    return projects
      .map((proj) => {
        const meta = pcDossiers.find((d) => d.projectId === proj.id);
        const projV2 = buildPcProjectV2FromFirestore({
          project: proj,
          meta,
          budgetLines: pcBudgetLines,
          troncons: pcTroncons,
          carnetStates: pcCarnetStates,
          eaStatements: pcEaStatements,
          delayEvents: pcDelayEvents,
          controllerName,
        });
        const comp = computeDelaySheetTable(projV2);
        const allP = getAllPostes(projV2);
        const budgetCalc = allP.reduce((s, p) => s + calcMt(p.qte, p.pu), 0);
        const budget = budgetCalc > 0 ? budgetCalc : proj.marcheTotalReviseEur || 0;
        const valides = projV2.historiqueEA.reduce((s, e) => s + (e.montant || 0), 0);
        const eaRealise = valides > 0 ? valides : proj.cumulEaValidesEur || 0;
        const pct = budget > 0 ? Math.min(100, Math.round((eaRealise / budget) * 100)) : 0;
        const jdtCount = jdtEntries.filter((j) => j.projectId === proj.id).length;
        const joursRestants =
          comp.os
            ? comp.executionRestant.JO + comp.executionRestant.JC
            : proj.delaiRestantJours || 0;
        return {
          proj,
          meta,
          budget,
          eaRealise,
          pct,
          jdtCount,
          eaCount: projV2.historiqueEA.length,
          tronconsCount: projV2.tronconsEgout.length,
          joursRestants,
          entrepreneur: meta?.entrepriseNom || '',
        };
      })
      .filter((item) => {
        if (!q) return true;
        return `${item.proj.code} ${item.proj.name} ${item.proj.commune} ${item.entrepreneur}`
          .toLowerCase()
          .includes(q);
      });
  }, [
    projects,
    pcDossiers,
    pcBudgetLines,
    pcTroncons,
    pcCarnetStates,
    pcEaStatements,
    pcDelayEvents,
    jdtEntries,
    controllerName,
    cardsSearch,
  ]);

  // Helper: EA en cours groups for Tab 4
  const eaEnCoursGroups = useMemo(() => {
    if (!v2) return { groups: [] as EaSyntheseGroup[], total: 0, linesToPort: [] as PcCarnetRow[] };
    const allP = getAllPostes(v2);
    const linesToPort = carnetRows.filter(
      (r) => r.coche && !r.porteeA && r.posteId && Number.isFinite(r.qEff) && r.qEff !== 0
    );
    const byPoste = new Map<string, EaSyntheseGroup>();
    linesToPort.forEach((l) => {
      const p = allP.find((x) => x.id === l.posteId) || l.posteEff;
      if (!p) return;
      const g = byPoste.get(p.id) || { poste: p, qte: 0, montant: 0, lines: [] };
      g.qte += l.qEff;
      g.lines.push(l);
      byPoste.set(p.id, g);
    });
    const groups = Array.from(byPoste.values())
      .map((g) => ({
        ...g,
        qte: Math.round(g.qte * 1000) / 1000,
        montant: calcMt(g.qte, g.poste.pu),
      }))
      .sort((a, b) => a.poste.id.localeCompare(b.poste.id, 'fr', { numeric: true }));
    const total = Math.round(groups.reduce((s, g) => s + g.montant, 0) * 100) / 100;
    return { groups, total, linesToPort };
  }, [v2, carnetRows]);

  // Handlers d'import mixte (.JSON / .XLSX) et réouverture d'archive JSON indépendante
  const handleSmartImportFiles = async (fileList: FileList | File[]) => {
    const arr = Array.from(fileList);
    if (activeProjectRef.current?.id) {
      clearPendingTimersForProject(activeProjectRef.current.id);
    }
    localDirtyUntilRef.current = 0;

    const jsonFiles: File[] = [];
    const excelFiles: File[] = [];
    for (const f of arr) {
      if (/\.xlsx?$/i.test(f.name)) excelFiles.push(f);
      else jsonFiles.push(f);
    }

    if (excelFiles.length > 0) {
      for (const xf of excelFiles) {
        try {
          const buf = await xf.arrayBuffer();
          const parsed = parseExcel3PBuffer(buf, xf.name);
          if (parsed.marche3P.length === 0) {
            onNotify?.(`Aucun poste 3P détecté dans ${xf.name}.`);
            continue;
          }
          const code = (parsed.infos.marche || xf.name.replace(/\.xlsx?$/i, '')).slice(0, 64);
          const name = (parsed.infos.intitule || code).slice(0, 180);
          const createdId = await onUpsertProject({
            code,
            name,
            commune: parsed.infos.lieu || 'Chantier',
            color: PROJECT_COLOR_PALETTE[projects.length % PROJECT_COLOR_PALETTE.length].hex,
            marcheTotalReviseEur: parsed.marche3P.reduce((s, p) => s + calcMt(p.qte, p.pu), 0),
            cumulEaValidesEur: 0,
            eaEnCoursEur: 0,
            eaEnCoursCoche: true,
            delaiRestantJours: 60,
            startDate: todayIso(),
            contractualEndDate: '',
            estimatedEndDate: '',
          });
          if (createdId) {
            await onSaveDossierMeta(createdId, {
              entrepriseNom: parsed.infos.entrepreneur || '',
              entrepriseAdresse: '',
              adresseChantier: parsed.infos.lieu || '',
              preposeSurveillance: controllerName,
              horaireDebut: '07:30',
              horaireFin: '16:00',
              osDate: todayIso(),
              baseDelai: 60,
              uniteDelai: 'JO',
              dateMes: '',
              tvaRate: 21,
              notesAdmin: parsed.infos.notes || '',
              mo: parsed.infos.mo || 'I.N.A.S.E.P.',
              auteur: parsed.infos.auteur || 'I.N.A.S.E.P.',
              controleur: controllerName,
              jdtStatus: 'active',
            });
            const budgetLines: PcBudgetLine[] = parsed.marche3P.map((p, idx) => ({
              id: `pcline-${createdId}-3p-${p.id.replace(/[^a-zA-Z0-9_-]/g, '')}-${idx + 1}`.slice(0, 128),
              projectId: createdId,
              kind: '3p',
              poste: p.id,
              libelle: p.desc,
              unite: p.u || 'fft',
              qtePrevue: Number(p.qte) || 0,
              pu: Number(p.pu) || 0,
              qteRealisee: 0,
              sortOrder: idx + 1,
              ref: p.ref || '',
              code: p.code || '',
              remarques: p.remarques || '',
            }));
            await onReplaceProjectBudgetLines(createdId, budgetLines);
            localDirtyUntilRef.current = 0;
            clearPendingTimersForProject(createdId);
            lastAppliedSelectedRef.current = createdId;
            onClearFocusProject?.();
            setUndoStack([]);
            setRedoStack([]);
            setActiveProjectId(createdId);
            onSelectProject(createdId);
            setActiveTab(1);
            onChangeViewMode('gestion');
            onNotify?.(`Chantier ${code} créé depuis ${xf.name} (${parsed.marche3P.length} postes).`);
          }
        } catch (err) {
          onNotify?.(`Erreur import Excel ${xf.name} : ${err instanceof Error ? err.message : 'fichier invalide'}`);
        }
      }
    }

    if (jsonFiles.length > 0) {
      const archiveFiles: File[] = [];
      const standardJsonFiles: File[] = [];
      for (const jf of jsonFiles) {
        try {
          const txt = (await jf.text()).replace(/^\uFEFF/, '');
          const rawObj = JSON.parse(txt) as unknown;
          const arch = parseProjectArchivePayload(rawObj);
          if (arch) {
            archiveFiles.push(jf);
            if (onRestoreArchiveBundle) {
              const restoredId = await onRestoreArchiveBundle(arch);
              if (restoredId) {
                recordJsonVersion('import', {
                  uid: controllerUid,
                  projectId: restoredId,
                  fileName: jf.name,
                  at: extractJsonFileVersionIso(rawObj, jf),
                });
                localDirtyUntilRef.current = 0;
                clearPendingTimersForProject(restoredId);
                pendingImportedIdRef.current = restoredId;
                lastAppliedSelectedRef.current = restoredId;
                onClearFocusProject?.();
                setUndoStack([]);
                setRedoStack([]);
                setActiveProjectId(restoredId);
                onSelectProject(restoredId);
                setActiveTab(1);
                onChangeViewMode('gestion');
              }
            } else {
              setOpenedArchiveBundle(arch);
            }
          } else {
            standardJsonFiles.push(jf);
          }
        } catch {
          standardJsonFiles.push(jf);
        }
      }
      if (standardJsonFiles.length > 0) {
        if (activeProjectRef.current?.id) {
          clearPendingTimersForProject(activeProjectRef.current.id);
        }
        localDirtyUntilRef.current = 0;
        const importedId = await onImportProjectControlerFile(standardJsonFiles);
        if (typeof importedId === 'string' && importedId) {
          localDirtyUntilRef.current = 0;
          clearPendingTimersForProject(importedId);
          pendingImportedIdRef.current = importedId;
          lastAppliedSelectedRef.current = importedId;
          onClearFocusProject?.();
          try {
            const rawMr = window.localStorage.getItem(`boc_pc_mr_${importedId}`);
            if (rawMr) {
              const parsedMr = JSON.parse(rawMr) as { fileName?: string; postes?: MetreRecapPoste[] };
              setMrPostes(Array.isArray(parsedMr.postes) ? parsedMr.postes : []);
              setMrFileName(parsedMr.fileName || '');
            }
          } catch {
            // noop
          }
          setUndoStack([]);
          setRedoStack([]);
          setActiveProjectId(importedId);
          onSelectProject(importedId);
          setActiveTab(1);
          onChangeViewMode('gestion');
        }
      } else if (archiveFiles.length > 0) {
        onNotify?.('Archive complète synchronisée avec les chantiers en cours.');
      }
    }
  };

  const handleReopenArchiveFile = async (file: File) => {
    try {
      const text = (await file.text()).replace(/^\uFEFF/, '');
      const raw: unknown = JSON.parse(text);
      const parsed = parseProjectArchivePayload(raw);
      if (parsed) {
        setOpenedArchiveBundle(parsed);
        return;
      }
      // Fallback: si un export JSON Project-Controler classique est ouvert ici, l'encapsuler en lecture seule
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        const obj = raw as Record<string, unknown>;
        if ('marche3P' in obj || 'infosAdministratives' in obj || 'delais' in obj) {
          const legacy = obj as unknown as PcProjectV2;
          const code = legacy.infosAdministratives?.marche || legacy.nomProjet || file.name.replace(/\.json$/i, '');
          const pseudoProject: Project = {
            id: `arch-${Date.now()}`,
            code,
            name: legacy.infosAdministratives?.intitule || code,
            commune: legacy.infosAdministratives?.lieu || 'Archive',
            color: PROJECT_COLOR_PALETTE[0].hex,
            marcheTotalReviseEur: 0,
            cumulEaValidesEur: 0,
            eaEnCoursEur: 0,
            eaEnCoursCoche: false,
            delaiRestantJours: 0,
            startDate: legacy.delais?.os || '',
            contractualEndDate: '',
            estimatedEndDate: '',
          };
          setOpenedArchiveBundle({
            bocArchiveVersion: 2,
            exportedAt: new Date().toISOString(),
            exportedBy: legacy.infosAdministratives?.controleur || controllerName,
            project: pseudoProject,
            meta: null,
            budgetLines: [],
            troncons: [],
            carnetStates: [],
            measurements: [],
            eaStatements: [],
            delayEvents: [],
            jdtEntries: [],
            legacyPcV2: legacy,
          });
          return;
        }
      }
      onNotify?.('Ce fichier n’est pas une archive B.O.C ou Project-Controler valide.');
    } catch {
      onNotify?.('Impossible de lire le fichier JSON d’archive.');
    }
  };

  const archiveModalData = useMemo(() => {
    if (!closeArchiveProjectId) return null;
    const proj = projects.find((p) => p.id === closeArchiveProjectId) || null;
    if (!proj) return null;
    const meta = pcDossiers.find((d) => d.projectId === proj.id);
    return { proj, meta };
  }, [closeArchiveProjectId, projects, pcDossiers]);

  const handleMarkProjectArchived = async (pid: string) => {
    const existingMeta = pcDossiers.find((d) => d.projectId === pid);
    const proj = projects.find((p) => p.id === pid);
    await onSaveDossierMeta(pid, {
      entrepriseNom: existingMeta?.entrepriseNom || '',
      entrepriseAdresse: existingMeta?.entrepriseAdresse || '',
      adresseChantier: existingMeta?.adresseChantier || proj?.commune || '',
      preposeSurveillance: existingMeta?.preposeSurveillance || controllerName,
      horaireDebut: existingMeta?.horaireDebut || '07:30',
      horaireFin: existingMeta?.horaireFin || '16:00',
      osDate: existingMeta?.osDate || proj?.startDate || '',
      baseDelai: existingMeta?.baseDelai ?? 60,
      uniteDelai: existingMeta?.uniteDelai || 'JO',
      dateMes: existingMeta?.dateMes || '',
      tvaRate: existingMeta?.tvaRate ?? 21,
      notesAdmin: existingMeta?.notesAdmin || '',
      references: existingMeta?.references || proj?.code || '',
      pseudo: existingMeta?.pseudo || '',
      mo: existingMeta?.mo || 'I.N.A.S.E.P.',
      auteur: existingMeta?.auteur || 'I.N.A.S.E.P.',
      controleur: existingMeta?.controleur || controllerName,
      jdtStatus: 'archived',
      standbySince: existingMeta?.standbySince || '',
      closedAt: todayIso(),
      mesDuree: existingMeta?.mesDuree ?? 0,
      mesUnite: existingMeta?.mesUnite || 'JO',
      finCalendrier: existingMeta?.finCalendrier || '',
      compteurTroncons: existingMeta?.compteurTroncons ?? 0,
      ordreTroncons: existingMeta?.ordreTroncons ?? 0,
      standbyPeriods: existingMeta?.standbyPeriods || [],
    });
  };

  // =========================================================================
  // NIVEAU 1 : LES CHANTIERS (1 carte par chantier — SANS "Fin contract.")
  // =========================================================================
  if (viewMode === 'cards') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-5 shadow-xs">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-[#0B4499] text-white flex items-center justify-center shrink-0 shadow-xs">
              <FolderKanban className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">Les Chantiers</h1>
              <p className="text-xs text-slate-500">
                {projects.length} chantier{projects.length > 1 ? 's' : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-start gap-2">
            <input
              ref={archiveReopenInputRef}
              type="file"
              accept=".json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleReopenArchiveFile(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => archiveReopenInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-xs font-bold text-amber-900 transition-colors cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              Réouvrir dossier archivé
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept=".json,.xlsx,.xls"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  const files = Array.from(e.target.files);
                  e.target.value = '';
                  void handleSmartImportFiles(files);
                }
              }}
            />
            <div className="flex flex-col items-center gap-0.5">
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Importer (.JSON / .XLSX)
              </button>
              {(() => {
                const latestUpdatedMs = Math.max(
                  0,
                  ...projects.map((p) => p.updatedAtMs || 0),
                  ...pcDossiers.map((d) => d.updatedAtMs || 0)
                );
                const label = jsonVersions.lastImport?.at
                  ? `Version lue : ${formatJsonVersionDate(jsonVersions.lastImport.at)}`
                  : latestUpdatedMs > 0
                  ? `Dernière version : ${formatJsonVersionDate(new Date(latestUpdatedMs).toISOString())}`
                  : 'Aucun import enregistré';
                return (
                  <span
                    className="text-[10px] leading-tight text-slate-500 whitespace-nowrap"
                    title={jsonVersions.lastImport?.fileName || undefined}
                  >
                    {label}
                  </span>
                );
              })()}
            </div>
            <button
              type="button"
              onClick={() => setShowCreateProjectModal(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0B4499] hover:bg-[#09367a] text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Nouveau chantier
            </button>
          </div>
        </div>

        {/* Témoin d'espace disponible & poids JSON des chantiers */}
        {storageReport && (
          <div className="bg-white border border-slate-200/90 rounded-2xl px-4 py-3 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-slate-100 text-[#0B4499] flex items-center justify-center shrink-0">
                  <HardDrive className="w-4 h-4" />
                </div>
                <div className="text-xs min-w-0">
                  <div className="font-bold text-slate-900 flex flex-wrap items-center gap-2">
                    <span>Espace utilisé</span>
                    <span className="font-mono text-[#0B4499] tabular-nums">
                      {formatBytesFr(storageReport.totalJsonBytes)}
                    </span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowStorageDetails((s) => !s)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer"
              >
                {showStorageDetails ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
                Détail par chantier
              </button>
            </div>
            {storageReport.browserUsagePct !== null && (
              <div className="mt-2.5 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    storageReport.browserUsagePct > 80
                      ? 'bg-rose-600'
                      : storageReport.browserUsagePct > 55
                      ? 'bg-amber-500'
                      : 'bg-emerald-600'
                  }`}
                  style={{ width: `${Math.max(2, storageReport.browserUsagePct)}%` }}
                />
              </div>
            )}
            {showStorageDetails && (
              <div className="mt-3 pt-3 border-t border-slate-100 overflow-x-auto">
                <table className="w-full text-[11px]">
                  <thead className="text-slate-500 bg-slate-50">
                    <tr>
                      <th className="px-2 py-1.5 text-left">Chantier</th>
                      <th className="px-2 py-1.5 text-right">Fiches (JDT + PC)</th>
                      <th className="px-2 py-1.5 text-right">Poids JSON</th>
                      <th className="px-2 py-1.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {storageReport.perProject
                      .slice()
                      .sort((a, b) => b.jsonBytes - a.jsonBytes)
                      .map((item) => (
                        <tr key={item.projectId}>
                          <td className="px-2 py-1.5 font-semibold text-slate-800">
                            {item.code} — {item.name}
                            {item.isArchived && (
                              <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px]">
                                Clôturé
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-1.5 text-right font-mono tabular-nums">{item.docsCount}</td>
                          <td className="px-2 py-1.5 text-right font-mono tabular-nums font-bold">
                            {formatBytesFr(item.jsonBytes)}
                          </td>
                          <td className="px-2 py-1.5 text-right">
                            <button
                              type="button"
                              onClick={() => setCloseArchiveProjectId(item.projectId)}
                              className="text-[#0B4499] hover:underline font-semibold cursor-pointer"
                            >
                              Clôturer / Archiver
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={cardsSearch}
            onChange={(e) => setCardsSearch(e.target.value)}
            placeholder="Rechercher par N° marché, nom, commune, entrepreneur…"
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          />
        </div>

        {chantierCards.length === 0 ? (
          <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-10 text-center">
            <Building2 className="w-10 h-10 text-slate-300 mx-auto mb-3" />
            <p className="text-sm font-semibold text-slate-700">Aucun chantier</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {chantierCards.map((c) => {
              const isArchivedCard = c.meta?.jdtStatus === 'archived';
              return (
                <div
                  key={c.proj.id}
                  className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-xs hover:shadow-md hover:border-slate-300 transition-all flex flex-col"
                >
                  <div className="h-1.5 w-full" style={{ backgroundColor: c.proj.color }} />
                  <div className="p-4 sm:p-5 flex-1 flex flex-col gap-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold text-white shrink-0"
                            style={{ backgroundColor: c.proj.color }}
                          >
                            {c.proj.code}
                          </span>
                          {isArchivedCard && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[10px] font-bold">
                              <Archive className="w-3 h-3" />
                              Clôturé
                            </span>
                          )}
                          <span className="text-xs text-slate-500 truncate">{c.proj.commune}</span>
                        </div>
                        <h2 className="text-base font-bold text-slate-900 mt-1.5 line-clamp-2 leading-snug">
                          {c.proj.name}
                        </h2>
                        {c.entrepreneur && (
                          <p className="text-xs text-slate-500 mt-0.5 truncate">{c.entrepreneur}</p>
                        )}
                      </div>
                    </div>

                    <div className="bg-slate-50/90 rounded-xl p-3 border border-slate-200/70 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-500 font-medium">Avancement financier</span>
                        <span className="font-bold font-mono text-slate-900 tabular-nums">{c.pct}%</span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${Math.min(100, c.pct)}%`,
                            backgroundColor: c.proj.color,
                          }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-600 font-mono tabular-nums">
                        <span>Validé : {fmtEur(c.eaRealise)}</span>
                        <span>Marché : {fmtEur(c.budget)}</span>
                      </div>
                    </div>

                    <div className={`grid ${c.tronconsCount > 0 ? 'grid-cols-3' : 'grid-cols-2'} gap-2 text-center`}>
                      <div className="rounded-lg bg-slate-50 border border-slate-200/70 px-2 py-1.5">
                        <div className="text-[10px] text-slate-500 uppercase font-semibold">Délai rest.</div>
                        <div
                          className={`text-xs font-bold font-mono mt-0.5 tabular-nums ${
                            c.joursRestants < 0
                              ? 'text-rose-700'
                              : c.joursRestants <= 15
                              ? 'text-amber-700'
                              : 'text-slate-900'
                          }`}
                        >
                          {c.joursRestants} j
                        </div>
                      </div>
                      {c.tronconsCount > 0 && (
                        <div className="rounded-lg bg-slate-50 border border-slate-200/70 px-2 py-1.5">
                          <div className="text-[10px] text-slate-500 uppercase font-semibold">Tronçons</div>
                          <div className="text-xs font-bold text-slate-900 font-mono mt-0.5 tabular-nums">
                            {c.tronconsCount}
                          </div>
                        </div>
                      )}
                      <div className="rounded-lg bg-slate-50 border border-slate-200/70 px-2 py-1.5">
                        <div className="text-[10px] text-slate-500 uppercase font-semibold">EA validés</div>
                        <div className="text-xs font-bold text-slate-900 font-mono mt-0.5 tabular-nums">
                          {c.eaCount}
                        </div>
                      </div>
                    </div>

                    <div className="mt-auto pt-2 border-t border-slate-100 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            lastAppliedSelectedRef.current = c.proj.id;
                            onClearFocusProject?.();
                            setActiveProjectId(c.proj.id);
                            onSelectProject(c.proj.id);
                            setActiveTab(1);
                            onChangeViewMode('gestion');
                          }}
                          className="flex-1 min-w-[92px] inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#0B4499] hover:bg-[#09367a] text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
                        >
                          <FolderKanban className="w-3.5 h-3.5 shrink-0" />
                          Gestion
                        </button>
                        {allowJdt && onOpenJdtForProject && (
                          <button
                            type="button"
                            onClick={() => onOpenJdtForProject(c.proj.id)}
                            className="flex-1 min-w-[88px] inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-900 text-xs font-bold transition-colors cursor-pointer"
                          >
                            <ClipboardList className="w-3.5 h-3.5 shrink-0" />
                            JDT ({c.jdtCount})
                          </button>
                        )}
                        {allowRemarques && onOpenRemarquesForProject && (
                          <button
                            type="button"
                            onClick={() => onOpenRemarquesForProject(c.proj.id)}
                            title="Voir et ajouter des remarques sur ce chantier"
                            className="inline-flex items-center justify-center gap-1 px-2.5 py-2.5 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-900 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <MessageSquareWarning className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              Rem.
                              {remarksCountByProject && remarksCountByProject[c.proj.id]
                                ? ` (${remarksCountByProject[c.proj.id]})`
                                : ''}
                            </span>
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setCloseArchiveProjectId(c.proj.id)}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-amber-50 hover:border-amber-200 text-slate-700 hover:text-amber-900 text-[11px] font-semibold transition-colors cursor-pointer"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        Clôturer & Archiver (JSON + ZIP)
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {Boolean(closeArchiveProjectId && archiveModalData) && (
          <CloseArchiveModal
            key={closeArchiveProjectId || 'close-n1'}
            open={true}
            project={archiveModalData?.proj || null}
            meta={archiveModalData?.meta}
            budgetLines={pcBudgetLines}
            troncons={pcTroncons}
            carnetStates={pcCarnetStates}
            measurements={pcMeasurements}
            eaStatements={pcEaStatements}
            delayEvents={pcDelayEvents}
            jdtEntries={jdtEntries}
            siteRemarks={siteRemarks}
            onLoadRemarkPhoto={onLoadRemarkPhoto}
            activeConductorGrantsCount={
              conductorGrants.filter(
                (g) =>
                  g.projectId === closeArchiveProjectId &&
                  g.enabled &&
                  g.expiresAtMs > Date.now()
              ).length
            }
            controllerName={controllerName}
            onMarkArchived={handleMarkProjectArchived}
            onDeleteProject={onDeleteProject}
            onNotify={onNotify}
            onClose={() => setCloseArchiveProjectId(null)}
          />
        )}

        {Boolean(openedArchiveBundle) && (
          <ArchiveViewerModal
            open={true}
            archive={openedArchiveBundle}
            onClose={() => setOpenedArchiveBundle(null)}
            onSynchronizeToActive={async (bundle) => {
              if (onRestoreArchiveBundle) {
                const restoredId = await onRestoreArchiveBundle(bundle);
                if (restoredId) {
                  clearPendingTimersForProject(restoredId);
                  lastAppliedSelectedRef.current = restoredId;
                  onClearFocusProject?.();
                  setActiveProjectId(restoredId);
                  onSelectProject(restoredId);
                  setActiveTab(1);
                  onChangeViewMode('gestion');
                }
              }
            }}
          />
        )}

        {showCreateProjectModal && (
          <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
            <form
              onSubmit={(e) => void handleCreateNewChantier(e)}
              className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-lg overflow-hidden"
            >
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">Nouveau chantier</h3>
                <button
                  type="button"
                  onClick={() => setShowCreateProjectModal(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 space-y-3.5 text-sm">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      N° Marché / Code *
                    </label>
                    <input
                      type="text"
                      required
                      value={newProjCode}
                      onChange={(e) => setNewProjCode(e.target.value)}
                      placeholder="Ex: EG-2026-04"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Commune / Lieu
                    </label>
                    <input
                      type="text"
                      value={newProjCommune}
                      onChange={(e) => setNewProjCommune(e.target.value)}
                      placeholder="Ex: Namur"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Intitulé du chantier *
                  </label>
                  <input
                    type="text"
                    required
                    value={newProjName}
                    onChange={(e) => setNewProjName(e.target.value)}
                    placeholder="Travaux d'égouttage rue..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Entrepreneur
                  </label>
                  <input
                    type="text"
                    value={newProjEntrepreneur}
                    onChange={(e) => setNewProjEntrepreneur(e.target.value)}
                    placeholder="Entreprise..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm"
                  />
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Ordre de service
                    </label>
                    <input
                      type="date"
                      value={newProjOs}
                      onChange={(e) => setNewProjOs(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-200 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Délai initial
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={newProjDelai}
                      onChange={(e) => setNewProjDelai(Number(e.target.value) || 0)}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-200 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Unité</label>
                    <select
                      value={newProjUnite}
                      onChange={(e) => setNewProjUnite(e.target.value as PcDelayUnit)}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-200 text-sm"
                    >
                      <option value="JO">JO</option>
                      <option value="JC">JC</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    Couleur repère
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {PROJECT_COLOR_PALETTE.map((c) => (
                      <button
                        key={c.hex}
                        type="button"
                        onClick={() => setNewProjColor(c.hex)}
                        className={`w-7 h-7 rounded-lg border-2 cursor-pointer transition-transform ${
                          newProjColor === c.hex
                            ? 'border-slate-900 scale-110'
                            : 'border-transparent'
                        }`}
                        style={{ backgroundColor: c.hex }}
                        title={c.label}
                      />
                    ))}
                  </div>
                </div>
              </div>
              <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateProjectModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={creatingProject}
                  className="px-4 py-2 rounded-xl bg-[#0B4499] text-white text-xs font-semibold disabled:opacity-60"
                >
                  {creatingProject ? 'Création…' : 'Créer & Ouvrir Gestion'}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // NIVEAU 2 : GESTION (Interface complète ProjectController V2.0)
  // =========================================================================
  if (!v2 || !activeProject) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center">
        <p className="text-sm text-slate-600">Sélectionnez ou créez un chantier.</p>
        <button
          type="button"
          onClick={() => onChangeViewMode('cards')}
          className="mt-4 px-4 py-2 rounded-xl bg-[#0B4499] text-white text-xs font-semibold"
        >
          ← Retour aux chantiers
        </button>
      </div>
    );
  }

  const allPostes = getAllPostes(v2);

  const exportProjectJson = () => {
    blurActiveInput();
    flushPendingPersists(activeProject.id);
    const snapV2 = v2Ref.current || v2;
    const payload = mrPostes.length > 0 ? { ...snapV2, mrPostes } : snapV2;
    const fileName = `${(snapV2.nomProjet || 'Chantier').replace(/[^\w\-]+/g, '_')}_sauvegarde.json`;
    downloadTextFile(JSON.stringify(payload, null, 2), fileName);
    recordJsonVersion('export', {
      uid: controllerUid,
      projectId: activeProject.id,
      fileName,
    });
    onNotify?.('Export JSON ProjectController généré.');
  };

  // =========================================================================
  // RENDERERS DES 7 ONGLETS PROJECTCONTROLLER V2.0
  // =========================================================================
  const renderTabContent = (tabId: PcTabNum) => {
    switch (tabId) {
      // -------------------------------------------------------------------
      // TAB 1 : GLOBAL & BORDEREAU
      // -------------------------------------------------------------------
      case 1: {
        const all3P = v2.marche3P || [];
        const allAv = v2.avenants || [];
        const tot3P = calcTotalBudget3P(v2);
        const totAv = calcTotalAvenants(v2);
        const totGlobal = tot3P + totAv;
        const totValide = (v2.historiqueEA || []).reduce((s, e) => s + (e.montant || 0), 0);
        const totEaCours = eaEnCoursGroups.total;
        const totCumul = totValide + totEaCours;
        const soldeRestant = totGlobal - totCumul;
        const pctAvancement = totGlobal > 0 ? (totCumul / totGlobal) * 100 : 0;
        const bSearch = normSearch(bordereauFilter);

        const openAddPoste = (kind: '3p' | 'avenant', presetType = 'Travail supplémentaire') => {
          setPosteForm({
            id: '',
            ref: '',
            code: '',
            desc: '',
            u: 'm³',
            qte: 0,
            pu: 0,
            remarques: '',
            type: kind === 'avenant' ? presetType : undefined,
          });
          setShowPosteModal({ open: true, kind });
        };

        const openEditPoste = (kind: '3p' | 'avenant', p: PcPosteItem) => {
          setPosteForm({ ...p });
          setShowPosteModal({ open: true, kind, editingId: p.id });
        };

        const deletePoste = (kind: '3p' | 'avenant', id: string) => {
          updateV2((prev) => {
            const listKey = kind === 'avenant' ? 'avenants' : 'marche3P';
            return { ...prev, [listKey]: prev[listKey].filter((x) => x.id !== id) };
          }, 'budget');
        };

        const updatePosteRemarque = (kind: '3p' | 'avenant', id: string, remarques: string) => {
          updateV2(
            (prev) => {
              const listKey = kind === 'avenant' ? 'avenants' : 'marche3P';
              return {
                ...prev,
                [listKey]: prev[listKey].map((x) => (x.id === id ? { ...x, remarques } : x)),
              };
            },
            'budget',
            { debounceMs: 400 }
          );
        };

        const handleExcel3PFile = async (file: File) => {
          try {
            const buf = await file.arrayBuffer();
            const parsed = parseExcel3PBuffer(buf, file.name);
            if (parsed.marche3P.length === 0) {
              onNotify?.('Aucun poste valide détecté dans ce fichier Excel.');
              return;
            }
            updateV2(
              (prev) => ({
                ...prev,
                infosAdministratives: {
                  ...prev.infosAdministratives,
                  ...parsed.infos,
                },
                marche3P: parsed.marche3P,
              }),
              'all'
            );
            onNotify?.(
              `${parsed.marche3P.length} postes importés depuis ${file.name}.`
            );
          } catch (err) {
            onNotify?.(`Erreur import Excel 3P : ${err instanceof Error ? err.message : 'fichier invalide'}`);
          }
        };

        const handleMrPdfFile = async (file: File) => {
          try {
            const parsed = await parseMetreRecapPdf(file);
            if (parsed.postes.length === 0) {
              onNotify?.('Aucun poste détecté dans le Métré Récapitulatif PDF.');
              return;
            }
            const linked = lierMetreRecapAuMarche3P(v2.marche3P, parsed.postes);
            setMrPostes(parsed.postes);
            setMrFileName(file.name);
            try {
              window.localStorage.setItem(
                `boc_pc_mr_${activeProject.id}`,
                JSON.stringify({ fileName: file.name, postes: parsed.postes })
              );
            } catch {
              // ignore storage quota errors
            }
            if (linked.matchedCount > 0) {
              updateV2(
                (prev) => ({
                  ...prev,
                  marche3P: linked.updated,
                }),
                'budget'
              );
            }
            setShowRapprochementModal(true);
            onNotify?.(
              `Métré Récapitulatif importé (${parsed.postes.length} postes · ${linked.matchedCount} correspondance(s) CCT/Code).`
            );
          } catch (err) {
            onNotify?.(
              `Erreur lecture PDF Métré Récapitulatif : ${err instanceof Error ? err.message : 'PDF illisible'}`
            );
          }
        };

        return (
          <div className="space-y-4">
            {/* 1. Informations Administratives du Marché */}
            <div className="bg-white rounded-lg border border-slate-300/90 overflow-hidden">
              <div className="bg-[#1e3a5f] text-white px-4 py-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-sky-200" />
                  <h2 className="text-xs sm:text-sm font-bold tracking-wide uppercase">
                    Informations administratives du marché
                  </h2>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-sky-100 tabular-nums">
                  <span>
                    OS : <strong className="text-white font-mono">{v2.delais.os || '—'}</strong> · Délai :{' '}
                    <strong className="text-white font-mono">
                      {v2.delais.base} {v2.delais.unite}
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTab(7)}
                    className="no-print px-2 py-0.5 rounded bg-white/15 hover:bg-white/25 text-white font-semibold cursor-pointer"
                  >
                    Gérer délais →
                  </button>
                </div>
              </div>

              <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                    N° de marché
                  </label>
                  <input
                    type="text"
                    value={v2.infosAdministratives.marche}
                    onChange={(e) =>
                      updateV2(
                        (prev) => ({
                          ...prev,
                          nomProjet: e.target.value,
                          infosAdministratives: {
                            ...prev.infosAdministratives,
                            marche: e.target.value,
                          },
                        }),
                        'meta',
                        { debounceMs: 500 }
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 text-slate-900 font-semibold focus:border-[#0B4499] focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                    Intitulé des travaux
                  </label>
                  <input
                    type="text"
                    value={v2.infosAdministratives.intitule}
                    onChange={(e) =>
                      updateV2(
                        (prev) => ({
                          ...prev,
                          infosAdministratives: {
                            ...prev.infosAdministratives,
                            intitule: e.target.value,
                          },
                        }),
                        'meta',
                        { debounceMs: 500 }
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 text-slate-900 font-medium focus:border-[#0B4499] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                    Maître d’ouvrage
                  </label>
                  <input
                    type="text"
                    value={v2.infosAdministratives.mo}
                    onChange={(e) =>
                      updateV2(
                        (prev) => ({
                          ...prev,
                          infosAdministratives: { ...prev.infosAdministratives, mo: e.target.value },
                        }),
                        'meta',
                        { debounceMs: 500 }
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 text-slate-900 focus:border-[#0B4499] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                    Auteur de projet
                  </label>
                  <input
                    type="text"
                    value={v2.infosAdministratives.auteur}
                    onChange={(e) =>
                      updateV2(
                        (prev) => ({
                          ...prev,
                          infosAdministratives: {
                            ...prev.infosAdministratives,
                            auteur: e.target.value,
                          },
                        }),
                        'meta',
                        { debounceMs: 500 }
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 text-slate-900 focus:border-[#0B4499] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                    Entrepreneur
                  </label>
                  <input
                    type="text"
                    value={v2.infosAdministratives.entrepreneur}
                    onChange={(e) =>
                      updateV2(
                        (prev) => ({
                          ...prev,
                          infosAdministratives: {
                            ...prev.infosAdministratives,
                            entrepreneur: e.target.value,
                          },
                        }),
                        'meta',
                        { debounceMs: 500 }
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 text-slate-900 focus:border-[#0B4499] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                    Lieu des travaux
                  </label>
                  <input
                    type="text"
                    value={v2.infosAdministratives.lieu}
                    onChange={(e) =>
                      updateV2(
                        (prev) => ({
                          ...prev,
                          infosAdministratives: { ...prev.infosAdministratives, lieu: e.target.value },
                        }),
                        'meta',
                        { debounceMs: 500 }
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 text-slate-900 focus:border-[#0B4499] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                    Contrôleur des travaux
                  </label>
                  <input
                    type="text"
                    value={v2.infosAdministratives.controleur}
                    onChange={(e) =>
                      updateV2(
                        (prev) => ({
                          ...prev,
                          infosAdministratives: {
                            ...prev.infosAdministratives,
                            controleur: e.target.value,
                          },
                        }),
                        'meta',
                        { debounceMs: 500 }
                      )
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 text-slate-900 focus:border-[#0B4499] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                    Pseudo / Abréviation (JDT)
                  </label>
                  <input
                    type="text"
                    value={v2.pseudo || ''}
                    onChange={(e) =>
                      updateV2(
                        (prev) => ({ ...prev, pseudo: e.target.value }),
                        'meta',
                        { debounceMs: 500 }
                      )
                    }
                    placeholder="Ex: EG-Namur"
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 text-slate-900 focus:border-[#0B4499] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                    Adresse du chantier
                  </label>
                  <input
                    type="text"
                    value={v2.infosAdministratives.adresseChantier || ''}
                    onChange={(e) =>
                      updateV2(
                        (prev) => ({
                          ...prev,
                          infosAdministratives: {
                            ...prev.infosAdministratives,
                            adresseChantier: e.target.value,
                          },
                        }),
                        'meta',
                        { debounceMs: 500 }
                      )
                    }
                    placeholder="Rue / Localité..."
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 text-slate-900 focus:border-[#0B4499] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                    Adresse entrepreneur
                  </label>
                  <input
                    type="text"
                    value={v2.infosAdministratives.entrepriseAdresse || ''}
                    onChange={(e) =>
                      updateV2(
                        (prev) => ({
                          ...prev,
                          infosAdministratives: {
                            ...prev.infosAdministratives,
                            entrepriseAdresse: e.target.value,
                          },
                        }),
                        'meta',
                        { debounceMs: 500 }
                      )
                    }
                    placeholder="Siège / Adresse..."
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 text-slate-900 focus:border-[#0B4499] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                    Horaire chantier
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="time"
                      value={v2.infosAdministratives.horaireDebut || '07:30'}
                      onChange={(e) =>
                        updateV2(
                          (prev) => ({
                            ...prev,
                            infosAdministratives: {
                              ...prev.infosAdministratives,
                              horaireDebut: e.target.value,
                            },
                          }),
                          'meta',
                          { debounceMs: 400 }
                        )
                      }
                      aria-label="Horaire début"
                      className="flex-1 px-2 py-1.5 rounded border border-slate-300 text-slate-900 font-mono focus:border-[#0B4499] focus:outline-none"
                    />
                    <span className="text-slate-400">→</span>
                    <input
                      type="time"
                      value={v2.infosAdministratives.horaireFin || '16:00'}
                      onChange={(e) =>
                        updateV2(
                          (prev) => ({
                            ...prev,
                            infosAdministratives: {
                              ...prev.infosAdministratives,
                              horaireFin: e.target.value,
                            },
                          }),
                          'meta',
                          { debounceMs: 400 }
                        )
                      }
                      aria-label="Horaire fin"
                      className="flex-1 px-2 py-1.5 rounded border border-slate-300 text-slate-900 font-mono focus:border-[#0B4499] focus:outline-none"
                    />
                  </div>
                </div>
                <div className="sm:col-span-2 lg:col-span-3">
                  <label className="block text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-1">
                    Notes administratives / remarques dossier
                  </label>
                  <textarea
                    rows={2}
                    value={v2.infosAdministratives.notes || ''}
                    onChange={(e) =>
                      updateV2(
                        (prev) => ({
                          ...prev,
                          infosAdministratives: {
                            ...prev.infosAdministratives,
                            notes: e.target.value,
                          },
                        }),
                        'meta',
                        { debounceMs: 500 }
                      )
                    }
                    placeholder="Contacts, particularités du marché, remarques administratives..."
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 text-slate-900 focus:border-[#0B4499] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* 2. 8 Cases de Synthèse Financière + Barre d'Avancement */}
            <div className="bg-white rounded-lg border border-slate-300/90 p-4 space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">
                    Marché initial 3P ({all3P.length} p.)
                  </div>
                  <div className="text-sm sm:text-base font-bold font-mono text-slate-900 mt-0.5 tabular-nums">
                    {fmtEur(tot3P)}
                  </div>
                </div>
                <div className="rounded border border-amber-200 bg-amber-50/70 px-3 py-2">
                  <div className="text-[10px] font-bold text-amber-800 uppercase">
                    Avenants & PC ({allAv.length} p.)
                  </div>
                  <div className="text-sm sm:text-base font-bold font-mono text-amber-800 mt-0.5 tabular-nums">
                    {fmtEur(totAv)}
                  </div>
                </div>
                <div className="rounded border border-sky-200 bg-sky-50/80 px-3 py-2">
                  <div className="text-[10px] font-bold text-sky-900 uppercase">
                    Budget révisé (MR)
                  </div>
                  <div className="text-sm sm:text-base font-bold font-mono text-[#0B4499] mt-0.5 tabular-nums">
                    {fmtEur(totGlobal)}
                  </div>
                </div>
                <div className="rounded border border-emerald-200 bg-emerald-50/80 px-3 py-2">
                  <div className="text-[10px] font-bold text-emerald-900 uppercase">
                    EA Validés ({v2.historiqueEA.length})
                  </div>
                  <div className="text-sm sm:text-base font-bold font-mono text-emerald-700 mt-0.5 tabular-nums">
                    {fmtEur(totValide)}
                  </div>
                </div>
                <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">
                    EA en cours
                  </div>
                  <div className="text-sm sm:text-base font-bold font-mono text-sky-700 mt-0.5 tabular-nums">
                    {fmtEur(totEaCours)}
                  </div>
                </div>
                <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">
                    Cumul exécuté
                  </div>
                  <div className="text-sm sm:text-base font-bold font-mono text-slate-900 mt-0.5 tabular-nums">
                    {fmtEur(totCumul)}
                  </div>
                </div>
                <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">
                    Solde restant
                  </div>
                  <div
                    className={`text-sm sm:text-base font-bold font-mono mt-0.5 tabular-nums ${
                      soldeRestant < 0 ? 'text-rose-600' : 'text-slate-900'
                    }`}
                  >
                    {fmtEur(soldeRestant)}
                  </div>
                </div>
                <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">
                    Avancement global
                  </div>
                  <div className="text-sm sm:text-base font-bold font-mono text-[#0B4499] mt-0.5 tabular-nums">
                    {fmtFr(pctAvancement, 1)} %
                  </div>
                </div>
              </div>
              <div className="space-y-1">
                <div className="h-2.5 w-full rounded bg-slate-200 overflow-hidden flex">
                  <div
                    className="h-full bg-emerald-600 transition-all"
                    style={{ width: `${Math.min(100, totGlobal > 0 ? (totValide / totGlobal) * 100 : 0)}%` }}
                    title={`Validé : ${fmtEur(totValide)}`}
                  />
                  <div
                    className="h-full bg-sky-500 transition-all"
                    style={{ width: `${Math.min(100, totGlobal > 0 ? (totEaCours / totGlobal) * 100 : 0)}%` }}
                    title={`En cours : ${fmtEur(totEaCours)}`}
                  />
                </div>
                <div className="flex justify-between text-[11px] text-slate-500">
                  <span>Vert : EA validés · Bleu : EA en cours</span>
                  <span className="font-mono tabular-nums">{fmtFr(pctAvancement, 1)}% du budget révisé</span>
                </div>
              </div>
            </div>

            {/* 3. Zone d'import Drag & Drop Excel 3P + Métré Récapitulatif PDF */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging3P(true);
              }}
              onDragLeave={() => setIsDragging3P(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging3P(false);
                const files = Array.from(e.dataTransfer.files || []);
                const xl = files.find((f) => /\.xlsx?$/i.test(f.name));
                const pdf = files.find((f) => /\.pdf$/i.test(f.name));
                if (xl) void handleExcel3PFile(xl);
                if (pdf) void handleMrPdfFile(pdf);
              }}
              className={`no-print rounded-lg border-2 border-dashed p-3 transition-colors flex flex-wrap items-center justify-between gap-3 ${
                isDragging3P
                  ? 'border-[#0B4499] bg-sky-50'
                  : 'border-slate-300 bg-white'
              }`}
            >
              <div className="flex items-center gap-3 text-xs">
                <div className="w-8 h-8 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
                  <FileSpreadsheet className="w-4 h-4" />
                </div>
                <div>
                  <div className="font-bold text-slate-800">
                    Glissez-déposez ici votre bordereau 3P (.xlsx) ou votre Métré Récapitulatif (.pdf)
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {mrPostes.length > 0
                      ? `Métré Récapitulatif lié : ${mrFileName} (${mrPostes.length} postes extraits)`
                      : 'Extraction automatique des postes, unités, prix unitaires et références CCT Qualiroutes.'}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={excel3PInputRef}
                  type="file"
                  accept=".xlsx,.xls"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleExcel3PFile(f);
                    e.target.value = '';
                  }}
                />
                <input
                  ref={mrPdfInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleMrPdfFile(f);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => excel3PInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-emerald-400 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-bold cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Importer 3P (.XLSX)
                </button>
                <button
                  type="button"
                  onClick={() => mrPdfInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-sky-400 bg-sky-50 hover:bg-sky-100 text-sky-900 text-xs font-bold cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Métré Récapitulatif (.PDF)
                </button>
                {mrPostes.length > 0 && (() => {
                  const mrRep = analyserRapprochement3PMR(v2, mrPostes);
                  const alertCnt = mrRep.ecartsQte + mrRep.absents3p + mrRep.absentsMr;
                  return (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowRapprochementModal(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#0B4499] hover:bg-[#083578] text-white text-xs font-bold cursor-pointer"
                      >
                        <FileCheck2 className="w-3.5 h-3.5" />
                        <span>Contrôle 3P ↔ MR</span>
                        {alertCnt > 0 && (
                          <span className="px-1.5 py-0.2 rounded-full bg-amber-400 text-slate-950 text-[10px] font-extrabold tabular-nums">
                            {alertCnt}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMrPostes([]);
                          setMrFileName('');
                          try {
                            window.localStorage.removeItem(`boc_pc_mr_${activeProject.id}`);
                            window.dispatchEvent(
                              new CustomEvent('boc-mr-updated', {
                                detail: { projectId: activeProject.id },
                              })
                            );
                          } catch {
                            // ignore storage errors
                          }
                          onNotify?.('Métré Récapitulatif retiré de ce chantier.');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-semibold cursor-pointer"
                        title="Dissocier le Métré Récapitulatif lié à ce chantier"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Retirer MR
                      </button>
                    </>
                  );
                })()}
              </div>
            </div>

            {/* Barre de filtrage & options d'impression Bordereaux */}
            <div className="no-print bg-white rounded-lg border border-slate-300/90 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="text"
                  value={bordereauFilter}
                  onChange={(e) => setBordereauFilter(e.target.value)}
                  placeholder="Filtrer poste, réf. CCT ou description…"
                  className="px-2.5 py-1.5 rounded border border-slate-300 text-xs w-60 focus:border-[#0B4499] focus:outline-none"
                />
                <label className="inline-flex items-center gap-1.5 text-slate-700 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bordereauOnlyRemarques}
                    onChange={(e) => setBordereauOnlyRemarques(e.target.checked)}
                  />
                  Avec remarques MR uniquement
                </label>
              </div>
              <label className="inline-flex items-center gap-1.5 text-slate-700 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={hideBordereauPrint}
                  onChange={(e) => setHideBordereauPrint(e.target.checked)}
                />
                Masquer les bordereaux à l’impression
              </label>
            </div>

            {/* 4. SECTION BORDEREAU INITIAL 3P (#section-bordereau) */}
            <div
              id="section-bordereau"
              className={`bg-white rounded-lg border border-slate-300/90 overflow-hidden ${
                hideBordereauPrint ? 'print:hidden' : ''
              }`}
            >
              <div className="bg-slate-50 border-b border-slate-300 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-[#1e3a5f] text-white text-[10px] font-bold uppercase">
                    3P
                  </span>
                  <h2 className="text-sm font-bold text-slate-900">
                    Bordereau du Marché Initial ({all3P.length} postes)
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => openAddPoste('3p')}
                  className="no-print inline-flex items-center gap-1 px-3 py-1.5 rounded bg-[#1e3a5f] hover:bg-[#152a45] text-white text-xs font-bold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Ajouter Poste 3P
                </button>
              </div>

              <div className="overflow-auto max-h-[calc(100vh-145px)] print:overflow-visible print:max-h-none">
                <table className="w-full text-xs border-collapse">
                  <thead className="sticky top-0 z-10 bg-[#1e3a5f] text-white shadow-xs">
                    <tr>
                      <th className="px-2.5 py-2 text-center">Poste</th>
                      <th className="px-2.5 py-2 text-left">Réf. CCT</th>
                      <th className="px-2.5 py-2 text-left">Description</th>
                      <th className="px-2.5 py-2 text-center">U</th>
                      <th className="px-2.5 py-2 text-right">Qté Prév.</th>
                      <th className="px-2.5 py-2 text-right">PU (€)</th>
                      <th className="px-2.5 py-2 text-right">Montant (€)</th>
                      <th className="no-print px-2.5 py-2 text-center">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {all3P
                      .filter((p) => {
                        if (bordereauOnlyRemarques && !(p.remarques || '').trim()) return false;
                        if (!bSearch) return true;
                        return normSearch(
                          `${p.id} ${p.ref || ''} ${p.code || ''} ${p.desc} ${p.remarques || ''}`
                        ).includes(bSearch);
                      })
                      .map((p, idx) => {
                        const remKey = `3p:${p.id}:${idx}`;
                        const remText = p.remarques || '';
                        const hasRem = remText.trim().length > 0;
                        const isEditingRem = editingRemarqueKey === remKey;
                        const showRemRow = hasRem || isEditingRem;
                        return (
                          <React.Fragment key={`3p-${p.id}-${idx}`}>
                            <tr
                              className={`hover:bg-slate-50/90 ${
                                showRemRow ? '' : 'border-b border-slate-200'
                              }`}
                            >
                              <td className="px-2.5 py-1.5 text-center font-bold font-mono text-slate-900">
                                {p.id}
                              </td>
                              <td className="px-2.5 py-1.5 font-mono whitespace-nowrap">
                                {p.ref || p.code ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setQualiroutesState({
                                        open: true,
                                        query: p.ref || p.code || '',
                                      })
                                    }
                                    className="text-[#0B4499] hover:underline font-semibold cursor-pointer"
                                    title="Ouvrir l’article correspondant dans Qualiroutes 2026"
                                  >
                                    {p.ref || p.code}
                                  </button>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                              <td className="px-2.5 py-1.5 text-slate-800">{p.desc}</td>
                              <td className="px-2.5 py-1.5 text-center text-slate-600">{p.u}</td>
                              <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                                {fmtFr(p.qte, 3)}
                              </td>
                              <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                                {fmtFr(p.pu, 2)}
                              </td>
                              <td className="px-2.5 py-1.5 text-right font-mono font-semibold text-slate-900 tabular-nums">
                                {fmtEur(calcMt(p.qte, p.pu))}
                              </td>
                              <td className="no-print px-2.5 py-1.5 text-center whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingRemarqueKey(remKey);
                                    setRemarqueDraft(remText);
                                  }}
                                  className={`p-1 cursor-pointer ${
                                    hasRem
                                      ? 'text-[#0B4499] hover:text-[#083578]'
                                      : 'text-slate-400 hover:text-[#0B4499]'
                                  }`}
                                  title={
                                    hasRem
                                      ? 'Modifier la remarque MR'
                                      : 'Ajouter une remarque MR'
                                  }
                                >
                                  <MessageSquare className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditPoste('3p', p)}
                                  className="p-1 text-slate-500 hover:text-blue-700 cursor-pointer"
                                  title="Modifier"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => deletePoste('3p', p.id)}
                                  className="p-1 text-slate-500 hover:text-rose-600 cursor-pointer"
                                  title="Supprimer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                            {showRemRow && (
                              <tr className="bg-sky-50/55 border-b border-slate-200">
                                <td
                                  colSpan={8}
                                  className="px-3 py-2 border-t border-dashed border-sky-200/80"
                                >
                                  <div className="border-l-4 border-[#0B4499] pl-3">
                                    {isEditingRem ? (
                                      <div className="space-y-1.5">
                                        <div className="text-[10px] font-bold uppercase tracking-wide text-[#0B4499]">
                                          Remarque MR — Poste {p.id}
                                        </div>
                                        <textarea
                                          rows={3}
                                          autoFocus
                                          value={remarqueDraft}
                                          onChange={(e) => setRemarqueDraft(e.target.value)}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Escape') {
                                              setEditingRemarqueKey(null);
                                            } else if (
                                              (e.ctrlKey || e.metaKey) &&
                                              e.key === 'Enter'
                                            ) {
                                              if (remarqueDraft !== remText) {
                                                updatePosteRemarque('3p', p.id, remarqueDraft);
                                              }
                                              setEditingRemarqueKey(null);
                                            }
                                          }}
                                          placeholder="Saisissez la remarque du Métré Récapitulatif…"
                                          className="w-full px-2.5 py-1.5 rounded border border-sky-300 bg-white text-[11.5px] leading-relaxed text-slate-800 focus:border-[#0B4499] focus:outline-none"
                                        />
                                        <div className="flex items-center gap-2">
                                          <button
                                            type="button"
                                            onClick={() => {
                                              if (remarqueDraft !== remText) {
                                                updatePosteRemarque('3p', p.id, remarqueDraft);
                                              }
                                              setEditingRemarqueKey(null);
                                            }}
                                            className="px-2.5 py-1 rounded bg-[#0B4499] hover:bg-[#083578] text-white text-[11px] font-semibold cursor-pointer"
                                          >
                                            Enregistrer
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => setEditingRemarqueKey(null)}
                                            className="px-2.5 py-1 rounded border border-slate-300 bg-white text-slate-700 text-[11px] font-semibold cursor-pointer"
                                          >
                                            Annuler
                                          </button>
                                        </div>
                                      </div>
                                    ) : (
                                      <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0 flex-1 text-[11.5px] leading-relaxed text-slate-800 whitespace-pre-wrap break-words">
                                          <span className="inline-block mr-2 px-1.5 py-0.5 rounded bg-sky-100 text-[#0B4499] text-[10px] font-bold uppercase align-baseline">
                                            Remarque MR
                                          </span>
                                          {remText}
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingRemarqueKey(remKey);
                                            setRemarqueDraft(remText);
                                          }}
                                          className="no-print shrink-0 text-[11px] font-semibold text-[#0B4499] hover:underline cursor-pointer"
                                        >
                                          Modifier
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    {all3P.length === 0 && (
                      <tr>
                        <td colSpan={8} className="px-4 py-6 text-center text-slate-400">
                          Aucun poste 3P. Glissez un fichier Excel 3P ci-dessus ou cliquez sur « Ajouter Poste 3P ».
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {all3P.length > 0 && (
                    <tfoot>
                      <tr className="bg-slate-100 border-t-2 border-slate-300 font-bold text-slate-900">
                        <td colSpan={6} className="px-3 py-2 text-right uppercase text-[11px]">
                          Total Marché Initial 3P (HTVA) :
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums text-[#1e3a5f]">
                          {fmtEur(tot3P)}
                        </td>
                        <td className="no-print" />
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>

            {/* 5. SECTION AVENANTS & PRIX CONVENUS (#section-avenants) */}
            <div
              id="section-avenants"
              className={`bg-white rounded-lg border border-slate-300/90 overflow-hidden ${
                hideBordereauPrint ? 'print:hidden' : ''
              }`}
            >
              <div className="bg-amber-50/70 border-b border-amber-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-amber-600 text-white text-[10px] font-bold uppercase">
                    AV / PC
                  </span>
                  <h2 className="text-sm font-bold text-slate-900">
                    Avenants & Prix Convenus ({allAv.length} postes)
                  </h2>
                </div>
                <div className="no-print flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openAddPoste('avenant', 'AV1 - Avenant 1')}
                    className="px-2.5 py-1.5 rounded bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold cursor-pointer"
                  >
                    + AV1
                  </button>
                  <button
                    type="button"
                    onClick={() => openAddPoste('avenant', 'AV2 - Avenant 2')}
                    className="px-2.5 py-1.5 rounded bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold cursor-pointer"
                  >
                    + AV2
                  </button>
                  <button
                    type="button"
                    onClick={() => openAddPoste('avenant', 'AV3 - Avenant 3')}
                    className="px-2.5 py-1.5 rounded bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold cursor-pointer"
                  >
                    + AV3
                  </button>
                  <button
                    type="button"
                    onClick={() => openAddPoste('avenant', 'PC - Prix Convenu')}
                    className="px-2.5 py-1.5 rounded bg-orange-700 hover:bg-orange-600 text-white text-xs font-bold cursor-pointer"
                  >
                    + PC
                  </button>
                </div>
              </div>

              <div className="overflow-auto max-h-[calc(100vh-145px)] print:overflow-visible print:max-h-none">
                <table className="w-full text-xs border-collapse">
                  <thead className="sticky top-0 z-10 bg-slate-800 text-white shadow-xs">
                    <tr>
                      <th className="px-2.5 py-2 text-center">Type</th>
                      <th className="px-2.5 py-2 text-center">Poste</th>
                      <th className="px-2.5 py-2 text-left">Réf. CCT</th>
                      <th className="px-2.5 py-2 text-left">Description</th>
                      <th className="px-2.5 py-2 text-center">U</th>
                      <th className="px-2.5 py-2 text-right">Qté Prév.</th>
                      <th className="px-2.5 py-2 text-right">PU (€)</th>
                      <th className="px-2.5 py-2 text-right">Montant (€)</th>
                      <th className="no-print px-2.5 py-2 text-center">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {allAv
                      .filter((p) => {
                        if (bordereauOnlyRemarques && !(p.remarques || '').trim()) return false;
                        if (!bSearch) return true;
                        return normSearch(
                          `${p.id} ${p.type || ''} ${p.ref || ''} ${p.code || ''} ${p.desc} ${p.remarques || ''}`
                        ).includes(bSearch);
                      })
                      .map((p, idx) => {
                        const remKey = `avenant:${p.id}:${idx}`;
                        const remText = p.remarques || '';
                        const hasRem = remText.trim().length > 0;
                        const isEditingRem = editingRemarqueKey === remKey;
                        const showRemRow = hasRem || isEditingRem;
                        return (
                          <React.Fragment key={`av-${p.id}-${idx}`}>
                            <tr
                              className={`hover:bg-amber-50/40 ${
                                showRemRow ? '' : 'border-b border-slate-200'
                              }`}
                            >
                              <td className="px-2.5 py-1.5 text-center whitespace-nowrap">
                                <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold">
                                  {p.type?.split(' ')[0] || 'AV'}
                                </span>
                              </td>
                              <td className="px-2.5 py-1.5 text-center font-bold font-mono text-slate-900">
                                {p.id}
                              </td>
                              <td className="px-2.5 py-1.5 font-mono whitespace-nowrap">
                                {p.ref || p.code ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setQualiroutesState({
                                        open: true,
                                        query: p.ref || p.code || '',
                                      })
                                    }
                                    className="text-[#0B4499] hover:underline font-semibold cursor-pointer"
                                  >
                                    {p.ref || p.code}
                                  </button>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>
                              <td className="px-2.5 py-1.5 text-slate-800">{p.desc}</td>
                              <td className="px-2.5 py-1.5 text-center text-slate-600">{p.u}</td>
                              <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                                {fmtFr(p.qte, 3)}
                              </td>
                              <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                                {fmtFr(p.pu, 2)}
                              </td>
                              <td className="px-2.5 py-1.5 text-right font-mono font-semibold text-amber-800 tabular-nums">
                                {fmtEur(calcMt(p.qte, p.pu))}
                              </td>
                              <td className="no-print px-2.5 py-1.5 text-center whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingRemarqueKey(remKey);
                                    setRemarqueDraft(remText);
                                  }}
                                  className={`p-1 cursor-pointer ${
                                    hasRem
                                      ? 'text-amber-700 hover:text-amber-900'
                                      : 'text-slate-400 hover:text-amber-700'
                                  }`}
                                  title={
                                    hasRem
                                      ? 'Modifier la remarque MR'
                                      : 'Ajouter une remarque MR'
                                  }
                                >
                                  <MessageSquare className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditPoste('avenant', p)}
                                  className="p-1 text-slate-500 hover:text-blue-700 cursor-pointer"
                                  title="Modifier"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => deletePoste('avenant', p.id)}
                                  className="p-1 text-slate-500 hover:text-rose-600 cursor-pointer"
                                  title="Supprimer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                            {showRemRow && (
                              <tr className="bg-amber-50/55 border-b border-slate-200">
                                <td
                                  colSpan={9}
                                  className="px-3 py-2 border-t border-dashed border-amber-200/90"
                                >
                                  <div className="border-l-4 border-amber-600 pl-3">
                                    {isEditingRem ? (
                                      <div className="space-y-1.5">
                                        <div className="text-[10px] font-bold uppercase tracking-wide text-amber-800">
                                          Remarque MR — Poste {p.id}
                                        </div>
                                        <textarea
                                          rows={3}
                                          autoFocus
                                          value={remarqueDraft}
                                          onChange={(e) => setRemarqueDraft(e.target.value)}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Escape') {
                                              setEditingRemarqueKey(null);
                                            } else if (
                                              (e.ctrlKey || e.metaKey) &&
                                              e.key === 'Enter'
                                            ) {
                                              if (remarqueDraft !== remText) {
                                                updatePosteRemarque('avenant', p.id, remarqueDraft);
                                              }
                                              setEditingRemarqueKey(null);
                                            }
                                          }}
                                          placeholder="Saisissez la remarque du Métré Récapitulatif…"
                                          className="w-full px-2.5 py-1.5 rounded border border-amber-300 bg-white text-[11.5px] leading-relaxed text-slate-800 focus:border-amber-600 focus:outline-none"
                                        />
                                        <div className="flex items-center gap-2">
                                          <button
                                            type="button"
                                            onClick={() => {
                                              if (remarqueDraft !== remText) {
                                                updatePosteRemarque('avenant', p.id, remarqueDraft);
                                              }
                                              setEditingRemarqueKey(null);
                                            }}
                                            className="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold cursor-pointer"
                                          >
                                            Enregistrer
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => setEditingRemarqueKey(null)}
                                            className="px-2.5 py-1 rounded border border-slate-300 bg-white text-slate-700 text-[11px] font-semibold cursor-pointer"
                                          >
                                            Annuler
                                          </button>
                                        </div>
                                      </div>
                                    ) : (
                                      <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0 flex-1 text-[11.5px] leading-relaxed text-slate-800 whitespace-pre-wrap break-words">
                                          <span className="inline-block mr-2 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-bold uppercase align-baseline">
                                            Remarque MR
                                          </span>
                                          {remText}
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingRemarqueKey(remKey);
                                            setRemarqueDraft(remText);
                                          }}
                                          className="no-print shrink-0 text-[11px] font-semibold text-amber-800 hover:underline cursor-pointer"
                                        >
                                          Modifier
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    {allAv.length === 0 && (
                      <tr>
                        <td colSpan={9} className="px-4 py-5 text-center text-slate-400">
                          Aucun avenant ou prix convenu encodé. Utilisez les boutons + AV1, + AV2, + AV3 ou + PC ci-dessus.
                        </td>
                      </tr>
                    )}
                  </tbody>
                  <tfoot>
                    {allAv.length > 0 && (() => {
                      const buckets = new Map<string, number>();
                      allAv.forEach((a) => {
                        const raw = (a.type || 'Autre').trim();
                        const tag = /^AV1/i.test(raw)
                          ? 'AV1 — Avenant 1'
                          : /^AV2/i.test(raw)
                          ? 'AV2 — Avenant 2'
                          : /^AV3/i.test(raw)
                          ? 'AV3 — Avenant 3'
                          : /^PC/i.test(raw)
                          ? 'PC — Prix Convenus'
                          : raw || 'Avenant / PC';
                        buckets.set(tag, (buckets.get(tag) || 0) + calcMt(a.qte, a.pu));
                      });
                      if (buckets.size <= 1) return null;
                      return Array.from(buckets.entries()).map(([lbl, sub]) => (
                        <tr
                          key={lbl}
                          className="bg-amber-50/40 border-t border-amber-200/70 text-[11px] font-semibold text-amber-900"
                        >
                          <td colSpan={7} className="px-3 py-1.5 text-right">
                            Sous-total {lbl} :
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                            {fmtEur(sub)}
                          </td>
                          <td className="no-print" />
                        </tr>
                      ));
                    })()}
                    <tr className="bg-amber-50/80 border-t-2 border-amber-200 font-bold text-slate-900">
                      <td colSpan={7} className="px-3 py-2 text-right uppercase text-[11px]">
                        Total Avenants & Prix Convenus (HTVA) :
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums text-amber-800">
                        {fmtEur(totAv)}
                      </td>
                      <td className="no-print" />
                    </tr>
                    <tr className="bg-[#1e3a5f] text-white font-bold">
                      <td colSpan={7} className="px-3 py-2 text-right uppercase text-[11px]">
                        Budget Global Révisé (3P + Avenants / PC) :
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums text-sm">
                        {fmtEur(totGlobal)}
                      </td>
                      <td className="no-print" />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </div>
        );
      }

      // -------------------------------------------------------------------
      // TAB 2 : ENCODAGE TRONÇONS
      // -------------------------------------------------------------------
      case 2: {
        const troncons = v2.tronconsEgout || [];
        const getNextAutoRef = () => {
          let c = (v2.compteurTroncons || troncons.length || 0) + 1;
          while (troncons.some((x) => x.ref === `L${c}`)) c++;
          return `L${c}`;
        };
        const nextAutoRef = getNextAutoRef();
        const formWithRef: PcTronconV2 = tronconForm;

        const NATURES_TUYAU = ['BA', 'BNA', 'B', 'Fonte', 'FT', 'PVC', 'PP', 'PEHD', 'Grès', 'GR'];
        const MILIEUX_OPTIONS: Array<{ value: string; label: string }> = [
          { value: 'VC', label: 'VC' },
          { value: 'TN', label: 'TN' },
          { value: 'VE', label: 'VE' },
        ];
        const REMBLAIS_OPTIONS = [
          'Terrain Naturel',
          'Empierrement 0/32',
          'Sable-ciment',
          'Béton maigre',
          'Terre chaulée',
          'Apport extérieur',
        ];
        const D9000_FORM_OPTIONS = ['', ...TYPES_TERRES_D9000, 'Bitumineux / Fraisats'];

        const lookupNode = (nodeRaw: string, side: 'amo' | 'ava') => {
          const target = normSearch(nodeRaw);
          if (!target) return;
          let foundProf: number | null = null;
          let foundCv: { dint: number; h: number } | null = null;
          for (const t of troncons) {
            if (normSearch(t.de) === target) {
              foundProf = t.p_amo;
              if (t.cvAmo && (t.cvAmo.dint > 0 || t.cvAmo.h > 0)) foundCv = t.cvAmo;
            }
            if (normSearch(t.a) === target) {
              foundProf = t.p_ava;
              if (t.cvAva && (t.cvAva.dint > 0 || t.cvAva.h > 0)) foundCv = t.cvAva;
            }
          }
          if (foundProf === null && !foundCv) return;
          setTronconForm((prev) => {
            const next = { ...prev };
            if (side === 'amo') {
              if (foundProf !== null) next.p_amo = foundProf;
              if (isCvOrDo(nodeRaw)) {
                next.cvAmo = {
                  dint: foundCv?.dint || 1,
                  h: foundCv?.h || foundProf || next.p_amo || 0,
                };
              }
            } else {
              if (foundProf !== null) next.p_ava = foundProf;
              if (isCvOrDo(nodeRaw)) {
                next.cvAva = {
                  dint: foundCv?.dint || 1,
                  h: foundCv?.h || foundProf || next.p_ava || 0,
                };
              }
            }
            return next;
          });
        };

        const handleLongChange = (val: number) => {
          setTronconForm((prev) => ({
            ...prev,
            long: val,
            rocheux: prev.rocheux && syncLongueur ? { ...prev.rocheux, l: val } : prev.rocheux,
            compact: prev.compact && syncLongueur ? { ...prev.compact, l: val } : prev.compact,
            remplacement:
              prev.remplacement && syncLongueur ? { ...prev.remplacement, l: val } : prev.remplacement,
            blindage: prev.blindage && syncLongueur ? { ...prev.blindage, l: val } : prev.blindage,
          }));
        };

        const handleMilieuFormChange = (m: string) => {
          setTronconForm((prev) =>
            m === 'TN'
              ? { ...prev, milieu: m, sf: 0, fond: 0, rev: 0.3, epExist: 0.3 }
              : { ...prev, milieu: m }
          );
        };

        const buildChainedTronconForm = (source: PcTronconV2, newRef: string): PcTronconV2 =>
          normalizePcTroncon(
            {
              ...createEmptyTronconForm(newRef, (v2.ordreTroncons || troncons.length) + 1),
              de: source.a.trim(),
              a: '',
              long: 0,
              p_amo: source.p_ava || 0,
              p_ava: source.p_ava || 0,
              sf: source.sf,
              fond: source.fond,
              rev: source.rev,
              epExist: source.epExist,
              natureTuyau: source.natureTuyau,
              dn: source.dn,
              diamExt: source.diamExt,
              milieu: normalizeMilieuCode(source.milieu),
              remblaiType: source.remblaiType,
              chauxPourcent: source.chauxPourcent,
              d9000Type: source.d9000Type,
              avecEnrobage: source.avecEnrobage,
              fait: true,
              cvAmo: isCvOrDo(source.a)
                ? {
                    dint: source.cvAva?.dint || 1,
                    h: source.cvAva?.h || source.p_ava || 0,
                  }
                : { dint: 1, h: 0 },
              cvAva: { dint: 1, h: 0 },
            },
            troncons.length
          );

        const handleChainFrom = (source: PcTronconV2) => {
          const chainedRef = getNextAutoRef();
          setEditingTronconRef(null);
          setTronconForm(buildChainedTronconForm(source, chainedRef));
          onNotify?.(
            `Enchaîné depuis ${source.a || source.ref} (P. départ ${Number(source.p_ava || 0).toFixed(2)} m).`
          );
        };

        const submitTronconForm = (chainNext: boolean) => {
          const refClean = (formWithRef.ref || nextAutoRef).trim();
          if (!formWithRef.de.trim() || !formWithRef.a.trim()) {
            onNotify?.('Veuillez renseigner les nœuds De et À.');
            return;
          }
          if (editingTronconRef) {
            const idx = troncons.findIndex((t) => t.ref === editingTronconRef);
            const saved = normalizePcTroncon({ ...formWithRef, ref: refClean }, Math.max(0, idx));
            updateV2(
              (prev) => ({
                ...prev,
                tronconsEgout: prev.tronconsEgout.map((t) =>
                  t.ref === editingTronconRef ? saved : t
                ),
              }),
              'troncons'
            );
            onNotify?.(`Tronçon ${refClean} mis à jour.`);
            setEditingTronconRef(null);
            setTronconForm(createEmptyTronconForm(nextAutoRef, (v2.ordreTroncons || troncons.length) + 1));
            return;
          }
          if (troncons.some((t) => t.ref === refClean)) {
            onNotify?.(`La référence ${refClean} existe déjà.`);
            return;
          }
          const nextOrd = (v2.ordreTroncons || troncons.length) + 1;
          const nextNum = Math.max(v2.compteurTroncons || 0, troncons.length) + 1;
          const newSeg = normalizePcTroncon(
            { ...formWithRef, ref: refClean, ordreEncodage: nextOrd },
            troncons.length
          );
          updateV2(
            (prev) => ({
              ...prev,
              compteurTroncons: nextNum,
              ordreTroncons: nextOrd,
              tronconsEgout: [...prev.tronconsEgout, newSeg],
            }),
            'troncons'
          );
          let following = Math.max(nextNum, troncons.length + 1) + 1;
          while (troncons.some((x) => x.ref === `L${following}`) || `L${following}` === refClean) {
            following++;
          }
          if (chainNext) {
            setTronconForm(buildChainedTronconForm(newSeg, `L${following}`));
            onNotify?.(`Tronçon ${refClean} injecté — prêt pour le suivant depuis ${newSeg.a}.`);
          } else {
            setTronconForm(createEmptyTronconForm(`L${following}`, nextOrd + 1));
            onNotify?.(`Tronçon ${refClean} injecté dans le chantier.`);
          }
        };

        const tSearchQ = normSearch(tronconSearch);
        const sortedTroncons = troncons
          .map((t, origIdx) => ({ t, origIdx }))
          .filter(({ t }) => {
            if (!tSearchQ) return true;
            return normSearch(`${t.ref} ${t.de} ${t.a} ${t.natureTuyau} ${t.milieu}`).includes(tSearchQ);
          })
          .sort((a, b) => {
            if (tronconSort === 'ref_asc') return a.t.ref.localeCompare(b.t.ref, 'fr', { numeric: true });
            if (tronconSort === 'ref_desc') return b.t.ref.localeCompare(a.t.ref, 'fr', { numeric: true });
            if (tronconSort === 'de_asc') return (a.t.de || '').localeCompare(b.t.de || '', 'fr', { numeric: true });
            return (a.t.ordreEncodage ?? a.origIdx) - (b.t.ordreEncodage ?? b.origIdx);
          });

        const applyBatchToSelected = () => {
          if (selectedTronconRefs.length === 0) return;
          const setRefs = new Set(selectedTronconRefs);
          updateV2(
            (prev) => ({
              ...prev,
              tronconsEgout: prev.tronconsEgout.map((tr) => {
                if (!setRefs.has(tr.ref)) return tr;
                const next = { ...tr };
                if (batchEdit.milieu) {
                  next.milieu = batchEdit.milieu;
                  if (batchEdit.milieu === 'TN') {
                    next.sf = 0;
                    next.fond = 0;
                    next.rev = 0.3;
                    next.epExist = 0.3;
                  }
                }
                if (batchEdit.remblaiType) next.remblaiType = batchEdit.remblaiType;
                if (batchEdit.d9000Type) {
                  next.d9000Type = batchEdit.d9000Type === '__NONE__' ? '' : batchEdit.d9000Type;
                }
                if (batchEdit.avecEnrobage) next.avecEnrobage = batchEdit.avecEnrobage === 'oui';
                if (batchEdit.fait) next.fait = batchEdit.fait === 'oui';
                return next;
              }),
            }),
            'troncons'
          );
          onNotify?.(`${selectedTronconRefs.length} tronçon(s) mis à jour en lot.`);
          setSelectedTronconRefs([]);
          setBatchEdit({ milieu: '', remblaiType: '', d9000Type: '', avecEnrobage: '', fait: '' });
        };

        const duplicateTroncon = (idx: number) => {
          const src = troncons[idx];
          if (!src) return;
          const nextNum = Math.max(v2.compteurTroncons || 0, troncons.length) + 1;
          const nextOrd = (v2.ordreTroncons || troncons.length) + 1;
          let dupRef = `L${nextNum}`;
          let c = nextNum;
          while (troncons.some((x) => x.ref === dupRef)) {
            c++;
            dupRef = `L${c}`;
          }
          const copy = normalizePcTroncon(
            { ...(JSON.parse(JSON.stringify(src)) as PcTronconV2), ref: dupRef, ordreEncodage: nextOrd },
            troncons.length
          );
          updateV2(
            (prev) => ({
              ...prev,
              compteurTroncons: c,
              ordreTroncons: nextOrd,
              tronconsEgout: [...prev.tronconsEgout, copy],
            }),
            'troncons'
          );
          onNotify?.(`Tronçon dupliqué sous ${dupRef}.`);
        };

        const moveTroncon = (idx: number, dir: -1 | 1) => {
          const target = idx + dir;
          if (target < 0 || target >= troncons.length) return;
          updateV2((prev) => {
            const arr = [...prev.tronconsEgout];
            const tmp = arr[idx];
            arr[idx] = arr[target];
            arr[target] = tmp;
            return {
              ...prev,
              tronconsEgout: arr.map((t, i) => ({ ...t, ordreEncodage: i + 1 })),
            };
          }, 'troncons');
        };

        const liveCalc = calcTronconMetrics(formWithRef);
        const ltTheo = calcLtAuto(formWithRef.dn, formWithRef.diamExt);
        const totalLong = troncons.reduce((s, t) => s + (t.fait ? t.long || 0 : 0), 0);
        const totalFouille = troncons.reduce(
          (s, t) => s + (t.fait ? calcTronconMetrics(t).v_fouille : 0),
          0
        );
        const totalExced = troncons.reduce(
          (s, t) => s + (t.fait ? calcTronconMetrics(t).v_exced : 0),
          0
        );

        return (
          <div className="space-y-3.5">
            <div className="bg-white rounded-lg border border-slate-300/90 p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Encodage des tronçons d’égouttage ({troncons.length})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  Longueur réalisée : <strong className="font-mono text-slate-900">{fmtFr(totalLong, 2)} m</strong> · Fouille :{' '}
                  <strong className="font-mono text-slate-900">{fmtFr(totalFouille, 2)} m³</strong> · Terres excédentaires :{' '}
                  <strong className="font-mono text-amber-800">{fmtFr(totalExced, 2)} m³</strong>
                </p>
              </div>
              <div className="no-print flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowCvPreEncodeModal(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-emerald-700" />
                  Pré-encoder CV
                </button>
                <button
                  type="button"
                  onClick={() => setShowConfigBulkModal({ open: true, kind: 'voirie' })}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-sky-300 bg-sky-50 hover:bg-sky-100 text-sky-900 text-xs font-semibold cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  Config. Voirie
                </button>
                <button
                  type="button"
                  onClick={() => setShowConfigBulkModal({ open: true, kind: 'demolition' })}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  Config. Démolition
                </button>
                <button
                  type="button"
                  onClick={() => void exportEncodageTronconsExcel(v2)}
                  disabled={troncons.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Export Encodage Excel
                </button>
              </div>
            </div>

            <div className="flex flex-col lg:flex-row gap-4 items-start">
              {/* Formulaire gauche sticky complet */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitTronconForm(false);
                }}
                className="no-print w-full lg:w-[410px] shrink-0 bg-white border border-slate-300/90 rounded-lg p-3.5 space-y-2.5 text-xs lg:sticky lg:top-[116px] shadow-2xs"
              >
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <h3 className="font-bold text-slate-900">
                    {editingTronconRef ? `Modifier tronçon ${editingTronconRef}` : 'Nouveau tronçon'}
                  </h3>
                  {editingTronconRef && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTronconRef(null);
                        setTronconForm(createEmptyTronconForm(nextAutoRef, (v2.ordreTroncons || troncons.length) + 1));
                      }}
                      className="text-[11px] text-slate-500 hover:text-slate-900 cursor-pointer"
                    >
                      Annuler édition
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Réf.</label>
                    <input
                      type="text"
                      value={formWithRef.ref}
                      onChange={(e) => setTronconForm({ ...formWithRef, ref: e.target.value })}
                      className="w-full px-2 py-1 font-mono font-bold rounded border border-slate-300 bg-slate-50"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">De (Amont)</label>
                    <input
                      type="text"
                      required
                      value={formWithRef.de}
                      onChange={(e) => setTronconForm({ ...formWithRef, de: e.target.value })}
                      onBlur={(e) => lookupNode(e.target.value, 'amo')}
                      placeholder="ex: CV 101"
                      className="w-full px-2 py-1 rounded border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">À (Aval)</label>
                    <input
                      type="text"
                      required
                      value={formWithRef.a}
                      onChange={(e) => setTronconForm({ ...formWithRef, a: e.target.value })}
                      onBlur={(e) => lookupNode(e.target.value, 'ava')}
                      placeholder="ex: CV 102"
                      className="w-full px-2 py-1 rounded border border-slate-300 bg-white"
                    />
                  </div>
                </div>

                {/* Ouvrages d'extrémités CV/DO */}
                {(isCvOrDo(formWithRef.de) || isCvOrDo(formWithRef.a)) && (
                  <div className="rounded border border-sky-200 bg-sky-50/70 p-2 space-y-1.5">
                    <div className="text-[10px] font-bold uppercase text-sky-900">
                      Ouvrages d’extrémités (déduction L nette & volume CV)
                    </div>
                    {isCvOrDo(formWithRef.de) && (
                      <div className="grid grid-cols-3 gap-2 items-center">
                        <span className="text-[11px] font-semibold truncate text-slate-700">{formWithRef.de}</span>
                        <input
                          type="number"
                          step="0.1"
                          placeholder="∅int (m)"
                          value={formWithRef.cvAmo?.dint || ''}
                          onChange={(e) =>
                            setTronconForm({
                              ...formWithRef,
                              cvAmo: { ...formWithRef.cvAmo, dint: parseFloat(e.target.value) || 0 },
                            })
                          }
                          title="Diamètre intérieur (m)"
                          className="px-2 py-1 font-mono text-right rounded border border-slate-300 bg-white"
                        />
                        <input
                          type="number"
                          step="0.01"
                          placeholder="H (m)"
                          value={formWithRef.cvAmo?.h || ''}
                          onChange={(e) =>
                            setTronconForm({
                              ...formWithRef,
                              cvAmo: { ...formWithRef.cvAmo, h: parseFloat(e.target.value) || 0 },
                            })
                          }
                          title="Hauteur ouvrage (m)"
                          className="px-2 py-1 font-mono text-right rounded border border-slate-300 bg-white"
                        />
                      </div>
                    )}
                    {isCvOrDo(formWithRef.a) && (
                      <div className="grid grid-cols-3 gap-2 items-center">
                        <span className="text-[11px] font-semibold truncate text-slate-700">{formWithRef.a}</span>
                        <input
                          type="number"
                          step="0.1"
                          placeholder="∅int (m)"
                          value={formWithRef.cvAva?.dint || ''}
                          onChange={(e) =>
                            setTronconForm({
                              ...formWithRef,
                              cvAva: { ...formWithRef.cvAva, dint: parseFloat(e.target.value) || 0 },
                            })
                          }
                          title="Diamètre intérieur (m)"
                          className="px-2 py-1 font-mono text-right rounded border border-slate-300 bg-white"
                        />
                        <input
                          type="number"
                          step="0.01"
                          placeholder="H (m)"
                          value={formWithRef.cvAva?.h || ''}
                          onChange={(e) =>
                            setTronconForm({
                              ...formWithRef,
                              cvAva: { ...formWithRef.cvAva, h: parseFloat(e.target.value) || 0 },
                            })
                          }
                          title="Hauteur ouvrage (m)"
                          className="px-2 py-1 font-mono text-right rounded border border-slate-300 bg-white"
                        />
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <div className="flex items-center justify-between mb-0.5">
                      <label className="text-[10px] font-bold uppercase text-slate-500">Long (m)</label>
                      <label className="inline-flex items-center gap-1 text-[10px] text-slate-500 cursor-pointer" title="Synchroniser la longueur des terrains particuliers">
                        <input
                          type="checkbox"
                          checked={syncLongueur}
                          onChange={(e) => setSyncLongueur(e.target.checked)}
                        />
                        Sync
                      </label>
                    </div>
                    <input
                      type="number"
                      step="0.01"
                      value={formWithRef.long || ''}
                      onChange={(e) => handleLongChange(parseFloat(e.target.value) || 0)}
                      className="w-full px-2 py-1 font-mono text-right rounded border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">P. amont (m)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={formWithRef.p_amo || ''}
                      onChange={(e) => setTronconForm({ ...formWithRef, p_amo: parseFloat(e.target.value) || 0 })}
                      className="w-full px-2 py-1 font-mono text-right rounded border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">P. aval (m)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={formWithRef.p_ava || ''}
                      onChange={(e) => setTronconForm({ ...formWithRef, p_ava: parseFloat(e.target.value) || 0 })}
                      className="w-full px-2 py-1 font-mono text-right rounded border border-slate-300 bg-white"
                    />
                  </div>
                </div>

                {/* Tuyau & Lt */}
                <div className="grid grid-cols-4 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Nature</label>
                    <select
                      value={formWithRef.natureTuyau}
                      onChange={(e) => setTronconForm({ ...formWithRef, natureTuyau: e.target.value })}
                      className="w-full px-1.5 py-1 rounded border border-slate-300 bg-white"
                    >
                      {NATURES_TUYAU.map((n) => (
                        <option key={n} value={n}>{n}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">DN (mm)</label>
                    <input
                      type="number"
                      value={formWithRef.dn || ''}
                      onChange={(e) => setTronconForm({ ...formWithRef, dn: parseInt(e.target.value, 10) || 0 })}
                      className="w-full px-2 py-1 font-mono text-right rounded border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Ø ext (mm)</label>
                    <input
                      type="number"
                      value={formWithRef.diamExt || ''}
                      onChange={(e) => setTronconForm({ ...formWithRef, diamExt: parseInt(e.target.value, 10) || 0 })}
                      className="w-full px-2 py-1 font-mono text-right rounded border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Lt forcé</label>
                    <input
                      type="number"
                      step="0.01"
                      placeholder={(Number.isFinite(ltTheo) ? ltTheo : 0).toFixed(3)}
                      value={formWithRef.lt_force ?? ''}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        setTronconForm({ ...formWithRef, lt_force: !isNaN(v) && v > 0 ? v : null });
                      }}
                      className="w-full px-2 py-1 font-mono text-right rounded border border-slate-300 bg-white"
                    />
                  </div>
                </div>

                {/* Terrains particuliers */}
                <div className="space-y-1.5 border border-slate-200 rounded-lg p-2.5 bg-slate-50/60">
                  <div className="flex flex-wrap gap-x-3 gap-y-1.5">
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(formWithRef.rocheux)}
                        onChange={(e) =>
                          setTronconForm({
                            ...formWithRef,
                            rocheux: e.target.checked ? { l: formWithRef.long || 0, p: 0.3 } : null,
                          })
                        }
                      />
                      <span>Rocheux</span>
                    </label>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(formWithRef.compact)}
                        onChange={(e) =>
                          setTronconForm({
                            ...formWithRef,
                            compact: e.target.checked ? { l: formWithRef.long || 0, p: 0.5 } : null,
                          })
                        }
                      />
                      <span>Compact</span>
                    </label>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(formWithRef.remplacement)}
                        onChange={(e) =>
                          setTronconForm({
                            ...formWithRef,
                            remplacement: e.target.checked ? { l: formWithRef.long || 0, p: 0.4 } : null,
                          })
                        }
                      />
                      <span>Rempl. sol</span>
                    </label>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(formWithRef.blindage)}
                        onChange={(e) =>
                          setTronconForm({
                            ...formWithRef,
                            blindage: e.target.checked ? { l: formWithRef.long || 0, p: 1.5 } : null,
                          })
                        }
                      />
                      <span>Blindage</span>
                    </label>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(formWithRef.avecEnrobage)}
                        onChange={(e) => setTronconForm({ ...formWithRef, avecEnrobage: e.target.checked })}
                      />
                      <span>Enrobage</span>
                    </label>
                  </div>
                  {(
                    [
                      ['rocheux', 'Rocheux (L, P)'],
                      ['compact', 'Compact (L, P)'],
                      ['remplacement', 'Rempl. sol (L, P)'],
                      ['blindage', 'Blindage (L, P)'],
                    ] as const
                  ).map(([zKey, zLabel]) => {
                    const zone = formWithRef[zKey];
                    if (!zone) return null;
                    return (
                      <div key={zKey} className="grid grid-cols-3 gap-2 items-center pt-1">
                        <span className="text-[11px] text-slate-600">{zLabel}</span>
                        <input
                          type="number"
                          step="0.01"
                          value={zone.l}
                          onChange={(e) =>
                            setTronconForm({
                              ...formWithRef,
                              [zKey]: { ...zone, l: parseFloat(e.target.value) || 0 },
                            })
                          }
                          className="px-2 py-0.5 font-mono text-right rounded border border-slate-300 bg-white"
                        />
                        <input
                          type="number"
                          step="0.01"
                          value={zone.p}
                          onChange={(e) =>
                            setTronconForm({
                              ...formWithRef,
                              [zKey]: { ...zone, p: parseFloat(e.target.value) || 0 },
                            })
                          }
                          className="px-2 py-0.5 font-mono text-right rounded border border-slate-300 bg-white"
                        />
                      </div>
                    );
                  })}
                </div>

                {/* Milieu & Structure */}
                <div className="grid grid-cols-5 gap-1.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Milieu</label>
                    <select
                      value={normalizeMilieuCode(formWithRef.milieu)}
                      onChange={(e) => handleMilieuFormChange(e.target.value)}
                      className="w-full px-1 py-1 rounded border border-slate-300 bg-white"
                    >
                      {MILIEUX_OPTIONS.map((m) => (
                        <option key={m.value} value={m.value}>{m.label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Ss-F (m)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={formWithRef.sf}
                      onChange={(e) => setTronconForm({ ...formWithRef, sf: parseFloat(e.target.value) || 0 })}
                      className="w-full px-1.5 py-1 font-mono text-right rounded border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Fond. (m)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={formWithRef.fond}
                      onChange={(e) => setTronconForm({ ...formWithRef, fond: parseFloat(e.target.value) || 0 })}
                      className="w-full px-1.5 py-1 font-mono text-right rounded border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Rev. (m)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={formWithRef.rev}
                      onChange={(e) => setTronconForm({ ...formWithRef, rev: parseFloat(e.target.value) || 0 })}
                      className="w-full px-1.5 py-1 font-mono text-right rounded border border-slate-300 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Ép.Ex (m)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={formWithRef.epExist}
                      onChange={(e) => setTronconForm({ ...formWithRef, epExist: parseFloat(e.target.value) || 0 })}
                      className="w-full px-1.5 py-1 font-mono text-right rounded border border-slate-300 bg-white"
                    />
                  </div>
                </div>

                {/* Remblai & D9000 */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Remblai</label>
                    <select
                      value={formWithRef.remblaiType}
                      onChange={(e) => setTronconForm({ ...formWithRef, remblaiType: e.target.value })}
                      className="w-full px-2 py-1 rounded border border-slate-300 bg-white"
                    >
                      {REMBLAIS_OPTIONS.map((r) => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                      {formWithRef.remblaiType && !REMBLAIS_OPTIONS.includes(formWithRef.remblaiType) && (
                        <option value={formWithRef.remblaiType}>{formWithRef.remblaiType}</option>
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">D9000 / CET</label>
                    <select
                      value={formWithRef.d9000Type}
                      onChange={(e) => setTronconForm({ ...formWithRef, d9000Type: e.target.value })}
                      className="w-full px-2 py-1 rounded border border-slate-300 bg-white"
                    >
                      {D9000_FORM_OPTIONS.map((d) => (
                        <option key={d || 'none'} value={d}>{d || 'Aucun'}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {formWithRef.remblaiType === 'Terre chaulée' && (
                  <div className="flex items-center justify-between gap-2 bg-amber-50 border border-amber-200 rounded p-2">
                    <span className="text-[11px] font-medium text-amber-900">Taux de chaux (%)</span>
                    <input
                      type="number"
                      step="0.1"
                      value={formWithRef.chauxPourcent}
                      onChange={(e) =>
                        setTronconForm({ ...formWithRef, chauxPourcent: parseFloat(e.target.value) || 0 })
                      }
                      className="w-20 px-2 py-0.5 font-mono text-right rounded border border-amber-300 bg-white"
                    />
                  </div>
                )}

                {/* Aperçu live calculs */}
                <div className="bg-slate-50 rounded border border-slate-200 p-2 grid grid-cols-2 gap-1 text-[11px] font-mono tabular-nums">
                  <span>
                    Lt eff. : <strong>{fmtFr(liveCalc.Wt, 3)} m</strong>
                  </span>
                  <span>
                    L nette : <strong>{fmtFr(liveCalc.longPose, 2)} m</strong>
                  </span>
                  <span>
                    V. Fouille : <strong>{fmtFr(liveCalc.v_fouille, 3)} m³</strong>
                  </span>
                  <span>
                    V. Excéd. : <strong className="text-amber-800">{fmtFr(liveCalc.v_exced, 3)} m³</strong>
                  </span>
                </div>

                <label className="flex items-center gap-2 font-medium text-slate-700 cursor-pointer pt-0.5">
                  <input
                    type="checkbox"
                    checked={formWithRef.fait}
                    onChange={(e) => setTronconForm({ ...formWithRef, fait: e.target.checked })}
                  />
                  <span>Tronçon Fait (pris en compte dans le carnet)</span>
                </label>

                <div className="flex gap-2 pt-1">
                  {!editingTronconRef && (
                    <button
                      type="button"
                      onClick={() => submitTronconForm(true)}
                      title="Injecte ce tronçon et pré-remplit le suivant depuis le nœud À"
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold rounded bg-[#0B4499] hover:bg-[#09367a] text-white cursor-pointer"
                    >
                      <Link2 className="w-3.5 h-3.5" /> Injecter & Enchaîner
                    </button>
                  )}
                  <button
                    type="submit"
                    className={`${
                      editingTronconRef ? 'flex-1 bg-emerald-700 hover:bg-emerald-600' : 'bg-slate-800 hover:bg-slate-700'
                    } inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold rounded text-white cursor-pointer`}
                  >
                    <Save className="w-3.5 h-3.5" /> {editingTronconRef ? 'Enregistrer' : 'Injecter'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingTronconRef(null);
                      setTronconForm(createEmptyTronconForm(nextAutoRef, (v2.ordreTroncons || troncons.length) + 1));
                    }}
                    className="px-2.5 py-2 text-xs rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
                  >
                    {editingTronconRef ? 'Annuler' : 'RAZ'}
                  </button>
                </div>
              </form>

              {/* Tableau droite */}
              <div className="flex-1 min-w-0 w-full space-y-3">
                <div className="no-print bg-white rounded-lg border border-slate-300/90 p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
                    <div className="relative flex-1 min-w-[180px] max-w-xs">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={tronconSearch}
                        onChange={(e) => setTronconSearch(e.target.value)}
                        placeholder="Filtrer réf, de, à, tuyau…"
                        className="w-full pl-8 pr-2.5 py-1.5 rounded border border-slate-300 bg-slate-50"
                      />
                    </div>
                    <select
                      value={tronconSort}
                      onChange={(e) =>
                        setTronconSort(e.target.value as 'ordre' | 'ref_asc' | 'ref_desc' | 'de_asc')
                      }
                      className="px-2.5 py-1.5 rounded border border-slate-300 bg-white font-semibold text-slate-700"
                    >
                      <option value="ordre">Tri : Ordre d’encodage</option>
                      <option value="ref_asc">Tri : Réf. ↑</option>
                      <option value="ref_desc">Tri : Réf. ↓</option>
                      <option value="de_asc">Tri : Regard Amont A→Z</option>
                    </select>
                  </div>
                  <span className="text-[11px] font-semibold text-slate-500">
                    {sortedTroncons.length} / {troncons.length} tronçon(s)
                  </span>
                </div>

                {/* Barre modification en lot */}
                {selectedTronconRefs.length > 0 && (
                  <div className="no-print bg-amber-50 border border-amber-300 rounded-lg p-3 flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-bold text-amber-900">
                      {selectedTronconRefs.length} sélectionné(s) :
                    </span>
                    <select
                      value={batchEdit.milieu}
                      onChange={(e) => setBatchEdit({ ...batchEdit, milieu: e.target.value })}
                      className="px-2 py-1 rounded border border-amber-300 bg-white"
                    >
                      <option value="">Milieu…</option>
                      <option value="VC">VC (Voirie courante)</option>
                      <option value="TN">TN (Terrain Naturel — réinit. struct.)</option>
                      <option value="VE">VE (Voirie enrobée)</option>
                    </select>
                    <select
                      value={batchEdit.remblaiType}
                      onChange={(e) => setBatchEdit({ ...batchEdit, remblaiType: e.target.value })}
                      className="px-2 py-1 rounded border border-amber-300 bg-white"
                    >
                      <option value="">Remblai…</option>
                      {REMBLAIS_OPTIONS.map((r) => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                    </select>
                    <select
                      value={batchEdit.d9000Type}
                      onChange={(e) => setBatchEdit({ ...batchEdit, d9000Type: e.target.value })}
                      className="px-2 py-1 rounded border border-amber-300 bg-white"
                    >
                      <option value="">D9000…</option>
                      <option value="__NONE__">Aucun</option>
                      {TYPES_TERRES_D9000.map((tp) => (
                        <option key={tp} value={tp}>{tp}</option>
                      ))}
                      <option value="Bitumineux / Fraisats">Bitumineux / Fraisats</option>
                    </select>
                    <select
                      value={batchEdit.avecEnrobage}
                      onChange={(e) => setBatchEdit({ ...batchEdit, avecEnrobage: e.target.value })}
                      className="px-2 py-1 rounded border border-amber-300 bg-white"
                    >
                      <option value="">Enrobage…</option>
                      <option value="oui">Enrobage : Oui</option>
                      <option value="non">Enrobage : Non</option>
                    </select>
                    <select
                      value={batchEdit.fait}
                      onChange={(e) => setBatchEdit({ ...batchEdit, fait: e.target.value })}
                      className="px-2 py-1 rounded border border-amber-300 bg-white"
                    >
                      <option value="">Fait…</option>
                      <option value="oui">Fait : Oui</option>
                      <option value="non">Fait : Non</option>
                    </select>
                    <button
                      type="button"
                      onClick={applyBatchToSelected}
                      className="px-3 py-1 rounded bg-amber-700 hover:bg-amber-600 text-white font-bold cursor-pointer"
                    >
                      Appliquer au lot
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedTronconRefs([])}
                      className="px-2 py-1 rounded text-amber-800 hover:underline cursor-pointer"
                    >
                      Désélectionner
                    </button>
                  </div>
                )}

                <div className="bg-white rounded-lg border border-slate-300/90 overflow-hidden">
                  <div className="overflow-auto max-h-[calc(100vh-145px)] print:overflow-visible print:max-h-none">
                    <table className="w-full text-xs border-collapse">
                      <thead className="sticky top-0 z-10 bg-[#1e3a5f] text-white shadow-xs">
                        <tr>
                          <th className="no-print px-2 py-2 text-center">
                            <input
                              type="checkbox"
                              checked={
                                sortedTroncons.length > 0 &&
                                sortedTroncons.every(({ t }) => selectedTronconRefs.includes(t.ref))
                              }
                              onChange={(e) =>
                                setSelectedTronconRefs(
                                  e.target.checked ? sortedTroncons.map(({ t }) => t.ref) : []
                                )
                              }
                            />
                          </th>
                          <th className="px-2 py-2 text-center">Fait</th>
                          <th className="px-2 py-2 text-center">Réf</th>
                          <th className="px-2 py-2 text-left">De → À</th>
                          <th className="px-2 py-2 text-center">Milieu</th>
                          <th className="px-2 py-2 text-center">DN / Nat.</th>
                          <th className="px-2 py-2 text-right">Long. (L nette)</th>
                          <th className="px-2 py-2 text-right">Pm (m)</th>
                          <th className="px-2 py-2 text-right">Lt (m)</th>
                          <th className="px-2 py-2 text-right">Fouille (m³)</th>
                          <th className="px-2 py-2 text-right">V. excéd. (m³)</th>
                          <th className="no-print px-2 py-2 text-center">Couches</th>
                          <th className="no-print px-2 py-2 text-center">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {sortedTroncons.map(({ t, origIdx: idx }) => {
                          const m = calcTronconMetrics(t);
                          const vLayerCnt = Object.values(v2.configVoirie?.parTroncon?.[t.ref] || {}).filter(
                            (cfg) => Boolean(cfg?.posteId)
                          ).length;
                          const vExtraCnt = (v2.configVoirie?.extras?.[t.ref] || []).filter((ex) =>
                            Boolean(ex.posteId)
                          ).length;
                          const vCount = vLayerCnt + vExtraCnt;
                          const dLayerCnt = Object.values(v2.configDemolition?.parTroncon?.[t.ref] || {}).filter(
                            (cfg) => Boolean(cfg?.posteId)
                          ).length;
                          const dExtraCnt = (v2.configDemolition?.extras?.[t.ref] || []).filter((ex) =>
                            Boolean(ex.posteId)
                          ).length;
                          const dCount = dLayerCnt + dExtraCnt;
                          const isBatchSel = selectedTronconRefs.includes(t.ref);
                          const isBeingEdited = editingTronconRef === t.ref;
                          return (
                            <tr
                              key={`${t.ref}-${idx}`}
                              className={
                                isBeingEdited
                                  ? 'bg-sky-50'
                                  : t.fait
                                  ? 'hover:bg-slate-50'
                                  : 'bg-slate-50/70 opacity-60'
                              }
                            >
                              <td className="no-print px-2 py-1.5 text-center">
                                <input
                                  type="checkbox"
                                  checked={isBatchSel}
                                  onChange={(e) => {
                                    setSelectedTronconRefs((prev) =>
                                      e.target.checked
                                        ? Array.from(new Set([...prev, t.ref]))
                                        : prev.filter((r) => r !== t.ref)
                                    );
                                  }}
                                />
                              </td>
                              <td className="px-2 py-1.5 text-center">
                                <input
                                  type="checkbox"
                                  checked={t.fait}
                                  onChange={(e) =>
                                    updateV2(
                                      (prev) => ({
                                        ...prev,
                                        tronconsEgout: prev.tronconsEgout.map((x, i) =>
                                          i === idx ? { ...x, fait: e.target.checked } : x
                                        ),
                                      }),
                                      'troncons'
                                    )
                                  }
                                />
                              </td>
                              <td className="px-2 py-1.5 text-center font-bold font-mono text-[#0B4499]">
                                {t.ref}
                              </td>
                              <td className="px-2 py-1.5 font-medium text-slate-800 whitespace-nowrap">
                                {t.de || '—'} → {t.a || '—'}
                              </td>
                              <td className="px-2 py-1.5 text-center font-mono font-semibold text-slate-700">
                                {normalizeMilieuCode(t.milieu)}
                              </td>
                              <td className="px-2 py-1.5 text-center font-mono whitespace-nowrap">
                                {t.natureTuyau} DN{t.dn}
                              </td>
                              <td className="px-2 py-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                                {fmtFr(t.long, 2)} ({fmtFr(m.longPose, 2)})
                              </td>
                              <td className="px-2 py-1.5 text-right font-mono tabular-nums">{fmtFr(m.Hm, 2)}</td>
                              <td className="px-2 py-1.5 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1">
                                  <input
                                    type="number"
                                    step="0.01"
                                    defaultValue={t.lt_force ?? ''}
                                    placeholder={(Number.isFinite(m.Wt) ? m.Wt : 0).toFixed(2)}
                                    key={`${t.ref}-lt-${t.lt_force ?? 'auto'}-${m.Wt}`}
                                    onBlur={(e) => {
                                      const raw = e.target.value.trim();
                                      if (!raw) {
                                        if (t.lt_force !== null) {
                                          updateV2(
                                            (prev) => ({
                                              ...prev,
                                              tronconsEgout: prev.tronconsEgout.map((x, i) =>
                                                i === idx ? { ...x, lt_force: null } : x
                                              ),
                                            }),
                                            'troncons'
                                          );
                                        }
                                        return;
                                      }
                                      const val = Number(raw);
                                      if (!Number.isFinite(val) || val <= 0) return;
                                      updateV2(
                                        (prev) => ({
                                          ...prev,
                                          tronconsEgout: prev.tronconsEgout.map((x, i) =>
                                            i === idx ? { ...x, lt_force: val } : x
                                          ),
                                        }),
                                        'troncons'
                                      );
                                    }}
                                    className={`w-14 px-1 py-0.5 rounded border text-right font-mono text-[11px] tabular-nums ${
                                      m.isForce
                                        ? 'border-amber-400 bg-amber-50 font-bold text-amber-900'
                                        : 'border-slate-200 bg-white'
                                    }`}
                                    title={m.isForce ? 'Largeur tranchée forcée manuellement' : 'Largeur tranchée auto'}
                                  />
                                  {m.isForce && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateV2(
                                          (prev) => ({
                                            ...prev,
                                            tronconsEgout: prev.tronconsEgout.map((x, i) =>
                                              i === idx ? { ...x, lt_force: null } : x
                                            ),
                                          }),
                                          'troncons'
                                        )
                                      }
                                      className="text-amber-700 hover:text-rose-700 cursor-pointer"
                                      title="Réinitialiser Lt auto"
                                    >
                                      <RotateCcw className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              </td>
                              <td className="px-2 py-1.5 text-right font-mono font-semibold tabular-nums">
                                {fmtFr(m.v_fouille, 2)}
                              </td>
                              <td className="px-2 py-1.5 text-right font-mono font-semibold text-amber-800 tabular-nums">
                                {fmtFr(m.v_exced, 2)}
                              </td>
                              <td className="no-print px-2 py-1.5 text-center whitespace-nowrap space-x-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setLayerModal({ open: true, kind: 'voirie', tRef: t.ref })
                                  }
                                  className={`px-1.5 py-0.5 rounded text-[11px] font-semibold border cursor-pointer ${
                                    vCount > 0
                                      ? 'bg-sky-50 border-sky-300 text-sky-800'
                                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                                  }`}
                                >
                                  V ({vCount})
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setLayerModal({ open: true, kind: 'demolition', tRef: t.ref })
                                  }
                                  className={`px-1.5 py-0.5 rounded text-[11px] font-semibold border cursor-pointer ${
                                    dCount > 0
                                      ? 'bg-amber-50 border-amber-300 text-amber-800'
                                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                                  }`}
                                >
                                  D ({dCount})
                                </button>
                              </td>
                              <td className="no-print px-2 py-1.5 text-center whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => handleChainFrom(t)}
                                  className="p-1 text-emerald-700 hover:bg-emerald-50 rounded cursor-pointer"
                                  title={`Enchaîner un nouveau tronçon depuis ${t.a}`}
                                >
                                  <Link2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => moveTroncon(idx, -1)}
                                  disabled={idx === 0}
                                  className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                                  title="Monter"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => moveTroncon(idx, 1)}
                                  disabled={idx === troncons.length - 1}
                                  className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30 cursor-pointer"
                                  title="Descendre"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingTronconRef(t.ref);
                                    setTronconForm(
                                      normalizePcTroncon(
                                        {
                                          ...(JSON.parse(JSON.stringify(t)) as PcTronconV2),
                                          milieu: normalizeMilieuCode(t.milieu),
                                        },
                                        idx
                                      )
                                    );
                                  }}
                                  className="p-1 text-blue-600 hover:bg-blue-50 rounded cursor-pointer"
                                  title="Éditer le tronçon dans le formulaire"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => duplicateTroncon(idx)}
                                  className="p-1 text-slate-500 hover:bg-slate-100 rounded cursor-pointer"
                                  title="Dupliquer"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateV2(
                                      (prev) => ({
                                        ...prev,
                                        tronconsEgout: prev.tronconsEgout.filter((_, i) => i !== idx),
                                      }),
                                      'troncons'
                                    )
                                  }
                                  className="p-1 text-rose-500 hover:bg-rose-50 rounded cursor-pointer"
                                  title="Supprimer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                        {sortedTroncons.length === 0 && (
                          <tr>
                            <td colSpan={13} className="px-4 py-8 text-center text-slate-400">
                              Aucun tronçon correspondant. Utilisez le formulaire à gauche pour encoder un tronçon.
                            </td>
                          </tr>
                        )}
                      </tbody>
                      {troncons.length > 0 && (
                        <tfoot>
                          <tr className="bg-slate-100 border-t-2 border-slate-300 font-bold text-slate-900">
                            <td className="no-print" />
                            <td colSpan={5} className="px-2.5 py-2 text-right uppercase text-[11px]">
                              Totaux réalisés :
                            </td>
                            <td className="px-2 py-2 text-right font-mono tabular-nums text-[#1e3a5f]">
                              {fmtFr(totalLong, 2)} m
                            </td>
                            <td colSpan={2} />
                            <td className="px-2 py-2 text-right font-mono tabular-nums text-slate-900">
                              {fmtFr(totalFouille, 2)}
                            </td>
                            <td className="px-2 py-2 text-right font-mono tabular-nums text-amber-800">
                              {fmtFr(totalExced, 2)}
                            </td>
                            <td className="no-print" colSpan={2} />
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      }

      // -------------------------------------------------------------------
      // TAB 3 : CARNET DE MESURAGE
      // -------------------------------------------------------------------
      case 3: {
        const fSearch = normSearch(carnetSearch);
        const distinctTroncons = Array.from(new Set(carnetRows.map((r) => r.libTroncon)));
        const filteredRowsRaw = carnetRows.filter((r) => {
          const isIgnored = Boolean(v2.carnetMesurage?.overrides?.[r.cle]?._ignore);
          if (carnetFilterStatut === 'ignored' && !isIgnored) return false;
          if (carnetFilterStatut !== 'ignored' && isIgnored) return false;
          if (carnetFilterStatut === 'a_porter' && !(r.coche && !r.porteeA)) return false;
          if (carnetFilterStatut === 'portee' && !r.porteeA) return false;
          if (masquerFacturees && r.porteeA) return false;
          if (showOnlyCochees && !r.coche && !r.porteeA) return false;
          if (carnetFilterTroncon !== 'all' && r.libTroncon !== carnetFilterTroncon) return false;
          if (carnetFilterPoste !== 'all' && (r.posteId || '') !== carnetFilterPoste) return false;
          if (fSearch) {
            const hay = normSearch(
              `${r.libTroncon} ${r.libPrestation} ${r.posteId || ''} ${r.posteEff?.code || ''} ${r.posteEff?.desc || ''} ${r.posteEff?.remarques || ''} ${r.formuleTxt} ${r.annotation}`
            );
            if (!hay.includes(fSearch)) return false;
          }
          return true;
        });

        const filteredRows =
          carnetSort === 'troncon'
            ? filteredRowsRaw
            : [...filteredRowsRaw].sort((a, b) => {
                const pa = a.posteId || 'ZZZZ';
                const pb = b.posteId || 'ZZZZ';
                const cmp = pa.localeCompare(pb, 'fr', { numeric: true });
                const dir = carnetSort === 'poste_asc' ? cmp : -cmp;
                if (dir !== 0) return dir;
                return a.ordreTroncon - b.ordreTroncon;
              });

        const toggleRowCoche = (r: PcCarnetRow, checked: boolean) => {
          updateV2((prev) => {
            const st = { ...(prev.carnetMesurage.statutsLignes || {}) };
            const cur = st[r.cle] || { porteeA: null, coche: false };
            st[r.cle] = { ...cur, coche: checked };
            return {
              ...prev,
              carnetMesurage: { ...prev.carnetMesurage, statutsLignes: st },
            };
          }, 'carnet');
        };

        const toggleUnlockRow = (r: PcCarnetRow) => {
          updateV2((prev) => {
            const st = { ...(prev.carnetMesurage.statutsLignes || {}) };
            const cur = st[r.cle] || { porteeA: r.porteeA, coche: r.coche };
            st[r.cle] = { ...cur, deverrouille: !cur.deverrouille };
            return {
              ...prev,
              carnetMesurage: { ...prev.carnetMesurage, statutsLignes: st },
            };
          }, 'carnet');
        };

        const toggleIgnoreRow = (r: PcCarnetRow) => {
          updateV2((prev) => {
            const ov = { ...(prev.carnetMesurage.overrides || {}) };
            const cur = ov[r.cle] || {};
            ov[r.cle] = { ...cur, _ignore: !cur._ignore };
            return {
              ...prev,
              carnetMesurage: { ...prev.carnetMesurage, overrides: ov },
            };
          }, 'carnet');
        };

        const updateOverrideField = (
          cle: string,
          patch: {
            posteId?: string | null;
            quantite?: number | null;
            annotation?: string;
            formuleSupplement?: string;
          },
          debounceMs = 250
        ) => {
          updateV2(
            (prev) => {
              const ov = { ...(prev.carnetMesurage.overrides || {}) };
              const cur = { ...(ov[cle] || {}) };
              if ('posteId' in patch) {
                if (patch.posteId) cur.posteId = patch.posteId;
                else delete cur.posteId;
              }
              if ('quantite' in patch) {
                if (patch.quantite !== null && patch.quantite !== undefined && Number.isFinite(patch.quantite)) {
                  cur.quantite = patch.quantite;
                } else {
                  delete cur.quantite;
                }
              }
              if ('annotation' in patch) {
                if (patch.annotation) cur.annotation = patch.annotation;
                else delete cur.annotation;
              }
              if ('formuleSupplement' in patch) {
                if (patch.formuleSupplement) cur.formuleSupplement = patch.formuleSupplement;
                else delete cur.formuleSupplement;
              }
              if (Object.keys(cur).length === 0) delete ov[cle];
              else ov[cle] = cur;

              const st = { ...(prev.carnetMesurage.statutsLignes || {}) };
              if ('annotation' in patch && st[cle]) {
                st[cle] = { ...st[cle], annotation: patch.annotation || '' };
              }
              if ('formuleSupplement' in patch && st[cle]) {
                st[cle] = { ...st[cle], formuleSupplement: patch.formuleSupplement || '' };
              }
              return {
                ...prev,
                carnetMesurage: {
                  ...prev.carnetMesurage,
                  overrides: ov,
                  statutsLignes: st,
                },
              };
            },
            'carnet',
            { debounceMs }
          );
        };

        const commitPosteOverride = (r: PcCarnetRow, raw: string) => {
          const clean = raw.trim();
          if (!clean) {
            updateOverrideField(r.cle, { posteId: null });
            setPosteDrafts((prev) => {
              const n = { ...prev };
              delete n[r.cle];
              return n;
            });
            return;
          }
          const idToken = clean.includes(' — ') ? clean.split(' — ')[0].trim() : clean;
          const found = allPostes.find((p) => p.id.toLowerCase() === idToken.toLowerCase());
          if (!found) {
            onNotify?.(`Poste « ${idToken} » introuvable dans le bordereau.`);
            return;
          }
          updateOverrideField(r.cle, { posteId: found.id });
          setPosteDrafts((prev) => {
            const n = { ...prev };
            delete n[r.cle];
            return n;
          });
        };

        const commitQtyOverride = (r: PcCarnetRow, raw: string) => {
          const clean = raw.trim();
          if (!clean) {
            updateOverrideField(r.cle, { quantite: null }, 350);
            setQteDrafts((prev) => {
              const n = { ...prev };
              delete n[r.cle];
              return n;
            });
            return;
          }
          const v = evalMathExpr(clean);
          if (v === null || !Number.isFinite(v)) {
            onNotify?.('Expression de quantité invalide.');
            return;
          }
          const rounded = Math.round(v * 1000) / 1000;
          if (Math.abs(rounded - r.qCalc) < 0.0005 && !/[+\-*/()]/.test(clean.replace(/^-/, ''))) {
            updateOverrideField(r.cle, { quantite: null }, 350);
          } else {
            const nextPatch: { quantite: number; formuleSupplement?: string } = { quantite: rounded };
            if (/[+\-*/()]/.test(clean.replace(/^-/, ''))) {
              nextPatch.formuleSupplement = `${clean} = ${rounded.toFixed(3)}`;
            }
            updateOverrideField(r.cle, nextPatch, 350);
          }
          setQteDrafts((prev) => {
            const n = { ...prev };
            delete n[r.cle];
            return n;
          });
        };

        const checkAllVisible = (checked: boolean) => {
          updateV2((prev) => {
            const st = { ...(prev.carnetMesurage.statutsLignes || {}) };
            filteredRows.forEach((r) => {
              if (!r.porteeA) {
                if (checked && !r.posteId) return;
                st[r.cle] = { ...(st[r.cle] || { porteeA: null, coche: false }), coche: checked };
              }
            });
            return {
              ...prev,
              carnetMesurage: { ...prev.carnetMesurage, statutsLignes: st },
            };
          }, 'carnet');
        };

        const cumulMapForHeaders = carnetSort !== 'troncon' ? cumulData?.rows || [] : [];
        const eaByGroupKey = new Map<string, number>();
        const countByGroupKey = new Map<string, number>();
        if (carnetSort !== 'troncon') {
          filteredRows.forEach((r) => {
            const k = r.posteId || '__NON_LIE__';
            countByGroupKey.set(k, (countByGroupKey.get(k) || 0) + 1);
            if (!r.porteeA && r.coche) {
              eaByGroupKey.set(k, (eaByGroupKey.get(k) || 0) + r.qEff);
            }
          });
        }

        let lastHeaderPoste = '__NONE__';
        const totalCols = showAnnotations ? 11 : 10;

        return (
          <div className="space-y-3.5">
            <datalist id="postes-marche-list">
              {allPostes.map((p) => (
                <option key={p.id} value={`${p.id} — ${p.desc}`} />
              ))}
            </datalist>

            <div className="bg-white rounded-lg border border-slate-300/90 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-bold text-slate-900">
                      Carnet de mesurage contradictoire ({filteredRows.length} lignes)
                    </h2>
                    <span className="px-2 py-0.5 rounded bg-sky-50 border border-sky-200 text-[#0B4499] text-[11px] font-bold font-mono tabular-nums">
                      EA {String(headerKpi.nextEa).padStart(2, '0')} : {eaEnCoursGroups.linesToPort.length} cochée(s) · {fmtEur(eaEnCoursGroups.total)}
                    </span>
                  </div>
                </div>
                <div className="no-print flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => checkAllVisible(true)}
                    className="px-2.5 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    Tout cocher
                  </button>
                  <button
                    type="button"
                    onClick={() => checkAllVisible(false)}
                    className="px-2.5 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    Tout décocher
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setManualCalc({ L: '', l: '', H: '' });
                      setManualLineDraft({
                        id: '',
                        posteId: allPostes[0]?.id || '',
                        libelle: '',
                        unite: allPostes[0]?.u || 'fft',
                        quantite: 1,
                        detailFormule: '',
                      });
                      setShowManualLineModal(true);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-[#0B4499] hover:bg-[#09367a] text-white text-xs font-bold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Ligne manuelle
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      blurActiveInput();
                      void exportCarnetExcel(v2, filteredRows);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    Excel Carnet
                  </button>
                </div>
              </div>

              {/* Outils spécialisés Carnet V2 */}
              <div className="no-print pt-2 border-t border-slate-200 flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setInspCetModal({ open: true, mode: 'inspection' })}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5 text-[#0B4499]" />
                  Inspection caméra
                </button>
                <button
                  type="button"
                  onClick={() => setInspCetModal({ open: true, mode: 'cet' })}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold cursor-pointer"
                >
                  <Layers className="w-3.5 h-3.5 text-amber-700" />
                  CET / D9000
                </button>
                <button
                  type="button"
                  onClick={() => setShowCvPreEncodeModal(true)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-emerald-700" />
                  Pré-encoder les CV
                </button>
                <button
                  type="button"
                  onClick={() => setShowConfigBulkModal({ open: true, kind: 'voirie' })}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-sky-300 bg-sky-50 hover:bg-sky-100 text-sky-900 text-xs font-semibold cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  Config. Voirie
                </button>
                <button
                  type="button"
                  onClick={() => setShowConfigBulkModal({ open: true, kind: 'demolition' })}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  Config. Démolition
                </button>
              </div>
            </div>

            {/* Filtres & Tri */}
            <div className="no-print bg-white rounded-lg border border-slate-300/90 p-3 flex flex-wrap items-center gap-2.5 text-xs">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={carnetSearch}
                  onChange={(e) => setCarnetSearch(e.target.value)}
                  placeholder="Rechercher poste, remarque MR, tronçon, formule…"
                  className="w-full pl-8 pr-2.5 py-1.5 rounded border border-slate-300 bg-slate-50"
                />
              </div>
              <select
                value={carnetSort}
                onChange={(e) =>
                  setCarnetSort(e.target.value as 'troncon' | 'poste_asc' | 'poste_desc')
                }
                className="px-2.5 py-1.5 rounded border border-slate-300 bg-white font-semibold"
              >
                <option value="poste_asc">Grouper par Poste ↑</option>
                <option value="poste_desc">Grouper par Poste ↓</option>
                <option value="troncon">Ordre des tronçons (sans groupes)</option>
              </select>
              <select
                value={carnetFilterTroncon}
                onChange={(e) => setCarnetFilterTroncon(e.target.value)}
                className="px-2.5 py-1.5 rounded border border-slate-300 bg-white"
              >
                <option value="all">Tous les tronçons</option>
                {distinctTroncons.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <select
                value={carnetFilterPoste}
                onChange={(e) => setCarnetFilterPoste(e.target.value)}
                className="px-2.5 py-1.5 rounded border border-slate-300 bg-white max-w-[180px]"
              >
                <option value="all">Tous les postes</option>
                {allPostes.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.id} — {p.desc.slice(0, 30)}
                  </option>
                ))}
              </select>
              <select
                value={carnetFilterStatut}
                onChange={(e) =>
                  setCarnetFilterStatut(
                    e.target.value as 'all' | 'a_porter' | 'portee' | 'ignored'
                  )
                }
                className="px-2.5 py-1.5 rounded border border-slate-300 bg-white"
              >
                <option value="all">Actives</option>
                <option value="a_porter">À porter (EA en cours)</option>
                <option value="portee">Déjà facturées</option>
                <option value="ignored">Lignes ignorées</option>
              </select>
              <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700">
                <input
                  type="checkbox"
                  checked={masquerFacturees}
                  onChange={(e) => setMasquerFacturees(e.target.checked)}
                />
                <span>Masquer facturées</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700">
                <input
                  type="checkbox"
                  checked={showOnlyCochees}
                  onChange={(e) => setShowOnlyCochees(e.target.checked)}
                />
                <span>Cochées EA</span>
              </label>
              <button
                type="button"
                onClick={() => setShowAnnotations((v) => !v)}
                className={`px-2.5 py-1.5 rounded border text-xs font-semibold cursor-pointer ${
                  showAnnotations
                    ? 'border-sky-300 bg-sky-50 text-[#0B4499]'
                    : 'border-slate-300 bg-white text-slate-600'
                }`}
              >
                Annotations {showAnnotations ? 'ON' : 'OFF'}
              </button>
            </div>

            <div className="bg-white rounded-lg border border-slate-300/90 overflow-hidden shadow-2xs">
              <div className="overflow-auto max-h-[calc(100vh-145px)] print:overflow-visible print:max-h-none">
                <table className="w-full text-xs border-collapse">
                  <thead className="sticky top-0 z-10 bg-[#1e3a5f] text-white shadow-xs">
                    <tr>
                      <th className="no-print px-2 py-2 text-center">EA</th>
                      <th className="px-2 py-2 text-left">Poste associé</th>
                      <th className="px-2 py-2 text-left">Localisation / Prestation</th>
                      <th className="px-2 py-2 text-left">Détail / Formule</th>
                      {showAnnotations && <th className="px-2 py-2 text-left">Annotation</th>}
                      <th className="px-2 py-2 text-center">U</th>
                      <th className="px-2 py-2 text-right">Qté Calc.</th>
                      <th className="px-2 py-2 text-right">Qté Retenue</th>
                      <th className="px-2 py-2 text-right">Montant</th>
                      <th className="px-2 py-2 text-center">Statut</th>
                      <th className="no-print px-2 py-2 text-center">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredRows.map((r) => {
                      const locked = Boolean(r.porteeA && !r.deverrouille);
                      const grpKey = r.posteId || '__NON_LIE__';
                      const showGroupHeader =
                        carnetSort !== 'troncon' && (r.posteId || '') !== lastHeaderPoste;
                      if (showGroupHeader) lastHeaderPoste = r.posteId || '';
                      const isCollapsed =
                        carnetSort !== 'troncon' && Boolean(collapsedPosteGroups[grpKey]);
                      const pObj = r.posteId ? allPostes.find((p) => p.id === r.posteId) || r.posteEff : null;
                      const cumulRow = r.posteId
                        ? cumulMapForHeaders.find((c) => c.p.id === r.posteId)
                        : null;
                      const groupEaSum = eaByGroupKey.get(grpKey) || 0;
                      const groupCount = countByGroupKey.get(grpKey) || 0;
                      const pDraft = posteDrafts[r.cle];
                      const qDraft = qteDrafts[r.cle];
                      const montantLigne = r.posteEff ? calcMt(r.qEff, r.posteEff.pu) : 0;

                      return (
                        <React.Fragment key={r.cle}>
                          {showGroupHeader && (
                            <tr
                              onClick={() =>
                                setCollapsedPosteGroups((prev) => ({
                                  ...prev,
                                  [grpKey]: !prev[grpKey],
                                }))
                              }
                              className="bg-sky-50/95 hover:bg-sky-100/80 border-t-2 border-[#0B4499]/30 cursor-pointer"
                            >
                              <td colSpan={totalCols} className="px-3 py-2 text-xs">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-2 font-bold text-slate-900">
                                    {isCollapsed ? (
                                      <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                                    ) : (
                                      <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                                    )}
                                    <span className="font-mono px-2 py-0.5 rounded bg-[#0B4499] text-white">
                                      {r.posteId ? `Poste ${r.posteId}` : 'Non lié au bordereau'}
                                    </span>
                                    {pObj?.ref && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setQualiroutesState({
                                            open: true,
                                            query: pObj.ref || '',
                                          });
                                        }}
                                        className="no-print px-1.5 py-0.5 rounded border border-sky-300 bg-white text-[#0B4499] hover:bg-sky-50 font-mono text-[10px] font-semibold cursor-pointer"
                                      >
                                        Réf. {pObj.ref}
                                      </button>
                                    )}
                                    <span className="font-medium text-slate-800">
                                      {pObj?.desc || 'Lignes non rattachées à un poste 3P'}
                                    </span>
                                    <span className="text-[11px] font-normal text-slate-500">
                                      ({groupCount} ligne{groupCount > 1 ? 's' : ''})
                                    </span>
                                  </div>
                                  <div className="font-mono text-[11px] tabular-nums flex flex-wrap gap-3">
                                    {pObj && (
                                      <span className="text-slate-700 font-bold">
                                        Prévue : {fmtFr(pObj.qte, 3)} {pObj.u}
                                      </span>
                                    )}
                                    <span className="text-emerald-700 font-bold">
                                      EA : {fmtFr(groupEaSum, 3)} {pObj?.u || r.unite}
                                    </span>
                                    {cumulRow && (
                                      <>
                                        <span className="text-amber-700 font-bold">
                                          Facturé : {fmtFr(cumulRow.qAvant, 3)} {pObj?.u}
                                        </span>
                                        <span className="text-[#0B4499] font-bold">
                                          Cumulé : {fmtFr(groupEaSum + cumulRow.qAvant, 3)} {pObj?.u}
                                        </span>
                                      </>
                                    )}
                                  </div>
                                </div>
                                {pObj?.remarques && pObj.remarques.trim() !== '' && (
                                  <div className="mt-1.5 px-2.5 py-1.5 rounded border border-amber-200 bg-amber-50/75 text-[11px] font-normal text-amber-950 whitespace-pre-wrap break-words leading-relaxed">
                                    <span className="font-bold">Remarque MR : </span>
                                    {pObj.remarques}
                                  </div>
                                )}
                              </td>
                            </tr>
                          )}
                          {!isCollapsed && (
                            <tr
                              className={
                                r.isCorrection
                                  ? 'bg-rose-50/70 align-top'
                                  : r.isUpdatedAfterEA
                                  ? 'bg-amber-50/70 align-top'
                                  : r.coche && !r.porteeA
                                  ? 'bg-sky-50/40 hover:bg-sky-50 align-top'
                                  : 'hover:bg-slate-50 align-top'
                              }
                            >
                              <td className="no-print px-2 py-2 text-center">
                                <input
                                  type="checkbox"
                                  checked={r.coche}
                                  disabled={Boolean(r.porteeA) || !r.posteId}
                                  onChange={(e) => toggleRowCoche(r, e.target.checked)}
                                />
                              </td>
                              <td className="px-2 py-2 min-w-[165px]">
                                <div className="flex items-center gap-1">
                                  <span
                                    className={`font-mono font-bold ${
                                      r.posteId ? 'text-[#0B4499]' : 'text-rose-600'
                                    }`}
                                  >
                                    {r.posteId || 'N/D'}
                                  </span>
                                  {r.posteForceManuellement && (
                                    <span title="Poste forcé manuellement" className="text-amber-600 text-[11px]">
                                      ⚡
                                    </span>
                                  )}
                                  {r.posteForceManuellement && !locked && (
                                    <button
                                      type="button"
                                      title="Rétablir poste automatique"
                                      onClick={() => updateOverrideField(r.cle, { posteId: null })}
                                      className="no-print text-amber-700 hover:text-amber-900 cursor-pointer"
                                    >
                                      <RotateCcw className="w-3 h-3" />
                                    </button>
                                  )}
                                  {r.posteEff?.ref && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setQualiroutesState({ open: true, query: r.posteEff?.ref || '' })
                                      }
                                      className="no-print px-1 py-0.5 rounded border border-sky-200 bg-sky-50 text-[#0B4499] hover:bg-sky-100 font-mono text-[10px] font-semibold cursor-pointer"
                                    >
                                      Réf. {r.posteEff.ref}
                                    </button>
                                  )}
                                </div>
                                {r.posteEff && (
                                  <div className="text-[10.5px] text-slate-600 leading-snug max-w-[230px]">
                                    {r.posteEff.desc}
                                  </div>
                                )}
                                {carnetSort === 'troncon' &&
                                  r.posteEff?.remarques &&
                                  r.posteEff.remarques.trim() !== '' && (
                                    <div className="mt-1 px-2 py-1 rounded border border-amber-200 bg-amber-50/75 text-[10.5px] text-amber-950 whitespace-pre-wrap break-words leading-relaxed max-w-[260px]">
                                      <span className="font-bold">MR : </span>
                                      {r.posteEff.remarques}
                                    </div>
                                  )}
                                {!locked && (
                                  <input
                                    type="text"
                                    list="postes-marche-list"
                                    placeholder="Lier / changer poste..."
                                    value={pDraft ?? ''}
                                    onChange={(e) =>
                                      setPosteDrafts((prev) => ({ ...prev, [r.cle]: e.target.value }))
                                    }
                                    onBlur={(e) => {
                                      if (e.target.value.trim()) commitPosteOverride(r, e.target.value);
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        commitPosteOverride(r, (e.target as HTMLInputElement).value);
                                      }
                                    }}
                                    className="no-print mt-1 w-full px-1.5 py-0.5 text-[11px] rounded border border-slate-200 bg-slate-50"
                                  />
                                )}
                              </td>
                              <td className="px-2 py-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[11px] font-semibold">
                                    {r.libTroncon}
                                  </span>
                                  {r.isCorrection && (
                                    <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold">
                                      Correction EA
                                    </span>
                                  )}
                                  {r.isUpdatedAfterEA && (
                                    <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                                      Modifié après EA
                                    </span>
                                  )}
                                </div>
                                <div className="font-medium text-slate-900 mt-0.5">{r.libPrestation}</div>
                              </td>
                              <td className="px-2 py-2 max-w-[300px]">
                                {r.formuleTxt && (
                                  <div className="text-[11px] font-mono text-slate-600 whitespace-pre-line">
                                    {r.formuleTxt}
                                  </div>
                                )}
                                {r.formuleSupplement && (
                                  <div className="text-[11px] font-mono text-sky-800 bg-sky-50 px-1.5 py-0.5 rounded mt-1">
                                    {r.formuleSupplement}
                                  </div>
                                )}
                                {!locked && (
                                  <input
                                    type="text"
                                    defaultValue={r.formuleSupplement}
                                    key={`${r.cle}-fsup-${r.formuleSupplement}`}
                                    onBlur={(e) => {
                                      if (e.target.value !== r.formuleSupplement) {
                                        updateOverrideField(r.cle, { formuleSupplement: e.target.value });
                                      }
                                    }}
                                    placeholder="+ note / détail calcul..."
                                    className="no-print mt-1 w-full px-1.5 py-0.5 text-[11px] font-mono rounded border border-slate-200 bg-white"
                                  />
                                )}
                              </td>
                              {showAnnotations && (
                                <td className="px-2 py-2 min-w-[130px]">
                                  <input
                                    type="text"
                                    disabled={locked}
                                    defaultValue={r.annotation}
                                    key={`${r.cle}-ann-${r.annotation}`}
                                    onBlur={(e) => {
                                      if (e.target.value !== r.annotation) {
                                        updateOverrideField(r.cle, { annotation: e.target.value });
                                      }
                                    }}
                                    placeholder="Observation..."
                                    className="w-full px-1.5 py-1 text-[11px] rounded border border-slate-200 bg-white disabled:opacity-60"
                                  />
                                </td>
                              )}
                              <td className="px-2 py-2 text-center text-slate-600">{r.unite}</td>
                              <td className="px-2 py-2 text-right font-mono text-slate-500 tabular-nums">
                                {fmtFr(r.qCalc, 3)}
                              </td>
                              <td className="px-2 py-2 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1 justify-end">
                                  <input
                                    type="text"
                                    disabled={locked}
                                    value={qDraft ?? (Number.isFinite(r.qEff) ? r.qEff : 0).toFixed(3)}
                                    onChange={(e) =>
                                      setQteDrafts((prev) => ({ ...prev, [r.cle]: e.target.value }))
                                    }
                                    onBlur={(e) => commitQtyOverride(r, e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        commitQtyOverride(r, (e.target as HTMLInputElement).value);
                                      }
                                    }}
                                    className={`w-20 px-1.5 py-1 rounded border text-right font-mono text-xs tabular-nums disabled:opacity-65 ${
                                      r.qForce
                                        ? 'border-amber-400 bg-amber-50 font-bold text-amber-900'
                                        : 'border-slate-200 bg-white'
                                    }`}
                                    title="Nombre ou formule arithmétique (ex: 12.5*2)"
                                  />
                                  {r.qForce && (
                                    <span title={`Forcée (auto = ${(Number.isFinite(r.qCalc) ? r.qCalc : 0).toFixed(3)})`}>⚡</span>
                                  )}
                                  {r.qForce && !locked && (
                                    <button
                                      type="button"
                                      title={`Rétablir valeur calculée (${(Number.isFinite(r.qCalc) ? r.qCalc : 0).toFixed(3)})`}
                                      onClick={() => updateOverrideField(r.cle, { quantite: null })}
                                      className="no-print text-amber-700 hover:text-amber-900 cursor-pointer"
                                    >
                                      <RotateCcw className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              </td>
                              <td className="px-2 py-2 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                                {r.posteEff ? fmtEur(montantLigne) : '—'}
                              </td>
                              <td className="px-2 py-2 text-center whitespace-nowrap">
                                {r.porteeA ? (
                                  <button
                                    type="button"
                                    onClick={() => toggleUnlockRow(r)}
                                    title={
                                      r.deverrouille
                                        ? 'Reverrouiller cette ligne facturée'
                                        : `Facturée dans ${r.porteeA} — Cliquer pour déverrouiller`
                                    }
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                                      r.deverrouille
                                        ? 'bg-amber-100 text-amber-800'
                                        : 'bg-emerald-100 text-emerald-800'
                                    }`}
                                  >
                                    {r.deverrouille ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                                    {r.porteeA}
                                  </button>
                                ) : r.coche ? (
                                  <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-800 text-[10px] font-bold">
                                    À porter
                                  </span>
                                ) : (
                                  <span className="text-[10px] text-slate-400">Non cochée</span>
                                )}
                              </td>
                              <td className="no-print px-2 py-2 text-center whitespace-nowrap">
                                {editingNoteKey === r.cle ? (
                                  <button
                                    type="button"
                                    onClick={() => setEditingNoteKey(null)}
                                    className="p-1 text-sky-700"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                ) : null}
                                {!r.porteeA && !r.isManuelle && (
                                  <button
                                    type="button"
                                    onClick={() => toggleIgnoreRow(r)}
                                    className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                                    title={
                                      carnetFilterStatut === 'ignored'
                                        ? 'Restaurer'
                                        : 'Ignorer cette ligne'
                                    }
                                  >
                                    {carnetFilterStatut === 'ignored' ? (
                                      <Eye className="w-3.5 h-3.5" />
                                    ) : (
                                      <EyeOff className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                )}
                                {r.isManuelle && r.manuelleId && !r.porteeA && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateV2(
                                        (prev) => ({
                                          ...prev,
                                          carnetMesurage: {
                                            ...prev.carnetMesurage,
                                            lignesManuelles: prev.carnetMesurage.lignesManuelles.filter(
                                              (m) => m.id !== r.manuelleId
                                            ),
                                          },
                                        }),
                                        'carnet'
                                      )
                                    }
                                    className="p-1 text-rose-500 hover:text-rose-700 cursor-pointer"
                                    title="Supprimer la ligne manuelle"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                    {filteredRows.length === 0 && (
                      <tr>
                        <td colSpan={totalCols} className="px-4 py-8 text-center text-slate-400">
                          Aucune ligne correspondante.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      }

      // -------------------------------------------------------------------
      // TAB 4 : EA EN COURS
      // -------------------------------------------------------------------
      case 4: {
        const nextNum = getNextEaNumber(v2);
        const indice = `EA ${String(nextNum).padStart(2, '0')}`;
        const cumulRefMap = new Map(
          (cumulData?.rows || []).map((c) => [c.p.id, c])
        );

        const handleCloturerEa = async () => {
          if (eaEnCoursGroups.groups.length === 0) return;
          try {
            const detailParPoste: PcEaDetailItem[] = eaEnCoursGroups.groups.map((g) => ({
              posteId: g.poste.id,
              posteLabel: g.poste.desc,
              qte: g.qte,
              qteOrigine: g.qte,
              pu: g.poste.pu,
              montant: g.montant,
            }));

            await onUpsertEaStatement({
              projectId: activeProject.id,
              numero: nextNum,
              indice,
              date: eaCloseDate || todayIso(),
              montant: eaEnCoursGroups.total,
              statut: 'valide',
              note: eaCloseRemarque.trim(),
              detailParPoste,
            });

            // Freeze all lines carried to this EA in carnet & tronçons
            updateV2((prev) => {
              const st = { ...(prev.carnetMesurage.statutsLignes || {}) };
              const man = [...(prev.carnetMesurage.lignesManuelles || [])];
              const tr = [...(prev.tronconsEgout || [])];

              eaEnCoursGroups.linesToPort.forEach((r) => {
                if (r.isManuelle && r.manuelleId) {
                  const mi = man.findIndex((x) => x.id === r.manuelleId);
                  if (mi >= 0) man[mi] = { ...man[mi], porteeA: indice };
                }
                if (r.isCetOpen && r.cetType) {
                  for (let i = 0; i < tr.length; i++) {
                    if (tr[i].cet_porter && !tr[i].cet_porteeA && tr[i].d9000Type === r.cetType) {
                      tr[i] = { ...tr[i], cet_porteeA: indice };
                    }
                  }
                }
                st[r.cle] = {
                  ...(st[r.cle] || {}),
                  porteeA: indice,
                  coche: false,
                  deverrouille: false,
                  qteSnapshot: r.qEff,
                  posteIdSnapshot: r.posteId,
                };
              });

              return {
                ...prev,
                tronconsEgout: tr,
                carnetMesurage: {
                  ...prev.carnetMesurage,
                  statutsLignes: st,
                  lignesManuelles: man,
                },
              };
            }, 'all');

            setEaCloseRemarque('');
            setActiveTab(5);
            onNotify?.(`${indice} clôturé et validé (${fmtEur(eaEnCoursGroups.total)}).`);
          } catch (err) {
            console.error('[B.O.C] Erreur clôture EA :', err);
            onNotify?.(`Erreur clôture EA : ${err instanceof Error ? err.message : 'sauvegarde refusée'}`);
          }
        };

        const handleInsertEaNeant = async () => {
          try {
            await onUpsertEaStatement({
              projectId: activeProject.id,
              numero: nextNum,
              indice,
              date: eaCloseDate || todayIso(),
              montant: 0,
              statut: 'valide',
              note: eaCloseRemarque.trim() || 'État d’avancement NÉANT (0,00 €)',
              detailParPoste: [],
            });
            setEaCloseRemarque('');
            setActiveTab(5);
            onNotify?.(`${indice} NÉANT (0,00 €) validé et enregistré.`);
          } catch (err) {
            console.error('[B.O.C] Erreur création EA Néant :', err);
            onNotify?.(`Erreur EA NÉANT : ${err instanceof Error ? err.message : 'sauvegarde refusée'}`);
          }
        };

        return (
          <div className="space-y-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-md bg-sky-100 text-sky-900 font-bold text-xs">
                    {indice}
                  </span>
                  <h2 className="text-sm font-bold text-slate-900 tabular-nums">
                    État d’avancement en cours — Total : {fmtEur(eaEnCoursGroups.total)}
                  </h2>
                </div>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  {eaEnCoursGroups.groups.length} poste(s) · {eaEnCoursGroups.linesToPort.length} ligne(s) du carnet cochées
                </p>
              </div>
              <div className="no-print flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setEaSortMode((m) => (m === 'poste_asc' ? 'poste_desc' : 'poste_asc'))
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                  title="Inverser le tri par numéro de poste"
                >
                  {eaSortMode === 'poste_asc' ? (
                    <ArrowUp className="w-3.5 h-3.5" />
                  ) : (
                    <ArrowDown className="w-3.5 h-3.5" />
                  )}
                  Poste {eaSortMode === 'poste_asc' ? '↑' : '↓'}
                </button>
                <label className="inline-flex items-center gap-1 text-xs text-slate-600 cursor-pointer mr-1">
                  <input
                    type="checkbox"
                    checked={eaShowRemarques}
                    onChange={(e) => setEaShowRemarques(e.target.checked)}
                  />
                  Remarques MR
                </label>
                <label className="inline-flex items-center gap-1 text-xs text-slate-600 cursor-pointer mr-1">
                  <input
                    type="checkbox"
                    checked={showQAvantEa}
                    onChange={(e) => setShowQAvantEa(e.target.checked)}
                  />
                  Q. Avant EA
                </label>
                <label className="inline-flex items-center gap-1 text-xs text-slate-600 cursor-pointer mr-2">
                  <input
                    type="checkbox"
                    checked={showQCumuleeEa}
                    onChange={(e) => setShowQCumuleeEa(e.target.checked)}
                  />
                  Q. Cumulée
                </label>
                <button
                  type="button"
                  onClick={() => void handleInsertEaNeant()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold cursor-pointer"
                >
                  Insérer un EA Néant
                </button>
                <button
                  type="button"
                  onClick={() => {
                    blurActiveInput();
                    void exportEaEnCoursExcel(
                      v2,
                      indice,
                      eaEnCoursGroups.groups,
                      eaEnCoursGroups.total,
                      { dateArrete: eaCloseDate }
                    );
                  }}
                  disabled={eaEnCoursGroups.groups.length === 0}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold disabled:opacity-40 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Excel {indice}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    blurActiveInput();
                    void exportDossierCompletExcel(
                      v2,
                      indice,
                      eaEnCoursGroups.groups,
                      eaEnCoursGroups.total,
                      carnetRows,
                      { dateArrete: eaCloseDate }
                    );
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Dossier complet (.xlsx)
                </button>
              </div>
            </div>

            {/* Synthèse */}
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 font-bold text-xs text-slate-800">
                Synthèse par poste ({indice}) — cliquez sur ▸ pour afficher les lignes du carnet
              </div>
              <div className="overflow-auto max-h-[calc(100vh-145px)] print:overflow-visible print:max-h-none">
                <table className="w-full text-xs border-collapse">
                  <thead className="sticky top-0 z-10 bg-[#1e3a5f] text-white shadow-xs">
                    <tr>
                      <th className="px-2 py-2 text-center w-8"></th>
                      <th className="px-2.5 py-2 text-center">Poste</th>
                      <th className="px-2.5 py-2 text-left">Description & Réf.</th>
                      <th className="px-2.5 py-2 text-center">U</th>
                      <th className="px-2.5 py-2 text-right">PU (€)</th>
                      {showQAvantEa && <th className="px-2.5 py-2 text-right">Q. Avant</th>}
                      <th className="px-2.5 py-2 text-right">Qté EA</th>
                      {showQCumuleeEa && <th className="px-2.5 py-2 text-right">Q. Cumulée</th>}
                      <th className="px-2.5 py-2 text-right">Montant EA (€)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {[...eaEnCoursGroups.groups]
                      .sort((a, b) => {
                        const cmp = a.poste.id.localeCompare(b.poste.id, 'fr', { numeric: true });
                        return eaSortMode === 'poste_asc' ? cmp : -cmp;
                      })
                      .map((g) => {
                      const isExp = Boolean(expandedEaGroupPostes[g.poste.id]);
                      const cRow = cumulRefMap.get(g.poste.id);
                      const qAvant = cRow?.qAvant ?? 0;
                      const qCumul = qAvant + g.qte;
                      return (
                        <React.Fragment key={g.poste.id}>
                          <tr className="hover:bg-slate-50">
                            <td className="px-2 py-2 text-center">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedEaGroupPostes((p) => ({
                                    ...p,
                                    [g.poste.id]: !isExp,
                                  }))
                                }
                                className="p-0.5 text-slate-500 hover:text-[#0B4499] cursor-pointer"
                                title="Afficher/masquer le détail du carnet"
                              >
                                {isExp ? (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronRight className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </td>
                            <td className="px-2.5 py-2 text-center font-bold font-mono">{g.poste.id}</td>
                            <td className="px-2.5 py-2 text-slate-800">
                              <div>{g.poste.desc}</div>
                              {(g.poste.ref || g.poste.code) && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setQualiroutesState({
                                      open: true,
                                      query: g.poste.ref || g.poste.code || '',
                                    })
                                  }
                                  className="text-[10px] font-mono text-[#0B4499] hover:underline cursor-pointer"
                                >
                                  Qualiroutes : {g.poste.ref || g.poste.code}
                                </button>
                              )}
                              {eaShowRemarques && g.poste.remarques && g.poste.remarques.trim() !== '' && (
                                <div className="mt-1 px-2 py-1 rounded border border-amber-200 bg-amber-50/75 text-[11px] text-amber-950 whitespace-pre-wrap break-words leading-relaxed">
                                  <span className="font-bold">Remarque MR : </span>
                                  {g.poste.remarques}
                                </div>
                              )}
                            </td>
                            <td className="px-2.5 py-2 text-center text-slate-500">{g.poste.u}</td>
                            <td className="px-2.5 py-2 text-right font-mono tabular-nums">{fmtFr(g.poste.pu, 2)}</td>
                            {showQAvantEa && (
                              <td className="px-2.5 py-2 text-right font-mono text-slate-500 tabular-nums">
                                {fmtFr(qAvant, 3)}
                              </td>
                            )}
                            <td className="px-2.5 py-2 text-right font-mono font-bold tabular-nums">
                              {fmtFr(g.qte, 3)}
                            </td>
                            {showQCumuleeEa && (
                              <td className="px-2.5 py-2 text-right font-mono text-slate-700 tabular-nums">
                                {fmtFr(qCumul, 3)}
                              </td>
                            )}
                            <td className="px-2.5 py-2 text-right font-mono font-bold text-[#0B4499] tabular-nums">
                              {fmtEur(g.montant)}
                            </td>
                          </tr>
                          {isExp && (
                            <tr className="bg-slate-50/90">
                              <td
                                colSpan={
                                  7 + (showQAvantEa ? 1 : 0) + (showQCumuleeEa ? 1 : 0)
                                }
                                className="px-6 py-2"
                              >
                                <div className="space-y-1 text-[11px] text-slate-700">
                                  {g.lines.map((ln) => (
                                    <div
                                      key={ln.cle}
                                      className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/60 pb-1 last:border-0"
                                    >
                                      <span>
                                        <strong className="text-slate-900">{ln.libTroncon}</strong> — {ln.libPrestation}
                                        {ln.formuleTxt ? ` (${ln.formuleTxt})` : ''}
                                      </span>
                                      <span className="font-mono font-semibold tabular-nums">
                                        {fmtFr(ln.qEff, 3)} {ln.unite}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                    {eaEnCoursGroups.groups.length === 0 && (
                      <tr>
                        <td
                          colSpan={7 + (showQAvantEa ? 1 : 0) + (showQCumuleeEa ? 1 : 0)}
                          className="px-4 py-8 text-center text-slate-400"
                        >
                          Aucune ligne cochée en attente dans le carnet de mesurage. Vous pouvez toutefois cliquer sur « Insérer un EA Néant ».
                        </td>
                      </tr>
                    )}
                  </tbody>
                  {eaEnCoursGroups.groups.length > 0 && (
                    <tfoot>
                      <tr className="bg-sky-50 font-bold text-slate-900">
                        <td
                          colSpan={6 + (showQAvantEa ? 1 : 0) + (showQCumuleeEa ? 1 : 0)}
                          className="px-3 py-2.5 text-right"
                        >
                          TOTAL {indice} (HTVA) :
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-sm text-[#0B4499] tabular-nums">
                          {fmtEur(eaEnCoursGroups.total)}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>

            {eaEnCoursGroups.groups.length > 0 && (
              <div className="no-print bg-sky-50/70 border border-sky-200 rounded-xl p-4 flex flex-wrap items-end justify-between gap-3">
                <div className="flex flex-wrap items-end gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Date d’arrêté de l’EA
                    </label>
                    <input
                      type="date"
                      value={eaCloseDate}
                      onChange={(e) => setEaCloseDate(e.target.value)}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                    />
                  </div>
                  <div className="min-w-[240px]">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Remarque / Période couverte
                    </label>
                    <input
                      type="text"
                      value={eaCloseRemarque}
                      onChange={(e) => setEaCloseRemarque(e.target.value)}
                      placeholder="Ex: Travaux du mois..."
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCloturerEa()}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0B4499] hover:bg-[#09367a] text-white text-xs font-bold shadow-xs cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Clôturer & Valider {indice}
                </button>
              </div>
            )}
          </div>
        );
      }

      // -------------------------------------------------------------------
      // TAB 5 : EA VALIDÉS (Synthèse + édition inline + dévalidation/suppression)
      // -------------------------------------------------------------------
      case 5: {
        const eas = v2.historiqueEA || [];
        const totalValide = eas.reduce((s, e) => s + (e.montant || 0), 0);
        const totalBudget = allPostes.reduce((s, p) => s + calcMt(p.qte, p.pu), 0);
        const resteMarche = Math.round((totalBudget - totalValide) * 100) / 100;
        const dernierEa = eas.length > 0 ? eas[eas.length - 1] : null;
        const pctAvancement = totalBudget > 0 ? (totalValide / totalBudget) * 100 : 0;

        const persistEaChanges = (eaIdx: number, nextItem: typeof eas[number]) => {
          dirtyUntilByProjRef.current.set(activeProject.id, Date.now() + 2500);
          localDirtyUntilRef.current = Date.now() + 1800;
          setV2((prev) => {
            if (!prev) return prev;
            const updated = {
              ...prev,
              historiqueEA: prev.historiqueEA.map((item, i) => (i === eaIdx ? nextItem : item)),
            };
            v2Ref.current = updated;
            return updated;
          });
          void onUpsertEaStatement({
            id: nextItem.id,
            projectId: activeProject.id,
            numero: nextItem.numero || eaIdx + 1,
            indice: nextItem.indice,
            date: nextItem.date || '',
            montant: nextItem.montant,
            statut: nextItem.statut || 'valide',
            note: nextItem.remarque || '',
            detailParPoste: (nextItem.detailParPoste || []).map((d) => ({
              posteId: d.posteId,
              posteLabel:
                d.posteLabel || allPostes.find((p) => p.id === d.posteId)?.desc || '',
              qte: d.qte,
              qteOrigine: d.qteOrigine ?? d.qte,
              pu:
                d.pu && d.pu > 0
                  ? d.pu
                  : allPostes.find((p) => p.id === d.posteId)?.pu ??
                    (d.qte ? Math.round(((d.montant || 0) / d.qte) * 10000) / 10000 : 0),
              montant: d.montant,
            })),
          }).catch((err) => {
            console.error('[B.O.C] Erreur mise à jour EA :', err);
            onNotify?.(`Erreur sauvegarde EA : ${err instanceof Error ? err.message : 'refusée'}`);
          });
        };

        const handleDevaliderEa = async (eaIdx: number) => {
          const ea = eas[eaIdx];
          if (!ea) return;
          try {
            if (ea.id) {
              await onDeleteEaStatement(ea.id, activeProject.id);
            }
            updateV2((prev) => {
              const st = { ...(prev.carnetMesurage.statutsLignes || {}) };
              Object.entries(st).forEach(([k, val]) => {
                if (val.porteeA === ea.indice) {
                  st[k] = { ...val, porteeA: null, coche: true, deverrouille: false };
                }
              });
              const man = (prev.carnetMesurage.lignesManuelles || []).map((m) =>
                m.porteeA === ea.indice ? { ...m, porteeA: null } : m
              );
              const tr = (prev.tronconsEgout || []).map((t) =>
                t.cet_porteeA === ea.indice ? { ...t, cet_porteeA: '' } : t
              );
              return {
                ...prev,
                historiqueEA: prev.historiqueEA.filter((_, i) => i !== eaIdx),
                tronconsEgout: tr,
                carnetMesurage: { ...prev.carnetMesurage, statutsLignes: st, lignesManuelles: man },
              };
            }, 'all');
            setConfirmDevaliderIdx(null);
            setActiveTab(4);
            onNotify?.(`${ea.indice} réouvert dans l’onglet 4 (EA en Cours).`);
          } catch (err) {
            console.error('[B.O.C] Erreur dévalidation EA :', err);
            onNotify?.(`Erreur réouverture EA : ${err instanceof Error ? err.message : 'refusée'}`);
          }
        };

        const handleDeleteEa = async (eaIdx: number) => {
          const ea = eas[eaIdx];
          if (!ea) return;
          try {
            if (ea.id) {
              await onDeleteEaStatement(ea.id, activeProject.id);
            }
            updateV2((prev) => {
              const st = { ...(prev.carnetMesurage.statutsLignes || {}) };
              Object.entries(st).forEach(([k, val]) => {
                if (val.porteeA === ea.indice) {
                  st[k] = { ...val, porteeA: null, coche: false, deverrouille: false };
                }
              });
              const man = (prev.carnetMesurage.lignesManuelles || []).map((m) =>
                m.porteeA === ea.indice ? { ...m, porteeA: null } : m
              );
              const tr = (prev.tronconsEgout || []).map((t) =>
                t.cet_porteeA === ea.indice ? { ...t, cet_porteeA: '' } : t
              );
              return {
                ...prev,
                historiqueEA: prev.historiqueEA.filter((_, i) => i !== eaIdx),
                tronconsEgout: tr,
                carnetMesurage: { ...prev.carnetMesurage, statutsLignes: st, lignesManuelles: man },
              };
            }, 'all');
            setConfirmDeleteEaIdx(null);
            onNotify?.(`${ea.indice} supprimé de l’historique.`);
          } catch (err) {
            console.error('[B.O.C] Erreur suppression EA :', err);
            onNotify?.(`Erreur suppression EA : ${err instanceof Error ? err.message : 'refusée'}`);
          }
        };

        return (
          <div className="space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="bg-white rounded-2xl border border-slate-200 px-5 py-4 shadow-2xs">
                <div className="text-xs font-medium text-slate-500">
                  EA validés
                </div>
                <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {eas.length}
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 px-5 py-4 shadow-2xs">
                <div className="text-xs font-medium text-slate-500">
                  Cumul facturé
                </div>
                <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
                  {fmtEur(totalValide)}
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 px-5 py-4 shadow-2xs">
                <div className="text-xs font-medium text-slate-500">
                  Dernier EA
                </div>
                <div className="text-2xl font-bold font-mono tabular-nums text-[#0B4499] mt-1">
                  {dernierEa ? fmtEur(dernierEa.montant) : '—'}
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 px-5 py-4 shadow-2xs">
                <div className="text-xs font-medium text-slate-500">
                  Reste sur marché
                </div>
                <div
                  className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
                    resteMarche < 0 ? 'text-rose-600' : 'text-slate-900'
                  }`}
                >
                  {fmtEur(resteMarche)}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => void exportEaValidesExcel(v2)}
                disabled={eas.length === 0}
                className="no-print inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-emerald-400/80 bg-emerald-50/70 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold disabled:opacity-40 cursor-pointer transition-colors"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Export Excel (Synthèse + Détail)
              </button>
            </div>

            {eas.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-400">
                Aucun état d’avancement validé pour ce chantier.
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                <div className="overflow-auto max-h-[calc(100vh-145px)] print:overflow-visible print:max-h-none">
                  <table className="w-full text-xs border-collapse min-w-[880px]">
                    <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-600 shadow-xs">
                      <tr>
                        <th className="px-4 py-3 text-left font-semibold whitespace-nowrap">
                          N° EA
                        </th>
                        <th className="px-3 py-3 text-left font-semibold whitespace-nowrap">
                          Date
                        </th>
                        <th className="px-3 py-3 text-left font-semibold">
                          Remarque / Période
                        </th>
                        <th className="px-3 py-3 text-right font-semibold whitespace-nowrap">
                          Montant EA (€)
                        </th>
                        <th className="px-3 py-3 text-right font-semibold whitespace-nowrap">
                          Cumulé (€)
                        </th>
                        <th className="px-3 py-3 text-right font-semibold whitespace-nowrap">
                          % Marché
                        </th>
                        <th className="px-3 py-3 text-right font-semibold whitespace-nowrap">
                          Solde marché (€)
                        </th>
                        <th className="no-print px-4 py-3 text-right font-semibold whitespace-nowrap">
                          Actions
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(() => {
                        let runningCumul = 0;
                        return eas.map((ea, idx) => {
                          runningCumul =
                            Math.round((runningCumul + (ea.montant || 0)) * 100) / 100;
                          const pctMarche =
                            totalBudget > 0 ? (runningCumul / totalBudget) * 100 : 0;
                          const soldeMarche =
                            Math.round((totalBudget - runningCumul) * 100) / 100;
                          const isExp = expandedEaIdx === idx;
                          return (
                            <React.Fragment key={`${ea.id || ea.indice}-${idx}`}>
                              <tr
                                onClick={() => setExpandedEaIdx(isExp ? null : idx)}
                                className={`cursor-pointer transition-colors ${
                                  isExp ? 'bg-sky-50/45' : 'hover:bg-slate-50/80'
                                }`}
                              >
                                <td className="px-4 py-3 whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1.5">
                                    <span className="text-slate-400">
                                      {isExp ? (
                                        <ChevronDown className="w-3.5 h-3.5" />
                                      ) : (
                                        <ChevronRight className="w-3.5 h-3.5" />
                                      )}
                                    </span>
                                    <input
                                      type="text"
                                      defaultValue={ea.indice}
                                      key={`ind-${ea.id || idx}-${ea.indice}`}
                                      onClick={(e) => e.stopPropagation()}
                                      onBlur={(e) => {
                                        const nextInd = e.target.value.trim();
                                        if (!nextInd || nextInd === ea.indice) return;
                                        if (
                                          eas.some(
                                            (other, oi) =>
                                              oi !== idx && other.indice === nextInd
                                          )
                                        ) {
                                          e.target.value = ea.indice;
                                          onNotify?.(`L'indice "${nextInd}" existe déjà.`);
                                          return;
                                        }
                                        const oldInd = ea.indice;
                                        persistEaChanges(idx, { ...ea, indice: nextInd });
                                        updateV2((prev) => {
                                          const st = {
                                            ...(prev.carnetMesurage.statutsLignes || {}),
                                          };
                                          Object.entries(st).forEach(([k, val]) => {
                                            if (val.porteeA === oldInd) {
                                              st[k] = { ...val, porteeA: nextInd };
                                            }
                                          });
                                          const man = (
                                            prev.carnetMesurage.lignesManuelles || []
                                          ).map((m) =>
                                            m.porteeA === oldInd
                                              ? { ...m, porteeA: nextInd }
                                              : m
                                          );
                                          const tr = (prev.tronconsEgout || []).map((t) =>
                                            t.cet_porteeA === oldInd
                                              ? { ...t, cet_porteeA: nextInd }
                                              : t
                                          );
                                          return {
                                            ...prev,
                                            historiqueEA: prev.historiqueEA.map((item, i) =>
                                              i === idx
                                                ? { ...item, indice: nextInd }
                                                : item
                                            ),
                                            tronconsEgout: tr,
                                            carnetMesurage: {
                                              ...prev.carnetMesurage,
                                              statutsLignes: st,
                                              lignesManuelles: man,
                                            },
                                          };
                                        }, 'all');
                                      }}
                                      aria-label="Indice EA"
                                      className="w-20 bg-transparent border-b border-dashed border-slate-300 focus:border-[#0B4499] focus:outline-none text-[#0B4499] font-bold text-xs py-0.5"
                                    />
                                  </div>
                                </td>
                                <td className="px-3 py-3 whitespace-nowrap">
                                  <input
                                    type="date"
                                    value={ea.date || ''}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) =>
                                      persistEaChanges(idx, { ...ea, date: e.target.value })
                                    }
                                    aria-label="Date EA"
                                    className="bg-transparent border-b border-dashed border-slate-300 focus:border-[#0B4499] focus:outline-none text-xs font-mono text-slate-700 py-0.5"
                                  />
                                </td>
                                <td className="px-3 py-3 min-w-[200px]">
                                  <input
                                    type="text"
                                    defaultValue={ea.remarque || ''}
                                    key={`rem-${ea.id || idx}-${ea.remarque || ''}`}
                                    placeholder="Ajouter une remarque..."
                                    onClick={(e) => e.stopPropagation()}
                                    onBlur={(e) => {
                                      const val = e.target.value;
                                      if (val === (ea.remarque || '')) return;
                                      persistEaChanges(idx, { ...ea, remarque: val });
                                    }}
                                    className="w-full bg-transparent focus:outline-none focus:border-b focus:border-dashed focus:border-[#0B4499] text-xs text-slate-700 placeholder:text-slate-400 py-0.5"
                                  />
                                </td>
                                <td className="px-3 py-3 text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                                  {fmtEur(ea.montant)}
                                </td>
                                <td className="px-3 py-3 text-right font-mono tabular-nums font-bold text-emerald-700 whitespace-nowrap">
                                  {fmtEur(runningCumul)}
                                </td>
                                <td className="px-3 py-3 text-right font-mono tabular-nums font-bold text-amber-600 whitespace-nowrap">
                                  {pctMarche.toFixed(1)} %
                                </td>
                                <td
                                  className={`px-3 py-3 text-right font-mono tabular-nums font-bold whitespace-nowrap ${
                                    soldeMarche < 0 ? 'text-rose-600' : 'text-slate-900'
                                  }`}
                                >
                                  {fmtEur(soldeMarche)}
                                </td>
                                <td
                                  className="no-print px-4 py-3 text-right whitespace-nowrap"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <div className="inline-flex items-center justify-end gap-2.5">
                                    {confirmDevaliderIdx === idx ? (
                                      <div className="inline-flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => void handleDevaliderEa(idx)}
                                          className="px-2 py-1 rounded bg-amber-600 text-white text-[11px] font-semibold cursor-pointer"
                                        >
                                          Confirmer
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDevaliderIdx(null)}
                                          className="px-2 py-1 rounded border border-slate-200 text-[11px] cursor-pointer"
                                        >
                                          Annuler
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setConfirmDeleteEaIdx(null);
                                          setConfirmDevaliderIdx(idx);
                                        }}
                                        className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 hover:text-amber-900 cursor-pointer"
                                        title="Dévalider cet EA et le rouvrir en cours"
                                      >
                                        <Lock className="w-3.5 h-3.5" />
                                        Dévalider
                                      </button>
                                    )}

                                    {confirmDeleteEaIdx === idx ? (
                                      <div className="inline-flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => void handleDeleteEa(idx)}
                                          className="px-2 py-1 rounded bg-rose-600 text-white text-[11px] font-semibold cursor-pointer"
                                        >
                                          Supprimer
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeleteEaIdx(null)}
                                          className="px-2 py-1 rounded border border-slate-200 text-[11px] cursor-pointer"
                                        >
                                          Non
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setConfirmDevaliderIdx(null);
                                          setConfirmDeleteEaIdx(idx);
                                        }}
                                        className="p-1 rounded text-rose-600 hover:text-rose-800 hover:bg-rose-50 cursor-pointer"
                                        title="Supprimer cet EA de l’historique"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>

                              {isExp && (
                                <tr className="bg-slate-50/60">
                                  <td colSpan={8} className="p-0 border-t border-slate-200">
                                    <div className="overflow-x-auto">
                                      <table className="w-full text-xs border-collapse">
                                        <thead className="bg-slate-100 text-slate-700">
                                          <tr>
                                            <th className="px-3 py-1.5 text-center">Poste</th>
                                            <th className="px-3 py-1.5 text-left">Libellé</th>
                                            <th className="px-3 py-1.5 text-right">
                                              Qté validée
                                            </th>
                                            <th className="px-3 py-1.5 text-right">PU (€)</th>
                                            <th className="px-3 py-1.5 text-right">
                                              Montant (€)
                                            </th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 bg-white">
                                          {(ea.detailParPoste || []).map((dp, di) => {
                                            const posteRefObj = allPostes.find(
                                              (p) => p.id === dp.posteId
                                            );
                                            const pu =
                                              dp.pu && dp.pu > 0
                                                ? dp.pu
                                                : posteRefObj?.pu ??
                                                  (dp.qte
                                                    ? Math.round(
                                                        ((dp.montant || 0) / dp.qte) * 10000
                                                      ) / 10000
                                                    : 0);
                                            const orig = dp.qteOrigine ?? dp.qte;
                                            const modified =
                                              Math.abs((dp.qte || 0) - orig) > 0.0005;
                                            return (
                                              <tr
                                                key={`${dp.posteId}-${di}`}
                                                className="hover:bg-slate-50/70"
                                              >
                                                <td className="px-3 py-1.5 text-center font-mono font-bold">
                                                  <div>{dp.posteId}</div>
                                                  {posteRefObj?.ref && (
                                                    <button
                                                      type="button"
                                                      onClick={() =>
                                                        setQualiroutesState({
                                                          open: true,
                                                          query: posteRefObj.ref || '',
                                                        })
                                                      }
                                                      className="text-[10px] font-normal text-indigo-700 hover:underline cursor-pointer"
                                                    >
                                                      {posteRefObj.ref}
                                                    </button>
                                                  )}
                                                </td>
                                                <td className="px-3 py-1.5 text-slate-700">
                                                  <div>
                                                    {dp.posteLabel ||
                                                      posteRefObj?.desc ||
                                                      '—'}
                                                  </div>
                                                  {posteRefObj?.remarques &&
                                                    posteRefObj.remarques.trim() !== '' && (
                                                      <div className="mt-1 px-2 py-1 rounded border border-amber-200 bg-amber-50/75 text-[11px] text-amber-950 whitespace-pre-wrap break-words leading-relaxed">
                                                        <span className="font-bold">
                                                          Remarque MR :{' '}
                                                        </span>
                                                        {posteRefObj.remarques}
                                                      </div>
                                                    )}
                                                </td>
                                                <td className="px-3 py-1.5 text-right font-mono">
                                                  <div className="inline-flex items-center justify-end gap-1">
                                                    <input
                                                      type="text"
                                                      defaultValue={String(dp.qte)}
                                                      key={`dp-${ea.id || idx}-${dp.posteId}-${dp.qte}`}
                                                      onBlur={(e) => {
                                                        const val = evalMathExpr(
                                                          e.target.value
                                                        );
                                                        if (
                                                          val === null ||
                                                          Math.abs(val - dp.qte) < 0.0001
                                                        )
                                                          return;
                                                        const nextDetails = (
                                                          ea.detailParPoste || []
                                                        ).map((item, k) =>
                                                          k === di
                                                            ? {
                                                                ...item,
                                                                qteOrigine:
                                                                  item.qteOrigine ??
                                                                  item.qte,
                                                                qte: val,
                                                                montant: calcMt(val, pu),
                                                              }
                                                            : item
                                                        );
                                                        const nextTotal =
                                                          Math.round(
                                                            nextDetails.reduce(
                                                              (s, d) => s + (d.montant || 0),
                                                              0
                                                            ) * 100
                                                          ) / 100;
                                                        persistEaChanges(idx, {
                                                          ...ea,
                                                          detailParPoste: nextDetails,
                                                          montant: nextTotal,
                                                        });
                                                      }}
                                                      className={`w-24 px-1.5 py-0.5 rounded border text-right font-mono ${
                                                        modified
                                                          ? 'border-amber-400 bg-amber-50 font-bold text-amber-900'
                                                          : 'border-slate-200 bg-white'
                                                      }`}
                                                    />
                                                    {modified && (
                                                      <button
                                                        type="button"
                                                        title={`Rétablir quantité d’origine (${fmtFr(orig, 3)})`}
                                                        onClick={() => {
                                                          const nextDetails = (
                                                            ea.detailParPoste || []
                                                          ).map((item, k) =>
                                                            k === di
                                                              ? {
                                                                  ...item,
                                                                  qte: orig,
                                                                  montant: calcMt(orig, pu),
                                                                }
                                                              : item
                                                          );
                                                          const nextTotal =
                                                            Math.round(
                                                              nextDetails.reduce(
                                                                (s, d) =>
                                                                  s + (d.montant || 0),
                                                                0
                                                              ) * 100
                                                            ) / 100;
                                                          persistEaChanges(idx, {
                                                            ...ea,
                                                            detailParPoste: nextDetails,
                                                            montant: nextTotal,
                                                          });
                                                        }}
                                                        className="p-0.5 text-amber-700 hover:text-amber-900 cursor-pointer"
                                                      >
                                                        <RotateCcw className="w-3 h-3" />
                                                      </button>
                                                    )}
                                                  </div>
                                                </td>
                                                <td className="px-3 py-1.5 text-right font-mono">
                                                  {fmtFr(pu, 2)}
                                                </td>
                                                <td className="px-3 py-1.5 text-right font-mono font-semibold">
                                                  {fmtEur(dp.montant)}
                                                </td>
                                              </tr>
                                            );
                                          })}
                                        </tbody>
                                      </table>
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        });
                      })()}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        );
      }

      // -------------------------------------------------------------------
      // TAB 6 : CUMUL & CONCORDANCE BUDGÉTAIRE
      // -------------------------------------------------------------------
      case 6: {
        const cd = cumulData;
        if (!cd) return null;

        const avenantsIdSet = new Set((v2.avenants || []).map((a) => a.id));
        const cSearchQ = normSearch(cumulSearch);
        const filteredRows = cd.rows.filter((r) => {
          if (cSearchQ) {
            const hay = normSearch(
              `${r.p.id} ${r.p.code || ''} ${r.p.ref || ''} ${r.p.desc} ${r.p.remarques || ''} ${
                v2.justificationsCumul?.[r.p.id] || ''
              }`
            );
            if (!hay.includes(cSearchQ)) return false;
          }
          if (cumulFilterMode === 'mouvements') return r.qCumul > 0;
          if (cumulFilterMode === 'depassement') return r.pct > 100.0001;
          if (cumulFilterMode === 'dep_110') return r.pct > 110;
          if (cumulFilterMode === 'dep_110_et_1000') return r.pct > 110 && r.ecart > 1000;
          if (cumulFilterMode === 'dep_110_ou_1000') return r.pct > 110 || r.ecart > 1000;
          if (cumulFilterMode === 'non_entames') return r.qCumul === 0;
          if (cumulFilterMode === '3p') return !avenantsIdSet.has(r.p.id);
          if (cumulFilterMode === 'avenants') return avenantsIdSet.has(r.p.id);
          return true;
        });

        const sortedRows =
          cumulSortPct === 'none'
            ? filteredRows
            : [...filteredRows].sort((a, b) =>
                cumulSortPct === 'desc' ? b.pct - a.pct : a.pct - b.pct
              );

        return (
          <div className="space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="bg-white rounded-xl border border-slate-200 p-3">
                <div className="text-[10px] uppercase font-semibold text-slate-500">Budget Total</div>
                <div className="text-sm font-bold font-mono text-slate-900 mt-0.5">
                  {fmtEur(cd.tBudget)}
                </div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-3">
                <div className="text-[10px] uppercase font-semibold text-slate-500">Validé antérieur</div>
                <div className="text-sm font-bold font-mono text-emerald-700 mt-0.5">
                  {fmtEur(cd.tAvant)}
                </div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-3">
                <div className="text-[10px] uppercase font-semibold text-slate-500">EA en cours</div>
                <div className="text-sm font-bold font-mono text-sky-700 mt-0.5">
                  {fmtEur(cd.tEA)}
                </div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-3">
                <div className="text-[10px] uppercase font-semibold text-slate-500">Cumul Réel</div>
                <div className="text-sm font-bold font-mono text-[#0B4499] mt-0.5">
                  {fmtEur(cd.tReel)} ({fmtFr(cd.tPct, 1)}%)
                </div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-3">
                <div className="text-[10px] uppercase font-semibold text-slate-500">Écart global</div>
                <div
                  className={`text-sm font-bold font-mono mt-0.5 ${
                    cd.tEcart > 0 ? 'text-rose-600' : 'text-emerald-700'
                  }`}
                >
                  {cd.tEcart > 0 ? '+' : ''}
                  {fmtEur(cd.tEcart)}
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
              <div className="p-3.5 border-b border-slate-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <h2 className="text-sm font-bold text-slate-900">
                      Tableau de cumul & concordance par poste ({sortedRows.length} / {cd.rows.length})
                    </h2>
                    <input
                      type="text"
                      value={cumulSearch}
                      onChange={(e) => setCumulSearch(e.target.value)}
                      placeholder="Rechercher poste, réf., remarque MR..."
                      className="no-print px-2.5 py-1 rounded border border-slate-300 text-xs w-64 focus:border-[#0B4499] focus:outline-none"
                    />
                    <label className="no-print inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cumulShowRemarques}
                        onChange={(e) => setCumulShowRemarques(e.target.checked)}
                      />
                      Remarques MR
                    </label>
                  </div>
                  <div className="no-print flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setCumulSortPct((s) => (s === 'none' ? 'desc' : s === 'desc' ? 'asc' : 'none'))
                      }
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                        cumulSortPct !== 'none'
                          ? 'bg-sky-50 border-sky-300 text-sky-900'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {cumulSortPct === 'desc' ? (
                        <ArrowDown className="w-3.5 h-3.5" />
                      ) : (
                        <ArrowUp className="w-3.5 h-3.5" />
                      )}
                      Tri % Util.{cumulSortPct === 'desc' ? ' ↓' : cumulSortPct === 'asc' ? ' ↑' : ''}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        blurActiveInput();
                        void exportCumulConcordanceExcel(v2, sortedRows, true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      Excel Cumul
                    </button>
                  </div>
                </div>

                {/* Filtres + cases colonnes */}
                <div className="no-print flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1">
                    {(
                      [
                        { id: 'all', label: 'Tous' },
                        { id: 'mouvements', label: 'Avec mouvements' },
                        { id: 'depassement', label: 'Dépassements (>100%)' },
                        { id: 'dep_110', label: '>110%' },
                        { id: 'dep_110_et_1000', label: '>110% et >1000€' },
                        { id: 'dep_110_ou_1000', label: '>110% ou >1000€' },
                        { id: 'non_entames', label: 'Non entamés (0%)' },
                        { id: '3p', label: '3P seul' },
                        { id: 'avenants', label: 'Avenants seul' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setCumulFilterMode(f.id)}
                        className={`px-2 py-1 rounded-lg border font-semibold cursor-pointer ${
                          cumulFilterMode === f.id
                            ? 'bg-[#1e3a5f] text-white border-[#1e3a5f]'
                            : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5 text-slate-600">
                    {(
                      [
                        ['qPrevue', 'Q. Prév.'],
                        ['budget', 'Budget'],
                        ['qAvant', 'Q. Avant'],
                        ['qEa', 'Q. EA'],
                        ['mEa', 'M. EA'],
                        ['qCumul', 'Q. Cumul'],
                        ['mReel', 'Réel (€)'],
                        ['solde', 'Solde'],
                        ['pct', '% Util.'],
                        ['ecart', 'Écart'],
                        ['justif', 'Justif.'],
                      ] as const
                    ).map(([k, lbl]) => (
                      <label key={k} className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={cumulCols[k]}
                          onChange={(e) =>
                            setCumulCols((prev) => ({ ...prev, [k]: e.target.checked }))
                          }
                        />
                        {lbl}
                      </label>
                    ))}
                  </div>
                </div>
              </div>

              <div className="overflow-auto max-h-[calc(100vh-145px)] print:overflow-visible print:max-h-none">
                <table className="w-full text-xs border-collapse">
                  <thead className="sticky top-0 z-10 bg-[#1e3a5f] text-white shadow-xs">
                    <tr>
                      <th className="px-2 py-2 text-center">Poste</th>
                      <th className="px-2 py-2 text-left">Description</th>
                      <th className="px-2 py-2 text-center">U</th>
                      {cumulCols.qPrevue && <th className="px-2 py-2 text-right">Q. Prév.</th>}
                      {cumulCols.budget && <th className="px-2 py-2 text-right">Budget (€)</th>}
                      {cumulCols.qAvant && <th className="px-2 py-2 text-right">Q. Avant</th>}
                      {cumulCols.qEa && <th className="px-2 py-2 text-right">Q. EA</th>}
                      {cumulCols.mEa && <th className="px-2 py-2 text-right">M. EA (€)</th>}
                      {cumulCols.qCumul && <th className="px-2 py-2 text-right">Q. Cumul</th>}
                      {cumulCols.mReel && <th className="px-2 py-2 text-right">Réel (€)</th>}
                      {cumulCols.solde && <th className="px-2 py-2 text-right">Solde</th>}
                      {cumulCols.pct && <th className="px-2 py-2 text-center">% Util.</th>}
                      {cumulCols.ecart && <th className="px-2 py-2 text-right">Écart (€)</th>}
                      {cumulCols.justif && <th className="px-2 py-2 text-left">Justification dépassement</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {sortedRows.map((r) => (
                      <tr
                        key={r.p.id}
                        className={
                          r.pct > 100
                            ? 'bg-rose-50/45 hover:bg-rose-50/70'
                            : 'hover:bg-slate-50'
                        }
                      >
                        <td className="px-2 py-1.5 text-center font-mono font-bold align-top">
                          <div>{r.p.id}</div>
                          {r.p.ref && (
                            <button
                              type="button"
                              onClick={() =>
                                setQualiroutesState({ open: true, query: r.p.ref || '' })
                              }
                              className="text-[10px] font-normal text-indigo-700 hover:underline cursor-pointer"
                              title="Consulter Qualiroutes 2026"
                            >
                              {r.p.ref}
                            </button>
                          )}
                        </td>
                        <td className="px-2 py-1.5 text-slate-800 max-w-[300px] align-top">
                          <div>{r.p.desc}</div>
                          {cumulShowRemarques && r.p.remarques && r.p.remarques.trim() !== '' && (
                            <div className="mt-1 px-2 py-1 rounded border border-amber-200 bg-amber-50/75 text-[11px] text-amber-950 whitespace-pre-wrap break-words leading-relaxed">
                              <span className="font-bold">Remarque MR : </span>
                              {r.p.remarques}
                            </div>
                          )}
                        </td>
                        <td className="px-2 py-1.5 text-center text-slate-500 align-top">{r.p.u}</td>
                        {cumulCols.qPrevue && (
                          <td className="px-2 py-1.5 text-right font-mono align-top">
                            {fmtFr(r.p.qte, 3)}
                          </td>
                        )}
                        {cumulCols.budget && (
                          <td className="px-2 py-1.5 text-right font-mono align-top">
                            {fmtEur(r.mBudget)}
                          </td>
                        )}
                        {cumulCols.qAvant && (
                          <td className="px-2 py-1.5 text-right font-mono text-slate-600 align-top">
                            {fmtFr(r.qAvant, 3)}
                          </td>
                        )}
                        {cumulCols.qEa && (
                          <td className="px-2 py-1.5 text-right font-mono text-sky-700 align-top">
                            {fmtFr(r.qEA, 3)}
                          </td>
                        )}
                        {cumulCols.mEa && (
                          <td className="px-2 py-1.5 text-right font-mono text-sky-700 align-top">
                            {fmtEur(r.mEA)}
                          </td>
                        )}
                        {cumulCols.qCumul && (
                          <td className="px-2 py-1.5 text-right font-mono font-semibold align-top">
                            {fmtFr(r.qCumul, 3)}
                          </td>
                        )}
                        {cumulCols.mReel && (
                          <td className="px-2 py-1.5 text-right font-mono font-semibold align-top">
                            {fmtEur(r.mReel)}
                          </td>
                        )}
                        {cumulCols.solde && (
                          <td
                            className={`px-2 py-1.5 text-right font-mono align-top ${
                              r.solde < 0 ? 'text-rose-600 font-bold' : 'text-slate-600'
                            }`}
                          >
                            {fmtFr(r.solde, 3)}
                          </td>
                        )}
                        {cumulCols.pct && (
                          <td className="px-2 py-1.5 text-center align-top">
                            <span
                              className={`inline-block px-1.5 py-0.5 rounded font-mono text-[10px] font-bold ${
                                r.pct > 100
                                  ? 'bg-rose-100 text-rose-800'
                                  : r.pct >= 90
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {fmtFr(r.pct, 1)}%
                            </span>
                            <div className="mt-1 h-1.5 w-14 mx-auto rounded-full bg-slate-200 overflow-hidden">
                              <div
                                className={`h-full ${
                                  r.pct > 100
                                    ? 'bg-rose-600'
                                    : r.pct >= 90
                                    ? 'bg-amber-500'
                                    : 'bg-emerald-600'
                                }`}
                                style={{ width: `${Math.min(100, Math.max(0, r.pct))}%` }}
                              />
                            </div>
                          </td>
                        )}
                        {cumulCols.ecart && (
                          <td
                            className={`px-2 py-1.5 text-right font-mono font-bold align-top ${
                              r.ecart > 0 ? 'text-rose-600' : 'text-emerald-700'
                            }`}
                          >
                            {r.ecart > 0 ? '+' : ''}
                            {fmtEur(r.ecart)}
                          </td>
                        )}
                        {cumulCols.justif && (
                          <td className="px-2 py-1.5 min-w-[180px] align-top">
                            <input
                              type="text"
                              defaultValue={v2.justificationsCumul?.[r.p.id] || ''}
                              key={`${r.p.id}-${v2.justificationsCumul?.[r.p.id] || ''}`}
                              placeholder="Justification..."
                              onBlur={(e) => {
                                const val = e.target.value;
                                updateV2(
                                  (prev) => ({
                                    ...prev,
                                    justificationsCumul: {
                                      ...prev.justificationsCumul,
                                      [r.p.id]: val,
                                    },
                                  }),
                                  'carnet',
                                  { debounceMs: 300 }
                                );
                              }}
                              className="w-full px-2 py-1 rounded border border-slate-200 text-xs"
                            />
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                  {sortedRows.length > 0 && (() => {
                    const fBudget = sortedRows.reduce((s, r) => s + r.mBudget, 0);
                    const fMEa = sortedRows.reduce((s, r) => s + r.mEA, 0);
                    const fMReel = sortedRows.reduce((s, r) => s + r.mReel, 0);
                    const fEcart = fMReel - fBudget;
                    const fPct = fBudget > 0 ? (fMReel / fBudget) * 100 : 0;
                    const labelColSpan = 3 + (cumulCols.qPrevue ? 1 : 0);
                    return (
                      <tfoot>
                        <tr className="bg-[#1e3a5f] text-white font-bold">
                          <td
                            colSpan={labelColSpan}
                            className="px-2.5 py-2 text-right uppercase text-[11px]"
                          >
                            Total ({sortedRows.length} postes affichés) :
                          </td>
                          {cumulCols.budget && (
                            <td className="px-2 py-2 text-right font-mono tabular-nums">
                              {fmtEur(fBudget)}
                            </td>
                          )}
                          {cumulCols.qAvant && <td />}
                          {cumulCols.qEa && <td />}
                          {cumulCols.mEa && (
                            <td className="px-2 py-2 text-right font-mono tabular-nums text-sky-200">
                              {fmtEur(fMEa)}
                            </td>
                          )}
                          {cumulCols.qCumul && <td />}
                          {cumulCols.mReel && (
                            <td className="px-2 py-2 text-right font-mono tabular-nums">
                              {fmtEur(fMReel)}
                            </td>
                          )}
                          {cumulCols.solde && <td />}
                          {cumulCols.pct && (
                            <td className="px-2 py-2 text-center font-mono tabular-nums">
                              {fmtFr(fPct, 1)}%
                            </td>
                          )}
                          {cumulCols.ecart && (
                            <td
                              className={`px-2 py-2 text-right font-mono tabular-nums ${
                                fEcart > 0 ? 'text-rose-200' : 'text-emerald-200'
                              }`}
                            >
                              {fEcart > 0 ? '+' : ''}
                              {fmtEur(fEcart)}
                            </td>
                          )}
                          {cumulCols.justif && <td />}
                        </tr>
                      </tfoot>
                    );
                  })()}
                </table>
              </div>
            </div>
          </div>
        );
      }

      // -------------------------------------------------------------------
      // TAB 7 : DÉLAIS & CALENDRIERS WALLONS (PRIORITAIRE -> JDT + CALENDRIER)
      // -------------------------------------------------------------------
      case 7: {
        const comp = delayComp!;
        const dl = comp.dl;
        const paintDate = (iso: string) => {
          updateV2(
            (prev) => {
              const jm = { ...(prev.delais.joursMarques || {}) };
              if (paintTool === 'clear') delete jm[iso];
              else jm[iso] = paintTool;
              return { ...prev, delais: { ...prev.delais, joursMarques: jm } };
            },
            'delais',
            { debounceMs: 400 }
          );
        };

        const applyDateRange = (
          startIso: string,
          endIso: string,
          targetKind: 'intemperie' | 'conge' | 'ferie' | 'clear',
          skipWe: boolean
        ) => {
          if (!startIso || !endIso) return;
          const d0 = new Date(`${startIso}T00:00:00`);
          const d1 = new Date(`${endIso}T00:00:00`);
          if (Number.isNaN(d0.getTime()) || Number.isNaN(d1.getTime()) || d0 > d1) {
            onNotify?.('Plage de dates invalide.');
            return;
          }
          let count = 0;
          updateV2((prev) => {
            const jm = { ...(prev.delais.joursMarques || {}) };
            const cur = new Date(d0);
            while (cur <= d1) {
              const dow = cur.getDay();
              if (!skipWe || (dow !== 0 && dow !== 6)) {
                const iso = formatIsoYmd(cur);
                if (targetKind === 'clear') delete jm[iso];
                else jm[iso] = targetKind;
                count += 1;
              }
              cur.setDate(cur.getDate() + 1);
            }
            return { ...prev, delais: { ...prev.delais, joursMarques: jm } };
          }, 'delais');
          onNotify?.(
            targetKind === 'clear'
              ? `${count} jour(s) effacé(s) sur la plage.`
              : `${count} jour(s) encodé(s) (${targetKind}) et synchronisés.`
          );
        };

        const prefillWalloonYear = (yr: number) => {
          const hols = getLegalAndWalloonHolidaysForYear(yr);
          updateV2((prev) => {
            const jm = { ...(prev.delais.joursMarques || {}) };
            hols.forEach((h) => {
              if (!jm[h.iso]) jm[h.iso] = 'ferie';
            });
            return { ...prev, delais: { ...prev.delais, joursMarques: jm } };
          }, 'delais');
          onNotify?.(
            `Jours fériés wallons ${yr} (y compris Fête du Roi selon tableau INASEP) pré-encodés et synchronisés.`
          );
        };

        const intemperiesCount = Object.values(dl.joursMarques || {}).filter(
          (v) => v === 'intemperie'
        ).length;
        const congesCount = Object.values(dl.joursMarques || {}).filter(
          (v) => v === 'conge'
        ).length;
        const feriesCount = Object.values(dl.joursMarques || {}).filter(
          (v) => v === 'ferie'
        ).length;
        const pctConsumed = comp.totalExec > 0 ? (comp.consumedExec / comp.totalExec) * 100 : 0;
        const isDepasse =
          (comp.executionDepasse?.JO || 0) > 0 || (comp.executionDepasse?.JC || 0) > 0;
        const isSurveiller = !isDepasse && pctConsumed >= 80;

        return (
          <div className="space-y-4">
            <div className="no-print bg-sky-50 border border-sky-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-sky-900">
              <div className="flex items-center gap-2">
                <Info className="w-4 h-4 shrink-0 text-sky-700" />
                <span>
                  <strong>Feuille de délai prioritaire :</strong> Toute intempérie, congé, jour férié wallon (y compris Fête du Roi) ou arrêt encodé ici se retranscrit automatiquement dans <strong>Mes JDT</strong> et le <strong>Calendrier B.O.C</strong>.
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-sky-300 bg-white overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setDelaySubTab('calendrier')}
                    className={`px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                      delaySubTab === 'calendrier'
                        ? 'bg-[#0B4499] text-white'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    Calendrier & Saisie
                  </button>
                  <button
                    type="button"
                    onClick={() => setDelaySubTab('inasep')}
                    className={`px-2.5 py-1.5 text-xs font-semibold border-l border-sky-300 cursor-pointer ${
                      delaySubTab === 'inasep'
                        ? 'bg-[#0B4499] text-white'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    Aperçu format INASEP
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => printHtmlIframe(buildInasepDelaySheetHtml(v2))}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B4499] hover:bg-[#09367a] text-white font-semibold cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Imprimer / PDF INASEP
                </button>
                <button
                  type="button"
                  onClick={() => void exportFeuilleDelaisExcel(v2)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white font-semibold cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Excel Délais
                </button>
              </div>
            </div>

            {/* 5 Cartes synthèse Délais + Statut */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="bg-white rounded-xl border border-slate-200 p-3">
                <div className="text-[10px] uppercase font-semibold text-slate-500">
                  Délai total autorisé
                </div>
                <div className="text-sm font-bold font-mono text-slate-900 mt-0.5">
                  {comp.groupes.JO} JO / {comp.groupes.JC} JC
                </div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-3">
                <div className="text-[10px] uppercase font-semibold text-slate-500">
                  Consommés
                </div>
                <div className="text-sm font-bold font-mono text-[#0B4499] mt-0.5">
                  {comp.consumedExec} / {comp.totalExec} j ({fmtFr(pctConsumed, 0)}%)
                </div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-3">
                <div className="text-[10px] uppercase font-semibold text-slate-500">
                  Solde restant
                </div>
                <div
                  className={`text-sm font-bold font-mono mt-0.5 ${
                    isDepasse ? 'text-rose-600' : 'text-emerald-700'
                  }`}
                >
                  {comp.executionRestant.JO} JO / {comp.executionRestant.JC} JC
                </div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-3">
                <div className="text-[10px] uppercase font-semibold text-slate-500">
                  Intemp. / Congés / Fériés
                </div>
                <div className="text-sm font-bold font-mono text-slate-800 mt-0.5">
                  {intemperiesCount}I · {congesCount}C · {feriesCount}F
                </div>
              </div>
              <div
                className={`rounded-xl border p-3 ${
                  isDepasse
                    ? 'bg-rose-50 border-rose-200'
                    : isSurveiller
                    ? 'bg-amber-50 border-amber-200'
                    : 'bg-emerald-50 border-emerald-200'
                }`}
              >
                <div className="text-[10px] uppercase font-semibold text-slate-600">
                  Statut délai
                </div>
                <div
                  className={`text-sm font-bold mt-0.5 ${
                    isDepasse
                      ? 'text-rose-700'
                      : isSurveiller
                      ? 'text-amber-800'
                      : 'text-emerald-800'
                  }`}
                >
                  {isDepasse
                    ? 'Délai dépassé'
                    : isSurveiller
                    ? 'À surveiller (≥80%)'
                    : 'En cours — Conforme'}
                </div>
              </div>
            </div>

            {delaySubTab === 'inasep' ? (
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
                <div className="no-print px-4 py-2.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
                  <span className="text-xs font-bold text-slate-800">
                    Document officiel A4 Portrait — Feuille de délais INASEP
                  </span>
                  <button
                    type="button"
                    onClick={() => printHtmlIframe(buildInasepDelaySheetHtml(v2))}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B4499] text-white text-xs font-semibold cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Imprimer / Enregistrer PDF
                  </button>
                </div>
                <iframe
                  title="Feuille de délais INASEP"
                  srcDoc={buildInasepDelaySheetHtml(v2)}
                  className="w-full h-[76vh] bg-slate-200 border-0"
                />
              </div>
            ) : (
              <>
                {/* Paramètres généraux délais + Prolongations + Arrêts */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                  <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 text-xs">
                    <h3 className="font-bold text-slate-900 flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-[#1e3a5f]" />
                      Paramètres d’exécution
                    </h3>
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block font-semibold text-slate-600 mb-1">
                          Ordre de service (OS)
                        </label>
                        <input
                          type="date"
                          value={dl.os}
                          onChange={(e) =>
                            updateV2(
                              (prev) => ({ ...prev, delais: { ...prev.delais, os: e.target.value } }),
                              'delais',
                              { debounceMs: 300 }
                            )
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-600 mb-1">Délai initial</label>
                        <div className="flex gap-1">
                          <input
                            type="number"
                            min={0}
                            value={dl.base}
                            onChange={(e) =>
                              updateV2(
                                (prev) => ({
                                  ...prev,
                                  delais: { ...prev.delais, base: Number(e.target.value) || 0 },
                                }),
                                'delais',
                                { debounceMs: 400 }
                              )
                            }
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-200"
                          />
                          <select
                            value={dl.unite}
                            onChange={(e) =>
                              updateV2(
                                (prev) => ({
                                  ...prev,
                                  delais: { ...prev.delais, unite: e.target.value as PcDelayUnit },
                                }),
                                'delais'
                              )
                            }
                            className="px-2 py-1.5 rounded-lg border border-slate-200"
                          >
                            <option value="JO">JO</option>
                            <option value="JC">JC</option>
                          </select>
                        </div>
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-600 mb-1">
                          Début Mise en Service
                        </label>
                        <input
                          type="date"
                          value={dl.dateMes}
                          onChange={(e) =>
                            updateV2(
                              (prev) => ({
                                ...prev,
                                delais: { ...prev.delais, dateMes: e.target.value },
                              }),
                              'delais',
                              { debounceMs: 300 }
                            )
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-600 mb-1">Durée MES</label>
                        <div className="flex gap-1">
                          <input
                            type="number"
                            min={0}
                            value={dl.mesDuree}
                            onChange={(e) =>
                              updateV2(
                                (prev) => ({
                                  ...prev,
                                  delais: { ...prev.delais, mesDuree: Number(e.target.value) || 0 },
                                }),
                                'delais',
                                { debounceMs: 400 }
                              )
                            }
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-200"
                          />
                          <select
                            value={dl.mesUnite}
                            onChange={(e) =>
                              updateV2(
                                (prev) => ({
                                  ...prev,
                                  delais: { ...prev.delais, mesUnite: e.target.value as PcDelayUnit },
                                }),
                                'delais'
                              )
                            }
                            className="px-2 py-1.5 rounded-lg border border-slate-200"
                          >
                            <option value="JO">JO</option>
                            <option value="JC">JC</option>
                          </select>
                        </div>
                      </div>
                    </div>
                    <div className="pt-2 border-t border-slate-100 grid grid-cols-2 gap-2 text-center">
                      <div className="bg-slate-50 rounded-lg p-2">
                        <div className="text-[10px] text-slate-500">Consommés</div>
                        <div className="font-bold font-mono text-slate-900">
                          {comp.consumedExec} / {comp.totalExec} j
                        </div>
                      </div>
                      <div className="bg-slate-50 rounded-lg p-2">
                        <div className="text-[10px] text-slate-500">Restant JO / JC</div>
                        <div
                          className={`font-bold font-mono ${
                            comp.executionRestant.JO < 0 ? 'text-rose-600' : 'text-emerald-700'
                          }`}
                        >
                          {comp.executionRestant.JO} JO / {comp.executionRestant.JC} JC
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Prolongations */}
                  <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5 text-xs">
                    <h3 className="font-bold text-slate-900 flex items-center gap-1.5">
                      <CalendarPlus className="w-4 h-4 text-emerald-700" />
                      Prolongations de délai
                    </h3>
                    <div className="flex gap-1.5">
                      <input
                        type="number"
                        min={1}
                        value={newProlVal}
                        onChange={(e) => setNewProlVal(Number(e.target.value) || 0)}
                        className="w-16 px-2 py-1 rounded border border-slate-200"
                      />
                      <select
                        value={newProlUnit}
                        onChange={(e) => setNewProlUnit(e.target.value as PcDelayUnit)}
                        className="px-2 py-1 rounded border border-slate-200"
                      >
                        <option value="JO">JO</option>
                        <option value="JC">JC</option>
                      </select>
                      <input
                        type="text"
                        value={newProlMotif}
                        onChange={(e) => setNewProlMotif(e.target.value)}
                        placeholder="Motif..."
                        className="flex-1 px-2 py-1 rounded border border-slate-200"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (newProlVal <= 0) return;
                          updateV2(
                            (prev) => ({
                              ...prev,
                              delais: {
                                ...prev.delais,
                                delaisCompl: [
                                  ...(prev.delais.delaisCompl || []),
                                  {
                                    valeur: newProlVal,
                                    duree: newProlVal,
                                    unite: newProlUnit,
                                    motif: newProlMotif.trim(),
                                  },
                                ],
                              },
                            }),
                            'delais'
                          );
                          setNewProlMotif('');
                        }}
                        className="px-2.5 py-1 rounded bg-emerald-700 text-white font-semibold cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                    <div className="space-y-1 max-h-28 overflow-y-auto">
                      {(dl.delaisCompl || []).map((c, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between bg-emerald-50/70 border border-emerald-200 rounded px-2 py-1"
                        >
                          <span>
                            <strong>
                              +{c.valeur ?? c.duree} {c.unite}
                            </strong>{' '}
                            {c.motif ? `— ${c.motif}` : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              updateV2(
                                (prev) => ({
                                  ...prev,
                                  delais: {
                                    ...prev.delais,
                                    delaisCompl: prev.delais.delaisCompl.filter((_, i) => i !== idx),
                                  },
                                }),
                                'delais'
                              )
                            }
                            className="text-rose-500 hover:text-rose-700"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                      {dl.delaisCompl.length === 0 && (
                        <p className="text-slate-400 italic">Aucune prolongation enregistrée.</p>
                      )}
                    </div>
                  </div>

                  {/* Arrêts / Chantier staté */}
                  <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5 text-xs">
                    <h3 className="font-bold text-slate-900 flex items-center gap-1.5">
                      <PauseCircle className="w-4 h-4 text-rose-600" />
                      Suspensions & Arrêts de délai
                    </h3>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="date"
                        value={newArretDebut}
                        onChange={(e) => setNewArretDebut(e.target.value)}
                        className="px-2 py-1 rounded border border-slate-200"
                        title="Date de suspension"
                      />
                      <input
                        type="date"
                        value={newArretReprise}
                        onChange={(e) => setNewArretReprise(e.target.value)}
                        className="px-2 py-1 rounded border border-slate-200"
                        title="Date de reprise (optionnelle)"
                      />
                    </div>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={newArretMotif}
                        onChange={(e) => setNewArretMotif(e.target.value)}
                        placeholder="Motif de suspension..."
                        className="flex-1 px-2 py-1 rounded border border-slate-200"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!newArretDebut) return;
                          if (newArretReprise && newArretReprise < newArretDebut) {
                            onNotify?.('La date de reprise doit être postérieure ou égale à la date de suspension.');
                            return;
                          }
                          updateV2(
                            (prev) => ({
                              ...prev,
                              delais: {
                                ...prev.delais,
                                arrets: [
                                  ...(prev.delais.arrets || []),
                                  {
                                    dateDebut: newArretDebut,
                                    dateReprise: newArretReprise || undefined,
                                    motif: newArretMotif.trim(),
                                  },
                                ],
                              },
                            }),
                            'delais'
                          );
                          setNewArretMotif('');
                        }}
                        className="px-2.5 py-1 rounded bg-rose-600 text-white font-semibold cursor-pointer"
                      >
                        + Arrêt
                      </button>
                    </div>
                    <div className="space-y-1 max-h-24 overflow-y-auto">
                      {(dl.arrets || []).map((a, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between bg-rose-50/70 border border-rose-200 rounded px-2 py-1"
                        >
                          <span>
                            <strong>{a.dateDebut}</strong> → {a.dateReprise || 'en cours'}
                            {a.motif ? ` (${a.motif})` : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              updateV2(
                                (prev) => ({
                                  ...prev,
                                  delais: {
                                    ...prev.delais,
                                    arrets: prev.delais.arrets.filter((_, i) => i !== idx),
                                  },
                                }),
                                'delais'
                              )
                            }
                            className="text-rose-500 hover:text-rose-700"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Pré-encodage rapide plages & congés */}
                <div className="no-print bg-white rounded-xl border border-slate-200 p-3.5 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">
                      Pré-encodage par plage & jours fériés ({selectedCalYear})
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => prefillWalloonYear(selectedCalYear)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 font-semibold cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        JF wallons {selectedCalYear}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          applyDateRange(
                            `${selectedCalYear}-07-15`,
                            `${selectedCalYear}-08-05`,
                            'conge',
                            true
                          )
                        }
                        className="px-2.5 py-1 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 font-semibold cursor-pointer"
                      >
                        Été GC (15/07 → 05/08)
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          applyDateRange(
                            `${selectedCalYear}-12-24`,
                            `${selectedCalYear + 1}-01-02`,
                            'conge',
                            true
                          )
                        }
                        className="px-2.5 py-1 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 font-semibold cursor-pointer"
                      >
                        Hiver (24/12 → 02/01)
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                    <span className="font-semibold text-slate-600">Du</span>
                    <input
                      type="date"
                      value={rangeIntStart}
                      onChange={(e) => setRangeIntStart(e.target.value)}
                      className="px-2 py-1 rounded border border-slate-200"
                    />
                    <span className="font-semibold text-slate-600">Au</span>
                    <input
                      type="date"
                      value={rangeIntEnd}
                      onChange={(e) => setRangeIntEnd(e.target.value)}
                      className="px-2 py-1 rounded border border-slate-200"
                    />
                    <select
                      value={rangeIntKind}
                      onChange={(e) =>
                        setRangeIntKind(e.target.value as 'intemperie' | 'conge' | 'ferie')
                      }
                      className="px-2 py-1 rounded border border-slate-200 font-semibold"
                    >
                      <option value="intemperie">Intempérie (I)</option>
                      <option value="conge">Congé Entr. (C)</option>
                      <option value="ferie">Jour Férié (F)</option>
                    </select>
                    <label className="inline-flex items-center gap-1 text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={rangeIntSkipWe}
                        onChange={(e) => setRangeIntSkipWe(e.target.checked)}
                      />
                      Ignorer week-ends
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        applyDateRange(rangeIntStart, rangeIntEnd, rangeIntKind, rangeIntSkipWe)
                      }
                      disabled={!rangeIntStart || !rangeIntEnd}
                      className="px-3 py-1 rounded-lg bg-[#0B4499] text-white font-semibold disabled:opacity-40 cursor-pointer"
                    >
                      Appliquer plage
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        applyDateRange(rangeIntStart, rangeIntEnd, 'clear', rangeIntSkipWe)
                      }
                      disabled={!rangeIntStart || !rangeIntEnd}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    >
                      Effacer plage
                    </button>
                  </div>
                </div>

                {/* Calendrier interactif de pointage (styles ProjectController V2 .cal-day-*) */}
                <div
                  id="zone-calendrier-delai"
                  className={`bg-white rounded-lg border border-slate-300/90 p-4 space-y-3 ${
                    sansCalendrierPrint ? 'print:hidden' : ''
                  }`}
                >
                  <div className="no-print flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-slate-700 mr-1">Pinceau :</span>
                      {(
                        [
                          {
                            id: 'intemperie',
                            label: 'Intempérie (I)',
                            cls: 'bg-[#0e7490] text-white',
                            icon: CloudRain,
                          },
                          {
                            id: 'conge',
                            label: 'Congé Entr. (C)',
                            cls: 'bg-[#b45309] text-white',
                            icon: Calendar,
                          },
                          {
                            id: 'ferie',
                            label: 'Jour Férié (F)',
                            cls: 'bg-[#be123c] text-white',
                            icon: Sparkles,
                          },
                          {
                            id: 'clear',
                            label: 'Effacer',
                            cls: 'bg-slate-700 text-white',
                            icon: Eraser,
                          },
                        ] as const
                      ).map((tool) => {
                        const TIcon = tool.icon;
                        const active = paintTool === tool.id;
                        return (
                          <button
                            key={tool.id}
                            type="button"
                            onClick={() => setPaintTool(tool.id)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-bold border cursor-pointer ${
                              active
                                ? tool.cls + ' border-transparent shadow-xs'
                                : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <TIcon className="w-3.5 h-3.5" />
                            {tool.label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => prefillWalloonYear(selectedCalYear)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-900 text-xs font-bold cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Pré-encoder JF wallons {selectedCalYear}
                      </button>
                      <div className="inline-flex items-center rounded border border-slate-300 bg-slate-50">
                        <button
                          type="button"
                          onClick={() => setSelectedCalYear((y) => y - 1)}
                          className="px-2.5 py-1 text-xs font-bold hover:bg-slate-200/70 rounded-l cursor-pointer"
                        >
                          ‹
                        </button>
                        <span className="px-3 py-1 text-xs font-bold font-mono">{selectedCalYear}</span>
                        <button
                          type="button"
                          onClick={() => setSelectedCalYear((y) => y + 1)}
                          className="px-2.5 py-1 text-xs font-bold hover:bg-slate-200/70 rounded-r cursor-pointer"
                        >
                          ›
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 select-none">
                    {Array.from({ length: 12 }, (_, mIdx) => {
                      const firstDay = new Date(selectedCalYear, mIdx, 1);
                      const daysInMonth = new Date(selectedCalYear, mIdx + 1, 0).getDate();
                      const leadBlanks = (firstDay.getDay() + 6) % 7;
                      return (
                        <div
                          key={mIdx}
                          className="border border-slate-300/90 rounded-lg p-2 bg-slate-50/50"
                        >
                          <div className="text-xs font-bold text-[#1e3a5f] text-center mb-1.5">
                            {MOIS_FR[mIdx]} {selectedCalYear}
                          </div>
                          <div className="grid grid-cols-7 gap-0.5 text-[10px] text-center font-bold text-slate-500 mb-1">
                            <span>L</span>
                            <span>M</span>
                            <span>M</span>
                            <span>J</span>
                            <span>V</span>
                            <span>S</span>
                            <span>D</span>
                          </div>
                          <div className="grid grid-cols-7 gap-0.5">
                            {Array.from({ length: leadBlanks }).map((_, bi) => (
                              <div key={`b-${bi}`} />
                            ))}
                            {Array.from({ length: daysInMonth }, (_, di) => {
                              const dayNum = di + 1;
                              const d = new Date(selectedCalYear, mIdx, dayNum);
                              const iso = formatIsoYmd(d);
                              const dow = d.getDay();
                              const isWe = dow === 0 || dow === 6;
                              const mark = dl.joursMarques[iso] || '';
                              const walloonLabel = getWalloonHolidayByDate(iso)?.name || '';
                              const isArret = comp.estEnArret(d);
                              const isMes = Boolean(
                                comp.dateMes && !Number.isNaN(comp.dateMes.getTime()) && d >= comp.dateMes
                              );
                              let dayCls = isMes
                                ? isWe
                                  ? 'cal-day-weekend-mes'
                                  : 'cal-day-mes'
                                : isWe
                                ? 'cal-day-weekend'
                                : 'cal-day-normal';
                              if (isArret) dayCls = 'cal-day-arret';
                              else if (mark === 'intemperie') dayCls = 'cal-day-intemperie';
                              else if (mark === 'conge') dayCls = 'cal-day-conge';
                              else if (mark === 'ferie' || (!isWe && walloonLabel)) dayCls = 'cal-day-ferie';

                              return (
                                <button
                                  key={iso}
                                  type="button"
                                  onMouseDown={() => {
                                    setIsPainting(true);
                                    paintDate(iso);
                                  }}
                                  onMouseEnter={() => {
                                    if (isPainting) paintDate(iso);
                                  }}
                                  title={`${iso}${walloonLabel ? ` (${walloonLabel})` : ''}${mark ? ` [${mark}]` : ''}${isArret ? ' [Arrêt]' : ''}${isMes ? ' [MES]' : ''}`}
                                  className={`cal-day-cell ${dayCls}`}
                                >
                                  {dayNum}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Légende officielle ProjectController V2 (#zone-legende-cal) */}
                  <div
                    id="zone-legende-cal"
                    className={`pt-2 border-t border-slate-200 flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-700 ${
                      sansCalendrierPrint ? 'print:hidden' : ''
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3.5 h-3.5 rounded border border-slate-300 bg-white inline-block" />
                      Jour ouvrable
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3.5 h-3.5 rounded bg-[#e2e8f0] border border-slate-300 inline-block" />
                      Week-end
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3.5 h-3.5 rounded bg-[#e0f2fe] border border-[#7dd3fc] inline-block" />
                      Mise en Service (MES)
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3.5 h-3.5 rounded bg-[#0e7490] inline-block" />
                      Intempérie (I)
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3.5 h-3.5 rounded bg-[#b45309] inline-block" />
                      Congé Entrepreneur (C)
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3.5 h-3.5 rounded bg-[#be123c] inline-block" />
                      Jour Férié wallon (F)
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3.5 h-3.5 rounded bg-[#4a1d96] inline-block" />
                      Arrêt / Suspension
                    </span>
                  </div>
                </div>

                {/* Tableau mensuel de décompte */}
                <div className="bg-white rounded-lg border border-slate-300/90 overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900">
                      Tableau récapitulatif mensuel du délai
                    </h3>
                    <label className="no-print inline-flex items-center gap-1.5 text-xs text-slate-700 font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={sansCalendrierPrint}
                        onChange={(e) => setSansCalendrierPrint(e.target.checked)}
                      />
                      Masquer les grilles calendrier à l’impression
                    </label>
                  </div>
                  <div className="overflow-auto max-h-[calc(100vh-145px)] print:overflow-visible print:max-h-none">
                    <table className="w-full text-xs border-collapse">
                      <thead className="sticky top-0 z-10 bg-[#1e3a5f] text-white shadow-xs">
                        <tr>
                          <th className="px-2 py-2 text-left">Mois</th>
                          <th className="px-2 py-2 text-center">J. Cal</th>
                          <th className="px-2 py-2 text-center">Sam</th>
                          <th className="px-2 py-2 text-center">Dim</th>
                          <th className="px-2 py-2 text-center">Fériés</th>
                          <th className="px-2 py-2 text-center">Congés</th>
                          <th className="px-2 py-2 text-left">Détail intemp.</th>
                          <th className="px-2 py-2 text-center">Intemp.</th>
                          <th className="px-2 py-2 text-center">À déduire</th>
                          <th className="px-2 py-2 text-center">Employés</th>
                          <th className="px-2 py-2 text-left">Observations (éditables)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {comp.rows.map((r) => {
                          const mKey = `${r.y}-${String(r.m + 1).padStart(2, '0')}`;
                          const obs = getMonthObservationLines(r, dl, true);
                          return (
                            <tr key={mKey} className="hover:bg-slate-50">
                              <td className="px-2 py-1.5 font-semibold text-slate-800 whitespace-nowrap">
                                {MOIS_FR[r.m]} {r.y}
                              </td>
                              <td className="px-2 py-1.5 text-center font-mono tabular-nums">{r.nbJ}</td>
                              <td className="px-2 py-1.5 text-center font-mono tabular-nums">{r.nSam}</td>
                              <td className="px-2 py-1.5 text-center font-mono tabular-nums">{r.nDim}</td>
                              <td className="px-2 py-1.5 text-center font-mono tabular-nums">{r.nFer}</td>
                              <td className="px-2 py-1.5 text-center font-mono tabular-nums">{r.nCon}</td>
                              <td className="px-2 py-1.5 font-mono text-slate-500">{r.intDetail}</td>
                              <td className="px-2 py-1.5 text-center font-mono tabular-nums">{r.nInt}</td>
                              <td className="px-2 py-1.5 text-center font-mono font-bold tabular-nums">{r.ded}</td>
                              <td className="px-2 py-1.5 text-center font-mono font-bold text-[#0B4499] tabular-nums">
                                {r.emp}
                              </td>
                              <td className="px-2 py-1.5 min-w-[200px]">
                                <div className="flex items-center gap-1">
                                  <input
                                    type="text"
                                    defaultValue={obs.isOverridden ? obs.rawOverride : obs.autoText}
                                    key={`${mKey}-${obs.rawOverride}-${obs.autoText}`}
                                    onBlur={(e) => {
                                      const val = e.target.value;
                                      if (!obs.isOverridden && val === obs.autoText) return;
                                      updateV2(
                                        (prev) => ({
                                          ...prev,
                                          delais: {
                                            ...prev.delais,
                                            observationsOverrides: {
                                              ...prev.delais.observationsOverrides,
                                              [mKey]: val,
                                            },
                                          },
                                        }),
                                        'delais',
                                        { debounceMs: 300 }
                                      );
                                    }}
                                    className={`w-full px-2 py-1 rounded border text-xs ${
                                      obs.isOverridden
                                        ? 'border-amber-400 bg-amber-50/70'
                                        : 'border-slate-200 bg-white'
                                    }`}
                                  />
                                  {obs.isOverridden && (
                                    <button
                                      type="button"
                                      title="Rétablir observation automatique"
                                      onClick={() =>
                                        updateV2((prev) => {
                                          const nextOv = {
                                            ...(prev.delais.observationsOverrides || {}),
                                          };
                                          delete nextOv[mKey];
                                          return {
                                            ...prev,
                                            delais: {
                                              ...prev.delais,
                                              observationsOverrides: nextOv,
                                            },
                                          };
                                        }, 'delais')
                                      }
                                      className="no-print p-1 rounded border border-amber-200 text-amber-700 hover:bg-amber-100 cursor-pointer shrink-0"
                                    >
                                      <RotateCcw className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                        {comp.rows.length === 0 && (
                          <tr>
                            <td colSpan={11} className="px-4 py-8 text-center text-slate-400">
                              Renseignez une date d’ordre de service (OS) pour générer le tableau mensuel.
                            </td>
                          </tr>
                        )}
                      </tbody>
                      {comp.rows.length > 0 && (() => {
                        const sNbJ = comp.rows.reduce((s, x) => s + x.nbJ, 0);
                        const sSam = comp.rows.reduce((s, x) => s + x.nSam, 0);
                        const sDim = comp.rows.reduce((s, x) => s + x.nDim, 0);
                        const sFer = comp.rows.reduce((s, x) => s + x.nFer, 0);
                        const sCon = comp.rows.reduce((s, x) => s + x.nCon, 0);
                        const sInt = comp.rows.reduce((s, x) => s + x.nInt, 0);
                        const sDed = comp.rows.reduce((s, x) => s + x.ded, 0);
                        const sEmp = comp.rows.reduce((s, x) => s + x.emp, 0);
                        return (
                          <tfoot>
                            <tr className="bg-[#1e3a5f] text-white font-bold">
                              <td className="px-2 py-2 uppercase text-[11px]">Totaux</td>
                              <td className="px-2 py-2 text-center font-mono tabular-nums">{sNbJ}</td>
                              <td className="px-2 py-2 text-center font-mono tabular-nums">{sSam}</td>
                              <td className="px-2 py-2 text-center font-mono tabular-nums">{sDim}</td>
                              <td className="px-2 py-2 text-center font-mono tabular-nums">{sFer}</td>
                              <td className="px-2 py-2 text-center font-mono tabular-nums">{sCon}</td>
                              <td className="px-2 py-2" />
                              <td className="px-2 py-2 text-center font-mono tabular-nums">{sInt}</td>
                              <td className="px-2 py-2 text-center font-mono tabular-nums">{sDed}</td>
                              <td className="px-2 py-2 text-center font-mono tabular-nums text-sky-200">
                                {sEmp}
                              </td>
                              <td className="px-2 py-2 text-[11px]">
                                Solde restant : {comp.executionRestant.JO} JO / {comp.executionRestant.JC} JC
                              </td>
                            </tr>
                          </tfoot>
                        );
                      })()}
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>
        );
      }
    }
  };

  return (
    <div className="min-h-[82vh] bg-slate-100 rounded-xl border border-slate-300/90 flex flex-col overflow-x-clip">
      {/* HEADER PROJECTCONTROLLER V2.0 — seule la ligne des 7 onglets reste figée */}
      <header className="no-print">
        {/* Bandeau supérieur bleu INASEP ProjectController V2.0 */}
        <div className="bg-[#1e3a5f] text-white px-3.5 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-3 rounded-t-xl">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                commitAndFlushBeforeNav(activeProject.id);
                onChangeViewMode('cards');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-white/20 bg-white/10 hover:bg-white/20 text-xs font-semibold text-white cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Chantiers
            </button>

            <img
              src={`${import.meta.env.BASE_URL}assets/inasep-logo.png`}
              alt="INASEP"
              className="h-9 w-auto object-contain rounded bg-white px-1 py-0.5 shrink-0"
            />

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm sm:text-base font-extrabold tracking-tight text-white whitespace-nowrap">
                  ProjectController V2.0
                </span>
                <span className="hidden md:inline text-[11px] font-medium text-sky-200 whitespace-nowrap">
                  Gestion Chantier & Décomptes · F.Pirquin
                </span>
              </div>
              <div className="text-[11px] text-sky-100/90 truncate max-w-[280px] sm:max-w-[420px]">
                {v2.infosAdministratives.marche ? `${v2.infosAdministratives.marche} — ` : ''}
                {v2.infosAdministratives.intitule || v2.nomProjet}
              </div>
            </div>

            <div className="flex items-center gap-1.5 ml-1">
              <select
                value={activeProject.id}
                onChange={(e) => {
                  const nextPid = e.target.value;
                  commitAndFlushBeforeNav(activeProject.id);
                  lastAppliedSelectedRef.current = nextPid;
                  onClearFocusProject?.();
                  setActiveProjectId(nextPid);
                  onSelectProject(nextPid);
                }}
                className="px-2.5 py-1.5 rounded border border-white/25 bg-[#132944] text-white text-xs font-semibold max-w-[200px] focus:outline-none"
                title="Changer de chantier"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name}
                  </option>
                ))}
              </select>

              {allowJdt && onOpenJdtForProject && (
                <button
                  type="button"
                  onClick={() => onOpenJdtForProject(activeProject.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-sky-300/40 bg-sky-500/20 hover:bg-sky-500/35 text-sky-100 text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  <ClipboardList className="w-3.5 h-3.5" />
                  JDT
                </button>
              )}
              {allowRemarques && onOpenRemarquesForProject && (
                <button
                  type="button"
                  onClick={() => onOpenRemarquesForProject(activeProject.id)}
                  title="Remarques de ce chantier"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-teal-300/40 bg-teal-500/20 hover:bg-teal-500/35 text-teal-100 text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  <MessageSquareWarning className="w-3.5 h-3.5" />
                  Remarques
                  {remarksCountByProject && remarksCountByProject[activeProject.id]
                    ? ` (${remarksCountByProject[activeProject.id]})`
                    : ''}
                </button>
              )}
            </div>
          </div>

          {/* KPI Strip 4 cellules identique ProjectController V2.0 */}
          <div className="hidden lg:flex items-center border border-white/20 rounded-md divide-x divide-white/20 bg-[#152c49]">
            <div className="px-3 py-1">
              <div className="text-[9px] uppercase tracking-wider text-sky-200/80 font-semibold">
                Budget marché
              </div>
              <div className="text-xs font-bold font-mono tabular-nums text-white">
                {fmtEur(headerKpi.budget)}
              </div>
            </div>
            <div className="px-3 py-1">
              <div className="text-[9px] uppercase tracking-wider text-sky-200/80 font-semibold">
                Validé ({v2.historiqueEA.length} EA)
              </div>
              <div className="text-xs font-bold font-mono tabular-nums text-emerald-300">
                {fmtEur(headerKpi.cumulValide)} ({fmtFr(headerKpi.pctValide, 1)}%)
              </div>
            </div>
            <div className="px-3 py-1">
              <div className="text-[9px] uppercase tracking-wider text-sky-200/80 font-semibold">
                Prochain EA
              </div>
              <div className="text-xs font-bold font-mono tabular-nums text-sky-300">
                EA {String(headerKpi.nextEa).padStart(2, '0')}
              </div>
            </div>
            <div className="px-3 py-1">
              <div className="text-[9px] uppercase tracking-wider text-sky-200/80 font-semibold">
                Délai consommé
              </div>
              <div className="text-xs font-bold font-mono tabular-nums text-white">
                {v2.delais.os ? `${headerKpi.consumedExec} / ${headerKpi.totalExec} j` : '—'}
              </div>
            </div>
          </div>
        </div>

      </header>

      {/* Ligne des 7 onglets figée sous l'entête principal */}
      <div className="no-print sticky top-16 z-20 bg-white border-b border-slate-300 shadow-xs px-3.5 sm:px-5">
        <nav className="flex items-center gap-0.5 overflow-x-auto" aria-label="Onglets ProjectController">
          {TAB_DEFS.map((t) => {
            const Icon = t.icon;
            const isAct = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  commitAndFlushBeforeNav(activeProject.id);
                  setActiveTab(t.id);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-bold border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  isAct
                    ? 'border-[#0B4499] text-[#0B4499] bg-sky-50/70'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Barre d'outils rapides (défile avec le contenu) */}
      <div className="no-print bg-white border-b border-slate-200 px-3.5 sm:px-5">
        <div className="flex flex-wrap items-start gap-1.5 py-1.5">
            <input
              ref={gestionJsonImportRef}
              type="file"
              accept=".json,.xlsx,.xls"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  const files = Array.from(e.target.files);
                  e.target.value = '';
                  void handleSmartImportFiles(files);
                }
              }}
            />
            <div className="flex flex-col items-center gap-0.5">
              <button
                type="button"
                onClick={() => gestionJsonImportRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap"
                title="Importer un fichier .JSON ProjectController ou .XLSX"
              >
                <Upload className="w-3.5 h-3.5" />
                Importer (.json)
              </button>
              {(() => {
                const projImport = jsonVersions.byProject[activeProject.id]?.lastImport;
                const activeMeta = pcDossiers.find((d) => d.projectId === activeProject.id);
                const lastSavedMs = Math.max(
                  activeMeta?.updatedAtMs || 0,
                  activeProject.updatedAtMs || 0
                );
                const importMs = projImport?.at ? new Date(projImport.at).getTime() : 0;
                const displayText =
                  projImport?.at && (!lastSavedMs || importMs >= lastSavedMs)
                    ? `Import : ${formatJsonVersionDate(projImport.at, true)}`
                    : lastSavedMs > 0
                    ? `Version : ${formatJsonVersionDate(new Date(lastSavedMs).toISOString(), true)}`
                    : projImport?.at
                    ? `Import : ${formatJsonVersionDate(projImport.at, true)}`
                    : 'Aucun import';
                const tooltipParts = [
                  projImport?.at
                    ? `Dernier import : ${formatJsonVersionDate(projImport.at)}${projImport.fileName ? ` (${projImport.fileName})` : ''}`
                    : null,
                  lastSavedMs > 0
                    ? `Dernière version enregistrée : ${formatJsonVersionDate(new Date(lastSavedMs).toISOString())}`
                    : null,
                ].filter(Boolean);
                return (
                  <span
                    className="text-[9.5px] leading-tight text-slate-500 whitespace-nowrap"
                    title={tooltipParts.join(' · ') || undefined}
                  >
                    {displayText}
                  </span>
                );
              })()}
            </div>

            <div className="flex flex-col items-center gap-0.5">
              <button
                type="button"
                onClick={exportProjectJson}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                title="Exporter ce chantier en .JSON ProjectController"
              >
                <Download className="w-3.5 h-3.5" />
                JSON
              </button>
              {(() => {
                const projExport = jsonVersions.byProject[activeProject.id]?.lastExport;
                const activeMeta = pcDossiers.find((d) => d.projectId === activeProject.id);
                const lastSavedMs = Math.max(
                  activeMeta?.updatedAtMs || 0,
                  activeProject.updatedAtMs || 0
                );
                const displayText = projExport?.at
                  ? `Export : ${formatJsonVersionDate(projExport.at, true)}`
                  : lastSavedMs > 0
                  ? `Enreg. : ${formatJsonVersionDate(new Date(lastSavedMs).toISOString(), true)}`
                  : 'Non exporté';
                const tooltip = projExport?.at
                  ? `Dernier export JSON : ${formatJsonVersionDate(projExport.at)}${projExport.fileName ? ` (${projExport.fileName})` : ''}`
                  : lastSavedMs > 0
                  ? `Dernier enregistrement : ${formatJsonVersionDate(new Date(lastSavedMs).toISOString())}`
                  : undefined;
                return (
                  <span
                    className="text-[9.5px] leading-tight text-slate-500 whitespace-nowrap"
                    title={tooltip}
                  >
                    {displayText}
                  </span>
                );
              })()}
            </div>

            <button
              type="button"
              onClick={() => setQualiroutesState({ open: true, query: '' })}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 text-xs font-semibold cursor-pointer whitespace-nowrap"
              title="Consulter le Cahier des Charges Type Qualiroutes 2026"
            >
              <BookOpen className="w-3.5 h-3.5" />
              Qualiroutes
            </button>

            <button
              type="button"
              onClick={() => setCloseArchiveProjectId(activeProject.id)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold cursor-pointer whitespace-nowrap"
              title="Clôturer et archiver ce chantier (JSON + dossier ZIP complet)"
            >
              <Archive className="w-3.5 h-3.5" />
              Archiver
            </button>

            <div className="inline-flex rounded border border-slate-300 overflow-hidden bg-white">
              <button
                type="button"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                title="Annuler (Ctrl+Z)"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium border-l border-slate-300 text-slate-700 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                title="Rétablir (Ctrl+Y)"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="inline-flex rounded border border-slate-300 overflow-hidden bg-white">
              <button
                type="button"
                onClick={() => printSingleTab('portrait')}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Portrait
              </button>
              <button
                type="button"
                onClick={() => printSingleTab('landscape')}
                className="px-2 py-1 text-xs font-medium border-l border-slate-300 text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                Paysage
              </button>
              <button
                type="button"
                onClick={() => setShowPrintModal(true)}
                className="px-2 py-1 text-xs font-semibold border-l border-slate-300 text-[#0B4499] hover:bg-sky-50 cursor-pointer"
              >
                Lot…
              </button>
          </div>
        </div>
      </div>

      {/* CORPS PRINCIPAL */}
      <main className={`flex-1 p-4 sm:p-5 rounded-b-xl ${lotPrintConfig ? 'hidden print:hidden' : ''}`}>
        {renderTabContent(activeTab)}
        <div className="text-right text-[10px] text-slate-400 italic mt-4">
          © ProjectController-F.Pirquin-INASEP
        </div>
      </main>

      {/* IMPRESSION LOT / ORIENTATION */}
      {lotPrintConfig && (
        <div className="hidden print:block w-full bg-white p-2">
          <style>{`@page { size: A4 ${lotPrintConfig.orient}; margin: 8mm; }`}</style>
          {lotPrintConfig.tabs.map((tid, idx) => (
            <div key={tid} className={idx > 0 ? 'break-before-page pt-2' : ''}>
              {renderTabContent(tid)}
              <div className="text-right text-[9px] text-slate-600 italic mt-2">
                © ProjectController-F.Pirquin-INASEP
              </div>
            </div>
          ))}
        </div>
      )}

      {/* MODAL SECOND LOT PORTRAIT/PAYSAGE */}
      {pendingSecondLot && !lotPrintConfig && (
        <div className="no-print fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">Lot Portrait terminé</h3>
            <p className="text-xs text-slate-600">
              Voulez-vous lancer le second lot ({pendingSecondLot.orient === 'landscape' ? 'Paysage' : 'Portrait'} — {pendingSecondLot.tabs.length} onglet(s)) ?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingSecondLot(null)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold"
              >
                Fermer
              </button>
              <button
                type="button"
                onClick={() => {
                  const sec = pendingSecondLot;
                  setPendingSecondLot(null);
                  setLotPrintConfig(sec);
                  window.setTimeout(() => window.print(), 110);
                }}
                className="px-3.5 py-1.5 rounded-lg bg-[#0B4499] text-white text-xs font-semibold"
              >
                Imprimer lot {pendingSecondLot.orient === 'landscape' ? 'Paysage' : 'Portrait'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL POSTE 3P / AVENANT */}
      {showPosteModal.open && (
        <div className="no-print fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form
            onSubmit={savePosteModal}
            className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-lg overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {showPosteModal.editingId ? 'Modifier' : 'Ajouter'} un poste (
                {showPosteModal.kind === 'avenant' ? 'Avenant' : '3P'})
              </h3>
              <button
                type="button"
                onClick={() => setShowPosteModal({ open: false, kind: '3p' })}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">N° Poste *</label>
                  <input
                    type="text"
                    required
                    value={posteForm.id}
                    onChange={(e) => setPosteForm({ ...posteForm, id: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Réf</label>
                  <input
                    type="text"
                    value={posteForm.ref || ''}
                    onChange={(e) => setPosteForm({ ...posteForm, ref: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Unité</label>
                  <input
                    type="text"
                    value={posteForm.u}
                    onChange={(e) => setPosteForm({ ...posteForm, u: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-200"
                  />
                </div>
              </div>
              {showPosteModal.kind === 'avenant' && (
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Catégorie (Avenant / PC)</label>
                  <select
                    value={posteForm.type || 'AV1 - Avenant 1'}
                    onChange={(e) => setPosteForm({ ...posteForm, type: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-200 bg-white"
                  >
                    <option value="AV1 - Avenant 1">AV1 — Avenant 1</option>
                    <option value="AV2 - Avenant 2">AV2 — Avenant 2</option>
                    <option value="AV3 - Avenant 3">AV3 — Avenant 3</option>
                    <option value="PC - Prix Convenu">PC — Prix Convenu</option>
                    {posteForm.type &&
                      ![
                        'AV1 - Avenant 1',
                        'AV2 - Avenant 2',
                        'AV3 - Avenant 3',
                        'PC - Prix Convenu',
                      ].includes(posteForm.type) && (
                        <option value={posteForm.type}>{posteForm.type}</option>
                      )}
                  </select>
                </div>
              )}
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Description *</label>
                <textarea
                  required
                  rows={3}
                  value={posteForm.desc}
                  onChange={(e) => setPosteForm({ ...posteForm, desc: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded border border-slate-200"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Quantité prévue</label>
                  <input
                    type="number"
                    step="0.001"
                    value={posteForm.qte}
                    onChange={(e) => setPosteForm({ ...posteForm, qte: Number(e.target.value) || 0 })}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Prix Unitaire (€)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={posteForm.pu}
                    onChange={(e) => setPosteForm({ ...posteForm, pu: Number(e.target.value) || 0 })}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-200 font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Remarques MR</label>
                <textarea
                  rows={3}
                  value={posteForm.remarques || ''}
                  onChange={(e) => setPosteForm({ ...posteForm, remarques: e.target.value })}
                  placeholder="Remarque complète du Métré Récapitulatif…"
                  className="w-full px-2.5 py-1.5 rounded border border-slate-200"
                />
              </div>
            </div>
            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPosteModal({ open: false, kind: '3p' })}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-[#0B4499] text-white text-xs font-semibold"
              >
                Enregistrer
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL ÉDITEUR TRONÇON COMPLET */}
      {tronconDraft && editingTronconIdx !== null && (
        <div className="no-print fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Configuration du tronçon {tronconDraft.ref}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setEditingTronconIdx(null);
                  setTronconDraft(null);
                }}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Réf tronçon</label>
                  <input
                    type="text"
                    value={tronconDraft.ref}
                    onChange={(e) => setTronconDraft({ ...tronconDraft, ref: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Regard Amont (De)</label>
                  <input
                    type="text"
                    value={tronconDraft.de}
                    onChange={(e) => setTronconDraft({ ...tronconDraft, de: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Regard Aval (À)</label>
                  <input
                    type="text"
                    value={tronconDraft.a}
                    onChange={(e) => setTronconDraft({ ...tronconDraft, a: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Longueur axe (m)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={tronconDraft.long}
                    onChange={(e) =>
                      setTronconDraft({ ...tronconDraft, long: Number(e.target.value) || 0 })
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-slate-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Prof. Amont (m)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={tronconDraft.p_amo}
                    onChange={(e) =>
                      setTronconDraft({ ...tronconDraft, p_amo: Number(e.target.value) || 0 })
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-slate-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Prof. Aval (m)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={tronconDraft.p_ava}
                    onChange={(e) =>
                      setTronconDraft({ ...tronconDraft, p_ava: Number(e.target.value) || 0 })
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-slate-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Nature tuyau</label>
                  <select
                    value={tronconDraft.natureTuyau}
                    onChange={(e) =>
                      setTronconDraft({ ...tronconDraft, natureTuyau: e.target.value })
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-slate-200"
                  >
                    <option value="BA">Béton Armé (BA)</option>
                    <option value="BNA">Béton Non Armé (BNA)</option>
                    <option value="B">Béton (B)</option>
                    <option value="Fonte">Fonte</option>
                    <option value="FT">Fonte (FT)</option>
                    <option value="PVC">PVC</option>
                    <option value="PP">Polypropylène (PP)</option>
                    <option value="PEHD">PEHD</option>
                    <option value="Grès">Grès</option>
                    <option value="GR">Grès (GR)</option>
                    {tronconDraft.natureTuyau &&
                      !['BA', 'BNA', 'B', 'Fonte', 'FT', 'PVC', 'PP', 'PEHD', 'Grès', 'GR'].includes(
                        tronconDraft.natureTuyau
                      ) && (
                        <option value={tronconDraft.natureTuyau}>{tronconDraft.natureTuyau}</option>
                      )}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">DN / Ø ext (mm)</label>
                  <div className="flex gap-1">
                    <input
                      type="number"
                      value={tronconDraft.dn}
                      onChange={(e) =>
                        setTronconDraft({ ...tronconDraft, dn: Number(e.target.value) || 0 })
                      }
                      className="w-1/2 px-2 py-1.5 rounded border border-slate-200 font-mono"
                    />
                    <input
                      type="number"
                      value={tronconDraft.diamExt}
                      onChange={(e) =>
                        setTronconDraft({ ...tronconDraft, diamExt: Number(e.target.value) || 0 })
                      }
                      className="w-1/2 px-2 py-1.5 rounded border border-slate-200 font-mono"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Milieu / Revêt.</label>
                  <select
                    value={normalizeMilieuCode(tronconDraft.milieu)}
                    onChange={(e) => setTronconDraft({ ...tronconDraft, milieu: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-200"
                  >
                    <option value="TN">Terrain Naturel (TN)</option>
                    <option value="VC">Voirie courante (VC)</option>
                    <option value="VE">Voirie enrobée (VE)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Type de remblai</label>
                  <select
                    value={tronconDraft.remblaiType}
                    onChange={(e) =>
                      setTronconDraft({ ...tronconDraft, remblaiType: e.target.value })
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-slate-200"
                  >
                    <option value="Terrain Naturel">Terrain Naturel</option>
                    <option value="Empierrement 0/32">Empierrement 0/32</option>
                    <option value="Sable-ciment">Sable-ciment</option>
                    <option value="Béton maigre">Béton maigre</option>
                    <option value="Terre chaulée">Terre chaulée</option>
                    <option value="Apport extérieur">Apport extérieur</option>
                    {tronconDraft.remblaiType &&
                      ![
                        'Terrain Naturel',
                        'Empierrement 0/32',
                        'Sable-ciment',
                        'Béton maigre',
                        'Terre chaulée',
                        'Apport extérieur',
                      ].includes(tronconDraft.remblaiType) && (
                        <option value={tronconDraft.remblaiType}>{tronconDraft.remblaiType}</option>
                      )}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Chaux (%)</label>
                  <input
                    type="number"
                    step="0.5"
                    value={tronconDraft.chauxPourcent}
                    onChange={(e) =>
                      setTronconDraft({
                        ...tronconDraft,
                        chauxPourcent: Number(e.target.value) || 0,
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-slate-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Lt forcée (m)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={tronconDraft.lt_force ?? ''}
                    placeholder="Auto"
                    onChange={(e) =>
                      setTronconDraft({
                        ...tronconDraft,
                        lt_force: e.target.value === '' ? null : Number(e.target.value),
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-slate-200 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Sous-fond. (m)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={tronconDraft.sf}
                    onChange={(e) =>
                      setTronconDraft({ ...tronconDraft, sf: Number(e.target.value) || 0 })
                    }
                    className="w-full px-2 py-1.5 rounded border border-slate-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Fondation (m)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={tronconDraft.fond}
                    onChange={(e) =>
                      setTronconDraft({ ...tronconDraft, fond: Number(e.target.value) || 0 })
                    }
                    className="w-full px-2 py-1.5 rounded border border-slate-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Revêtement (m)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={tronconDraft.rev}
                    onChange={(e) =>
                      setTronconDraft({ ...tronconDraft, rev: Number(e.target.value) || 0 })
                    }
                    className="w-full px-2 py-1.5 rounded border border-slate-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Ép. exist. (m)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={tronconDraft.epExist}
                    onChange={(e) =>
                      setTronconDraft({ ...tronconDraft, epExist: Number(e.target.value) || 0 })
                    }
                    className="w-full px-2 py-1.5 rounded border border-slate-200 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                <div className="space-y-2">
                  <div className="font-bold text-slate-800">Options & CET D9000</div>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={tronconDraft.avecEnrobage}
                      onChange={(e) =>
                        setTronconDraft({ ...tronconDraft, avecEnrobage: e.target.checked })
                      }
                    />
                    Enrobage béton autour de la canalisation
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={tronconDraft.insp_porter}
                      onChange={(e) =>
                        setTronconDraft({ ...tronconDraft, insp_porter: e.target.checked })
                      }
                    />
                    Inspection caméra à porter
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={tronconDraft.cet_porter}
                      onChange={(e) =>
                        setTronconDraft({ ...tronconDraft, cet_porter: e.target.checked })
                      }
                    />
                    <span>CET D9000 :</span>
                    <select
                      value={tronconDraft.d9000Type}
                      onChange={(e) =>
                        setTronconDraft({ ...tronconDraft, d9000Type: e.target.value })
                      }
                      className="px-2 py-1 rounded border border-slate-200"
                    >
                      <option value="">Aucun</option>
                      {TYPES_TERRES_D9000.map((tp) => (
                        <option key={tp} value={tp}>
                          {tp}
                        </option>
                      ))}
                      <option value="Bitumineux / Fraisats">Bitumineux / Fraisats</option>
                      {tronconDraft.d9000Type &&
                        !(TYPES_TERRES_D9000 as readonly string[]).includes(tronconDraft.d9000Type) &&
                        tronconDraft.d9000Type !== 'Bitumineux / Fraisats' && (
                          <option value={tronconDraft.d9000Type}>{tronconDraft.d9000Type}</option>
                        )}
                    </select>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="font-bold text-slate-800">Zones supplémentaires (L × P)</div>
                  {(
                    [
                      ['rocheux', 'Rocheux'],
                      ['compact', 'Compact'],
                      ['remplacement', 'Remplacement sol'],
                      ['blindage', 'Blindage spécial'],
                    ] as const
                  ).map(([zKey, zLabel]) => {
                    const zVal = tronconDraft[zKey];
                    return (
                      <div key={zKey} className="flex items-center gap-2">
                        <span className="w-28">{zLabel}</span>
                        <input
                          type="number"
                          step="0.01"
                          placeholder="L (m)"
                          value={zVal?.l ?? ''}
                          onChange={(e) => {
                            const l = Number(e.target.value) || 0;
                            const p = zVal?.p || 0;
                            setTronconDraft({
                              ...tronconDraft,
                              [zKey]: l > 0 || p > 0 ? { l, p } : null,
                            });
                          }}
                          className="w-20 px-2 py-1 rounded border border-slate-200 font-mono"
                        />
                        <input
                          type="number"
                          step="0.01"
                          placeholder="P (m)"
                          value={zVal?.p ?? ''}
                          onChange={(e) => {
                            const p = Number(e.target.value) || 0;
                            const l = zVal?.l || 0;
                            setTronconDraft({
                              ...tronconDraft,
                              [zKey]: l > 0 || p > 0 ? { l, p } : null,
                            });
                          }}
                          className="w-20 px-2 py-1 rounded border border-slate-200 font-mono"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                <div className="bg-slate-50 rounded-lg p-2.5 space-y-1.5">
                  <div className="font-bold text-slate-700">Chambre Amont ({tronconDraft.de})</div>
                  <div className="flex gap-2">
                    <label className="flex-1">
                      <span className="text-[10px] text-slate-500">Ø int (m)</span>
                      <input
                        type="number"
                        step="0.01"
                        value={tronconDraft.cvAmo.dint}
                        onChange={(e) =>
                          setTronconDraft({
                            ...tronconDraft,
                            cvAmo: { ...tronconDraft.cvAmo, dint: Number(e.target.value) || 0 },
                          })
                        }
                        className="w-full px-2 py-1 rounded border border-slate-200 font-mono"
                      />
                    </label>
                    <label className="flex-1">
                      <span className="text-[10px] text-slate-500">H (m)</span>
                      <input
                        type="number"
                        step="0.01"
                        value={tronconDraft.cvAmo.h}
                        onChange={(e) =>
                          setTronconDraft({
                            ...tronconDraft,
                            cvAmo: { ...tronconDraft.cvAmo, h: Number(e.target.value) || 0 },
                          })
                        }
                        className="w-full px-2 py-1 rounded border border-slate-200 font-mono"
                      />
                    </label>
                  </div>
                </div>
                <div className="bg-slate-50 rounded-lg p-2.5 space-y-1.5">
                  <div className="font-bold text-slate-700">Chambre Aval ({tronconDraft.a})</div>
                  <div className="flex gap-2">
                    <label className="flex-1">
                      <span className="text-[10px] text-slate-500">Ø int (m)</span>
                      <input
                        type="number"
                        step="0.01"
                        value={tronconDraft.cvAva.dint}
                        onChange={(e) =>
                          setTronconDraft({
                            ...tronconDraft,
                            cvAva: { ...tronconDraft.cvAva, dint: Number(e.target.value) || 0 },
                          })
                        }
                        className="w-full px-2 py-1 rounded border border-slate-200 font-mono"
                      />
                    </label>
                    <label className="flex-1">
                      <span className="text-[10px] text-slate-500">H (m)</span>
                      <input
                        type="number"
                        step="0.01"
                        value={tronconDraft.cvAva.h}
                        onChange={(e) =>
                          setTronconDraft({
                            ...tronconDraft,
                            cvAva: { ...tronconDraft.cvAva, h: Number(e.target.value) || 0 },
                          })
                        }
                        className="w-full px-2 py-1 rounded border border-slate-200 font-mono"
                      />
                    </label>
                  </div>
                </div>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditingTronconIdx(null);
                  setTronconDraft(null);
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => {
                  const idx = editingTronconIdx;
                  const saved = normalizePcTroncon(tronconDraft, idx);
                  updateV2(
                    (prev) => ({
                      ...prev,
                      tronconsEgout: prev.tronconsEgout.map((x, i) => (i === idx ? saved : x)),
                    }),
                    'troncons'
                  );
                  setEditingTronconIdx(null);
                  setTronconDraft(null);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#0B4499] text-white text-xs font-semibold"
              >
                <Save className="w-3.5 h-3.5" />
                Enregistrer tronçon
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL VOIRIE / DÉMOLITION */}
      {layerModal.open && (
        <div className="no-print fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {layerModal.kind === 'voirie' ? 'Couches de Voirie' : 'Démolitions & Sciages'} — Tronçon {layerModal.tRef}
              </h3>
              <button
                type="button"
                onClick={() => setLayerModal({ open: false, kind: 'voirie', tRef: '' })}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-3 text-xs">
              {(() => {
                const tr = v2.tronconsEgout.find((x) => x.ref === layerModal.tRef);
                const layersDef =
                  layerModal.kind === 'voirie' ? VOIRIE_LAYERS : DEMOLITION_LAYERS;
                const cfgMap =
                  layerModal.kind === 'voirie'
                    ? v2.configVoirie?.parTroncon?.[layerModal.tRef] || {}
                    : v2.configDemolition?.parTroncon?.[layerModal.tRef] || {};

                return layersDef.map(([layerKey, layerLabel]) => {
                  const cfg: PcLayerConfig = cfgMap[layerKey] || {};
                  const postes =
                    layerModal.kind === 'voirie'
                      ? getVoiriePostes(v2, layerKey)
                      : getDemolPostes(v2, layerKey);
                  const posteObj = allPostes.find((p) => p.id === cfg.posteId);
                  const unitCheck = posteObj ? checkUnitType(posteObj.u) : null;
                  const lVal = cfg.l ?? tr?.long ?? 0;
                  const wVal =
                    cfg.w ?? (tr ? defaultLayerWidth(layerModal.kind, layerKey, tr) : 1);
                  const eVal =
                    cfg.e ?? (tr ? defaultLayerThickness(layerModal.kind, layerKey, tr, posteObj ?? null) : 0.1);
                  const compQte =
                    cfg.qte ??
                    (unitCheck?.isLin
                      ? lVal
                      : unitCheck?.isSurf
                      ? lVal * wVal
                      : lVal * wVal * eVal);

                  const patchLayer = (patch: Partial<PcLayerConfig>) => {
                    updateV2(
                      (prev) => {
                        const rootKey =
                          layerModal.kind === 'voirie' ? 'configVoirie' : 'configDemolition';
                        const prevPar = { ...(prev[rootKey]?.parTroncon || {}) };
                        const prevTr = { ...(prevPar[layerModal.tRef] || {}) };
                        prevTr[layerKey] = { ...(prevTr[layerKey] || {}), ...patch };
                        prevPar[layerModal.tRef] = prevTr;
                        return { ...prev, [rootKey]: { ...(prev[rootKey] || {}), parTroncon: prevPar } };
                      },
                      'carnet',
                      { debounceMs: 300 }
                    );
                  };

                  return (
                    <div
                      key={layerKey}
                      className="border border-slate-200 rounded-xl p-3 bg-slate-50/70 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-800">{layerLabel}</span>
                        <span className="font-mono font-bold text-[#0B4499]">
                          Qté : {fmtFr(compQte, 3)} {posteObj?.u || ''}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                        <select
                          value={cfg.posteId || ''}
                          onChange={(e) => patchLayer({ posteId: e.target.value || null })}
                          className="sm:col-span-2 px-2 py-1.5 rounded border border-slate-200 bg-white"
                        >
                          <option value="">— Non applicable —</option>
                          {postes.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.id} — {p.desc.slice(0, 40)} ({p.u})
                            </option>
                          ))}
                        </select>
                        <input
                          key={`${layerModal.tRef}-${layerKey}-L-${cfg.lExpr || lVal}`}
                          type="text"
                          defaultValue={cfg.lExpr || String(lVal)}
                          placeholder="L (m)"
                          onBlur={(e) => {
                            const val = evalMathExpr(e.target.value);
                            if (val !== null) patchLayer({ l: val, lExpr: e.target.value });
                          }}
                          className="px-2 py-1.5 rounded border border-slate-200 bg-white font-mono"
                          title="Longueur L (m)"
                        />
                        <input
                          key={`${layerModal.tRef}-${layerKey}-l-${cfg.wExpr || wVal}`}
                          type="text"
                          defaultValue={cfg.wExpr || String(wVal)}
                          placeholder="l (m)"
                          onBlur={(e) => {
                            const val = evalMathExpr(e.target.value);
                            if (val !== null) patchLayer({ w: val, wExpr: e.target.value });
                          }}
                          className="px-2 py-1.5 rounded border border-slate-200 bg-white font-mono"
                          title="Largeur l (m)"
                        />
                        <input
                          key={`${layerModal.tRef}-${layerKey}-e-${cfg.eExpr || eVal}`}
                          type="text"
                          defaultValue={cfg.eExpr || String(eVal)}
                          placeholder="e (m)"
                          onBlur={(e) => {
                            const val = evalMathExpr(e.target.value);
                            if (val !== null) patchLayer({ e: val, eExpr: e.target.value });
                          }}
                          className="px-2 py-1.5 rounded border border-slate-200 bg-white font-mono"
                          title="Épaisseur e (m)"
                        />
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end">
              <button
                type="button"
                onClick={() => setLayerModal({ open: false, kind: 'voirie', tRef: '' })}
                className="px-4 py-1.5 rounded-lg bg-[#0B4499] text-white text-xs font-semibold"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL LIGNE MANUELLE CARNET */}
      {showManualLineModal && (
        <div className="no-print fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const newId = `lm-${Date.now()}`;
              const newLine: PcCarnetManualLine = { ...manualLineDraft, id: newId };
              updateV2((prev) => {
                const key = mkManualKey(newId);
                const st = { ...(prev.carnetMesurage.statutsLignes || {}) };
                st[key] = { porteeA: null, coche: true };
                return {
                  ...prev,
                  carnetMesurage: {
                    ...prev.carnetMesurage,
                    lignesManuelles: [...prev.carnetMesurage.lignesManuelles, newLine],
                    statutsLignes: st,
                  },
                };
              }, 'carnet');
              setManualCalc({ L: '', l: '', H: '' });
              setShowManualLineModal(false);
            }}
            className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Ajouter une ligne manuelle</h3>
              <button
                type="button"
                onClick={() => setShowManualLineModal(false)}
                className="p-1 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Poste du bordereau *</label>
                <select
                  required
                  value={manualLineDraft.posteId}
                  onChange={(e) => {
                    const p = allPostes.find((x) => x.id === e.target.value);
                    setManualLineDraft({
                      ...manualLineDraft,
                      posteId: e.target.value,
                      unite: p?.u || manualLineDraft.unite,
                    });
                  }}
                  className="w-full px-2.5 py-1.5 rounded border border-slate-200"
                >
                  {allPostes.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.id} — {p.desc.slice(0, 48)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Libellé *</label>
                <input
                  type="text"
                  required
                  value={manualLineDraft.libelle}
                  onChange={(e) =>
                    setManualLineDraft({ ...manualLineDraft, libelle: e.target.value })
                  }
                  className="w-full px-2.5 py-1.5 rounded border border-slate-200"
                />
              </div>

              {/* Calculateur L x l x H */}
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 space-y-1.5">
                <div className="font-semibold text-slate-700">
                  Assistant métré (L × l × H)
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  <input
                    type="text"
                    placeholder="L (m)"
                    value={manualCalc.L}
                    onChange={(e) => setManualCalc((c) => ({ ...c, L: e.target.value }))}
                    className="px-2 py-1 rounded border border-slate-200 bg-white font-mono"
                  />
                  <input
                    type="text"
                    placeholder="l (m)"
                    value={manualCalc.l}
                    onChange={(e) => setManualCalc((c) => ({ ...c, l: e.target.value }))}
                    className="px-2 py-1 rounded border border-slate-200 bg-white font-mono"
                  />
                  <input
                    type="text"
                    placeholder="H (m)"
                    value={manualCalc.H}
                    onChange={(e) => setManualCalc((c) => ({ ...c, H: e.target.value }))}
                    className="px-2 py-1 rounded border border-slate-200 bg-white font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const dims = [manualCalc.L, manualCalc.l, manualCalc.H]
                        .map((s) => evalMathExpr(s))
                        .filter((n): n is number => n !== null && n > 0);
                      if (dims.length === 0) return;
                      const prod = Math.round(dims.reduce((a, b) => a * b, 1) * 1000) / 1000;
                      const exprParts = [manualCalc.L, manualCalc.l, manualCalc.H]
                        .map((s) => s.trim())
                        .filter(Boolean);
                      setManualLineDraft((prev) => ({
                        ...prev,
                        quantite: prod,
                        detailFormule: exprParts.join(' × ') + ` = ${prod}`,
                      }));
                    }}
                    className="px-2 py-1 rounded bg-sky-700 hover:bg-sky-600 text-white font-semibold cursor-pointer"
                  >
                    Calculer
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Quantité</label>
                  <input
                    type="number"
                    step="0.001"
                    value={manualLineDraft.quantite}
                    onChange={(e) =>
                      setManualLineDraft({
                        ...manualLineDraft,
                        quantite: Number(e.target.value) || 0,
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-slate-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Unité</label>
                  <input
                    type="text"
                    value={manualLineDraft.unite}
                    onChange={(e) =>
                      setManualLineDraft({ ...manualLineDraft, unite: e.target.value })
                    }
                    className="w-full px-2.5 py-1.5 rounded border border-slate-200"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Détail / Formule</label>
                <textarea
                  rows={2}
                  value={manualLineDraft.detailFormule}
                  onChange={(e) =>
                    setManualLineDraft({ ...manualLineDraft, detailFormule: e.target.value })
                  }
                  className="w-full px-2.5 py-1.5 rounded border border-slate-200"
                />
              </div>
            </div>
            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowManualLineModal(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-[#0B4499] text-white text-xs font-semibold"
              >
                Ajouter au carnet
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL IMPRESSION LOT & FEUILLE INASEP */}
      {showPrintModal && (
        <div className="no-print fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Impression groupée & Feuille de délais INASEP
              </h3>
              <button
                type="button"
                onClick={() => setShowPrintModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between mb-2">
                <span className="font-semibold text-slate-600">Onglets à inclure</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPrintLotTabs((t) => t.map((x) => ({ ...x, checked: true })))}
                    className="text-sky-700 font-semibold hover:underline cursor-pointer"
                  >
                    Tout cocher
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPrintLotTabs((t) => t.map((x) => ({ ...x, checked: false })))
                    }
                    className="text-slate-500 font-semibold hover:underline cursor-pointer"
                  >
                    Tout décocher
                  </button>
                </div>
              </div>
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                {printLotTabs.map((t) => (
                  <div key={t.id} className="px-3 py-2 flex items-center justify-between bg-white">
                    <label className="flex items-center gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={t.checked}
                        onChange={(e) =>
                          setPrintLotTabs((arr) =>
                            arr.map((x) => (x.id === t.id ? { ...x, checked: e.target.checked } : x))
                          )
                        }
                      />
                      <span className="font-semibold text-slate-800">{t.label}</span>
                    </label>
                    <div className="inline-flex rounded-md border border-slate-200 overflow-hidden">
                      <button
                        type="button"
                        onClick={() =>
                          setPrintLotTabs((arr) =>
                            arr.map((x) =>
                              x.id === t.id ? { ...x, orientation: 'portrait' } : x
                            )
                          )
                        }
                        className={`px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                          t.orientation === 'portrait'
                            ? 'bg-sky-700 text-white'
                            : 'bg-white text-slate-600'
                        }`}
                      >
                        Portrait
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPrintLotTabs((arr) =>
                            arr.map((x) =>
                              x.id === t.id ? { ...x, orientation: 'landscape' } : x
                            )
                          )
                        }
                        className={`px-2 py-0.5 text-[11px] font-medium border-l border-slate-200 cursor-pointer ${
                          t.orientation === 'landscape'
                            ? 'bg-sky-700 text-white'
                            : 'bg-white text-slate-600'
                        }`}
                      >
                        Paysage
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-slate-800">
                    Feuille de délais (format INASEP)
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Document officiel A4 Portrait indépendant (mise en page INASEP figée)
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowPrintModal(false);
                    printHtmlIframe(buildInasepDelaySheetHtml(v2));
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 text-white font-semibold cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Imprimer INASEP
                </button>
              </div>
            </div>
            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPrintModal(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold"
              >
                Fermer
              </button>
              <button
                type="button"
                onClick={launchLotPrint}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#0B4499] text-white text-xs font-semibold cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Imprimer sélection
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL APERÇU FEUILLE DE DÉLAIS INASEP */}
      {showDelaySheetModal && (
        <div className="no-print fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Aperçu officiel — Feuille de délais INASEP
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => printHtmlIframe(buildInasepDelaySheetHtml(v2))}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0B4499] text-white text-xs font-semibold cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Imprimer / PDF
                </button>
                <button
                  type="button"
                  onClick={() => setShowDelaySheetModal(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <iframe
              title="Aperçu Feuille de délais INASEP"
              srcDoc={buildInasepDelaySheetHtml(v2)}
              className="flex-1 w-full bg-slate-200 border-0"
            />
          </div>
        </div>
      )}

      {/* MODALES QUALIROUTES, RAPPROCHEMENT MR, INSPECTION/CET, CV, CONFIG BULK & ARCHIVE */}
      {qualiroutesState.open && (
        <QualiroutesModal
          open={qualiroutesState.open}
          initialQuery={qualiroutesState.query}
          onClose={() => setQualiroutesState({ open: false, query: '' })}
        />
      )}

      {showRapprochementModal && (
        <RapprochementMrModal
          open={showRapprochementModal}
          report={analyserRapprochement3PMR(v2, mrPostes)}
          mrFileName={mrFileName}
          onClose={() => setShowRapprochementModal(false)}
        />
      )}

      {inspCetModal.open && (
        <InspectionCetModal
          key={`insp-${activeProject.id}-${inspCetModal.mode}`}
          open={inspCetModal.open}
          mode={inspCetModal.mode}
          v2={v2}
          onSaveTroncons={(updated) => {
            updateV2((prev) => ({ ...prev, tronconsEgout: updated }), 'troncons');
            setInspCetModal({ open: false, mode: 'inspection' });
            onNotify?.(
              inspCetModal.mode === 'inspection'
                ? 'Paramètres d’inspection caméra mis à jour.'
                : 'Paramètres CET / D9000 mis à jour.'
            );
          }}
          onClose={() => setInspCetModal({ open: false, mode: 'inspection' })}
        />
      )}

      {showCvPreEncodeModal && (
        <CvPreEncodeModal
          key={`cv-${activeProject.id}`}
          open={showCvPreEncodeModal}
          v2={v2}
          onApplyCvLines={({ cvAutoGeneres, newManualLines, statutKeys }) => {
            updateV2((prev) => {
              const st = { ...(prev.carnetMesurage.statutsLignes || {}) };
              statutKeys.forEach((k) => {
                st[k] = { ...(st[k] || {}), porteeA: null, coche: true };
              });
              return {
                ...prev,
                carnetMesurage: {
                  ...prev.carnetMesurage,
                  cvAutoGeneres,
                  lignesManuelles: [
                    ...(prev.carnetMesurage.lignesManuelles || []),
                    ...newManualLines,
                  ],
                  statutsLignes: st,
                },
              };
            }, 'carnet');
            setShowCvPreEncodeModal(false);
            onNotify?.(
              `${newManualLines.length} chambre(s) de visite pré-encodée(s) dans le carnet.`
            );
          }}
          onClose={() => setShowCvPreEncodeModal(false)}
        />
      )}

      {showConfigBulkModal.open && (
        <ConfigVoirieDemolModal
          key={`cfg-${activeProject.id}-${showConfigBulkModal.kind}`}
          open={showConfigBulkModal.open}
          kind={showConfigBulkModal.kind}
          v2={v2}
          onSaveConfig={(kind, parTroncon, extras) => {
            updateV2(
              (prev) => {
                const carnet = prev.carnetMesurage;
                const nextStatuts = { ...(carnet.statutsLignes || {}) };
                const prefixColon = `${kind}:`;
                const prefixUnder = `${kind}_`;
                const altPrefixColon = kind === 'demolition' ? 'demol:' : prefixColon;
                const altPrefixUnder = kind === 'demolition' ? 'demol_' : prefixUnder;
                const keptManuals = (carnet.lignesManuelles || []).filter((lm) => {
                  const isLegacyLayer =
                    lm.id.startsWith(prefixColon) ||
                    lm.id.startsWith(altPrefixColon) ||
                    ((lm.id.startsWith(prefixUnder) || lm.id.startsWith(altPrefixUnder)) &&
                      lm.id.endsWith('_cfg'));
                  if (!isLegacyLayer) return true;
                  const cle = mkManualKey(lm.id);
                  if (nextStatuts[cle]?.porteeA) return true;
                  delete nextStatuts[cle];
                  return false;
                });
                return {
                  ...prev,
                  [kind === 'voirie' ? 'configVoirie' : 'configDemolition']: {
                    parTroncon,
                    extras,
                  },
                  carnetMesurage: {
                    ...carnet,
                    lignesManuelles: keptManuals,
                    statutsLignes: nextStatuts,
                  },
                };
              },
              'carnet'
            );
            setShowConfigBulkModal({ open: false, kind: 'voirie' });
            onNotify?.(
              `Configuration ${kind === 'voirie' ? 'Voirie' : 'Démolition'} appliquée au carnet.`
            );
          }}
          onClose={() => setShowConfigBulkModal({ open: false, kind: 'voirie' })}
        />
      )}

      {Boolean(closeArchiveProjectId && archiveModalData) && (
        <CloseArchiveModal
          key={closeArchiveProjectId || 'close-n2'}
          open={true}
          project={archiveModalData?.proj || null}
          meta={archiveModalData?.meta}
          budgetLines={pcBudgetLines}
          troncons={pcTroncons}
          carnetStates={pcCarnetStates}
          measurements={pcMeasurements}
          eaStatements={pcEaStatements}
          delayEvents={pcDelayEvents}
          jdtEntries={jdtEntries}
          siteRemarks={siteRemarks}
          onLoadRemarkPhoto={onLoadRemarkPhoto}
          activeConductorGrantsCount={
            conductorGrants.filter(
              (g) =>
                g.projectId === closeArchiveProjectId &&
                g.enabled &&
                g.expiresAtMs > Date.now()
            ).length
          }
          controllerName={controllerName}
          onMarkArchived={handleMarkProjectArchived}
          onDeleteProject={onDeleteProject}
          onNotify={onNotify}
          onClose={() => setCloseArchiveProjectId(null)}
        />
      )}

      {Boolean(openedArchiveBundle) && (
        <ArchiveViewerModal
          open={true}
          archive={openedArchiveBundle}
          onClose={() => setOpenedArchiveBundle(null)}
          onSynchronizeToActive={async (bundle) => {
            if (onRestoreArchiveBundle) {
              const restoredId = await onRestoreArchiveBundle(bundle);
              if (restoredId) {
                clearPendingTimersForProject(restoredId);
                lastAppliedSelectedRef.current = restoredId;
                onClearFocusProject?.();
                setActiveProjectId(restoredId);
                onSelectProject(restoredId);
                setActiveTab(1);
                onChangeViewMode('gestion');
              }
            }
          }}
        />
      )}
    </div>
  );
};
