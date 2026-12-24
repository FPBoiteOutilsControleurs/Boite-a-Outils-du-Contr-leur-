import React, { useMemo, useState } from 'react';
import {
  X,
  UserPlus,
  Copy,
  Check,
  Trash2,
  Power,
  Clock,
  ShieldCheck,
  ClipboardList,
  MessageSquareWarning,
  Pencil,
  Archive,
  Mail,
} from 'lucide-react';
import { ConductorGrant, ConductorJdtRole, Project } from '../types';
import { getBocShareUrl } from '../utils/conductorInviteEmail';
import {
  addDaysIso,
  addYearsIso,
  formatDateFrShort,
  isValidEmailSyntax,
  msToIsoDate,
  normalizeEmailLower,
} from '../utils/siteRemarks';
import { ConductorInviteEmailModal } from './ConductorInviteEmailModal';

interface ConductorAccessModalProps {
  open: boolean;
  onClose: () => void;
  projects: Project[];
  initialProjectId?: string;
  archivedProjectIds?: string[];
  grants: ConductorGrant[];
  canGrantRemarks?: boolean;
  canGrantJdt?: boolean;
  onSaveGrant: (input: {
    projectId: string;
    conductorEmail: string;
    conductorName: string;
    allowRemarks: boolean;
    allowJdt: boolean;
    jdtRole?: ConductorJdtRole;
    enabled: boolean;
    expiresDate: string; // YYYY-MM-DD
  }) => Promise<void>;
  onUpdateGrantExpiry?: (
    grant: ConductorGrant,
    expiresDate: string
  ) => Promise<void>;
  onToggleGrantEnabled: (grant: ConductorGrant, enabled: boolean) => Promise<void>;
  onDeleteGrant: (grant: ConductorGrant) => Promise<void>;
  senderName?: string;
  senderEmail?: string;
}

export const ConductorAccessModal: React.FC<ConductorAccessModalProps> = ({
  open,
  onClose,
  projects,
  initialProjectId,
  archivedProjectIds = [],
  grants,
  canGrantRemarks = true,
  canGrantJdt = true,
  onSaveGrant,
  onUpdateGrantExpiry,
  onToggleGrantEnabled,
  onDeleteGrant,
  senderName,
  senderEmail,
}) => {
  const [selectedProjId, setSelectedProjId] = useState(
    initialProjectId && initialProjectId !== 'all'
      ? initialProjectId
      : projects[0]?.id || ''
  );
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [expiresDate, setExpiresDate] = useState(() => addYearsIso(3));
  const [allowRemarks, setAllowRemarks] = useState(false);
  const [jdtRole, setJdtRole] = useState<ConductorJdtRole>(
    canGrantJdt ? 'controleur' : 'none'
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [editingGrantId, setEditingGrantId] = useState<string | null>(null);
  const [editingDate, setEditingDate] = useState('');
  const [savingEditId, setSavingEditId] = useState<string | null>(null);
  const [emailModalGrant, setEmailModalGrant] = useState<ConductorGrant | null>(null);
  const [lastCreatedGrant, setLastCreatedGrant] = useState<ConductorGrant | null>(null);

  const effectiveProjectId =
    selectedProjId && projects.some((p) => p.id === selectedProjId)
      ? selectedProjId
      : initialProjectId && initialProjectId !== 'all'
      ? initialProjectId
      : projects[0]?.id || '';

  const projectGrants = useMemo(
    () =>
      grants
        .filter((g) => g.projectId === effectiveProjectId)
        .sort((a, b) => b.expiresAtMs - a.expiresAtMs),
    [grants, effectiveProjectId]
  );

  const archivedSet = useMemo(() => new Set(archivedProjectIds), [archivedProjectIds]);

  if (!open) return null;

  const shareUrl = getBocShareUrl();
  const isCurrentProjectArchived = archivedSet.has(effectiveProjectId);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanEmail = normalizeEmailLower(email);
    if (!effectiveProjectId) {
      setError('Veuillez choisir un chantier.');
      return;
    }
    if (!isValidEmailSyntax(cleanEmail)) {
      setError('Adresse e-mail invalide.');
      return;
    }
    const effectiveRemarks = canGrantRemarks ? allowRemarks : false;
    const effectiveJdtRole: ConductorJdtRole = canGrantJdt ? jdtRole : 'none';
    const effectiveAllowJdt = effectiveJdtRole !== 'none';
    if (!effectiveRemarks && !effectiveAllowJdt) {
      setError('Sélectionnez au moins un accès (Remarques ou JDT).');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expiresDate)) {
      setError("Veuillez choisir une date de validité valide.");
      return;
    }

    setSaving(true);
    try {
      await onSaveGrant({
        projectId: effectiveProjectId,
        conductorEmail: cleanEmail,
        conductorName: name.trim() || cleanEmail.split('@')[0],
        allowRemarks: effectiveRemarks,
        allowJdt: effectiveAllowJdt,
        jdtRole: effectiveJdtRole,
        enabled: true,
        expiresDate,
      });
      const proj = projects.find((p) => p.id === effectiveProjectId);
      const parsedExp = new Date(`${expiresDate}T23:59:59`).getTime();
      setLastCreatedGrant({
        id: `preview-${Date.now()}`,
        ownerUid: '',
        projectId: effectiveProjectId,
        projectCode: proj?.code || '',
        projectName: proj?.name || '',
        controllerName: senderName || '',
        conductorEmail: cleanEmail,
        conductorName: name.trim() || cleanEmail.split('@')[0],
        allowRemarks: effectiveRemarks,
        allowJdt: effectiveAllowJdt,
        jdtRole: effectiveJdtRole,
        enabled: true,
        expiresAtMs: Number.isFinite(parsedExp) ? parsedExp : Date.now(),
      });
      setEmail('');
      setName('');
      setAllowRemarks(false);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Impossible d'enregistrer l'accès conducteur."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEditedDate = async (g: ConductorGrant) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(editingDate)) {
      setError('Veuillez choisir une date de validité valide.');
      return;
    }
    setError(null);
    setSavingEditId(g.id);
    try {
      if (onUpdateGrantExpiry) {
        await onUpdateGrantExpiry(g, editingDate);
      } else {
        await onSaveGrant({
          projectId: g.projectId,
          conductorEmail: g.conductorEmail,
          conductorName: g.conductorName,
          allowRemarks: g.allowRemarks,
          allowJdt: g.allowJdt,
          jdtRole: g.jdtRole ?? (g.allowJdt ? 'controleur' : 'none'),
          enabled: g.enabled,
          expiresDate: editingDate,
        });
      }
      setEditingGrantId(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Impossible de modifier la date de validité.'
      );
    } finally {
      setSavingEditId(null);
    }
  };

  const nowMs = Date.now();

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-gradient-to-r from-teal-50/80 via-sky-50/50 to-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                Accès conducteur temporaire
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 truncate">
                Remarques (levée) et JDT (lecture / visa par défaut) · 3 ans ou jusqu’à archivage
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            aria-label="Fermer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          {/* Lien à partager */}
          <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-semibold text-sky-900">
                  Lien conducteur (partageable)
                </div>
                <div className="text-xs font-mono text-sky-800 truncate mt-0.5">
                  {shareUrl}
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyLink}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-sky-200 text-xs font-semibold text-sky-800 hover:bg-sky-100 cursor-pointer shrink-0"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    Copié
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copier
                  </>
                )}
              </button>
            </div>
            <div className="text-[10.5px] text-sky-900/80">
              N’envoyez jamais un lien commençant par <span className="font-mono">ais-dev</span> (il renvoie une erreur 403 aux invités). Utilisez le lien ci-dessus ou votre lien publié.
            </div>
          </div>

          {isCurrentProjectArchived && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 flex items-center gap-2">
              <Archive className="w-4 h-4 shrink-0 text-amber-700" />
              <span>
                Ce dossier est <strong>archivé / clôturé</strong> : les accès conducteurs ont été stoppés automatiquement. Vous pouvez néanmoins modifier les dates de validité ci-dessous.
              </span>
            </div>
          )}

          {/* Formulaire d'ajout */}
          <form
            onSubmit={handleSubmit}
            className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3.5"
          >
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
              <UserPlus className="w-4 h-4 text-teal-600" />
              Autoriser un conducteur sur un chantier
            </div>

            {error && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
                {error}
              </div>
            )}

            {lastCreatedGrant && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Accès enregistré pour <strong>{lastCreatedGrant.conductorEmail}</strong>.
                </span>
                <button
                  type="button"
                  onClick={() => setEmailModalGrant(lastCreatedGrant)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-emerald-300 text-xs font-bold text-emerald-900 hover:bg-emerald-100/70 cursor-pointer shrink-0"
                >
                  <Mail className="w-3.5 h-3.5 text-blue-700" />
                  <span>Préparer le mail d’invitation</span>
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1 sm:col-span-2">
                <span className="text-[11px] font-semibold text-slate-700">
                  Dossier de chantier
                </span>
                <select
                  value={effectiveProjectId}
                  onChange={(e) => setSelectedProjId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.name} ({p.commune})
                      {archivedSet.has(p.id) ? ' [Archivé]' : ''}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-slate-700">
                  E-mail du conducteur (pro ou autre) *
                </span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="conducteur@entreprise.be"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-slate-700">
                  Nom / Entreprise
                </span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex. Jean Dupont (Société X)"
                  maxLength={120}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
              <div className="space-y-1.5">
                <span className="text-[11px] font-semibold text-slate-700 block">
                  Validité (défaut : 3 ans, stop à l’archivage)
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    required
                    value={expiresDate}
                    onChange={(e) => setExpiresDate(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setExpiresDate(addDaysIso(30))}
                    className="px-2 py-0.5 rounded bg-white border border-slate-200 hover:border-teal-400 text-[11px] font-semibold text-slate-600 hover:text-teal-700 cursor-pointer"
                  >
                    +30 j
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpiresDate(addDaysIso(90))}
                    className="px-2 py-0.5 rounded bg-white border border-slate-200 hover:border-teal-400 text-[11px] font-semibold text-slate-600 hover:text-teal-700 cursor-pointer"
                  >
                    +90 j
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpiresDate(addYearsIso(1))}
                    className="px-2 py-0.5 rounded bg-white border border-slate-200 hover:border-teal-400 text-[11px] font-semibold text-slate-600 hover:text-teal-700 cursor-pointer"
                  >
                    +1 an
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpiresDate(addYearsIso(3))}
                    className="px-2 py-0.5 rounded bg-teal-50 border border-teal-200 hover:border-teal-400 text-[11px] font-bold text-teal-800 cursor-pointer"
                  >
                    +3 ans
                  </button>
                </div>
              </div>

              <div className="space-y-2.5 pt-0.5">
                <span className="text-[11px] font-semibold text-slate-700 block">
                  Modules &amp; rôles autorisés
                </span>
                {canGrantRemarks && (
                  <label className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowRemarks}
                      onChange={(e) => setAllowRemarks(e.target.checked)}
                      className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                    />
                    <MessageSquareWarning className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>Remarques · Accès conducteur (levées)</span>
                  </label>
                )}
                {canGrantJdt && (
                  <label className="block space-y-1">
                    <span className="inline-flex items-center gap-1.5 text-xs text-slate-800 font-medium">
                      <ClipboardList className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      JDT du chantier
                    </span>
                    <select
                      value={jdtRole}
                      onChange={(e) => setJdtRole(e.target.value as ConductorJdtRole)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                    >
                      <option value="controleur">Contrôleur (lecture / visa)</option>
                      <option value="co-redacteur">Co-rédacteur (compléter brouillons)</option>
                      <option value="none">Aucun accès JDT</option>
                    </select>
                  </label>
                )}
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-xs font-bold text-white cursor-pointer shadow-xs"
              >
                <UserPlus className="w-4 h-4" />
                {saving ? 'Enregistrement…' : 'Accorder cet accès'}
              </button>
            </div>
          </form>

          {/* Liste des accès existants */}
          <div className="space-y-2">
            <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wide">
              Accès actifs &amp; révoqués sur ce chantier ({projectGrants.length})
            </h3>
            {projectGrants.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                Aucun conducteur n’a encore d’accès sur ce chantier.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 overflow-hidden bg-white">
                {projectGrants.map((g) => {
                  const expired = g.expiresAtMs <= nowMs;
                  const archived = archivedSet.has(g.projectId);
                  const active = g.enabled && !expired;
                  const isEditingThis = editingGrantId === g.id;
                  return (
                    <div
                      key={g.id}
                      className="px-3.5 py-2.5 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-slate-900">
                              {g.conductorName}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                active
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : expired
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-slate-200 text-slate-700'
                              }`}
                            >
                              {active ? 'Actif' : expired ? 'Expiré' : 'Suspendu'}
                            </span>
                            {archived && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-600 text-[10px] font-bold">
                                Archivé
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {g.conductorEmail}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingGrantId(g.id);
                                setEditingDate(msToIsoDate(g.expiresAtMs) || addYearsIso(3));
                              }}
                              title="Modifier la date de validité"
                              className="inline-flex items-center gap-1 hover:text-teal-700 hover:underline cursor-pointer"
                            >
                              <Clock className="w-3 h-3" />
                              Jusqu’au {formatDateFrShort(msToIsoDate(g.expiresAtMs))}
                              <Pencil className="w-2.5 h-2.5 opacity-70" />
                            </button>
                            {g.allowRemarks && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 font-medium">
                                Remarques
                              </span>
                            )}
                            {g.allowJdt && (
                              <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 font-medium">
                                {g.jdtRole === 'co-redacteur'
                                  ? 'JDT · Co-rédacteur'
                                  : 'JDT · Lecture / visa'}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setEmailModalGrant(g)}
                            title="Préparer le mail d’invitation avec les accès"
                            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100 text-[11px] font-semibold cursor-pointer"
                          >
                            <Mail className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">Mail</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingGrantId(isEditingThis ? null : g.id);
                              setEditingDate(msToIsoDate(g.expiresAtMs) || addYearsIso(3));
                            }}
                            title="Modifier la date de validité"
                            className={`p-1.5 rounded-lg border cursor-pointer ${
                              isEditingThis
                                ? 'border-teal-300 bg-teal-50 text-teal-800'
                                : 'border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-teal-700'
                            }`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void onToggleGrantEnabled(g, !g.enabled)}
                            title={g.enabled ? 'Suspendre' : 'Réactiver'}
                            className={`p-1.5 rounded-lg border cursor-pointer ${
                              g.enabled
                                ? 'border-slate-200 text-slate-600 hover:bg-amber-50 hover:text-amber-700'
                                : 'border-emerald-200 text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                            }`}
                          >
                            <Power className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDeleteGrant(g)}
                            title="Révoquer et supprimer"
                            className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {isEditingThis && (
                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 bg-slate-50/70 -mx-3.5 px-3.5 pb-2">
                          <span className="text-[11px] font-semibold text-slate-700">
                            Nouvelle échéance :
                          </span>
                          <input
                            type="date"
                            value={editingDate}
                            onChange={(e) => setEditingDate(e.target.value)}
                            className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                          />
                          <button
                            type="button"
                            onClick={() => setEditingDate(addYearsIso(1))}
                            className="px-1.5 py-0.5 rounded border border-slate-200 bg-white text-[10px] font-semibold text-slate-600 hover:border-teal-400 cursor-pointer"
                          >
                            +1 an
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingDate(addYearsIso(3))}
                            className="px-1.5 py-0.5 rounded border border-teal-200 bg-teal-50 text-[10px] font-bold text-teal-800 cursor-pointer"
                          >
                            +3 ans
                          </button>
                          <div className="flex items-center gap-1.5 ml-auto">
                            <button
                              type="button"
                              onClick={() => setEditingGrantId(null)}
                              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-600 cursor-pointer"
                            >
                              Annuler
                            </button>
                            <button
                              type="button"
                              disabled={savingEditId === g.id}
                              onClick={() => void handleSaveEditedDate(g)}
                              className="px-2.5 py-1 rounded-lg bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-[11px] font-bold text-white cursor-pointer"
                            >
                              {savingEditId === g.id ? 'OK…' : 'Enregistrer'}
                            </button>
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
      </div>

      <ConductorInviteEmailModal
        grant={emailModalGrant}
        onClose={() => setEmailModalGrant(null)}
        shareUrl={shareUrl}
        senderName={senderName}
        senderEmail={senderEmail}
      />
    </div>
  );
};
