import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock,
  Info,
  LogOut,
  MessageSquareWarning,
  PenTool,
  ShieldCheck,
} from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  updateDoc,
  where,
  serverTimestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  ConductorGrant,
  JdtEntry,
  Project,
  SiteRemark,
} from '../types';
import {
  formatDateFrShort,
  normalizeEmailLower,
} from '../utils/siteRemarks';
import { RemarksWorkspaceView } from './RemarksWorkspaceView';

interface ConductorPortalViewProps {
  userEmail: string;
  userDisplayName: string;
  grants: ConductorGrant[];
  onSignOut: () => void;
}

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

const toIsoFromMs = (ms: number): string => {
  if (!ms) return '';
  const dt = new Date(ms);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
    dt.getDate()
  ).padStart(2, '0')}`;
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
  const [portalTab, setPortalTab] = useState<'remarques' | 'jdt'>('remarques');
  const [remarks, setRemarks] = useState<SiteRemark[]>([]);
  const [jdtEntries, setJdtEntries] = useState<JdtEntry[]>([]);
  const [editingJdtId, setEditingJdtId] = useState<string | null>(null);
  const [draftTravaux, setDraftTravaux] = useState('');
  const [draftMateriel, setDraftMateriel] = useState('');
  const [draftEvenements, setDraftEvenements] = useState('');
  const [draftOuvriersCount, setDraftOuvriersCount] = useState('0');
  const [draftSaving, setDraftSaving] = useState(false);
  const [showSigGuide, setShowSigGuide] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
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

  useEffect(() => {
    if (!currentGrant) return;
    if (portalTab === 'remarques' && !currentGrant.allowRemarks && currentGrant.allowJdt) {
      setPortalTab('jdt');
    } else if (portalTab === 'jdt' && !currentGrant.allowJdt && currentGrant.allowRemarks) {
      setPortalTab('remarques');
    }
  }, [currentGrant, portalTab]);

  // Subscribe to remarks only when Remarques tab is active (bounded + primitive deps)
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

  // Subscribe to JDT entries only when JDT tab is active (bounded + primitive deps)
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
        const list = snap.docs.map((d) => {
          const r = d.data() as Record<string, unknown>;
          return {
            id: d.id,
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
            specialType: (r.specialType || 'normal') as JdtEntry['specialType'],
            prioritySource: (r.prioritySource || 'manual') as JdtEntry['prioritySource'],
            ouvriersCount: Number(r.ouvriersCount) || 0,
            ouvriersSummary: String(r.ouvriersSummary || ''),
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
            signedControleurEidVerified: Boolean(r.signedControleurEidVerified),
            signedLecteurAt: String(r.signedLecteurAt || ''),
            signedLecteurName: String(r.signedLecteurName || ''),
            signedLecteurEidVerified: Boolean(r.signedLecteurEidVerified),
          } as JdtEntry;
        });
        list.sort((a, b) => b.date.localeCompare(a.date) || b.journalNum - a.journalNum);
        setJdtEntries(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, path)
    );
    return () => unsub();
  }, [activeOwnerUid, activeProjectId, activeAllowJdt, portalTab]);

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
        resolvedByName: (userDisplayName || currentGrant.conductorName || cleanEmail).slice(0, 120),
        resolvedByEmail: cleanEmail,
        updatedAt: serverTimestamp(),
      }
    );

    setNotice('Remarque passée au statut « Levée » en attente de validation du contrôleur.');
    window.setTimeout(() => setNotice(null), 4000);
  };

  const handleSaveJdtDraft = async (entry: JdtEntry) => {
    if (!currentGrant || currentGrant.jdtRole !== 'co-redacteur' || entry.status !== 'draft') return;
    setDraftSaving(true);
    try {
      await updateDoc(doc(db, 'controllers', currentGrant.ownerUid, 'jdtEntries', entry.id), {
        travaux: draftTravaux.slice(0, 5000),
        materiel: draftMateriel.slice(0, 2000),
        evenements: draftEvenements.slice(0, 2000),
        ouvriersCount: Math.max(0, Math.min(5000, Number(draftOuvriersCount) || 0)),
        updatedAt: serverTimestamp(),
      });
      setEditingJdtId(null);
      setNotice('Brouillon JDT enregistré.');
      window.setTimeout(() => setNotice(null), 3500);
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
        color: '#0d9488',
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

  if (!currentGrant) {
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

          <div className="flex items-center gap-2">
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
                      ? 'bg-white text-blue-700 shadow-2xs'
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

      <main className="max-w-7xl mx-auto p-4 sm:p-6 space-y-4">
        {notice && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-900">
            {notice}
          </div>
        )}

        {portalTab === 'remarques' && currentGrant.allowRemarks && (
          <RemarksWorkspaceView
            role="conducteur"
            actorName={userDisplayName || currentGrant.conductorName}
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
          <div className="space-y-3">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Journaux des Travaux (
                    {currentGrant.jdtRole === 'co-redacteur'
                      ? 'co-rédacteur : édition des brouillons'
                      : 'lecture / visa'}
                    ) — {currentGrant.projectCode}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {jdtEntries.length} fiche{jdtEntries.length > 1 ? 's' : ''} JDT disponible{jdtEntries.length > 1 ? 's' : ''}.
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
            </div>

            {showSigGuide && (
              <div className="bg-white rounded-2xl border border-blue-200 p-4 sm:p-5 shadow-xs space-y-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-[#0a5b9c] text-white flex items-center justify-center shrink-0">
                      <Info className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        Comment fonctionne la signature et la contre-signature eID ?
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Pour garantir la valeur légale du journal, la contre-signature ne se saisit pas dans cette page : elle doit être apposée avec votre carte eID belge sur le PDF officiel.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1">
                    <div className="font-bold text-[#0a5b9c]">1. PDF signé par le contrôleur</div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      Le contrôleur génère le PDF JDT contenant <strong>2 champs eID pré-placés</strong> sur chaque page : <em>Le préposé à la surveillance</em> puis <em>L’entrepreneur / Conducteur</em>. Il signe son champ et vous envoie le fichier.
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1">
                    <div className="font-bold text-[#0a5b9c]">2. Outils nécessaires</div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      Installez <strong>Adobe Acrobat Reader</strong> (gratuit) et le logiciel officiel <strong>eID belge</strong> (<code>eid.belgium.be</code>). Munissez-vous d’un lecteur de carte, de <strong>votre carte eID</strong> et de votre code PIN.
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1">
                    <div className="font-bold text-[#0a5b9c]">3. Contre-signer votre champ</div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      Ouvrez le PDF dans Acrobat Reader, cliquez uniquement dans le champ <strong>L’entrepreneur / Conducteur</strong> (<code>Sig_Ent_JDT_…</code>), sélectionnez votre certificat eID (signature / non-répudiation) puis entrez votre code PIN.
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1">
                    <div className="font-bold text-[#0a5b9c]">4. Renvoyer le PDF signé</div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      Enregistrez le PDF contre-signé et transmettez-le au contrôleur. Lors de l’import, B.O.C vérifie automatiquement les <strong>deux identités eID distinctes</strong> et met à jour le statut ci-dessous.
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-[11px] text-amber-950 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5 leading-relaxed">
                    <p>
                      <strong>Important :</strong> ne cochez <strong>pas</strong> « Verrouiller le document après la signature » avant que les 2 signatures soient présentes, sinon la signature suivante sera bloquée.
                    </p>
                    <p>
                      Une signature faite avec la même carte eID que celle du contrôleur est automatiquement refusée : la contre-signature doit obligatoirement venir de l’entrepreneur ou de son délégué.
                    </p>
                  </div>
                </div>

                {currentGrant.jdtRole === 'co-redacteur' && (
                  <p className="text-[11px] text-slate-600">
                    <strong>Votre accès co-rédacteur :</strong> vous pouvez compléter les fiches encore au statut <em>Brouillon</em> directement ci-dessous avant que le contrôleur ne les verrouille et ne lance la signature eID.
                  </p>
                )}
              </div>
            )}

            {jdtEntries.length === 0 ? (
              <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">
                Aucune fiche JDT enregistrée sur ce chantier pour le moment.
              </div>
            ) : (
              <div className="space-y-3">
                {jdtEntries.map((j) => {
                  const canEditDraft =
                    currentGrant.jdtRole === 'co-redacteur' && j.status === 'draft';
                  const isEditing = editingJdtId === j.id;
                  return (
                    <div
                      key={j.id}
                      className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                        <div className="flex items-center gap-2">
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
                        <div className="flex items-center gap-2">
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
                              Compléter ce brouillon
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

                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 text-[11px]">
                        {j.signedControleurEidVerified ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">
                            <CheckCircle2 className="w-3 h-3" />
                            Contrôleur signé eID{j.signedControleurName ? ` (${j.signedControleurName})` : ''}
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
                            Entrepreneur contre-signé eID{j.signedLecteurName ? ` (${j.signedLecteurName})` : ''}
                          </span>
                        ) : j.signedControleurEidVerified ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 font-semibold">
                            <PenTool className="w-3 h-3" />
                            En attente de votre contre-signature eID (sur le PDF transmis)
                          </span>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
};
