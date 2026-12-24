import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardList,
  Clock,
  Download,
  Eye,
  FileArchive,
  FileSignature,
  FileText,
  Info,
  List,
  Loader2,
  LogOut,
  MessageSquareWarning,
  PenTool,
  ShieldCheck,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  ConductorGrant,
  JdtEntry,
  JdtOuvrierRow,
  Project,
  SiteRemark,
} from '../types';
import {
  formatDateFrShort,
  normalizeEmailLower,
} from '../utils/siteRemarks';
import {
  formatJdtEntryLabel,
  isBelgianOrWalloonHolidayIso,
  isWeekendIso,
  JDT_MONTH_NAMES_FR,
  JDT_WEEKDAYS_SHORT,
  resolveEntrySpecialKind,
  sha256ShortHex,
  todayIsoLocal,
} from '../utils/jdtHelpers';
import {
  generateSignableBatchJdtPdfBlob,
  generateSignableJdtPdfBlob,
  generateSignableWeeklyJdtZipBlob,
  VerifiedPdfSignatureInfo,
} from '../utils/eidSigning';
import { downloadBlobFile } from '../utils/pcArchiveExport';
import { RemarksWorkspaceView } from './RemarksWorkspaceView';
import { JdtA4Sheet } from './JdtA4Sheet';
import { JdtEidCertificationModal } from './JdtEidCertificationModal';

interface ConductorPortalViewProps {
  userEmail: string;
  userDisplayName: string;
  grants: ConductorGrant[];
  onSignOut: () => void;
}

type ConductorJdtSubTab = 'liste' | 'calendrier' | 'pret_signer' | 'pdf';

const mapDocToRemark = (id: string, d: Record<string, unknown>): SiteRemark => ({
  id,
  ownerUid: String(d.ownerUid || ''),
  projectId: String(d.projectId || ''),
  chainId: String(d.chainId || id),
  chainNumber: Number(d.chainNumber) || 1,
  chainOrder: Number(d.chainOrder) || 1,
  parentRemarkId: String(d.parentRemarkId || ''),
  status: (d.status === 'levee' || d.status === 'cloturee'
    ? d.status
    : 'a_corriger') as SiteRemark['status'],
  location: String(d.location || ''),
  createdDate: String(d.createdDate || ''),
  createdText: String(d.createdText || ''),
  createdPhotoId: String(d.createdPhotoId || ''),
  createdByName: String(d.createdByName || ''),
  createdByEmail: String(d.createdByEmail || ''),
  resolutionDate: String(d.resolutionDate || ''),
  resolutionText: String(d.resolutionText || ''),
  resolutionPhotoId: String(d.resolutionPhotoId || ''),
  resolvedByRole:
    d.resolvedByRole === 'controleur' || d.resolvedByRole === 'conducteur'
      ? d.resolvedByRole
      : '',
  resolvedByName: String(d.resolvedByName || ''),
  resolvedByEmail: String(d.resolvedByEmail || ''),
  closedDate: String(d.closedDate || ''),
  closedByName: String(d.closedByName || ''),
  createdAtMs:
    d.createdAt && typeof (d.createdAt as { toMillis?: () => number }).toMillis === 'function'
      ? (d.createdAt as { toMillis: () => number }).toMillis()
      : 0,
  updatedAtMs:
    d.updatedAt && typeof (d.updatedAt as { toMillis?: () => number }).toMillis === 'function'
      ? (d.updatedAt as { toMillis: () => number }).toMillis()
      : 0,
});

const mapDocToJdtEntry = (id: string, r: Record<string, unknown>): JdtEntry => {
  const etatAtmo = Array.isArray(r.etatAtmo)
    ? r.etatAtmo.map((x) => String(x || '')).filter(Boolean)
    : [];
  const ouvriersList: JdtOuvrierRow[] = Array.isArray(r.ouvriersList)
    ? r.ouvriersList
        .filter((row): row is Record<string, unknown> => Boolean(row && typeof row === 'object'))
        .map((row) => ({
          firme: String(row.firme || ''),
          metier: String(row.metier || ''),
          nbre: Number(row.nbre) || 0,
        }))
    : [];

  return {
    id,
    projectId: String(r.projectId || ''),
    date: String(r.date || ''),
    periodStart: String(r.periodStart || ''),
    periodEnd: String(r.periodEnd || ''),
    journalNum: Number(r.journalNum) || 0,
    horaireDebut: String(r.horaireDebut || ''),
    horaireFin: String(r.horaireFin || ''),
    prepose: String(r.prepose || ''),
    tempMatin: String(r.tempMatin || ''),
    tempApresMidi: String(r.tempApresMidi || ''),
    meteo: String(r.meteo || ''),
    etatAtmo,
    specialType: (r.specialType || 'normal') as JdtEntry['specialType'],
    prioritySource: (r.prioritySource || 'manual') as JdtEntry['prioritySource'],
    ouvriersCount: Number(r.ouvriersCount) || 0,
    ouvriersSummary: String(r.ouvriersSummary || ''),
    ouvriersList,
    travaux: String(r.travaux || ''),
    materiel: String(r.materiel || ''),
    materiaux: String(r.materiaux || ''),
    essais: String(r.essais || ''),
    evenements: String(r.evenements || ''),
    decisions: String(r.decisions || ''),
    visites: String(r.visites || ''),
    status: (r.status || 'draft') as JdtEntry['status'],
    sigEntrepreneur: String(r.sigEntrepreneur || ''),
    sigSurveillant: String(r.sigSurveillant || ''),
    signedControleurAt: String(r.signedControleurAt || ''),
    signedControleurName: String(r.signedControleurName || ''),
    signedControleurHash: String(r.signedControleurHash || ''),
    signedControleurMethod:
      r.signedControleurMethod === 'internal-sha256' || r.signedControleurMethod === 'eid-pdf'
        ? r.signedControleurMethod
        : '',
    signedControleurEidVerified: Boolean(r.signedControleurEidVerified),
    signedControleurCertSubject: String(r.signedControleurCertSubject || ''),
    signedControleurCertIssuer: String(r.signedControleurCertIssuer || ''),
    signedControleurCertSerial: String(r.signedControleurCertSerial || ''),
    signedControleurCertThumbprint: String(r.signedControleurCertThumbprint || ''),
    signedControleurCertValidTo: String(r.signedControleurCertValidTo || ''),
    signedControleurPdfSha256: String(r.signedControleurPdfSha256 || ''),
    signedLecteurAt: String(r.signedLecteurAt || ''),
    signedLecteurName: String(r.signedLecteurName || ''),
    signedLecteurHash: String(r.signedLecteurHash || ''),
    signedLecteurMethod:
      r.signedLecteurMethod === 'internal-sha256' || r.signedLecteurMethod === 'eid-pdf'
        ? r.signedLecteurMethod
        : '',
    signedLecteurEidVerified: Boolean(r.signedLecteurEidVerified),
    signedLecteurCertSubject: String(r.signedLecteurCertSubject || ''),
    signedLecteurCertIssuer: String(r.signedLecteurCertIssuer || ''),
    signedLecteurCertSerial: String(r.signedLecteurCertSerial || ''),
    signedLecteurCertThumbprint: String(r.signedLecteurCertThumbprint || ''),
    signedLecteurCertValidTo: String(r.signedLecteurCertValidTo || ''),
  };
};

const toIsoFromMs = (ms: number): string => {
  if (!ms) return '';
  const dt = new Date(ms);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
    dt.getDate()
  ).padStart(2, '0')}`;
};

const getIsoWeekBucket = (iso: string): { key: string; label: string } => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    return { key: '0000-W00', label: 'Sans date' };
  }
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  const isoYear = dt.getUTCFullYear();
  return {
    key: `${isoYear}-W${String(weekNo).padStart(2, '0')}`,
    label: `Semaine ${String(weekNo).padStart(2, '0')} (${isoYear})`,
  };
};

const buildCalendarMonths = (entries: JdtEntry[]): Array<{ year: number; month: number }> => {
  const dated = entries.map((e) => e.date).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  if (dated.length === 0) {
    const now = new Date();
    return [{ year: now.getFullYear(), month: now.getMonth() }];
  }
  const [yMin, mMin] = dated[0].split('-').map(Number);
  const [yMax, mMax] = dated[dated.length - 1].split('-').map(Number);
  const result: Array<{ year: number; month: number }> = [];
  let y = yMin;
  let m = mMin - 1;
  let guard = 0;
  while ((y < yMax || (y === yMax && m <= mMax - 1)) && guard < 24) {
    result.push({ year: y, month: m });
    m += 1;
    if (m > 11) {
      m = 0;
      y += 1;
    }
    guard += 1;
  }
  return result;
};

export const ConductorPortalView: React.FC<ConductorPortalViewProps> = ({
  userEmail,
  userDisplayName,
  grants,
  onSignOut,
}) => {
  const activeGrants = useMemo(
    () => grants.filter((g) => g.enabled && g.expiresAtMs > Date.now()),
    [grants]
  );

  const [selectedGrantId, setSelectedGrantId] = useState<string>(
    activeGrants[0]?.id || ''
  );
  const [portalTab, setPortalTab] = useState<ConductorJdtSubTab extends never ? never : 'remarques' | 'jdt'>('remarques');
  const [jdtSubTab, setJdtSubTab] = useState<ConductorJdtSubTab>('liste');
  const [remarks, setRemarks] = useState<SiteRemark[]>([]);
  const [jdtEntries, setJdtEntries] = useState<JdtEntry[]>([]);
  const [editingJdtId, setEditingJdtId] = useState<string | null>(null);
  const [draftTravaux, setDraftTravaux] = useState('');
  const [draftMateriel, setDraftMateriel] = useState('');
  const [draftEvenements, setDraftEvenements] = useState('');
  const [draftOuvriersCount, setDraftOuvriersCount] = useState('0');
  const [draftSaving, setDraftSaving] = useState(false);
  const [showSigGuide, setShowSigGuide] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Canvas preview, stamping & PDF states
  const [previewEntryId, setPreviewEntryId] = useState<string | null>(null);
  const [previewZoomFull, setPreviewZoomFull] = useState(false);
  const [selectedSignIds, setSelectedSignIds] = useState<Set<string>>(new Set());
  const [stampingId, setStampingId] = useState<string | null>(null);
  const [stampingBatch, setStampingBatch] = useState(false);
  const [pdfBusyKey, setPdfBusyKey] = useState<string | null>(null);
  const [eidCertEntries, setEidCertEntries] = useState<JdtEntry[]>([]);
  const [expandedWeeks, setExpandedWeeks] = useState<Record<string, boolean>>({});
  const photoCacheRef = useRef<Map<string, string | null>>(new Map());

  const currentGrant = useMemo(
    () =>
      activeGrants.find((g) => g.id === selectedGrantId) || activeGrants[0] || null,
    [activeGrants, selectedGrantId]
  );

  const activeOwnerUid = currentGrant?.ownerUid || '';
  const activeProjectId = currentGrant?.projectId || '';
  const activeAllowRemarks = Boolean(currentGrant?.allowRemarks);
  const activeAllowJdt = Boolean(currentGrant?.allowJdt);

  const actorDisplayName = useMemo(
    () =>
      (
        userDisplayName ||
        currentGrant?.conductorName ||
        normalizeEmailLower(userEmail) ||
        'Conducteur'
      ).slice(0, 120),
    [userDisplayName, currentGrant?.conductorName, userEmail]
  );

  useEffect(() => {
    if (!currentGrant) return;
    if (portalTab === 'remarques' && !currentGrant.allowRemarks && currentGrant.allowJdt) {
      setPortalTab('jdt');
    } else if (portalTab === 'jdt' && !currentGrant.allowJdt && currentGrant.allowRemarks) {
      setPortalTab('remarques');
    }
  }, [currentGrant, portalTab]);

  // Subscribe to remarks only when Remarques tab is active
  useEffect(() => {
    if (!activeOwnerUid || !activeProjectId || !activeAllowRemarks || portalTab !== 'remarques') {
      return;
    }
    const path = `controllers/${activeOwnerUid}/siteRemarks`;
    const q = query(
      collection(db, 'controllers', activeOwnerUid, 'siteRemarks'),
      where('projectId', '==', activeProjectId),
      limit(500)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setRemarks(
          snap.docs.map((d) => mapDocToRemark(d.id, d.data() as Record<string, unknown>))
        );
      },
      (error) => handleFirestoreError(error, OperationType.LIST, path)
    );
    return () => unsub();
  }, [activeOwnerUid, activeProjectId, activeAllowRemarks, portalTab]);

  // Subscribe to JDT entries only when JDT tab is active
  useEffect(() => {
    if (!activeOwnerUid || !activeProjectId || !activeAllowJdt || portalTab !== 'jdt') {
      return;
    }
    const path = `controllers/${activeOwnerUid}/jdtEntries`;
    const q = query(
      collection(db, 'controllers', activeOwnerUid, 'jdtEntries'),
      where('projectId', '==', activeProjectId),
      limit(500)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) =>
          mapDocToJdtEntry(d.id, d.data() as Record<string, unknown>)
        );
        list.sort((a, b) => b.date.localeCompare(a.date) || b.journalNum - a.journalNum);
        setJdtEntries(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, path)
    );
    return () => unsub();
  }, [activeOwnerUid, activeProjectId, activeAllowJdt, portalTab]);

  const showTempNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 4000);
  };

  const handleLoadPhoto = async (ownerUid: string, photoId: string): Promise<string | null> => {
    if (!photoId) return null;
    const cacheKey = `${ownerUid}:${photoId}`;
    if (photoCacheRef.current.has(cacheKey)) {
      return photoCacheRef.current.get(cacheKey) ?? null;
    }
    try {
      const snap = await getDoc(doc(db, 'controllers', ownerUid, 'siteRemarkPhotos', photoId));
      const dataUrl =
        snap.exists() && typeof snap.data().dataUrl === 'string'
          ? (snap.data().dataUrl as string)
          : null;
      photoCacheRef.current.set(cacheKey, dataUrl);
      return dataUrl;
    } catch {
      return null;
    }
  };

  const handleLiftRemark = async (input: {
    remark: SiteRemark;
    resolutionDate: string;
    resolutionText: string;
  }) => {
    if (!currentGrant) return;
    const { remark, resolutionDate, resolutionText } = input;
    const cleanEmail = normalizeEmailLower(userEmail);

    await updateDoc(
      doc(db, 'controllers', currentGrant.ownerUid, 'siteRemarks', remark.id),
      {
        status: 'levee',
        resolutionDate,
        resolutionText: resolutionText.slice(0, 2000),
        resolvedByRole: 'conducteur',
        resolvedByName: actorDisplayName,
        resolvedByEmail: cleanEmail,
        updatedAt: serverTimestamp(),
      }
    );

    showTempNotice('Remarque passée au statut « Levée » en attente de validation du contrôleur.');
  };

  const handleSaveJdtDraft = async (entry: JdtEntry) => {
    if (!currentGrant || currentGrant.jdtRole !== 'co-redacteur' || entry.status !== 'draft') return;
    setDraftSaving(true);
    setErrorMsg(null);
    try {
      await updateDoc(doc(db, 'controllers', currentGrant.ownerUid, 'jdtEntries', entry.id), {
        travaux: draftTravaux.slice(0, 5000),
        materiel: draftMateriel.slice(0, 2000),
        evenements: draftEvenements.slice(0, 2000),
        ouvriersCount: Math.max(0, Math.min(5000, Number(draftOuvriersCount) || 0)),
        updatedAt: serverTimestamp(),
      });
      setEditingJdtId(null);
      showTempNotice('Brouillon JDT enregistré.');
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `controllers/${currentGrant.ownerUid}/jdtEntries/${entry.id}`
      );
    } finally {
      setDraftSaving(false);
    }
  };

  const syntheticProjects: Project[] = useMemo(
    () =>
      activeGrants.map((g) => ({
        id: g.projectId,
        code: g.projectCode,
        name: g.projectName,
        commune: `Partagé par ${g.controllerName}`,
        color: '#0a5b9c',
        marcheTotalReviseEur: 0,
        cumulEaValidesEur: 0,
        eaEnCoursEur: 0,
        eaEnCoursCoche: false,
        delaiRestantJours: 0,
        startDate: '',
        contractualEndDate: '',
        estimatedEndDate: '',
      })),
    [activeGrants]
  );

  const currentProject: Project | null = useMemo(
    () =>
      currentGrant
        ? syntheticProjects.find((p) => p.id === currentGrant.projectId) || syntheticProjects[0] || null
        : null,
    [currentGrant, syntheticProjects]
  );

  const entriesAsc = useMemo(
    () => [...jdtEntries].sort((a, b) => a.date.localeCompare(b.date) || a.journalNum - b.journalNum),
    [jdtEntries]
  );

  const entryByDate = useMemo(() => {
    const map = new Map<string, JdtEntry>();
    for (const e of jdtEntries) {
      if (e.date && !map.has(e.date)) {
        map.set(e.date, e);
      }
    }
    return map;
  }, [jdtEntries]);

  const calendarMonths = useMemo(() => buildCalendarMonths(jdtEntries), [jdtEntries]);

  const readyToSign = useMemo(
    () =>
      jdtEntries.filter(
        (j) =>
          (j.status === 'completed' || j.status === 'signed') &&
          !j.signedLecteurEidVerified &&
          !j.signedLecteurHash
      ),
    [jdtEntries]
  );

  const internalStampedOnly = useMemo(
    () =>
      jdtEntries.filter(
        (j) =>
          (j.status === 'completed' || j.status === 'signed') &&
          !j.signedLecteurEidVerified &&
          Boolean(j.signedLecteurHash)
      ),
    [jdtEntries]
  );

  const weeksList = useMemo(() => {
    const map = new Map<string, { label: string; entries: JdtEntry[] }>();
    for (const entry of jdtEntries) {
      const wk = getIsoWeekBucket(entry.date);
      if (!map.has(wk.key)) {
        map.set(wk.key, { label: wk.label, entries: [] });
      }
      map.get(wk.key)!.entries.push(entry);
    }
    return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [jdtEntries]);

  const previewIndex = useMemo(
    () => (previewEntryId ? entriesAsc.findIndex((e) => e.id === previewEntryId) : -1),
    [previewEntryId, entriesAsc]
  );
  const previewEntry = previewIndex >= 0 ? entriesAsc[previewIndex] : null;

  const canConductorStamp = (entry: JdtEntry): boolean =>
    (entry.status === 'completed' || entry.status === 'signed') && !entry.signedLecteurEidVerified;

  const handleStampConductorSha256 = async (target: JdtEntry) => {
    if (!currentGrant || !canConductorStamp(target)) return;
    setErrorMsg(null);
    setStampingId(target.id);
    try {
      const payload = `${target.id}|${target.projectId}|${target.date}|${target.journalNum}|${target.travaux}|LECTEUR:${actorDisplayName}`;
      const hash = await sha256ShortHex(payload);
      await updateDoc(doc(db, 'controllers', currentGrant.ownerUid, 'jdtEntries', target.id), {
        sigEntrepreneur: actorDisplayName,
        signedLecteurAt: new Date().toISOString().slice(0, 40),
        signedLecteurName: actorDisplayName,
        signedLecteurHash: hash.slice(0, 128),
        signedLecteurMethod: 'internal-sha256',
        signedLecteurEidVerified: false,
        updatedAt: serverTimestamp(),
      });
      setSelectedSignIds((prev) => {
        if (!prev.has(target.id)) return prev;
        const next = new Set(prev);
        next.delete(target.id);
        return next;
      });
      showTempNotice(`Cachet SHA-256 apposé sur le Journal N° ${target.journalNum}.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `Impossible de cacheter cette fiche : ${err.message}`
          : 'Impossible d’apposer le cachet SHA-256.'
      );
    } finally {
      setStampingId(null);
    }
  };

  const handleBatchStampSha256 = async () => {
    if (!currentGrant || selectedSignIds.size === 0) return;
    const targets = readyToSign.filter((e) => selectedSignIds.has(e.id));
    if (targets.length === 0) return;
    setErrorMsg(null);
    setStampingBatch(true);
    try {
      let count = 0;
      for (const target of targets) {
        if (!canConductorStamp(target)) continue;
        const payload = `${target.id}|${target.projectId}|${target.date}|${target.journalNum}|${target.travaux}|LECTEUR:${actorDisplayName}`;
        const hash = await sha256ShortHex(payload);
        await updateDoc(doc(db, 'controllers', currentGrant.ownerUid, 'jdtEntries', target.id), {
          sigEntrepreneur: actorDisplayName,
          signedLecteurAt: new Date().toISOString().slice(0, 40),
          signedLecteurName: actorDisplayName,
          signedLecteurHash: hash.slice(0, 128),
          signedLecteurMethod: 'internal-sha256',
          signedLecteurEidVerified: false,
          updatedAt: serverTimestamp(),
        });
        count += 1;
      }
      setSelectedSignIds(new Set());
      showTempNotice(`Cachet SHA-256 apposé sur ${count} fiche${count > 1 ? 's' : ''}.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `Erreur lors du cachetage groupé : ${err.message}`
          : 'Impossible de cacheter la sélection.'
      );
    } finally {
      setStampingBatch(false);
    }
  };

  const handleApplyConductorEidCertification = async (payload: {
    entries: JdtEntry[];
    controleurSig: VerifiedPdfSignatureInfo;
    entrepreneurSig?: VerifiedPdfSignatureInfo;
    pdfSha256: string;
    canonicalDigests: Record<string, string>;
  }) => {
    if (!currentGrant) return;
    const { entries: targetEntries, controleurSig, entrepreneurSig, canonicalDigests } = payload;
    const conductorSig = entrepreneurSig || controleurSig;
    const sigThumb = (conductorSig.certThumbprintSha256 || '').toLowerCase();

    for (const target of targetEntries) {
      if (!canConductorStamp(target)) continue;
      if (
        sigThumb &&
        target.signedControleurCertThumbprint &&
        target.signedControleurCertThumbprint.toLowerCase() === sigThumb
      ) {
        throw new Error(
          `Contre-signature refusée sur le Journal N° ${target.journalNum} : cette carte eID est identique à celle du contrôleur.`
        );
      }
      const entName = (
        conductorSig.signerDisplayName ||
        conductorSig.signerCommonName ||
        actorDisplayName
      ).slice(0, 120);
      const digestShort = (canonicalDigests[target.id] || '').slice(0, 32);
      await updateDoc(doc(db, 'controllers', currentGrant.ownerUid, 'jdtEntries', target.id), {
        sigEntrepreneur: entName,
        signedLecteurAt: (conductorSig.signingTimeIso || new Date().toISOString()).slice(0, 40),
        signedLecteurName: entName,
        signedLecteurHash: digestShort || target.signedLecteurHash || '',
        signedLecteurMethod: 'eid-pdf',
        signedLecteurEidVerified: true,
        signedLecteurCertSubject: (conductorSig.signerCommonName || '').slice(0, 160),
        signedLecteurCertIssuer: (
          conductorSig.issuerDisplay ||
          conductorSig.issuerCommonName ||
          ''
        ).slice(0, 160),
        signedLecteurCertSerial: (conductorSig.certSerialHex || '').slice(0, 80),
        signedLecteurCertThumbprint: (conductorSig.certThumbprintSha256 || '').slice(0, 64),
        signedLecteurCertValidTo: (conductorSig.certNotAfterIso || '').slice(0, 40),
        updatedAt: serverTimestamp(),
      });
    }
    setSelectedSignIds(new Set());
    showTempNotice(
      `Contre-signature eID enregistrée sur ${targetEntries.length} fiche${targetEntries.length > 1 ? 's' : ''}.`
    );
  };

  const handleDownloadSinglePdf = async (entry: JdtEntry) => {
    if (!currentProject || !currentGrant) return;
    setErrorMsg(null);
    setPdfBusyKey(`one-${entry.id}`);
    try {
      const res = await generateSignableJdtPdfBlob({
        entry,
        project: currentProject,
        controllerName: currentGrant.controllerName,
      });
      downloadBlobFile(res.blob, res.fileName);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Impossible de générer le PDF.');
    } finally {
      setPdfBusyKey(null);
    }
  };

  const handleDownloadBatchPdf = async (list: JdtEntry[], key: string) => {
    if (!currentProject || !currentGrant || list.length === 0) return;
    setErrorMsg(null);
    setPdfBusyKey(key);
    try {
      const ordered = [...list].sort(
        (a, b) => a.date.localeCompare(b.date) || a.journalNum - b.journalNum
      );
      if (ordered.length === 1) {
        const res = await generateSignableJdtPdfBlob({
          entry: ordered[0],
          project: currentProject,
          controllerName: currentGrant.controllerName,
        });
        downloadBlobFile(res.blob, res.fileName);
      } else {
        const res = await generateSignableBatchJdtPdfBlob({
          entries: ordered,
          project: currentProject,
          controllerName: currentGrant.controllerName,
        });
        downloadBlobFile(res.blob, res.fileName);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Impossible de générer le PDF.');
    } finally {
      setPdfBusyKey(null);
    }
  };

  const handleDownloadWeeklyZip = async () => {
    if (!currentProject || !currentGrant || entriesAsc.length === 0) return;
    setErrorMsg(null);
    setPdfBusyKey('zip-week');
    try {
      const res = await generateSignableWeeklyJdtZipBlob({
        entries: entriesAsc,
        project: currentProject,
        controllerName: currentGrant.controllerName,
      });
      downloadBlobFile(res.blob, res.fileName);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Impossible de générer le ZIP par semaine.');
    } finally {
      setPdfBusyKey(null);
    }
  };

  if (!currentGrant || !currentProject) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-lg max-w-md w-full p-6 text-center space-y-4">
          <h1 className="text-lg font-bold text-slate-900">
            Accès temporaire expiré ou révoqué
          </h1>
          <p className="text-xs text-slate-600">
            Votre accès conducteur temporaire n’est plus actif. Demandez au contrôleur de le renouveler si nécessaire.
          </p>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Déconnexion
          </button>
        </div>
      </div>
    );
  }

  const today = todayIsoLocal();

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 py-3 shadow-xs">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-sm font-bold text-slate-900 truncate">
                  Espace Conducteur (Accès temporaire)
                </h1>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-teal-50 border border-teal-200 text-[10px] font-bold text-teal-800">
                  <Clock className="w-3 h-3" />
                  Valable jusqu’au {formatDateFrShort(toIsoFromMs(currentGrant.expiresAtMs))}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 truncate">
                {userDisplayName || userEmail} · Chantier : {currentGrant.projectCode} — {currentGrant.projectName}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {currentGrant.allowRemarks && currentGrant.allowJdt && (
              <div className="inline-flex rounded-xl border border-slate-200 p-0.5 bg-slate-100">
                <button
                  type="button"
                  onClick={() => setPortalTab('remarques')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    portalTab === 'remarques'
                      ? 'bg-white text-teal-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <MessageSquareWarning className="w-3.5 h-3.5" />
                  Remarques
                </button>
                <button
                  type="button"
                  onClick={() => setPortalTab('jdt')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    portalTab === 'jdt'
                      ? 'bg-white text-[#0a5b9c] shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ClipboardList className="w-3.5 h-3.5" />
                  {currentGrant.jdtRole === 'co-redacteur' ? 'JDT (co-rédacteur)' : 'JDT (lecture / visa)'}
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Déconnexion
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto p-3.5 sm:p-6 space-y-4">
        {notice && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-900 flex items-center justify-between gap-2">
            <span>{notice}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="p-0.5 text-emerald-700 hover:text-emerald-950 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {errorMsg && (
          <div className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-900 flex items-center justify-between gap-2">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="p-0.5 text-rose-700 hover:text-rose-950 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {portalTab === 'remarques' && currentGrant.allowRemarks && (
          <RemarksWorkspaceView
            role="conducteur"
            actorName={actorDisplayName}
            actorEmail={userEmail}
            projects={syntheticProjects}
            selectedProjectId={currentGrant.projectId}
            onSelectProject={(pid) => {
              const g = activeGrants.find((x) => x.projectId === pid);
              if (g) setSelectedGrantId(g.id);
            }}
            remarks={remarks}
            onLoadPhoto={handleLoadPhoto}
            onLiftRemark={async (input) => {
              await handleLiftRemark(input);
            }}
          />
        )}

        {portalTab === 'jdt' && currentGrant.allowJdt && (
          <div className="space-y-3.5">
            {/* Header + Presentation Switcher */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Journaux des Travaux (
                    {currentGrant.jdtRole === 'co-redacteur'
                      ? 'co-rédacteur'
                      : 'lecture / visa'}
                    ) — {currentGrant.projectCode}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {jdtEntries.length} fiche{jdtEntries.length > 1 ? 's' : ''} JDT ·{' '}
                    {readyToSign.length} prête{readyToSign.length > 1 ? 's' : ''} à signer
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSigGuide((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs font-bold text-blue-900 cursor-pointer"
                >
                  <PenTool className="w-3.5 h-3.5" />
                  Comment signer ?
                  {showSigGuide ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setJdtSubTab('liste')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                    jdtSubTab === 'liste'
                      ? 'bg-[#0a5b9c] border-[#0a5b9c] text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  Liste
                </button>
                <button
                  type="button"
                  onClick={() => setJdtSubTab('calendrier')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                    jdtSubTab === 'calendrier'
                      ? 'bg-[#0a5b9c] border-[#0a5b9c] text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <CalendarDays className="w-3.5 h-3.5" />
                  Calendrier
                </button>
                <button
                  type="button"
                  onClick={() => setJdtSubTab('pret_signer')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                    jdtSubTab === 'pret_signer'
                      ? 'bg-[#0a5b9c] border-[#0a5b9c] text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <FileSignature className="w-3.5 h-3.5" />
                  Prêt à signer ({readyToSign.length})
                </button>
                <button
                  type="button"
                  onClick={() => setJdtSubTab('pdf')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                    jdtSubTab === 'pdf'
                      ? 'bg-[#0a5b9c] border-[#0a5b9c] text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  PDF & Canevas
                </button>
              </div>
            </div>

            {showSigGuide && (
              <div className="bg-white rounded-2xl border border-blue-200 p-4 sm:p-5 shadow-xs space-y-3.5">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-[#0a5b9c] text-white flex items-center justify-center shrink-0">
                    <Info className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Comment cacheter et certifier vos fiches JDT ?
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Vous pouvez apposer un cachet interne SHA-256 directement ici, ou importer le PDF officiel signé avec votre carte eID belge pour une certification légale.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1">
                    <div className="font-bold text-[#0a5b9c]">1. Consulter le canevas</div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      Cliquez sur <strong>Canevas INASEP</strong> sur n’importe quelle fiche pour vérifier le document A4 complet avant signature.
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1">
                    <div className="font-bold text-[#0a5b9c]">2. Cachet SHA-256</div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      Pose rapidement un visa conducteur interne horodaté (non eID) sur une ou plusieurs fiches validées.
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1">
                    <div className="font-bold text-[#0a5b9c]">3. Certifier par eID belge</div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      Téléchargez le PDF, signez le champ <strong>L’entrepreneur / Conducteur</strong> dans Adobe Acrobat Reader avec votre carte eID, puis réimportez-le ici.
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1">
                    <div className="font-bold text-[#0a5b9c]">4. Deux identités distinctes</div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      Une contre-signature effectuée avec la même carte eID que celle du contrôleur est automatiquement refusée.
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-[11px] text-amber-950 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    <strong>Important :</strong> ne cochez <strong>pas</strong> « Verrouiller le document après la signature » tant que les 2 signatures (contrôleur et entrepreneur) ne sont pas apposées.
                  </p>
                </div>
              </div>
            )}

            {/* Empty state */}
            {jdtEntries.length === 0 ? (
              <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">
                Aucune fiche JDT enregistrée sur ce chantier pour le moment.
              </div>
            ) : jdtSubTab === 'calendrier' ? (
              /* ONGLET CALENDRIER */
              <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
                    Signé / certifié 2 côtés
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#0a5b9c]" />
                    Cacheté / signé contrôleur
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-sky-500" />
                    Prêt à signer
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                    Brouillon
                  </span>
                  <span className="inline-flex items-center gap-1 text-purple-800 font-bold">
                    JF = Férié
                  </span>
                  <span className="inline-flex items-center gap-1 text-pink-800 font-bold">
                    C = Congé
                  </span>
                  <span className="inline-flex items-center gap-1 text-cyan-800 font-bold">
                    I = Intempérie
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {calendarMonths.map(({ year, month }) => {
                    const firstDay = new Date(year, month, 1);
                    const daysInMonth = new Date(year, month + 1, 0).getDate();
                    const offset = (firstDay.getDay() + 6) % 7;
                    const cells: Array<number | null> = [
                      ...Array.from({ length: offset }, () => null),
                      ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
                    ];
                    return (
                      <div
                        key={`${year}-${month}`}
                        className="rounded-xl border border-slate-200 p-3 bg-slate-50/40"
                      >
                        <div className="text-xs font-extrabold text-slate-900 text-center mb-2">
                          {JDT_MONTH_NAMES_FR[month]} {year}
                        </div>
                        <div className="grid grid-cols-7 gap-1 mb-1">
                          {JDT_WEEKDAYS_SHORT.map((wd, idx) => (
                            <div
                              key={`${wd}-${idx}`}
                              className="text-[10px] font-bold text-slate-400 text-center"
                            >
                              {wd}
                            </div>
                          ))}
                        </div>
                        <div className="grid grid-cols-7 gap-1">
                          {cells.map((dNum, idx) => {
                            if (dNum === null) {
                              return <div key={`empty-${idx}`} className="min-h-[38px]" />;
                            }
                            const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(
                              dNum
                            ).padStart(2, '0')}`;
                            const entry = entryByDate.get(iso);
                            const isWe = isWeekendIso(iso);
                            const walloonHol = isBelgianOrWalloonHolidayIso(iso);
                            const specialKind = entry
                              ? resolveEntrySpecialKind(entry)
                              : walloonHol
                              ? 'jf'
                              : null;

                            let bgCls = 'bg-white border-slate-200 text-slate-700';
                            if (specialKind === 'jf') {
                              bgCls = 'bg-purple-50 border-purple-200 text-purple-900';
                            } else if (specialKind === 'jc') {
                              bgCls = 'bg-pink-50 border-pink-200 text-pink-900';
                            } else if (specialKind === 'intemperie') {
                              bgCls = 'bg-cyan-50 border-cyan-200 text-cyan-900';
                            } else if (specialKind === 'standby') {
                              bgCls = 'bg-amber-50 border-amber-200 text-amber-900';
                            } else if (isWe) {
                              bgCls = 'bg-slate-100 border-slate-200 text-slate-400';
                            }

                            let dotCls = '';
                            let statusLabel = '';
                            if (entry) {
                              if (
                                entry.signedLecteurEidVerified ||
                                (entry.signedControleurEidVerified && entry.signedLecteurHash)
                              ) {
                                dotCls = 'bg-emerald-600';
                                statusLabel = 'Signé / certifié';
                              } else if (
                                entry.status === 'signed' ||
                                entry.signedControleurHash ||
                                entry.signedLecteurHash
                              ) {
                                dotCls = 'bg-[#0a5b9c]';
                                statusLabel = 'Cacheté / signé';
                              } else if (entry.status === 'completed') {
                                dotCls = 'bg-sky-500';
                                statusLabel = 'Prêt à signer';
                              } else {
                                dotCls = 'bg-amber-500';
                                statusLabel = 'Brouillon';
                              }
                            }

                            const titleParts = [formatDateFrShort(iso)];
                            if (walloonHol) titleParts.push(`JF : ${walloonHol}`);
                            if (entry) titleParts.push(`JDT N° ${entry.journalNum}`);
                            if (statusLabel) titleParts.push(statusLabel);

                            return (
                              <button
                                key={iso}
                                type="button"
                                disabled={!entry}
                                onClick={() => entry && setPreviewEntryId(entry.id)}
                                title={titleParts.join(' · ')}
                                className={`min-h-[38px] py-1 px-0.5 rounded-lg border flex flex-col items-center justify-between transition-all ${bgCls} ${
                                  entry
                                    ? 'cursor-pointer hover:ring-2 hover:ring-[#0a5b9c]/40'
                                    : 'cursor-default opacity-75'
                                } ${iso === today ? 'ring-2 ring-yellow-400' : ''}`}
                              >
                                <span className="text-[11px] font-mono leading-none font-semibold">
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
                                  {dotCls && <span className={`w-2 h-2 rounded-full ${dotCls}`} />}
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
            ) : jdtSubTab === 'pret_signer' ? (
              /* ONGLET PRÊT À SIGNER */
              <div className="space-y-4">
                <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                        <ShieldCheck className="w-5 h-5 text-[#0a5b9c]" />
                        Fiches prêtes pour votre visa / eID ({readyToSign.length})
                      </h3>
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
                          disabled={selectedSignIds.size === 0 || stampingBatch}
                          onClick={() =>
                            setEidCertEntries(
                              readyToSign.filter((e) => selectedSignIds.has(e.id))
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0a5b9c] hover:bg-[#063f6e] text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
                        >
                          <ShieldCheck className="w-4 h-4" />
                          Certifier eID ({selectedSignIds.size})
                        </button>
                        <button
                          type="button"
                          disabled={selectedSignIds.size === 0 || stampingBatch}
                          onClick={() => void handleBatchStampSha256()}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold disabled:opacity-40 cursor-pointer"
                        >
                          {stampingBatch ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <FileSignature className="w-3.5 h-3.5" />
                          )}
                          Cachet SHA-256 ({selectedSignIds.size})
                        </button>
                      </div>
                    )}
                  </div>

                  {readyToSign.length === 0 ? (
                    <p className="text-xs text-slate-500 py-6 text-center">
                      Toutes les fiches validées ont déjà reçu votre cachet ou votre certification eID.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
                      {readyToSign.map((j) => {
                        const checked = selectedSignIds.has(j.id);
                        return (
                          <div
                            key={j.id}
                            className="p-3 flex flex-wrap items-center justify-between gap-2.5 bg-white hover:bg-slate-50/70"
                          >
                            <label className="flex items-start gap-2.5 min-w-0 flex-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setSelectedSignIds((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(j.id)) next.delete(j.id);
                                    else next.add(j.id);
                                    return next;
                                  })
                                }
                                className="mt-1"
                              />
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="px-2 py-0.5 rounded bg-[#0a5b9c] text-white text-[10px] font-bold">
                                    J.{j.journalNum}
                                  </span>
                                  <span className="text-xs font-bold text-slate-900">
                                    {formatDateFrShort(j.date)}
                                  </span>
                                  {j.signedControleurEidVerified ? (
                                    <span className="text-[10px] font-bold text-emerald-700">
                                      Contrôleur eID
                                    </span>
                                  ) : j.status === 'signed' ? (
                                    <span className="text-[10px] font-semibold text-sky-700">
                                      Contrôleur signé
                                    </span>
                                  ) : null}
                                </div>
                                <p className="text-[11px] text-slate-600 truncate mt-0.5">
                                  {j.travaux.split('\n')[0] || '—'}
                                </p>
                              </div>
                            </label>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setPreviewEntryId(j.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                Canevas
                              </button>
                              <button
                                type="button"
                                disabled={stampingId === j.id}
                                onClick={() => void handleStampConductorSha256(j)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 disabled:opacity-50 cursor-pointer"
                              >
                                {stampingId === j.id ? 'Cachet…' : 'SHA-256'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setEidCertEntries([j])}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0a5b9c] hover:bg-[#063f6e] text-white text-[11px] font-bold cursor-pointer"
                              >
                                <ShieldCheck className="w-3.5 h-3.5" />
                                Certifier eID
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {internalStampedOnly.length > 0 && (
                  <div className="bg-white rounded-2xl border border-sky-200 p-4 sm:p-5 space-y-3 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-extrabold text-slate-900">
                        Cachet SHA-256 posé — en attente de certification eID ({internalStampedOnly.length})
                      </h3>
                      <button
                        type="button"
                        onClick={() => setEidCertEntries(internalStampedOnly)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Certifier ce lot par eID
                      </button>
                    </div>
                    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
                      {internalStampedOnly.map((j) => (
                        <div
                          key={j.id}
                          className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono font-bold text-[#0a5b9c]">
                              J.{j.journalNum}
                            </span>
                            <span className="font-semibold text-slate-900">
                              {formatDateFrShort(j.date)}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[10px] font-bold">
                              Cachet SHA-256
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPreviewEntryId(j.id)}
                              className="px-2.5 py-1 rounded-lg border border-slate-200 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                            >
                              Canevas
                            </button>
                            <button
                              type="button"
                              onClick={() => setEidCertEntries([j])}
                              className="px-2.5 py-1 rounded-lg bg-[#0a5b9c] text-white text-[11px] font-bold hover:bg-[#063f6e] cursor-pointer"
                            >
                              Certifier eID
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : jdtSubTab === 'pdf' ? (
              /* ONGLET PDF & CANEVAS INASEP */
              <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900">
                      PDF officiels & Canevas INASEP ({jdtEntries.length} pages)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Consultez chaque page au format A4 officiel INASEP ou téléchargez vos lots PDF signables par eID.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={Boolean(pdfBusyKey)}
                      onClick={() => void handleDownloadWeeklyZip()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#0a5b9c]/35 bg-white hover:bg-[#0a5b9c]/5 text-[#0a5b9c] text-xs font-bold disabled:opacity-50 cursor-pointer"
                    >
                      {pdfBusyKey === 'zip-week' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FileArchive className="w-3.5 h-3.5" />
                      )}
                      ZIP par semaine
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(pdfBusyKey)}
                      onClick={() => void handleDownloadBatchPdf(entriesAsc, 'all-pdf')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0a5b9c] hover:bg-[#063f6e] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                    >
                      {pdfBusyKey === 'all-pdf' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      Tout exporter PDF
                    </button>
                  </div>
                </div>

                <div className="space-y-3">
                  {weeksList.map(([wkKey, bucket]) => {
                    const isOpen = expandedWeeks[wkKey] ?? true;
                    const busyKey = `wk-${wkKey}`;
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
                            className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-900 cursor-pointer"
                          >
                            {isOpen ? (
                              <ChevronUp className="w-3.5 h-3.5 text-slate-500" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                            )}
                            {bucket.label} ({bucket.entries.length} JDT)
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(pdfBusyKey)}
                            onClick={() => void handleDownloadBatchPdf(bucket.entries, busyKey)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0a5b9c] text-white text-[11px] font-bold disabled:opacity-50 cursor-pointer"
                          >
                            {pdfBusyKey === busyKey ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Download className="w-3 h-3" />
                            )}
                            PDF semaine
                          </button>
                        </div>
                        {isOpen && (
                          <div className="divide-y divide-slate-100">
                            {bucket.entries.map((j) => (
                              <div
                                key={j.id}
                                className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs hover:bg-slate-50"
                              >
                                <div className="flex flex-wrap items-center gap-2 min-w-0">
                                  <span className="font-mono font-bold text-[#0a5b9c]">
                                    J.{j.journalNum}
                                  </span>
                                  <span className="font-semibold text-slate-900">
                                    {formatJdtEntryLabel(j)}
                                  </span>
                                  {j.signedLecteurEidVerified ? (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                      <ShieldCheck className="w-3 h-3" />
                                      Contre-signé eID
                                    </span>
                                  ) : j.signedLecteurHash ? (
                                    <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[10px] font-bold">
                                      Cachet SHA-256 posé
                                    </span>
                                  ) : null}
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setPreviewEntryId(j.id)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                                  >
                                    <Eye className="w-3 h-3" />
                                    Canevas INASEP
                                  </button>
                                  <button
                                    type="button"
                                    disabled={pdfBusyKey === `one-${j.id}`}
                                    onClick={() => void handleDownloadSinglePdf(j)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50 font-semibold text-blue-900 hover:bg-blue-100 disabled:opacity-50 cursor-pointer"
                                  >
                                    {pdfBusyKey === `one-${j.id}` ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <Download className="w-3 h-3" />
                                    )}
                                    PDF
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
              </div>
            ) : (
              /* ONGLET LISTE */
              <div className="space-y-3">
                {jdtEntries.map((j) => {
                  const canEditDraft =
                    currentGrant.jdtRole === 'co-redacteur' && j.status === 'draft';
                  const isEditing = editingJdtId === j.id;
                  const stampable = canConductorStamp(j);
                  return (
                    <div
                      key={j.id}
                      className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-[#0a5b9c] text-white text-[11px] font-bold">
                            Journal N° {j.journalNum}
                          </span>
                          <span className="text-xs font-bold text-slate-900">
                            {formatDateFrShort(j.date)}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {j.horaireDebut} – {j.horaireFin}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPreviewEntryId(j.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer"
                          >
                            <Eye className="w-3 h-3" />
                            Canevas INASEP
                          </button>
                          {canEditDraft && !isEditing && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingJdtId(j.id);
                                setDraftTravaux(j.travaux || '');
                                setDraftMateriel(j.materiel || '');
                                setDraftEvenements(j.evenements || '');
                                setDraftOuvriersCount(String(j.ouvriersCount || 0));
                              }}
                              className="px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-200 text-blue-800 text-[11px] font-bold hover:bg-blue-100 cursor-pointer"
                            >
                              Compléter
                            </button>
                          )}
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold uppercase">
                            {j.status === 'signed'
                              ? 'Signé'
                              : j.status === 'completed'
                              ? 'Validé'
                              : 'Brouillon'}
                          </span>
                        </div>
                      </div>

                      {isEditing ? (
                        <div className="space-y-2.5 pt-1">
                          <label className="block space-y-1">
                            <span className="text-[11px] font-semibold text-slate-700">
                              Travaux exécutés
                            </span>
                            <textarea
                              rows={3}
                              value={draftTravaux}
                              onChange={(e) => setDraftTravaux(e.target.value)}
                              maxLength={5000}
                              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
                            />
                          </label>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <label className="block space-y-1">
                              <span className="text-[11px] font-semibold text-slate-700">
                                Matériel présent
                              </span>
                              <input
                                value={draftMateriel}
                                onChange={(e) => setDraftMateriel(e.target.value)}
                                maxLength={2000}
                                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
                              />
                            </label>
                            <label className="block space-y-1">
                              <span className="text-[11px] font-semibold text-slate-700">
                                Effectif (nombre d’ouvriers)
                              </span>
                              <input
                                type="number"
                                min={0}
                                max={5000}
                                value={draftOuvriersCount}
                                onChange={(e) => setDraftOuvriersCount(e.target.value)}
                                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
                              />
                            </label>
                          </div>
                          <label className="block space-y-1">
                            <span className="text-[11px] font-semibold text-slate-700">
                              Événements / Observations
                            </span>
                            <input
                              value={draftEvenements}
                              onChange={(e) => setDraftEvenements(e.target.value)}
                              maxLength={2000}
                              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
                            />
                          </label>
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingJdtId(null)}
                              className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
                            >
                              Annuler
                            </button>
                            <button
                              type="button"
                              disabled={draftSaving}
                              onClick={() => void handleSaveJdtDraft(j)}
                              className="px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-xs font-bold text-white cursor-pointer"
                            >
                              {draftSaving ? 'Enregistrement…' : 'Enregistrer le brouillon'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          {j.travaux && (
                            <div className="text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">
                              {j.travaux}
                            </div>
                          )}
                          <div className="flex flex-wrap gap-3 text-[11px] text-slate-500 pt-1">
                            {j.meteo && <span>Météo : {j.meteo}</span>}
                            {j.ouvriersCount > 0 && <span>Effectif : {j.ouvriersCount}</span>}
                            {j.materiel && <span>Matériel : {j.materiel}</span>}
                            {j.evenements && <span>Événements : {j.evenements}</span>}
                          </div>
                        </>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {j.signedControleurEidVerified ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">
                              <CheckCircle2 className="w-3 h-3" />
                              Contrôleur eID{j.signedControleurName ? ` (${j.signedControleurName})` : ''}
                            </span>
                          ) : j.status === 'signed' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700 font-semibold">
                              Contrôleur signé{j.signedControleurName ? ` (${j.signedControleurName})` : ''}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-50 border border-slate-200 text-slate-500">
                              En attente de signature du contrôleur
                            </span>
                          )}

                          {j.signedLecteurEidVerified ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">
                              <CheckCircle2 className="w-3 h-3" />
                              Entrepreneur eID{j.signedLecteurName ? ` (${j.signedLecteurName})` : ''}
                            </span>
                          ) : j.signedLecteurHash ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-800 font-semibold">
                              Cachet SHA-256 posé{j.signedLecteurName ? ` (${j.signedLecteurName})` : ''}
                            </span>
                          ) : null}
                        </div>

                        {stampable && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {!j.signedLecteurHash && (
                              <button
                                type="button"
                                disabled={stampingId === j.id}
                                onClick={() => void handleStampConductorSha256(j)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 disabled:opacity-50 cursor-pointer"
                              >
                                <FileSignature className="w-3 h-3" />
                                {stampingId === j.id ? 'Cachet…' : 'Cachet SHA-256'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setEidCertEntries([j])}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0a5b9c] hover:bg-[#063f6e] text-white text-[11px] font-bold cursor-pointer"
                            >
                              <ShieldCheck className="w-3 h-3" />
                              Certifier eID
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Modale Canevas officiel INASEP A4 */}
      {previewEntry && currentProject && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 flex flex-col">
          <div className="bg-white border-b border-slate-200 px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                disabled={previewIndex <= 0}
                onClick={() => setPreviewEntryId(entriesAsc[previewIndex - 1]?.id || null)}
                className="p-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                title="Page précédente"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={previewIndex >= entriesAsc.length - 1}
                onClick={() => setPreviewEntryId(entriesAsc[previewIndex + 1]?.id || null)}
                className="p-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                title="Page suivante"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-extrabold text-slate-900 truncate">
                  Canevas INASEP — Journal N° {previewEntry.journalNum} ({formatDateFrShort(previewEntry.date)})
                </div>
                <div className="text-[10px] text-slate-500">
                  Page {previewIndex + 1} / {entriesAsc.length}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPreviewZoomFull((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer"
              >
                {previewZoomFull ? (
                  <>
                    <ZoomOut className="w-3.5 h-3.5" />
                    Réduire
                  </>
                ) : (
                  <>
                    <ZoomIn className="w-3.5 h-3.5" />
                    100%
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={pdfBusyKey === `one-${previewEntry.id}`}
                onClick={() => void handleDownloadSinglePdf(previewEntry)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[11px] font-bold text-blue-900 disabled:opacity-50 cursor-pointer"
              >
                {pdfBusyKey === `one-${previewEntry.id}` ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                PDF
              </button>
              {canConductorStamp(previewEntry) && (
                <>
                  {!previewEntry.signedLecteurHash && (
                    <button
                      type="button"
                      disabled={stampingId === previewEntry.id}
                      onClick={() => void handleStampConductorSha256(previewEntry)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 disabled:opacity-50 cursor-pointer"
                    >
                      <FileSignature className="w-3.5 h-3.5" />
                      SHA-256
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setEidCertEntries([previewEntry])}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0a5b9c] hover:bg-[#063f6e] text-white text-[11px] font-bold cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Certifier eID
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setPreviewEntryId(null)}
                className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                title="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-auto p-3 sm:p-6 flex justify-center items-start">
            <div
              className={
                previewZoomFull
                  ? 'shrink-0'
                  : 'origin-top scale-[0.44] sm:scale-[0.75] lg:scale-100 shrink-0 -mb-[52%] sm:-mb-[22%] lg:mb-0'
              }
            >
              <JdtA4Sheet
                project={currentProject}
                entry={previewEntry}
                controllerName={currentGrant.controllerName}
              />
            </div>
          </div>
        </div>
      )}

      {/* Modale de contre-signature eID belge */}
      <JdtEidCertificationModal
        open={eidCertEntries.length > 0}
        entries={eidCertEntries}
        project={currentProject}
        controllerName={currentGrant.controllerName}
        signerRole="conducteur"
        onClose={() => setEidCertEntries([])}
        onApplyEidCertification={handleApplyConductorEidCertification}
      />
    </div>
  );
};
