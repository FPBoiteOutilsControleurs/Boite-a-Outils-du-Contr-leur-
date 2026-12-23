import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  FileDown,
  FileSpreadsheet,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { PcCarnetState, PcTroncon, Project } from '../types';
import {
  buildCheckCvCarnetState,
  CHECK_CV_CRITERIA,
  CheckCvCriterionKey,
  CheckCvRow,
  emptyCheckCvChecks,
  getCheckCvRowStatus,
  makeCheckCvDocId,
  mergeCheckCvRows,
  normalizeCvKeyToken,
  normalizeCvLabel,
} from '../utils/checkCv';
import { downloadCheckCvPdf } from '../utils/checkCvPdfExport';

interface CheckCvPanelProps {
  project: Project;
  troncons: PcTroncon[];
  carnetStates: PcCarnetState[];
  onSaveCheckCvState: (state: PcCarnetState) => Promise<void>;
  onDeleteCheckCvState: (stateId: string) => Promise<void>;
  readOnly?: boolean;
}

type CvFilter = 'all' | 'nok' | 'empty' | 'ok';

export const CheckCvPanel: React.FC<CheckCvPanelProps> = ({
  project,
  troncons,
  carnetStates,
  onSaveCheckCvState,
  onDeleteCheckCvState,
  readOnly = false,
}) => {
  const [filter, setFilter] = useState<CvFilter>('all');
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [remarkDrafts, setRemarkDrafts] = useState<Record<string, string>>({});

  const mergedRows = useMemo(
    () => mergeCheckCvRows(project.id, troncons, carnetStates),
    [project.id, troncons, carnetStates]
  );

  const tronconCvCount = useMemo(
    () => mergedRows.filter((r) => r.source === 'auto').length,
    [mergedRows]
  );

  // Sync local remark drafts when persisted rows change
  useEffect(() => {
    setRemarkDrafts((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const r of mergedRows) {
        if (next[r.id] === undefined) {
          next[r.id] = r.remarque;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [mergedRows]);

  const stats = useMemo(() => {
    let ok = 0;
    let nok = 0;
    let empty = 0;
    for (const r of mergedRows) {
      const st = getCheckCvRowStatus(r);
      if (st === 'ok') ok += 1;
      else if (st === 'nok') nok += 1;
      else empty += 1;
    }
    return { total: mergedRows.length, checked: ok + nok, ok, nok, empty };
  }, [mergedRows]);

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mergedRows.filter((r) => {
      if (filter !== 'all' && getCheckCvRowStatus(r) !== filter) return false;
      if (q) {
        const rem = (remarkDrafts[r.id] ?? r.remarque).toLowerCase();
        return r.label.toLowerCase().includes(q) || rem.includes(q);
      }
      return true;
    });
  }, [mergedRows, filter, search, remarkDrafts]);

  const handleToggleCheck = async (
    row: CheckCvRow,
    criterion: CheckCvCriterionKey,
    targetVal: 'ok' | 'nok'
  ) => {
    if (readOnly) return;
    const current = row.checks[criterion];
    const nextVal = current === targetVal ? '' : targetVal;
    const updatedRow: CheckCvRow = {
      ...row,
      checks: {
        ...row.checks,
        [criterion]: nextVal,
      },
      remarque: remarkDrafts[row.id] ?? row.remarque,
    };
    setSavingId(row.id);
    try {
      await onSaveCheckCvState(buildCheckCvCarnetState(updatedRow));
    } finally {
      setSavingId((curr) => (curr === row.id ? null : curr));
    }
  };

  const handleCommitRemark = async (row: CheckCvRow) => {
    if (readOnly) return;
    const draft = (remarkDrafts[row.id] ?? row.remarque).slice(0, 500);
    if (draft === row.remarque) return;
    const updatedRow: CheckCvRow = {
      ...row,
      remarque: draft,
    };
    setSavingId(row.id);
    try {
      await onSaveCheckCvState(buildCheckCvCarnetState(updatedRow));
    } finally {
      setSavingId((curr) => (curr === row.id ? null : curr));
    }
  };

  const handleAddManualRow = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizeCvLabel(newLabel);
    if (!clean) {
      setAddError('Indiquez un libellé (ex. CV aveugle 21a).');
      return;
    }
    const token = normalizeCvKeyToken(clean);
    if (!token) {
      setAddError('Libellé invalide.');
      return;
    }
    const key = `manual::${token}`.slice(0, 140);
    if (mergedRows.some((r) => r.key === key || normalizeCvKeyToken(r.label) === token)) {
      setAddError('Ce repère CV / DO existe déjà dans la liste.');
      return;
    }
    const nextSort =
      mergedRows.length > 0
        ? Math.max(...mergedRows.map((r) => r.sortOrder || 0)) + 1
        : 0;
    const newRow: CheckCvRow = {
      id: makeCheckCvDocId(project.id, key),
      projectId: project.id,
      key,
      label: clean,
      source: 'manual',
      sortOrder: nextSort,
      checks: emptyCheckCvChecks(),
      remarque: '',
      isPersisted: false,
    };
    setAddError(null);
    setSavingId(newRow.id);
    try {
      await onSaveCheckCvState(buildCheckCvCarnetState(newRow));
      setNewLabel('');
      setAdding(false);
    } finally {
      setSavingId(null);
    }
  };

  const handleDeleteRow = async (row: CheckCvRow) => {
    if (readOnly || !row.isPersisted) return;
    setSavingId(row.id);
    try {
      await onDeleteCheckCvState(row.id);
      setRemarkDrafts((prev) => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });
    } finally {
      setSavingId(null);
    }
  };

  const handleExportPdf = async (blank: boolean) => {
    setExporting(true);
    try {
      await downloadCheckCvPdf({
        project,
        rows: mergedRows,
        blank,
      });
    } finally {
      setExporting(false);
    }
  };

  const handlePrint = () => {
    document.body.classList.add('check-cv-printing-active');
    const cleanup = () => {
      document.body.classList.remove('check-cv-printing-active');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    window.setTimeout(cleanup, 1200);
  };

  return (
    <div className="space-y-3 check-cv-wrapper">
      {/* Toolbar */}
      <div className="print:hidden bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="font-bold text-slate-900">
              {stats.total} CV / DO
            </span>
            <span className="text-slate-300">|</span>
            <span className="text-slate-600 font-medium">
              {stats.checked} contrôlé(s)
            </span>
            <span className="text-emerald-700 font-semibold">
              {stats.ok} OK
            </span>
            <span className="text-rose-700 font-semibold">
              {stats.nok} défaut / à nettoyer
            </span>
            <span className="text-slate-500">
              {stats.empty} restant(s)
            </span>
            {tronconCvCount > 0 && (
              <span className="text-[11px] text-slate-400">
                ({tronconCvCount} repris auto depuis les tranchées)
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!readOnly && (
              <button
                type="button"
                onClick={() => {
                  setAdding((v) => !v);
                  setAddError(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-800 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Ajouter CV/DO
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleExportPdf(true)}
              disabled={exporting}
              title="Télécharger un PDF vierge prêt à imprimer pour le terrain"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-50 text-xs font-bold text-slate-700 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">PDF vierge</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExportPdf(false)}
              disabled={exporting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-xs font-bold text-white cursor-pointer shadow-xs"
            >
              <FileDown className="w-3.5 h-3.5" />
              Exporter PDF
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Imprimer</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <div className="flex items-center gap-2">
            <select
              value={filter}
              onChange={(e) => setFilter(e.target.value as CvFilter)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700"
            >
              <option value="all">Tous ({stats.total})</option>
              <option value="nok">Défaut / À nettoyer ({stats.nok})</option>
              <option value="empty">Non contrôlés ({stats.empty})</option>
              <option value="ok">Conformes ({stats.ok})</option>
            </select>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher CV, DO, remarque…"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>
        </div>

        {adding && !readOnly && (
          <form
            onSubmit={handleAddManualRow}
            className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100"
          >
            <input
              autoFocus
              value={newLabel}
              onChange={(e) => {
                setNewLabel(e.target.value);
                setAddError(null);
              }}
              placeholder="Ex. CV connexion après CV 14, CV aveugle 21a, DO Lat 1…"
              maxLength={100}
              className="flex-1 min-w-[220px] rounded-lg border border-slate-300 px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-xs font-bold text-white cursor-pointer"
            >
              Ajouter
            </button>
            <button
              type="button"
              onClick={() => {
                setAdding(false);
                setNewLabel('');
                setAddError(null);
              }}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Annuler
            </button>
            {addError && (
              <span className="w-full text-[11px] font-semibold text-rose-600">
                {addError}
              </span>
            )}
          </form>
        )}
      </div>

      {/* Canvas officiel Check CV (fidèle au modèle papier paysage) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3 sm:p-4 shadow-xs print:border-0 print:rounded-none print:shadow-none print:p-0">
        {/* En-tête du canvas */}
        <div className="flex items-baseline justify-between mb-2 px-1">
          <div className="text-sm font-semibold text-black">
            {project.commune || project.name || project.code}
          </div>
          <div className="text-sm font-bold text-black tracking-wide">
            Check CV
          </div>
          <div className="text-xs text-slate-500 print:hidden">
            {project.code}
          </div>
        </div>

        {mergedRows.length === 0 ? (
          <div className="border-2 border-dashed border-slate-300 rounded-xl p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-700">
              Aucun repère CV ou DO détecté dans les tranchées de ce chantier.
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Encodez vos tronçons avec des repères contenant « CV » ou « DO » dans Project Controller pour générer automatiquement la liste, ou ajoutez une ligne manuellement ci-dessus.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto print:overflow-visible">
            <table className="w-full border-collapse border-2 border-black text-black min-w-[980px] print:min-w-0 check-cv-table">
              <thead>
                <tr className="bg-white">
                  <th
                    rowSpan={2}
                    className="border-r-2 border-b-2 border-black px-2 py-2 text-xs font-bold text-center align-bottom w-[112px]"
                  >
                    CV
                  </th>
                  {CHECK_CV_CRITERIA.map((crit) => (
                    <th
                      key={crit.key}
                      colSpan={2}
                      className="border-r-2 border-b border-black px-1 py-1.5 text-[10.5px] font-semibold text-center leading-tight align-bottom"
                    >
                      {crit.pdfLines.map((ln, idx) => (
                        <div key={idx}>{ln}</div>
                      ))}
                    </th>
                  ))}
                  <th
                    rowSpan={2}
                    className="border-b-2 border-black px-3 py-2 text-xs font-bold text-center align-bottom min-w-[260px]"
                  >
                    Remarques
                  </th>
                </tr>
                <tr className="bg-white">
                  {CHECK_CV_CRITERIA.map((crit) => (
                    <React.Fragment key={`${crit.key}-sub`}>
                      <th className="border-r border-b-2 border-black px-1 py-1 text-[9.5px] font-medium text-center whitespace-nowrap w-[34px]">
                        {crit.okLabel}
                      </th>
                      <th
                        className={`border-r-2 border-b-2 border-black px-1 py-1 text-[9.5px] font-medium text-center whitespace-nowrap ${
                          crit.key === 'libre' ? 'w-[56px]' : 'w-[42px]'
                        }`}
                      >
                        {crit.nokLabel}
                      </th>
                    </React.Fragment>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => {
                  const status = getCheckCvRowStatus(row);
                  const rowBg =
                    status === 'nok'
                      ? 'bg-rose-50/45 print:bg-white'
                      : status === 'ok'
                      ? 'bg-emerald-50/30 print:bg-white'
                      : 'bg-white';
                  const isBusy = savingId === row.id;

                  return (
                    <tr
                      key={row.id}
                      className={`${rowBg} transition-colors ${isBusy ? 'opacity-70' : ''}`}
                    >
                      <td className="border-r-2 border-b border-black px-2 py-2 text-xs font-medium align-middle">
                        <div className="flex items-center justify-between gap-1">
                          <span className="leading-tight break-words">{row.label}</span>
                          {!readOnly && (row.source === 'manual' || row.source === 'orphan') && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteRow(row)}
                              title={
                                row.source === 'orphan'
                                  ? 'Repère retiré des tranchées — supprimer cette ligne'
                                  : 'Supprimer cette ligne manuelle'
                              }
                              className="print:hidden p-0.5 text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                        {row.source === 'orphan' && (
                          <div className="print:hidden text-[9px] text-amber-700 font-semibold mt-0.5">
                            Hors tranchées
                          </div>
                        )}
                      </td>

                      {CHECK_CV_CRITERIA.map((crit) => {
                        const val = row.checks[crit.key];
                        return (
                          <React.Fragment key={`${row.id}-${crit.key}`}>
                            <td className="border-r border-b border-black px-1 py-2 text-center align-middle">
                              <button
                                type="button"
                                disabled={readOnly}
                                onClick={() => void handleToggleCheck(row, crit.key, 'ok')}
                                title={`${row.label} — ${crit.label} : ${crit.okLabel}`}
                                aria-label={`${row.label} ${crit.label} ${crit.okLabel}`}
                                className={`mx-auto w-[18px] h-[18px] border-[1.5px] border-black flex items-center justify-center transition-colors ${
                                  readOnly ? 'cursor-default' : 'cursor-pointer hover:bg-emerald-50'
                                } ${val === 'ok' ? 'bg-emerald-600 border-emerald-700 text-white print:bg-white print:text-emerald-800 print:border-black' : 'bg-white'}`}
                              >
                                {val === 'ok' && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                              </button>
                            </td>
                            <td className="border-r-2 border-b border-black px-1 py-2 text-center align-middle">
                              <button
                                type="button"
                                disabled={readOnly}
                                onClick={() => void handleToggleCheck(row, crit.key, 'nok')}
                                title={`${row.label} — ${crit.label} : ${crit.nokLabel}`}
                                aria-label={`${row.label} ${crit.label} ${crit.nokLabel}`}
                                className={`mx-auto w-[18px] h-[18px] border-[1.5px] border-black flex items-center justify-center transition-colors ${
                                  readOnly ? 'cursor-default' : 'cursor-pointer hover:bg-rose-50'
                                } ${val === 'nok' ? 'bg-rose-600 border-rose-700 text-white print:bg-white print:text-rose-700 print:border-black' : 'bg-white'}`}
                              >
                                {val === 'nok' && <X className="w-3.5 h-3.5 stroke-[3]" />}
                              </button>
                            </td>
                          </React.Fragment>
                        );
                      })}

                      <td className="border-b border-black px-2 py-1 align-middle">
                        {readOnly ? (
                          <span className="text-xs whitespace-pre-wrap break-words">
                            {row.remarque}
                          </span>
                        ) : (
                          <input
                            type="text"
                            value={remarkDrafts[row.id] ?? row.remarque}
                            onChange={(e) =>
                              setRemarkDrafts((prev) => ({
                                ...prev,
                                [row.id]: e.target.value,
                              }))
                            }
                            onBlur={() => void handleCommitRemark(row)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                (e.currentTarget as HTMLInputElement).blur();
                              }
                            }}
                            maxLength={500}
                            placeholder=""
                            className="w-full bg-transparent text-xs text-black px-1 py-1 rounded focus:bg-slate-50 focus:outline-none focus:ring-1 focus:ring-teal-500 print:p-0"
                          />
                        )}
                      </td>
                    </tr>
                  );
                })}
                {visibleRows.length === 0 && (
                  <tr>
                    <td
                      colSpan={18}
                      className="border-b border-black px-4 py-6 text-center text-xs text-slate-500"
                    >
                      Aucune ligne ne correspond à ce filtre.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
