import React, { useMemo, useState } from 'react';
import { CheckCircle2, Layers, X } from 'lucide-react';
import {
  extractCvHeights,
  fmtFr,
  getRegardPostes,
  PcCarnetManualLine,
  PcProjectV2,
} from '../../utils/pcEngine';

interface CvPreEncodeModalProps {
  open: boolean;
  v2: PcProjectV2;
  onApplyCvLines: (payload: {
    cvAutoGeneres: string[];
    newManualLines: PcCarnetManualLine[];
    statutKeys: string[];
  }) => void;
  onClose: () => void;
}

export const CvPreEncodeModal: React.FC<CvPreEncodeModalProps> = ({
  open,
  v2,
  onApplyCvLines,
  onClose,
}) => {
  const cvNodes = useMemo(() => {
    const map = extractCvHeights(v2);
    const existingSet = new Set(v2.carnetMesurage?.cvAutoGeneres || []);
    return Array.from(map.entries()).map(([key, info]) => {
      const candidates = getRegardPostes(v2, info.h);
      return {
        key,
        nom: info.nom,
        h: info.h,
        candidates,
        defaultPosteId: candidates[0]?.id || '',
        alreadyGenerated: existingSet.has(key),
      };
    });
  }, [v2]);

  const [selected, setSelected] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    cvNodes.forEach((n) => {
      if (!n.alreadyGenerated) init[n.key] = true;
    });
    return init;
  });

  const [posteByKey, setPosteByKey] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    cvNodes.forEach((n) => {
      init[n.key] = n.defaultPosteId;
    });
    return init;
  });

  if (!open) return null;

  const handleGenerate = () => {
    const newManualLines: PcCarnetManualLine[] = [];
    const cvAutoGeneres = [...(v2.carnetMesurage?.cvAutoGeneres || [])];
    const statutKeys: string[] = [];

    cvNodes.forEach((n, idx) => {
      if (!selected[n.key]) return;
      const pid = posteByKey[n.key] || n.defaultPosteId;
      if (!pid) return;
      const poste = n.candidates.find((c) => c.id === pid);
      const id = `cv-${n.key}-${Date.now()}-${idx}`;
      newManualLines.push({
        id,
        posteId: pid,
        libelle: `Chambre de visite ${n.nom} (H = ${fmtFr(n.h, 2)} m)`,
        unite: poste?.u || 'pce',
        quantite: 1,
        detailFormule: `Regard ${n.nom} : H = ${fmtFr(n.h, 2)} m → 1 ${poste?.u || 'pce'}`,
        porteeA: null,
      });
      if (!cvAutoGeneres.includes(n.key)) cvAutoGeneres.push(n.key);
      statutKeys.push(`manuelle_${id}`);
    });

    onApplyCvLines({ cvAutoGeneres, newManualLines, statutKeys });
    onClose();
  };

  return (
    <div className="no-print fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-3 sm:p-5">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Layers className="w-5 h-5 text-[#0B4499]" />
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                Pré-encoder les chambres de visite (CV / DO)
              </h3>
              <p className="text-[11px] text-slate-500">
                Détection automatique des regards encodés dans les tronçons et correspondance par tranche de hauteur.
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

        <div className="flex-1 overflow-auto">
          {cvNodes.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-500">
              Aucune chambre de visite (CV / DO) détectée sur les tronçons encodés.
            </p>
          ) : (
            <table className="w-full text-xs">
              <thead className="bg-slate-100 text-slate-600 sticky top-0">
                <tr>
                  <th className="px-3 py-2 text-center">Inclure</th>
                  <th className="px-3 py-2 text-left">Regard (CV/DO)</th>
                  <th className="px-3 py-2 text-right">Hauteur (m)</th>
                  <th className="px-3 py-2 text-left">Poste 3P correspondant</th>
                  <th className="px-3 py-2 text-center">État</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cvNodes.map((n) => (
                  <tr key={n.key} className="hover:bg-slate-50">
                    <td className="px-3 py-2 text-center">
                      <input
                        type="checkbox"
                        checked={Boolean(selected[n.key])}
                        onChange={(e) =>
                          setSelected((p) => ({ ...p, [n.key]: e.target.checked }))
                        }
                      />
                    </td>
                    <td className="px-3 py-2 font-mono font-bold text-slate-900">{n.nom}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {fmtFr(n.h, 2)} m
                    </td>
                    <td className="px-3 py-2">
                      {n.candidates.length === 0 ? (
                        <span className="text-amber-700 font-semibold">
                          Aucun poste regard trouvé dans le 3P
                        </span>
                      ) : (
                        <select
                          value={posteByKey[n.key] || n.defaultPosteId}
                          onChange={(e) =>
                            setPosteByKey((p) => ({ ...p, [n.key]: e.target.value }))
                          }
                          className="w-full max-w-md px-2 py-1 rounded border border-slate-200 bg-white"
                        >
                          {n.candidates.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.id} — {c.desc.slice(0, 72)} ({c.u})
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td className="px-3 py-2 text-center">
                      {n.alreadyGenerated ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Déjà généré
                        </span>
                      ) : (
                        <span className="text-slate-500">Nouveau</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
          >
            Fermer
          </button>
          <button
            type="button"
            disabled={Object.values(selected).every((v) => !v)}
            onClick={handleGenerate}
            className="px-4 py-2 rounded-xl bg-[#0B4499] hover:bg-[#083578] text-white text-xs font-bold cursor-pointer disabled:opacity-40"
          >
            Générer les lignes CV au carnet
          </button>
        </div>
      </div>
    </div>
  );
};
