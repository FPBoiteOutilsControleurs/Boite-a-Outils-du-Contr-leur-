import React, { useMemo, useState } from 'react';
import { CheckCircle2, FileCheck2, AlertTriangle, X } from 'lucide-react';
import { Rapprochement3PMRReport } from '../../utils/metreRecapParser';
import { fmtFr } from '../../utils/pcEngine';

interface RapprochementMrModalProps {
  open: boolean;
  report: Rapprochement3PMRReport | null;
  mrFileName?: string;
  onClose: () => void;
}

export const RapprochementMrModal: React.FC<RapprochementMrModalProps> = ({
  open,
  report,
  mrFileName,
  onClose,
}) => {
  const [filter, setFilter] = useState<
    'all' | 'ecart_qte' | 'absent_mr' | 'absent_3p' | 'exact'
  >('all');

  const rows = useMemo(() => {
    if (!report) return [];
    if (filter === 'all') return report.rows;
    return report.rows.filter((r) => r.statut === filter);
  }, [report, filter]);

  if (!open || !report) return null;

  return (
    <div className="no-print fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-3 sm:p-5">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-6xl max-h-[88vh] flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileCheck2 className="w-5 h-5 text-[#0B4499] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                Contrôle de concordance 3P ↔ Métré Récapitulatif PDF
              </h3>
              <p className="text-[11px] text-slate-500 truncate">
                {mrFileName || 'Métré récapitulatif importé'} · {report.total3p} poste(s) 3P ·{' '}
                {report.totalMr} poste(s) MR
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 4 synthèses rapides */}
        <div className="p-4 border-b border-slate-200 bg-white space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <button
              type="button"
              onClick={() => setFilter('exact')}
              className={`p-2.5 rounded-xl border text-left cursor-pointer ${
                filter === 'exact' ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200'
              }`}
            >
              <div className="text-slate-500 font-semibold">Concordants</div>
              <div className="text-lg font-extrabold text-emerald-700 tabular-nums">
                {report.exacts}
              </div>
            </button>
            <button
              type="button"
              onClick={() => setFilter('ecart_qte')}
              className={`p-2.5 rounded-xl border text-left cursor-pointer ${
                filter === 'ecart_qte' ? 'border-amber-500 bg-amber-50' : 'border-slate-200'
              }`}
            >
              <div className="text-slate-500 font-semibold">Écarts de quantité</div>
              <div className="text-lg font-extrabold text-amber-700 tabular-nums">
                {report.ecartsQte}
              </div>
            </button>
            <button
              type="button"
              onClick={() => setFilter('absent_mr')}
              className={`p-2.5 rounded-xl border text-left cursor-pointer ${
                filter === 'absent_mr' ? 'border-rose-500 bg-rose-50' : 'border-slate-200'
              }`}
            >
              <div className="text-slate-500 font-semibold">Absents du MR</div>
              <div className="text-lg font-extrabold text-rose-700 tabular-nums">
                {report.absentsMr}
              </div>
            </button>
            <button
              type="button"
              onClick={() => setFilter('absent_3p')}
              className={`p-2.5 rounded-xl border text-left cursor-pointer ${
                filter === 'absent_3p' ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200'
              }`}
            >
              <div className="text-slate-500 font-semibold">Absents du 3P</div>
              <div className="text-lg font-extrabold text-indigo-700 tabular-nums">
                {report.absents3p}
              </div>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {(
              [
                ['all', `Tous (${report.rows.length})`],
                ['ecart_qte', `Écarts (${report.ecartsQte})`],
                ['absent_mr', `Absents MR (${report.absentsMr})`],
                ['absent_3p', `Absents 3P (${report.absents3p})`],
                ['exact', `OK (${report.exacts})`],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                className={`px-3 py-1 rounded-lg border font-semibold cursor-pointer ${
                  filter === k
                    ? 'bg-[#0B4499] border-[#0B4499] text-white'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-100 text-slate-600 sticky top-0">
              <tr>
                <th className="px-3 py-2 text-left">Statut</th>
                <th className="px-3 py-2 text-left">Poste</th>
                <th className="px-3 py-2 text-left">Désignation 3P / MR</th>
                <th className="px-3 py-2 text-center">U</th>
                <th className="px-3 py-2 text-right">Qté 3P</th>
                <th className="px-3 py-2 text-right">Qté MR</th>
                <th className="px-3 py-2 text-right">Écart (3P − MR)</th>
                <th className="px-3 py-2 text-left">Constat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r, idx) => (
                <tr key={idx} className="hover:bg-slate-50">
                  <td className="px-3 py-2 whitespace-nowrap">
                    {r.statut === 'exact' ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 font-bold">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        OK
                      </span>
                    ) : (
                      <span
                        className={`inline-flex items-center gap-1 font-bold ${
                          r.statut === 'ecart_qte'
                            ? 'text-amber-700'
                            : r.statut === 'absent_mr'
                            ? 'text-rose-700'
                            : 'text-indigo-700'
                        }`}
                      >
                        <AlertTriangle className="w-3.5 h-3.5" />
                        {r.statut === 'ecart_qte'
                          ? 'Écart Qté'
                          : r.statut === 'absent_mr'
                          ? 'Absent MR'
                          : 'Absent 3P'}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 font-mono font-bold text-slate-900 whitespace-nowrap">
                    {r.poste3p?.id || r.posteMr?.numero || '—'}
                  </td>
                  <td className="px-3 py-2 text-slate-800 max-w-[320px]">
                    <div>{r.poste3p?.desc || r.posteMr?.libelle || '—'}</div>
                    {r.poste3p && r.posteMr && r.poste3p.desc !== r.posteMr.libelle && (
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        MR : {r.posteMr.libelle}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-center">
                    {r.poste3p?.u || r.posteMr?.unite || '—'}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">
                    {r.poste3p ? fmtFr(r.poste3p.qte, 3) : '—'}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">
                    {r.posteMr
                      ? r.posteMr.qteUnitaire
                        ? 'QF / PM'
                        : fmtFr(r.posteMr.qte, 3)
                      : '—'}
                  </td>
                  <td
                    className={`px-3 py-2 text-right font-mono font-bold tabular-nums ${
                      r.ecartQte && Math.abs(r.ecartQte) > 0.005
                        ? 'text-amber-700'
                        : 'text-slate-400'
                    }`}
                  >
                    {r.ecartQte !== undefined ? fmtFr(r.ecartQte, 3) : '—'}
                  </td>
                  <td className="px-3 py-2 text-slate-600">{r.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
