import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Archive,
  ArrowLeft,
  BookCheck,
  Calendar,
  CalendarDays,
  Check,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Copy,
  Edit3,
  FileSignature,
  FolderKanban,
  Lock,
  PauseCircle,
  PlayCircle,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Sparkles,
  SpellCheck,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { PROJECT_COLOR_PALETTE } from '../data/initialData';
import {
  JdtEntry,
  JdtOuvrierRow,
  JdtSpecialType,
  JdtStandbyPeriod,
  PcBudgetLine,
  PcDelayEvent,
  PcDossierMeta,
  Project,
} from '../types';
import {
  addDaysIsoLocal,
  addIgnoredSpellWord,
  checkJdtEntrySpelling,
  computeJdtChantierMetrics,
  deriveSpecialTypeFromAtmo,
  formatDateFrLong,
  formatDateFrShort,
  formatJdtEntryLabel,
  getChantierDisplayName,
  getIgnoredSpellWords,
  hasJdtEntryContent,
  isBelgianOrWalloonHolidayIso,
  isDateInStandbyPeriods,
  isWeekendIso,
  JDT_METEO_OPTIONS,
  JDT_MONTH_NAMES_FR,
  JDT_NON_ACTIVITY_PHRASES,
  JDT_WEEKDAYS_SHORT,
  JdtSpellIssue,
  normalizeTimeStr,
  normalizeOuvrierMetier,
  parseOuvriersFromEntry,
  resolveEntrySpecialKind,
  serializeOuvriersList,
  sha256ShortHex,
  todayIsoLocal,
} from '../utils/jdtHelpers';
import { computeProjectDelaySummary } from '../utils/unifiedSync';
import type { VerifiedPdfSignatureInfo } from '../utils/eidSigning';
import { JdtA4Sheet } from './JdtA4Sheet';
import { JdtEidCertificationModal } from './JdtEidCertificationModal';

export type JdtViewMode = 'cards' | 'project';
export type JdtWorkspaceViewMode = JdtViewMode;

interface JdtWorkspaceViewProps {
  projects: Project[];
  selectedProjectId: string;
  viewMode: JdtViewMode;
  onChangeViewMode: (mode: JdtViewMode) => void;
  onSelectProject: (projectId: string) => void;
  jdtEntries: JdtEntry[];
  pcDossiers: PcDossierMeta[];
  pcBudgetLines: PcBudgetLine[];
  pcDelayEvents: PcDelayEvent[];
  controllerName: string;
  controllerEmail: string;
  allowProjectControler?: boolean;
  onCreateJdt: (entry: Omit<JdtEntry, 'id'>) => Promise<string | void>;
  onUpdateJdt: (id: string, patch: Partial<JdtEntry>) => Promise<void>;
  onDeleteJdt: (id: string) => Promise<void>;
  onUpsertProject: (
    project: Omit<Project, 'id'> & { id?: string }
  ) => Promise<string | null | void>;
  onSaveDossierMeta: (
    projectId: string,
    meta: Omit<PcDossierMeta, 'id' | 'projectId'>,
    options?: { silent?: boolean; skipCascade?: boolean }
  ) => Promise<void>;
  onDeleteProject: (id: string) => Promise<void>;
  onImportProjectControlerFile: (files: File | FileList | File[]) => Promise<unknown>;
  onOpenProjectControlerDelay?: (projectId: string) => void;
  onOpenConductorAccess?: (projectId?: string) => void;
}

type ColSetting = 'auto' | '1' | '2' | '3' | '4' | '5';
type DashboardTab = 'open' | 'archives';
type OpenSubFilter = 'all' | 'todo' | 'ready' | 'done' | 'standby';
type ProjectSubTab = 'calendar' | 'sign_queue' | 'weeks';

const COLS_STORAGE_KEY = 'boc_jdt_cols_v1';

const getIsoWeekKey = (iso: string): { key: string; label: string } => {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return { key: 'unknown', label: 'Autres dates' };
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const dayNum = (dt.getDay() + 6) % 7;
  const monday = new Date(dt);
  monday.setDate(dt.getDate() - dayNum);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);

  const thursday = new Date(dt);
  thursday.setDate(dt.getDate() + 3 - dayNum);
  const yearStart = new Date(thursday.getFullYear(), 0, 1);
  const weekNo = Math.ceil(((thursday.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);

  const fmt = (d: Date) =>
    `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
  const key = `${thursday.getFullYear()}-W${String(weekNo).padStart(2, '0')}`;
  return {
    key,
    label: `Semaine ${String(weekNo).padStart(2, '0')} (${thursday.getFullYear()}) — ${fmt(monday)} au ${fmt(sunday)}`,
  };
};

const gridColsClass = (col: ColSetting): string => {
  switch (col) {
    case '1':
      return 'grid-cols-1';
    case '2':
      return 'grid-cols-1 sm:grid-cols-2';
    case '3':
      return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';
    case '4':
      return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4';
    case '5':
      return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5';
    case 'auto':
    default:
      return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4';
  }
};

export const JdtWorkspaceView: React.FC<JdtWorkspaceViewProps> = ({
  projects,
  selectedProjectId,
  viewMode,
  onChangeViewMode,
  onSelectProject,
  jdtEntries,
  pcDossiers,
  pcBudgetLines,
  pcDelayEvents,
  controllerName,
  allowProjectControler = true,
  onCreateJdt,
  onUpdateJdt,
  onDeleteJdt,
  onUpsertProject,
  onSaveDossierMeta,
  onDeleteProject,
  onImportProjectControlerFile,
  onOpenProjectControlerDelay,
  onOpenConductorAccess,
}) => {
  const jsonImportRef = useRef<HTMLInputElement | null>(null);
  const jdtJsonImportRef = useRef<HTMLInputElement | null>(null);
  const today = todayIsoLocal();

  // Dashboard filters & grid cols
  const [dashboardTab, setDashboardTab] = useState<DashboardTab>('open');
  const [openFilter, setOpenFilter] = useState<OpenSubFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [colSetting, setColSetting] = useState<ColSetting>(() => {
    try {
      const saved = localStorage.getItem(COLS_STORAGE_KEY);
      if (saved === 'auto' || saved === '1' || saved === '2' || saved === '3' || saved === '4' || saved === '5') {
        return saved;
      }
    } catch {
      // ignore storage block
    }
    return 'auto';
  });

  const changeColSetting = (next: ColSetting) => {
    setColSetting(next);
    try {
      localStorage.setItem(COLS_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  };

  // Active project & editor selection
  const [focusedProjectId, setFocusedProjectId] = useState<string>(() => {
    if (selectedProjectId !== 'all' && projects.some((p) => p.id === selectedProjectId)) {
      return selectedProjectId;
    }
    return projects[0]?.id || '';
  });

  useEffect(() => {
    if (selectedProjectId !== 'all' && projects.some((p) => p.id === selectedProjectId)) {
      setFocusedProjectId(selectedProjectId);
    } else if (!projects.some((p) => p.id === focusedProjectId) && projects[0]) {
      setFocusedProjectId(projects[0].id);
    }
  }, [selectedProjectId, projects, focusedProjectId]);

  const [projectSubTab, setProjectSubTab] = useState<ProjectSubTab>('calendar');
  const [calYearFilter, setCalYearFilter] = useState<string>('all');
  const [activeEntryId, setActiveEntryId] = useState<string | null>(null);
  const [pendingEntry, setPendingEntry] = useState<JdtEntry | null>(null);
  const [jdtError, setJdtError] = useState<string | null>(null);
  const [signingId, setSigningId] = useState<string | null>(null);
  const [mobileEditorPane, setMobileEditorPane] = useState<'form' | 'preview'>('form');

  // Modals: New/Edit Chantier, Standby/Conges C, Delete Confirm
  const [projectModal, setProjectModal] = useState<{
    open: boolean;
    editing?: Project;
  }>({ open: false });
  const [projFormCode, setProjFormCode] = useState('');
  const [projFormName, setProjFormName] = useState('');
  const [projFormPseudo, setProjFormPseudo] = useState('');
  const [projFormCommune, setProjFormCommune] = useState('');
  const [projFormEntrepreneur, setProjFormEntrepreneur] = useState('');
  const [projFormEntAddr, setProjFormEntAddr] = useState('');
  const [projFormChantierAddr, setProjFormChantierAddr] = useState('');
  const [projFormRefs, setProjFormRefs] = useState('');
  const [projFormOs, setProjFormOs] = useState(today);
  const [projFormColor, setProjFormColor] = useState<string>(PROJECT_COLOR_PALETTE[0].hex);

  const [standbyModal, setStandbyModal] = useState<{
    open: boolean;
    projectId: string;
    mode: 'standby' | 'jc' | 'resume';
  }>({ open: false, projectId: '', mode: 'standby' });
  const [sbStart, setSbStart] = useState(today);
  const [sbEnd, setSbEnd] = useState(today);
  const [sbNote, setSbNote] = useState('');

  const [deleteTargetProj, setDeleteTargetProj] = useState<Project | null>(null);

  // Batch sign, eID modal & print portal state
  const [selectedSignIds, setSelectedSignIds] = useState<Set<string>>(new Set());
  const [signingBatch, setSigningBatch] = useState(false);
  const [eidCertEntries, setEidCertEntries] = useState<JdtEntry[] | null>(null);
  const [expandedWeeks, setExpandedWeeks] = useState<Record<string, boolean>>({});
  const [printEntries, setPrintEntries] = useState<Array<{ entry: JdtEntry; project: Project; meta?: PcDossierMeta }>>([]);
  const [jdtImportBusy, setJdtImportBusy] = useState(false);
  const [jdtImportFeedback, setJdtImportFeedback] = useState<string | null>(null);

  const handleImportJdtJsonFile = async (file: File, project: Project) => {
    setJdtImportBusy(true);
    setJdtImportFeedback('Lecture du fichier JSON…');
    let parsed: unknown;
    try {
      const text = (await file.text()).replace(/^\uFEFF/, '');
      const trimmed = text.trim();
      if (trimmed.startsWith('<')) {
        setJdtImportFeedback(
          'Ce fichier contient une page HTML et non du JSON (rechargez la page ou téléchargez le fichier depuis l’onglet Code → public/).'
        );
        setJdtImportBusy(false);
        return;
      }
      parsed = JSON.parse(trimmed);
    } catch (parseErr) {
      const detail = parseErr instanceof Error ? parseErr.message : String(parseErr);
      setJdtImportFeedback(`Impossible de lire le fichier JSON des JDT (format invalide : ${detail.slice(0, 140)}).`);
      setJdtImportBusy(false);
      return;
    }

    try {
      const rawList = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).jdtEntries)
        ? ((parsed as Record<string, unknown>).jdtEntries as unknown[])
        : null;
      if (!rawList || rawList.length === 0) {
        setJdtImportFeedback('Aucune fiche JDT trouvée dans ce fichier JSON.');
        return;
      }
      const existingByDate = new Map<string, JdtEntry>();
      jdtEntries
        .filter((e) => e.projectId === project.id && e.date)
        .forEach((e) => existingByDate.set(e.date, e));

      let created = 0;
      let updated = 0;
      const failed: Array<{ date: string; reason: string }> = [];
      for (let i = 0; i < rawList.length; i += 1) {
        const item = rawList[i];
        if (!item || typeof item !== 'object') continue;
        const r = item as Record<string, unknown>;
        const dateStr = typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : '';
        if (!dateStr) continue;
        setJdtImportFeedback(`Importation ${i + 1} / ${rawList.length}…`);
        const specialType: JdtSpecialType =
          r.specialType === 'intemperie' ||
          r.specialType === 'conge' ||
          r.specialType === 'statage' ||
          r.specialType === 'ferie'
            ? r.specialType
            : 'normal';
        const status =
          r.status === 'signed' || r.status === 'completed' ? r.status : 'draft';
        let metierNormalized = false;
        const ouvriersList: JdtOuvrierRow[] = Array.isArray(r.ouvriersList)
          ? r.ouvriersList
              .filter((row): row is Record<string, unknown> => Boolean(row && typeof row === 'object'))
              .slice(0, 15)
              .map((row) => {
                const rawMetier = String(row.metier || '').slice(0, 120);
                const cleanMetier = normalizeOuvrierMetier(rawMetier).slice(0, 120);
                if (cleanMetier !== rawMetier.trim()) metierNormalized = true;
                return {
                  firme: String(row.firme || '').slice(0, 120),
                  metier: cleanMetier,
                  nbre: Math.max(0, Math.min(5000, Math.round(Number(row.nbre) || 0))),
                };
              })
          : [];
        const rawSummary = String(r.ouvriersSummary || '').slice(0, 1000);
        const normalizedSummary = metierNormalized
          ? ouvriersList
              .map((row) => `${row.firme || 'Entreprise'} : ${row.metier || 'Homme'} (${row.nbre})`)
              .join('\n')
              .slice(0, 1000)
          : rawSummary
              .split('\n')
              .map((line) => {
                const m = line.trim().match(/^(.+?)\s*:\s*(.+?)\s*\((\d+)\)$/);
                if (m) {
                  return `${m[1].trim()} : ${normalizeOuvrierMetier(m[2].trim())} (${m[3]})`;
                }
                return line;
              })
              .join('\n')
              .slice(0, 1000);
        const etatAtmo = Array.isArray(r.etatAtmo)
          ? r.etatAtmo.map((x) => String(x || '').slice(0, 60)).filter(Boolean).slice(0, 12)
          : [];
        const existing = existingByDate.get(dateStr);
        const incomingHash = String(r.signedControleurHash || '').trim().slice(0, 128);
        const incomingSigAt = String(r.signedControleurAt || '').trim().slice(0, 40);
        const incomingSigName = String(r.signedControleurName || '').trim().slice(0, 120);
        const incomingSurveillant = String(r.sigSurveillant || '').trim().slice(0, 120);
        const preserveExistingSig = Boolean(existing?.signedControleurHash && !incomingHash);

        const payload: Omit<JdtEntry, 'id'> = {
          projectId: project.id,
          date: dateStr,
          periodStart:
            typeof r.periodStart === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.periodStart)
              ? r.periodStart
              : '',
          periodEnd:
            typeof r.periodEnd === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.periodEnd)
              ? r.periodEnd
              : '',
          journalNum: Math.max(0, Math.min(100000, Math.round(Number(r.journalNum) || i + 1))),
          horaireDebut: normalizeTimeStr(r.horaireDebut, '08:00'),
          horaireFin: normalizeTimeStr(r.horaireFin, '16:00'),
          prepose: String(r.prepose || controllerName || '').slice(0, 120),
          tempMatin: String(r.tempMatin || '').slice(0, 20),
          tempApresMidi: String(r.tempApresMidi || '').slice(0, 20),
          meteo: String(r.meteo || '').slice(0, 200),
          etatAtmo,
          specialType,
          prioritySource: r.prioritySource === 'feuille-delai' ? 'feuille-delai' : 'manual',
          ouvriersCount: Math.max(0, Math.min(5000, Math.round(Number(r.ouvriersCount) || 0))),
          ouvriersSummary: normalizedSummary,
          ouvriersList,
          travaux: String(r.travaux || '').slice(0, 5000),
          materiel: String(r.materiel || '').slice(0, 2000),
          materiaux: String(r.materiaux || '').slice(0, 2000),
          essais: String(r.essais || '').slice(0, 2000),
          evenements: String(r.evenements || '').slice(0, 2000),
          decisions: String(r.decisions || '').slice(0, 2000),
          visites: String(r.visites || '').slice(0, 1000),
          status: preserveExistingSig ? existing!.status : status,
          sigEntrepreneur: String(r.sigEntrepreneur || '').slice(0, 120),
          sigSurveillant: preserveExistingSig
            ? existing!.sigSurveillant
            : incomingSurveillant,
          signedControleurAt: preserveExistingSig
            ? existing!.signedControleurAt || ''
            : incomingSigAt,
          signedControleurName: preserveExistingSig
            ? existing!.signedControleurName || ''
            : incomingSigName,
          signedControleurHash: preserveExistingSig
            ? existing!.signedControleurHash || ''
            : incomingHash,
        };
        try {
          if (existing) {
            await onUpdateJdt(existing.id, payload);
            updated += 1;
          } else {
            await onCreateJdt(payload);
            created += 1;
          }
        } catch (writeErr) {
          const rawMsg = writeErr instanceof Error ? writeErr.message : String(writeErr);
          let reason = rawMsg.slice(0, 420);
          try {
            const info = JSON.parse(rawMsg) as { error?: string; operationType?: string; path?: string };
            if (info && typeof info === 'object' && info.error) {
              reason = `${info.error} | op=${info.operationType || '?'} | path=${info.path || '?'}`.slice(0, 420);
            }
          } catch {
            // keep rawMsg
          }
          failed.push({ date: dateStr, reason });
        }
      }
      if (failed.length > 0) {
        const preview = failed
          .slice(0, 2)
          .map((f) => `${f.date} (${f.reason})`)
          .join(' ; ');
        setJdtImportFeedback(
          `Import partiel : ${created} ajoutée(s), ${updated} mise(s) à jour, ${failed.length} erreur(s) — ${preview}`
        );
      } else {
        setJdtImportFeedback(
          `Import terminé : ${created} ajoutée(s), ${updated} mise(s) à jour.`
        );
        window.setTimeout(() => {
          setJdtImportFeedback((curr) => (curr && curr.startsWith('Import terminé') ? null : curr));
        }, 6000);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setJdtImportFeedback(`Erreur pendant l'import JDT : ${msg.slice(0, 260)}`);
    } finally {
      setJdtImportBusy(false);
    }
  };

  useEffect(() => {
    const onAfterPrint = () => {
      document.body.classList.remove('jdt-printing-active');
      setPrintEntries([]);
    };
    window.addEventListener('afterprint', onAfterPrint);
    return () => {
      window.removeEventListener('afterprint', onAfterPrint);
      document.body.classList.remove('jdt-printing-active');
    };
  }, []);

  const launchJdtPrint = useCallback(
    (items: Array<{ entry: JdtEntry; project: Project; meta?: PcDossierMeta }>) => {
      if (items.length === 0) return;
      setPrintEntries(items);
      document.body.classList.add('jdt-printing-active');
      window.setTimeout(() => {
        window.print();
      }, 120);
    },
    []
  );

  // Open project edit modal
  const openEditProjectModal = (proj?: Project) => {
    const meta = proj ? pcDossiers.find((d) => d.projectId === proj.id) : undefined;
    setProjFormCode(proj?.code || '');
    setProjFormName(proj?.name || '');
    setProjFormPseudo(meta?.pseudo || '');
    setProjFormCommune(proj?.commune || '');
    setProjFormEntrepreneur(meta?.entrepriseNom || '');
    setProjFormEntAddr(meta?.entrepriseAdresse || '');
    setProjFormChantierAddr(meta?.adresseChantier || '');
    setProjFormRefs(meta?.references || '');
    setProjFormOs(meta?.osDate || proj?.startDate || today);
    setProjFormColor(proj?.color || PROJECT_COLOR_PALETTE[0].hex);
    setProjectModal({ open: true, editing: proj });
  };

  const handleSaveProjectModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projFormCode.trim() || !projFormName.trim()) return;
    const savedId = await onUpsertProject({
      ...(projectModal.editing ? { id: projectModal.editing.id } : {}),
      code: projFormCode.trim(),
      name: projFormName.trim(),
      commune: projFormCommune.trim() || 'Chantier',
      color: projFormColor,
      marcheTotalReviseEur: projectModal.editing?.marcheTotalReviseEur || 0,
      cumulEaValidesEur: projectModal.editing?.cumulEaValidesEur || 0,
      eaEnCoursEur: projectModal.editing?.eaEnCoursEur || 0,
      eaEnCoursCoche: projectModal.editing?.eaEnCoursCoche ?? true,
      delaiRestantJours: projectModal.editing?.delaiRestantJours ?? 60,
      startDate: projFormOs || today,
      contractualEndDate: projectModal.editing?.contractualEndDate || '',
      estimatedEndDate: projectModal.editing?.estimatedEndDate || '',
    });

    const targetId = projectModal.editing?.id || savedId;
    if (targetId) {
      const oldMeta = pcDossiers.find((d) => d.projectId === targetId);
      await onSaveDossierMeta(
        targetId,
        {
          entrepriseNom: projFormEntrepreneur.trim(),
          entrepriseAdresse: projFormEntAddr.trim(),
          adresseChantier: projFormChantierAddr.trim(),
          preposeSurveillance: oldMeta?.preposeSurveillance || controllerName,
          horaireDebut: oldMeta?.horaireDebut || '07:30',
          horaireFin: oldMeta?.horaireFin || '16:00',
          osDate: projectModal.editing && oldMeta?.osDate ? oldMeta.osDate : projFormOs || '',
          baseDelai: oldMeta?.baseDelai ?? 60,
          uniteDelai: oldMeta?.uniteDelai || 'JO',
          dateMes: oldMeta?.dateMes || '',
          tvaRate: oldMeta?.tvaRate ?? 21,
          notesAdmin: oldMeta?.notesAdmin || '',
          references: projFormRefs.trim(),
          pseudo: projFormPseudo.trim(),
          mo: oldMeta?.mo || 'I.N.A.S.E.P.',
          auteur: oldMeta?.auteur || 'I.N.A.S.E.P.',
          controleur: oldMeta?.controleur || controllerName,
          jdtStatus: oldMeta?.jdtStatus || 'active',
          standbySince: oldMeta?.standbySince || '',
          closedAt: oldMeta?.closedAt || '',
          mesDuree: oldMeta?.mesDuree ?? 0,
          mesUnite: oldMeta?.mesUnite || 'JO',
          finCalendrier: oldMeta?.finCalendrier || '',
          compteurTroncons: oldMeta?.compteurTroncons ?? 0,
          ordreTroncons: oldMeta?.ordreTroncons ?? 0,
          standbyPeriods: oldMeta?.standbyPeriods || [],
        },
        { skipCascade: true }
      );
    }
    setProjectModal({ open: false });
  };

  // Helper: create or open journal entry for date (exact date or multi-day range)
  const openOrCreateJournalForDate = (project: Project, dateIso: string) => {
    setJdtError(null);
    const exactMatch = jdtEntries.find((j) => j.projectId === project.id && j.date === dateIso);
    const rangeMatch =
      exactMatch ||
      jdtEntries.find(
        (j) =>
          j.projectId === project.id &&
          Boolean(j.periodStart) &&
          Boolean(j.periodEnd) &&
          dateIso >= (j.periodStart || '') &&
          dateIso <= (j.periodEnd || '')
      );

    setFocusedProjectId(project.id);
    onSelectProject(project.id);
    onChangeViewMode('project');
    if (rangeMatch) {
      setPendingEntry(null);
      setActiveEntryId(rangeMatch.id);
      return;
    }

    const meta = pcDossiers.find((d) => d.projectId === project.id);
    const projEntries = jdtEntries.filter((j) => j.projectId === project.id);
    const nextNum =
      projEntries.reduce((max, j) => Math.max(max, j.journalNum || 0), 0) + 1;
    const projDelays = pcDelayEvents.filter((d) => d.projectId === project.id);
    const priorityTarget = computeProjectDelaySummary(
      project,
      meta,
      projDelays
    ).priorityJdtDesired.get(dateIso);

    const draftPayload: Omit<JdtEntry, 'id'> = {
      projectId: project.id,
      date: dateIso,
      periodStart: '',
      periodEnd: '',
      journalNum: nextNum,
      horaireDebut: normalizeTimeStr(meta?.horaireDebut, '07:30'),
      horaireFin: normalizeTimeStr(meta?.horaireFin, '16:00'),
      prepose: meta?.preposeSurveillance || controllerName || '',
      tempMatin: '',
      tempApresMidi: '',
      meteo: '',
      etatAtmo: priorityTarget
        ? [
            priorityTarget.specialType === 'intemperie'
              ? 'Intempérie'
              : priorityTarget.specialType === 'conge'
              ? 'Congé Entreprise'
              : priorityTarget.specialType === 'ferie'
              ? 'Férié'
              : 'Aucune activité',
          ]
        : [],
      specialType: priorityTarget?.specialType || 'normal',
      prioritySource: priorityTarget ? 'feuille-delai' : 'manual',
      ouvriersCount: 0,
      ouvriersSummary: '',
      ouvriersList: [],
      travaux: priorityTarget?.travauxText || '',
      materiel: '',
      materiaux: '',
      essais: '',
      evenements: priorityTarget?.evenementsText || '',
      decisions: '',
      visites: '',
      status: 'draft',
      sigEntrepreneur: '',
      sigSurveillant: meta?.preposeSurveillance || controllerName || '',
    };

    const tempId = `__pending_${project.id}_${dateIso}`;
    const localDraft: JdtEntry = { id: tempId, ...draftPayload };
    loadedEntryIdRef.current = tempId;
    setPendingEntry(localDraft);
    setActiveEntryId(tempId);
    setDraftEntry(localDraft);
    setDraftOuvriers(parseOuvriersFromEntry(localDraft));
    setSpellIssues([]);
    setShowSpellPanel(false);
    setConfirmDeleteEntry(false);
  };

  // Standby / Conges Entreprise (C) modal submit
  const handleSaveStandbyOrJc = async (e: React.FormEvent) => {
    e.preventDefault();
    const proj = projects.find((p) => p.id === standbyModal.projectId);
    if (!proj) return;
    const meta = pcDossiers.find((d) => d.projectId === proj.id);
    const baseMeta: Omit<PcDossierMeta, 'id' | 'projectId'> = {
      entrepriseNom: meta?.entrepriseNom || '',
      entrepriseAdresse: meta?.entrepriseAdresse || '',
      adresseChantier: meta?.adresseChantier || '',
      preposeSurveillance: meta?.preposeSurveillance || controllerName,
      horaireDebut: meta?.horaireDebut || '07:30',
      horaireFin: meta?.horaireFin || '16:00',
      osDate: meta?.osDate || proj.startDate || '',
      baseDelai: meta?.baseDelai ?? 60,
      uniteDelai: meta?.uniteDelai || 'JO',
      dateMes: meta?.dateMes || '',
      tvaRate: meta?.tvaRate ?? 21,
      notesAdmin: meta?.notesAdmin || '',
      references: meta?.references || '',
      pseudo: meta?.pseudo || '',
      mo: meta?.mo || 'I.N.A.S.E.P.',
      auteur: meta?.auteur || 'I.N.A.S.E.P.',
      controleur: meta?.controleur || controllerName,
      jdtStatus: meta?.jdtStatus || 'active',
      standbySince: meta?.standbySince || '',
      closedAt: meta?.closedAt || '',
      mesDuree: meta?.mesDuree ?? 0,
      mesUnite: meta?.mesUnite || 'JO',
      finCalendrier: meta?.finCalendrier || '',
      compteurTroncons: meta?.compteurTroncons ?? 0,
      ordreTroncons: meta?.ordreTroncons ?? 0,
      standbyPeriods: [...(meta?.standbyPeriods || [])],
    };

    if (standbyModal.mode === 'standby') {
      const nextPeriod: JdtStandbyPeriod = {
        id: `sb-${Date.now()}`,
        kind: 'standby',
        startDate: sbStart,
        endDate: '',
        resumeDate: '',
        note: sbNote.trim() || 'Chantier staté',
      };
      await onSaveDossierMeta(
        proj.id,
        {
          ...baseMeta,
          jdtStatus: 'standby',
          standbySince: sbStart,
          standbyPeriods: [...(baseMeta.standbyPeriods || []), nextPeriod],
        },
        { skipCascade: true }
      );
    } else if (standbyModal.mode === 'resume') {
      const updatedPeriods = (baseMeta.standbyPeriods || []).map((p) =>
        p.kind === 'standby' && !p.endDate && !p.resumeDate
          ? { ...p, resumeDate: sbStart, endDate: addDaysIsoLocal(sbStart, -1) }
          : p
      );
      await onSaveDossierMeta(
        proj.id,
        {
          ...baseMeta,
          jdtStatus: 'active',
          standbySince: '',
          standbyPeriods: updatedPeriods,
        },
        { skipCascade: true }
      );
    } else {
      // Congés entreprise (C): 1 période JC + 1 page JDT récapitulative (sens unique JDT local, ne modifie pas Project-Controler)
      const nextPeriod: JdtStandbyPeriod = {
        id: `jc-${Date.now()}`,
        kind: 'jc',
        startDate: sbStart,
        endDate: sbEnd >= sbStart ? sbEnd : sbStart,
        resumeDate: '',
        note: sbNote.trim() || 'Congés Entreprise',
      };
      await onSaveDossierMeta(
        proj.id,
        {
          ...baseMeta,
          standbyPeriods: [...(baseMeta.standbyPeriods || []), nextPeriod],
        },
        { skipCascade: true }
      );
      const projEntries = jdtEntries.filter((j) => j.projectId === proj.id);
      const nextNum = projEntries.reduce((m, j) => Math.max(m, j.journalNum || 0), 0) + 1;
      await onCreateJdt({
        projectId: proj.id,
        date: sbStart,
        periodStart: sbStart,
        periodEnd: sbEnd >= sbStart ? sbEnd : sbStart,
        journalNum: nextNum,
        horaireDebut: baseMeta.horaireDebut,
        horaireFin: baseMeta.horaireFin,
        prepose: baseMeta.preposeSurveillance,
        tempMatin: '',
        tempApresMidi: '',
        meteo: 'Congé Entreprise',
        etatAtmo: ['Congé Entreprise'],
        specialType: 'conge',
        prioritySource: 'manual',
        ouvriersCount: 0,
        ouvriersSummary: '',
        ouvriersList: [],
        travaux: `CONGÉS ENTREPRISE (C) du ${formatDateFrShort(sbStart)} au ${formatDateFrShort(
          sbEnd >= sbStart ? sbEnd : sbStart
        )}${sbNote.trim() ? `\n${sbNote.trim()}` : ''}`,
        materiel: '',
        materiaux: '',
        essais: '',
        evenements: '',
        decisions: '',
        visites: '',
        status: 'completed',
        sigEntrepreneur: '',
        sigSurveillant: baseMeta.preposeSurveillance,
      });
    }
    setStandbyModal({ open: false, projectId: '', mode: 'standby' });
  };

  // Toggle archive/reopen chantier
  const toggleArchiveChantier = async (proj: Project, archive: boolean) => {
    const meta = pcDossiers.find((d) => d.projectId === proj.id);
    await onSaveDossierMeta(
      proj.id,
      {
        entrepriseNom: meta?.entrepriseNom || '',
        entrepriseAdresse: meta?.entrepriseAdresse || '',
        adresseChantier: meta?.adresseChantier || '',
        preposeSurveillance: meta?.preposeSurveillance || controllerName,
        horaireDebut: meta?.horaireDebut || '07:30',
        horaireFin: meta?.horaireFin || '16:00',
        osDate: meta?.osDate || proj.startDate || '',
        baseDelai: meta?.baseDelai ?? 60,
        uniteDelai: meta?.uniteDelai || 'JO',
        dateMes: meta?.dateMes || '',
        tvaRate: meta?.tvaRate ?? 21,
        notesAdmin: meta?.notesAdmin || '',
        references: meta?.references || '',
        pseudo: meta?.pseudo || '',
        mo: meta?.mo || 'I.N.A.S.E.P.',
        auteur: meta?.auteur || 'I.N.A.S.E.P.',
        controleur: meta?.controleur || controllerName,
        jdtStatus: archive ? 'archived' : 'active',
        standbySince: meta?.standbySince || '',
        closedAt: archive ? today : '',
        mesDuree: meta?.mesDuree ?? 0,
        mesUnite: meta?.mesUnite || 'JO',
        finCalendrier: meta?.finCalendrier || '',
        compteurTroncons: meta?.compteurTroncons ?? 0,
        ordreTroncons: meta?.ordreTroncons ?? 0,
        standbyPeriods: meta?.standbyPeriods || [],
      },
      { skipCascade: true }
    );
  };

  // Dashboard computed list
  const dashboardData = useMemo(() => {
    const items = projects.map((proj) => {
      const meta = pcDossiers.find((d) => d.projectId === proj.id);
      const metrics = computeJdtChantierMetrics(proj, meta, jdtEntries, today);
      return { proj, meta, metrics };
    });

    const openItems = items.filter((x) => x.metrics.effectiveStatus !== 'archived');
    const archiveItems = items.filter((x) => x.metrics.effectiveStatus === 'archived');
    const validTodayCount = openItems.filter((x) => x.metrics.todayCompleted).length;
    const toValidateTotal = openItems.reduce(
      (s, x) => s + x.metrics.remainingToValidateCount,
      0
    );
    const readyToSignTotal = openItems.reduce(
      (s, x) => s + x.metrics.readyToSignCount,
      0
    );
    const standbyCount = openItems.filter(
      (x) => x.metrics.effectiveStatus === 'standby'
    ).length;

    const q = searchQuery.trim().toLowerCase();
    const baseList = dashboardTab === 'archives' ? archiveItems : openItems;
    const filtered = baseList.filter((item) => {
      if (dashboardTab === 'open') {
        if (openFilter === 'todo' && item.metrics.remainingToValidateCount === 0) return false;
        if (openFilter === 'ready' && item.metrics.readyToSignCount === 0) return false;
        if (openFilter === 'done' && !item.metrics.todayCompleted) return false;
        if (openFilter === 'standby' && item.metrics.effectiveStatus !== 'standby') return false;
      }
      if (!q) return true;
      const hay = `${item.proj.code} ${item.proj.name} ${item.meta?.pseudo || ''} ${
        item.meta?.references || ''
      } ${item.meta?.entrepriseNom || ''} ${item.proj.commune}`.toLowerCase();
      return hay.includes(q);
    });

    return {
      openCount: openItems.length,
      archiveCount: archiveItems.length,
      validTodayCount,
      toValidateTotal,
      readyToSignTotal,
      standbyCount,
      filtered,
    };
  }, [projects, pcDossiers, jdtEntries, today, dashboardTab, openFilter, searchQuery]);

  // =========================================================================
  // SUB-VIEW : ÉDITEUR JOURNAL DU JOUR (SPLIT + APERÇU A4 + CONTRÔLE ORTHO)
  // =========================================================================
  const activeProject = useMemo(
    () => projects.find((p) => p.id === focusedProjectId) || projects[0] || null,
    [projects, focusedProjectId]
  );
  const activeMeta = useMemo(
    () => (activeProject ? pcDossiers.find((d) => d.projectId === activeProject.id) : undefined),
    [pcDossiers, activeProject]
  );
  const activeEntry = useMemo(() => {
    if (!activeEntryId) return null;
    const live = jdtEntries.find((j) => j.id === activeEntryId);
    if (live) return live;
    if (pendingEntry && pendingEntry.id === activeEntryId) return pendingEntry;
    return null;
  }, [activeEntryId, jdtEntries, pendingEntry]);

  // Clear pendingEntry once Firestore snapshot delivers the live entry
  useEffect(() => {
    if (pendingEntry && jdtEntries.some((j) => j.id === pendingEntry.id)) {
      setPendingEntry(null);
    }
  }, [jdtEntries, pendingEntry]);

  // Local editor draft to avoid input lag while typing
  const loadedEntryIdRef = useRef<string | null>(null);
  const [draftEntry, setDraftEntry] = useState<JdtEntry | null>(null);
  const [draftOuvriers, setDraftOuvriers] = useState<JdtOuvrierRow[]>([]);
  const [spellIssues, setSpellIssues] = useState<JdtSpellIssue[]>([]);
  const [showSpellPanel, setShowSpellPanel] = useState(false);
  const [savingEntry, setSavingEntry] = useState(false);
  const [confirmDeleteEntry, setConfirmDeleteEntry] = useState(false);
  const [bordereauPickerQuery, setBordereauPickerQuery] = useState('');

  useEffect(() => {
    if (!activeEntry) {
      loadedEntryIdRef.current = null;
      setDraftEntry(null);
      setDraftOuvriers([]);
      setSpellIssues([]);
      setShowSpellPanel(false);
      setConfirmDeleteEntry(false);
      return;
    }
    if (loadedEntryIdRef.current === activeEntry.id) {
      return;
    }
    loadedEntryIdRef.current = activeEntry.id;
    setDraftEntry(activeEntry);
    setDraftOuvriers(parseOuvriersFromEntry(activeEntry));
    setSpellIssues([]);
    setShowSpellPanel(false);
    setConfirmDeleteEntry(false);
  }, [activeEntry]);

  // Previous journal entry for "Reprise rapide depuis la veille"
  const prevDayEntry = useMemo(() => {
    if (!activeProject || !draftEntry) return null;
    const sorted = jdtEntries
      .filter((j) => j.projectId === activeProject.id && j.id !== draftEntry.id && j.date < draftEntry.date)
      .sort((a, b) => b.date.localeCompare(a.date) || b.journalNum - a.journalNum);
    return sorted[0] || null;
  }, [activeProject, draftEntry, jdtEntries]);

  const projectPostes = useMemo(
    () => (activeProject ? pcBudgetLines.filter((l) => l.projectId === activeProject.id) : []),
    [pcBudgetLines, activeProject]
  );

  const persistDraftEntry = async (
    nextStatus?: JdtEntry['status'],
    extraSigPatch?: Partial<JdtEntry>
  ): Promise<JdtEntry | null> => {
    if (!draftEntry) return null;
    setJdtError(null);
    setSavingEntry(true);
    try {
      const ouv = serializeOuvriersList(draftOuvriers);
      const isLockedByFd = draftEntry.prioritySource === 'feuille-delai';
      const atmo = draftEntry.etatAtmo || [];
      const derivedSpecial = isLockedByFd
        ? draftEntry.specialType
        : deriveSpecialTypeFromAtmo(atmo);
      const cleanDebut = normalizeTimeStr(draftEntry.horaireDebut, '07:30');
      const cleanFin = normalizeTimeStr(draftEntry.horaireFin, '16:00');
      const mergedEntry: JdtEntry = {
        ...draftEntry,
        ...extraSigPatch,
        horaireDebut: cleanDebut,
        horaireFin: cleanFin,
        specialType: derivedSpecial,
        ouvriersCount: ouv.ouvriersCount,
        ouvriersSummary: ouv.ouvriersSummary,
        ouvriersList: ouv.ouvriersList,
        status: nextStatus ?? draftEntry.status,
      };

      if (draftEntry.id.startsWith('__pending_')) {
        const { id: _tempId, ...createPayload } = mergedEntry;
        const newId = await onCreateJdt(createPayload);
        if (typeof newId !== 'string' || !newId) {
          throw new Error("Impossible d'enregistrer cette fiche JDT.");
        }
        const savedEntry: JdtEntry = { ...createPayload, id: newId };
        loadedEntryIdRef.current = newId;
        setPendingEntry(savedEntry);
        setActiveEntryId(newId);
        setDraftEntry(savedEntry);
        return savedEntry;
      }

      await onUpdateJdt(draftEntry.id, mergedEntry);
      setDraftEntry(mergedEntry);
      return mergedEntry;
    } catch (err) {
      setJdtError(
        err instanceof Error
          ? `Échec d'enregistrement / signature : ${err.message}`
          : "Échec lors de l'enregistrement de la fiche JDT."
      );
      return null;
    } finally {
      setSavingEntry(false);
    }
  };

  const signEntryControleur = async (entryToSign: JdtEntry) => {
    setJdtError(null);
    setSigningId(entryToSign.id);
    try {
      const signer = controllerName || entryToSign.prepose || 'Contrôleur INASEP';
      let targetEntry = entryToSign;

      if (entryToSign.id.startsWith('__pending_')) {
        const created = await persistDraftEntry('completed');
        if (!created) return;
        targetEntry = created;
      }

      const payload = `${targetEntry.id}|${targetEntry.projectId}|${targetEntry.date}|${targetEntry.journalNum}|${targetEntry.travaux}|${signer}`;
      const hash = await sha256ShortHex(payload);
      const nowIso = new Date().toISOString();
      const patch: Partial<JdtEntry> = {
        status: 'signed',
        sigSurveillant: signer,
        signedControleurAt: nowIso,
        signedControleurName: signer,
        signedControleurHash: hash,
        signedControleurMethod: 'internal-sha256',
        signedControleurEidVerified: false,
      };
      if (draftEntry && (draftEntry.id === targetEntry.id || entryToSign.id.startsWith('__pending_'))) {
        await onUpdateJdt(targetEntry.id, { ...targetEntry, ...patch });
        const signedEntry: JdtEntry = { ...targetEntry, ...patch };
        setPendingEntry(signedEntry);
        setDraftEntry(signedEntry);
      } else {
        await onUpdateJdt(targetEntry.id, patch);
      }
    } catch (err) {
      setJdtError(
        err instanceof Error
          ? `Erreur lors de l'apposition du cachet SHA-256 : ${err.message}`
          : 'Impossible de cacheter cette fiche JDT.'
      );
    } finally {
      setSigningId(null);
    }
  };

  const openEidCertModalForEntries = async (targetEntries: JdtEntry[]) => {
    if (targetEntries.length === 0) return;
    setJdtError(null);
    const readyList: JdtEntry[] = [];
    for (const item of targetEntries) {
      if (item.id.startsWith('__pending_')) {
        const created = await persistDraftEntry(
          draftEntry?.status === 'signed' ? 'signed' : 'completed'
        );
        if (!created) return;
        readyList.push(created);
      } else {
        readyList.push(item);
      }
    }
    setEidCertEntries(readyList);
  };

  const handleApplyEidCertification = async (payload: {
    entries: JdtEntry[];
    controleurSig: VerifiedPdfSignatureInfo;
    entrepreneurSig?: VerifiedPdfSignatureInfo;
    pdfSha256: string;
    canonicalDigests: Record<string, string>;
  }) => {
    const { entries: targetEntries, controleurSig, entrepreneurSig, pdfSha256, canonicalDigests } =
      payload;
    const signerName =
      controleurSig.signerDisplayName ||
      controleurSig.signerCommonName ||
      controllerName ||
      'Contrôleur INASEP';
    const signedAt = controleurSig.signingTimeIso || new Date().toISOString();

    for (const target of targetEntries) {
      const digestShort = (canonicalDigests[target.id] || '').slice(0, 32);
      const patch: Partial<JdtEntry> = {
        status: 'signed',
        sigSurveillant: signerName.slice(0, 120),
        signedControleurAt: signedAt.slice(0, 40),
        signedControleurName: signerName.slice(0, 120),
        signedControleurHash: digestShort || target.signedControleurHash || '',
        signedControleurMethod: 'eid-pdf',
        signedControleurEidVerified: true,
        signedControleurCertSubject: controleurSig.signerCommonName.slice(0, 160),
        signedControleurCertIssuer: (
          controleurSig.issuerDisplay || controleurSig.issuerCommonName
        ).slice(0, 160),
        signedControleurCertSerial: controleurSig.certSerialHex.slice(0, 80),
        signedControleurCertThumbprint: controleurSig.certThumbprintSha256.slice(0, 64),
        signedControleurCertValidTo: controleurSig.certNotAfterIso.slice(0, 40),
        signedControleurPdfSha256: pdfSha256.slice(0, 64),
      };

      if (entrepreneurSig) {
        const entName =
          entrepreneurSig.signerDisplayName ||
          entrepreneurSig.signerCommonName ||
          target.sigEntrepreneur ||
          'Entrepreneur';
        patch.sigEntrepreneur = entName.slice(0, 120);
        patch.signedLecteurAt = (
          entrepreneurSig.signingTimeIso || signedAt
        ).slice(0, 40);
        patch.signedLecteurName = entName.slice(0, 120);
        patch.signedLecteurHash = digestShort;
        patch.signedLecteurMethod = 'eid-pdf';
        patch.signedLecteurEidVerified = true;
        patch.signedLecteurCertSubject = entrepreneurSig.signerCommonName.slice(0, 160);
        patch.signedLecteurCertIssuer = (
          entrepreneurSig.issuerDisplay || entrepreneurSig.issuerCommonName
        ).slice(0, 160);
        patch.signedLecteurCertSerial = entrepreneurSig.certSerialHex.slice(0, 80);
        patch.signedLecteurCertThumbprint =
          entrepreneurSig.certThumbprintSha256.slice(0, 64);
        patch.signedLecteurCertValidTo = entrepreneurSig.certNotAfterIso.slice(0, 40);
      }

      if (draftEntry && draftEntry.id === target.id) {
        const updated: JdtEntry = { ...draftEntry, ...patch };
        await onUpdateJdt(target.id, updated);
        setPendingEntry(updated);
        setDraftEntry(updated);
      } else {
        await onUpdateJdt(target.id, patch);
      }
    }
    setSelectedSignIds(new Set());
  };

  const runSpellCheck = () => {
    if (!draftEntry) return;
    const ignored = getIgnoredSpellWords();
    const issues = checkJdtEntrySpelling(
      {
        etatNote: draftEntry.meteo,
        ouvriers: draftOuvriers,
        fields: {
          travaux: draftEntry.travaux.split('\n'),
          materiel: draftEntry.materiel.split('\n'),
          materiaux: draftEntry.materiaux.split('\n'),
          essais: draftEntry.essais.split('\n'),
          evenements: draftEntry.evenements.split('\n'),
          decisions: draftEntry.decisions.split('\n'),
          visites: draftEntry.visites.split('\n'),
        },
      },
      ignored
    );
    setSpellIssues(issues);
    setShowSpellPanel(true);
  };

  const applySpellFix = (issue: JdtSpellIssue) => {
    if (!draftEntry) return;
    if (issue.target.kind === 'etatNote') {
      setDraftEntry({ ...draftEntry, meteo: issue.apply(draftEntry.meteo || '') });
    } else if (issue.target.kind === 'ouvrierMetier') {
      const idx = issue.target.index;
      setDraftOuvriers((rows) =>
        rows.map((r, i) => (i === idx ? { ...r, metier: issue.apply(r.metier || '') } : r))
      );
    } else {
      const { field, lineIndex } = issue.target;
      const lines = (draftEntry[field] || '').split('\n');
      if (lines[lineIndex] !== undefined) {
        lines[lineIndex] = issue.apply(lines[lineIndex]);
        setDraftEntry({ ...draftEntry, [field]: lines.join('\n') });
      }
    }
    setSpellIssues((prev) => prev.filter((x) => x.id !== issue.id));
  };

  // Render print portal into #jdtPrintRoot
  const printRootEl = typeof document !== 'undefined' ? document.getElementById('jdtPrintRoot') : null;
  const printPortal =
    printRootEl && printEntries.length > 0
      ? createPortal(
          <>
            {printEntries.map((item) => (
              <JdtA4Sheet
                key={`print-${item.entry.id}`}
                project={item.project}
                meta={item.meta}
                entry={item.entry}
                controllerName={controllerName}
              />
            ))}
          </>,
          printRootEl
        )
      : null;

  // =========================================================================
  // RENDER: ÉDITEUR DE JOURNAL (VIEWMODE PROJECT + ACTIVE ENTRY)
  // =========================================================================
  if (viewMode === 'project' && activeProject && draftEntry) {
    const isLockedFd = draftEntry.prioritySource === 'feuille-delai';
    const previewEntry: JdtEntry = {
      ...draftEntry,
      ...serializeOuvriersList(draftOuvriers),
    };
    const filteredPostes = projectPostes.filter((p) => {
      if (!bordereauPickerQuery.trim()) return true;
      return `${p.poste} ${p.libelle}`.toLowerCase().includes(bordereauPickerQuery.toLowerCase());
    });

    return (
      <div className="space-y-4">
        {printPortal}
        {jdtError && (
          <div className="no-print rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-900 flex items-center justify-between gap-2">
            <span>{jdtError}</span>
            <button
              type="button"
              onClick={() => setJdtError(null)}
              className="p-1 text-rose-700 hover:text-rose-950 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        {/* Editor Sticky Top Bar */}
        <div className="no-print bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                setPendingEntry(null);
                setActiveEntryId(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Calendrier
            </button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-[#0a5b9c] text-white text-[11px] font-bold">
                  Journal N° {draftEntry.journalNum}
                </span>
                <span className="text-xs font-bold text-slate-900 capitalize">
                  {formatDateFrLong(draftEntry.date)}
                </span>
                {draftEntry.signedControleurEidVerified ? (
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[11px] font-bold"
                    title={`Certifié eID par ${draftEntry.signedControleurCertSubject || draftEntry.signedControleurName} (${draftEntry.signedControleurCertIssuer || 'Citizen CA'})`}
                  >
                    <ShieldCheck className="w-3 h-3" />
                    Certifié eID
                  </span>
                ) : draftEntry.status === 'signed' ? (
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-100 text-sky-900 text-[11px] font-bold"
                    title="Cachet interne SHA-256 uniquement — cliquez sur Certifier eID pour apposer une signature électronique belge eID"
                  >
                    <Lock className="w-3 h-3" />
                    Cachet SHA-256 (non eID)
                  </span>
                ) : draftEntry.status === 'completed' ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-100 text-sky-900 text-[11px] font-bold">
                    <CheckCircle2 className="w-3 h-3" />
                    Validé
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[11px] font-bold">
                    Brouillon
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-500 truncate mt-0.5">
                {activeProject.code} — {getChantierDisplayName(activeProject, activeMeta)}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="lg:hidden inline-flex rounded-xl border border-slate-200 p-0.5 bg-slate-100">
              <button
                type="button"
                onClick={() => setMobileEditorPane('form')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold ${
                  mobileEditorPane === 'form' ? 'bg-white text-[#0a5b9c] shadow-2xs' : 'text-slate-600'
                }`}
              >
                Saisie rapide
              </button>
              <button
                type="button"
                onClick={() => setMobileEditorPane('preview')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold ${
                  mobileEditorPane === 'preview' ? 'bg-white text-[#0a5b9c] shadow-2xs' : 'text-slate-600'
                }`}
              >
                Aperçu A4
              </button>
            </div>

            <button
              type="button"
              onClick={runSpellCheck}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <SpellCheck className="w-3.5 h-3.5 text-[#0a5b9c]" />
              Orthographe
            </button>

            <button
              type="button"
              disabled={savingEntry}
              onClick={() => void persistDraftEntry()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-800 cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              Enregistrer
            </button>

            {draftEntry.status !== 'completed' && draftEntry.status !== 'signed' && (
              <button
                type="button"
                disabled={savingEntry}
                onClick={() => void persistDraftEntry('completed')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Valider journée
              </button>
            )}

            {!draftEntry.signedControleurEidVerified && (
              <button
                type="button"
                disabled={savingEntry}
                onClick={() => void openEidCertModalForEntries([previewEntry])}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0a5b9c] hover:bg-[#063f6e] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Certifier eID
              </button>
            )}

            {draftEntry.status !== 'signed' && (
              <button
                type="button"
                disabled={savingEntry}
                onClick={() => void signEntryControleur(previewEntry)}
                title="Apposer un cachet interne applicatif SHA-256 (non certifié eID)"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <FileSignature className="w-3.5 h-3.5 text-slate-500" />
                Cachet SHA-256
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                launchJdtPrint([
                  { entry: previewEntry, project: activeProject, meta: activeMeta },
                ])
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimer A4
            </button>

            {confirmDeleteEntry ? (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    if (!draftEntry.id.startsWith('__pending_')) {
                      void onDeleteJdt(draftEntry.id);
                    }
                    setPendingEntry(null);
                    setActiveEntryId(null);
                  }}
                  className="px-2.5 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold cursor-pointer"
                >
                  Confirmer suppr.
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteEntry(false)}
                  className="px-2 py-2 rounded-xl border border-slate-200 text-xs"
                >
                  Non
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteEntry(true)}
                className="p-2 rounded-xl border border-slate-200 text-slate-400 hover:text-rose-600 hover:border-rose-200 cursor-pointer"
                title="Supprimer cette page JDT"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Panneau Orthographe */}
        {showSpellPanel && (
          <div className="no-print bg-white rounded-2xl border border-indigo-200 p-4 space-y-2.5 shadow-xs">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                <SpellCheck className="w-4 h-4 text-indigo-600" />
                Correcteur orthographique ({spellIssues.length} remarque
                {spellIssues.length > 1 ? 's' : ''})
              </div>
              <button
                type="button"
                onClick={() => setShowSpellPanel(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {spellIssues.length === 0 ? (
              <p className="text-xs text-emerald-700 font-semibold">
                Aucune anomalie orthographique détectée dans cette page JDT.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {spellIssues.map((iss) => (
                  <div
                    key={iss.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs"
                  >
                    <span className="text-slate-500 font-semibold">{iss.sectionLabel} :</span>
                    <span className="line-through text-rose-600 font-mono">{iss.flagged}</span>
                    {iss.suggestion && (
                      <button
                        type="button"
                        onClick={() => applySpellFix(iss)}
                        title={iss.reason}
                        className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 font-bold hover:bg-emerald-200 cursor-pointer"
                      >
                        {iss.suggestion}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (iss.canAddToDict) addIgnoredSpellWord(iss.flagged);
                        setSpellIssues((p) => p.filter((x) => x.id !== iss.id));
                      }}
                      className="px-1.5 py-0.5 rounded border border-slate-200 text-slate-500 hover:bg-white text-[11px] cursor-pointer"
                    >
                      {iss.canAddToDict ? 'Ignorer' : 'Fermer'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Split Layout : Formulaire + Aperçu A4 en direct */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* FORMULAIRE */}
          <div
            className={`lg:col-span-6 space-y-4 ${
              mobileEditorPane === 'preview' ? 'hidden lg:block' : 'block'
            }`}
          >
            {/* Bandeau priorité Feuille de Délai */}
            {isLockedFd && (
              <div className="rounded-2xl border border-sky-300 bg-sky-50 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-sky-950">
                <div className="flex items-start gap-2">
                  <Lock className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">
                      Journée pilotée en priorité par la Feuille de Délai ({draftEntry.specialType})
                    </div>
                    <div className="text-sky-800 mt-0.5">
                      La qualification de cette journée est verrouillée depuis Project-Controler.
                    </div>
                  </div>
                </div>
                {allowProjectControler && onOpenProjectControlerDelay && (
                  <button
                    type="button"
                    onClick={() => onOpenProjectControlerDelay(activeProject.id)}
                    className="px-3 py-1.5 rounded-lg bg-[#0a5b9c] text-white font-semibold cursor-pointer"
                  >
                    Ouvrir Feuille de délai
                  </button>
                )}
              </div>
            )}

            {/* Reprise rapide depuis la veille */}
            {!isLockedFd && prevDayEntry && (
              <div className="rounded-2xl border border-[#0a5b9c]/30 bg-[#0a5b9c]/[0.06] p-3.5 space-y-2">
                <div className="text-xs font-extrabold text-[#0a5b9c]">
                  Reprise rapide depuis la veille (J. N° {prevDayEntry.journalNum} ·{' '}
                  {formatDateFrShort(prevDayEntry.date)})
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setDraftEntry((prev) =>
                        prev ? { ...prev, travaux: prevDayEntry.travaux } : prev
                      )
                    }
                    className="min-h-[38px] px-2.5 rounded-xl bg-white border border-[#0a5b9c]/30 hover:bg-[#0a5b9c] hover:text-white text-xs font-bold text-[#0a5b9c] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Activités veille
                  </button>
                  <button
                    type="button"
                    onClick={() => setDraftOuvriers(parseOuvriersFromEntry(prevDayEntry))}
                    className="min-h-[38px] px-2.5 rounded-xl bg-white border border-[#0a5b9c]/30 hover:bg-[#0a5b9c] hover:text-white text-xs font-bold text-[#0a5b9c] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Users className="w-3.5 h-3.5" />
                    Présences veille
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDraftEntry((prev) =>
                        prev ? { ...prev, materiel: prevDayEntry.materiel } : prev
                      )
                    }
                    className="min-h-[38px] px-2.5 rounded-xl bg-white border border-slate-200 hover:bg-[#0a5b9c] hover:text-white text-xs font-bold text-slate-700 flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Matériel veille
                  </button>
                </div>
              </div>
            )}

            {/* Horaires, Températures & Météo */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Journal N°</label>
                  <input
                    type="number"
                    value={draftEntry.journalNum}
                    onChange={(e) =>
                      setDraftEntry({
                        ...draftEntry,
                        journalNum: Number(e.target.value) || 1,
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Date</label>
                  <input
                    type="date"
                    disabled={isLockedFd}
                    value={draftEntry.date}
                    onChange={(e) => setDraftEntry({ ...draftEntry, date: e.target.value })}
                    className="w-full px-2 py-1.5 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">De</label>
                  <input
                    type="time"
                    value={draftEntry.horaireDebut}
                    onChange={(e) =>
                      setDraftEntry({ ...draftEntry, horaireDebut: e.target.value })
                    }
                    className="w-full px-2 py-1.5 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">À</label>
                  <input
                    type="time"
                    value={draftEntry.horaireFin}
                    onChange={(e) =>
                      setDraftEntry({ ...draftEntry, horaireFin: e.target.value })
                    }
                    className="w-full px-2 py-1.5 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">T° 8h00 (°C)</label>
                  <input
                    type="text"
                    value={draftEntry.tempMatin}
                    placeholder="Ex: 8°C"
                    onChange={(e) => setDraftEntry({ ...draftEntry, tempMatin: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">T° 16h15 (°C)</label>
                  <input
                    type="text"
                    value={draftEntry.tempApresMidi}
                    placeholder="Ex: 14°C"
                    onChange={(e) =>
                      setDraftEntry({ ...draftEntry, tempApresMidi: e.target.value })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block font-semibold text-slate-600 mb-1">Préposé surveillance</label>
                  <input
                    type="text"
                    value={draftEntry.prepose}
                    onChange={(e) => setDraftEntry({ ...draftEntry, prepose: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-600 mb-1.5">
                  État atmosphérique & Qualification
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {[...JDT_METEO_OPTIONS, ...JDT_NON_ACTIVITY_PHRASES].map((tag) => {
                    const current = draftEntry.etatAtmo || [];
                    const active = current.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        disabled={isLockedFd && JDT_NON_ACTIVITY_PHRASES.includes(tag as never)}
                        onClick={() => {
                          const nextAtmo = active
                            ? current.filter((x) => x !== tag)
                            : [...current, tag];
                          setDraftEntry({ ...draftEntry, etatAtmo: nextAtmo });
                        }}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#0a5b9c] border-[#0a5b9c] text-white'
                            : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
                <input
                  type="text"
                  value={draftEntry.meteo}
                  onChange={(e) => setDraftEntry({ ...draftEntry, meteo: e.target.value })}
                  placeholder="Précision météo libre (optionnel)..."
                  className="mt-2 w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                />
              </div>
            </div>

            {/* Section A : Ouvriers */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-slate-900">A. Ouvriers présents</h3>
                <button
                  type="button"
                  onClick={() =>
                    setDraftOuvriers((rows) => [
                      ...rows,
                      {
                        firme: activeMeta?.entrepriseNom || '',
                        metier: 'Terrassier / Poseur',
                        nbre: 2,
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0a5b9c]/10 text-[#0a5b9c] font-bold hover:bg-[#0a5b9c]/20 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Ajouter équipe
                </button>
              </div>
              <div className="space-y-1.5">
                {draftOuvriers.map((r, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                    <input
                      type="text"
                      value={r.firme}
                      placeholder="Firme"
                      onChange={(e) =>
                        setDraftOuvriers((rows) =>
                          rows.map((x, i) => (i === idx ? { ...x, firme: e.target.value } : x))
                        )
                      }
                      className="col-span-4 px-2 py-1.5 rounded border border-slate-200"
                    />
                    <input
                      type="text"
                      value={r.metier}
                      placeholder="Métiers"
                      onChange={(e) =>
                        setDraftOuvriers((rows) =>
                          rows.map((x, i) => (i === idx ? { ...x, metier: e.target.value } : x))
                        )
                      }
                      className="col-span-5 px-2 py-1.5 rounded border border-slate-200"
                    />
                    <input
                      type="number"
                      min={0}
                      value={r.nbre}
                      onChange={(e) =>
                        setDraftOuvriers((rows) =>
                          rows.map((x, i) =>
                            i === idx ? { ...x, nbre: Number(e.target.value) || 0 } : x
                          )
                        )
                      }
                      className="col-span-2 px-2 py-1.5 rounded border border-slate-200 font-mono text-center"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setDraftOuvriers((rows) => rows.filter((_, i) => i !== idx))
                      }
                      className="col-span-1 p-1 text-slate-400 hover:text-rose-600 flex justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
                {draftOuvriers.length === 0 && (
                  <p className="text-slate-400 italic">Aucune équipe saisie.</p>
                )}
              </div>
            </div>

            {/* Section B : Travaux exécutés + Bordereau Autocomplete */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-bold text-slate-900">B. Travaux exécutés</h3>
                {projectPostes.length > 0 && !isLockedFd && (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={bordereauPickerQuery}
                      onChange={(e) => setBordereauPickerQuery(e.target.value)}
                      placeholder="Poste 3P à insérer..."
                      className="px-2 py-1 rounded border border-slate-200 text-[11px] w-36"
                    />
                    <select
                      value=""
                      onChange={(e) => {
                        const line = projectPostes.find((l) => l.poste === e.target.value);
                        if (!line) return;
                        const snippet = `[${line.poste}] ${line.libelle}`;
                        setDraftEntry((prev) =>
                          prev
                            ? {
                                ...prev,
                                travaux: prev.travaux ? `${prev.travaux}\n${snippet}` : snippet,
                              }
                            : prev
                        );
                      }}
                      className="px-2 py-1 rounded border border-sky-200 bg-sky-50 text-sky-900 text-[11px] max-w-[180px]"
                    >
                      <option value="">+ Insérer poste bordereau</option>
                      {filteredPostes.slice(0, 40).map((p) => (
                        <option key={p.id} value={p.poste}>
                          {p.poste} — {p.libelle.slice(0, 40)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
              <textarea
                rows={5}
                disabled={isLockedFd}
                value={draftEntry.travaux}
                onChange={(e) => setDraftEntry({ ...draftEntry, travaux: e.target.value })}
                placeholder="Détail des travaux exécutés (1 ligne par ligne A4)..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-sans leading-relaxed"
              />
            </div>

            {/* Sections C, E, F, H, J, K */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  C. Matériel en service
                </label>
                <textarea
                  rows={3}
                  value={draftEntry.materiel}
                  onChange={(e) => setDraftEntry({ ...draftEntry, materiel: e.target.value })}
                  placeholder="Ex: 1 Pelle 20T&#10;1 Dumper"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  E. Matériaux entrés ce jour
                </label>
                <textarea
                  rows={3}
                  value={draftEntry.materiaux}
                  onChange={(e) => setDraftEntry({ ...draftEntry, materiaux: e.target.value })}
                  placeholder="Ex: Tuyaux DN300, empierrement 0/32..."
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-800 mb-1">F. Essais sur chantier</label>
                <textarea
                  rows={2}
                  value={draftEntry.essais}
                  onChange={(e) => setDraftEntry({ ...draftEntry, essais: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  H. Événements imprévus
                </label>
                <textarea
                  rows={2}
                  value={draftEntry.evenements}
                  onChange={(e) => setDraftEntry({ ...draftEntry, evenements: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-800 mb-1">J. Décisions prises</label>
                <textarea
                  rows={2}
                  value={draftEntry.decisions}
                  onChange={(e) => setDraftEntry({ ...draftEntry, decisions: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-800 mb-1">K. Visite divers</label>
                <textarea
                  rows={2}
                  value={draftEntry.visites}
                  onChange={(e) => setDraftEntry({ ...draftEntry, visites: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-800 mb-1">
                  Délégué entrepreneur (mention ou nom)
                </label>
                <input
                  type="text"
                  value={draftEntry.sigEntrepreneur}
                  onChange={(e) =>
                    setDraftEntry({ ...draftEntry, sigEntrepreneur: e.target.value })
                  }
                  placeholder="Nom du délégué entrepreneur..."
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                />
              </div>
            </div>
          </div>

          {/* APERÇU A4 EN DIRECT */}
          <div
            className={`lg:col-span-6 ${
              mobileEditorPane === 'form' ? 'hidden lg:block' : 'block'
            }`}
          >
            <div className="bg-slate-200/80 rounded-2xl border border-slate-300 p-3 overflow-x-auto flex justify-center">
              <div className="origin-top scale-[0.72] xl:scale-[0.82] -mb-[220px] xl:-mb-[160px] shadow-xl">
                <JdtA4Sheet
                  project={activeProject}
                  meta={activeMeta}
                  entry={previewEntry}
                  controllerName={controllerName}
                />
              </div>
            </div>
          </div>
        </div>
        <JdtEidCertificationModal
          open={Boolean(eidCertEntries && eidCertEntries.length > 0)}
          entries={eidCertEntries || []}
          project={activeProject}
          meta={activeMeta}
          controllerName={controllerName}
          onClose={() => setEidCertEntries(null)}
          onApplyEidCertification={handleApplyEidCertification}
        />
      </div>
    );
  }

  // =========================================================================
  // RENDER: SUIVI D'UN CHANTIER (3 ONGLETS : CALENDRIER ANNUEL, PRÊTS À SIGNER, SEMAINES & PDF)
  // =========================================================================
  if (viewMode === 'project' && activeProject) {
    const projEntries = jdtEntries
      .filter((j) => j.projectId === activeProject.id)
      .sort((a, b) => a.date.localeCompare(b.date) || a.journalNum - b.journalNum);
    const entryByDate = new Map<string, JdtEntry>();
    const rangeEntryByDate = new Map<string, JdtEntry>();
    projEntries.forEach((j) => {
      entryByDate.set(j.date, j);
      if (j.periodStart && j.periodEnd && j.periodEnd > j.periodStart) {
        let cur = j.periodStart;
        let guard = 0;
        while (cur <= j.periodEnd && guard < 180) {
          if (!rangeEntryByDate.has(cur)) rangeEntryByDate.set(cur, j);
          cur = addDaysIsoLocal(cur, 1);
          guard += 1;
        }
      }
    });

    const delaySummary = computeProjectDelaySummary(
      activeProject,
      activeMeta,
      pcDelayEvents.filter((d) => d.projectId === activeProject.id)
    );

    const readyToSign = projEntries.filter(
      (j) => j.status === 'completed' && !j.signedControleurHash && !j.signedControleurEidVerified
    );
    const internalStampedOnly = projEntries.filter(
      (j) => !j.signedControleurEidVerified && (j.status === 'signed' || Boolean(j.signedControleurHash))
    );

    // Group by ISO week descending
    const weeksMap = new Map<string, { label: string; entries: JdtEntry[] }>();
    [...projEntries].reverse().forEach((j) => {
      const wk = getIsoWeekKey(j.date);
      const bucket = weeksMap.get(wk.key) || { label: wk.label, entries: [] };
      bucket.entries.push(j);
      weeksMap.set(wk.key, bucket);
    });
    const weeksList = Array.from(weeksMap.entries());

    const handleBatchSign = async () => {
      const toSign = readyToSign.filter((e) => selectedSignIds.has(e.id));
      if (toSign.length === 0) return;
      setJdtError(null);
      setSigningBatch(true);
      try {
        for (const e of toSign) {
          await signEntryControleur(e);
        }
        setSelectedSignIds(new Set());
      } catch (err) {
        setJdtError(
          err instanceof Error
            ? `Erreur lors de la signature groupée : ${err.message}`
            : 'Erreur lors de la signature groupée.'
        );
      } finally {
        setSigningBatch(false);
      }
    };

    const osDateRaw = (activeMeta?.osDate || activeProject.startDate || '').trim();
    const osMonthKey = /^\d{4}-\d{2}/.test(osDateRaw) ? osDateRaw.slice(0, 7) : '';
    const closedDateRaw = (activeMeta?.closedAt || '').trim();
    const todayMonthKey = today.slice(0, 7);
    const maxEntryMonthKey = projEntries.reduce(
      (acc, j) => (j.date && j.date.slice(0, 7) > acc ? j.date.slice(0, 7) : acc),
      ''
    );
    const maxMonthKey = [
      todayMonthKey,
      /^\d{4}-\d{2}/.test(closedDateRaw) ? closedDateRaw.slice(0, 7) : '',
      maxEntryMonthKey,
      osMonthKey,
    ]
      .filter(Boolean)
      .sort()
      .pop() || todayMonthKey;

    const minMonthKey = osMonthKey || `${today.slice(0, 4)}-01`;
    const allCalendarMonthsDesc: Array<{ key: string; year: number; monthIndex: number }> = [];
    {
      const [maxY, maxM] = maxMonthKey.split('-').map(Number);
      const [minY, minM] = minMonthKey.split('-').map(Number);
      let curY = maxY;
      let curM = maxM;
      let guard = 0;
      while ((curY > minY || (curY === minY && curM >= minM)) && guard < 120) {
        guard += 1;
        allCalendarMonthsDesc.push({
          key: `${curY}-${String(curM).padStart(2, '0')}`,
          year: curY,
          monthIndex: curM - 1,
        });
        curM -= 1;
        if (curM < 1) {
          curM = 12;
          curY -= 1;
        }
      }
      if (allCalendarMonthsDesc.length === 0) {
        allCalendarMonthsDesc.push({
          key: todayMonthKey,
          year: Number(todayMonthKey.slice(0, 4)),
          monthIndex: Number(todayMonthKey.slice(5, 7)) - 1,
        });
      }
    }
    const availableYearsDesc = Array.from(
      new Set(allCalendarMonthsDesc.map((m) => String(m.year)))
    );
    const displayedMonthsDesc =
      calYearFilter !== 'all' && availableYearsDesc.includes(calYearFilter)
        ? allCalendarMonthsDesc.filter((m) => String(m.year) === calYearFilter)
        : allCalendarMonthsDesc;

    return (
      <div className="space-y-4">
        {printPortal}
        {jdtError && (
          <div className="no-print rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-900 flex items-center justify-between gap-2">
            <span>{jdtError}</span>
            <button
              type="button"
              onClick={() => setJdtError(null)}
              className="p-1 text-rose-700 hover:text-rose-950 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        {/* Header chantier */}
        <div className="no-print bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                setActiveEntryId(null);
                onChangeViewMode('cards');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Mes JDT
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span
                  className="px-2 py-0.5 rounded text-[11px] font-bold text-white"
                  style={{ backgroundColor: activeProject.color }}
                >
                  {activeProject.code}
                </span>
                <h1 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">
                  {getChantierDisplayName(activeProject, activeMeta)}
                </h1>
              </div>
              <p className="text-xs text-slate-500 truncate">
                {activeMeta?.entrepriseNom || activeProject.commune} · {projEntries.length} page(s) JDT
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={jdtJsonImportRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) {
                  void handleImportJdtJsonFile(file, activeProject);
                }
              }}
            />
            <button
              type="button"
              disabled={jdtImportBusy}
              onClick={() => jdtJsonImportRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              <Upload className="w-3.5 h-3.5" />
              Importer JDT (.json)
            </button>
            {allowProjectControler && onOpenProjectControlerDelay && (
              <button
                type="button"
                onClick={() => onOpenProjectControlerDelay(activeProject.id)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-900 text-xs font-bold cursor-pointer"
              >
                <FolderKanban className="w-3.5 h-3.5" />
                Gestion / Feuille de délai
              </button>
            )}
            <button
              type="button"
              onClick={() => void openOrCreateJournalForDate(activeProject, today)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0a5b9c] hover:bg-[#063f6e] text-white text-xs font-bold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Page d&apos;aujourd&apos;hui
            </button>
          </div>
        </div>

        {jdtImportFeedback && (
          <div className="no-print px-3.5 py-2 rounded-xl border border-sky-200 bg-sky-50 text-sky-900 text-xs font-semibold">
            {jdtImportFeedback}
          </div>
        )}

        {/* 3 Onglets */}
        <div className="no-print grid grid-cols-3 gap-1.5 bg-white p-1.5 rounded-2xl border border-slate-200">
          <button
            type="button"
            onClick={() => setProjectSubTab('calendar')}
            className={`min-h-[42px] px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
              projectSubTab === 'calendar'
                ? 'bg-[#0a5b9c] text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <CalendarDays className="w-4 h-4 shrink-0" />
            <span className="truncate">Calendrier annuel</span>
          </button>

          <button
            type="button"
            onClick={() => setProjectSubTab('sign_queue')}
            className={`min-h-[42px] px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
              projectSubTab === 'sign_queue'
                ? 'bg-[#0a5b9c] text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <FileSignature className="w-4 h-4 shrink-0" />
            <span className="truncate">Prêts à signer</span>
            {readyToSign.length > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-md text-[11px] font-black tabular-nums ${
                  projectSubTab === 'sign_queue'
                    ? 'bg-white text-[#0a5b9c]'
                    : 'bg-amber-100 text-amber-900'
                }`}
              >
                {readyToSign.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setProjectSubTab('weeks')}
            className={`min-h-[42px] px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
              projectSubTab === 'weeks'
                ? 'bg-[#0a5b9c] text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Printer className="w-4 h-4 shrink-0" />
            <span className="truncate">Semaines & PDF ({projEntries.length})</span>
          </button>
        </div>

        {/* ONGLET 1 : CALENDRIER ANNUEL */}
        {projectSubTab === 'calendar' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4">
            <div className="space-y-3 pb-3 border-b border-slate-100">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-xs font-bold text-slate-800">
                    Calendrier annuel du chantier
                  </span>
                  {osMonthKey && (
                    <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                      Depuis OS : {formatDateFrShort(osDateRaw)}
                    </span>
                  )}
                </div>

                <select
                  value={
                    calYearFilter !== 'all' && availableYearsDesc.includes(calYearFilter)
                      ? calYearFilter
                      : 'all'
                  }
                  onChange={(e) => setCalYearFilter(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-800 cursor-pointer shrink-0 tabular-nums"
                >
                  <option value="all">
                    Toutes les années ({displayedMonthsDesc.length} mois)
                  </option>
                  {availableYearsDesc.map((y) => (
                    <option key={y} value={y}>
                      Année {y}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] font-medium text-slate-700">
                <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span className="w-5 h-5 rounded-md border border-slate-200 bg-white flex items-center justify-center shrink-0">
                    <span className="w-2 h-2 rounded-full bg-red-500" />
                  </span>
                  <span>Passé non rempli</span>
                </div>
                <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span className="w-5 h-5 rounded-md border border-slate-200 bg-white flex items-center justify-center shrink-0">
                    <span className="w-2 h-2 rounded-full bg-orange-500" />
                  </span>
                  <span>Passé rempli (en cours)</span>
                </div>
                <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span className="w-5 h-5 rounded-md border border-slate-200 bg-white ring-2 ring-yellow-400 flex items-center justify-center shrink-0">
                    <span className="w-2 h-2 rounded-full bg-yellow-400 ring-1 ring-amber-600/60" />
                  </span>
                  <span>Aujourd&apos;hui</span>
                </div>
                <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span className="w-5 h-5 rounded-md border border-slate-200 bg-white flex items-center justify-center shrink-0">
                    <span className="w-2 h-2 rounded-full bg-emerald-600" />
                  </span>
                  <span>Terminé (prêt à signer)</span>
                </div>
                <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span className="w-5 h-5 rounded-md border border-emerald-300 bg-emerald-100/90 flex items-center justify-center shrink-0">
                    <span className="w-2 h-2 rounded-full bg-emerald-600" />
                  </span>
                  <span>Signé / Certifié eID</span>
                </div>
                <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span className="w-5 h-5 rounded-md border border-emerald-500 bg-emerald-300/85 flex items-center justify-center shrink-0">
                    <span className="w-2 h-2 rounded-full bg-emerald-600" />
                  </span>
                  <span>Signé 2 côtés</span>
                </div>
                <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span className="w-5 h-5 rounded-md border border-amber-300 bg-amber-50/80 hatch-standby flex items-center justify-center shrink-0">
                    <span className="text-[8px] font-black text-amber-800 leading-none">S</span>
                  </span>
                  <span>Staté</span>
                </div>
                <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span className="w-5 h-5 rounded-md border border-pink-400 bg-pink-50/85 hatch-jc flex items-center justify-center shrink-0">
                    <span className="text-[8px] font-black text-pink-800 leading-none">C</span>
                  </span>
                  <span>Congé entr.</span>
                </div>
                <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span className="w-5 h-5 rounded-md border border-cyan-400 bg-cyan-50/85 hatch-intemperie flex items-center justify-center shrink-0">
                    <span className="text-[8px] font-black text-cyan-800 leading-none">I</span>
                  </span>
                  <span>Intempérie</span>
                </div>
                <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span className="w-5 h-5 rounded-md border border-purple-300 bg-purple-50/80 hatch-jf flex items-center justify-center shrink-0">
                    <span className="text-[8px] font-black text-purple-800 leading-none">JF</span>
                  </span>
                  <span>Férié wallon</span>
                </div>
                <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span className="w-5 h-5 rounded-md border border-slate-200 bg-slate-100/90 shrink-0" />
                  <span>Sam / Dim (clic manuel)</span>
                </div>
                <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span className="w-5 h-5 rounded-md border border-slate-200 bg-white ring-2 ring-[#0a5b9c] ring-offset-1 shrink-0" />
                  <span>Début (OS)</span>
                </div>
                {closedDateRaw && (
                  <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <span className="w-5 h-5 rounded-md border border-slate-200 bg-white ring-2 ring-rose-500 ring-offset-1 shrink-0" />
                    <span>Clôture</span>
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {displayedMonthsDesc.map(({ key: ymKey, year: mYear, monthIndex: mIdx }) => {
                const mName = JDT_MONTH_NAMES_FR[mIdx];
                const first = new Date(mYear, mIdx, 1);
                const daysInMonth = new Date(mYear, mIdx + 1, 0).getDate();
                const blanks = (first.getDay() + 6) % 7;
                const osDate = osDateRaw;
                const closedDate = closedDateRaw;
                const entNom = activeMeta?.entrepriseNom || '';
                const calStatus = activeMeta?.jdtStatus || 'active';

                return (
                  <div
                    key={ymKey}
                    className="rounded-xl border border-slate-200 bg-slate-50/50 p-2.5"
                  >
                    <div className="text-xs font-bold text-slate-800 text-center mb-1.5">
                      {mName} {mYear}
                    </div>
                    <div className="grid grid-cols-7 gap-1 text-[10px] text-center font-bold text-slate-400 mb-1">
                      {JDT_WEEKDAYS_SHORT.map((d, di) => (
                        <span key={di}>{d}</span>
                      ))}
                    </div>
                    <div className="grid grid-cols-7 gap-1">
                      {Array.from({ length: blanks }).map((_, bi) => (
                        <div key={`b-${bi}`} className="min-h-[38px]" />
                      ))}
                      {Array.from({ length: daysInMonth }, (_, di) => {
                        const dNum = di + 1;
                        const iso = `${mYear}-${String(mIdx + 1).padStart(2, '0')}-${String(
                          dNum
                        ).padStart(2, '0')}`;
                        const isWe = isWeekendIso(iso);
                        const exactEntry = entryByDate.get(iso) || null;
                        const rangeEntry = rangeEntryByDate.get(iso) || null;
                        const entry = exactEntry || rangeEntry;

                        const beforeOs = Boolean(osDate && iso < osDate);
                        const afterClose = Boolean(closedDate && iso > closedDate);
                        const outOfBounds = beforeOs || afterClose;

                        const fdTarget = delaySummary.priorityJdtDesired.get(iso);
                        const walloonHol = isBelgianOrWalloonHolidayIso(iso);
                        const sbPeriod = isDateInStandbyPeriods(iso, activeMeta?.standbyPeriods);

                        const fdSpecial = fdTarget
                          ? fdTarget.specialType === 'statage'
                            ? 'standby'
                            : fdTarget.specialType === 'conge'
                            ? 'jc'
                            : fdTarget.specialType === 'intemperie'
                            ? 'intemperie'
                            : 'jf'
                          : null;
                        const entrySpecial = resolveEntrySpecialKind(entry);
                        const sbSpecial = sbPeriod
                          ? sbPeriod.kind === 'jc'
                            ? 'jc'
                            : 'standby'
                          : null;

                        const specialKind = exactEntry
                          ? entrySpecial || fdSpecial
                          : entrySpecial ||
                            fdSpecial ||
                            sbSpecial ||
                            (walloonHol && !isWe && !outOfBounds ? 'jf' : null);

                        const isSignedRedacteur = Boolean(
                          entry && (entry.status === 'signed' || entry.signedControleurHash)
                        );
                        const isSignedTwoSides = Boolean(
                          isSignedRedacteur && entry?.sigEntrepreneur?.trim()
                        );

                        let bgCls =
                          outOfBounds && !entry
                            ? 'bg-slate-100/60 text-slate-400 border-slate-200/60 opacity-40'
                            : isWe
                            ? 'bg-slate-100/90 text-slate-500 border-slate-200/80'
                            : 'bg-white text-slate-900 border-slate-200 hover:border-[#0a5b9c]';

                        if (isSignedTwoSides) {
                          bgCls = 'bg-emerald-300/85 text-emerald-950 border-emerald-500';
                        } else if (isSignedRedacteur) {
                          bgCls = 'bg-emerald-100/90 text-emerald-950 border-emerald-300';
                        } else if (specialKind === 'standby') {
                          bgCls = 'bg-amber-50/80 text-amber-950 border-amber-300';
                        } else if (specialKind === 'jc') {
                          bgCls = 'bg-pink-50/85 text-pink-950 border-pink-400';
                        } else if (specialKind === 'intemperie') {
                          bgCls = 'bg-cyan-50/85 text-cyan-950 border-cyan-400';
                        } else if (specialKind === 'jf') {
                          bgCls = 'bg-purple-50/80 text-purple-950 border-purple-300';
                        }

                        const hatchCls =
                          specialKind === 'standby'
                            ? 'hatch-standby'
                            : specialKind === 'jc'
                            ? 'hatch-jc'
                            : specialKind === 'intemperie'
                            ? 'hatch-intemperie'
                            : specialKind === 'jf'
                            ? 'hatch-jf'
                            : '';

                        let dotKind: 'red' | 'orange' | 'yellow' | 'green' | null = null;
                        let statusNote = '';
                        if (entry) {
                          if (entry.status === 'completed' || entry.status === 'signed') {
                            dotKind = 'green';
                            statusNote = isSignedTwoSides
                              ? entry.signedControleurEidVerified
                                ? 'Terminé · Certifié eID (2 côtés)'
                                : 'Terminé · Cacheté 2 côtés'
                              : isSignedRedacteur
                              ? entry.signedControleurEidVerified
                                ? 'Terminé · Certifié eID'
                                : 'Terminé · Cachet SHA-256'
                              : 'Terminé · Prêt à signer';
                          } else if (iso === today) {
                            dotKind = 'yellow';
                            statusNote = "Aujourd'hui · En cours de rédaction";
                          } else if (iso < today) {
                            if (hasJdtEntryContent(entry, entNom)) {
                              dotKind = 'orange';
                              statusNote = 'Jour passé · Rempli (à terminer)';
                            } else {
                              dotKind = 'red';
                              statusNote = 'Jour passé · Page non encore remplie';
                            }
                          } else {
                            dotKind = 'yellow';
                            statusNote = 'Page préparée en cours';
                          }
                        } else if (
                          !isWe &&
                          !specialKind &&
                          !outOfBounds &&
                          osDate &&
                          iso <= today &&
                          calStatus === 'active'
                        ) {
                          if (iso === today) {
                            dotKind = 'yellow';
                            statusNote = "Aujourd'hui · À créer / traiter";
                          } else {
                            dotKind = 'red';
                            statusNote = 'Jour passé · À remplir';
                          }
                        }

                        const dotCls =
                          dotKind === 'red'
                            ? 'bg-red-500'
                            : dotKind === 'orange'
                            ? 'bg-orange-500'
                            : dotKind === 'yellow'
                            ? 'bg-yellow-400 ring-1 ring-amber-600/60'
                            : dotKind === 'green'
                            ? 'bg-emerald-600'
                            : '';

                        const isOsDay = Boolean(osDate && osDate === iso);
                        const isCloseDay = Boolean(closedDate && closedDate === iso);
                        const isTodayCell = iso === today;

                        const titleParts = [formatDateFrShort(iso)];
                        if (isOsDay) titleParts.push('Ordre de commencer');
                        if (isCloseDay) titleParts.push('Clôture du chantier');
                        if (specialKind === 'jf' && walloonHol) titleParts.push(`JF : ${walloonHol}`);
                        if (specialKind === 'standby') titleParts.push('Staté');
                        if (specialKind === 'jc') titleParts.push('Congé Entr. (C)');
                        if (specialKind === 'intemperie') titleParts.push('Intempérie');
                        if (entry) titleParts.push(`JDT N° ${entry.journalNum}`);
                        if (statusNote) titleParts.push(statusNote);

                        return (
                          <button
                            key={iso}
                            type="button"
                            onClick={() => void openOrCreateJournalForDate(activeProject, iso)}
                            title={titleParts.join(' · ')}
                            className={`relative min-h-[38px] py-1 px-0.5 rounded-lg border flex flex-col items-center justify-between cursor-pointer transition-all select-none ${bgCls} ${hatchCls} ${
                              isOsDay
                                ? 'ring-2 ring-[#0a5b9c] ring-offset-1'
                                : isCloseDay
                                ? 'ring-2 ring-rose-500 ring-offset-1'
                                : isTodayCell && !outOfBounds
                                ? 'ring-2 ring-yellow-400'
                                : ''
                            }`}
                          >
                            <span
                              className={`text-[11px] font-mono leading-none tabular-nums ${
                                isOsDay || isCloseDay || isTodayCell ? 'font-black' : 'font-semibold'
                              }`}
                            >
                              {dNum}
                            </span>
                            <div className="flex items-center justify-center gap-0.5 min-h-[10px]">
                              {specialKind === 'jf' && (
                                <span className="text-[8px] font-black text-purple-800 leading-none">
                                  JF
                                </span>
                              )}
                              {specialKind === 'jc' && (
                                <span className="text-[8px] font-black text-pink-800 leading-none">
                                  C
                                </span>
                              )}
                              {specialKind === 'intemperie' && (
                                <span className="text-[8px] font-black text-cyan-800 leading-none">
                                  I
                                </span>
                              )}
                              {specialKind === 'standby' && (
                                <span className="text-[8px] font-black text-amber-800 leading-none">
                                  S
                                </span>
                              )}
                              {dotKind && (
                                <span className={`w-2 h-2 rounded-full shrink-0 ${dotCls}`} />
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ONGLET 2 : PRÊTS À SIGNER */}
        {projectSubTab === 'sign_queue' && (
          <div className="space-y-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                    <ShieldCheck className="w-5 h-5 text-[#0a5b9c]" />
                    À certifier eID ({readyToSign.length})
                  </h2>
                </div>
                {readyToSign.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedSignIds(
                          selectedSignIds.size === readyToSign.length
                            ? new Set()
                            : new Set(readyToSign.map((x) => x.id))
                        )
                      }
                      className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      {selectedSignIds.size === readyToSign.length
                        ? 'Tout désélectionner'
                        : 'Tout sélectionner'}
                    </button>
                    <button
                      type="button"
                      disabled={selectedSignIds.size === 0 || signingBatch}
                      onClick={() =>
                        void openEidCertModalForEntries(
                          readyToSign.filter((e) => selectedSignIds.has(e.id))
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0a5b9c] hover:bg-[#063f6e] text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      Certifier eID la sélection ({selectedSignIds.size})
                    </button>
                    <button
                      type="button"
                      disabled={selectedSignIds.size === 0 || signingBatch}
                      onClick={() => void handleBatchSign()}
                      title="Apposer un cachet interne applicatif SHA-256 (non eID)"
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold disabled:opacity-40 cursor-pointer"
                    >
                      <FileSignature className="w-3.5 h-3.5" />
                      Cachet SHA-256 ({selectedSignIds.size})
                    </button>
                  </div>
                )}
              </div>

              {readyToSign.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">
                  Aucune fiche validée en attente de signature.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                  {readyToSign.map((j) => {
                    const checked = selectedSignIds.has(j.id);
                    return (
                      <div
                        key={j.id}
                        className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 bg-white hover:bg-slate-50"
                      >
                        <label className="flex items-center gap-3 cursor-pointer min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              const next = new Set(selectedSignIds);
                              if (next.has(j.id)) next.delete(j.id);
                              else next.add(j.id);
                              setSelectedSignIds(next);
                            }}
                          />
                          <span className="px-2 py-0.5 rounded bg-slate-100 font-mono text-xs font-bold text-slate-800 shrink-0">
                            J. N° {j.journalNum}
                          </span>
                          <span className="text-xs font-bold text-slate-900 shrink-0">
                            {formatJdtEntryLabel(j)}
                          </span>
                          <span className="text-xs text-slate-500 truncate">
                            {j.travaux.split('\n')[0] || j.meteo || '—'}
                          </span>
                        </label>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={signingId === j.id || signingBatch}
                            onClick={() => void openEidCertModalForEntries([j])}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0a5b9c] hover:bg-[#063f6e] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            Certifier eID
                          </button>
                          <button
                            type="button"
                            disabled={signingId === j.id || signingBatch}
                            onClick={() => void signEntryControleur(j)}
                            title="Cachet interne SHA-256 uniquement"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer disabled:opacity-50"
                          >
                            {signingId === j.id ? 'Cachet…' : 'SHA-256'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveEntryId(j.id)}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            Consulter
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {internalStampedOnly.length > 0 && (
              <div className="bg-white rounded-2xl border border-amber-200 p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                      <Lock className="w-4 h-4 text-amber-600" />
                      Cachet interne uniquement ({internalStampedOnly.length})
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => void openEidCertModalForEntries(internalStampedOnly)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0a5b9c] hover:bg-[#063f6e] text-white text-xs font-bold cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    Certifier ce lot par eID ({internalStampedOnly.length})
                  </button>
                </div>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {internalStampedOnly.map((j) => (
                    <div
                      key={j.id}
                      className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs bg-amber-50/30"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="font-mono font-bold text-[#0a5b9c]">
                          J.{j.journalNum}
                        </span>
                        <span className="font-semibold text-slate-900">
                          {formatJdtEntryLabel(j)}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[10px] font-bold">
                          Cachet SHA-256 seul
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void openEidCertModalForEntries([j])}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0a5b9c] hover:bg-[#063f6e] text-white text-xs font-bold cursor-pointer"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Certifier eID
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ONGLET 3 : SEMAINES & PDF */}
        {projectSubTab === 'weeks' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-extrabold text-slate-900">
                Archives hebdomadaires & Impressions A4 ({projEntries.length} pages)
              </h2>
              {projEntries.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void openEidCertModalForEntries(projEntries)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#0a5b9c]/35 bg-white hover:bg-[#0a5b9c]/5 text-[#0a5b9c] text-xs font-bold cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    Exporter eID (semaines / lot)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      launchJdtPrint(
                        projEntries.map((entry) => ({
                          entry,
                          project: activeProject,
                          meta: activeMeta,
                        }))
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0a5b9c] hover:bg-[#063f6e] text-white text-xs font-bold cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    Tout imprimer ({projEntries.length} p.)
                  </button>
                </div>
              )}
            </div>

            {weeksList.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center">
                Aucune page de journal créée pour ce chantier.
              </p>
            ) : (
              <div className="space-y-3">
                {weeksList.map(([wkKey, bucket]) => {
                  const isOpen = expandedWeeks[wkKey] ?? true;
                  return (
                    <div
                      key={wkKey}
                      className="rounded-xl border border-slate-200 overflow-hidden"
                    >
                      <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedWeeks((prev) => ({ ...prev, [wkKey]: !isOpen }))
                          }
                          className="text-xs font-extrabold text-slate-900 cursor-pointer"
                        >
                          {bucket.label} ({bucket.entries.length} JDT)
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            launchJdtPrint(
                              [...bucket.entries]
                                .sort((a, b) => a.date.localeCompare(b.date))
                                .map((entry) => ({
                                  entry,
                                  project: activeProject,
                                  meta: activeMeta,
                                }))
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0a5b9c] text-white text-[11px] font-bold cursor-pointer"
                        >
                          <Printer className="w-3 h-3" />
                          Imprimer la semaine
                        </button>
                      </div>
                      {isOpen && (
                        <div className="divide-y divide-slate-100">
                          {bucket.entries.map((j) => (
                            <div
                              key={j.id}
                              className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs hover:bg-slate-50"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="font-mono font-bold text-[#0a5b9c]">
                                  J.{j.journalNum}
                                </span>
                                <span className="font-semibold text-slate-900">
                                  {formatJdtEntryLabel(j)}
                                </span>
                                  {j.signedControleurEidVerified ? (
                                    <span
                                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold"
                                      title={`Certifié eID (${j.signedControleurCertIssuer || 'Citizen CA'})`}
                                    >
                                      <ShieldCheck className="w-3 h-3" />
                                      Certifié eID
                                    </span>
                                  ) : j.status === 'signed' || j.signedControleurHash ? (
                                    <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[10px] font-bold">
                                      Cachet SHA-256
                                    </span>
                                  ) : j.status === 'completed' ? (
                                    <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[10px] font-bold">
                                      Prêt à signer
                                    </span>
                                  ) : (
                                    <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                                      Brouillon
                                    </span>
                                  )}
                                  {(() => {
                                    const sp = resolveEntrySpecialKind(j);
                                    if (!sp) return null;
                                    return (
                                      <span
                                        className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${
                                          sp === 'intemperie'
                                            ? 'bg-cyan-50 border-cyan-400 text-cyan-900'
                                            : sp === 'jc'
                                            ? 'bg-pink-50 border-pink-400 text-pink-900'
                                            : sp === 'standby'
                                            ? 'bg-amber-50 border-amber-300 text-amber-900'
                                            : 'bg-purple-50 border-purple-300 text-purple-900'
                                        }`}
                                      >
                                        {sp === 'intemperie'
                                          ? 'Intempérie'
                                          : sp === 'jc'
                                          ? 'Congé C'
                                          : sp === 'standby'
                                          ? 'Staté'
                                          : 'JF wallon'}
                                      </span>
                                    );
                                  })()}
                                <span className="text-slate-500 truncate max-w-[300px]">
                                  {j.travaux.split('\n')[0] || '—'}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setActiveEntryId(j.id)}
                                  className="px-2.5 py-1 rounded-lg border border-slate-200 font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                                >
                                  Ouvrir
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    launchJdtPrint([
                                      { entry: j, project: activeProject, meta: activeMeta },
                                    ])
                                  }
                                  className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                                  title="Imprimer cette page A4"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
        <JdtEidCertificationModal
          open={Boolean(eidCertEntries && eidCertEntries.length > 0)}
          entries={eidCertEntries || []}
          project={activeProject}
          meta={activeMeta}
          controllerName={controllerName}
          onClose={() => setEidCertEntries(null)}
          onApplyEidCertification={handleApplyEidCertification}
        />
      </div>
    );
  }

  // =========================================================================
  // RENDER: TABLEAU DE SUIVI DES JDT (VUE CARTES GLOBALE FIDÈLE À MES JDT)
  // =========================================================================
  return (
    <div className="space-y-4">
      {printPortal}

      {/* Header Tableau de suivi des JDT */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
            Suivi des JDT
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5 tabular-nums">
            {projects.length} dossier(s)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            ref={jsonImportRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                const files = Array.from(e.target.files);
                e.target.value = '';
                void onImportProjectControlerFile(files);
              }
            }}
          />
          <button
            type="button"
            onClick={() => jsonImportRef.current?.click()}
            className="min-h-[42px] px-3.5 rounded-xl border border-[#0a5b9c]/35 bg-white hover:bg-[#0a5b9c]/5 text-[#0a5b9c] font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
          >
            <Upload className="w-4 h-4 shrink-0" />
            <span>Importer Project-Controler</span>
          </button>
          {onOpenConductorAccess && (
            <button
              type="button"
              onClick={() => onOpenConductorAccess()}
              className="min-h-[42px] px-3.5 rounded-xl border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-800 font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Accès conducteur</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => openEditProjectModal()}
            className="min-h-[42px] px-4 rounded-xl bg-[#0a5b9c] hover:bg-[#063f6e] text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-xs cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            Nouveau chantier
          </button>
        </div>
      </div>

      {/* 5 KPI Tiles Tableau de bord Mes JDT */}
      {projects.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2">
          <button
            type="button"
            onClick={() => {
              setDashboardTab('open');
              setOpenFilter('all');
            }}
            className="rounded-xl border border-slate-200 bg-white hover:border-slate-300 px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer"
          >
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500 truncate">
              JDT ouverts
            </span>
            <span className="text-lg font-extrabold text-slate-900 tabular-nums shrink-0">
              {dashboardData.openCount}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setDashboardTab('open');
              setOpenFilter('done');
            }}
            className="rounded-xl border border-emerald-200 bg-emerald-50/70 hover:border-emerald-300 px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer"
          >
            <span className="text-[11px] font-bold uppercase tracking-wide text-emerald-700 truncate">
              Validés aujourd&apos;hui
            </span>
            <span className="text-lg font-extrabold text-emerald-800 tabular-nums shrink-0">
              {dashboardData.validTodayCount}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setDashboardTab('open');
              setOpenFilter('todo');
            }}
            className="rounded-xl border border-amber-200 bg-amber-50/70 hover:border-amber-300 px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer"
          >
            <span className="text-[11px] font-bold uppercase tracking-wide text-amber-800 truncate">
              Jours à valider
            </span>
            <span className="text-lg font-extrabold text-amber-900 tabular-nums shrink-0">
              {dashboardData.toValidateTotal}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setDashboardTab('open');
              setOpenFilter('ready');
            }}
            className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors ${
              openFilter === 'ready' && dashboardTab === 'open'
                ? 'border-[#0a5b9c] bg-[#0a5b9c] text-white'
                : 'border-sky-200 bg-sky-50/80 hover:border-sky-300'
            }`}
          >
            <span
              className={`text-[11px] font-bold uppercase tracking-wide truncate ${
                openFilter === 'ready' && dashboardTab === 'open'
                  ? 'text-white/90'
                  : 'text-[#0a5b9c]'
              }`}
            >
              Prêts à signer
            </span>
            <span
              className={`text-lg font-extrabold tabular-nums shrink-0 ${
                openFilter === 'ready' && dashboardTab === 'open'
                  ? 'text-white'
                  : 'text-[#0a5b9c]'
              }`}
            >
              {dashboardData.readyToSignTotal}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setDashboardTab('open');
              setOpenFilter('standby');
            }}
            className="rounded-xl border border-slate-200 bg-white hover:border-slate-300 px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer col-span-2 md:col-span-1"
          >
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500 truncate">
              Statés / Archives
            </span>
            <span className="text-lg font-extrabold text-slate-900 tabular-nums shrink-0">
              {dashboardData.standbyCount}
              <span className="text-xs font-semibold text-slate-400">
                {' '}
                / {dashboardData.archiveCount}
              </span>
            </span>
          </button>
        </div>
      )}

      {/* Onglets Chantiers en cours / Archives + Filtres + Col. */}
      {projects.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-200/80 border border-slate-200 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setDashboardTab('open')}
                className={`min-h-[38px] px-4 rounded-lg text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-all tabular-nums ${
                  dashboardTab === 'open' ? 'bg-white text-[#0a5b9c] shadow-xs' : 'text-slate-600'
                }`}
              >
                <BookCheck className="w-4 h-4 shrink-0" />
                <span>Chantiers en cours ({dashboardData.openCount})</span>
              </button>
              <button
                type="button"
                onClick={() => setDashboardTab('archives')}
                className={`min-h-[38px] px-4 rounded-lg text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-all tabular-nums ${
                  dashboardTab === 'archives'
                    ? 'bg-white text-[#0a5b9c] shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                <Archive className="w-4 h-4 shrink-0" />
                <span>Archives · Clôturés ({dashboardData.archiveCount})</span>
              </button>
            </div>

            {dashboardTab === 'open' && (
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['all', 'Tous'],
                    ['todo', 'À valider'],
                    ['ready', `Prêts à signer (${dashboardData.readyToSignTotal})`],
                    ['done', "Aujourd'hui ✓"],
                    ['standby', 'Statés'],
                  ] as const
                ).map(([fid, flabel]) => (
                  <button
                    key={fid}
                    type="button"
                    onClick={() => setOpenFilter(fid)}
                    className={`min-h-[34px] px-3 rounded-xl border text-xs font-bold cursor-pointer transition-colors tabular-nums ${
                      openFilter === fid
                        ? 'border-[#0a5b9c] bg-[#0a5b9c] text-white'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {flabel}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col md:flex-row md:items-center gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher par numéro, projet, pseudo, référence, entrepreneur…"
                className="w-full min-h-[40px] pl-10 pr-4 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#0a5b9c]"
              />
            </div>

            <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/75 border border-slate-200 shrink-0 self-start md:self-auto">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 px-1.5">
                Col.
              </span>
              {(['auto', '1', '2', '3', '4', '5'] as const).map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() => changeColSetting(col)}
                  className={`min-h-[28px] px-2 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                    col === '4' || col === '5' ? 'hidden sm:inline-flex items-center' : ''
                  } ${
                    colSetting === col
                      ? 'bg-white text-[#0a5b9c] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {col === 'auto' ? 'Auto' : col}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Grille des Cartes Chantier Mes JDT */}
      {dashboardData.filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <ClipboardList className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <h2 className="text-base font-bold text-slate-900">Aucun chantier</h2>
        </div>
      ) : (
        <div className={`grid ${gridColsClass(colSetting)} gap-3`}>
          {dashboardData.filtered.map(({ proj, meta, metrics }) => {
            const isStandby = metrics.effectiveStatus === 'standby';
            const isArchived = metrics.effectiveStatus === 'archived';
            const displayName = getChantierDisplayName(proj, meta);
            const openProjectCalendar = () => {
              setFocusedProjectId(proj.id);
              onSelectProject(proj.id);
              setProjectSubTab('calendar');
              setActiveEntryId(null);
              onChangeViewMode('project');
            };

            return (
              <div
                key={proj.id}
                className="group rounded-2xl border border-slate-200 bg-white hover:border-[#0a5b9c]/50 hover:shadow-md transition-all p-3.5 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold ${
                        isArchived
                          ? 'bg-slate-200 text-slate-700'
                          : isStandby
                          ? 'bg-amber-100 text-amber-900'
                          : metrics.remainingToValidateCount > 0
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-emerald-100 text-emerald-900'
                      }`}
                    >
                      {isArchived
                        ? 'Clôturé'
                        : isStandby
                        ? 'Staté'
                        : metrics.remainingToValidateCount > 0
                        ? `${metrics.remainingToValidateCount} j à valider`
                        : 'À jour ✓'}
                    </span>
                    <span className="text-[10px] font-semibold text-slate-400 tabular-nums">
                      {metrics.journalCount > 0 ? `${metrics.journalCount} JDT` : 'JDT N° 1'}
                    </span>
                  </div>

                  <div className="text-[10px] font-mono font-semibold text-[#0a5b9c] uppercase tracking-wide truncate">
                    {proj.code || 'Sans N°'}
                  </div>
                  <h2
                    onClick={openProjectCalendar}
                    className="text-[13px] sm:text-sm font-extrabold text-slate-900 mt-0.5 line-clamp-2 leading-snug tracking-tight group-hover:text-[#0a5b9c] cursor-pointer transition-colors"
                  >
                    {displayName}
                  </h2>
                  <p className="mt-1 text-[10px] sm:text-[11px] text-slate-500 line-clamp-2 leading-tight">
                    {meta?.entrepriseNom || proj.commune || '—'}
                  </p>
                </div>

                <div className="mt-2.5 pt-2 border-t border-slate-100 space-y-1.5">
                  {isStandby && !isArchived ? (
                    <div className="flex flex-wrap gap-1">
                      <button
                        type="button"
                        onClick={openProjectCalendar}
                        className="flex-1 min-w-[82px] h-7 px-1.5 rounded-lg bg-[#0a5b9c] hover:bg-[#063f6e] text-white text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Calendar className="w-3 h-3 shrink-0" />
                        Calendrier
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSbStart(today);
                          setSbNote('');
                          setStandbyModal({ open: true, projectId: proj.id, mode: 'resume' });
                        }}
                        className="flex-1 min-w-[82px] h-7 px-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <PlayCircle className="w-3 h-3 shrink-0 text-[#0a5b9c]" />
                        Reprendre
                      </button>
                    </div>
                  ) : !isArchived ? (
                    <div className="flex flex-wrap gap-1">
                      <button
                        type="button"
                        onClick={openProjectCalendar}
                        className="flex-1 min-w-[82px] h-7 px-1.5 rounded-lg bg-[#0a5b9c] hover:bg-[#063f6e] text-white text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Calendar className="w-3 h-3 shrink-0" />
                        Calendrier
                      </button>
                      <button
                        type="button"
                        onClick={() => void openOrCreateJournalForDate(proj, today)}
                        className={`flex-1 min-w-[82px] h-7 px-1.5 rounded-lg border text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer ${
                          metrics.todayCompleted
                            ? 'border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800'
                            : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        {metrics.journalCount === 0 ? (
                          'Page N° 1'
                        ) : metrics.todayCompleted ? (
                          <>
                            <Check className="w-3 h-3 stroke-[3] shrink-0" />
                            Aujourd&apos;hui
                          </>
                        ) : (
                          'Rédiger'
                        )}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={openProjectCalendar}
                      className="w-full h-7 px-2 rounded-lg border border-[#0a5b9c]/35 bg-[#0a5b9c]/[0.07] hover:bg-[#0a5b9c] hover:text-white text-[#0a5b9c] text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Calendar className="w-3 h-3 shrink-0" />
                      Calendrier
                    </button>
                  )}

                  {!isArchived && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setSbStart(today);
                          setSbNote('');
                          setStandbyModal({ open: true, projectId: proj.id, mode: 'standby' });
                        }}
                        title="Mettre le JDT en stand-by (chantier staté)"
                        className="flex-1 h-6 px-1.5 rounded-md border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-[10px] font-bold inline-flex items-center justify-center gap-0.5 cursor-pointer whitespace-nowrap"
                      >
                        <PauseCircle className="w-2.5 h-2.5 shrink-0" />
                        Staté
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSbStart(today);
                          setSbEnd(today);
                          setSbNote('Congés Entreprise');
                          setStandbyModal({ open: true, projectId: proj.id, mode: 'jc' });
                        }}
                        title="Encoder des congés entreprise (C) en 1 page récapitulative"
                        className="h-6 px-2 rounded-md border border-pink-300 bg-pink-50 hover:bg-pink-100 text-pink-900 text-[10px] font-bold inline-flex items-center justify-center gap-0.5 cursor-pointer shrink-0"
                      >
                        C
                      </button>
                      {allowProjectControler && onOpenProjectControlerDelay && (
                        <button
                          type="button"
                          onClick={() => onOpenProjectControlerDelay(proj.id)}
                          title="Ouvrir la Gestion & Feuille de délai Project-Controler"
                          className="h-6 px-2 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[#0a5b9c] text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          <FolderKanban className="w-2.5 h-2.5" />
                          Gestion
                        </button>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-1 pt-0.5">
                    <span className="text-[10px] text-slate-400 truncate">
                      {meta?.pseudo ? `Pseudo : ${meta.pseudo}` : proj.commune}
                    </span>
                    <div className="flex items-center gap-0.5 shrink-0">
                      {isArchived ? (
                        <button
                          type="button"
                          onClick={() => void toggleArchiveChantier(proj, false)}
                          className="h-6 px-1.5 rounded border border-[#0a5b9c]/35 bg-[#0a5b9c]/[0.06] text-[#0a5b9c] text-[10px] font-semibold inline-flex items-center gap-0.5 cursor-pointer"
                        >
                          <RotateCcw className="w-2.5 h-2.5" />
                          Réouvrir
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void toggleArchiveChantier(proj, true)}
                          className="h-6 px-1.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 text-[10px] font-semibold inline-flex items-center gap-0.5 cursor-pointer"
                        >
                          <Archive className="w-2.5 h-2.5 text-slate-500" />
                          Clôturer
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openEditProjectModal(proj)}
                        className="h-6 w-6 flex items-center justify-center rounded text-slate-400 hover:text-[#0a5b9c] hover:bg-slate-100 cursor-pointer"
                        title="Modifier le chantier"
                      >
                        <Edit3 className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTargetProj(proj)}
                        className="h-6 w-6 flex items-center justify-center rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title="Supprimer le chantier"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL NOUVEAU / MODIFIER CHANTIER (AVEC PSEUDO & INFOS JDT) */}
      {projectModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void handleSaveProjectModal(e)}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {projectModal.editing ? 'Modifier le chantier JDT' : 'Nouveau chantier JDT'}
              </h3>
              <button
                type="button"
                onClick={() => setProjectModal({ open: false })}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">
                    N° de chantier *
                  </label>
                  <input
                    type="text"
                    required
                    value={projFormCode}
                    onChange={(e) => setProjFormCode(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">
                    Pseudo (nom court)
                  </label>
                  <input
                    type="text"
                    value={projFormPseudo}
                    onChange={(e) => setProjFormPseudo(e.target.value)}
                    placeholder="Optionnel"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">
                  Intitulé officiel *
                </label>
                <input
                  type="text"
                  required
                  value={projFormName}
                  onChange={(e) => setProjFormName(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Entrepreneur</label>
                  <input
                    type="text"
                    value={projFormEntrepreneur}
                    onChange={(e) => setProjFormEntrepreneur(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Références</label>
                  <input
                    type="text"
                    value={projFormRefs}
                    onChange={(e) => setProjFormRefs(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">
                  Adresse entrepreneur
                </label>
                <textarea
                  rows={2}
                  value={projFormEntAddr}
                  onChange={(e) => setProjFormEntAddr(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">
                    Adresse du chantier
                  </label>
                  <input
                    type="text"
                    value={projFormChantierAddr}
                    onChange={(e) => setProjFormChantierAddr(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Commune</label>
                  <input
                    type="text"
                    value={projFormCommune}
                    onChange={(e) => setProjFormCommune(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">
                    Début chantier (OS)
                  </label>
                  <input
                    type="date"
                    value={projFormOs}
                    onChange={(e) => setProjFormOs(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Couleur</label>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {PROJECT_COLOR_PALETTE.map((c) => (
                      <button
                        key={c.hex}
                        type="button"
                        onClick={() => setProjFormColor(c.hex)}
                        className={`w-6 h-6 rounded-md border-2 cursor-pointer ${
                          projFormColor === c.hex ? 'border-slate-900 scale-110' : 'border-transparent'
                        }`}
                        style={{ backgroundColor: c.hex }}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>
            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setProjectModal({ open: false })}
                className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-xl bg-[#0a5b9c] text-white text-xs font-semibold"
              >
                Enregistrer
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL STATÉ / REPRISE / CONGÉS ENTREPRISE (C) */}
      {standbyModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void handleSaveStandbyOrJc(e)}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {standbyModal.mode === 'standby'
                  ? 'Mettre le chantier en stand-by (Staté)'
                  : standbyModal.mode === 'resume'
                  ? 'Reprendre le suivi du chantier'
                  : 'Congés Entreprise (C) — Page récapitulative'}
              </h3>
              <button
                type="button"
                onClick={() => setStandbyModal({ open: false, projectId: '', mode: 'standby' })}
                className="p-1 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">
                  {standbyModal.mode === 'resume' ? 'Date de reprise *' : 'Date de début *'}
                </label>
                <input
                  type="date"
                  required
                  value={sbStart}
                  onChange={(e) => setSbStart(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                />
              </div>
              {standbyModal.mode === 'jc' && (
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Date de fin *</label>
                  <input
                    type="date"
                    required
                    value={sbEnd}
                    onChange={(e) => setSbEnd(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                  />
                </div>
              )}
              {standbyModal.mode !== 'resume' && (
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Motif / Note</label>
                  <input
                    type="text"
                    value={sbNote}
                    onChange={(e) => setSbNote(e.target.value)}
                    placeholder="Ex: Attente impétrant, Congés bâtiment..."
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200"
                  />
                </div>
              )}
            </div>
            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setStandbyModal({ open: false, projectId: '', mode: 'standby' })}
                className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-xl bg-[#0a5b9c] text-white text-xs font-semibold"
              >
                {standbyModal.mode === 'resume' ? 'Valider et reprendre' : 'Enregistrer'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL CONFIRMATION SUPPRESSION CHANTIER */}
      {deleteTargetProj && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">
              Supprimer le chantier {deleteTargetProj.code} ?
            </h3>
            <p className="text-xs text-slate-600">
              Cette action supprime définitivement le dossier, ses journaux JDT, son carnet et sa feuille de délai associés.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTargetProj(null)}
                className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = deleteTargetProj.id;
                  setDeleteTargetProj(null);
                  void onDeleteProject(id);
                }}
                className="px-4 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-semibold"
              >
                Supprimer définitivement
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
