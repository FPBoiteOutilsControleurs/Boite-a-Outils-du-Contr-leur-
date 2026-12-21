import React, { useMemo, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  FileArchive,
  FileJson,
  FileSpreadsheet,
  FolderArchive,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import {
  JdtEntry,
  PcBudgetLine,
  PcCarnetState,
  PcDelayEvent,
  PcDossierMeta,
  PcEaStatement,
  PcMeasurement,
  PcTroncon,
  Project,
  SiteRemark,
  SiteRemarkStatus,
} from '../../types';
import {
  buildCompleteProjectArchiveZip,
  buildProjectArchivePayload,
  downloadBlobFile,
  formatBytesFr,
  utf8Bytes,
} from '../../utils/pcArchiveExport';
import { exportSiteRemarksToExcel } from '../../utils/siteRemarksExcelExport';

interface CloseArchiveModalProps {
  open: boolean;
  project: Project | null;
  meta?: PcDossierMeta;
  budgetLines: PcBudgetLine[];
  troncons: PcTroncon[];
  carnetStates: PcCarnetState[];
  measurements: PcMeasurement[];
  eaStatements: PcEaStatement[];
  delayEvents: PcDelayEvent[];
  jdtEntries: JdtEntry[];
  siteRemarks?: SiteRemark[];
  onLoadRemarkPhoto?: (ownerUid: string, photoId: string) => Promise<string | null>;
  activeConductorGrantsCount?: number;
  controllerName?: string;
  onMarkArchived: (projectId: string) => Promise<void>;
  onDeleteProject?: (projectId: string) => Promise<void>;
  onNotify?: (message: string) => void;
  onClose: () => void;
}

export const CloseArchiveModal: React.FC<CloseArchiveModalProps> = ({
  open,
  project,
  meta,
  budgetLines,
  troncons,
  carnetStates,
  measurements,
  eaStatements,
  delayEvents,
  jdtEntries,
  siteRemarks = [],
  onLoadRemarkPhoto,
  activeConductorGrantsCount = 0,
  controllerName = '',
  onMarkArchived,
  onDeleteProject,
  onNotify,
  onClose,
}) => {
  const [closureAction, setClosureAction] = useState<'keep_archived' | 'delete_after_export'>(
    'delete_after_export'
  );
  const [step, setStep] = useState<'summary' | 'ask_zip' | 'processing'>('summary');
  const [progressLabel, setProgressLabel] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [includeRemarks, setIncludeRemarks] = useState(true);
  const [remarkStatuses, setRemarkStatuses] = useState<Record<SiteRemarkStatus, boolean>>({
    a_corriger: true,
    levee: true,
    cloturee: true,
  });
  const [includeRemarkPhotos, setIncludeRemarkPhotos] = useState(true);
  const [exportingRemarksOnly, setExportingRemarksOnly] = useState(false);

  const projectRemarks = useMemo(
    () => (project ? siteRemarks.filter((r) => r.projectId === project.id) : []),
    [project, siteRemarks]
  );

  const remarkCounts = useMemo(
    () => ({
      a_corriger: projectRemarks.filter((r) => r.status === 'a_corriger').length,
      levee: projectRemarks.filter((r) => r.status === 'levee').length,
      cloturee: projectRemarks.filter((r) => r.status === 'cloturee').length,
    }),
    [projectRemarks]
  );

  const selectedRemarkStatusList = useMemo(
    () =>
      (['a_corriger', 'levee', 'cloturee'] as SiteRemarkStatus[]).filter(
        (st) => remarkStatuses[st]
      ),
    [remarkStatuses]
  );

  const selectedRemarksCount = useMemo(
    () => projectRemarks.filter((r) => remarkStatuses[r.status]).length,
    [projectRemarks, remarkStatuses]
  );

  const bundle = useMemo(() => {
    if (!project) return null;
    return buildProjectArchivePayload({
      project,
      meta,
      budgetLines,
      troncons,
      carnetStates,
      measurements,
      eaStatements,
      delayEvents,
      jdtEntries,
      siteRemarks: projectRemarks,
      controllerName,
    });
  }, [
    project,
    meta,
    budgetLines,
    troncons,
    carnetStates,
    measurements,
    eaStatements,
    delayEvents,
    jdtEntries,
    projectRemarks,
    controllerName,
  ]);

  const jsonText = useMemo(() => (bundle ? JSON.stringify(bundle, null, 2) : ''), [bundle]);
  const jsonBytes = useMemo(() => utf8Bytes(jsonText), [jsonText]);

  if (!open || !project || !bundle) return null;

  const safeCode = (project.code || 'Chantier').replace(/[^\w\-]+/g, '_');

  const handleExportRemarksStandalone = async () => {
    if (selectedRemarkStatusList.length === 0 || selectedRemarksCount === 0) return;
    setErrorMsg(null);
    setExportingRemarksOnly(true);
    try {
      const { exportedCount } = await exportSiteRemarksToExcel({
        project,
        projects: [project],
        remarks: projectRemarks,
        selectedStatuses: selectedRemarkStatusList,
        actorName: controllerName,
        includePhotos: includeRemarkPhotos,
        onLoadPhoto: onLoadRemarkPhoto,
      });
      onNotify?.(`${exportedCount} remarque(s) exportée(s) en Excel pour ${project.code}.`);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Erreur lors de l'export Excel des remarques.");
    } finally {
      setExportingRemarksOnly(false);
    }
  };

  const executeArchiveFlow = async (includeZip: boolean) => {
    setErrorMsg(null);
    setStep('processing');
    try {
      setProgressLabel('Création du fichier JSON d’archive complet…');
      const jsonBlob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
      downloadBlobFile(jsonBlob, `${safeCode}_Archive_Complete.json`);

      if (includeZip) {
        const zipBlob = await buildCompleteProjectArchiveZip(
          bundle,
          (lbl) => {
            setProgressLabel(lbl);
          },
          {
            includeRemarks: includeRemarks && selectedRemarksCount > 0,
            remarkStatuses: selectedRemarkStatusList,
            includeRemarkPhotos,
            onLoadRemarkPhoto,
          }
        );
        downloadBlobFile(zipBlob, `${safeCode}_Dossier_Archive.zip`);
      }

      if (closureAction === 'delete_after_export' && onDeleteProject) {
        setProgressLabel('Clôture et libération de l’espace actif B.O.C…');
        await onDeleteProject(project.id);
        onNotify?.(
          includeZip
            ? `Chantier ${project.code} clôturé, archivé (JSON + dossier ZIP complet) et retiré des chantiers en cours.`
            : `Chantier ${project.code} clôturé, archivé (JSON) et retiré des chantiers en cours.`
        );
      } else {
        setProgressLabel('Marquage du chantier comme clôturé / archivé…');
        await onMarkArchived(project.id);
        onNotify?.(
          includeZip
            ? `Chantier ${project.code} marqué comme archivé (JSON + dossier ZIP complet téléchargés).`
            : `Chantier ${project.code} marqué comme archivé (JSON téléchargé).`
        );
      }

      setStep('summary');
      onClose();
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Erreur lors de la génération de l’archive.');
      setStep('ask_zip');
    }
  };

  return (
    <div className="no-print fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#0B4499] text-white flex items-center justify-center shrink-0">
              <Archive className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                Clôturer & Archiver — {project.code}
              </h3>
              <p className="text-[11px] text-slate-500 truncate">{project.name}</p>
            </div>
          </div>
          {step !== 'processing' && (
            <button
              type="button"
              onClick={() => {
                setStep('summary');
                onClose();
              }}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {step === 'summary' && (
          <>
            <div className="p-5 space-y-4 text-xs">
              {errorMsg && (
                <div className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 font-semibold">
                  {errorMsg}
                </div>
              )}

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2">
                <div className="font-bold text-slate-800">
                  Contenu inclus dans l’archive JSON unifiée :
                </div>
                <div
                  className={`grid grid-cols-2 ${
                    bundle.troncons.length > 0 && projectRemarks.length > 0
                      ? 'sm:grid-cols-5'
                      : bundle.troncons.length > 0 || projectRemarks.length > 0
                      ? 'sm:grid-cols-4'
                      : 'sm:grid-cols-3'
                  } gap-2 text-center`}
                >
                  <div className="bg-white rounded-lg border border-slate-200 p-2">
                    <div className="text-[10px] text-slate-500 uppercase font-semibold">JDT</div>
                    <div className="text-sm font-extrabold text-slate-900 tabular-nums">
                      {bundle.jdtEntries.length}
                    </div>
                  </div>
                  {bundle.troncons.length > 0 && (
                    <div className="bg-white rounded-lg border border-slate-200 p-2">
                      <div className="text-[10px] text-slate-500 uppercase font-semibold">Tronçons</div>
                      <div className="text-sm font-extrabold text-slate-900 tabular-nums">
                        {bundle.troncons.length}
                      </div>
                    </div>
                  )}
                  <div className="bg-white rounded-lg border border-slate-200 p-2">
                    <div className="text-[10px] text-slate-500 uppercase font-semibold">EA Validés</div>
                    <div className="text-sm font-extrabold text-slate-900 tabular-nums">
                      {bundle.eaStatements.length}
                    </div>
                  </div>
                  {projectRemarks.length > 0 && (
                    <div className="bg-white rounded-lg border border-teal-200 p-2">
                      <div className="text-[10px] text-teal-700 uppercase font-semibold">Remarques</div>
                      <div className="text-sm font-extrabold text-teal-800 tabular-nums">
                        {projectRemarks.length}
                      </div>
                    </div>
                  )}
                  <div className="bg-white rounded-lg border border-slate-200 p-2">
                    <div className="text-[10px] text-slate-500 uppercase font-semibold">Poids JSON</div>
                    <div className="text-sm font-extrabold text-[#0B4499] tabular-nums">
                      {formatBytesFr(jsonBytes)}
                    </div>
                  </div>
                </div>
              </div>

              {projectRemarks.length > 0 && (
                <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 font-bold text-slate-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeRemarks}
                        onChange={(e) => setIncludeRemarks(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 text-teal-700"
                      />
                      <span>Inclure la liste des remarques en Excel dans le ZIP</span>
                    </label>
                    <button
                      type="button"
                      disabled={
                        exportingRemarksOnly ||
                        selectedRemarkStatusList.length === 0 ||
                        selectedRemarksCount === 0
                      }
                      onClick={() => void handleExportRemarksStandalone()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-50 disabled:opacity-50 text-[11px] font-bold text-emerald-800 cursor-pointer whitespace-nowrap"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      <span>
                        {exportingRemarksOnly ? 'Export…' : 'Exporter Excel seul'}
                      </span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {(
                      [
                        { id: 'a_corriger', label: 'À corriger', count: remarkCounts.a_corriger, dot: 'bg-rose-500' },
                        { id: 'levee', label: 'Levées', count: remarkCounts.levee, dot: 'bg-amber-500' },
                        { id: 'cloturee', label: 'Clôturées', count: remarkCounts.cloturee, dot: 'bg-emerald-500' },
                      ] as const
                    ).map((st) => (
                      <label
                        key={st.id}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={remarkStatuses[st.id]}
                          onChange={(e) =>
                            setRemarkStatuses((prev) => ({
                              ...prev,
                              [st.id]: e.target.checked,
                            }))
                          }
                          className="w-3.5 h-3.5 rounded border-slate-300 text-teal-700"
                        />
                        <span className={`w-2 h-2 rounded-full ${st.dot}`} />
                        <span>{st.label}</span>
                        <span className="font-mono text-slate-500">({st.count})</span>
                      </label>
                    ))}
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer ml-auto">
                      <input
                        type="checkbox"
                        checked={includeRemarkPhotos}
                        onChange={(e) => setIncludeRemarkPhotos(e.target.checked)}
                        className="w-3.5 h-3.5 rounded border-slate-300 text-teal-700"
                      />
                      <span>Avec photos</span>
                    </label>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <div className="font-bold text-slate-800">Après la création de l’archive :</div>
                <label
                  className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                    closureAction === 'delete_after_export'
                      ? 'border-[#0B4499] bg-sky-50/70'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="closureAction"
                    checked={closureAction === 'delete_after_export'}
                    onChange={() => setClosureAction('delete_after_export')}
                    className="mt-0.5"
                  />
                  <div className="flex-1">
                    <div className="font-bold text-slate-900 flex items-center gap-1.5">
                      <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                      Clôturer et retirer des chantiers en cours (libérer l’espace)
                    </div>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      Idéal lorsque le chantier est terminé. Vous pourrez le rouvrir à tout moment en lecture indépendante via « Réouvrir dossier archivé ».
                    </p>
                  </div>
                </label>

                <label
                  className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                    closureAction === 'keep_archived'
                      ? 'border-[#0B4499] bg-sky-50/70'
                      : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="closureAction"
                    checked={closureAction === 'keep_archived'}
                    onChange={() => setClosureAction('keep_archived')}
                    className="mt-0.5"
                  />
                  <div className="flex-1">
                    <div className="font-bold text-slate-900 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      Télécharger l’archive et conserver le chantier marqué « Clôturé »
                    </div>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      Le chantier reste présent dans l’application mais son statut passe à archivé/clôturé.
                    </p>
                  </div>
                </label>
              </div>

              {activeConductorGrantsCount > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                  <strong className="font-bold">Accès conducteurs :</strong>{' '}
                  {activeConductorGrantsCount === 1
                    ? '1 accès conducteur actif sera automatiquement stoppé dès l’archivage ou la clôture de ce dossier.'
                    : `${activeConductorGrantsCount} accès conducteurs actifs seront automatiquement stoppés dès l’archivage ou la clôture de ce dossier.`}
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => setStep('ask_zip')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0B4499] hover:bg-[#083578] text-white text-xs font-bold cursor-pointer"
              >
                <FileArchive className="w-4 h-4" />
                Continuer vers l’archivage
              </button>
            </div>
          </>
        )}

        {step === 'ask_zip' && (
          <>
            <div className="p-5 space-y-4 text-xs">
              {errorMsg && (
                <div className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 font-semibold">
                  {errorMsg}
                </div>
              )}

              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                  <FolderArchive className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-extrabold text-slate-900">
                    Souhaitez-vous également créer le dossier ZIP d’archive ?
                  </h4>
                  <p className="text-slate-600 mt-1">
                    En plus du fichier <span className="font-mono font-semibold">{safeCode}_Archive_Complete.json</span>, B.O.C peut générer automatiquement un dossier ZIP classé contenant toutes les pièces officielles :
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1.5 font-mono text-[11px] text-slate-700">
                <div>📁 <strong className="text-slate-900">Global_Bordereau_3P_Avenants/</strong> (Excel + PDF)</div>
                <div>📁 <strong className="text-slate-900">JDT/</strong> ({bundle.jdtEntries.length} fiche(s) en PDF individuel)</div>
                <div>📁 <strong className="text-slate-900">Carnet_de_mesurage/</strong> (Excel + PDF)</div>
                <div>📁 <strong className="text-slate-900">EA_en_cours/</strong> (Excel + PDF si lignes cochées)</div>
                <div>📁 <strong className="text-slate-900">EA_Valides/</strong> (Excel + PDF)</div>
                <div>📁 <strong className="text-slate-900">Encodage_troncons/</strong> (Excel + PDF)</div>
                <div>📁 <strong className="text-slate-900">Cumul_et_concordance/</strong> (Excel INASEP + PDF INASEP)</div>
                <div>📁 <strong className="text-slate-900">Feuille_de_delais_INASEP/</strong> (Excel INASEP + PDF INASEP)</div>
                {includeRemarks && selectedRemarksCount > 0 && (
                  <div>📁 <strong className="text-teal-800">Remarques_de_chantier/</strong> (Excel · {selectedRemarksCount} remarque{selectedRemarksCount > 1 ? 's' : ''}{includeRemarkPhotos ? ' + photos' : ''})</div>
                )}
                <div>📄 <strong className="text-[#0B4499]">{safeCode}_Archive_Complete.json</strong></div>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setStep('summary')}
                className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-600 cursor-pointer"
              >
                ← Retour
              </button>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void executeArchiveFlow(false)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-bold cursor-pointer"
                >
                  <FileJson className="w-3.5 h-3.5" />
                  Non, JSON uniquement
                </button>
                <button
                  type="button"
                  onClick={() => void executeArchiveFlow(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold shadow-xs cursor-pointer"
                >
                  <FolderArchive className="w-3.5 h-3.5" />
                  Oui, créer le dossier ZIP + JSON
                </button>
              </div>
            </div>
          </>
        )}

        {step === 'processing' && (
          <div className="p-8 text-center space-y-3">
            <Loader2 className="w-8 h-8 text-[#0B4499] animate-spin mx-auto" />
            <div className="text-sm font-bold text-slate-900">Archivage en cours…</div>
            <p className="text-xs text-slate-600">{progressLabel}</p>
          </div>
        )}
      </div>
    </div>
  );
};
