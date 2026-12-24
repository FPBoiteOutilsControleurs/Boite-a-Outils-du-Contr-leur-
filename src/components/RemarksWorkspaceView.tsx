import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRightLeft,
  Camera,
  CheckCircle2,
  ChevronDown,
  CornerDownRight,
  FileSpreadsheet,
  Filter,
  FolderPlus,
  Image as ImageIcon,
  Link2,
  Lock,
  Pencil,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { PROJECT_COLOR_PALETTE } from '../data/initialData';
import {
  ConductorGrant,
  PcCarnetState,
  PcTroncon,
  Project,
  SiteRemark,
  SiteRemarkActorRole,
  SiteRemarkStatus,
} from '../types';
import {
  compressRemarkPhotoToDataUrl,
  formatDateFrShort,
  formatRemarkCode,
  REMARK_STATUS_META,
  sortSiteRemarks,
  todayIsoLocal,
} from '../utils/siteRemarks';
import { exportSiteRemarksToExcel } from '../utils/siteRemarksExcelExport';
import { getLocalRemarkPhotoIds } from '../utils/localRemarkPhotos';
import { ConductorAccessModal } from './ConductorAccessModal';
import { PhotoSyncModal } from './PhotoSyncModal';
import { CheckCvPanel } from './CheckCvPanel';
import { mergeCheckCvRows } from '../utils/checkCv';

interface RemarksWorkspaceViewProps {
  role: SiteRemarkActorRole;
  actorName: string;
  actorEmail: string;
  ownerUid?: string;
  initialPhotoSyncCode?: string;
  onClearPhotoSyncCode?: () => void;
  onPhotoSynced?: (ownerUid: string, photoId: string, dataUrl: string) => void;
  projects: Project[];
  selectedProjectId: string;
  onSelectProject: (projectId: string) => void;
  remarks: SiteRemark[];
  onLoadPhoto: (ownerUid: string, photoId: string) => Promise<string | null>;
  onCreateRemark?: (input: {
    projectId: string;
    location: string;
    createdDate: string;
    createdText: string;
    photoDataUrl?: string | null;
    parentRemark?: SiteRemark | null;
  }) => Promise<void>;
  onLiftRemark: (input: {
    remark: SiteRemark;
    resolutionDate: string;
    resolutionText: string;
    photoDataUrl?: string | null;
    role: SiteRemarkActorRole;
  }) => Promise<void>;
  onValidateChain?: (remark: SiteRemark) => Promise<void>;
  onUpdateRemark?: (input: {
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
  }) => Promise<void>;
  onDeleteRemark?: (remark: SiteRemark) => Promise<void>;
  onUpsertProject?: (
    project: Omit<Project, 'id'> & { id?: string }
  ) => Promise<string | null | void>;
  conductorGrants?: ConductorGrant[];
  onSaveConductorGrant?: (input: {
    projectId: string;
    conductorEmail: string;
    conductorName: string;
    allowRemarks: boolean;
    allowJdt: boolean;
    jdtRole?: 'none' | 'co-redacteur' | 'controleur';
    enabled: boolean;
    expiresDate: string;
  }) => Promise<void>;
  onToggleConductorGrantEnabled?: (
    grant: ConductorGrant,
    enabled: boolean
  ) => Promise<void>;
  onUpdateConductorGrantExpiry?: (
    grant: ConductorGrant,
    expiresDate: string
  ) => Promise<void>;
  onDeleteConductorGrant?: (grant: ConductorGrant) => Promise<void>;
  archivedProjectIds?: string[];
  canGrantRemarks?: boolean;
  canGrantJdt?: boolean;
  pcTroncons?: PcTroncon[];
  pcCarnetStates?: PcCarnetState[];
  onSaveCheckCvState?: (state: PcCarnetState) => Promise<void>;
  onSaveCheckCvStatesBatch?: (states: PcCarnetState[]) => Promise<void>;
  onDeleteCheckCvState?: (stateId: string) => Promise<void>;
}

type StatusFilter = 'all' | 'open' | 'a_corriger' | 'levee' | 'cloturee';

interface PhotoThumbProps {
  ownerUid: string;
  photoId: string;
  label: string;
  cacheRef: React.MutableRefObject<Map<string, string | null>>;
  syncVersion?: number;
  onLoadPhoto: (ownerUid: string, photoId: string) => Promise<string | null>;
  onZoom: (src: string, label: string) => void;
  onRequestSync?: () => void;
}

const PhotoThumb: React.FC<PhotoThumbProps> = ({
  ownerUid,
  photoId,
  label,
  cacheRef,
  syncVersion = 0,
  onLoadPhoto,
  onZoom,
  onRequestSync,
}) => {
  const cacheKey = `${ownerUid}:${photoId}`;
  const [src, setSrc] = useState<string | null | undefined>(() =>
    cacheRef.current.has(cacheKey) ? cacheRef.current.get(cacheKey) : undefined
  );

  useEffect(() => {
    if (!photoId) {
      setSrc(null);
      return;
    }
    const cached = cacheRef.current.get(cacheKey);
    if (cached) {
      setSrc(cached);
      return;
    }
    if (cacheRef.current.has(cacheKey) && syncVersion === 0) {
      setSrc(cached ?? null);
      return;
    }
    let active = true;
    void onLoadPhoto(ownerUid, photoId).then((url) => {
      cacheRef.current.set(cacheKey, url);
      if (active) setSrc(url);
    });
    return () => {
      active = false;
    };
  }, [cacheKey, ownerUid, photoId, onLoadPhoto, cacheRef, syncVersion]);

  if (!photoId) return null;
  if (src === undefined) {
    return (
      <div className="w-16 h-16 rounded-lg bg-slate-100 border border-slate-200 animate-pulse shrink-0" />
    );
  }
  if (!src) {
    if (onRequestSync) {
      return (
        <button
          type="button"
          onClick={onRequestSync}
          title="Photo présente sur un autre appareil — cliquez pour transférer depuis le GSM"
          className="w-16 h-16 rounded-lg bg-amber-50 border border-dashed border-amber-300 hover:bg-amber-100 flex flex-col items-center justify-center gap-0.5 text-amber-800 shrink-0 cursor-pointer transition-colors"
        >
          <Smartphone className="w-4 h-4" />
          <span className="text-[9px] font-bold leading-tight text-center px-0.5">
            Sur GSM
          </span>
        </button>
      );
    }
    return (
      <div
        title="Photo locale sur un autre appareil"
        className="w-16 h-16 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0"
      >
        <ImageIcon className="w-4 h-4" />
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onZoom(src, label)}
      title="Agrandir la photo"
      className="group relative w-16 h-16 rounded-lg overflow-hidden border border-slate-200 hover:border-teal-500 shadow-2xs shrink-0 cursor-pointer"
    >
      <img
        src={src}
        alt={label}
        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
      />
    </button>
  );
};

export const RemarksWorkspaceView: React.FC<RemarksWorkspaceViewProps> = ({
  role,
  actorName,
  actorEmail,
  ownerUid,
  initialPhotoSyncCode = '',
  onClearPhotoSyncCode,
  onPhotoSynced,
  projects,
  selectedProjectId,
  onSelectProject,
  remarks,
  onLoadPhoto,
  onCreateRemark,
  onLiftRemark,
  onValidateChain,
  onUpdateRemark,
  onDeleteRemark,
  onUpsertProject,
  conductorGrants = [],
  onSaveConductorGrant,
  onToggleConductorGrantEnabled,
  onUpdateConductorGrantExpiry,
  onDeleteConductorGrant,
  archivedProjectIds = [],
  canGrantRemarks = true,
  canGrantJdt = true,
  pcTroncons = [],
  pcCarnetStates = [],
  onSaveCheckCvState,
  onSaveCheckCvStatesBatch,
  onDeleteCheckCvState,
}) => {
  const isController = role === 'controleur';
  const photoCacheRef = useRef<Map<string, string | null>>(new Map());
  const [viewMode, setViewMode] = useState<'cards' | 'table'>(
    !isController || (selectedProjectId && selectedProjectId !== 'all')
      ? 'table'
      : 'cards'
  );
  const [activeProjectId, setActiveProjectId] = useState<string>(
    selectedProjectId && selectedProjectId !== 'all'
      ? selectedProjectId
      : projects[0]?.id || 'all'
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [innerTab, setInnerTab] = useState<'remarques' | 'check-cv'>('remarques');
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const filterMenuRef = useRef<HTMLDivElement | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedChainId, setHighlightedChainId] = useState<string | null>(null);
  const [zoomedPhoto, setZoomedPhoto] = useState<{ src: string; label: string } | null>(
    null
  );

  // Create remark / Counter-remark modal
  const [createModal, setCreateModal] = useState<{
    open: boolean;
    parentRemark: SiteRemark | null;
  }>({ open: false, parentRemark: null });
  const [createProjectId, setCreateProjectId] = useState('');
  const [createLocation, setCreateLocation] = useState('');
  const [createDate, setCreateDate] = useState(todayIsoLocal());
  const [createText, setCreateText] = useState('');
  const [createPhotoDataUrl, setCreatePhotoDataUrl] = useState<string | null>(null);
  const [createPhotoLoading, setCreatePhotoLoading] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createSaving, setCreateSaving] = useState(false);

  // Lift / close remark modal (Step 2)
  const [liftTarget, setLiftTarget] = useState<SiteRemark | null>(null);
  const [liftDate, setLiftDate] = useState(todayIsoLocal());
  const [liftText, setLiftText] = useState('');
  const [liftPhotoDataUrl, setLiftPhotoDataUrl] = useState<string | null>(null);
  const [liftPhotoLoading, setLiftPhotoLoading] = useState(false);
  const [liftError, setLiftError] = useState<string | null>(null);
  const [liftSaving, setLiftSaving] = useState(false);

  // Controller free-edit modal
  const [editTarget, setEditTarget] = useState<SiteRemark | null>(null);
  const [editLocation, setEditLocation] = useState('');
  const [editStatus, setEditStatus] = useState<SiteRemark['status']>('a_corriger');
  const [editCreatedDate, setEditCreatedDate] = useState(todayIsoLocal());
  const [editCreatedText, setEditCreatedText] = useState('');
  const [editCreatedPhotoDataUrl, setEditCreatedPhotoDataUrl] = useState<string | null>(null);
  const [editRemoveCreatedPhoto, setEditRemoveCreatedPhoto] = useState(false);
  const [editCreatedPhotoLoading, setEditCreatedPhotoLoading] = useState(false);
  const [editResolutionDate, setEditResolutionDate] = useState('');
  const [editResolutionText, setEditResolutionText] = useState('');
  const [editResolutionPhotoDataUrl, setEditResolutionPhotoDataUrl] = useState<string | null>(null);
  const [editRemoveResolutionPhoto, setEditRemoveResolutionPhoto] = useState(false);
  const [editResolutionPhotoLoading, setEditResolutionPhotoLoading] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [editSaving, setEditSaving] = useState(false);

  // New project modal
  const [showNewProject, setShowNewProject] = useState(false);
  const [npCode, setNpCode] = useState('');
  const [npName, setNpName] = useState('');
  const [npCommune, setNpCommune] = useState('');
  const [npColor, setNpColor] = useState(PROJECT_COLOR_PALETTE[0].hex);
  const [npSaving, setNpSaving] = useState(false);

  // Delete confirm & access modal
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [accessModalOpen, setAccessModalOpen] = useState(false);
  const [validatingChainId, setValidatingChainId] = useState<string | null>(null);

  // Excel export modal state
  const [exportModalProjectId, setExportModalProjectId] = useState<string | null>(null);
  const [exportStatuses, setExportStatuses] = useState<Record<SiteRemarkStatus, boolean>>({
    a_corriger: true,
    levee: true,
    cloturee: true,
  });
  const [exportIncludePhotos, setExportIncludePhotos] = useState(true);
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [photoSyncOpen, setPhotoSyncOpen] = useState(Boolean(initialPhotoSyncCode));
  const [localPhotoVersion, setLocalPhotoVersion] = useState(0);
  const [localPhotoIds, setLocalPhotoIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (initialPhotoSyncCode) {
      setPhotoSyncOpen(true);
    }
  }, [initialPhotoSyncCode]);

  useEffect(() => {
    if (!isController || !ownerUid) return;
    let active = true;
    void getLocalRemarkPhotoIds(ownerUid).then((ids) => {
      if (active) setLocalPhotoIds(ids);
    });
    return () => {
      active = false;
    };
  }, [isController, ownerUid, remarks.length, localPhotoVersion]);

  const createCameraRef = useRef<HTMLInputElement | null>(null);
  const createFileRef = useRef<HTMLInputElement | null>(null);
  const liftCameraRef = useRef<HTMLInputElement | null>(null);
  const liftFileRef = useRef<HTMLInputElement | null>(null);
  const editCreatedCamRef = useRef<HTMLInputElement | null>(null);
  const editCreatedFileRef = useRef<HTMLInputElement | null>(null);
  const editResCamRef = useRef<HTMLInputElement | null>(null);
  const editResFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!filterMenuOpen) return;
    const onOutside = (ev: MouseEvent) => {
      if (filterMenuRef.current && !filterMenuRef.current.contains(ev.target as Node)) {
        setFilterMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [filterMenuOpen]);

  useEffect(() => {
    if (!isController) {
      if (projects.length > 0 && !projects.some((p) => p.id === activeProjectId)) {
        setActiveProjectId(projects[0].id);
      }
      setViewMode('table');
    } else if (selectedProjectId && selectedProjectId !== 'all') {
      setActiveProjectId(selectedProjectId);
    }
  }, [isController, projects, activeProjectId, selectedProjectId]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || null,
    [projects, activeProjectId]
  );

  // Metrics per project for card view
  const projectCards = useMemo(() => {
    return projects.map((proj) => {
      const items = remarks.filter((r) => r.projectId === proj.id);
      const aCorriger = items.filter((r) => r.status === 'a_corriger').length;
      const levee = items.filter((r) => r.status === 'levee').length;
      const cloturee = items.filter((r) => r.status === 'cloturee').length;
      const openSorted = sortSiteRemarks(items).filter(
        (r) => r.status !== 'cloturee'
      );
      const oldestOpen = openSorted[0] || null;
      const activeGrantCount = conductorGrants.filter(
        (g) =>
          g.projectId === proj.id &&
          g.enabled &&
          g.allowRemarks &&
          g.expiresAtMs > Date.now()
      ).length;
      return {
        proj,
        total: items.length,
        aCorriger,
        levee,
        cloturee,
        oldestOpen,
        activeGrantCount,
      };
    });
  }, [projects, remarks, conductorGrants]);

  const scopedRemarks = useMemo(() => {
    const base =
      activeProjectId && activeProjectId !== 'all'
        ? remarks.filter((r) => r.projectId === activeProjectId)
        : remarks;
    return sortSiteRemarks(base);
  }, [remarks, activeProjectId]);

  const missingPhotoIds = useMemo(() => {
    if (!isController) return [];
    const target = viewMode === 'cards' ? remarks : scopedRemarks;
    const ids = new Set<string>();
    target.forEach((r) => {
      if (r.createdPhotoId && !localPhotoIds.has(r.createdPhotoId)) {
        ids.add(r.createdPhotoId);
      }
      if (r.resolutionPhotoId && !localPhotoIds.has(r.resolutionPhotoId)) {
        ids.add(r.resolutionPhotoId);
      }
    });
    return Array.from(ids);
  }, [isController, viewMode, remarks, scopedRemarks, localPhotoIds]);

  const chainCounts = useMemo(() => {
    const counts = new Map<string, number>();
    scopedRemarks.forEach((r) => {
      counts.set(r.chainId, (counts.get(r.chainId) || 0) + 1);
    });
    return counts;
  }, [scopedRemarks]);

  const latestInChainMap = useMemo(() => {
    const map = new Map<string, SiteRemark>();
    scopedRemarks.forEach((r) => {
      const prev = map.get(r.chainId);
      if (!prev || r.chainOrder > prev.chainOrder) {
        map.set(r.chainId, r);
      }
    });
    return map;
  }, [scopedRemarks]);

  const kpis = useMemo(() => {
    return {
      aCorriger: scopedRemarks.filter((r) => r.status === 'a_corriger').length,
      levee: scopedRemarks.filter((r) => r.status === 'levee').length,
      cloturee: scopedRemarks.filter((r) => r.status === 'cloturee').length,
    };
  }, [scopedRemarks]);

  const filteredRemarks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedRemarks.filter((r) => {
      if (statusFilter === 'open' && r.status === 'cloturee') return false;
      if (
        statusFilter !== 'all' &&
        statusFilter !== 'open' &&
        r.status !== statusFilter
      ) {
        return false;
      }
      if (!q) return true;
      const proj = projects.find((p) => p.id === r.projectId);
      const hay = `${proj?.code || ''} ${proj?.name || ''} ${r.location} ${r.createdText} ${r.resolutionText} ${r.createdByName} ${r.resolvedByName} R-${String(
        r.chainNumber
      ).padStart(3, '0')}`.toLowerCase();
      return hay.includes(q);
    });
  }, [scopedRemarks, statusFilter, searchQuery, projects]);

  const openCreateModal = (parentRemark: SiteRemark | null = null) => {
    if (!isController) return;
    const lockedProjectId =
      parentRemark?.projectId ||
      (activeProjectId && activeProjectId !== 'all'
        ? activeProjectId
        : projects[0]?.id || '');
    setCreateProjectId(lockedProjectId);
    setCreateLocation(parentRemark?.location || '');
    setCreateDate(todayIsoLocal());
    setCreateText('');
    setCreatePhotoDataUrl(null);
    setCreateError(null);
    setCreateModal({ open: true, parentRemark });
  };

  const openLiftModal = (remark: SiteRemark) => {
    setLiftTarget(remark);
    setLiftDate(todayIsoLocal());
    setLiftText('');
    setLiftPhotoDataUrl(null);
    setLiftError(null);
  };

  const openEditModal = (remark: SiteRemark) => {
    if (!isController || !onUpdateRemark) return;
    setEditTarget(remark);
    setEditLocation(remark.location || '');
    setEditStatus(remark.status);
    setEditCreatedDate(remark.createdDate || todayIsoLocal());
    setEditCreatedText(remark.createdText || '');
    setEditCreatedPhotoDataUrl(null);
    setEditRemoveCreatedPhoto(false);
    setEditResolutionDate(remark.resolutionDate || '');
    setEditResolutionText(remark.resolutionText || '');
    setEditResolutionPhotoDataUrl(null);
    setEditRemoveResolutionPhoto(false);
    setEditError(null);
  };

  const handlePhotoFile = async (
    file: File | undefined,
    setUrl: (u: string | null) => void,
    setLoading: (b: boolean) => void,
    setErr: (m: string | null) => void
  ) => {
    if (!file) return;
    setErr(null);
    setLoading(true);
    try {
      const compressed = await compressRemarkPhotoToDataUrl(file);
      setUrl(compressed);
    } catch (err) {
      setErr(err instanceof Error ? err.message : 'Erreur photo.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmitCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateRemark) return;
    setCreateError(null);
    if (!createProjectId) {
      setCreateError('Veuillez choisir un dossier de chantier.');
      return;
    }
    if (!createText.trim() && !createPhotoDataUrl) {
      setCreateError('Ajoutez au moins une photo ou une remarque texte.');
      return;
    }
    setCreateSaving(true);
    try {
      await onCreateRemark({
        projectId: createProjectId,
        location: createLocation.trim(),
        createdDate: createDate || todayIsoLocal(),
        createdText: createText.trim(),
        photoDataUrl: createPhotoDataUrl,
        parentRemark: createModal.parentRemark,
      });
      if (createPhotoDataUrl) setLocalPhotoVersion((v) => v + 1);
      setCreateModal({ open: false, parentRemark: null });
      if (activeProjectId === 'all') {
        setActiveProjectId(createProjectId);
      }
      setViewMode('table');
    } catch (err) {
      setCreateError(
        err instanceof Error
          ? err.message
          : "Impossible d'enregistrer la remarque."
      );
    } finally {
      setCreateSaving(false);
    }
  };

  const handleSubmitLift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!liftTarget) return;
    setLiftError(null);
    if (!isController && !liftText.trim()) {
      setLiftError('Décrivez la correction effectuée.');
      return;
    }
    if (isController && !liftText.trim() && !liftPhotoDataUrl) {
      setLiftError('Ajoutez au moins une contre-photo ou une contre-remarque.');
      return;
    }
    setLiftSaving(true);
    try {
      const nextPhoto = isController ? liftPhotoDataUrl : null;
      await onLiftRemark({
        remark: liftTarget,
        resolutionDate: liftDate || todayIsoLocal(),
        resolutionText: liftText.trim(),
        photoDataUrl: nextPhoto,
        role,
      });
      if (nextPhoto) setLocalPhotoVersion((v) => v + 1);
      setLiftTarget(null);
    } catch (err) {
      setLiftError(
        err instanceof Error
          ? err.message
          : "Impossible d'enregistrer la levée."
      );
    } finally {
      setLiftSaving(false);
    }
  };

  const handleSubmitEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget || !onUpdateRemark) return;
    setEditError(null);
    const hasCreated =
      Boolean(editCreatedText.trim()) ||
      Boolean(editCreatedPhotoDataUrl) ||
      (Boolean(editTarget.createdPhotoId) && !editRemoveCreatedPhoto);
    if (!hasCreated) {
      setEditError('La remarque initiale doit contenir un texte ou une photo.');
      return;
    }
    setEditSaving(true);
    try {
      await onUpdateRemark({
        remark: editTarget,
        location: editLocation.trim(),
        status: editStatus,
        createdDate: editCreatedDate || todayIsoLocal(),
        createdText: editCreatedText.trim(),
        createdPhotoDataUrl: editCreatedPhotoDataUrl,
        removeCreatedPhoto: editRemoveCreatedPhoto,
        resolutionDate: editResolutionDate,
        resolutionText: editResolutionText.trim(),
        resolutionPhotoDataUrl: editResolutionPhotoDataUrl,
        removeResolutionPhoto: editRemoveResolutionPhoto,
      });
      if (
        editCreatedPhotoDataUrl ||
        editRemoveCreatedPhoto ||
        editResolutionPhotoDataUrl ||
        editRemoveResolutionPhoto
      ) {
        setLocalPhotoVersion((v) => v + 1);
      }
      setEditTarget(null);
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : 'Impossible de modifier la remarque.'
      );
    } finally {
      setEditSaving(false);
    }
  };

  const handleSubmitNewProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpsertProject || !npCode.trim() || !npName.trim()) return;
    setNpSaving(true);
    try {
      const createdId = await onUpsertProject({
        code: npCode.trim(),
        name: npName.trim(),
        commune: npCommune.trim() || 'Chantier',
        color: npColor,
        marcheTotalReviseEur: 0,
        cumulEaValidesEur: 0,
        eaEnCoursEur: 0,
        eaEnCoursCoche: false,
        delaiRestantJours: 60,
        startDate: todayIsoLocal(),
        contractualEndDate: '',
        estimatedEndDate: '',
      });
      setShowNewProject(false);
      setNpCode('');
      setNpName('');
      setNpCommune('');
      if (typeof createdId === 'string' && createdId) {
        setActiveProjectId(createdId);
        onSelectProject(createdId);
        setViewMode('table');
      }
    } finally {
      setNpSaving(false);
    }
  };

  const handleValidateChain = async (remark: SiteRemark) => {
    if (!onValidateChain) return;
    setValidatingChainId(remark.chainId);
    try {
      await onValidateChain(remark);
    } finally {
      setValidatingChainId(null);
    }
  };

  const jumpToChain = (chainId: string) => {
    setHighlightedChainId(chainId);
    window.setTimeout(() => {
      setHighlightedChainId((cur) => (cur === chainId ? null : cur));
    }, 3000);
  };

  const openExportModal = (projectId: string) => {
    setExportModalProjectId(projectId);
    setExportStatuses({
      a_corriger: true,
      levee: true,
      cloturee: true,
    });
    setExportIncludePhotos(true);
    setExportError(null);
  };

  const exportTargetProject = useMemo(
    () =>
      exportModalProjectId && exportModalProjectId !== 'all'
        ? projects.find((p) => p.id === exportModalProjectId) || null
        : null,
    [exportModalProjectId, projects]
  );

  const exportTargetRemarks = useMemo(() => {
    if (!exportModalProjectId) return [];
    return exportModalProjectId === 'all'
      ? remarks
      : remarks.filter((r) => r.projectId === exportModalProjectId);
  }, [exportModalProjectId, remarks]);

  const exportStatusCounts = useMemo(() => {
    return {
      a_corriger: exportTargetRemarks.filter((r) => r.status === 'a_corriger').length,
      levee: exportTargetRemarks.filter((r) => r.status === 'levee').length,
      cloturee: exportTargetRemarks.filter((r) => r.status === 'cloturee').length,
    };
  }, [exportTargetRemarks]);

  const selectedExportStatusList = useMemo(
    () =>
      (['a_corriger', 'levee', 'cloturee'] as SiteRemarkStatus[]).filter(
        (st) => exportStatuses[st]
      ),
    [exportStatuses]
  );

  const exportMatchCount = useMemo(
    () =>
      exportTargetRemarks.filter((r) => exportStatuses[r.status]).length,
    [exportTargetRemarks, exportStatuses]
  );

  const handleRunExcelExport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!exportModalProjectId) return;
    setExportError(null);
    if (selectedExportStatusList.length === 0) {
      setExportError('Sélectionnez au moins un statut à exporter.');
      return;
    }
    if (exportMatchCount === 0) {
      setExportError('Aucune remarque ne correspond aux statuts cochés.');
      return;
    }
    setExportBusy(true);
    try {
      await exportSiteRemarksToExcel({
        project: exportTargetProject,
        projects,
        remarks,
        selectedStatuses: selectedExportStatusList,
        actorName,
        includePhotos: exportIncludePhotos,
        onLoadPhoto: async (ownerUid, photoId) => {
          const key = `${ownerUid}:${photoId}`;
          if (photoCacheRef.current.has(key)) {
            return photoCacheRef.current.get(key) ?? null;
          }
          const loaded = await onLoadPhoto(ownerUid, photoId);
          photoCacheRef.current.set(key, loaded);
          return loaded;
        },
      });
      setExportModalProjectId(null);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : "Erreur lors de l'export Excel."
      );
    } finally {
      setExportBusy(false);
    }
  };

  const renderExportModal = () => {
    if (!exportModalProjectId) return null;
    const statusOptions: {
      id: SiteRemarkStatus;
      label: string;
      desc: string;
      dot: string;
      activeClass: string;
      count: number;
    }[] = [
      {
        id: 'a_corriger',
        label: 'À corriger',
        desc: 'Remarques ouvertes en attente de correction',
        dot: 'bg-rose-500',
        activeClass: 'border-rose-300 bg-rose-50/70',
        count: exportStatusCounts.a_corriger,
      },
      {
        id: 'levee',
        label: 'Levées (à valider)',
        desc: 'Levées signalées par le conducteur',
        dot: 'bg-amber-500',
        activeClass: 'border-amber-300 bg-amber-50/70',
        count: exportStatusCounts.levee,
      },
      {
        id: 'cloturee',
        label: 'Clôturées',
        desc: 'Remarques validées et clôturées',
        dot: 'bg-emerald-500',
        activeClass: 'border-emerald-300 bg-emerald-50/70',
        count: exportStatusCounts.cloturee,
      },
    ];

    return (
      <div className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4">
        <form
          onSubmit={handleRunExcelExport}
          className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden"
        >
          <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <FileSpreadsheet className="w-5 h-5 text-emerald-700 shrink-0" />
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-slate-900">
                  Exporter les remarques en Excel
                </h2>
                <p className="text-[11px] text-slate-500 truncate">
                  {exportTargetProject
                    ? `${exportTargetProject.code} — ${exportTargetProject.name}`
                    : 'Tous les chantiers'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setExportModalProjectId(null)}
              className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-5 space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800">
                  Statuts à inclure (1, 2 ou 3)
                </span>
                <div className="flex items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() =>
                      setExportStatuses({
                        a_corriger: true,
                        levee: true,
                        cloturee: true,
                      })
                    }
                    className="font-semibold text-teal-700 hover:underline cursor-pointer"
                  >
                    Tous
                  </button>
                  <span className="text-slate-300">·</span>
                  <button
                    type="button"
                    onClick={() =>
                      setExportStatuses({
                        a_corriger: true,
                        levee: true,
                        cloturee: false,
                      })
                    }
                    className="font-semibold text-slate-600 hover:underline cursor-pointer"
                  >
                    Non clôturées
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {statusOptions.map((opt) => {
                  const checked = exportStatuses[opt.id];
                  return (
                    <label
                      key={opt.id}
                      className={`flex items-center justify-between gap-3 rounded-xl border p-3 transition-colors cursor-pointer ${
                        checked ? opt.activeClass : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setExportStatuses((prev) => ({
                              ...prev,
                              [opt.id]: e.target.checked,
                            }))
                          }
                          className="w-4 h-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                            <span className={`w-2 h-2 rounded-full ${opt.dot}`} />
                            <span>{opt.label}</span>
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {opt.desc}
                          </div>
                        </div>
                      </div>
                      <span className="font-mono text-xs font-bold text-slate-700 tabular-nums shrink-0">
                        {opt.count}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <label className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-xs text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={exportIncludePhotos}
                onChange={(e) => setExportIncludePhotos(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
              />
              <span>Inclure les miniatures photo dans le fichier Excel</span>
            </label>

            {exportError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
                {exportError}
              </div>
            )}
          </div>

          <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-600">
              {exportMatchCount} remarque{exportMatchCount > 1 ? 's' : ''} sélectionnée{exportMatchCount > 1 ? 's' : ''}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setExportModalProjectId(null)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-white cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={exportBusy || selectedExportStatusList.length === 0 || exportMatchCount === 0}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-xs font-bold text-white cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>{exportBusy ? 'Export…' : 'Exporter (.xlsx)'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    );
  };

  // =========================================================================
  // VIEW 1: CARTES CHANTIERS (Contrôleur)
  // =========================================================================
  if (isController && viewMode === 'cards') {
    return (
      <div className="space-y-5">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-display font-bold text-slate-900">
              Remarques de chantier
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveProjectId('all');
                onSelectProject('all');
                setViewMode('table');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
            >
              Tout voir ({remarks.length})
            </button>
            {ownerUid && (
              <button
                type="button"
                onClick={() => setPhotoSyncOpen(true)}
                title="Transférer les photos locales en direct du GSM vers le PC (QR code / code 6 chiffres)"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-xs font-bold text-indigo-800 cursor-pointer"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                <span>Transférer photos</span>
                {missingPhotoIds.length > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-indigo-600 text-white text-[10px] font-bold">
                    {missingPhotoIds.length}
                  </span>
                )}
              </button>
            )}
            {onSaveConductorGrant && (
              <button
                type="button"
                onClick={() => setAccessModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 text-xs font-bold text-teal-800 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                Accès conducteur
              </button>
            )}
            {onUpsertProject && (
              <button
                type="button"
                onClick={() => setShowNewProject(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-xs font-bold text-white cursor-pointer shadow-xs"
              >
                <FolderPlus className="w-4 h-4" />
                Nouveau chantier
              </button>
            )}
          </div>
        </div>

        {projectCards.length === 0 ? (
          <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center space-y-3">
            <p className="text-sm font-medium text-slate-600">
              Aucun dossier de chantier disponible pour le moment.
            </p>
            {onUpsertProject && (
              <button
                type="button"
                onClick={() => setShowNewProject(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-xs font-bold text-white cursor-pointer"
              >
                <FolderPlus className="w-4 h-4" />
                Créer un chantier
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {projectCards.map(({ proj, total, aCorriger, levee, cloturee, oldestOpen, activeGrantCount }) => (
              <div
                key={proj.id}
                role="button"
                tabIndex={0}
                onClick={() => {
                  setActiveProjectId(proj.id);
                  onSelectProject(proj.id);
                  setViewMode('table');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setActiveProjectId(proj.id);
                    onSelectProject(proj.id);
                    setViewMode('table');
                  }
                }}
                className="group text-left bg-white rounded-2xl border border-slate-200 hover:border-teal-400 p-4 shadow-xs hover:shadow-md transition-all cursor-pointer flex flex-col gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span
                      className="w-3.5 h-3.5 rounded-md shrink-0 ring-2 ring-slate-100 mt-0.5"
                      style={{ backgroundColor: proj.color }}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-500 break-words">
                        {proj.code}
                      </div>
                      <h2 className="text-sm font-bold text-slate-900 leading-snug break-words group-hover:text-teal-700 transition-colors">
                        {proj.name}
                      </h2>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {activeGrantCount > 0 && (
                      <span
                        title="Accès conducteur actif"
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-teal-50 border border-teal-200 text-[10px] font-bold text-teal-800"
                      >
                        <ShieldCheck className="w-3 h-3" />
                        {activeGrantCount}
                      </span>
                    )}
                    {total > 0 && (
                      <button
                        type="button"
                        title="Exporter les remarques de ce chantier en Excel"
                        onClick={(e) => {
                          e.stopPropagation();
                          openExportModal(proj.id);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[10px] font-bold text-emerald-800 transition-colors cursor-pointer"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        <span>Excel</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="text-xs text-slate-500 leading-snug break-words">
                  {proj.commune}
                </div>

                <div className="grid grid-cols-3 gap-2 pt-1 mt-auto">
                  <div className="rounded-lg bg-rose-50 border border-rose-100 px-2.5 py-1.5 text-center">
                    <div className="text-sm font-bold text-rose-700 tabular-nums">
                      {aCorriger}
                    </div>
                    <div className="text-[10px] font-semibold text-rose-600">
                      À corriger
                    </div>
                  </div>
                  <div className="rounded-lg bg-amber-50 border border-amber-100 px-2.5 py-1.5 text-center">
                    <div className="text-sm font-bold text-amber-800 tabular-nums">
                      {levee}
                    </div>
                    <div className="text-[10px] font-semibold text-amber-700">
                      Levées
                    </div>
                  </div>
                  <div className="rounded-lg bg-emerald-50 border border-emerald-100 px-2.5 py-1.5 text-center">
                    <div className="text-sm font-bold text-emerald-700 tabular-nums">
                      {cloturee}
                    </div>
                    <div className="text-[10px] font-semibold text-emerald-600">
                      Clôturées
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                  <span>{total} remarque{total > 1 ? 's' : ''}</span>
                  {oldestOpen ? (
                    <span className="font-semibold text-rose-700">
                      Plus ancienne : {formatDateFrShort(oldestOpen.createdDate)}
                    </span>
                  ) : (
                    <span className="text-emerald-700 font-medium">
                      Aucune ouverte
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* New Project Modal */}
        {showNewProject && onUpsertProject && (
          <div className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4">
            <form
              onSubmit={handleSubmitNewProject}
              className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden"
            >
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">
                  Nouveau dossier de chantier
                </h2>
                <button
                  type="button"
                  onClick={() => setShowNewProject(false)}
                  className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 space-y-3">
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-slate-700">
                    Code / Référence marché *
                  </span>
                  <input
                    required
                    value={npCode}
                    onChange={(e) => setNpCode(e.target.value)}
                    placeholder="Ex. 2026-042"
                    maxLength={64}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-slate-700">
                    Intitulé du chantier *
                  </span>
                  <input
                    required
                    value={npName}
                    onChange={(e) => setNpName(e.target.value)}
                    placeholder="Ex. Égouttage Rue de la Station"
                    maxLength={180}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-slate-700">
                    Commune
                  </span>
                  <input
                    value={npCommune}
                    onChange={(e) => setNpCommune(e.target.value)}
                    placeholder="Ex. Namur"
                    maxLength={100}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </label>
                <div className="space-y-1">
                  <span className="text-[11px] font-semibold text-slate-700 block">
                    Couleur
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {PROJECT_COLOR_PALETTE.map((c) => (
                      <button
                        key={c.hex}
                        type="button"
                        onClick={() => setNpColor(c.hex)}
                        className={`w-6 h-6 rounded-md cursor-pointer ${
                          npColor === c.hex ? 'ring-2 ring-offset-1 ring-slate-900' : ''
                        }`}
                        style={{ backgroundColor: c.hex }}
                        title={c.label}
                      />
                    ))}
                  </div>
                </div>
              </div>
              <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewProject(false)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-white cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={npSaving}
                  className="px-4 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-xs font-bold text-white cursor-pointer"
                >
                  {npSaving ? 'Création…' : 'Créer'}
                </button>
              </div>
            </form>
          </div>
        )}

        {onSaveConductorGrant && onToggleConductorGrantEnabled && onDeleteConductorGrant && (
          <ConductorAccessModal
            open={accessModalOpen}
            onClose={() => setAccessModalOpen(false)}
            projects={projects}
            initialProjectId={activeProjectId}
            archivedProjectIds={archivedProjectIds}
            grants={conductorGrants}
            canGrantRemarks={canGrantRemarks}
            canGrantJdt={canGrantJdt}
            onSaveGrant={onSaveConductorGrant}
            onUpdateGrantExpiry={onUpdateConductorGrantExpiry}
            onToggleGrantEnabled={onToggleConductorGrantEnabled}
            onDeleteGrant={onDeleteConductorGrant}
            senderName={actorName}
            senderEmail={actorEmail}
          />
        )}

        {renderExportModal()}

        {ownerUid && (
          <PhotoSyncModal
            open={photoSyncOpen}
            onClose={() => {
              setPhotoSyncOpen(false);
              onClearPhotoSyncCode?.();
            }}
            ownerUid={ownerUid}
            projectFilter=""
            projectLabel="Tous les chantiers"
            missingPhotoIds={missingPhotoIds}
            initialCode={initialPhotoSyncCode}
            onPhotoReceived={({ ownerUid: targetUid, photoId, dataUrl }) => {
              photoCacheRef.current.set(`${targetUid}:${photoId}`, dataUrl);
              onPhotoSynced?.(targetUid, photoId, dataUrl);
              setLocalPhotoVersion((v) => v + 1);
            }}
          />
        )}
      </div>
    );
  }

  // =========================================================================
  // VIEW 2: TABLEAU DE SUIVI DES REMARQUES
  // =========================================================================
  return (
    <div className="space-y-4">
      {/* Header Toolbar */}
      <div className="print:hidden bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {isController && (
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Chantiers
              </button>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                {activeProject && (
                  <span
                    className="w-3 h-3 rounded-sm shrink-0"
                    style={{ backgroundColor: activeProject.color }}
                  />
                )}
                <h1 className="text-base sm:text-lg font-display font-bold text-slate-900 leading-snug break-words">
                  {activeProject
                    ? `Remarques · ${activeProject.code} — ${activeProject.name}`
                    : 'Toutes les remarques de chantier'}
                </h1>
              </div>
              {!isController && (
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Complétez uniquement « 2. Levée ».
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {projects.length > 1 && (
              <select
                value={activeProjectId}
                onChange={(e) => {
                  setActiveProjectId(e.target.value);
                  onSelectProject(e.target.value);
                }}
                className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-800 max-w-[220px]"
              >
                {isController && <option value="all">Tous les chantiers</option>}
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.commune}
                  </option>
                ))}
              </select>
            )}
            {!(isController && activeProject && innerTab === 'check-cv') && (
              <>
                <button
                  type="button"
                  onClick={() => openExportModal(activeProjectId)}
                  disabled={scopedRemarks.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 text-xs font-bold text-emerald-800 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Exporter Excel</span>
                </button>
                {isController && ownerUid && (
                  <button
                    type="button"
                    onClick={() => setPhotoSyncOpen(true)}
                    title="Transférer les photos locales en direct du GSM vers le PC (QR code / code 6 chiffres)"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-xs font-bold text-indigo-800 cursor-pointer"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Photos GSM</span>
                    {missingPhotoIds.length > 0 && (
                      <span className="px-1.5 py-0.2 rounded-full bg-indigo-600 text-white text-[10px] font-bold">
                        {missingPhotoIds.length}
                      </span>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Imprimer</span>
                </button>
              </>
            )}
            {isController && onSaveConductorGrant && (
              <button
                type="button"
                onClick={() => setAccessModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 text-xs font-bold text-teal-800 cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Accès conducteur</span>
              </button>
            )}
            {isController && onCreateRemark && !(activeProject && innerTab === 'check-cv') && (
              <button
                type="button"
                onClick={() => openCreateModal(null)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-xs font-bold text-white cursor-pointer shadow-xs"
              >
                <Plus className="w-4 h-4" />
                Nouvelle remarque
              </button>
            )}
          </div>
        </div>

        {/* Onglets Remarques / Check CV (quand un chantier précis est sélectionné) */}
        {isController && activeProject && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setInnerTab('remarques')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                innerTab === 'remarques'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              Remarques ({scopedRemarks.length})
            </button>
            <button
              type="button"
              onClick={() => setInnerTab('check-cv')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                innerTab === 'check-cv'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              Check CV ({mergeCheckCvRows(activeProject.id, pcTroncons, pcCarnetStates).length})
            </button>
          </div>
        )}

        {/* Filtre par statut + résumé + recherche */}
        {!(isController && activeProject && innerTab === 'check-cv') && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative" ref={filterMenuRef}>
              <button
                type="button"
                onClick={() => setFilterMenuOpen((o) => !o)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                  statusFilter === 'all'
                    ? 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
                    : 'bg-slate-900 border-slate-900 text-white hover:bg-slate-800'
                }`}
              >
                <Filter className="w-3.5 h-3.5" />
                <span>
                  Filtre
                  {statusFilter === 'open'
                    ? ' : Non clôturées'
                    : statusFilter === 'a_corriger'
                    ? ' : À corriger'
                    : statusFilter === 'levee'
                    ? ' : Levées'
                    : statusFilter === 'cloturee'
                    ? ' : Clôturées'
                    : ''}
                </span>
                <ChevronDown className="w-3.5 h-3.5 opacity-80" />
              </button>

              {filterMenuOpen && (
                <div className="absolute left-0 top-full mt-1.5 z-40 w-56 rounded-xl border border-slate-200 bg-white shadow-xl py-1.5">
                  {(
                    [
                      { id: 'all', label: 'Toutes les remarques', count: scopedRemarks.length, dot: 'bg-slate-400' },
                      { id: 'open', label: 'Non clôturées', count: kpis.aCorriger + kpis.levee, dot: 'bg-indigo-500' },
                      { id: 'a_corriger', label: 'À corriger', count: kpis.aCorriger, dot: 'bg-rose-500' },
                      { id: 'levee', label: 'Levées', count: kpis.levee, dot: 'bg-amber-500' },
                      { id: 'cloturee', label: 'Clôturées', count: kpis.cloturee, dot: 'bg-emerald-500' },
                    ] as { id: StatusFilter; label: string; count: number; dot: string }[]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setStatusFilter(opt.id);
                        setFilterMenuOpen(false);
                      }}
                      className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        statusFilter === opt.id
                          ? 'bg-teal-50 text-teal-900 font-bold'
                          : 'text-slate-700 hover:bg-slate-50 font-medium'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full ${opt.dot}`} />
                        {opt.label}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {opt.count}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-slate-500">
              <span className="inline-flex items-center gap-1 text-rose-700">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                {kpis.aCorriger} à corriger
              </span>
              <span>·</span>
              <span className="inline-flex items-center gap-1 text-amber-700">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                {kpis.levee} levées
              </span>
              <span>·</span>
              <span className="inline-flex items-center gap-1 text-emerald-700">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                {kpis.cloturee} clôturées
              </span>
            </div>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Rechercher texte, zone, R-001…"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>
        </div>
        )}
      </div>

      {/* Vue Check CV */}
      {isController && activeProject && innerTab === 'check-cv' ? (
        <CheckCvPanel
          project={activeProject}
          troncons={pcTroncons}
          carnetStates={pcCarnetStates}
          onSaveCheckCvState={
            onSaveCheckCvState || (async () => undefined)
          }
          onSaveCheckCvStatesBatch={onSaveCheckCvStatesBatch}
          onDeleteCheckCvState={
            onDeleteCheckCvState || (async () => undefined)
          }
          readOnly={!onSaveCheckCvState}
        />
      ) : (
        <>
      {/* Print Header */}
      <div className="hidden print:block mb-4 border-b border-slate-300 pb-2">
        <h1 className="text-lg font-bold text-slate-900">
          Suivi des remarques de chantier —{' '}
          {activeProject ? `${activeProject.code} ${activeProject.name}` : 'Tous les chantiers'}
        </h1>
        <p className="text-xs text-slate-600">
          Imprimé le {formatDateFrShort(todayIsoLocal())} · {kpis.aCorriger} à corriger · {kpis.levee} levées à valider · {kpis.cloturee} clôturées
        </p>
      </div>

      {/* Tracking Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        {filteredRemarks.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-700">
              Aucune remarque.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[780px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  <th className="py-3 px-3 w-28">Réf. / Lien</th>
                  <th className="py-3 px-3 w-36">Statut</th>
                  <th className="py-3 px-3">1. Remarque (Photo / Texte / Date)</th>
                  <th className="py-3 px-3">2. Levée (Contre-photo / Texte / Date)</th>
                  <th className="py-3 px-3 w-48 text-right print:hidden">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs align-top">
                {filteredRemarks.map((r) => {
                  const statusMeta = REMARK_STATUS_META[r.status];
                  const chainTotal = chainCounts.get(r.chainId) || 1;
                  const code = formatRemarkCode(r, chainTotal);
                  const latestInChain = latestInChainMap.get(r.chainId);
                  const isLatestInChain = latestInChain?.id === r.id;
                  const proj = projects.find((p) => p.id === r.projectId);
                  const isHighlighted = highlightedChainId === r.chainId;

                  return (
                    <tr
                      key={r.id}
                      className={`transition-colors ${
                        isHighlighted
                          ? 'bg-teal-50/90 ring-2 ring-inset ring-teal-400'
                          : statusMeta.rowClass
                      } ${chainTotal > 1 ? 'border-l-4 border-l-indigo-400' : ''}`}
                    >
                      {/* Réf / Lien */}
                      <td className="py-3 px-3 space-y-1">
                        <div className="font-mono font-bold text-slate-900">
                          {code}
                        </div>
                        {activeProjectId === 'all' && proj && (
                          <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500">
                            <span
                              className="w-2 h-2 rounded-sm shrink-0"
                              style={{ backgroundColor: proj.color }}
                            />
                            <span className="truncate max-w-[90px]">{proj.code}</span>
                          </div>
                        )}
                        {chainTotal > 1 && (
                          <button
                            type="button"
                            onClick={() => jumpToChain(r.chainId)}
                            title="Mettre en évidence toutes les remarques liées"
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-[10px] font-bold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                          >
                            <Link2 className="w-2.5 h-2.5" />
                            Chaîne ({r.chainOrder}/{chainTotal})
                          </button>
                        )}
                        {r.parentRemarkId && (
                          <div className="flex items-center gap-1 text-[10px] text-indigo-600 font-medium">
                            <CornerDownRight className="w-3 h-3 shrink-0" />
                            Contre-remarque
                          </div>
                        )}
                      </td>

                      {/* Statut */}
                      <td className="py-3 px-3 space-y-1.5">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[11px] font-bold whitespace-nowrap ${statusMeta.badgeClass}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                          {statusMeta.label}
                        </span>
                        {r.status === 'cloturee' && r.closedDate && (
                          <div className="text-[10px] text-emerald-700 font-medium">
                            Clôturée le {formatDateFrShort(r.closedDate)}
                          </div>
                        )}
                        {r.location && (
                          <div className="text-[11px] text-slate-500 font-medium break-words">
                            {r.location}
                          </div>
                        )}
                      </td>

                      {/* Étape 1 : Création */}
                      <td className="py-3 px-3">
                        <div className="flex items-start gap-2.5">
                          <PhotoThumb
                            ownerUid={r.ownerUid}
                            photoId={r.createdPhotoId}
                            label={`Photo initiale ${code}`}
                            cacheRef={photoCacheRef}
                            syncVersion={localPhotoVersion}
                            onLoadPhoto={onLoadPhoto}
                            onZoom={(src, label) => setZoomedPhoto({ src, label })}
                            onRequestSync={
                              isController && ownerUid ? () => setPhotoSyncOpen(true) : undefined
                            }
                          />
                          <div className="min-w-0 space-y-1 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
                              <span className="font-bold text-slate-700">
                                {formatDateFrShort(r.createdDate)}
                              </span>
                              <span>·</span>
                              <span>{r.createdByName || 'Contrôleur'}</span>
                            </div>
                            {r.createdText ? (
                              <p className="text-xs text-slate-800 whitespace-pre-wrap break-words leading-relaxed">
                                {r.createdText}
                              </p>
                            ) : (
                              <p className="text-[11px] italic text-slate-400">
                                Photo seule
                              </p>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Étape 2 : Levée / Contre-remarque */}
                      <td className="py-3 px-3">
                        {r.resolutionDate || r.resolutionText || r.resolutionPhotoId ? (
                          <div className="flex items-start gap-2.5">
                            <PhotoThumb
                              ownerUid={r.ownerUid}
                              photoId={r.resolutionPhotoId}
                              label={`Photo levée ${code}`}
                              cacheRef={photoCacheRef}
                              syncVersion={localPhotoVersion}
                              onLoadPhoto={onLoadPhoto}
                              onZoom={(src, label) => setZoomedPhoto({ src, label })}
                              onRequestSync={
                                isController && ownerUid ? () => setPhotoSyncOpen(true) : undefined
                              }
                            />
                            <div className="min-w-0 space-y-1 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
                                <span className="font-bold text-slate-700">
                                  {formatDateFrShort(r.resolutionDate)}
                                </span>
                                <span
                                  className={`px-1.5 py-0.2 rounded font-bold ${
                                    r.resolvedByRole === 'controleur'
                                      ? 'bg-sky-100 text-sky-800'
                                      : 'bg-amber-100 text-amber-800'
                                  }`}
                                >
                                  {r.resolvedByRole === 'controleur'
                                    ? 'Contrôleur'
                                    : 'Conducteur'}
                                </span>
                                {r.resolvedByName && (
                                  <span className="truncate max-w-[140px]">
                                    {r.resolvedByName}
                                  </span>
                                )}
                              </div>
                              {r.resolutionText ? (
                                <p className="text-xs text-slate-800 whitespace-pre-wrap break-words leading-relaxed">
                                  {r.resolutionText}
                                </p>
                              ) : (
                                <p className="text-[11px] italic text-slate-400">
                                  Contre-photo seule
                                </p>
                              )}
                            </div>
                          </div>
                        ) : r.status === 'a_corriger' && !isController ? (
                          <button
                            type="button"
                            onClick={() => openLiftModal(r)}
                            className="w-full text-left rounded-xl border border-dashed border-amber-300 bg-amber-50/70 hover:bg-amber-100/80 px-3 py-2 text-[11px] font-semibold text-amber-900 transition-colors cursor-pointer print:hidden"
                          >
                            Cliquez ici pour signaler la levée (texte + date)…
                          </button>
                        ) : (
                          <span className="text-[11px] italic text-slate-400">
                            En attente de levée…
                          </span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-3 text-right print:hidden">
                        <div className="flex flex-col items-end gap-1.5">
                          {r.status === 'a_corriger' && (
                            <button
                              type="button"
                              onClick={() => openLiftModal(r)}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-white cursor-pointer shadow-2xs ${
                                isController
                                  ? 'bg-emerald-600 hover:bg-emerald-700'
                                  : 'bg-amber-600 hover:bg-amber-700'
                              }`}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {isController ? 'Lever & clôturer' : 'Lever la remarque'}
                            </button>
                          )}

                          {r.status === 'levee' && isController && isLatestInChain && (
                            <>
                              <button
                                type="button"
                                disabled={validatingChainId === r.chainId}
                                onClick={() => void handleValidateChain(r)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-[11px] font-bold text-white cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                {validatingChainId === r.chainId
                                  ? 'Validation…'
                                  : chainTotal > 1
                                  ? 'Valider & clôturer tout'
                                  : 'Valider (Clôturer)'}
                              </button>
                              {onCreateRemark && (
                                <button
                                  type="button"
                                  onClick={() => openCreateModal(r)}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 text-[11px] font-bold text-rose-800 cursor-pointer"
                                >
                                  <CornerDownRight className="w-3.5 h-3.5" />
                                  Contre-remarque
                                </button>
                              )}
                            </>
                          )}

                          {r.status === 'levee' && isController && !isLatestInChain && (
                            <span className="text-[10px] font-semibold text-indigo-700">
                              Voir la suite liée ↓
                            </span>
                          )}

                          {r.status === 'levee' && !isController && (
                            <span className="text-[10px] font-semibold text-amber-800">
                              En attente du contrôleur
                            </span>
                          )}

                          {isController && (
                            <div className="flex items-center gap-1 pt-1">
                              {onUpdateRemark && (
                                <button
                                  type="button"
                                  onClick={() => openEditModal(r)}
                                  title="Modifier librement cette remarque"
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[10px] font-bold text-slate-700 cursor-pointer"
                                >
                                  <Pencil className="w-3 h-3" />
                                  Modifier
                                </button>
                              )}
                              {onDeleteRemark && (
                                confirmDeleteId === r.id ? (
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        void onDeleteRemark(r);
                                        setConfirmDeleteId(null);
                                      }}
                                      className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold cursor-pointer"
                                    >
                                      Supprimer
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(null)}
                                      className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px] font-bold cursor-pointer"
                                    >
                                      Non
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(r.id)}
                                    title="Supprimer cette remarque"
                                    className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )
                              )}
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
        </>
      )}

      {/* Modal: Nouvelle remarque / Contre-remarque (Étape 1) */}
      {createModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={handleSubmitCreate}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  {createModal.parentRemark
                    ? `Contre-remarque liée à R-${String(
                        createModal.parentRemark.chainNumber
                      ).padStart(3, '0')}.${createModal.parentRemark.chainOrder}`
                    : 'Nouvelle remarque de chantier'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setCreateModal({ open: false, parentRemark: null })}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3.5">
              {createModal.parentRemark && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3 text-xs text-indigo-900">
                  Expliquez pourquoi la levée précédente n’est pas validée. Cette nouvelle ligne restera liée à la précédente jusqu’à la clôture finale de la chaîne.
                </div>
              )}

              {createError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
                  {createError}
                </div>
              )}

              {(() => {
                const lockedProj = projects.find(
                  (p) =>
                    p.id ===
                    (createModal.parentRemark?.projectId || createProjectId)
                );
                if (createModal.parentRemark || activeProjectId !== 'all') {
                  return (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        {lockedProj && (
                          <span
                            className="w-2.5 h-2.5 rounded-sm shrink-0"
                            style={{ backgroundColor: lockedProj.color }}
                          />
                        )}
                        <span className="font-bold text-slate-900 truncate">
                          {lockedProj
                            ? `${lockedProj.code} — ${lockedProj.name}`
                            : 'Dossier actuel'}
                        </span>
                      </div>
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500 shrink-0">
                        <Lock className="w-3 h-3" />
                        Dossier actuel
                      </span>
                    </div>
                  );
                }
                return (
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-slate-700">
                      Dossier de chantier *
                    </span>
                    <select
                      value={createProjectId}
                      onChange={(e) => setCreateProjectId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                    >
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code} — {p.name} ({p.commune})
                        </option>
                      ))}
                    </select>
                  </label>
                );
              })()}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-slate-700">
                    Date de la remarque
                  </span>
                  <input
                    type="date"
                    required
                    value={createDate}
                    onChange={(e) => setCreateDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-slate-700">
                    Zone / Tronçon / Repère
                  </span>
                  <input
                    value={createLocation}
                    onChange={(e) => setCreateLocation(e.target.value)}
                    placeholder="Ex. Chambre CV12, n°24…"
                    maxLength={180}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-slate-700">
                  Remarque / constat (optionnel si photo)
                </span>
                <textarea
                  rows={3}
                  value={createText}
                  onChange={(e) => setCreateText(e.target.value)}
                  maxLength={2000}
                  placeholder="Décrivez la remarque à corriger…"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </label>

              {/* Photo capture / upload */}
              <div className="space-y-2">
                <span className="text-[11px] font-semibold text-slate-700 block">
                  Photo (optionnel si remarque texte)
                </span>
                <input
                  ref={createCameraRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => {
                    void handlePhotoFile(
                      e.target.files?.[0],
                      setCreatePhotoDataUrl,
                      setCreatePhotoLoading,
                      setCreateError
                    );
                    e.target.value = '';
                  }}
                />
                <input
                  ref={createFileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    void handlePhotoFile(
                      e.target.files?.[0],
                      setCreatePhotoDataUrl,
                      setCreatePhotoLoading,
                      setCreateError
                    );
                    e.target.value = '';
                  }}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => createCameraRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-800 cursor-pointer"
                  >
                    <Camera className="w-4 h-4 text-teal-600" />
                    Prendre une photo
                  </button>
                  <button
                    type="button"
                    onClick={() => createFileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-800 cursor-pointer"
                  >
                    <Upload className="w-4 h-4 text-sky-600" />
                    Choisir une image
                  </button>
                </div>
                {createPhotoLoading && (
                  <p className="text-xs text-slate-500">Compression de la photo…</p>
                )}
                {createPhotoDataUrl && (
                  <div className="relative inline-block">
                    <img
                      src={createPhotoDataUrl}
                      alt="Aperçu"
                      className="h-36 rounded-xl border border-slate-200 object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setCreatePhotoDataUrl(null)}
                      className="absolute -top-2 -right-2 p-1 rounded-full bg-rose-600 text-white shadow cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateModal({ open: false, parentRemark: null })}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-white cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={createSaving || createPhotoLoading}
                className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-xs font-bold text-white cursor-pointer"
              >
                {createSaving
                  ? 'Enregistrement…'
                  : createModal.parentRemark
                  ? 'Créer la contre-remarque'
                  : 'Ajouter (À corriger)'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Lever / Clôturer (Étape 2) */}
      {liftTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={handleSubmitLift}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  {isController ? 'Lever & clôturer' : 'Signaler la levée'} · R-
                  {String(liftTarget.chainNumber).padStart(3, '0')}
                  {liftTarget.chainOrder > 1 ? `.${liftTarget.chainOrder}` : ''}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setLiftTarget(null)}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3.5">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 space-y-1">
                <div className="font-bold text-slate-900">
                  Remarque initiale ({formatDateFrShort(liftTarget.createdDate)}) :
                </div>
                <p className="whitespace-pre-wrap break-words">
                  {liftTarget.createdText || 'Photo seule'}
                </p>
              </div>

              {liftError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
                  {liftError}
                </div>
              )}

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-slate-700">
                  Date de la levée
                </span>
                <input
                  type="date"
                  required
                  value={liftDate}
                  onChange={(e) => setLiftDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-slate-700">
                  {isController
                    ? 'Contre-remarque / justification (optionnel si contre-photo)'
                    : 'Description de la correction effectuée *'}
                </span>
                <textarea
                  rows={3}
                  required={!isController}
                  value={liftText}
                  onChange={(e) => setLiftText(e.target.value)}
                  maxLength={2000}
                  placeholder="Décrivez la correction effectuée…"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </label>

              {isController && (
                <div className="space-y-2">
                  <span className="text-[11px] font-semibold text-slate-700 block">
                    Contre-photo (optionnel si texte)
                  </span>
                  <input
                    ref={liftCameraRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => {
                      void handlePhotoFile(
                        e.target.files?.[0],
                        setLiftPhotoDataUrl,
                        setLiftPhotoLoading,
                        setLiftError
                      );
                      e.target.value = '';
                    }}
                  />
                  <input
                    ref={liftFileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      void handlePhotoFile(
                        e.target.files?.[0],
                        setLiftPhotoDataUrl,
                        setLiftPhotoLoading,
                        setLiftError
                      );
                      e.target.value = '';
                    }}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => liftCameraRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-800 cursor-pointer"
                    >
                      <Camera className="w-4 h-4 text-teal-600" />
                      Prendre une contre-photo
                    </button>
                    <button
                      type="button"
                      onClick={() => liftFileRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-800 cursor-pointer"
                    >
                      <Upload className="w-4 h-4 text-sky-600" />
                      Choisir une image
                    </button>
                  </div>
                  {liftPhotoLoading && (
                    <p className="text-xs text-slate-500">Compression de la photo…</p>
                  )}
                  {liftPhotoDataUrl && (
                    <div className="relative inline-block">
                      <img
                        src={liftPhotoDataUrl}
                        alt="Aperçu contre-photo"
                        className="h-36 rounded-xl border border-slate-200 object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => setLiftPhotoDataUrl(null)}
                        className="absolute -top-2 -right-2 p-1 rounded-full bg-rose-600 text-white shadow cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setLiftTarget(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-white cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={liftSaving || liftPhotoLoading}
                className={`px-4 py-2 rounded-xl text-xs font-bold text-white cursor-pointer disabled:opacity-60 ${
                  isController
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-amber-600 hover:bg-amber-700'
                }`}
              >
                {liftSaving
                  ? 'Enregistrement…'
                  : isController
                  ? 'Valider & Clôturer'
                  : 'Marquer comme levée'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Modifier librement (Contrôleur uniquement) */}
      {editTarget && isController && onUpdateRemark && (
        <div className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={handleSubmitEdit}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Modifier la remarque · R-{String(editTarget.chainNumber).padStart(3, '0')}
                  {editTarget.chainOrder > 1 ? `.${editTarget.chainOrder}` : ''}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {editError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
                  {editError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-slate-700">
                    Statut
                  </span>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as SiteRemark['status'])}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  >
                    <option value="a_corriger">À corriger</option>
                    <option value="levee">Levée (en attente)</option>
                    <option value="cloturee">Clôturée</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-slate-700">
                    Zone / Tronçon / Repère
                  </span>
                  <input
                    value={editLocation}
                    onChange={(e) => setEditLocation(e.target.value)}
                    maxLength={180}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </label>
              </div>

              {/* Bloc 1 : Remarque initiale */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                <div className="text-xs font-bold text-slate-800">
                  1. Remarque initiale
                </div>
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600">Date</span>
                  <input
                    type="date"
                    required
                    value={editCreatedDate}
                    onChange={(e) => setEditCreatedDate(e.target.value)}
                    className="w-full sm:w-48 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600">Texte</span>
                  <textarea
                    rows={2}
                    value={editCreatedText}
                    onChange={(e) => setEditCreatedText(e.target.value)}
                    maxLength={2000}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </label>
                <div className="space-y-1.5">
                  <input
                    ref={editCreatedCamRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => {
                      setEditRemoveCreatedPhoto(false);
                      void handlePhotoFile(
                        e.target.files?.[0],
                        setEditCreatedPhotoDataUrl,
                        setEditCreatedPhotoLoading,
                        setEditError
                      );
                      e.target.value = '';
                    }}
                  />
                  <input
                    ref={editCreatedFileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      setEditRemoveCreatedPhoto(false);
                      void handlePhotoFile(
                        e.target.files?.[0],
                        setEditCreatedPhotoDataUrl,
                        setEditCreatedPhotoLoading,
                        setEditError
                      );
                      e.target.value = '';
                    }}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => editCreatedCamRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-bold text-slate-700 cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5 text-teal-600" />
                      Photo
                    </button>
                    <button
                      type="button"
                      onClick={() => editCreatedFileRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-bold text-slate-700 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 text-sky-600" />
                      Fichier
                    </button>
                    {(editCreatedPhotoDataUrl || (editTarget.createdPhotoId && !editRemoveCreatedPhoto)) && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditCreatedPhotoDataUrl(null);
                          setEditRemoveCreatedPhoto(true);
                        }}
                        className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                      >
                        Retirer la photo
                      </button>
                    )}
                    {editCreatedPhotoLoading && (
                      <span className="text-[11px] text-slate-500">Compression…</span>
                    )}
                    {editCreatedPhotoDataUrl && (
                      <span className="text-[11px] font-semibold text-emerald-700">
                        Nouvelle photo prête
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Bloc 2 : Levée / Contre-remarque */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                <div className="text-xs font-bold text-slate-800">
                  2. Levée / Contre-remarque
                </div>
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600">Date</span>
                  <input
                    type="date"
                    value={editResolutionDate}
                    onChange={(e) => setEditResolutionDate(e.target.value)}
                    className="w-full sm:w-48 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-slate-600">Texte</span>
                  <textarea
                    rows={2}
                    value={editResolutionText}
                    onChange={(e) => setEditResolutionText(e.target.value)}
                    maxLength={2000}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </label>
                <div className="space-y-1.5">
                  <input
                    ref={editResCamRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => {
                      setEditRemoveResolutionPhoto(false);
                      void handlePhotoFile(
                        e.target.files?.[0],
                        setEditResolutionPhotoDataUrl,
                        setEditResolutionPhotoLoading,
                        setEditError
                      );
                      e.target.value = '';
                    }}
                  />
                  <input
                    ref={editResFileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      setEditRemoveResolutionPhoto(false);
                      void handlePhotoFile(
                        e.target.files?.[0],
                        setEditResolutionPhotoDataUrl,
                        setEditResolutionPhotoLoading,
                        setEditError
                      );
                      e.target.value = '';
                    }}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => editResCamRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-bold text-slate-700 cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5 text-teal-600" />
                      Contre-photo
                    </button>
                    <button
                      type="button"
                      onClick={() => editResFileRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-bold text-slate-700 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 text-sky-600" />
                      Fichier
                    </button>
                    {(editResolutionPhotoDataUrl ||
                      (editTarget.resolutionPhotoId && !editRemoveResolutionPhoto)) && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditResolutionPhotoDataUrl(null);
                          setEditRemoveResolutionPhoto(true);
                        }}
                        className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                      >
                        Retirer la contre-photo
                      </button>
                    )}
                    {editResolutionPhotoLoading && (
                      <span className="text-[11px] text-slate-500">Compression…</span>
                    )}
                    {editResolutionPhotoDataUrl && (
                      <span className="text-[11px] font-semibold text-emerald-700">
                        Nouvelle contre-photo prête
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-white cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={editSaving || editCreatedPhotoLoading || editResolutionPhotoLoading}
                className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-xs font-bold text-white cursor-pointer"
              >
                {editSaving ? 'Enregistrement…' : 'Enregistrer les modifications'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Lightbox Photo */}
      {zoomedPhoto && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setZoomedPhoto(null)}
        >
          <div
            className="relative max-w-4xl max-h-[90vh] flex flex-col items-center gap-2"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setZoomedPhoto(null)}
              className="self-end p-2 rounded-full bg-white/15 hover:bg-white/25 text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={zoomedPhoto.src}
              alt={zoomedPhoto.label}
              className="max-h-[80vh] max-w-full rounded-xl shadow-2xl object-contain bg-white"
            />
            <div className="text-xs font-semibold text-white/90">
              {zoomedPhoto.label}
            </div>
          </div>
        </div>
      )}

      {/* Conductor Access Modal */}
      {isController && onSaveConductorGrant && onToggleConductorGrantEnabled && onDeleteConductorGrant && (
        <ConductorAccessModal
          open={accessModalOpen}
          onClose={() => setAccessModalOpen(false)}
          projects={projects}
          initialProjectId={activeProjectId}
          archivedProjectIds={archivedProjectIds}
          grants={conductorGrants}
          canGrantRemarks={canGrantRemarks}
          canGrantJdt={canGrantJdt}
          onSaveGrant={onSaveConductorGrant}
          onUpdateGrantExpiry={onUpdateConductorGrantExpiry}
          onToggleGrantEnabled={onToggleConductorGrantEnabled}
          onDeleteGrant={onDeleteConductorGrant}
          senderName={actorName}
          senderEmail={actorEmail}
        />
      )}

      {renderExportModal()}

      {isController && ownerUid && (
        <PhotoSyncModal
          open={photoSyncOpen}
          onClose={() => {
            setPhotoSyncOpen(false);
            onClearPhotoSyncCode?.();
          }}
          ownerUid={ownerUid}
          projectFilter={activeProjectId === 'all' ? '' : activeProjectId}
          projectLabel={
            activeProject
              ? `${activeProject.code} — ${activeProject.name}`
              : 'Tous les chantiers'
          }
          missingPhotoIds={missingPhotoIds}
          initialCode={initialPhotoSyncCode}
          onPhotoReceived={({ ownerUid: targetUid, photoId, dataUrl }) => {
            photoCacheRef.current.set(`${targetUid}:${photoId}`, dataUrl);
            onPhotoSynced?.(targetUid, photoId, dataUrl);
            setLocalPhotoVersion((v) => v + 1);
          }}
        />
      )}
    </div>
  );
};
