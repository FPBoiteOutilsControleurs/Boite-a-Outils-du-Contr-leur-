import React, { useMemo, useState } from 'react';
import {
  Archive,
  Calculator,
  Calendar,
  ClipboardCheck,
  ClipboardList,
  Download,
  FileSpreadsheet,
  FolderArchive,
  Layers,
  Loader2,
  Printer,
  RefreshCw,
  TrendingUp,
  X,
} from 'lucide-react';
import { JdtA4Sheet } from '../JdtA4Sheet';
import {
  BocArchiveBundleV2,
  buildCompleteProjectArchiveZip,
  computeEaEnCoursSummary,
  downloadBlobFile,
  generateCarnetPdfBlob,
  generateCumulConcordancePdfBlob,
  generateEaEnCoursPdfBlob,
  generateEaValidesPdfBlob,
  generateEncodageTronconsPdfBlob,
  generateFeuilleDelaisPdfBlob,
  generateGlobalBordereauPdfBlob,
  generateJdtEntryPdfBlob,
} from '../../utils/pcArchiveExport';
import {
  buildCumulConcordanceRows,
  buildInasepDelaySheetHtml,
  calcMt,
  calcTronconMetrics,
  computeDelaySheetTable,
  fmtFr,
  generateCarnetLines,
  getAllPostes,
  getMonthObservationLines,
  MOIS_FR,
  printHtmlIframe,
} from '../../utils/pcEngine';
import {
  exportCarnetExcel,
  exportCumulConcordanceExcel,
  exportEaEnCoursExcel,
  exportEaValidesExcel,
  exportEncodageTronconsExcel,
  exportFeuilleDelaisExcel,
  exportGlobalBordereauExcel,
} from '../../utils/pcExcelExport';
import { formatDateFrShort } from '../../utils/jdtHelpers';

interface ArchiveViewerModalProps {
  open: boolean;
  archive: BocArchiveBundleV2 | null;
  onClose: () => void;
  onSynchronizeToActive: (bundle: BocArchiveBundleV2) => Promise<void>;
}

type ArchiveAppView = 'pc' | 'jdt';
type ArchivePcTab = 1 | 2 | 3 | 4 | 5 | 6 | 7;

const fmtEur = (v: number) => `${fmtFr(v, 2)} €`;

export const ArchiveViewerModal: React.FC<ArchiveViewerModalProps> = ({
  open,
  archive,
  onClose,
  onSynchronizeToActive,
}) => {
  const [appView, setAppView] = useState<ArchiveAppView>('pc');
  const [pcTab, setPcTab] = useState<ArchivePcTab>(1);
  const [selectedJdtId, setSelectedJdtId] = useState<string>('');
  const [syncing, setSyncing] = useState(false);
  const [confirmSync, setConfirmSync] = useState(false);
  const [zipLoading, setZipLoading] = useState(false);
  const [pdfLoading, setPdfLoading] = useState(false);

  const v2 = archive?.legacyPcV2 || null;

  const carnetRows = useMemo(() => (v2 ? generateCarnetLines(v2) : []), [v2]);
  const cumulData = useMemo(() => (v2 ? buildCumulConcordanceRows(v2) : null), [v2]);
  const delayComp = useMemo(() => (v2 ? computeDelaySheetTable(v2) : null), [v2]);
  const eaEnCoursData = useMemo(() => (v2 ? computeEaEnCoursSummary(v2) : null), [v2]);

  const activeJdt = useMemo(() => {
    if (!archive || archive.jdtEntries.length === 0) return null;
    return (
      archive.jdtEntries.find((j) => j.id === selectedJdtId) || archive.jdtEntries[0]
    );
  }, [archive, selectedJdtId]);

  if (!open || !archive || !v2) return null;

  const allPostes = getAllPostes(v2);
  const tot3P = (v2.marche3P || []).reduce((s, p) => s + calcMt(p.qte, p.pu), 0);
  const totAv = (v2.avenants || []).reduce((s, p) => s + calcMt(p.qte, p.pu), 0);
  const totBudget = tot3P + totAv;
  const totalValide = (v2.historiqueEA || []).reduce((s, e) => s + (e.montant || 0), 0);
  const safeCode = (archive.project.code || 'Archive').replace(/[^\w\-]+/g, '_');

  const handleSync = async () => {
    setSyncing(true);
    try {
      await onSynchronizeToActive(archive);
      setConfirmSync(false);
      onClose();
    } finally {
      setSyncing(false);
    }
  };

  const handleDownloadZip = async () => {
    setZipLoading(true);
    try {
      const zipBlob = await buildCompleteProjectArchiveZip(archive);
      downloadBlobFile(zipBlob, `${safeCode}_Dossier_Archive.zip`);
    } finally {
      setZipLoading(false);
    }
  };

  const runPdfDownload = async (buildPdf: () => Promise<Blob>, fileName: string) => {
    if (pdfLoading) return;
    setPdfLoading(true);
    try {
      const blob = await buildPdf();
      downloadBlobFile(blob, fileName);
    } finally {
      setPdfLoading(false);
    }
  };

  return (
    <div className="no-print fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4">
      <div className="bg-slate-100 rounded-2xl border border-slate-300 shadow-2xl w-full max-w-[1440px] h-[94vh] flex flex-col overflow-hidden">
        {/* Bandeau fenêtre B.O.C Archive indépendante */}
        <header className="bg-slate-900 text-white px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center shrink-0">
              <Archive className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-amber-400 text-slate-950 text-[10px] font-extrabold uppercase tracking-wide">
                  Archive indépendante · Lecture seule
                </span>
                <span className="text-xs sm:text-sm font-bold truncate">
                  {archive.project.code} — {archive.project.name}
                </span>
              </div>
              <p className="text-[11px] text-slate-300 truncate">
                Archivé le {new Date(archive.exportedAt).toLocaleString('fr-BE')}
                {archive.exportedBy ? ` par ${archive.exportedBy}` : ''} · Non mélangé aux chantiers en cours
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={zipLoading}
              onClick={() => void handleDownloadZip()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-600 bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
            >
              {zipLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FolderArchive className="w-3.5 h-3.5 text-amber-400" />
              )}
              Dossier ZIP complet
            </button>

            {confirmSync ? (
              <div className="flex items-center gap-1.5 bg-emerald-950/90 border border-emerald-500 rounded-xl px-2.5 py-1">
                <span className="text-[11px] font-semibold text-emerald-200">
                  Importer ce chantier dans vos chantiers en cours ?
                </span>
                <button
                  type="button"
                  disabled={syncing}
                  onClick={() => void handleSync()}
                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {syncing ? 'Synchronisation…' : 'Confirmer'}
                </button>
                <button
                  type="button"
                  disabled={syncing}
                  onClick={() => setConfirmSync(false)}
                  className="px-2 py-1 rounded-lg bg-slate-700 text-xs text-slate-200 cursor-pointer"
                >
                  Annuler
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmSync(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-xs cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Synchroniser avec les chantiers en cours
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
              title="Fermer la fenêtre d’archive"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Sélecteur d'application dans l'archive (PC vs JDT) */}
        <div className="bg-white border-b border-slate-200 px-4 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setAppView('pc')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                appView === 'pc'
                  ? 'bg-[#0B4499] text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Project-Controler (7 onglets)
            </button>
            <button
              type="button"
              onClick={() => setAppView('jdt')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                appView === 'jdt'
                  ? 'bg-[#0B4499] text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5" />
              Mes JDT ({archive.jdtEntries.length})
            </button>
          </div>

          <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-slate-600">
            <span>Budget : <strong className="text-slate-900">{fmtEur(totBudget)}</strong></span>
            <span>Validé : <strong className="text-emerald-700">{fmtEur(totalValide)}</strong></span>
            <span>Délai : <strong className="text-slate-900">{delayComp?.consumedExec ?? 0} / {delayComp?.totalExec ?? 0} j</strong></span>
          </div>
        </div>

        {/* Navigation 7 onglets si Project-Controler */}
        {appView === 'pc' && (
          <nav className="bg-white border-b border-slate-200 px-4 sm:px-5 flex items-center gap-1 overflow-x-auto shrink-0">
            {(
              [
                { id: 1, label: '1. Global & Bordereau', icon: FileSpreadsheet },
                { id: 2, label: '2. Encodage Tronçons', icon: Layers },
                { id: 3, label: '3. Carnet de Mesurage', icon: ClipboardList },
                { id: 4, label: '4. EA en Cours', icon: Calculator },
                { id: 5, label: '5. EA Validés', icon: ClipboardCheck },
                { id: 6, label: '6. Cumul & Concordance', icon: TrendingUp },
                { id: 7, label: '7. Délais (INASEP)', icon: Calendar },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setPcTab(t.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 whitespace-nowrap cursor-pointer ${
                    pcTab === t.id
                      ? 'border-[#0B4499] text-[#0B4499] bg-sky-50/70'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {t.label}
                </button>
              );
            })}
          </nav>
        )}

        {/* Contenu principal lecture seule */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          {appView === 'pc' && pcTab === 1 && (
            <div className="space-y-4">
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => void exportGlobalBordereauExcel(v2)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Excel Global & Bordereau
                </button>
                <button
                  type="button"
                  disabled={pdfLoading}
                  onClick={() =>
                    void runPdfDownload(
                      () => generateGlobalBordereauPdfBlob(v2),
                      `${safeCode}_Global_Bordereau.pdf`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B4499] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  PDF Global & Bordereau
                </button>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div><span className="text-slate-500">N° Marché :</span> <strong>{v2.infosAdministratives.marche || '—'}</strong></div>
                <div className="sm:col-span-2"><span className="text-slate-500">Intitulé :</span> <strong>{v2.infosAdministratives.intitule || '—'}</strong></div>
                <div><span className="text-slate-500">Maître d’ouvrage :</span> <strong>{v2.infosAdministratives.mo || '—'}</strong></div>
                <div><span className="text-slate-500">Entrepreneur :</span> <strong>{v2.infosAdministratives.entrepreneur || '—'}</strong></div>
                <div><span className="text-slate-500">Commune / Lieu :</span> <strong>{v2.infosAdministratives.lieu || '—'}</strong></div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 font-bold text-xs text-slate-800 flex items-center justify-between">
                  <span>Bordereau 3P & Avenants ({allPostes.length} postes)</span>
                  <span className="font-mono text-[#0B4499]">{fmtEur(totBudget)}</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-[#1e3a5f] text-white">
                      <tr>
                        <th className="px-2.5 py-2 text-center">Poste</th>
                        <th className="px-2.5 py-2 text-left">Réf.</th>
                        <th className="px-2.5 py-2 text-left">Désignation</th>
                        <th className="px-2.5 py-2 text-center">U</th>
                        <th className="px-2.5 py-2 text-right">Qté Prév.</th>
                        <th className="px-2.5 py-2 text-right">PU (€)</th>
                        <th className="px-2.5 py-2 text-right">Montant (€)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {allPostes.map((p, i) => (
                        <React.Fragment key={`${p.id}-${i}`}>
                          <tr>
                            <td className="px-2.5 py-1.5 text-center font-mono font-bold">{p.id}</td>
                            <td className="px-2.5 py-1.5 font-mono text-slate-500">{p.ref || p.code || '—'}</td>
                            <td className="px-2.5 py-1.5">{p.desc}</td>
                            <td className="px-2.5 py-1.5 text-center">{p.u}</td>
                            <td className="px-2.5 py-1.5 text-right font-mono">{fmtFr(p.qte, 3)}</td>
                            <td className="px-2.5 py-1.5 text-right font-mono">{fmtFr(p.pu, 2)}</td>
                            <td className="px-2.5 py-1.5 text-right font-mono font-semibold">{fmtEur(calcMt(p.qte, p.pu))}</td>
                          </tr>
                          {p.remarques && p.remarques.trim() !== '' && (
                            <tr className="bg-amber-50/75">
                              <td colSpan={7} className="px-3 py-1.5 text-[11px] text-amber-950 whitespace-pre-wrap break-words leading-relaxed">
                                <span className="font-bold">Remarque MR : </span>
                                {p.remarques}
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      ))}
                    </tbody>
                    <tfoot className="bg-slate-100 border-t-2 border-slate-300 font-bold">
                      <tr>
                        <td colSpan={6} className="px-2.5 py-2 text-right uppercase text-[11px] text-slate-700">
                          Total Marché Révisé (3P + Avenants)
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono text-[#0B4499]">{fmtEur(totBudget)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            </div>
          )}

          {appView === 'pc' && pcTab === 2 && (
            <div className="space-y-3">
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => void exportEncodageTronconsExcel(v2)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Excel Tronçons
                </button>
                <button
                  type="button"
                  disabled={pdfLoading}
                  onClick={() =>
                    void runPdfDownload(
                      () => generateEncodageTronconsPdfBlob(v2),
                      `${safeCode}_Encodage_Troncons.pdf`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B4499] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  PDF Tronçons
                </button>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[#1e3a5f] text-white">
                    <tr>
                      <th className="px-2 py-2 text-center">Réf</th>
                      <th className="px-2 py-2 text-left">De → À</th>
                      <th className="px-2 py-2 text-right">Long</th>
                      <th className="px-2 py-2 text-right">Hm</th>
                      <th className="px-2 py-2 text-right">Lt</th>
                      <th className="px-2 py-2 text-center">DN / Nat.</th>
                      <th className="px-2 py-2 text-left">Milieu / Remblai</th>
                      <th className="px-2 py-2 text-right">V. Fouille</th>
                      <th className="px-2 py-2 text-right">V. Excéd.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {(v2.tronconsEgout || []).map((t, idx) => {
                      const m = calcTronconMetrics(t);
                      return (
                        <tr key={`${t.ref}-${idx}`} className={t.fait ? '' : 'opacity-50'}>
                          <td className="px-2 py-1.5 text-center font-mono font-bold">{t.ref}</td>
                          <td className="px-2 py-1.5">{t.de} → {t.a}</td>
                          <td className="px-2 py-1.5 text-right font-mono">{fmtFr(t.long, 2)} m</td>
                          <td className="px-2 py-1.5 text-right font-mono">{fmtFr(m.Hm, 2)} m</td>
                          <td className="px-2 py-1.5 text-right font-mono">{fmtFr(m.Wt, 3)} m</td>
                          <td className="px-2 py-1.5 text-center font-mono">DN{t.dn} {t.natureTuyau}</td>
                          <td className="px-2 py-1.5">{t.milieu} / {t.remblaiType}</td>
                          <td className="px-2 py-1.5 text-right font-mono">{fmtFr(m.v_fouille, 3)}</td>
                          <td className="px-2 py-1.5 text-right font-mono">{fmtFr(m.v_exced, 3)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {appView === 'pc' && pcTab === 3 && (
            <div className="space-y-3">
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => void exportCarnetExcel(v2, carnetRows)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Excel Carnet
                </button>
                <button
                  type="button"
                  disabled={pdfLoading}
                  onClick={() =>
                    void runPdfDownload(
                      () => generateCarnetPdfBlob(v2),
                      `${safeCode}_Carnet_Mesurage.pdf`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B4499] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  PDF Carnet
                </button>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[#1e3a5f] text-white">
                    <tr>
                      <th className="px-2 py-2 text-left">Tronçon</th>
                      <th className="px-2 py-2 text-center">Poste</th>
                      <th className="px-2 py-2 text-left">Prestation & Formule</th>
                      <th className="px-2 py-2 text-center">U</th>
                      <th className="px-2 py-2 text-right">Qté</th>
                      <th className="px-2 py-2 text-center">Statut EA</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {carnetRows.map((r) => (
                      <tr key={r.cle}>
                        <td className="px-2 py-1.5 font-semibold whitespace-nowrap">{r.libTroncon}</td>
                        <td className="px-2 py-1.5 text-center font-mono font-bold">{r.posteId || '—'}</td>
                        <td className="px-2 py-1.5">
                          <div className="font-semibold">{r.libPrestation}</div>
                          {r.formuleTxt && (
                            <div className="text-[10px] text-slate-500 whitespace-pre-line font-mono">{r.formuleTxt}</div>
                          )}
                        </td>
                        <td className="px-2 py-1.5 text-center">{r.unite}</td>
                        <td className="px-2 py-1.5 text-right font-mono font-semibold">{fmtFr(r.qEff, 3)}</td>
                        <td className="px-2 py-1.5 text-center">{r.porteeA || (r.coche ? 'À porter' : 'Non cochée')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {appView === 'pc' && pcTab === 4 && eaEnCoursData && (
            <div className="space-y-3">
              <div className="flex flex-wrap justify-between items-center gap-2">
                <div className="text-xs font-bold text-slate-800">
                  {eaEnCoursData.nextIdx} en préparation — {eaEnCoursData.groups.length} poste(s) · Total :{' '}
                  <span className="font-mono text-[#0B4499]">{fmtEur(eaEnCoursData.total)}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={eaEnCoursData.groups.length === 0}
                    onClick={() =>
                      void exportEaEnCoursExcel(
                        v2,
                        eaEnCoursData.nextIdx,
                        eaEnCoursData.groups,
                        eaEnCoursData.total
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    Excel {eaEnCoursData.nextIdx}
                  </button>
                  <button
                    type="button"
                    disabled={pdfLoading || eaEnCoursData.groups.length === 0}
                    onClick={() =>
                      void runPdfDownload(
                        () => generateEaEnCoursPdfBlob(v2),
                        `${safeCode}_${eaEnCoursData.nextIdx.replace(/\s+/g, '_')}.pdf`
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B4499] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    PDF {eaEnCoursData.nextIdx}
                  </button>
                </div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[#1e3a5f] text-white">
                    <tr>
                      <th className="px-2 py-2 text-center">Poste</th>
                      <th className="px-2 py-2 text-left">Tronçon</th>
                      <th className="px-2 py-2 text-left">Prestation</th>
                      <th className="px-2 py-2 text-right">Qté</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {carnetRows
                      .filter((r) => r.coche && !r.porteeA)
                      .map((r) => (
                        <tr key={r.cle}>
                          <td className="px-2 py-1.5 text-center font-mono font-bold">{r.posteId || '—'}</td>
                          <td className="px-2 py-1.5">{r.libTroncon}</td>
                          <td className="px-2 py-1.5">{r.libPrestation}</td>
                          <td className="px-2 py-1.5 text-right font-mono">{fmtFr(r.qEff, 3)} {r.unite}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {appView === 'pc' && pcTab === 5 && (
            <div className="space-y-3">
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => void exportEaValidesExcel(v2)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Excel EA Validés
                </button>
                <button
                  type="button"
                  disabled={pdfLoading}
                  onClick={() =>
                    void runPdfDownload(
                      () => generateEaValidesPdfBlob(v2),
                      `${safeCode}_EA_Valides.pdf`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B4499] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  PDF EA Validés
                </button>
              </div>
              {(v2.historiqueEA || []).map((ea, idx) => (
                <div key={`${ea.indice}-${idx}`} className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                  <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                    <div>
                      <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 font-bold mr-2">{ea.indice}</span>
                      <span className="text-slate-600">Date : {ea.date || '—'} {ea.remarque ? `· ${ea.remarque}` : ''}</span>
                    </div>
                    <strong className="font-mono text-sm text-[#0B4499]">{fmtEur(ea.montant)}</strong>
                  </div>
                  <table className="w-full text-xs">
                    <thead className="bg-slate-100 text-slate-700">
                      <tr>
                        <th className="px-3 py-1.5 text-center">Poste</th>
                        <th className="px-3 py-1.5 text-left">Libellé</th>
                        <th className="px-3 py-1.5 text-right">Qté</th>
                        <th className="px-3 py-1.5 text-right">Montant (€)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(ea.detailParPoste || []).map((dp, di) => (
                        <tr key={`${dp.posteId}-${di}`}>
                          <td className="px-3 py-1.5 text-center font-mono font-bold">{dp.posteId}</td>
                          <td className="px-3 py-1.5">{dp.posteLabel || allPostes.find((p) => p.id === dp.posteId)?.desc || '—'}</td>
                          <td className="px-3 py-1.5 text-right font-mono">{fmtFr(dp.qte, 3)}</td>
                          <td className="px-3 py-1.5 text-right font-mono font-semibold">{fmtEur(dp.montant)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}

          {appView === 'pc' && pcTab === 6 && cumulData && (
            <div className="space-y-3">
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => void exportCumulConcordanceExcel(v2, cumulData.rows, true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Excel Cumul INASEP
                </button>
                <button
                  type="button"
                  disabled={pdfLoading}
                  onClick={() =>
                    void runPdfDownload(
                      () => generateCumulConcordancePdfBlob(v2),
                      `${safeCode}_Cumul_Concordance_INASEP.pdf`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B4499] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  PDF Cumul INASEP
                </button>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[#1e3a5f] text-white">
                    <tr>
                      <th className="px-2 py-2 text-center">Poste</th>
                      <th className="px-2 py-2 text-left">Description</th>
                      <th className="px-2 py-2 text-right">Budget (€)</th>
                      <th className="px-2 py-2 text-right">Q. Cumul</th>
                      <th className="px-2 py-2 text-right">Réel (€)</th>
                      <th className="px-2 py-2 text-center">% Util.</th>
                      <th className="px-2 py-2 text-right">Écart (€)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {cumulData.rows.map((r) => (
                      <tr key={r.p.id}>
                        <td className="px-2 py-1.5 text-center font-mono font-bold">{r.p.id}</td>
                        <td className="px-2 py-1.5">{r.p.desc}</td>
                        <td className="px-2 py-1.5 text-right font-mono">{fmtEur(r.mBudget)}</td>
                        <td className="px-2 py-1.5 text-right font-mono">{fmtFr(r.qCumul, 3)}</td>
                        <td className="px-2 py-1.5 text-right font-mono">{fmtEur(r.mReel)}</td>
                        <td className="px-2 py-1.5 text-center font-mono">{fmtFr(r.pct, 1)}%</td>
                        <td className="px-2 py-1.5 text-right font-mono font-bold">{fmtEur(r.ecart)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-100 border-t-2 border-slate-300 font-bold">
                    <tr>
                      <td colSpan={2} className="px-2 py-2 text-right uppercase text-[11px] text-slate-700">Totaux</td>
                      <td className="px-2 py-2 text-right font-mono">{fmtEur(cumulData.tBudget)}</td>
                      <td className="px-2 py-2 text-right font-mono">—</td>
                      <td className="px-2 py-2 text-right font-mono">{fmtEur(cumulData.tReel)}</td>
                      <td className="px-2 py-2 text-center font-mono">{fmtFr(cumulData.tPct, 1)}%</td>
                      <td className="px-2 py-2 text-right font-mono">{fmtEur(cumulData.tEcart)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}

          {appView === 'pc' && pcTab === 7 && delayComp && (
            <div className="space-y-4">
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => void exportFeuilleDelaisExcel(v2)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Excel Délais INASEP
                </button>
                <button
                  type="button"
                  disabled={pdfLoading}
                  onClick={() =>
                    void runPdfDownload(
                      () => generateFeuilleDelaisPdfBlob(v2),
                      `${safeCode}_Feuille_Delais_INASEP.pdf`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  PDF Délais INASEP
                </button>
                <button
                  type="button"
                  onClick={() => printHtmlIframe(buildInasepDelaySheetHtml(v2))}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B4499] text-white text-xs font-semibold cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Imprimer Feuille INASEP
                </button>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[#1e3a5f] text-white">
                    <tr>
                      <th className="px-2 py-2 text-left">Mois</th>
                      <th className="px-2 py-2 text-center">J. Cal</th>
                      <th className="px-2 py-2 text-center">Fériés</th>
                      <th className="px-2 py-2 text-center">Congés</th>
                      <th className="px-2 py-2 text-center">Intemp.</th>
                      <th className="px-2 py-2 text-center">Employés</th>
                      <th className="px-2 py-2 text-left">Observations</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {delayComp.rows.map((r) => {
                      const obs = getMonthObservationLines(r, delayComp.dl, true);
                      return (
                        <tr key={`${r.y}-${r.m}`}>
                          <td className="px-2 py-1.5 font-semibold">{MOIS_FR[r.m]} {r.y}</td>
                          <td className="px-2 py-1.5 text-center font-mono">{r.nbJ}</td>
                          <td className="px-2 py-1.5 text-center font-mono">{r.nFer}</td>
                          <td className="px-2 py-1.5 text-center font-mono">{r.nCon}</td>
                          <td className="px-2 py-1.5 text-center font-mono">{r.nInt}</td>
                          <td className="px-2 py-1.5 text-center font-mono font-bold text-[#0B4499]">{r.emp}</td>
                          <td className="px-2 py-1.5">{obs.lines.join(' · ')}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {appView === 'jdt' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 h-full">
              <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col max-h-[70vh]">
                <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-800">
                  Fiches JDT archivées ({archive.jdtEntries.length})
                </div>
                <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
                  {archive.jdtEntries.length === 0 ? (
                    <p className="p-6 text-center text-xs text-slate-400">
                      Aucune fiche JDT présente dans cette archive.
                    </p>
                  ) : (
                    archive.jdtEntries.map((j) => {
                      const isSel = activeJdt?.id === j.id;
                      return (
                        <button
                          key={j.id}
                          type="button"
                          onClick={() => setSelectedJdtId(j.id)}
                          className={`w-full text-left px-3.5 py-2.5 text-xs transition-colors cursor-pointer ${
                            isSel ? 'bg-sky-50 border-l-4 border-[#0B4499]' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center justify-between font-bold text-slate-900">
                            <span>Journal n° {j.journalNum || '—'} · {formatDateFrShort(j.date)}</span>
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                              {j.status === 'signed' ? 'Signé' : j.specialType}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 truncate mt-0.5">
                            {j.travaux || 'Sans description'}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="lg:col-span-8 flex flex-col gap-3">
                {activeJdt ? (
                  <>
                    <div className="bg-white rounded-xl border border-slate-200 px-4 py-2.5 flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-800">
                        Journal n° {activeJdt.journalNum} — {formatDateFrShort(activeJdt.date)}
                      </span>
                      <button
                        type="button"
                        disabled={pdfLoading}
                        onClick={() =>
                          void runPdfDownload(
                            () =>
                              generateJdtEntryPdfBlob({
                                entry: activeJdt,
                                project: archive.project,
                                meta: archive.meta || undefined,
                                controllerName: archive.exportedBy,
                              }),
                            `${safeCode}_JDT_${String(activeJdt.journalNum || 0).padStart(3, '0')}_${activeJdt.date}.pdf`
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B4499] text-white font-semibold cursor-pointer disabled:opacity-50"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Télécharger ce JDT (PDF)
                      </button>
                    </div>
                    <div className="bg-white rounded-xl border border-slate-200 p-3 overflow-auto max-h-[64vh]">
                      <JdtA4Sheet
                        project={archive.project}
                        meta={archive.meta || undefined}
                        entry={activeJdt}
                        controllerName={archive.exportedBy}
                      />
                    </div>
                  </>
                ) : (
                  <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-xs text-slate-400">
                    Sélectionnez une fiche JDT à gauche.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
