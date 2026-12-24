import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  Download,
  FolderOpen,
  HardDriveDownload,
  Link2,
  Lock,
  Mail,
  MailPlus,
  MessageSquareWarning,
  Pencil,
  Power,
  RefreshCw,
  Save,
  Settings,
  ShieldCheck,
  Trash2,
  Unlink,
  Upload,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  clearCachedCalendarAccessToken,
  getCachedCalendarAccessToken,
  getCachedCalendarAuthorizedEmail,
  getPreferredCalendarGoogleEmail,
  isGoogleEmailAddress,
  isGoogleSignedIn,
  requestCalendarAccessToken,
  setPreferredCalendarGoogleEmail,
} from '../firebase';
import {
  AccessControlEntry,
  AccessRole,
  AllowedAppsMap,
  AppPermissionKey,
  ConductorGrant,
  ConductorJdtRole,
  ControllerProfile,
  Project,
} from '../types';
import {
  DEFAULT_ALL_APPS,
  isRootAdminEmail,
  isValidAccessEmail,
  normalizeAccessEmail,
} from '../utils/accessControl';
import { getBocShareUrl } from '../utils/conductorInviteEmail';
import {
  AutoBackupIntervalMinutes,
  BackupPermissionState,
  LocalBackupMetadata,
  LocalBackupSettings,
} from '../utils/localBackupFolder';
import {
  addDaysIso,
  addYearsIso,
  formatDateFrShort,
  isValidEmailSyntax,
  msToIsoDate,
  normalizeEmailLower,
} from '../utils/siteRemarks';
import {
  formatJsonVersionDate,
  useJsonVersionStore,
} from '../utils/jsonVersionTracker';
import { ConductorInviteEmailModal } from './ConductorInviteEmailModal';

interface LocalBackupControlProps {
  supported: boolean;
  inEmbeddedFrame: boolean;
  metadata: LocalBackupMetadata | null;
  settings: LocalBackupSettings;
  permission: BackupPermissionState;
  saving: boolean;
  error: string | null;
  onChooseFolder: () => Promise<void>;
  onReactivateFolder: () => Promise<void>;
  onSaveNow: () => Promise<void>;
  onRemoveFolder: () => Promise<void>;
  onUpdateSettings: (next: LocalBackupSettings) => Promise<void>;
}

interface AppsConnectorViewProps {
  controller: ControllerProfile;
  currentUserEmail?: string;
  currentUserUid?: string;
  isAdmin: boolean;
  allowedApps?: AllowedAppsMap;
  accessEntries: AccessControlEntry[];
  onUpsertAccessEntry: (entry: {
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
  }) => Promise<void>;
  onDeleteAccessEntry: (email: string) => Promise<void>;
  onLockLinks: (urls: {
    jtdUrl: string;
    inasepUrl: string;
    sitesnapUrl: string;
  }) => Promise<void>;
  onSaveCalendarInviteEmails: (emails: string[]) => Promise<void>;
  onExportBackup: () => void;
  onRestoreBackup: (
    file: File
  ) => Promise<{ ok: boolean; message: string }>;
  localBackup: LocalBackupControlProps;
  projects?: Project[];
  conductorGrants?: ConductorGrant[];
  onSaveConductorGrant?: (input: {
    projectId: string;
    conductorEmail: string;
    conductorName: string;
    allowRemarks: boolean;
    allowJdt: boolean;
    jdtRole?: ConductorJdtRole;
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
}

type SettingsTab = 'account' | 'conductors' | 'admin';

type PermissionToggleKey =
  | 'allowJtd'
  | 'allowInasep'
  | 'allowSitesnap'
  | 'allowRemarques'
  | 'allowSuiteprog'
  | 'allowPlanning'
  | 'allowTodo'
  | 'allowCalendar'
  | 'allowNotes';

const APP_PERMISSION_ITEMS: { key: PermissionToggleKey; label: string; group: 'app' | 'tool' }[] = [
  { key: 'allowJtd', label: 'Mes JDT', group: 'app' },
  { key: 'allowInasep', label: 'Project-Controler', group: 'app' },
  { key: 'allowSitesnap', label: 'Appli-Photo', group: 'app' },
  { key: 'allowRemarques', label: 'Remarques', group: 'app' },
  { key: 'allowSuiteprog', label: 'SuiteporG', group: 'app' },
  { key: 'allowPlanning', label: 'Planning (Gantt)', group: 'tool' },
  { key: 'allowTodo', label: 'To-Do Liste', group: 'tool' },
  { key: 'allowCalendar', label: 'Calendrier', group: 'tool' },
  { key: 'allowNotes', label: 'Prise de notes', group: 'tool' },
];

export const AppsConnectorView: React.FC<AppsConnectorViewProps> = ({
  controller,
  currentUserEmail,
  currentUserUid,
  isAdmin,
  allowedApps = DEFAULT_ALL_APPS,
  accessEntries,
  onUpsertAccessEntry,
  onDeleteAccessEntry,
  onLockLinks,
  onSaveCalendarInviteEmails,
  onExportBackup,
  onRestoreBackup,
  localBackup,
  projects = [],
  conductorGrants = [],
  onSaveConductorGrant,
  onToggleConductorGrantEnabled,
  onUpdateConductorGrantExpiry,
  onDeleteConductorGrant,
  archivedProjectIds = [],
}) => {
  const canManageConductors =
    Boolean(onSaveConductorGrant) &&
    (isAdmin || allowedApps.remarques || allowedApps.jtd);

  const [activeSettingsTab, setActiveSettingsTab] = useState<SettingsTab>('account');

  useEffect(() => {
    if (activeSettingsTab === 'admin' && !isAdmin) {
      setActiveSettingsTab('account');
    }
    if (activeSettingsTab === 'conductors' && !canManageConductors) {
      setActiveSettingsTab('account');
    }
  }, [activeSettingsTab, isAdmin, canManageConductors]);

  // Links state
  const [jtdUrl, setJtdUrl] = useState(controller.jtdUrl);
  const [inasepUrl, setInasepUrl] = useState(controller.inasepUrl);
  const [sitesnapUrl, setSitesnapUrl] = useState(controller.sitesnapUrl);
  const [confirmLock, setConfirmLock] = useState(false);
  const jsonVersions = useJsonVersionStore(controller.uid);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [restoreFeedback, setRestoreFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  // Calendar invite emails & one-time Gmail authorization marker
  const calAuthStorageKey = `boc_cal_auth_granted_${normalizeAccessEmail(controller.email)}`;
  const [inviteSlot1, setInviteSlot1] = useState(
    controller.calendarInviteEmails[0] ?? ''
  );
  const [inviteSlot2, setInviteSlot2] = useState(
    controller.calendarInviteEmails[1] ?? ''
  );
  const [inviteSlot3, setInviteSlot3] = useState(
    controller.calendarInviteEmails[2] ?? ''
  );
  const [savingEmails, setSavingEmails] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailSavedMsg, setEmailSavedMsg] = useState(false);
  const [mailAuthActive, setMailAuthActive] = useState(() =>
    Boolean(getCachedCalendarAccessToken())
  );
  const [mailAuthEverGranted, setMailAuthEverGranted] = useState(() => {
    try {
      if (getCachedCalendarAccessToken()) return true;
      return window.localStorage.getItem(calAuthStorageKey) === '1';
    } catch {
      return false;
    }
  });
  const calEmailScopeKey = currentUserUid || controller.uid;
  const [calendarGoogleEmail, setCalendarGoogleEmail] = useState(() => {
    const saved = getPreferredCalendarGoogleEmail(calEmailScopeKey);
    if (saved) return saved;
    if (isGoogleEmailAddress(controller.email)) {
      return normalizeAccessEmail(controller.email);
    }
    return '';
  });
  const [authorizedCalEmail, setAuthorizedCalEmail] = useState<string | null>(() =>
    getCachedCalendarAuthorizedEmail()
  );
  const [authorizingMail, setAuthorizingMail] = useState(false);
  const [mailAuthError, setMailAuthError] = useState<string | null>(null);

  useEffect(() => {
    const saved = getPreferredCalendarGoogleEmail(calEmailScopeKey);
    if (saved) {
      setCalendarGoogleEmail(saved);
    } else if (isGoogleEmailAddress(controller.email)) {
      setCalendarGoogleEmail(normalizeAccessEmail(controller.email));
    }
  }, [calEmailScopeKey, controller.email]);

  useEffect(() => {
    if (getCachedCalendarAccessToken()) {
      setMailAuthActive(true);
      setMailAuthEverGranted(true);
      setAuthorizedCalEmail(getCachedCalendarAuthorizedEmail());
      try {
        window.localStorage.setItem(calAuthStorageKey, '1');
      } catch {
        // ignore storage errors
      }
    }
  }, [calAuthStorageKey]);

  useEffect(() => {
    setInviteSlot1(controller.calendarInviteEmails[0] ?? '');
    setInviteSlot2(controller.calendarInviteEmails[1] ?? '');
    setInviteSlot3(controller.calendarInviteEmails[2] ?? '');
  }, [controller.calendarInviteEmails]);

  // Admin: controller access form
  const [newAccessEmail, setNewAccessEmail] = useState('');
  const [newAccessName, setNewAccessName] = useState('');
  const [newLinkedEmail, setNewLinkedEmail] = useState('');
  const [newPerms, setNewPerms] = useState<Record<PermissionToggleKey, boolean>>({
    allowJtd: true,
    allowInasep: true,
    allowSitesnap: true,
    allowRemarques: true,
    allowSuiteprog: true,
    allowPlanning: true,
    allowTodo: true,
    allowCalendar: true,
    allowNotes: true,
  });
  const [editingAccessEmail, setEditingAccessEmail] = useState<string | null>(null);
  const [editingAccessName, setEditingAccessName] = useState('');
  const [savingAccess, setSavingAccess] = useState(false);
  const [busyAccessEmail, setBusyAccessEmail] = useState<string | null>(null);
  const [confirmDeleteEmail, setConfirmDeleteEmail] = useState<string | null>(null);
  const [accessFeedback, setAccessFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  // Conductor grants tab state
  const canGrantRemarks = isAdmin || allowedApps.remarques;
  const canGrantJdt = isAdmin || allowedApps.jtd;
  const [cgProjectId, setCgProjectId] = useState(projects[0]?.id || '');
  const [cgEmail, setCgEmail] = useState('');
  const [cgName, setCgName] = useState('');
  const [cgAllowRemarks, setCgAllowRemarks] = useState(false);
  const [cgJdtRole, setCgJdtRole] = useState<ConductorJdtRole>(
    canGrantJdt ? 'controleur' : 'none'
  );
  const [cgExpiresDate, setCgExpiresDate] = useState(() => addYearsIso(3));
  const [cgSaving, setCgSaving] = useState(false);
  const [cgFeedback, setCgFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [cgFilterProjectId, setCgFilterProjectId] = useState('all');
  const [cgCopied, setCgCopied] = useState(false);
  const [cgEditingGrantId, setCgEditingGrantId] = useState<string | null>(null);
  const [cgEditingDate, setCgEditingDate] = useState('');
  const [cgEditingRemarks, setCgEditingRemarks] = useState(false);
  const [cgEditingJdtRole, setCgEditingJdtRole] = useState<ConductorJdtRole>('none');
  const [cgSavingEditId, setCgSavingEditId] = useState<string | null>(null);
  const [cgEmailModalGrant, setCgEmailModalGrant] = useState<ConductorGrant | null>(null);
  const [cgLastCreatedGrant, setCgLastCreatedGrant] = useState<ConductorGrant | null>(null);
  const archivedProjectSet = useMemo(
    () => new Set(archivedProjectIds),
    [archivedProjectIds]
  );

  useEffect(() => {
    if (!cgProjectId && projects.length > 0) {
      setCgProjectId(projects[0].id);
    }
  }, [cgProjectId, projects]);

  const filteredConductorGrants = useMemo(() => {
    const base =
      cgFilterProjectId === 'all'
        ? conductorGrants
        : conductorGrants.filter((g) => g.projectId === cgFilterProjectId);
    return [...base].sort((a, b) => a.projectCode.localeCompare(b.projectCode, 'fr'));
  }, [conductorGrants, cgFilterProjectId]);

  const isValidUrlOrEmpty = (val: string) =>
    val.trim() === '' || /^https?:\/\/.+/i.test(val.trim());

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (controller.linksLocked) return;

    if (
      !isValidUrlOrEmpty(jtdUrl) ||
      !isValidUrlOrEmpty(inasepUrl) ||
      !isValidUrlOrEmpty(sitesnapUrl)
    ) {
      setErrorMsg(
        'Chaque lien renseigné doit commencer par http:// ou https://.'
      );
      return;
    }

    if (!confirmLock) {
      setErrorMsg(
        'Veuillez cocher la case de confirmation avant de verrouiller définitivement vos liens.'
      );
      return;
    }

    setSaving(true);
    try {
      await onLockLinks({
        jtdUrl: jtdUrl.trim(),
        inasepUrl: inasepUrl.trim(),
        sitesnapUrl: sitesnapUrl.trim(),
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Impossible d’enregistrer la configuration.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveInviteEmails = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError(null);
    setEmailSavedMsg(false);

    const rawSlots = [inviteSlot1, inviteSlot2, inviteSlot3]
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const invalid = rawSlots.find((em) => !emailRegex.test(em));
    if (invalid) {
      setEmailError(`Adresse e-mail invalide : ${invalid}`);
      return;
    }

    const unique = Array.from(new Set(rawSlots)).slice(0, 3);
    setSavingEmails(true);
    try {
      await onSaveCalendarInviteEmails(unique);
      setEmailSavedMsg(true);
    } catch (err) {
      setEmailError(
        err instanceof Error
          ? err.message
          : 'Impossible d’enregistrer les adresses e-mail.'
      );
    } finally {
      setSavingEmails(false);
    }
  };

  const handleAuthorizeMail = async () => {
    setAuthorizingMail(true);
    setMailAuthError(null);
    const cleanHint = calendarGoogleEmail.trim().toLowerCase();
    if (!googleAuthSession && cleanHint && !isValidEmailSyntax(cleanHint)) {
      setMailAuthError('Veuillez saisir une adresse Gmail valide.');
      setAuthorizingMail(false);
      return;
    }
    if (!googleAuthSession && cleanHint) {
      setPreferredCalendarGoogleEmail(cleanHint, calEmailScopeKey);
    }
    try {
      await requestCalendarAccessToken({
        forceConsent: false,
        loginHint: !googleAuthSession ? cleanHint : undefined,
      });
      const authEmail = getCachedCalendarAuthorizedEmail();
      setMailAuthActive(true);
      setMailAuthEverGranted(true);
      setAuthorizedCalEmail(authEmail);
      if (authEmail && !googleAuthSession) {
        setCalendarGoogleEmail(authEmail);
        setPreferredCalendarGoogleEmail(authEmail, calEmailScopeKey);
      }
      try {
        window.localStorage.setItem(calAuthStorageKey, '1');
      } catch {
        // ignore storage errors
      }
    } catch (err) {
      setMailAuthError(
        err instanceof Error
          ? err.message
          : 'Impossible d’activer l’autorisation Gmail / Calendrier.'
      );
    } finally {
      setAuthorizingMail(false);
    }
  };

  const handleResetCalendarAuth = () => {
    clearCachedCalendarAccessToken();
    setMailAuthActive(false);
    setAuthorizedCalEmail(null);
    setMailAuthError(null);
  };

  const appsList: {
    id: AppPermissionKey;
    name: string;
    desc: string;
    iconSrc: string;
    value: string;
    setter: React.Dispatch<React.SetStateAction<string>>;
  }[] = [
    {
      id: 'jtd',
      name: 'Mes JDT',
      desc: 'Gestion intelligente des tâches et journaux de travaux.',
      iconSrc: 'app-icons/jdt-icon.svg',
      value: controller.linksLocked ? controller.jtdUrl : jtdUrl,
      setter: setJtdUrl,
    },
    {
      id: 'inasep',
      name: 'Project-Controler — INASEP',
      desc: 'Gestion de chantier d’égouttage et voirie — bordereau 3P, tronçons, carnet de mesurage.',
      iconSrc: 'app-icons/project-controler-icon.png',
      value: controller.linksLocked ? controller.inasepUrl : inasepUrl,
      setter: setInasepUrl,
    },
    {
      id: 'sitesnap',
      name: 'Appli-Photo (SiteSnap)',
      desc: 'Organisation et classement automatique des photos de chantier vers OneDrive.',
      iconSrc: 'app-icons/appli-photo-icon-light.svg',
      value: controller.linksLocked ? controller.sitesnapUrl : sitesnapUrl,
      setter: setSitesnapUrl,
    },
  ];
  const visibleAppsList = appsList.filter((app) => allowedApps[app.id]);

  const lockedAppCards: {
    id: string;
    name: string;
    iconSrc: string;
    statusText: string;
    isActive: boolean;
    imgClassName?: string;
  }[] = [
    ...visibleAppsList.map((app) => {
      const hasUrl = /^https?:\/\//i.test(app.value.trim());
      return {
        id: app.id,
        name: app.name,
        iconSrc: app.iconSrc,
        statusText: hasUrl ? 'Active' : 'Non configurée',
        isActive: hasUrl,
      };
    }),
    ...(allowedApps.remarques
      ? [
          {
            id: 'remarques',
            name: 'Remarques',
            iconSrc: 'src/assets/images/remarques_app_icon_1797836897807.jpg',
            statusText: 'Actif',
            isActive: true,
            imgClassName: 'w-10 h-10 rounded-lg border border-slate-200 bg-[#087f7c] object-cover shrink-0',
          },
        ]
      : []),
    ...(allowedApps.suiteprog
      ? [
          {
            id: 'suiteporg',
            name: 'SuiteporG',
            iconSrc: 'assets/aistudio/image_b6853feb.png',
            statusText: 'Actif',
            isActive: true,
            imgClassName: 'w-10 h-10 rounded-lg border border-slate-200 bg-white object-contain p-1 shrink-0',
          },
        ]
      : []),
  ];

  const handleRestoreFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRestoring(true);
    setRestoreFeedback(null);
    try {
      const result = await onRestoreBackup(file);
      setRestoreFeedback(result);
    } catch (err) {
      setRestoreFeedback({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'Erreur lors de la restauration de la sauvegarde.',
      });
    } finally {
      setRestoring(false);
      if (restoreInputRef.current) {
        restoreInputRef.current.value = '';
      }
    }
  };

  const getEntryPermValue = (entry: AccessControlEntry, key: PermissionToggleKey): boolean => {
    if (key === 'allowSuiteprog') {
      return entry.allowSuiteprog !== false;
    }
    if (entry.isRootAdmin || isRootAdminEmail(entry.email)) return true;
    switch (key) {
      case 'allowJtd':
        return Boolean(entry.allowJtd);
      case 'allowInasep':
        return Boolean(entry.allowInasep);
      case 'allowSitesnap':
        return Boolean(entry.allowSitesnap);
      case 'allowRemarques':
        return entry.allowRemarques !== false;
      case 'allowPlanning':
        return entry.allowPlanning !== false;
      case 'allowTodo':
        return entry.allowTodo !== false;
      case 'allowCalendar':
        return entry.allowCalendar !== false;
      case 'allowNotes':
        return entry.allowNotes !== false;
    }
  };

  const existingNewEmailEntry = useMemo(() => {
    const normalized = normalizeAccessEmail(newAccessEmail);
    if (!normalized) return null;
    return accessEntries.find((e) => normalizeAccessEmail(e.email) === normalized) ?? null;
  }, [accessEntries, newAccessEmail]);

  const normalizedActiveEmail = normalizeAccessEmail(currentUserEmail || controller.email);
  const normalizedControllerEmail = normalizeAccessEmail(controller.email);
  const isLinkedSession =
    Boolean(normalizedActiveEmail) &&
    Boolean(normalizedControllerEmail) &&
    normalizedActiveEmail !== normalizedControllerEmail;
  const googleAuthSession = isGoogleSignedIn();

  const primaryAccountOptions = useMemo(() => {
    const map = new Map<string, { email: string; displayName: string; uid: string }>();
    const addCandidate = (email: string, displayName: string, uid?: string) => {
      const cleanEmail = normalizeAccessEmail(email);
      const cleanUid = (uid ?? '').trim();
      if (!cleanEmail || !cleanUid) return;
      map.set(cleanEmail, {
        email: cleanEmail,
        displayName: displayName.trim() || cleanEmail,
        uid: cleanUid,
      });
    };
    if (controller.uid && normalizedControllerEmail) {
      addCandidate(normalizedControllerEmail, controller.displayName, controller.uid);
    }
    if (currentUserUid && normalizedActiveEmail && !isLinkedSession) {
      addCandidate(normalizedActiveEmail, controller.displayName, currentUserUid);
    }
    accessEntries.forEach((e) => {
      if (e.linkedOwnerUid) return;
      const uid = e.lastUid?.trim() || (normalizeAccessEmail(e.email) === normalizedControllerEmail ? controller.uid : '');
      if (uid) {
        addCandidate(e.email, e.displayName, uid);
      }
    });
    return Array.from(map.values()).sort((a, b) => a.email.localeCompare(b.email, 'fr'));
  }, [accessEntries, controller.displayName, controller.uid, currentUserUid, isLinkedSession, normalizedActiveEmail, normalizedControllerEmail]);

  const handleLoadEntryIntoForm = (entry: AccessControlEntry) => {
    setNewAccessEmail(entry.email);
    setNewAccessName(entry.displayName);
    setNewLinkedEmail(normalizeAccessEmail(entry.linkedToEmail));
    setNewPerms({
      allowJtd: getEntryPermValue(entry, 'allowJtd'),
      allowInasep: getEntryPermValue(entry, 'allowInasep'),
      allowSitesnap: getEntryPermValue(entry, 'allowSitesnap'),
      allowRemarques: getEntryPermValue(entry, 'allowRemarques'),
      allowSuiteprog: getEntryPermValue(entry, 'allowSuiteprog'),
      allowPlanning: getEntryPermValue(entry, 'allowPlanning'),
      allowTodo: getEntryPermValue(entry, 'allowTodo'),
      allowCalendar: getEntryPermValue(entry, 'allowCalendar'),
      allowNotes: getEntryPermValue(entry, 'allowNotes'),
    });
  };

  const handleAddAccessSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAccessFeedback(null);
    const normalized = normalizeAccessEmail(newAccessEmail);
    if (!isValidAccessEmail(normalized)) {
      setAccessFeedback({
        ok: false,
        message: 'Veuillez saisir une adresse e-mail valide.',
      });
      return;
    }

    const fallbackName =
      newAccessName.trim() || normalized.split('@')[0] || 'Contrôleur';
    const cleanLinked = normalizeAccessEmail(newLinkedEmail);
    const linkedTarget =
      cleanLinked && cleanLinked !== normalized
        ? primaryAccountOptions.find((o) => o.email === cleanLinked)
        : undefined;
    if (cleanLinked && cleanLinked !== normalized && !linkedTarget) {
      setAccessFeedback({
        ok: false,
        message:
          'Le compte principal choisi doit s’être connecté au moins une fois avant d’y lier cette adresse.',
      });
      return;
    }
    setSavingAccess(true);
    try {
      await onUpsertAccessEntry({
        email: normalized,
        displayName: fallbackName.slice(0, 120),
        role: isRootAdminEmail(normalized) ? 'admin' : 'controller',
        enabled: true,
        ...newPerms,
        linkedToEmail: linkedTarget ? linkedTarget.email : '',
        linkedOwnerUid: linkedTarget ? linkedTarget.uid : '',
      });
      setNewAccessEmail('');
      setNewAccessName('');
      setNewLinkedEmail('');
      setNewPerms({
        allowJtd: true,
        allowInasep: true,
        allowSitesnap: true,
        allowRemarques: true,
        allowSuiteprog: true,
        allowPlanning: true,
        allowTodo: true,
        allowCalendar: true,
        allowNotes: true,
      });
      setAccessFeedback({
        ok: true,
        message: linkedTarget
          ? `Accès enregistré pour ${normalized} (lié à l’espace de ${linkedTarget.email}).`
          : `Accès contrôleur enregistré pour ${normalized}.`,
      });
    } catch (err) {
      setAccessFeedback({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'Impossible d’enregistrer cet accès.',
      });
    } finally {
      setSavingAccess(false);
    }
  };

  const handleToggleAccessField = async (
    entry: AccessControlEntry,
    patch: Partial<
      Pick<
        AccessControlEntry,
        'displayName' | 'enabled' | 'role' | 'linkedToEmail' | 'linkedOwnerUid' | PermissionToggleKey
      >
    >
  ) => {
    setAccessFeedback(null);
    setBusyAccessEmail(entry.email);
    try {
      await onUpsertAccessEntry({
        email: entry.email,
        displayName: (patch.displayName ?? entry.displayName).trim() || entry.email,
        role: patch.role ?? entry.role,
        enabled: patch.enabled ?? entry.enabled,
        allowJtd: patch.allowJtd ?? getEntryPermValue(entry, 'allowJtd'),
        allowInasep: patch.allowInasep ?? getEntryPermValue(entry, 'allowInasep'),
        allowSitesnap: patch.allowSitesnap ?? getEntryPermValue(entry, 'allowSitesnap'),
        allowRemarques: patch.allowRemarques ?? getEntryPermValue(entry, 'allowRemarques'),
        allowSuiteprog: patch.allowSuiteprog ?? getEntryPermValue(entry, 'allowSuiteprog'),
        allowPlanning: patch.allowPlanning ?? getEntryPermValue(entry, 'allowPlanning'),
        allowTodo: patch.allowTodo ?? getEntryPermValue(entry, 'allowTodo'),
        allowCalendar: patch.allowCalendar ?? getEntryPermValue(entry, 'allowCalendar'),
        allowNotes: patch.allowNotes ?? getEntryPermValue(entry, 'allowNotes'),
        linkedToEmail:
          patch.linkedToEmail !== undefined
            ? patch.linkedToEmail
            : entry.linkedToEmail,
        linkedOwnerUid:
          patch.linkedOwnerUid !== undefined
            ? patch.linkedOwnerUid
            : entry.linkedOwnerUid,
      });
      setAccessFeedback({
        ok: true,
        message:
          patch.linkedOwnerUid !== undefined
            ? patch.linkedOwnerUid
              ? `${entry.email} est désormais lié à l’espace de ${patch.linkedToEmail}.`
              : `${entry.email} utilise maintenant son propre espace.`
            : `Droits mis à jour pour ${entry.email}.`,
      });
    } catch (err) {
      setAccessFeedback({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'Impossible de modifier cet accès.',
      });
    } finally {
      setBusyAccessEmail(null);
    }
  };

  const handleSaveAccessName = async (entry: AccessControlEntry) => {
    const clean = editingAccessName.trim().slice(0, 120);
    if (!clean) return;
    await handleToggleAccessField(entry, { displayName: clean });
    setEditingAccessEmail(null);
  };

  const handleSetAllEntryPerms = async (entry: AccessControlEntry, enabledAll: boolean) => {
    await handleToggleAccessField(entry, {
      allowJtd: enabledAll,
      allowInasep: enabledAll,
      allowSitesnap: enabledAll,
      allowRemarques: enabledAll,
      allowSuiteprog: enabledAll,
      allowPlanning: enabledAll,
      allowTodo: enabledAll,
      allowCalendar: enabledAll,
      allowNotes: enabledAll,
    });
  };

  const handleConfirmDeleteAccess = async (email: string) => {
    setAccessFeedback(null);
    setBusyAccessEmail(email);
    try {
      await onDeleteAccessEntry(email);
      setConfirmDeleteEmail(null);
      setAccessFeedback({
        ok: true,
        message: `Accès supprimé pour ${email}.`,
      });
    } catch (err) {
      setAccessFeedback({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'Impossible de supprimer cet accès.',
      });
    } finally {
      setBusyAccessEmail(null);
    }
  };

  const handleSaveConductorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveConductorGrant) return;
    setCgFeedback(null);
    const emailLower = normalizeEmailLower(cgEmail);
    if (!cgProjectId) {
      setCgFeedback({ ok: false, message: 'Veuillez choisir un chantier.' });
      return;
    }
    if (!isValidEmailSyntax(emailLower)) {
      setCgFeedback({ ok: false, message: 'Adresse e-mail invalide.' });
      return;
    }
    const finalRemarks = canGrantRemarks ? cgAllowRemarks : false;
    const finalJdtRole: ConductorJdtRole = canGrantJdt ? cgJdtRole : 'none';
    const finalAllowJdt = finalJdtRole !== 'none';
    if (!finalRemarks && !finalAllowJdt) {
      setCgFeedback({
        ok: false,
        message: 'Activez au moins un accès (Remarques ou un rôle JDT).',
      });
      return;
    }
    if (!cgExpiresDate) {
      setCgFeedback({
        ok: false,
        message: 'Veuillez sélectionner une date d’expiration.',
      });
      return;
    }
    setCgSaving(true);
    try {
      await onSaveConductorGrant({
        projectId: cgProjectId,
        conductorEmail: emailLower,
        conductorName: cgName.trim() || emailLower.split('@')[0],
        allowRemarks: finalRemarks,
        allowJdt: finalAllowJdt,
        jdtRole: finalJdtRole,
        enabled: true,
        expiresDate: cgExpiresDate,
      });
      const proj = projects.find((p) => p.id === cgProjectId);
      const parsedExp = new Date(`${cgExpiresDate}T23:59:59`).getTime();
      setCgLastCreatedGrant({
        id: `preview-${Date.now()}`,
        ownerUid: controller.uid,
        projectId: cgProjectId,
        projectCode: proj?.code || '',
        projectName: proj?.name || '',
        controllerName: controller.displayName,
        conductorEmail: emailLower,
        conductorName: cgName.trim() || emailLower.split('@')[0],
        allowRemarks: finalRemarks,
        allowJdt: finalAllowJdt,
        jdtRole: finalJdtRole,
        enabled: true,
        expiresAtMs: Number.isFinite(parsedExp) ? parsedExp : Date.now(),
      });
      setCgEmail('');
      setCgName('');
      setCgAllowRemarks(false);
      setCgFeedback({
        ok: true,
        message: `Accès temporaire enregistré pour ${emailLower}.`,
      });
    } catch (err) {
      setCgFeedback({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'Impossible d’enregistrer cet accès conducteur.',
      });
    } finally {
      setCgSaving(false);
    }
  };

  const openConductorEditor = (grant: ConductorGrant) => {
    setCgEditingGrantId(grant.id);
    setCgEditingDate(msToIsoDate(grant.expiresAtMs) || addYearsIso(3));
    setCgEditingRemarks(Boolean(grant.allowRemarks));
    setCgEditingJdtRole(
      grant.allowJdt ? (grant.jdtRole ?? 'controleur') : 'none'
    );
  };

  const handleSaveEditedGrant = async (grant: ConductorGrant) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cgEditingDate)) {
      setCgFeedback({ ok: false, message: 'Veuillez choisir une date de validité valide.' });
      return;
    }
    const finalRemarks = canGrantRemarks ? cgEditingRemarks : Boolean(grant.allowRemarks);
    const finalJdtRole: ConductorJdtRole = canGrantJdt
      ? cgEditingJdtRole
      : (grant.allowJdt ? (grant.jdtRole ?? 'controleur') : 'none');
    const finalAllowJdt = finalJdtRole !== 'none';
    if (!finalRemarks && !finalAllowJdt) {
      setCgFeedback({
        ok: false,
        message: 'Activez au moins un accès (Remarques ou un rôle JDT).',
      });
      return;
    }
    setCgFeedback(null);
    setCgSavingEditId(grant.id);
    try {
      if (onSaveConductorGrant) {
        await onSaveConductorGrant({
          projectId: grant.projectId,
          conductorEmail: grant.conductorEmail,
          conductorName: grant.conductorName,
          allowRemarks: finalRemarks,
          allowJdt: finalAllowJdt,
          jdtRole: finalJdtRole,
          enabled: grant.enabled,
          expiresDate: cgEditingDate,
        });
      } else if (onUpdateConductorGrantExpiry) {
        await onUpdateConductorGrantExpiry(grant, cgEditingDate);
      }
      setCgEditingGrantId(null);
      setCgFeedback({
        ok: true,
        message: `Accès et validité mis à jour pour ${grant.conductorEmail}.`,
      });
    } catch (err) {
      setCgFeedback({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'Impossible de modifier cet accès conducteur.',
      });
    } finally {
      setCgSavingEditId(null);
    }
  };

  const handleCopyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(getBocShareUrl());
      setCgCopied(true);
      window.setTimeout(() => setCgCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const tabs: { id: SettingsTab; label: string; icon: React.ReactNode }[] = [
    {
      id: 'account',
      label: allowedApps.calendar ? 'Mon compte & Calendrier' : 'Mon compte',
      icon: <Settings className="w-4 h-4" />,
    },
    ...(canManageConductors
      ? [
          {
            id: 'conductors' as const,
            label: 'Accès conducteurs',
            icon: <ShieldCheck className="w-4 h-4" />,
          },
        ]
      : []),
    ...(isAdmin
      ? [
          {
            id: 'admin' as const,
            label: 'Contrôleurs & Droits',
            icon: <Users className="w-4 h-4" />,
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <div className="p-2.5 rounded-xl bg-gradient-to-br from-[#0B1F4D] to-blue-700 text-white shadow-xs shrink-0">
          <Settings className="w-5 h-5" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-slate-900">Paramètres B.O.C</h1>
        </div>
      </div>

      {/* Tabs navigation */}
      {tabs.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2">
          {tabs.map((tab) => {
            const active = activeSettingsTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSettingsTab(tab.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  active
                    ? 'bg-[#0B1F4D] text-white shadow-xs'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* TAB 1: MON COMPTE & CALENDRIER */}
      {activeSettingsTab === 'account' && (
        <div className="space-y-6">
          <section className="bg-gradient-to-r from-emerald-50/80 via-white to-white border border-emerald-200/80 rounded-2xl shadow-xs p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <h2 className="text-sm font-semibold text-slate-900">
                  Compte connecté
                </h2>
                <p className="text-xs text-slate-600">
                  {controller.displayName} ·{' '}
                  <span className="font-mono">{normalizedActiveEmail || controller.email}</span>
                </p>
                {isLinkedSession && (
                  <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-blue-800 bg-blue-50 border border-blue-200/80 rounded-lg px-2 py-0.5 mt-1">
                    <Link2 className="w-3 h-3 shrink-0" />
                    <span>
                      Espace personnel partagé avec{' '}
                      <span className="font-mono">{controller.email}</span>
                    </span>
                  </p>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {isAdmin && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-100 text-blue-900 text-xs font-semibold">
                  <UserCheck className="w-3.5 h-3.5 text-blue-700" />
                  <span>Administrateur B.O.C</span>
                </span>
              )}
              <div className="text-xs font-semibold text-emerald-700 whitespace-nowrap">
                Actif
              </div>
            </div>
          </section>

          {controller.linksLocked ? (
            lockedAppCards.length > 0 && (
              <section className="bg-white border border-slate-200/90 rounded-2xl shadow-xs p-5 space-y-4">
                <div className="flex items-start gap-3">
                  <Lock className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <h2 className="text-sm font-semibold text-slate-900">
                      {lockedAppCards.length === 1
                        ? 'Application autorisée'
                        : 'Applications autorisées'}
                    </h2>
                  </div>
                </div>

                <div
                  className={`grid grid-cols-1 gap-3.5 pt-1 ${
                    lockedAppCards.length === 1
                      ? 'max-w-md'
                      : lockedAppCards.length === 2
                      ? 'sm:grid-cols-2'
                      : lockedAppCards.length === 3
                      ? 'sm:grid-cols-2 lg:grid-cols-3'
                      : lockedAppCards.length === 4
                      ? 'sm:grid-cols-2 lg:grid-cols-4'
                      : 'sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5'
                  }`}
                >
                  {lockedAppCards.map((app) => (
                    <div
                      key={app.id}
                      className="border border-slate-200/80 bg-slate-50/70 rounded-xl p-3.5 flex items-center gap-3 min-w-0"
                    >
                      <img
                        src={app.iconSrc}
                        alt={`Icône ${app.name}`}
                        referrerPolicy="no-referrer"
                        className={
                          app.imgClassName ||
                          'w-10 h-10 rounded-lg border border-slate-200 bg-white object-contain shrink-0'
                        }
                      />
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-slate-900 truncate">
                          {app.name}
                        </h3>
                        <p
                          className={`text-[11px] font-medium mt-0.5 leading-snug ${
                            app.isActive ? 'text-emerald-700' : 'text-slate-500'
                          }`}
                        >
                          {app.statusText}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )
          ) : (
            visibleAppsList.length > 0 && (
              <form onSubmit={handleSubmit} className="space-y-5">
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                  <div className="space-y-1">
                    <h2 className="text-sm font-semibold text-slate-900">
                      Saisie unique des liens d’applications
                    </h2>
                    <p className="text-xs text-slate-600">
                      Collez les liens des applications puis validez.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    {visibleAppsList.map((app) => (
                      <div
                        key={app.id}
                        className="border border-slate-200 rounded-lg p-4 space-y-3 bg-slate-50"
                      >
                        <div>
                          <h3 className="text-sm font-semibold text-slate-900">
                            {app.name}
                          </h3>
                          <p className="text-xs text-slate-500 mt-0.5">{app.desc}</p>
                        </div>
                        <div>
                          <label
                            htmlFor={`input-${app.id}`}
                            className="block text-xs font-medium text-slate-700 mb-1"
                          >
                            URL de l’application
                          </label>
                          <input
                            id={`input-${app.id}`}
                            type="url"
                            value={app.value}
                            onChange={(e) => app.setter(e.target.value)}
                            placeholder="https://ais-pre-....run.app"
                            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  {errorMsg && (
                    <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                      {errorMsg}
                    </div>
                  )}

                  <div className="pt-2 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <label className="inline-flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={confirmLock}
                        onChange={(e) => setConfirmLock(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                      />
                      <span>
                        Je confirme que ces liens sont définitifs.
                      </span>
                    </label>

                    <button
                      type="submit"
                      disabled={saving}
                      className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-blue-700 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Lock className="w-4 h-4" />
                      <span>
                        {saving
                          ? 'Verrouillage...'
                          : 'Enregistrer et verrouiller définitivement'}
                      </span>
                    </button>
                  </div>
                </div>
              </form>
            )
          )}

          {!controller.linksLocked && lockedAppCards.some((c) => c.id === 'remarques' || c.id === 'suiteporg') && (
            <section className="bg-white border border-slate-200/90 rounded-2xl shadow-xs p-5 space-y-3">
              <div className="flex items-start gap-3">
                <Lock className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Applications intégrées
                  </h2>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 max-w-2xl">
                {lockedAppCards
                  .filter((c) => c.id === 'remarques' || c.id === 'suiteporg')
                  .map((app) => (
                    <div
                      key={app.id}
                      className="border border-slate-200/80 bg-slate-50/70 rounded-xl p-3.5 flex items-center gap-3 min-w-0"
                    >
                      <img
                        src={app.iconSrc}
                        alt={`Icône ${app.name}`}
                        referrerPolicy="no-referrer"
                        className={
                          app.imgClassName ||
                          'w-10 h-10 rounded-lg border border-slate-200 bg-white object-contain shrink-0'
                        }
                      />
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-slate-900 truncate">
                          {app.name}
                        </h3>
                        <p className="text-[11px] font-medium text-emerald-700 mt-0.5 leading-snug">
                          {app.statusText}
                        </p>
                      </div>
                    </div>
                  ))}
              </div>
            </section>
          )}

          {allowedApps.calendar && (
            <section className="bg-white border border-slate-200/90 rounded-2xl shadow-xs overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200/80 bg-gradient-to-r from-sky-50/75 via-blue-50/35 to-white flex items-start gap-3">
                <MailPlus className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Invitations calendrier
                  </h2>
                </div>
              </div>

              <div className="px-5 pt-4 space-y-2.5">
                <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/60 p-3.5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5 text-xs min-w-0">
                      <div className="font-semibold text-emerald-950">
                        {googleAuthSession ? (
                          <>
                            Expéditeur :{' '}
                            <span className="font-mono">{normalizedActiveEmail || controller.email}</span>
                          </>
                        ) : (
                          <>
                            Session :{' '}
                            <span className="font-mono">{normalizedActiveEmail || controller.email}</span>
                          </>
                        )}
                      </div>
                      {!googleAuthSession && (
                        <div className="text-[11px] text-slate-600 leading-snug">
                          Google Calendar nécessite un compte Google (Gmail) pour envoyer des invitations. Renseignez votre adresse Gmail ci-dessous pour l’autoriser sans quitter votre session actuelle.
                        </div>
                      )}
                    </div>
                    {mailAuthActive || Boolean(getCachedCalendarAccessToken()) ? (
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-emerald-200 text-xs font-semibold text-emerald-800 whitespace-nowrap">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          <span>
                            Autorisation active
                            {!googleAuthSession && (authorizedCalEmail || calendarGoogleEmail)
                              ? ` · ${authorizedCalEmail || calendarGoogleEmail}`
                              : ''}
                          </span>
                        </span>
                        {!googleAuthSession && (
                          <button
                            type="button"
                            onClick={handleResetCalendarAuth}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                          >
                            Changer
                          </button>
                        )}
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={authorizingMail}
                        onClick={() => void handleAuthorizeMail()}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-emerald-300 text-xs font-semibold text-emerald-900 hover:bg-emerald-100/60 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span>
                          {authorizingMail
                            ? 'Activation...'
                            : !googleAuthSession
                            ? 'Autoriser Google Calendar'
                            : mailAuthEverGranted
                            ? 'Rafraîchir la session (1 clic)'
                            : 'Autoriser Calendrier'}
                        </span>
                      </button>
                    )}
                  </div>

                  {!googleAuthSession && !(mailAuthActive || Boolean(getCachedCalendarAccessToken())) && (
                    <div className="flex flex-col sm:flex-row sm:items-end gap-2 pt-2 border-t border-emerald-200/70">
                      <label className="flex-1 space-y-1 min-w-0">
                        <span className="block text-[11px] font-semibold text-emerald-950">
                          Adresse Gmail utilisée pour les invitations Google Calendar
                        </span>
                        <input
                          type="email"
                          value={calendarGoogleEmail}
                          onChange={(e) => {
                            const val = e.target.value;
                            setCalendarGoogleEmail(val);
                            setMailAuthError(null);
                            if (!val.trim() || isValidEmailSyntax(val.trim())) {
                              setPreferredCalendarGoogleEmail(val, calEmailScopeKey);
                            }
                          }}
                          placeholder="Ex. prenom.nom@gmail.com"
                          className="w-full rounded-lg border border-emerald-300/90 bg-white px-3 py-1.5 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      </label>
                    </div>
                  )}
                </div>
                {mailAuthError && (
                  <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                    {mailAuthError}
                  </div>
                )}
              </div>

              <form onSubmit={handleSaveInviteEmails} className="p-5 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {[
                    {
                      id: 'invite-email-1',
                      label: 'Adresse 1 (optionnelle)',
                      val: inviteSlot1,
                      setter: setInviteSlot1,
                      placeholder: 'Ex. nom@gmail.com',
                    },
                    {
                      id: 'invite-email-2',
                      label: 'Adresse 2 (optionnelle)',
                      val: inviteSlot2,
                      setter: setInviteSlot2,
                      placeholder: 'Ex. nom@outlook.com',
                    },
                    {
                      id: 'invite-email-3',
                      label: 'Adresse 3 (optionnelle)',
                      val: inviteSlot3,
                      setter: setInviteSlot3,
                      placeholder: 'Ex. collegue@inasep.be',
                    },
                  ].map((slot) => (
                    <div key={slot.id}>
                      <label
                        htmlFor={slot.id}
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        {slot.label}
                      </label>
                      <input
                        id={slot.id}
                        type="email"
                        value={slot.val}
                        onChange={(e) => {
                          slot.setter(e.target.value);
                          setEmailSavedMsg(false);
                        }}
                        placeholder={slot.placeholder}
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  ))}
                </div>

                {emailError && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                    {emailError}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                  <span className="text-xs text-slate-500">
                    <span className="font-mono font-semibold text-slate-800">
                      {controller.calendarInviteEmails.length}/3
                    </span>{' '}
                    adresse(s)
                  </span>

                  <div className="flex items-center gap-3">
                    {emailSavedMsg && (
                      <span className="text-xs font-semibold text-emerald-700">
                        Enregistré
                      </span>
                    )}
                    <button
                      type="submit"
                      disabled={savingEmails}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-blue-700 to-sky-600 text-xs font-semibold text-white hover:from-blue-800 hover:to-sky-700 disabled:opacity-60 shadow-xs transition-all whitespace-nowrap cursor-pointer"
                    >
                      <span>
                        {savingEmails ? 'Enregistrement...' : 'Enregistrer les adresses'}
                      </span>
                    </button>
                  </div>
                </div>
              </form>
            </section>
          )}

          <section className="bg-white border border-slate-200/90 rounded-2xl shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200/80 bg-gradient-to-r from-indigo-50/75 via-sky-50/40 to-white flex items-start gap-3">
              <HardDriveDownload className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Sauvegarde locale
                </h2>
              </div>
            </div>

            <div className="p-5 space-y-5">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                      <FolderOpen className="w-4 h-4 text-blue-700 shrink-0" />
                      <span>
                        Dossier automatique
                      </span>
                    </div>
                    {localBackup.metadata ? (
                      <div className="text-xs text-slate-600 space-y-0.5">
                        <div>
                          Dossier sélectionné :{' '}
                          <span className="font-mono font-semibold text-slate-900">
                            {localBackup.metadata.folderName}
                          </span>{' '}
                          ·{' '}
                          {localBackup.permission === 'granted' ? (
                            <span className="font-semibold text-emerald-700">
                              Actif pour cette session
                            </span>
                          ) : (
                            <span className="font-semibold text-amber-700">
                              Réactivation requise (1 clic)
                            </span>
                          )}
                        </div>
                        {localBackup.metadata.lastSavedAt && (
                          <div className="text-[11px] text-slate-500">
                            Dernière sauvegarde :{' '}
                            <span className="font-mono">
                              {new Date(localBackup.metadata.lastSavedAt).toLocaleString('fr-BE')}
                            </span>
                            {localBackup.metadata.lastSavedFile
                              ? ` (${localBackup.metadata.lastSavedFile})`
                              : ''}
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500">
                        Aucun dossier sélectionné.
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {localBackup.metadata && localBackup.permission !== 'granted' && (
                      <button
                        type="button"
                        onClick={() => void localBackup.onReactivateFolder()}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-600 text-xs font-semibold text-white hover:bg-amber-700 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Réactiver le dossier</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={!localBackup.supported}
                      onClick={() => void localBackup.onChooseFolder()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-blue-200 bg-white text-xs font-semibold text-blue-800 hover:bg-blue-50 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>
                        {localBackup.metadata
                          ? 'Changer de dossier'
                          : 'Choisir le dossier'}
                      </span>
                    </button>

                    {localBackup.metadata && (
                      <button
                        type="button"
                        onClick={() => void localBackup.onRemoveFolder()}
                        title="Retirer le dossier local de cet appareil"
                        className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-600 hover:bg-red-50 hover:text-red-700 hover:border-red-200 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Retirer</span>
                      </button>
                    )}
                  </div>
                </div>

                {!localBackup.supported && (
                  <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-900">
                    Dossier automatique non pris en charge par ce navigateur (utilisez le téléchargement .JSON).
                  </div>
                )}

                <div className="pt-3 border-t border-slate-200/80 space-y-3">
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-slate-800">
                      Enregistrement automatique périodique
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          { value: 0, label: 'Jamais (bouton Sauvegarder uniquement)' },
                          { value: 5, label: '5 min' },
                          { value: 10, label: '10 min' },
                          { value: 15, label: '15 min' },
                          { value: 30, label: '30 min' },
                        ] as const
                      ).map((opt) => {
                        const active =
                          localBackup.settings.autoIntervalMinutes === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => {
                              void localBackup.onUpdateSettings({
                                ...localBackup.settings,
                                autoIntervalMinutes:
                                  opt.value as AutoBackupIntervalMinutes,
                              });
                            }}
                            className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                              active
                                ? 'bg-blue-700 border-blue-700 text-white shadow-2xs'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {(
                      [
                        {
                          key: 'autoOnOpen',
                          label:
                            'Toujours sauvegarder à l’ouverture (écrase le précédent)',
                        },
                        {
                          key: 'autoOnHideOrClose',
                          label: 'Sauvegarder au changement d’onglet / fermeture',
                        },
                      ] as const
                    ).map((item) => (
                      <label
                        key={item.key}
                        className="flex items-center gap-2 rounded-lg bg-white border border-slate-200 px-3 py-2 text-xs text-slate-700 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={localBackup.settings[item.key]}
                          onChange={(e) => {
                            void localBackup.onUpdateSettings({
                              ...localBackup.settings,
                              [item.key]: e.target.checked,
                            });
                          }}
                          className="w-3.5 h-3.5 rounded border-slate-300 text-blue-700"
                        />
                        <span>{item.label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                {localBackup.error && (
                  <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                    {localBackup.error}
                  </div>
                )}

              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={localBackup.saving}
                  onClick={() => void localBackup.onSaveNow()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-xs font-semibold text-white hover:from-emerald-700 hover:to-teal-700 disabled:opacity-60 shadow-xs transition-all whitespace-nowrap cursor-pointer"
                >
                  <Save className="w-4 h-4 shrink-0" />
                  <span>
                    {localBackup.saving
                      ? 'Sauvegarde...'
                      : localBackup.metadata
                      ? 'Sauvegarder maintenant dans le dossier'
                      : 'Sauvegarder maintenant (.JSON)'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onExportBackup}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Download className="w-4 h-4 text-blue-700 shrink-0" />
                  <span>Télécharger copie (.JSON)</span>
                </button>

                <button
                  type="button"
                  disabled={restoring}
                  onClick={() => restoreInputRef.current?.click()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-blue-700 to-sky-600 text-xs font-semibold text-white hover:from-blue-800 hover:to-sky-700 disabled:opacity-60 shadow-xs transition-all whitespace-nowrap cursor-pointer"
                >
                  <Upload className="w-4 h-4 shrink-0" />
                  <span>
                    {restoring
                      ? 'Restauration en cours...'
                      : 'Restaurer sauvegarde B.O.C (.JSON)'}
                  </span>
                </button>

                <input
                  ref={restoreInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleRestoreFileChange}
                  className="hidden"
                />
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 pt-0.5">
                <span title={jsonVersions.lastExport?.fileName || undefined}>
                  Dernière sauvegarde JSON :{' '}
                  <strong className="font-semibold text-slate-700">
                    {formatJsonVersionDate(
                      localBackup.metadata?.lastSavedAt || jsonVersions.lastExport?.at
                    ) || 'aucune enregistrée'}
                  </strong>
                </span>
                <span title={jsonVersions.lastImport?.fileName || undefined}>
                  Dernière version importée :{' '}
                  <strong className="font-semibold text-slate-700">
                    {formatJsonVersionDate(jsonVersions.lastImport?.at) || 'aucune enregistrée'}
                  </strong>
                </span>
              </div>

              {restoreFeedback && (
                <div
                  className={`p-3 rounded-xl border text-xs font-medium ${
                    restoreFeedback.ok
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-red-50 border-red-200 text-red-800'
                  }`}
                >
                  {restoreFeedback.message}
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: ACCÈS CONDUCTEURS (Temporaires par chantier) */}
      {activeSettingsTab === 'conductors' && canManageConductors && (
        <section className="bg-white border border-slate-200/90 rounded-2xl shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200/80 bg-gradient-to-r from-teal-50/85 via-emerald-50/40 to-white flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Accès conducteurs
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  3 ans · JDT lecture/visa par défaut · arrêt auto à l’archivage.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyShareLink()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-teal-200 text-xs font-bold text-teal-800 hover:bg-teal-50 cursor-pointer shrink-0"
            >
              {cgCopied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Lien copié</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copier le lien B.O.C</span>
                </>
              )}
            </button>
          </div>

          <div className="p-5 space-y-5">
            {projects.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">
                Aucun dossier de chantier disponible. Créez un chantier pour attribuer des accès conducteurs.
              </div>
            ) : (
              <form
                onSubmit={handleSaveConductorSubmit}
                className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 space-y-3.5"
              >
                <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                  <UserPlus className="w-4 h-4 text-teal-700" />
                  <span>Attribuer ou mettre à jour un accès conducteur</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-slate-600">
                      Chantier *
                    </span>
                    <select
                      value={cgProjectId}
                      onChange={(e) => setCgProjectId(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                    >
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code} — {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-slate-600">
                      E-mail conducteur *
                    </span>
                    <input
                      type="email"
                      required
                      value={cgEmail}
                      onChange={(e) => setCgEmail(e.target.value)}
                      placeholder="conducteur@entreprise.be"
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-slate-600">
                      Nom / Entreprise
                    </span>
                    <input
                      type="text"
                      value={cgName}
                      onChange={(e) => setCgName(e.target.value)}
                      placeholder="Ex. M. Dupont"
                      maxLength={120}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-slate-600">
                      Validité (défaut : 3 ans) *
                    </span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="date"
                        required
                        value={cgExpiresDate}
                        onChange={(e) => setCgExpiresDate(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </div>
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-3">
                    {canGrantRemarks && (
                      <label className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={cgAllowRemarks}
                          onChange={(e) => setCgAllowRemarks(e.target.checked)}
                          className="w-4 h-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                        />
                        <MessageSquareWarning className="w-3.5 h-3.5 text-teal-600" />
                        <span>Remarques (Accès conducteur)</span>
                      </label>
                    )}

                    {canGrantJdt && (
                      <label className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800">
                        <ClipboardList className="w-3.5 h-3.5 text-sky-600" />
                        <span>JDT :</span>
                        <select
                          value={cgJdtRole}
                          onChange={(e) =>
                            setCgJdtRole(e.target.value as ConductorJdtRole)
                          }
                          className="bg-transparent text-xs font-bold text-slate-900 focus:outline-none cursor-pointer"
                        >
                          <option value="controleur">Contrôleur (lecture / visa)</option>
                          <option value="co-redacteur">Co-rédacteur (brouillons)</option>
                          <option value="none">Aucun accès</option>
                        </select>
                      </label>
                    )}

                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setCgExpiresDate(addDaysIso(30))}
                        className="px-2 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-600 cursor-pointer"
                      >
                        +30j
                      </button>
                      <button
                        type="button"
                        onClick={() => setCgExpiresDate(addDaysIso(90))}
                        className="px-2 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-600 cursor-pointer"
                      >
                        +90j
                      </button>
                      <button
                        type="button"
                        onClick={() => setCgExpiresDate(addYearsIso(1))}
                        className="px-2 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-600 cursor-pointer"
                      >
                        +1 an
                      </button>
                      <button
                        type="button"
                        onClick={() => setCgExpiresDate(addYearsIso(3))}
                        className="px-2 py-1 rounded-md border border-teal-200 bg-teal-50 hover:bg-teal-100 text-[11px] font-bold text-teal-800 cursor-pointer"
                      >
                        +3 ans
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={cgSaving}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-xs font-bold text-white cursor-pointer whitespace-nowrap shadow-xs"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>{cgSaving ? 'Enregistrement…' : 'Accorder l’accès'}</span>
                  </button>
                </div>
              </form>
            )}

            {cgFeedback && (
              <div
                className={`p-3 rounded-xl border text-xs font-medium flex flex-wrap items-center justify-between gap-2 ${
                  cgFeedback.ok
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                <span>{cgFeedback.message}</span>
                {cgFeedback.ok && cgLastCreatedGrant && (
                  <button
                    type="button"
                    onClick={() => setCgEmailModalGrant(cgLastCreatedGrant)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-emerald-300 text-xs font-bold text-emerald-900 hover:bg-emerald-100/70 cursor-pointer shrink-0"
                  >
                    <Mail className="w-3.5 h-3.5 text-blue-700" />
                    <span>Préparer le mail d’invitation</span>
                  </button>
                )}
              </div>
            )}

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Accès actifs & enregistrés ({filteredConductorGrants.length})
                </h3>
                {projects.length > 1 && (
                  <select
                    value={cgFilterProjectId}
                    onChange={(e) => setCgFilterProjectId(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700"
                  >
                    <option value="all">Tous les chantiers</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} — {p.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {filteredConductorGrants.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                  Aucun accès conducteur temporaire enregistré pour cette sélection.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {filteredConductorGrants.map((grant) => {
                    const expired =
                      grant.expiresAtMs > 0 && grant.expiresAtMs < Date.now();
                    const isArchivedProj = archivedProjectSet.has(grant.projectId);
                    const isEditingDate = cgEditingGrantId === grant.id;
                    const jdtLabel =
                      grant.allowJdt
                        ? grant.jdtRole === 'co-redacteur'
                          ? 'JDT · Co-rédacteur'
                          : 'JDT · Lecture / visa'
                        : null;
                    return (
                      <div
                        key={grant.id}
                        className={`p-3.5 space-y-2 ${
                          !grant.enabled || expired ? 'bg-slate-50 opacity-90' : 'bg-white'
                        }`}
                      >
                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-bold text-slate-900">
                                {grant.conductorName || grant.conductorEmail}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">
                                {grant.projectCode}
                              </span>
                              {isArchivedProj && (
                                <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px] font-bold">
                                  Dossier archivé
                                </span>
                              )}
                              {grant.allowRemarks && (
                                <span className="px-1.5 py-0.5 rounded bg-teal-50 border border-teal-200 text-teal-800 text-[10px] font-bold">
                                  Remarques
                                </span>
                              )}
                              {jdtLabel && (
                                <span className="px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-800 text-[10px] font-bold">
                                  {jdtLabel}
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => openConductorEditor(grant)}
                                title="Modifier les accès et la date de validité"
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer hover:ring-1 hover:ring-teal-400 ${
                                  expired
                                    ? 'bg-rose-100 text-rose-800'
                                    : grant.enabled
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                <Clock className="w-2.5 h-2.5" />
                                {expired
                                  ? `Expiré (${formatDateFrShort(msToIsoDate(grant.expiresAtMs))})`
                                  : grant.enabled
                                  ? `Jusqu’au ${formatDateFrShort(msToIsoDate(grant.expiresAtMs))}`
                                  : `Suspendu (${formatDateFrShort(msToIsoDate(grant.expiresAtMs))})`}
                                <Pencil className="w-2.5 h-2.5 opacity-70" />
                              </button>
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 truncate">
                              {grant.conductorEmail} · {grant.projectName}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setCgEmailModalGrant(grant)}
                              title="Préparer le mail d’invitation prêt à envoyer"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100 text-[11px] font-semibold cursor-pointer"
                            >
                              <Mail className="w-3 h-3" />
                              <span>Mail</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (isEditingDate) setCgEditingGrantId(null);
                                else openConductorEditor(grant);
                              }}
                              title="Modifier les accès et la date de validité"
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                                isEditingDate
                                  ? 'border-teal-300 bg-teal-50 text-teal-800'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <Pencil className="w-3 h-3" />
                              <span>Modifier</span>
                            </button>
                            {onToggleConductorGrantEnabled && (
                              <button
                                type="button"
                                onClick={() =>
                                  void onToggleConductorGrantEnabled(
                                    grant,
                                    !grant.enabled
                                  )
                                }
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                                  grant.enabled
                                    ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                    : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                }`}
                              >
                                <Power className="w-3 h-3" />
                                <span>{grant.enabled ? 'Suspendre' : 'Réactiver'}</span>
                              </button>
                            )}
                            {onDeleteConductorGrant && (
                              <button
                                type="button"
                                onClick={() => void onDeleteConductorGrant(grant)}
                                title="Révoquer définitivement"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 text-[11px] font-semibold cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Révoquer</span>
                              </button>
                            )}
                          </div>
                        </div>

                        {isEditingDate && (
                          <div className="space-y-2.5 pt-2.5 border-t border-slate-100 bg-slate-50/80 rounded-lg px-3 py-2.5">
                            <div className="flex flex-wrap items-center gap-2.5">
                              {canGrantRemarks && (
                                <label className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={cgEditingRemarks}
                                    onChange={(e) => setCgEditingRemarks(e.target.checked)}
                                    className="w-3.5 h-3.5 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                                  />
                                  <MessageSquareWarning className="w-3.5 h-3.5 text-teal-600" />
                                  <span>Remarques</span>
                                </label>
                              )}
                              {canGrantJdt && (
                                <label className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800">
                                  <ClipboardList className="w-3.5 h-3.5 text-sky-600" />
                                  <span>JDT :</span>
                                  <select
                                    value={cgEditingJdtRole}
                                    onChange={(e) =>
                                      setCgEditingJdtRole(e.target.value as ConductorJdtRole)
                                    }
                                    className="bg-transparent text-[11px] font-bold text-slate-900 focus:outline-none cursor-pointer"
                                  >
                                    <option value="controleur">Contrôleur (lecture / visa)</option>
                                    <option value="co-redacteur">Co-rédacteur (brouillons)</option>
                                    <option value="none">Aucun accès</option>
                                  </select>
                                </label>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[11px] font-semibold text-slate-700">
                                Validité :
                              </span>
                              <input
                                type="date"
                                value={cgEditingDate}
                                onChange={(e) => setCgEditingDate(e.target.value)}
                                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                              />
                              <button
                                type="button"
                                onClick={() => setCgEditingDate(addDaysIso(30))}
                                className="px-2 py-0.5 rounded border border-slate-200 bg-white text-[10px] font-semibold text-slate-600 hover:border-teal-400 cursor-pointer"
                              >
                                +30j
                              </button>
                              <button
                                type="button"
                                onClick={() => setCgEditingDate(addYearsIso(1))}
                                className="px-2 py-0.5 rounded border border-slate-200 bg-white text-[10px] font-semibold text-slate-600 hover:border-teal-400 cursor-pointer"
                              >
                                +1 an
                              </button>
                              <button
                                type="button"
                                onClick={() => setCgEditingDate(addYearsIso(3))}
                                className="px-2 py-0.5 rounded border border-teal-200 bg-teal-50 text-[10px] font-bold text-teal-800 cursor-pointer"
                              >
                                +3 ans
                              </button>
                              <div className="flex items-center gap-1.5 ml-auto">
                                <button
                                  type="button"
                                  onClick={() => setCgEditingGrantId(null)}
                                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-600 cursor-pointer"
                                >
                                  Annuler
                                </button>
                                <button
                                  type="button"
                                  disabled={cgSavingEditId === grant.id}
                                  onClick={() => void handleSaveEditedGrant(grant)}
                                  className="px-3 py-1 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-[11px] font-bold text-white cursor-pointer"
                                >
                                  {cgSavingEditId === grant.id ? 'Enregistrement…' : 'Enregistrer'}
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* TAB 3: CONTRÔLEURS & DROITS (STRICTEMENT ADMIN) */}
      {activeSettingsTab === 'admin' && isAdmin && (
        <section className="bg-white border border-slate-200/90 rounded-2xl shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200/80 bg-gradient-to-r from-blue-50/85 via-indigo-50/40 to-white flex items-start gap-3">
            <Users className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Contrôleurs & droits
              </h2>
            </div>
          </div>

          <div className="p-5 space-y-5">
            <form
              onSubmit={handleAddAccessSubmit}
              className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 space-y-4"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                <UserPlus className="w-4 h-4 text-blue-700" />
                <span>Ajouter ou mettre à jour un contrôleur autorisé</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor="access-new-email"
                    className="block text-[11px] font-medium text-slate-600 mb-1"
                  >
                    Adresse e-mail *
                  </label>
                  <input
                    id="access-new-email"
                    type="email"
                    required
                    value={newAccessEmail}
                    onChange={(e) => setNewAccessEmail(e.target.value)}
                    placeholder="Ex. collegue@inasep.be"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label
                    htmlFor="access-new-name"
                    className="block text-[11px] font-medium text-slate-600 mb-1"
                  >
                    Nom / libellé
                  </label>
                  <input
                    id="access-new-name"
                    type="text"
                    value={newAccessName}
                    onChange={(e) => setNewAccessName(e.target.value)}
                    placeholder="Ex. Jean Dupont"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label
                    htmlFor="access-new-link"
                    className="block text-[11px] font-medium text-slate-600 mb-1"
                  >
                    Lier à l’espace de (optionnel)
                  </label>
                  <select
                    id="access-new-link"
                    value={newLinkedEmail}
                    onChange={(e) => setNewLinkedEmail(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="">Espace personnel séparé</option>
                    {primaryAccountOptions
                      .filter((o) => o.email !== normalizeAccessEmail(newAccessEmail))
                      .map((opt) => (
                        <option key={opt.email} value={opt.email}>
                          {opt.displayName} ({opt.email})
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] font-semibold text-slate-500">
                  Droits à accorder :
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setNewPerms({
                        allowJtd: true,
                        allowInasep: true,
                        allowSitesnap: true,
                        allowRemarques: true,
                        allowSuiteprog: true,
                        allowPlanning: true,
                        allowTodo: true,
                        allowCalendar: true,
                        allowNotes: true,
                      })
                    }
                    className="px-2 py-0.5 rounded-md border border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100 text-[11px] font-semibold cursor-pointer"
                  >
                    Tout cocher
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setNewPerms({
                        allowJtd: false,
                        allowInasep: false,
                        allowSitesnap: false,
                        allowRemarques: false,
                        allowSuiteprog: false,
                        allowPlanning: false,
                        allowTodo: false,
                        allowCalendar: false,
                        allowNotes: false,
                      })
                    }
                    className="px-2 py-0.5 rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 text-[11px] font-semibold cursor-pointer"
                  >
                    Tout décocher
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    Applications intégrées
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {APP_PERMISSION_ITEMS.filter((i) => i.group === 'app').map((item) => (
                      <label
                        key={item.key}
                        className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={newPerms[item.key]}
                          onChange={(e) =>
                            setNewPerms((prev) => ({
                              ...prev,
                              [item.key]: e.target.checked,
                            }))
                          }
                          className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                        />
                        <span>{item.label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    Outils B.O.C
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {APP_PERMISSION_ITEMS.filter((i) => i.group === 'tool').map((item) => (
                      <label
                        key={item.key}
                        className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={newPerms[item.key]}
                          onChange={(e) =>
                            setNewPerms((prev) => ({
                              ...prev,
                              [item.key]: e.target.checked,
                            }))
                          }
                          className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                        />
                        <span>{item.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>

              {existingNewEmailEntry && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
                  <span>
                    Cet e-mail existe déjà ({existingNewEmailEntry.displayName}). Enregistrer remplacera ses droits actuels.
                  </span>
                  <button
                    type="button"
                    onClick={() => handleLoadEntryIntoForm(existingNewEmailEntry)}
                    className="px-2.5 py-1 rounded-md border border-amber-300 bg-white hover:bg-amber-100 text-[11px] font-bold text-amber-900 cursor-pointer shrink-0"
                  >
                    Charger ses droits actuels
                  </button>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingAccess}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-blue-700 to-sky-600 text-xs font-semibold text-white hover:from-blue-800 hover:to-sky-700 disabled:opacity-60 shadow-xs transition-all whitespace-nowrap cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>
                    {savingAccess
                      ? 'Enregistrement...'
                      : existingNewEmailEntry
                      ? 'Mettre à jour ce contrôleur'
                      : 'Autoriser ce contrôleur'}
                  </span>
                </button>
              </div>
            </form>

            {accessFeedback && (
              <div
                className={`p-3 rounded-xl border text-xs font-medium ${
                  accessFeedback.ok
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                {accessFeedback.message}
              </div>
            )}

            <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
              {accessEntries.map((entry) => {
                const isRoot = Boolean(entry.isRootAdmin || isRootAdminEmail(entry.email));
                const isBusy = busyAccessEmail === entry.email;
                const isEditingName = editingAccessEmail === entry.email;
                const appItems = APP_PERMISSION_ITEMS.filter((i) => i.group === 'app');
                const toolItems = APP_PERMISSION_ITEMS.filter((i) => i.group === 'tool');
                return (
                  <div
                    key={entry.email}
                    className={`p-4 space-y-3 ${
                      entry.enabled ? 'bg-white' : 'bg-slate-50/80 opacity-85'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          {isEditingName ? (
                            <div className="inline-flex items-center gap-1.5">
                              <input
                                type="text"
                                autoFocus
                                maxLength={120}
                                value={editingAccessName}
                                onChange={(e) => setEditingAccessName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') void handleSaveAccessName(entry);
                                  if (e.key === 'Escape') setEditingAccessEmail(null);
                                }}
                                className="rounded-lg border border-blue-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                              />
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleSaveAccessName(entry)}
                                className="px-2 py-1 rounded-lg bg-blue-700 text-white text-[11px] font-bold hover:bg-blue-800 cursor-pointer"
                              >
                                OK
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingAccessEmail(null)}
                                className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-slate-600 text-[11px] font-semibold cursor-pointer"
                              >
                                Annuler
                              </button>
                            </div>
                          ) : (
                            <span className="text-sm font-bold text-slate-900">
                              {entry.displayName}
                            </span>
                          )}
                          {isRoot ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-100 text-blue-900 text-[11px] font-semibold">
                              <ShieldCheck className="w-3 h-3" />
                              <span>Admin racine · protégé</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-semibold">
                              Contrôleur
                            </span>
                          )}
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                              entry.enabled
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-red-100 text-red-800'
                            }`}
                          >
                            {entry.enabled ? 'Accès actif' : 'Bloqué'}
                          </span>
                          {entry.linkedOwnerUid && entry.linkedToEmail && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-100 text-sky-900 text-[11px] font-semibold">
                              <Link2 className="w-3 h-3" />
                              <span>Lié à {entry.linkedToEmail}</span>
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-mono text-slate-500">
                          {entry.email}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                            <Link2 className="w-3 h-3 text-blue-700" />
                            <span>Espace :</span>
                            <select
                              disabled={isBusy}
                              value={normalizeAccessEmail(entry.linkedToEmail)}
                              onChange={(e) => {
                                const chosenEmail = normalizeAccessEmail(e.target.value);
                                if (!chosenEmail) {
                                  void handleToggleAccessField(entry, {
                                    linkedToEmail: '',
                                    linkedOwnerUid: '',
                                  });
                                  return;
                                }
                                const opt = primaryAccountOptions.find(
                                  (o) => o.email === chosenEmail
                                );
                                if (!opt) return;
                                void handleToggleAccessField(entry, {
                                  linkedToEmail: opt.email,
                                  linkedOwnerUid: opt.uid,
                                });
                              }}
                              className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer disabled:opacity-60"
                            >
                              <option value="">Espace propre ({entry.email})</option>
                              {primaryAccountOptions
                                .filter((o) => o.email !== normalizeAccessEmail(entry.email))
                                .map((opt) => (
                                  <option key={opt.email} value={opt.email}>
                                    Partager l’espace de {opt.email}
                                  </option>
                                ))}
                            </select>
                          </label>
                          {entry.linkedOwnerUid && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void handleToggleAccessField(entry, {
                                  linkedToEmail: '',
                                  linkedOwnerUid: '',
                                })
                              }
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 bg-white text-[10px] font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                            >
                              <Unlink className="w-2.5 h-2.5" />
                              <span>Délier</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {!isRoot && (
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setEditingAccessEmail(isEditingName ? null : entry.email);
                              setEditingAccessName(entry.displayName);
                            }}
                            title="Modifier le nom / libellé"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-[11px] font-semibold cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            <span className="hidden sm:inline">Renommer</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSetAllEntryPerms(entry, true)}
                            className="px-2 py-1 rounded-lg border border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100 text-[11px] font-semibold cursor-pointer"
                          >
                            Tout activer
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSetAllEntryPerms(entry, false)}
                            className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 text-[11px] font-semibold cursor-pointer"
                          >
                            Tout décocher
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              void handleToggleAccessField(entry, {
                                enabled: !entry.enabled,
                              })
                            }
                            className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                              entry.enabled
                                ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                            }`}
                          >
                            {entry.enabled ? 'Suspendre' : 'Réactiver'}
                          </button>

                          {confirmDeleteEmail === entry.email ? (
                            <div className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-0.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void handleConfirmDeleteAccess(entry.email)
                                }
                                className="text-[11px] font-semibold text-red-700 hover:underline px-1 cursor-pointer"
                              >
                                Supprimer
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmDeleteEmail(null)}
                                className="text-[11px] text-slate-600 hover:text-slate-900 px-1 cursor-pointer"
                              >
                                Non
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmDeleteEmail(entry.email)}
                              title="Retirer cet accès"
                              className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-1">
                      <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 space-y-2">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                          Applications intégrées
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                          {appItems.map((item) => {
                            const checked = getEntryPermValue(entry, item.key);
                            const locked = isRoot && item.key !== 'allowSuiteprog';
                            return (
                              <label
                                key={item.key}
                                className={`inline-flex items-center gap-2 rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                                  locked
                                    ? 'border-slate-200 bg-slate-100/70 text-slate-500 cursor-default'
                                    : checked
                                    ? 'border-blue-200 bg-blue-50/80 text-blue-900 cursor-pointer hover:bg-blue-100/70'
                                    : 'border-slate-200 bg-white text-slate-400 cursor-pointer hover:bg-slate-50'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  disabled={locked || isBusy}
                                  checked={checked}
                                  onChange={() =>
                                    void handleToggleAccessField(entry, {
                                      [item.key]: !checked,
                                    })
                                  }
                                  className="w-3.5 h-3.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600 disabled:opacity-60"
                                />
                                <span className="truncate">{item.label}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>

                      <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 space-y-2">
                        <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                          Outils B.O.C
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {toolItems.map((item) => {
                            const checked = getEntryPermValue(entry, item.key);
                            return (
                              <label
                                key={item.key}
                                className={`inline-flex items-center gap-2 rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                                  isRoot
                                    ? 'border-slate-200 bg-slate-100/70 text-slate-500 cursor-default'
                                    : checked
                                    ? 'border-blue-200 bg-blue-50/80 text-blue-900 cursor-pointer hover:bg-blue-100/70'
                                    : 'border-slate-200 bg-white text-slate-400 cursor-pointer hover:bg-slate-50'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  disabled={isRoot || isBusy}
                                  checked={checked}
                                  onChange={() =>
                                    void handleToggleAccessField(entry, {
                                      [item.key]: !checked,
                                    })
                                  }
                                  className="w-3.5 h-3.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600 disabled:opacity-60"
                                />
                                <span className="truncate">{item.label}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

          </div>
        </section>
      )}
      <ConductorInviteEmailModal
        grant={cgEmailModalGrant}
        onClose={() => setCgEmailModalGrant(null)}
        shareUrl={getBocShareUrl()}
        senderName={controller.displayName}
        senderEmail={normalizedActiveEmail || controller.email}
      />
    </div>
  );
};
