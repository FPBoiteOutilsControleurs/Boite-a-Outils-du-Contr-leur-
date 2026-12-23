import React, { useRef, useState } from 'react';
import {
  Plus,
  Upload,
  Calendar,
  NotebookPen,
  CheckSquare,
  Trash2,
  Camera,
  FolderKanban,
  MessageSquareWarning,
} from 'lucide-react';
import { PROJECT_COLOR_PALETTE } from '../data/initialData';
import {
  AllowedAppsMap,
  CalendarEntry,
  ControllerProfile,
  ModuleTab,
  NotebookItem,
  Project,
  SiteRemark,
  TodoItem,
} from '../types';
import { deriveLightPostItColors } from '../utils/colorUtils';
import { DEFAULT_ALL_APPS } from '../utils/accessControl';
import { formatDateFrShort, sortSiteRemarks } from '../utils/siteRemarks';
import {
  formatJsonVersionDate,
  useJsonVersionStore,
} from '../utils/jsonVersionTracker';

interface OverviewViewProps {
  controller: ControllerProfile;
  projects: Project[];
  selectedProjectId: string;
  todos: TodoItem[];
  calendarEntries: CalendarEntry[];
  notebooks: NotebookItem[];
  siteRemarks?: SiteRemark[];
  onNavigate: (tab: ModuleTab) => void;
  onOpenProjectDossier?: (projectId: string) => void;
  onOpenRemarquesForProject?: (projectId: string) => void;
  onOpenLiveApp: (appId: 'jtd' | 'inasep' | 'sitesnap') => void;
  onChangeProjectColor: (projectId: string, color: string) => Promise<void>;
  onUpsertProject: (
    project: Omit<Project, 'id'> & { id?: string }
  ) => Promise<string | null | void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onImportProjectControlerFile: (files: File | FileList | File[]) => Promise<void>;
  allowedApps?: AllowedAppsMap;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  controller,
  projects,
  selectedProjectId,
  todos,
  calendarEntries,
  notebooks,
  siteRemarks = [],
  onNavigate,
  onOpenProjectDossier,
  onOpenRemarquesForProject,
  onOpenLiveApp,
  onChangeProjectColor,
  onUpsertProject,
  onDeleteProject,
  onImportProjectControlerFile,
  allowedApps = DEFAULT_ALL_APPS,
}) => {
  const [showProjectForm, setShowProjectForm] = useState(false);
  const [editingColorFor, setEditingColorFor] = useState<string | null>(null);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [commune, setCommune] = useState('');
  const [color, setColor] = useState(PROJECT_COLOR_PALETTE[0].hex);
  const [marcheTotal, setMarcheTotal] = useState('450000');
  const [cumulValides, setCumulValides] = useState('0');
  const [eaEnCours, setEaEnCours] = useState('0');
  const [delaiRestant, setDelaiRestant] = useState('60');
  const [startDate, setStartDate] = useState('2026-10-01');
  const [contractualEndDate, setContractualEndDate] = useState('2027-02-28');
  const [estimatedEndDate, setEstimatedEndDate] = useState('2027-02-28');

  const syncFileRef = useRef<HTMLInputElement | null>(null);
  const projectFormRef = useRef<HTMLFormElement | null>(null);
  const jsonVersions = useJsonVersionStore(controller.uid);

  const visibleProjects =
    selectedProjectId === 'all'
      ? projects
      : projects.filter((p) => p.id === selectedProjectId);

  const openTodos = todos.filter((t) => !t.done);

  const sortedRemarks = sortSiteRemarks(siteRemarks);
  const countToFix = siteRemarks.filter((r) => r.status === 'a_corriger').length;
  const countLifted = siteRemarks.filter((r) => r.status === 'levee').length;
  const countClosed = siteRemarks.filter((r) => r.status === 'cloturee').length;
  const openRemarks = sortedRemarks.filter((r) => r.status !== 'cloturee');
  const openRemarksCount = countToFix + countLifted;

  // Uniquement les rendez-vous / annotations B.O.C en cours ou à venir sur l'accueil (pas les passés, ni intempéries ni JC)
  const nowMs = Date.now();
  const recapCalendarEntries = calendarEntries
    .filter(
      (ev) =>
        ev.source !== 'project-controler' &&
        ev.entryType !== 'Intempérie' &&
        ev.entryType !== 'JC' &&
        /^\d{4}-\d{2}-\d{2}$/.test(ev.date || '')
    )
    .map((ev) => {
      const [y, m, d] = ev.date.split('-').map(Number);
      let startMs: number;
      let endMs: number;
      if (ev.allDay || !ev.startTime || !/^\d{2}:\d{2}/.test(ev.startTime)) {
        startMs = new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0).getTime();
        endMs = new Date(y, (m || 1) - 1, d || 1, 23, 59, 59, 999).getTime();
      } else {
        const [hh, mm] = ev.startTime.slice(0, 5).split(':').map(Number);
        startMs = new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0).getTime();
        const durMin = Math.max(15, Number(ev.durationMinutes) || 60);
        endMs = startMs + durMin * 60_000;
      }
      const isOngoing = startMs <= nowMs && endMs >= nowMs;
      return { ev, startMs, endMs, isOngoing };
    })
    .filter((item) => item.endMs >= nowMs)
    .sort((a, b) => {
      if (a.isOngoing !== b.isOngoing) return a.isOngoing ? -1 : 1;
      return a.startMs - b.startMs;
    });

  const formatEur = (val: number) =>
    new Intl.NumberFormat('fr-BE', {
      style: 'currency',
      currency: 'EUR',
      maximumFractionDigits: 0,
    }).format(val);

  const startNewProject = () => {
    setEditingProject(null);
    setConfirmDelete(false);
    setCode('');
    setName('');
    setCommune('');
    setColor(
      PROJECT_COLOR_PALETTE[projects.length % PROJECT_COLOR_PALETTE.length].hex
    );
    setMarcheTotal('450000');
    setCumulValides('0');
    setEaEnCours('0');
    setDelaiRestant('60');
    setStartDate(new Date().toISOString().slice(0, 10));
    setContractualEndDate('2027-03-31');
    setEstimatedEndDate('2027-03-31');
    setShowProjectForm(true);
    setTimeout(() => {
      projectFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 30);
  };

  const startEditProject = (proj: Project) => {
    setEditingProject(proj);
    setConfirmDelete(false);
    setCode(proj.code);
    setName(proj.name);
    setCommune(proj.commune);
    setColor(proj.color);
    setMarcheTotal(String(proj.marcheTotalReviseEur));
    setCumulValides(String(proj.cumulEaValidesEur));
    setEaEnCours(String(proj.eaEnCoursEur));
    setDelaiRestant(String(proj.delaiRestantJours));
    setStartDate(proj.startDate || '2026-09-01');
    setContractualEndDate(
      proj.contractualEndDate || proj.estimatedEndDate || '2027-02-28'
    );
    setEstimatedEndDate(proj.estimatedEndDate || '2027-02-28');
    setShowProjectForm(true);
    setTimeout(() => {
      projectFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 30);
  };

  const handleSaveProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !name.trim() || !commune.trim()) return;
    await onUpsertProject({
      id: editingProject?.id,
      code: code.trim(),
      name: name.trim(),
      commune: commune.trim(),
      color,
      marcheTotalReviseEur: Math.max(0, Number(marcheTotal) || 0),
      cumulEaValidesEur: Math.max(0, Number(cumulValides) || 0),
      eaEnCoursEur: Math.max(0, Number(eaEnCours) || 0),
      eaEnCoursCoche: true,
      delaiRestantJours: Math.max(-3650, Math.min(10000, Math.round(Number(delaiRestant) || 0))),
      startDate,
      contractualEndDate: contractualEndDate || estimatedEndDate,
      estimatedEndDate,
    });
    setShowProjectForm(false);
    setEditingProject(null);
    setConfirmDelete(false);
  };

  const handleConfirmDeleteProject = async () => {
    if (!editingProject || deleting) return;
    setDeleting(true);
    try {
      await onDeleteProject(editingProject.id);
      setShowProjectForm(false);
      setEditingProject(null);
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  };

  const primaryHubIcons: {
    id: string;
    allowed: boolean;
    title: string;
    iconSrc: string;
    btnBgClass: string;
    imgClassName?: string;
    href?: string;
    onClick?: () => void;
  }[] = [
    {
      id: 'jdt',
      allowed: allowedApps.jtd,
      title: 'Mes JDT · Cartes chantiers & Journaux des travaux',
      iconSrc: 'app-icons/jdt-icon.svg',
      btnBgClass: 'bg-[#085499] border-blue-400/50 hover:border-blue-600',
      onClick: () => onNavigate('jdt'),
    },
    {
      id: 'project-controler',
      allowed: allowedApps.inasep,
      title: 'Les Chantiers · Gestion (Project-Controler) & JDT par chantier',
      iconSrc: 'app-icons/project-controler-icon.png',
      btnBgClass: 'bg-[#eef3f8] border-rose-300/80 hover:border-rose-500',
      onClick: () => onNavigate('project-controler'),
    },
    {
      id: 'sitesnap',
      allowed: allowedApps.sitesnap,
      title: 'Appli-Photo · Photos & constats de chantier',
      iconSrc: 'app-icons/appli-photo-icon-light.svg',
      btnBgClass: 'bg-[#f4f7fb] border-orange-300/80 hover:border-orange-500',
      onClick: () => onOpenLiveApp('sitesnap'),
    },
    {
      id: 'remarques',
      allowed: allowedApps.remarques,
      title: 'Remarques de chantier · Suivi, photos & levées',
      iconSrc: 'src/assets/images/remarques_app_icon_1797836897807.jpg',
      btnBgClass: 'bg-[#087f7c] border-teal-400/60 hover:border-teal-600',
      imgClassName: 'w-full h-full object-cover scale-[1.34] group-hover:scale-[1.40] transition-transform duration-200',
      onClick: () => onNavigate('remarques'),
    },
    {
      id: 'suiteporg',
      allowed: allowedApps.suiteprog,
      title: 'SuiteporG · Ouvrir dans un nouvel onglet',
      iconSrc: 'assets/aistudio/image_b6853feb.png',
      btnBgClass: 'bg-white border-orange-200/90 hover:border-orange-400',
      imgClassName: 'w-full h-full object-contain p-2.5 group-hover:scale-105 transition-transform duration-200',
      href: 'https://inasep-test.suiteprog.com/Home/Widget',
    },
  ];

  const visibleHubIcons = primaryHubIcons.filter((item) => item.allowed);

  const getProject = (id: string) => projects.find((p) => p.id === id);

  return (
    <div className="space-y-5 sm:space-y-6">
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] sm:text-xs font-medium text-slate-500 truncate">
              Boîte à Outils du Contrôleur · {controller.displayName}
            </p>
          </div>
        </div>

        {visibleHubIcons.length > 0 && (
          <div
            className={`grid gap-3.5 sm:gap-4 ${
              visibleHubIcons.length === 1
                ? 'grid-cols-1 max-w-[144px]'
                : visibleHubIcons.length === 2
                ? 'grid-cols-2 max-w-[296px]'
                : visibleHubIcons.length === 3
                ? 'grid-cols-3 max-w-[448px]'
                : visibleHubIcons.length === 4
                ? 'grid-cols-2 sm:grid-cols-4 max-w-[600px]'
                : 'grid-cols-2 sm:grid-cols-5 max-w-[748px]'
            }`}
          >
            {visibleHubIcons.map((hub) => {
              const cardClassName = `group relative aspect-square w-full rounded-[22%] border overflow-hidden shadow-sm hover:shadow-md hover:-translate-y-0.5 active:translate-y-0 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${hub.btnBgClass}`;
              const imgClassName =
                hub.imgClassName ||
                'w-full h-full object-cover group-hover:scale-105 transition-transform duration-200';
              if (hub.href) {
                return (
                  <a
                    key={hub.id}
                    href={hub.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={hub.title}
                    aria-label={hub.title}
                    className={`block ${cardClassName}`}
                  >
                    <img
                      src={hub.iconSrc}
                      alt={hub.title}
                      referrerPolicy="no-referrer"
                      className={imgClassName}
                    />
                  </a>
                );
              }
              return (
                <button
                  key={hub.id}
                  type="button"
                  onClick={hub.onClick}
                  title={hub.title}
                  aria-label={hub.title}
                  className={cardClassName}
                >
                  <img
                    src={hub.iconSrc}
                    alt={hub.title}
                    referrerPolicy="no-referrer"
                    className={imgClassName}
                  />
                </button>
              );
            })}
          </div>
        )}
      </section>

      {(allowedApps.todo || allowedApps.notes || allowedApps.calendar || allowedApps.remarques) && (() => {
        const count =
          Number(allowedApps.todo) +
          Number(allowedApps.notes) +
          Number(allowedApps.calendar) +
          Number(allowedApps.remarques);
        const gridCols =
          count === 1
            ? 'grid-cols-1 max-w-xl'
            : count === 2
            ? 'grid-cols-1 lg:grid-cols-2'
            : count === 3
            ? 'grid-cols-1 lg:grid-cols-3'
            : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-4';
        return (
          <section className={`grid ${gridCols} gap-5`}>
            {allowedApps.todo && (
        <div className="bg-white border border-indigo-200/80 border-t-[3px] border-t-indigo-600 rounded-2xl shadow-xs overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-indigo-100/90 flex items-center justify-between gap-4 bg-gradient-to-r from-indigo-50/90 via-indigo-50/35 to-white">
            <div className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-lg bg-indigo-100/90 border border-indigo-200/80 flex items-center justify-center shrink-0">
                <CheckSquare className="w-4 h-4 text-indigo-700" />
              </span>
              <h2 className="text-sm font-semibold text-slate-900">
                To-Do · À traiter ({openTodos.length})
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('todo')}
              className="text-xs font-semibold text-indigo-700 hover:text-indigo-900 whitespace-nowrap"
            >
              Ouvrir
            </button>
          </div>
          <div className="divide-y divide-slate-100 flex-1">
            {openTodos.slice(0, 4).map((t) => {
              const proj = getProject(t.projectId);
              return (
                <div key={t.id} className="px-5 py-3 space-y-1">
                  <p className="text-sm font-medium text-slate-900 leading-snug">
                    {t.title}
                  </p>
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    {proj && (
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="w-2 h-2 rounded-sm shrink-0"
                          style={{ backgroundColor: proj.color }}
                        />
                        <span>{proj.commune}</span>
                      </span>
                    )}
                    {proj && <span aria-hidden="true">·</span>}
                    <span
                      className={
                        t.priority === 'Haute'
                          ? 'text-red-700 font-medium'
                          : 'text-slate-600'
                      }
                    >
                      {t.priority}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{t.dueDate}</span>
                  </div>
                </div>
              );
            })}
            {openTodos.length === 0 && (
              <div className="p-6 text-sm text-slate-500">
                Aucune tâche en attente.
              </div>
            )}
          </div>
        </div>
            )}

            {allowedApps.notes && (
        <div className="bg-white border border-yellow-200/90 border-t-[3px] border-t-yellow-500 rounded-2xl shadow-xs overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-yellow-100/90 flex items-center justify-between gap-4 bg-gradient-to-r from-yellow-50/95 via-yellow-50/35 to-white">
            <div className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-lg bg-yellow-100/90 border border-yellow-300/70 flex items-center justify-center shrink-0">
                <NotebookPen className="w-4 h-4 text-yellow-700" />
              </span>
              <h2 className="text-sm font-semibold text-slate-900">
                Post-it & Notes ({notebooks.length})
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('notes')}
              className="text-xs font-semibold text-yellow-700 hover:text-yellow-900 whitespace-nowrap"
            >
              Ouvrir
            </button>
          </div>
          <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2.5 flex-1">
            {notebooks.slice(0, 3).map((n) => {
              const proj = getProject(n.projectId);
              const tinted = proj
                ? deriveLightPostItColors(proj.color)
                : { bgHex: n.color || '#FEF9C3', borderHex: 'rgba(0,0,0,0.1)' };
              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => onNavigate('notes')}
                  className="w-full text-left p-3 rounded-xl border hover:shadow-xs transition-all space-y-1"
                  style={{
                    backgroundColor: tinted.bgHex,
                    borderColor: tinted.borderHex,
                  }}
                >
                  <p className="text-xs font-semibold text-slate-900 truncate">
                    {n.title}
                  </p>
                  <p className="text-[11px] text-slate-700 line-clamp-1">
                    {n.content || 'Note vide...'}
                  </p>
                </button>
              );
            })}
            {notebooks.length === 0 && (
              <div className="p-4 text-sm text-slate-500">
                Aucun post-it créé.
              </div>
            )}
          </div>
        </div>
            )}

            {allowedApps.calendar && (
        <div className="bg-white border border-purple-200/80 border-t-[3px] border-t-purple-600 rounded-2xl shadow-xs overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-purple-100/90 flex items-center justify-between gap-4 bg-gradient-to-r from-purple-50/90 via-purple-50/35 to-white">
            <div className="flex items-center gap-2.5">
              <span className="w-7 h-7 rounded-lg bg-purple-100/90 border border-purple-200/80 flex items-center justify-center shrink-0">
                <Calendar className="w-4 h-4 text-purple-700" />
              </span>
              <h2 className="text-sm font-semibold text-slate-900">
                Calendrier · Prochains rendez-vous
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('calendar')}
              className="text-xs font-semibold text-purple-700 hover:text-purple-900 whitespace-nowrap"
            >
              Ouvrir
            </button>
          </div>
          <div className="divide-y divide-slate-100 flex-1">
            {recapCalendarEntries.slice(0, 4).map(({ ev, isOngoing }) => {
              const proj = getProject(ev.projectId);
              return (
                <div
                  key={ev.id}
                  className={`px-5 py-3 space-y-1 ${isOngoing ? 'bg-purple-50/60' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {isOngoing && (
                        <span className="px-1.5 py-0.5 rounded bg-purple-700 text-white text-[10px] font-bold shrink-0">
                          En cours
                        </span>
                      )}
                      <p className="text-sm font-medium text-slate-900 truncate">
                        {ev.title}
                      </p>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-slate-500 shrink-0">
                      {formatDateFrShort(ev.date)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    {proj && (
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="w-2 h-2 rounded-sm shrink-0"
                          style={{ backgroundColor: proj.color }}
                        />
                        <span>{proj.commune}</span>
                      </span>
                    )}
                    {proj && <span aria-hidden="true">·</span>}
                    <span>
                      {ev.startTime ? `${ev.startTime} · ` : ''}
                      {isOngoing ? 'Maintenant' : 'Rendez-vous'}
                    </span>
                  </div>
                </div>
              );
            })}
            {recapCalendarEntries.length === 0 && (
              <div className="p-6 text-sm text-slate-500">
                Aucun rendez-vous à venir.
              </div>
            )}
          </div>
        </div>
            )}

            {allowedApps.remarques && (
        <div className="bg-white border border-teal-200/80 border-t-[3px] border-t-teal-600 rounded-2xl shadow-xs overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-teal-100/90 flex items-center justify-between gap-3 bg-gradient-to-r from-teal-50/90 via-teal-50/35 to-white">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-7 h-7 rounded-lg bg-teal-100/90 border border-teal-200/80 flex items-center justify-center shrink-0">
                <MessageSquareWarning className="w-4 h-4 text-teal-700" />
              </span>
              <h2 className="text-sm font-semibold text-slate-900 truncate">
                Remarques ({openRemarksCount})
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('remarques')}
              className="text-xs font-semibold text-teal-700 hover:text-teal-900 whitespace-nowrap cursor-pointer"
            >
              Ouvrir
            </button>
          </div>
          <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50/70 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-rose-50 border border-rose-100 py-1.5 px-1">
              <div className="text-sm font-extrabold font-mono tabular-nums text-rose-700 leading-none">
                {countToFix}
              </div>
              <div className="text-[10px] font-semibold text-rose-800/80 mt-0.5 truncate">
                À corriger
              </div>
            </div>
            <div className="rounded-lg bg-amber-50 border border-amber-100 py-1.5 px-1">
              <div className="text-sm font-extrabold font-mono tabular-nums text-amber-700 leading-none">
                {countLifted}
              </div>
              <div className="text-[10px] font-semibold text-amber-800/80 mt-0.5 truncate">
                Levées
              </div>
            </div>
            <div className="rounded-lg bg-emerald-50 border border-emerald-100 py-1.5 px-1">
              <div className="text-sm font-extrabold font-mono tabular-nums text-emerald-700 leading-none">
                {countClosed}
              </div>
              <div className="text-[10px] font-semibold text-emerald-800/80 mt-0.5 truncate">
                Clôturées
              </div>
            </div>
          </div>
          <div className="divide-y divide-slate-100 flex-1">
            {openRemarks.slice(0, 3).map((r) => {
              const proj = getProject(r.projectId);
              const isLifted = r.status === 'levee';
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() =>
                    onOpenRemarquesForProject
                      ? onOpenRemarquesForProject(r.projectId)
                      : onNavigate('remarques')
                  }
                  className="w-full text-left px-4 py-2.5 hover:bg-teal-50/40 transition-colors space-y-1 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          isLifted ? 'bg-amber-500' : 'bg-rose-500'
                        }`}
                      />
                      <span className="text-xs font-medium text-slate-900 truncate">
                        {r.createdText || r.location || 'Remarque sans texte'}
                      </span>
                    </span>
                    <span
                      className={`text-[10px] font-bold shrink-0 ${
                        isLifted ? 'text-amber-700' : 'text-rose-700'
                      }`}
                    >
                      {isLifted ? 'Levée' : 'À corriger'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                    {proj && (
                      <span className="inline-flex items-center gap-1 truncate">
                        <span
                          className="w-2 h-2 rounded-sm shrink-0"
                          style={{ backgroundColor: proj.color }}
                        />
                        <span className="truncate">{proj.code}</span>
                      </span>
                    )}
                    {proj && <span aria-hidden="true">·</span>}
                    <span className="font-mono tabular-nums shrink-0">
                      {formatDateFrShort(r.createdDate)}
                    </span>
                  </div>
                </button>
              );
            })}
            {siteRemarks.length === 0 && (
              <div className="p-5 text-sm text-slate-500">
                Aucune remarque enregistrée.
              </div>
            )}
            {siteRemarks.length > 0 && openRemarks.length === 0 && (
              <div className="p-5 text-xs font-medium text-emerald-700">
                Toutes les remarques sont clôturées.
              </div>
            )}
          </div>
        </div>
            )}
          </section>
        );
      })()}

      <section className="bg-white border border-rose-200/80 border-t-[3px] border-t-rose-600 rounded-2xl shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-rose-100/90 bg-gradient-to-r from-rose-50/85 via-slate-50/40 to-white flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-rose-100/90 border border-rose-200/80 flex items-center justify-center shrink-0">
              <FolderKanban className="w-4 h-4 text-rose-700" />
            </span>
            <h2 className="text-base font-bold text-slate-900">
              Chantiers actifs
            </h2>
          </div>

          <div className="flex flex-wrap items-start gap-2 shrink-0">
            <div className="flex flex-col items-start sm:items-end gap-0.5">
              <button
                type="button"
                onClick={() => syncFileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5 text-sky-700" />
                <span>Importer / Sync (.JSON)</span>
              </button>
              {(() => {
                const latestProjMs = Math.max(
                  0,
                  ...projects.map((p) => p.updatedAtMs || 0)
                );
                const label = jsonVersions.lastImport?.at
                  ? `Version lue : ${formatJsonVersionDate(jsonVersions.lastImport.at)}`
                  : latestProjMs > 0
                  ? `Dernière version : ${formatJsonVersionDate(new Date(latestProjMs).toISOString())}`
                  : 'Aucun import enregistré';
                return (
                  <span
                    className="text-[10px] text-slate-500 font-medium px-1 whitespace-nowrap"
                    title={jsonVersions.lastImport?.fileName || undefined}
                  >
                    {label}
                  </span>
                );
              })()}
            </div>
            <input
              ref={syncFileRef}
              type="file"
              multiple
              accept=".json,application/json"
              onChange={async (e) => {
                if (e.target.files && e.target.files.length > 0) {
                  const files = Array.from(e.target.files);
                  if (syncFileRef.current) syncFileRef.current.value = '';
                  await onImportProjectControlerFile(files);
                  if (showProjectForm && !editingProject) {
                    setShowProjectForm(false);
                  }
                }
              }}
              className="hidden"
            />
            <button
              type="button"
              onClick={startNewProject}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-blue-700 to-sky-600 text-xs font-semibold text-white hover:from-blue-800 hover:to-sky-700 shadow-xs shadow-blue-700/20 transition-all whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Ajouter chantier</span>
            </button>
          </div>
        </div>

        {showProjectForm && (
          <form
            ref={projectFormRef}
            onSubmit={handleSaveProject}
            className="p-5 bg-slate-50 border-b border-slate-200 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-slate-900">
                {editingProject
                  ? `Mettre à jour ${editingProject.code}`
                  : 'Ajouter un chantier actif'}
              </h3>
              {!editingProject && (
                <button
                  type="button"
                  onClick={() => syncFileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-200 bg-sky-50 text-xs font-semibold text-sky-800 hover:bg-sky-100 transition-colors whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Créer depuis un fichier Project-Controler (.JSON)</span>
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Code chantier
                </label>
                <input
                  type="text"
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="Ex. INASEP-26-081"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Intitulé
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex. Réfection voirie & égouttage..."
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Commune
                </label>
                <input
                  type="text"
                  required
                  value={commune}
                  onChange={(e) => setCommune(e.target.value)}
                  placeholder="Ex. Namur"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Délai restant (jours)
                </label>
                <input
                  type="number"
                  min="-3650"
                  max="10000"
                  step="1"
                  value={delaiRestant}
                  onChange={(e) => setDelaiRestant(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Marché total révisé (€)
                </label>
                <input
                  type="number"
                  min="0"
                  step="100"
                  value={marcheTotal}
                  onChange={(e) => setMarcheTotal(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Cumul EA validés (€)
                </label>
                <input
                  type="number"
                  min="0"
                  step="100"
                  value={cumulValides}
                  onChange={(e) => setCumulValides(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  EA en cours (€)
                </label>
                <input
                  type="number"
                  min="0"
                  step="100"
                  value={eaEnCours}
                  onChange={(e) => setEaEnCours(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Début chantier
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Fin estimée
                </label>
                <input
                  type="date"
                  value={estimatedEndDate}
                  onChange={(e) => setEstimatedEndDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-200/80">
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-slate-600">
                    Couleur chantier :
                  </span>
                  {PROJECT_COLOR_PALETTE.map((sw) => (
                    <button
                      key={sw.hex}
                      type="button"
                      onClick={() => setColor(sw.hex)}
                      title={sw.label}
                      className={`w-6 h-6 rounded border ${
                        color === sw.hex
                          ? 'border-slate-900 scale-110'
                          : 'border-slate-200'
                      }`}
                      style={{ backgroundColor: sw.hex }}
                    />
                  ))}
                </div>

                {editingProject && (
                  <div className="flex items-center gap-2">
                    {!confirmDelete ? (
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 bg-white text-xs font-medium text-red-700 hover:bg-red-50 transition-colors whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Supprimer ce chantier</span>
                      </button>
                    ) : (
                      <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5">
                        <span className="text-xs font-medium text-red-800 whitespace-nowrap">
                          Retirer du suivi ?
                        </span>
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={handleConfirmDeleteProject}
                          className="px-2.5 py-1 rounded-md bg-red-600 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60 transition-colors whitespace-nowrap"
                        >
                          {deleting ? 'Suppression...' : 'Confirmer'}
                        </button>
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={() => setConfirmDelete(false)}
                          className="px-2 py-1 rounded-md bg-white border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                        >
                          Non
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowProjectForm(false);
                    setEditingProject(null);
                    setConfirmDelete(false);
                  }}
                  className="px-4 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-gradient-to-r from-blue-700 to-sky-600 text-xs font-semibold text-white hover:from-blue-800 hover:to-sky-700 shadow-xs"
                >
                  Enregistrer
                </button>
              </div>
            </div>
          </form>
        )}

        <div className="md:hidden divide-y divide-slate-100">
          {visibleProjects.map((p) => {
            const effectiveCumul = p.cumulEaValidesEur + p.eaEnCoursEur;
            const pct =
              p.marcheTotalReviseEur > 0
                ? Math.min(
                    100,
                    Math.round((effectiveCumul / p.marcheTotalReviseEur) * 100)
                  )
                : 0;
            return (
              <div key={`mob-${p.id}`} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span
                      className="w-3 h-3 rounded-sm mt-1 shrink-0"
                      style={{ backgroundColor: p.color }}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 leading-snug">
                        {p.name}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        <span className="font-mono">{p.code}</span> · {p.commune}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {allowedApps.inasep && onOpenProjectDossier && (
                      <button
                        type="button"
                        onClick={() => onOpenProjectDossier(p.id)}
                        className="px-2.5 py-1 rounded-md border border-sky-200 bg-sky-50 text-xs font-semibold text-sky-800 hover:bg-sky-100"
                      >
                        Gestion
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => startEditProject(p)}
                      className="px-2.5 py-1 rounded-md border border-slate-200 text-xs font-medium text-blue-700 hover:bg-blue-50"
                    >
                      Éditer
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs bg-slate-50 rounded-lg p-3">
                  <div>
                    <div className="text-slate-500">Marché total révisé</div>
                    <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                      {formatEur(p.marcheTotalReviseEur)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Cumul EA validés</div>
                    <div className="font-mono tabular-nums font-semibold text-emerald-700 mt-0.5">
                      {formatEur(p.cumulEaValidesEur)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">EA en cours</div>
                    <div className="font-mono tabular-nums font-semibold text-blue-700 mt-0.5">
                      {formatEur(p.eaEnCoursEur)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Délai restant</div>
                    <div
                      className={`font-mono tabular-nums font-semibold mt-0.5 ${
                        p.delaiRestantJours < 0
                          ? 'text-rose-700 font-bold'
                          : p.delaiRestantJours <= 15
                          ? 'text-amber-700'
                          : 'text-slate-900'
                      }`}
                    >
                      {p.delaiRestantJours} j
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2.5">
                  <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${pct}%`, backgroundColor: p.color }}
                    />
                  </div>
                  <span className="text-xs font-mono tabular-nums font-semibold text-slate-900">
                    {pct}%
                  </span>
                </div>
              </div>
            );
          })}

          {visibleProjects.length === 0 && (
            <div className="p-6 text-center text-sm text-slate-500">
              Aucun chantier actif enregistré.
            </div>
          )}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-3 pl-5 pr-3">Chantier</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">
                  Marché total révisé
                </th>
                <th className="py-3 px-3 text-right whitespace-nowrap">
                  Cumul EA validés
                </th>
                <th className="py-3 px-3 text-right whitespace-nowrap">
                  EA en cours
                </th>
                <th className="py-3 px-3 whitespace-nowrap">Avancement global</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">
                  Délai restant
                </th>
                <th className="py-3 pl-3 pr-5 text-right">Modifier</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {visibleProjects.map((p) => {
                const effectiveCumul = p.cumulEaValidesEur + p.eaEnCoursEur;
                const pct =
                  p.marcheTotalReviseEur > 0
                    ? Math.min(
                        100,
                        Math.round(
                          (effectiveCumul / p.marcheTotalReviseEur) * 100
                        )
                      )
                    : 0;
                return (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="py-3.5 pl-5 pr-3">
                      <div className="flex items-start gap-2.5">
                        <div className="relative mt-1">
                          <button
                            type="button"
                            onClick={() =>
                              setEditingColorFor((curr) =>
                                curr === p.id ? null : p.id
                              )
                            }
                            title="Changer la couleur du chantier"
                            className="w-3.5 h-3.5 rounded-sm border border-slate-300 shrink-0 block"
                            style={{ backgroundColor: p.color }}
                          />
                          {editingColorFor === p.id && (
                            <div className="absolute left-0 top-full mt-1.5 z-20 bg-white border border-slate-200 rounded-lg p-1.5 shadow-sm flex items-center gap-1">
                              {PROJECT_COLOR_PALETTE.map((sw) => (
                                <button
                                  key={sw.hex}
                                  type="button"
                                  onClick={async () => {
                                    await onChangeProjectColor(p.id, sw.hex);
                                    setEditingColorFor(null);
                                  }}
                                  className="w-5 h-5 rounded border border-slate-200"
                                  style={{ backgroundColor: sw.hex }}
                                />
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900">
                            {p.name}
                          </div>
                          <div className="text-xs text-slate-500">
                            <span className="font-mono">{p.code}</span> ·{' '}
                            {p.commune}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                      {formatEur(p.marcheTotalReviseEur)}
                    </td>

                    <td className="py-3.5 px-3 text-right font-mono tabular-nums text-emerald-700 font-medium whitespace-nowrap">
                      {formatEur(p.cumulEaValidesEur)}
                    </td>

                    <td className="py-3.5 px-3 text-right font-mono tabular-nums text-blue-700 font-semibold whitespace-nowrap">
                      {formatEur(p.eaEnCoursEur)}
                    </td>

                    <td className="py-3.5 px-3 min-w-[140px]">
                      <div className="flex items-center gap-2.5">
                        <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${pct}%`,
                              backgroundColor: p.color,
                            }}
                          />
                        </div>
                        <span className="text-xs font-mono tabular-nums font-semibold text-slate-900 w-9 text-right">
                          {pct}%
                        </span>
                      </div>
                    </td>

                    <td className="py-3.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <span
                        className={
                          p.delaiRestantJours < 0
                            ? 'text-rose-700 font-bold'
                            : p.delaiRestantJours <= 15
                            ? 'text-amber-700 font-semibold'
                            : 'text-slate-700'
                        }
                      >
                        {p.delaiRestantJours} j
                      </span>
                    </td>

                    <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2.5">
                        {allowedApps.inasep && onOpenProjectDossier && (
                          <button
                            type="button"
                            onClick={() => onOpenProjectDossier(p.id)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:text-sky-900"
                          >
                            <FolderKanban className="w-3.5 h-3.5" />
                            <span>Gestion</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => startEditProject(p)}
                          className="text-xs font-medium text-blue-700 hover:text-blue-800"
                        >
                          Éditer
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {visibleProjects.length === 0 && (
                <tr>
                  <td
                    colSpan={7}
                    className="py-8 text-center text-sm text-slate-500"
                  >
                    Aucun chantier actif enregistré.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
