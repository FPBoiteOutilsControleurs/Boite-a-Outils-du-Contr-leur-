import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  FileDown,
  FileSpreadsheet,
  GripVertical,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { PcCarnetState, PcTroncon, Project } from '../types';
import {
  buildAutoOrderIndexMap,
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
import { downloadCheckCvExcel } from '../utils/checkCvExcelExport';

interface CheckCvPanelProps {
  project: Project;
  troncons: PcTroncon[];
  carnetStates: PcCarnetState[];
  onSaveCheckCvState: (state: PcCarnetState) => Promise<void>;
  onSaveCheckCvStatesBatch?: (states: PcCarnetState[]) => Promise<void>;
  onDeleteCheckCvState: (stateId: string) => Promise<void>;
  readOnly?: boolean;
}

type CvFilter = 'all' | 'nok' | 'empty' | 'ok';

const AutoResizeTextarea: React.FC<{
  value: string;
  onChange: (value: string) => void;
  onBlur: () => void;
  maxLength?: number;
}> = ({ value, onChange, onBlur, maxLength = 500 }) => {
  const ref = React.useRef<HTMLTextAreaElement | null>(null);

  const syncHeight = React.useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, []);

  React.useLayoutEffect(() => {
    syncHeight();
  }, [value, syncHeight]);

  React.useEffect(() => {
    window.addEventListener('resize', syncHeight);
    return () => window.removeEventListener('resize', syncHeight);
  }, [syncHeight]);

  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onBlur}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          (e.currentTarget as HTMLTextAreaElement).blur();
        }
      }}
      maxLength={maxLength}
      placeholder=""
      className="w-full bg-transparent text-xs text-black px-1 py-1 rounded leading-snug whitespace-pre-wrap break-words resize-none overflow-hidden focus:bg-slate-50 focus:outline-none focus:ring-1 focus:ring-teal-500 print:p-0 block"
    />
  );
};

export const CheckCvPanel: React.FC<CheckCvPanelProps> = ({
  project,
  troncons,
  carnetStates,
  onSaveCheckCvState,
  onSaveCheckCvStatesBatch,
  onDeleteCheckCvState,
  readOnly = false,
}) => {
  const [filter, setFilter] = useState<CvFilter>('all');
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [remarkDrafts, setRemarkDrafts] = useState<Record<string, string>>({});
  const [dragRowId, setDragRowId] = useState<string | null>(null);
  const [dragOverRowId, setDragOverRowId] = useState<string | null>(null);
  const [optimisticOrderIds, setOptimisticOrderIds] = useState<string[] | null>(null);

  const mergedRows = useMemo(
    () => mergeCheckCvRows(project.id, troncons, carnetStates),
    [project.id, troncons, carnetStates]
  );

  const autoOrderMap = useMemo(
    () => buildAutoOrderIndexMap(project.id, troncons),
    [project.id, troncons]
  );

  // Applique l'ordre optimiste pendant la sauvegarde Firestore
  const orderedRows = useMemo(() => {
    if (!optimisticOrderIds) return mergedRows;
    const byId = new Map(mergedRows.map((r) => [r.id, r]));
    const next: CheckCvRow[] = [];
    for (const id of optimisticOrderIds) {
      const r = byId.get(id);
      if (r) {
        next.push(r);
        byId.delete(id);
      }
    }
    byId.forEach((r) => next.push(r));
    return next;
  }, [mergedRows, optimisticOrderIds]);

  const tronconCvCount = useMemo(
    () => orderedRows.filter((r) => r.source === 'auto').length,
    [orderedRows]
  );

  // Détecte si l'ordre actuel diffère de l'ordre d'encodage des tranchées
  const hasCustomOrder = useMemo(() => {
    const autoOnly = orderedRows.filter((r) => r.source === 'auto');
    for (let i = 0; i < autoOnly.length; i++) {
      const expected = autoOrderMap.get(autoOnly[i].key);
      if (expected !== undefined && expected !== i) return true;
    }
    // Si une ligne manuelle est intercalée avant une ligne auto
    let seenNonAuto = false;
    for (const r of orderedRows) {
      if (r.source !== 'auto') seenNonAuto = true;
      else if (seenNonAuto) return true;
    }
    return false;
  }, [orderedRows, autoOrderMap]);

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
    for (const r of orderedRows) {
      const st = getCheckCvRowStatus(r);
      if (st === 'ok') ok += 1;
      else if (st === 'nok') nok += 1;
      else empty += 1;
    }
    return { total: orderedRows.length, checked: ok + nok, ok, nok, empty };
  }, [orderedRows]);

  const canReorder = !readOnly && !reordering && filter === 'all' && search.trim() === '';

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orderedRows.filter((r) => {
      if (filter !== 'all' && getCheckCvRowStatus(r) !== filter) return false;
      if (q) {
        const rem = (remarkDrafts[r.id] ?? r.remarque).toLowerCase();
        return r.label.toLowerCase().includes(q) || rem.includes(q);
      }
      return true;
    });
  }, [orderedRows, filter, search, remarkDrafts]);

  const persistNewOrder = async (newRows: CheckCvRow[]) => {
    setOptimisticOrderIds(newRows.map((r) => r.id));
    setReordering(true);
    try {
      const toSave: PcCarnetState[] = newRows
        .map((r, idx) => ({
          row: r,
          nextSort: idx,
        }))
        .filter(({ row, nextSort }) => row.sortOrder !== nextSort || !row.isPersisted)
        .map(({ row, nextSort }) =>
          buildCheckCvCarnetState({
            ...row,
            remarque: remarkDrafts[row.id] ?? row.remarque,
            sortOrder: nextSort,
          })
        );

      if (toSave.length === 0) return;

      if (onSaveCheckCvStatesBatch) {
        await onSaveCheckCvStatesBatch(toSave);
      } else {
        for (const s of toSave) {
          await onSaveCheckCvState(s);
        }
      }
    } finally {
      setReordering(false);
      setOptimisticOrderIds(null);
    }
  };

  const handleMoveRow = async (fromIdx: number, toIdx: number) => {
    if (!canReorder) return;
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || toIdx >= orderedRows.length) return;
    const next = [...orderedRows];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    await persistNewOrder(next);
  };

  const handleResetOrder = async () => {
    if (readOnly || reordering) return;
    const autoOnly = orderedRows
      .filter((r) => r.source === 'auto')
      .sort((a, b) => (autoOrderMap.get(a.key) ?? 0) - (autoOrderMap.get(b.key) ?? 0));
    const nonAuto = orderedRows.filter((r) => r.source !== 'auto');
    await persistNewOrder([...autoOnly, ...nonAuto]);
  };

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
    if (orderedRows.some((r) => r.key === key || normalizeCvKeyToken(r.label) === token)) {
      setAddError('Ce repère CV / DO existe déjà dans la liste.');
      return;
    }
    const nextSort =
      orderedRows.length > 0
        ? Math.max(...orderedRows.map((r) => r.sortOrder)) + 1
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
        rows: orderedRows,
        blank,
      });
    } finally {
      setExporting(false);
    }
  };

  const handleExportExcel = async (blank = false) => {
    setExporting(true);
    try {
      await downloadCheckCvExcel({
        project,
        rows: orderedRows,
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
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 text-white font-bold tabular-nums">
              {stats.total} ligne{stats.total > 1 ? 's' : ''}
            </span>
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
            {!readOnly && hasCustomOrder && (
              <button
                type="button"
                onClick={() => void handleResetOrder()}
                disabled={reordering}
                title="Rétablir l'ordre d'encodage du tableau des tranchées"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 disabled:opacity-50 text-xs font-bold text-amber-800 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Ordre tranchées</span>
              </button>
            )}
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
              onClick={() => void handleExportExcel(false)}
              disabled={exporting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 text-xs font-bold text-emerald-800 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Exporter Excel
            </button>
            <button
              type="button"
              onClick={() => void handleExportPdf(true)}
              disabled={exporting}
              title="Télécharger un PDF vierge prêt à imprimer pour le terrain"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-50 text-xs font-bold text-slate-700 cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5" />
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
          <div className="flex flex-wrap items-center gap-2">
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
            {(filter !== 'all' || search.trim() !== '') && (
              <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                {visibleRows.length} / {stats.total} affichée(s) — réorganisation désactivée pendant un filtre
              </span>
            )}
            {canReorder && stats.total > 1 && (
              <span className="text-[11px] text-slate-400">
                Glissez la poignée ou utilisez ↑ / ↓ pour réordonner
              </span>
            )}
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
          <div className="text-xs font-semibold text-slate-600 tabular-nums">
            {stats.total} ligne{stats.total > 1 ? 's' : ''}
          </div>
        </div>

        {orderedRows.length === 0 ? (
          <div className="border-2 border-dashed border-slate-300 rounded-xl p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-700">
              Aucun repère CV ou DO détecté dans les tranchées de ce chantier.
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Encodez vos tronçons avec des repères contenant « CV » ou « DO » dans Project Controller pour générer automatiquement la liste, ou ajoutez une ligne manuellement ci-dessus.
            </p>
          </div>
        ) : (
          <div className="overflow-auto max-h-[calc(100vh-230px)] print:max-h-none print:overflow-visible">
            <table className="w-full border-separate border-spacing-0 border-l-2 border-black text-black min-w-[1040px] print:min-w-0 check-cv-table">
              <thead className="sticky top-0 z-20 bg-white">
                <tr className="bg-white">
                  <th
                    rowSpan={2}
                    className="print:hidden bg-white border-t-2 border-r border-b-2 border-black px-1 py-2 text-[10px] font-bold text-center align-bottom w-[62px] text-slate-600"
                    title="Numéro de ligne et déplacement"
                  >
                    N°
                  </th>
                  <th
                    rowSpan={2}
                    className="bg-white border-t-2 border-r-2 border-b-2 border-black px-2 py-2 text-xs font-bold text-center align-bottom w-[118px]"
                  >
                    CV
                  </th>
                  {CHECK_CV_CRITERIA.map((crit) => (
                    <th
                      key={crit.key}
                      colSpan={2}
                      className="bg-white border-t-2 border-r-2 border-b border-black px-1 py-1.5 text-[10.5px] font-semibold text-center leading-tight align-bottom"
                    >
                      {crit.pdfLines.map((ln, idx) => (
                        <div key={idx}>{ln}</div>
                      ))}
                    </th>
                  ))}
                  <th
                    rowSpan={2}
                    className="bg-white border-t-2 border-r-2 border-b-2 border-black px-3 py-2 text-xs font-bold text-center align-bottom min-w-[260px]"
                  >
                    Remarques
                  </th>
                </tr>
                <tr className="bg-white">
                  {CHECK_CV_CRITERIA.map((crit) => (
                    <React.Fragment key={`${crit.key}-sub`}>
                      <th className="bg-white border-r border-b-2 border-black px-1 py-1 text-[9.5px] font-medium text-center whitespace-nowrap w-[34px]">
                        {crit.okLabel}
                      </th>
                      <th
                        className={`bg-white border-r-2 border-b-2 border-black px-1 py-1 text-[9.5px] font-medium text-center whitespace-nowrap ${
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
                {visibleRows.map((row, visibleIdx) => {
                  const fullIdx = orderedRows.findIndex((x) => x.id === row.id);
                  const status = getCheckCvRowStatus(row);
                  const isDragTarget = dragOverRowId === row.id && dragRowId !== row.id;
                  const rowBg = isDragTarget
                    ? 'bg-teal-50'
                    : status === 'nok'
                    ? 'bg-rose-50/45 print:bg-white'
                    : status === 'ok'
                    ? 'bg-emerald-50/30 print:bg-white'
                    : 'bg-white';
                  const isBusy = savingId === row.id || dragRowId === row.id;

                  return (
                    <tr
                      key={row.id}
                      draggable={canReorder}
                      onDragStart={(e) => {
                        if (!canReorder) return;
                        setDragRowId(row.id);
                        e.dataTransfer.effectAllowed = 'move';
                        try {
                          e.dataTransfer.setData('text/plain', row.id);
                        } catch {
                          // ignore
                        }
                      }}
                      onDragOver={(e) => {
                        if (!canReorder || !dragRowId || dragRowId === row.id) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        if (dragOverRowId !== row.id) setDragOverRowId(row.id);
                      }}
                      onDragLeave={() => {
                        if (dragOverRowId === row.id) setDragOverRowId(null);
                      }}
                      onDrop={(e) => {
                        if (!canReorder) return;
                        e.preventDefault();
                        const fromId = dragRowId || e.dataTransfer.getData('text/plain');
                        setDragRowId(null);
                        setDragOverRowId(null);
                        if (!fromId || fromId === row.id) return;
                        const fromIdx = orderedRows.findIndex((x) => x.id === fromId);
                        if (fromIdx >= 0 && fullIdx >= 0) {
                          void handleMoveRow(fromIdx, fullIdx);
                        }
                      }}
                      onDragEnd={() => {
                        setDragRowId(null);
                        setDragOverRowId(null);
                      }}
                      className={`${rowBg} transition-colors ${isBusy ? 'opacity-65' : ''} ${
                        isDragTarget ? 'border-t-2 border-t-teal-600' : ''
                      }`}
                    >
                      {/* Colonne N° + poignée + boutons Monter/Descendre */}
                      <td className="print:hidden border-r border-b border-black px-1 py-1 align-middle select-none">
                        <div className="flex items-center justify-center gap-0.5">
                          <span
                            className={`text-slate-400 ${
                              canReorder ? 'cursor-grab active:cursor-grabbing hover:text-slate-700' : 'opacity-30'
                            }`}
                            title={canReorder ? 'Glisser pour déplacer cette ligne' : undefined}
                          >
                            <GripVertical className="w-3.5 h-3.5" />
                          </span>
                          <span className="text-[11px] font-mono font-bold text-slate-600 tabular-nums min-w-[18px] text-center">
                            {fullIdx >= 0 ? fullIdx + 1 : visibleIdx + 1}
                          </span>
                          {!readOnly && (
                            <div className="flex flex-col leading-none">
                              <button
                                type="button"
                                disabled={!canReorder || fullIdx <= 0}
                                onClick={() => void handleMoveRow(fullIdx, fullIdx - 1)}
                                title="Monter d'une ligne"
                                className="text-slate-400 hover:text-slate-900 disabled:opacity-20 cursor-pointer disabled:cursor-default p-0"
                              >
                                <ChevronUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                disabled={!canReorder || fullIdx < 0 || fullIdx >= orderedRows.length - 1}
                                onClick={() => void handleMoveRow(fullIdx, fullIdx + 1)}
                                title="Descendre d'une ligne"
                                className="text-slate-400 hover:text-slate-900 disabled:opacity-20 cursor-pointer disabled:cursor-default p-0"
                              >
                                <ChevronDown className="w-3 h-3" />
                              </button>
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Libellé CV / DO */}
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

                      <td className="border-r-2 border-b border-black px-2 py-1 align-middle">
                        {readOnly ? (
                          <div className="text-xs leading-snug whitespace-pre-wrap break-words py-0.5">
                            {row.remarque}
                          </div>
                        ) : (
                          <AutoResizeTextarea
                            value={remarkDrafts[row.id] ?? row.remarque}
                            onChange={(val) =>
                              setRemarkDrafts((prev) => ({
                                ...prev,
                                [row.id]: val,
                              }))
                            }
                            onBlur={() => void handleCommitRemark(row)}
                            maxLength={500}
                          />
                        )}
                      </td>
                    </tr>
                  );
                })}
                {visibleRows.length === 0 && (
                  <tr>
                    <td
                      colSpan={19}
                      className="border-r-2 border-b border-black px-4 py-6 text-center text-xs text-slate-500"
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
