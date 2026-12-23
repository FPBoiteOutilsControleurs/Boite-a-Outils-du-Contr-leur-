import React from 'react';
import {
  GanttChartSquare,
  CheckSquare,
  Calendar,
  NotebookPen,
  Settings,
  LogOut,
  Save,
  X,
} from 'lucide-react';
import {
  AllowedAppsMap,
  ControllerProfile,
  ModuleTab,
  Project,
} from '../types';
import { DEFAULT_ALL_APPS } from '../utils/accessControl';

interface SidebarProps {
  activeTab: ModuleTab;
  activeLiveAppId?: 'jtd' | 'inasep' | 'sitesnap' | null;
  onOpenLiveApp?: (id: 'jtd' | 'inasep' | 'sitesnap') => void;
  onSelectTab: (tab: ModuleTab) => void;
  projects: Project[];
  selectedProjectId: string;
  onSelectProject: (id: string) => void;
  onExportBackup: () => void;
  localBackupFolderName?: string | null;
  localBackupNeedsReactivation?: boolean;
  onReactivateLocalBackup?: () => void;
  onSignOut: () => void;
  controller: ControllerProfile;
  allowedApps?: AllowedAppsMap;
  allowedAppsCount?: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

type NavGroup = 'chantiers' | 'outils';
type SidebarItemId = ModuleTab | 'photos';

interface NavItemConfig {
  id: SidebarItemId;
  label: string;
  group: NavGroup;
  icon?: React.ComponentType<{ className?: string }>;
  imageSrc?: string;
  imageBgClass?: string;
  imageClassName?: string;
  iconTileClass: string;
  inactiveSurfaceClass: string;
  inactiveHoverClass: string;
  activeBgClass: string;
  activeRingClass: string;
  activeIconClass: string;
  activeDotClass: string;
}

const NAV_ITEMS: NavItemConfig[] = [
  {
    id: 'jdt',
    label: 'Mes JDT',
    group: 'chantiers',
    imageSrc: 'app-icons/jdt-icon.svg',
    imageBgClass: 'bg-[#085499]',
    iconTileClass: 'ring-1 ring-blue-300/30',
    inactiveSurfaceClass: 'bg-blue-500/[0.07] border-blue-400/20 border-l-blue-500',
    inactiveHoverClass: 'hover:bg-blue-500/[0.14] hover:border-blue-400/40',
    activeBgClass: 'bg-gradient-to-r from-blue-800/85 to-blue-900/75 shadow-sm shadow-blue-950/60',
    activeRingClass: 'ring-1 ring-blue-300/40 border-l-blue-300',
    activeIconClass: 'ring-1 ring-white/50 shadow-xs',
    activeDotClass: 'bg-blue-300',
  },
  {
    id: 'project-controler',
    label: 'Les Chantiers',
    group: 'chantiers',
    imageSrc: 'app-icons/project-controler-icon.png',
    imageBgClass: 'bg-[#eef3f8]',
    iconTileClass: 'ring-1 ring-rose-300/35',
    inactiveSurfaceClass: 'bg-rose-500/[0.07] border-rose-400/20 border-l-rose-400/90',
    inactiveHoverClass: 'hover:bg-rose-500/[0.14] hover:border-rose-400/40',
    activeBgClass: 'bg-gradient-to-r from-rose-900/80 to-rose-950/75 shadow-sm shadow-rose-950/60',
    activeRingClass: 'ring-1 ring-rose-300/40 border-l-rose-300',
    activeIconClass: 'ring-1 ring-white/50 shadow-xs',
    activeDotClass: 'bg-rose-300',
  },
  {
    id: 'photos',
    label: 'Photos',
    group: 'chantiers',
    imageSrc: 'app-icons/appli-photo-icon-light.svg',
    imageBgClass: 'bg-[#f4f7fb]',
    iconTileClass: 'ring-1 ring-orange-300/35',
    inactiveSurfaceClass: 'bg-orange-500/[0.08] border-orange-400/25 border-l-orange-500',
    inactiveHoverClass: 'hover:bg-orange-500/[0.15] hover:border-orange-400/45',
    activeBgClass: 'bg-gradient-to-r from-orange-800/80 to-orange-950/75 shadow-sm shadow-orange-950/60',
    activeRingClass: 'ring-1 ring-orange-300/40 border-l-orange-300',
    activeIconClass: 'ring-1 ring-white/50 shadow-xs',
    activeDotClass: 'bg-orange-300',
  },
  {
    id: 'remarques',
    label: 'Remarques',
    group: 'chantiers',
    imageSrc: 'src/assets/images/remarques_app_icon_1797836897807.jpg',
    imageBgClass: 'bg-[#087f7c]',
    imageClassName: 'w-full h-full object-cover scale-[1.34]',
    iconTileClass: 'ring-1 ring-teal-300/30',
    inactiveSurfaceClass: 'bg-teal-500/[0.07] border-teal-400/20 border-l-teal-400',
    inactiveHoverClass: 'hover:bg-teal-500/[0.14] hover:border-teal-400/40',
    activeBgClass: 'bg-gradient-to-r from-teal-800/85 to-teal-900/75 shadow-sm shadow-teal-950/60',
    activeRingClass: 'ring-1 ring-teal-300/40 border-l-teal-300',
    activeIconClass: 'ring-1 ring-white/50 shadow-xs',
    activeDotClass: 'bg-teal-300',
  },
  {
    id: 'calendar',
    label: 'Calendrier',
    group: 'outils',
    icon: Calendar,
    iconTileClass: 'bg-purple-500/20 text-purple-300 border border-purple-400/25',
    inactiveSurfaceClass: 'bg-purple-500/[0.07] border-purple-400/20 border-l-purple-400/90',
    inactiveHoverClass: 'hover:bg-purple-500/[0.14] hover:border-purple-400/40',
    activeBgClass: 'bg-gradient-to-r from-purple-800/80 to-purple-950/75 shadow-sm shadow-purple-950/60',
    activeRingClass: 'ring-1 ring-purple-300/40 border-l-purple-300',
    activeIconClass: 'bg-purple-500/30 text-white border border-purple-300/40',
    activeDotClass: 'bg-purple-300',
  },
  {
    id: 'todo',
    label: 'To-Do',
    group: 'outils',
    icon: CheckSquare,
    iconTileClass: 'bg-indigo-500/20 text-indigo-300 border border-indigo-400/25',
    inactiveSurfaceClass: 'bg-indigo-500/[0.07] border-indigo-400/20 border-l-indigo-400',
    inactiveHoverClass: 'hover:bg-indigo-500/[0.14] hover:border-indigo-400/40',
    activeBgClass: 'bg-gradient-to-r from-indigo-800/85 to-indigo-950/75 shadow-sm shadow-indigo-950/60',
    activeRingClass: 'ring-1 ring-indigo-300/40 border-l-indigo-300',
    activeIconClass: 'bg-indigo-500/30 text-white border border-indigo-300/40',
    activeDotClass: 'bg-indigo-300',
  },
  {
    id: 'notes',
    label: 'Prise de notes',
    group: 'outils',
    icon: NotebookPen,
    iconTileClass: 'bg-yellow-500/20 text-yellow-200 border border-yellow-400/30',
    inactiveSurfaceClass: 'bg-yellow-400/[0.06] border-yellow-300/20 border-l-yellow-400/90',
    inactiveHoverClass: 'hover:bg-yellow-400/[0.13] hover:border-yellow-300/35',
    activeBgClass: 'bg-gradient-to-r from-yellow-700/75 to-amber-950/75 shadow-sm shadow-amber-950/60',
    activeRingClass: 'ring-1 ring-yellow-300/40 border-l-yellow-300',
    activeIconClass: 'bg-yellow-500/30 text-white border border-yellow-300/40',
    activeDotClass: 'bg-yellow-300',
  },
  {
    id: 'planning',
    label: 'Planning',
    group: 'outils',
    icon: GanttChartSquare,
    iconTileClass: 'bg-lime-500/20 text-lime-300 border border-lime-400/25',
    inactiveSurfaceClass: 'bg-lime-500/[0.07] border-lime-400/20 border-l-lime-400/90',
    inactiveHoverClass: 'hover:bg-lime-500/[0.14] hover:border-lime-400/40',
    activeBgClass: 'bg-gradient-to-r from-lime-800/75 to-lime-950/75 shadow-sm shadow-lime-950/60',
    activeRingClass: 'ring-1 ring-lime-300/40 border-l-lime-300',
    activeIconClass: 'bg-lime-500/30 text-white border border-lime-300/40',
    activeDotClass: 'bg-lime-300',
  },
];

const SETTINGS_NAV_ITEM: NavItemConfig = {
  id: 'connector',
  label: 'Paramètres',
  group: 'outils',
  icon: Settings,
  iconTileClass: 'bg-slate-400/20 text-slate-200 border border-slate-300/25',
  inactiveSurfaceClass: 'bg-slate-400/[0.06] border-slate-300/15 border-l-slate-400',
  inactiveHoverClass: 'hover:bg-slate-300/[0.12] hover:border-slate-300/30',
  activeBgClass: 'bg-gradient-to-r from-slate-700/85 to-slate-800/80 shadow-sm shadow-slate-950/60',
  activeRingClass: 'ring-1 ring-slate-300/35 border-l-slate-200',
  activeIconClass: 'bg-slate-500/35 text-white border border-slate-300/35',
  activeDotClass: 'bg-slate-200',
};

const getInitials = (name: string): string => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'FP';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  activeLiveAppId = null,
  onOpenLiveApp,
  onSelectTab,
  projects,
  selectedProjectId,
  onSelectProject,
  onExportBackup,
  localBackupFolderName,
  localBackupNeedsReactivation,
  onReactivateLocalBackup,
  onSignOut,
  controller,
  allowedApps = DEFAULT_ALL_APPS,
  mobileOpen,
  onCloseMobile,
}) => {
  const visibleNavItems = NAV_ITEMS.filter((item) => {
    if (item.id === 'jdt') return allowedApps.jtd;
    if (item.id === 'project-controler') return allowedApps.inasep;
    if (item.id === 'photos') return allowedApps.sitesnap && Boolean(onOpenLiveApp);
    if (item.id === 'remarques') return allowedApps.remarques;
    if (item.id === 'planning') return allowedApps.planning;
    if (item.id === 'todo') return allowedApps.todo;
    if (item.id === 'calendar') return allowedApps.calendar;
    if (item.id === 'notes') return allowedApps.notes;
    return true;
  });
  const activeProject =
    selectedProjectId === 'all'
      ? null
      : projects.find((p) => p.id === selectedProjectId) ?? null;

  const SettingsIcon = SETTINGS_NAV_ITEM.icon!;
  const isSettingsActive = !activeLiveAppId && activeTab === SETTINGS_NAV_ITEM.id;

  const content = (
    <div className="flex h-full flex-col bg-gradient-to-b from-[#071430] via-[#0B1F4D] to-[#08173A] text-slate-100 border-r border-blue-950/80 w-68 shrink-0 select-none">
      {/* Brand Header */}
      <div className="flex items-center justify-between px-4 py-4 border-b border-white/10">
        <button
          type="button"
          onClick={() => {
            onSelectTab('overview');
            onCloseMobile();
          }}
          title="Retour à l'accueil B.O.C"
          className="group flex items-center gap-3 min-w-0 text-left rounded-xl p-1 -m-1 hover:bg-white/[0.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 transition-colors cursor-pointer"
        >
          <div className="w-11 h-11 rounded-xl overflow-hidden ring-1 ring-sky-300/40 group-hover:ring-amber-400/80 shadow-md shadow-blue-950/70 bg-[#0A4AB2] shrink-0 transition-all">
            <img
              src="src/assets/images/boc_travaux_emblem_v3_1798018384356.jpg"
              alt="Logo B.O.C"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="min-w-0">
            <span className="font-display text-lg font-extrabold tracking-tight text-white whitespace-nowrap block leading-tight">
              B.O.C
            </span>
            <span className="text-[11px] font-medium text-sky-200/80 truncate block">
              Boîte à Outils · Contrôleur
            </span>
          </div>
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Fermer le menu"
          className="lg:hidden p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Perimeter Selector */}
      <div className="px-4 py-3.5 border-b border-white/10">
        <div className="rounded-xl bg-white/[0.06] border border-white/10 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="project-filter"
              className="block text-[11px] font-semibold text-sky-200/90"
            >
              Périmètre chantier
            </label>
            {activeProject && (
              <span
                className="w-2.5 h-2.5 rounded-sm shrink-0 ring-1 ring-white/40"
                style={{ backgroundColor: activeProject.color }}
                aria-hidden="true"
              />
            )}
          </div>
          <select
            id="project-filter"
            value={selectedProjectId}
            onChange={(e) => onSelectProject(e.target.value)}
            className="w-full rounded-lg border border-white/15 bg-[#0D2558] px-2.5 py-2 text-xs font-medium text-white focus:outline-none focus:ring-2 focus:ring-cyan-400 focus:border-transparent transition-colors cursor-pointer"
          >
            <option value="all" className="bg-[#0B1F4D] text-white">
              Tous les chantiers ({projects.length})
            </option>
            {projects.map((proj) => (
              <option
                key={proj.id}
                value={proj.id}
                className="bg-[#0B1F4D] text-white"
              >
                {proj.code} — {proj.commune}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Main Navigation */}
      <nav
        className="flex-1 px-3 py-3.5 flex flex-col justify-between gap-4 overflow-y-auto"
        aria-label="Navigation principale"
      >
        <div className="space-y-4">
          {(['chantiers', 'outils'] as const).map((groupKey) => {
            const groupItems = visibleNavItems.filter((item) => item.group === groupKey);
            if (groupItems.length === 0) return null;
            return (
              <div
                key={groupKey}
                className={
                  groupKey === 'outils'
                    ? 'space-y-2 pt-3 border-t border-white/15'
                    : 'space-y-2'
                }
              >
                {groupItems.map((item) => {
                  const Icon = item.icon;
                  const isActive =
                    item.id === 'photos'
                      ? activeLiveAppId === 'sitesnap'
                      : !activeLiveAppId && activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        if (item.id === 'photos') {
                          onOpenLiveApp?.('sitesnap');
                        } else {
                          onSelectTab(item.id);
                        }
                        onCloseMobile();
                      }}
                      className={`group w-full flex items-center gap-3 px-2.5 py-2 rounded-xl text-[13px] font-semibold tracking-tight transition-all duration-150 whitespace-nowrap text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
                        isActive
                          ? `${item.activeBgClass} ${item.activeRingClass} text-white border border-white/15 border-l-[3px]`
                          : `${item.inactiveSurfaceClass} ${item.inactiveHoverClass} border border-l-[3px] text-slate-100/90 hover:text-white`
                      }`}
                    >
                      {item.imageSrc ? (
                        <span
                          className={`w-[30px] h-[30px] rounded-lg overflow-hidden shrink-0 transition-transform duration-150 ${
                            item.imageBgClass || 'bg-white'
                          } ${
                            isActive
                              ? `${item.activeIconClass} scale-[1.03]`
                              : `${item.iconTileClass} group-hover:scale-[1.03]`
                          }`}
                        >
                          <img
                            src={item.imageSrc}
                            alt=""
                            aria-hidden="true"
                            referrerPolicy="no-referrer"
                            className={item.imageClassName || 'w-full h-full object-cover'}
                          />
                        </span>
                      ) : (
                        <span
                          className={`w-[30px] h-[30px] flex items-center justify-center rounded-lg transition-colors duration-150 shrink-0 ${
                            isActive ? item.activeIconClass : item.iconTileClass
                          }`}
                        >
                          {Icon && <Icon className="w-4 h-4 stroke-[2]" />}
                        </span>
                      )}
                      <span className="truncate flex-1">
                        {item.label}
                      </span>
                      {isActive && (
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 mr-0.5 ${item.activeDotClass}`}
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>

        <div className="pt-3 border-t border-white/15">
          <button
            type="button"
            onClick={() => {
              onSelectTab('connector');
              onCloseMobile();
            }}
            className={`group w-full flex items-center gap-3 px-2.5 py-2 rounded-xl text-[13px] font-semibold tracking-tight transition-all duration-150 whitespace-nowrap text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 ${
              isSettingsActive
                ? `${SETTINGS_NAV_ITEM.activeBgClass} ${SETTINGS_NAV_ITEM.activeRingClass} text-white border border-white/15 border-l-[3px]`
                : `${SETTINGS_NAV_ITEM.inactiveSurfaceClass} ${SETTINGS_NAV_ITEM.inactiveHoverClass} border border-l-[3px] text-slate-200/90 hover:text-white`
            }`}
          >
            <span
              className={`w-[30px] h-[30px] flex items-center justify-center rounded-lg transition-colors duration-150 shrink-0 ${
                isSettingsActive
                  ? SETTINGS_NAV_ITEM.activeIconClass
                  : SETTINGS_NAV_ITEM.iconTileClass
              }`}
            >
              <SettingsIcon className="w-4 h-4 stroke-[2]" />
            </span>
            <span className="truncate flex-1">{SETTINGS_NAV_ITEM.label}</span>
            {isSettingsActive && (
              <span
                className={`w-2 h-2 rounded-full shrink-0 mr-0.5 ${SETTINGS_NAV_ITEM.activeDotClass}`}
                aria-hidden="true"
              />
            )}
          </button>
        </div>
      </nav>

      {/* Controller Footer Card */}
      <div className="p-3.5 border-t border-white/10 space-y-2.5">
        <div className="rounded-xl bg-white/[0.06] border border-white/10 p-3 space-y-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-amber-400 to-orange-500 text-slate-950 font-display font-extrabold text-xs flex items-center justify-center shrink-0 shadow-xs">
              {getInitials(controller.displayName)}
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="text-xs font-semibold text-white truncate">
                {controller.displayName}
              </div>
              <div className="text-[11px] text-sky-200/70 truncate">
                {controller.email}
              </div>
            </div>
          </div>

          {localBackupFolderName && localBackupNeedsReactivation && onReactivateLocalBackup && (
            <button
              type="button"
              onClick={onReactivateLocalBackup}
              className="w-full px-2.5 py-1.5 rounded-lg border border-amber-400/40 bg-amber-400/15 text-[11px] font-medium text-amber-200 hover:bg-amber-400/25 transition-colors text-left truncate"
              title={`Réactiver la sauvegarde auto dans « ${localBackupFolderName} »`}
            >
              Réactiver dossier · {localBackupFolderName}
            </button>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onExportBackup}
              title={
                localBackupFolderName
                  ? `Sauvegarder dans « ${localBackupFolderName} »`
                  : 'Télécharger une sauvegarde B.O.C (.JSON)'
              }
              className="flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg border border-white/15 bg-white/[0.07] text-xs font-medium text-slate-100 hover:bg-white/15 hover:text-white transition-colors whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5 shrink-0 text-cyan-300" />
              <span>Sauvegarder</span>
            </button>

            <button
              type="button"
              onClick={onSignOut}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg border border-white/15 bg-white/[0.07] text-xs font-medium text-slate-200 hover:bg-red-500/20 hover:border-red-400/40 hover:text-red-200 transition-colors whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0 text-amber-300" />
              <span>Quitter</span>
            </button>
          </div>
        </div>

        <p className="text-[11px] text-sky-200/55 text-center font-medium">
          B.O.C By F.Pirquin
        </p>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block h-screen sticky top-0 shrink-0">
        {content}
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full shadow-2xl">{content}</div>
        </div>
      )}
    </>
  );
};
