import React, { useMemo, useState } from 'react';
import { Camera, Layers, X } from 'lucide-react';
import {
  calcTronconMetrics,
  fmtFr,
  getAllPostes,
  getNextEaNumber,
  PcProjectV2,
  PcTronconV2,
  TYPES_TERRES_D9000,
} from '../../utils/pcEngine';

interface InspectionCetModalProps {
  open: boolean;
  mode: 'inspection' | 'cet';
  v2: PcProjectV2;
  onSaveTroncons: (updated: PcTronconV2[]) => void;
  onClose: () => void;
}

export const InspectionCetModal: React.FC<InspectionCetModalProps> = ({
  open,
  mode,
  v2,
  onSaveTroncons,
  onClose,
}) => {
  const [drafts, setDrafts] = useState<PcTronconV2[]>(() =>
    (v2.tronconsEgout || []).map((t) => ({ ...t }))
  );

  const nextEaLabel = useMemo(
    () => `EA ${String(getNextEaNumber(v2)).padStart(2, '0')}`,
    [v2]
  );

  const eaOptions = useMemo(() => {
    const list = (v2.historiqueEA || []).map((ea) => ea.indice);
    if (!list.includes(nextEaLabel)) list.push(nextEaLabel);
    return list;
  }, [v2.historiqueEA, nextEaLabel]);

  const allPostes = useMemo(() => getAllPostes(v2), [v2]);

  if (!open) return null;

  const isInsp = mode === 'inspection';

  const setAllPorter = (val: boolean) => {
    setDrafts((prev) =>
      prev.map((t) => {
        const m = calcTronconMetrics(t);
        return isInsp
          ? {
              ...t,
              insp_porter: val,
              insp_qte: val && t.insp_qte == null ? Math.round(m.longPose * 1000) / 1000 : t.insp_qte,
            }
          : {
              ...t,
              cet_porter: val,
              cet_qte: val && t.cet_qte == null ? Math.round(m.v_d9000 * 1000) / 1000 : t.cet_qte,
              cet_porteeA: val && !t.cet_porteeA ? nextEaLabel : t.cet_porteeA,
            };
      })
    );
  };

  return (
    <div className="no-print fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-3 sm:p-5">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-5xl max-h-[88vh] flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {isInsp ? (
              <Camera className="w-5 h-5 text-[#0B4499]" />
            ) : (
              <Layers className="w-5 h-5 text-[#0B4499]" />
            )}
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                {isInsp
                  ? 'Inspection caméra des tronçons (auto-carnet)'
                  : 'Gestion des terres CET / Arrêté D9000'}
              </h3>
              <p className="text-[11px] text-slate-500">
                {isInsp
                  ? 'Activez les tronçons à porter en inspection caméra et ajustez la longueur inspectée.'
                  : 'Cochez les tronçons évacués en CET, choisissez le Type D9000 et la quantité/EA.'}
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

        <div className="px-5 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setAllPorter(true)}
              className="px-3 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 font-semibold cursor-pointer"
            >
              Tout porter
            </button>
            <button
              type="button"
              onClick={() => setAllPorter(false)}
              className="px-3 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 font-semibold cursor-pointer"
            >
              Tout décocher
            </button>
          </div>
          <span className="text-slate-500 tabular-nums">
            {drafts.filter((t) => (isInsp ? t.insp_porter : t.cet_porter)).length} / {drafts.length} tronçon(s) activé(s)
          </span>
        </div>

        <div className="flex-1 overflow-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-100 text-slate-600 sticky top-0">
              <tr>
                <th className="px-3 py-2 text-center">Porter</th>
                <th className="px-3 py-2 text-left">Réf.</th>
                <th className="px-3 py-2 text-left">De → À</th>
                <th className="px-3 py-2 text-right">
                  {isInsp ? 'Long. pose auto (m)' : 'V. D9000 auto (m³)'}
                </th>
                {!isInsp && <th className="px-3 py-2 text-left">Type D9000</th>}
                <th className="px-3 py-2 text-right">Qté forcée</th>
                {!isInsp && <th className="px-3 py-2 text-left">Portée à (EA)</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {drafts.map((t, idx) => {
                const m = calcTronconMetrics(t);
                const checked = isInsp ? Boolean(t.insp_porter) : Boolean(t.cet_porter);
                const qAuto = isInsp ? m.longPose : m.v_d9000;
                const qVal = isInsp ? t.insp_qte : t.cet_qte;
                return (
                  <tr key={t.ref} className="hover:bg-slate-50">
                    <td className="px-3 py-2 text-center">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          const on = e.target.checked;
                          setDrafts((prev) =>
                            prev.map((row, i) =>
                              i !== idx
                                ? row
                                : isInsp
                                ? { ...row, insp_porter: on }
                                : {
                                    ...row,
                                    cet_porter: on,
                                    cet_porteeA: on ? row.cet_porteeA || nextEaLabel : row.cet_porteeA,
                                  }
                            )
                          );
                        }}
                      />
                    </td>
                    <td className="px-3 py-2 font-mono font-bold text-slate-900">{t.ref}</td>
                    <td className="px-3 py-2 text-slate-600">
                      {t.de || '—'} → {t.a || '—'}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {fmtFr(qAuto, 3)}
                    </td>
                    {!isInsp && (
                      <td className="px-3 py-2">
                        <select
                          value={t.d9000Type || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDrafts((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, d9000Type: val } : row))
                            );
                          }}
                          className="px-2 py-1 rounded border border-slate-200 bg-white"
                        >
                          <option value="">— Type D9000 —</option>
                          {TYPES_TERRES_D9000.map((tp) => (
                            <option key={tp} value={tp}>
                              {tp}
                            </option>
                          ))}
                        </select>
                      </td>
                    )}
                    <td className="px-3 py-2 text-right">
                      <input
                        type="number"
                        step="0.001"
                        placeholder={qAuto.toFixed(3)}
                        value={qVal ?? ''}
                        onChange={(e) => {
                          const v = e.target.value === '' ? null : Number(e.target.value);
                          setDrafts((prev) =>
                            prev.map((row, i) =>
                              i !== idx
                                ? row
                                : isInsp
                                ? { ...row, insp_qte: v }
                                : { ...row, cet_qte: v }
                            )
                          );
                        }}
                        className="w-24 px-2 py-1 rounded border border-slate-200 text-right font-mono tabular-nums"
                      />
                    </td>
                    {!isInsp && (
                      <td className="px-3 py-2">
                        <select
                          value={t.cet_porteeA || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDrafts((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, cet_porteeA: val } : row
                              )
                            );
                          }}
                          className="px-2 py-1 rounded border border-slate-200 bg-white"
                        >
                          <option value="">En cours ({nextEaLabel})</option>
                          {eaOptions.map((ea) => (
                            <option key={ea} value={ea}>
                              {ea}
                            </option>
                          ))}
                        </select>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {allPostes.length === 0 && (
            <p className="p-4 text-center text-xs text-amber-700">
              Astuce : importez votre bordereau 3P pour rattacher automatiquement chaque ligne CET ou inspection à son poste budgétaire.
            </p>
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={() => {
              onSaveTroncons(drafts);
              onClose();
            }}
            className="px-4 py-2 rounded-xl bg-[#0B4499] hover:bg-[#083578] text-white text-xs font-bold cursor-pointer"
          >
            Appliquer au carnet
          </button>
        </div>
      </div>
    </div>
  );
};
