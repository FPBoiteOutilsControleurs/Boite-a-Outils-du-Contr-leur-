import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Layers,
  Lock,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  calcTronconMetrics,
  checkUnitType,
  defaultLayerThickness,
  defaultLayerWidth,
  DEMOLITION_LAYERS,
  evalMathExpr,
  fmtFr,
  getAllPostes,
  getDemolPostes,
  getVoiriePostes,
  PcLayerConfig,
  PcLayerExtra,
  PcPosteItem,
  PcProjectV2,
  PcTronconV2,
  VOIRIE_LAYERS,
} from '../../utils/pcEngine';

interface ConfigVoirieDemolModalProps {
  open: boolean;
  kind: 'voirie' | 'demolition';
  v2: PcProjectV2;
  initialTronconRef?: string;
  onSaveConfig: (
    kind: 'voirie' | 'demolition',
    parTroncon: Record<string, Record<string, PcLayerConfig>>,
    extras: Record<string, PcLayerExtra[]>
  ) => void;
  onClose: () => void;
}

export const ConfigVoirieDemolModal: React.FC<ConfigVoirieDemolModalProps> = ({
  open,
  kind,
  v2,
  initialTronconRef,
  onSaveConfig,
  onClose,
}) => {
  const isVoirie = kind === 'voirie';
  const layersDef = isVoirie ? VOIRIE_LAYERS : DEMOLITION_LAYERS;
  const allPostes = useMemo(() => getAllPostes(v2), [v2]);
  const statuts = v2.carnetMesurage?.statutsLignes || {};

  const [filterRef, setFilterRef] = useState<string>(initialTronconRef || '');
  const [includeAllMilieux, setIncludeAllMilieux] = useState<boolean>(false);
  const [openRoles, setOpenRoles] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    layersDef.forEach(([k]) => {
      init[k] = true;
    });
    return init;
  });

  const [draftMap, setDraftMap] = useState<
    Record<string, Record<string, PcLayerConfig>>
  >(() => {
    const src = isVoirie
      ? v2.configVoirie?.parTroncon || {}
      : v2.configDemolition?.parTroncon || {};
    return JSON.parse(JSON.stringify(src)) as Record<
      string,
      Record<string, PcLayerConfig>
    >;
  });

  const [extrasMap, setExtrasMap] = useState<Record<string, PcLayerExtra[]>>(
    () => {
      const src = isVoirie
        ? v2.configVoirie?.extras || {}
        : v2.configDemolition?.extras || {};
      return JSON.parse(JSON.stringify(src)) as Record<string, PcLayerExtra[]>;
    }
  );
  const [forcePosteDrafts, setForcePosteDrafts] = useState<Record<string, string>>({});
  const draftMapRef = React.useRef(draftMap);
  draftMapRef.current = draftMap;
  const extrasMapRef = React.useRef(extrasMap);
  extrasMapRef.current = extrasMap;

  const isRowLocked = (tRef: string, layerKey: string): boolean => {
    const autoKey = `auto_${tRef}_${isVoirie ? 'voirie' : 'demol'}_${layerKey}`;
    const manKey = `manuelle_${kind}:${tRef}:${layerKey}`;
    const manAltKey = `manuelle_${isVoirie ? 'voirie' : 'demol'}:${tRef}:${layerKey}`;
    const legKey = `manuelle_${kind}_${layerKey}_${tRef}_cfg`;
    const legAltKey = `manuelle_${isVoirie ? 'voirie' : 'demol'}_${layerKey}_${tRef}_cfg`;
    return Boolean(
      statuts[autoKey]?.porteeA ||
        statuts[manKey]?.porteeA ||
        statuts[manAltKey]?.porteeA ||
        statuts[legKey]?.porteeA ||
        statuts[legAltKey]?.porteeA
    );
  };

  const { tronconsEligibles, nbFacturesMasques } = useMemo(() => {
    const base = (v2.tronconsEgout || []).filter((t) => {
      if (t.fait === false) return false;
      if (includeAllMilieux) return true;
      const m = (t.milieu || '').toUpperCase();
      return m === 'VC' || m === 'VE';
    });

    const prefix = `${kind}:`;
    const altPrefix = isVoirie ? 'voirie' : 'demol';
    const manLines = (v2.carnetMesurage?.lignesManuelles || []).filter(
      (l) =>
        l.id.startsWith(prefix) ||
        l.id.startsWith(`${kind}_`) ||
        l.id.startsWith(`${altPrefix}:`) ||
        l.id.startsWith(`${altPrefix}_`)
    );

    let masques = 0;
    const elig: PcTronconV2[] = [];
    for (const t of base) {
      const trLayers = Object.entries(draftMap[t.ref] || {}).filter(
        ([, cfg]) => Boolean(cfg?.posteId)
      );
      const manT = manLines.filter(
        (l) =>
          l.id.startsWith(`${kind}:${t.ref}:`) ||
          l.id.startsWith(`${altPrefix}:${t.ref}:`) ||
          l.id.includes(`_${t.ref}_cfg`)
      );
      const allAutoBilled =
        trLayers.length > 0 &&
        manT.length === 0 &&
        trLayers.every(([lk]) => {
          const autoKey = `auto_${t.ref}_${isVoirie ? 'voirie' : 'demol'}_${lk}`;
          return Boolean(statuts[autoKey]?.porteeA);
        });
      const allManBilled =
        manT.length > 0 &&
        manT.every((l) => Boolean(statuts[`manuelle_${l.id}`]?.porteeA));
      if (allAutoBilled || allManBilled) {
        masques += 1;
      } else if (
        !filterRef ||
        t.ref.toLowerCase().includes(filterRef.toLowerCase()) ||
        t.de.toLowerCase().includes(filterRef.toLowerCase()) ||
        t.a.toLowerCase().includes(filterRef.toLowerCase())
      ) {
        elig.push(t);
      }
    }
    return { tronconsEligibles: elig, nbFacturesMasques: masques };
  }, [
    v2.tronconsEgout,
    v2.carnetMesurage?.lignesManuelles,
    includeAllMilieux,
    kind,
    isVoirie,
    draftMap,
    statuts,
    filterRef,
  ]);

  if (!open) return null;

  const getCandForRole = (layerKey: string): PcPosteItem[] => {
    const cands = isVoirie
      ? getVoiriePostes(v2, layerKey)
      : getDemolPostes(v2, layerKey);
    return cands.length > 0 ? cands : allPostes;
  };

  const getDims = (
    t: PcTronconV2,
    layerKey: string,
    poste: PcPosteItem | null
  ): {
    l: number;
    w: number;
    e: number;
    lExpr?: string;
    wExpr?: string;
    eExpr?: string;
  } => {
    const cfg = draftMap[t.ref]?.[layerKey] || {};
    const defL = Number(t.long) || 0;
    const defW =
      layerKey === 'sciage' ? 0 : defaultLayerWidth(kind, layerKey, t);
    const defE =
      layerKey === 'sciage'
        ? 0
        : defaultLayerThickness(kind, layerKey, t, poste);
    return {
      l: cfg.l !== undefined && Number.isFinite(cfg.l) ? cfg.l : defL,
      w: cfg.w !== undefined && Number.isFinite(cfg.w) ? cfg.w : defW,
      e: cfg.e !== undefined && Number.isFinite(cfg.e) ? cfg.e : defE,
      lExpr: cfg.lExpr,
      wExpr: cfg.wExpr,
      eExpr: cfg.eExpr,
    };
  };

  const computeQty = (
    poste: PcPosteItem | null,
    dims: { l: number; w: number; e: number },
    layerKey?: string
  ): number => {
    const L = dims.l || 0;
    const W = dims.w || 0;
    const E = dims.e || 0;
    if (layerKey === 'sciage') return L;
    const { isVol, isSurf, isLin } = checkUnitType(poste?.u || '');
    if (isVol) return L * W * E;
    if (isSurf) return L * W;
    if (isLin) return L;
    return L * W * (E > 0 ? E : 1);
  };

  const updatePosteCascade = (
    tronconIdx: number,
    layerKey: string,
    posteId: string,
    isForceDirect = false
  ) => {
    setDraftMap((prev) => {
      const next = { ...prev };
      const targetRef = tronconsEligibles[tronconIdx].ref;
      const curTr = { ...(next[targetRef] || {}) };
      curTr[layerKey] = {
        ...(curTr[layerKey] || {}),
        posteId: posteId || null,
        detache: tronconIdx > 0 || isForceDirect,
      };
      next[targetRef] = curTr;

      // Cascade vers les tronçons suivants non détachés et non verrouillés
      for (let i = tronconIdx + 1; i < tronconsEligibles.length; i += 1) {
        const ref = tronconsEligibles[i].ref;
        if (isRowLocked(ref, layerKey)) continue;
        const obj = { ...(next[ref] || {}) };
        const existingCfg = obj[layerKey] || {};
        if (!existingCfg.detache) {
          obj[layerKey] = {
            ...existingCfg,
            posteId: posteId || null,
            detache: false,
          };
          next[ref] = obj;
        }
      }
      return next;
    });
  };

  const resetCascadeForRow = (tronconIdx: number, layerKey: string) => {
    if (tronconIdx <= 0) return;
    setDraftMap((prev) => {
      const next = { ...prev };
      const prevRef = tronconsEligibles[tronconIdx - 1].ref;
      const curRef = tronconsEligibles[tronconIdx].ref;
      const inherited = prev[prevRef]?.[layerKey]?.posteId || null;
      const curTr = { ...(next[curRef] || {}) };
      curTr[layerKey] = {
        ...(curTr[layerKey] || {}),
        posteId: inherited,
        detache: false,
      };
      next[curRef] = curTr;
      return next;
    });
  };

  const updateDim = (
    t: PcTronconV2,
    layerKey: string,
    field: 'l' | 'w' | 'e',
    raw: string,
    poste: PcPosteItem | null
  ) => {
    const val = evalMathExpr(raw);
    const trimmed = raw.trim();
    const isExpr = trimmed.startsWith('=') || /[+\-*/()]/.test(trimmed);
    setDraftMap((prev) => {
      const tr = { ...(prev[t.ref] || {}) };
      const cur = tr[layerKey] || {};
      const dims = getDims(t, layerKey, poste);
      const nextNum =
        val !== null && Number.isFinite(val) ? Math.max(0, val) : dims[field];
      const nextDims = {
        ...dims,
        [field]: nextNum,
      };
      const qte = computeQty(poste, nextDims, layerKey);
      tr[layerKey] = {
        ...cur,
        ...nextDims,
        [`${field}Expr`]: isExpr ? trimmed : undefined,
        qte: poste ? Math.round(qte * 1000) / 1000 : cur.qte,
      };
      return { ...prev, [t.ref]: tr };
    });
  };

  const addExtra = (t: PcTronconV2) => {
    setExtrasMap((prev) => {
      const list = [...(prev[t.ref] || [])];
      list.push({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        posteId: '',
        l: Number(t.long) || 0,
        w: calcTronconMetrics(t).Wt,
        e: 0.2,
      });
      return { ...prev, [t.ref]: list };
    });
  };

  const updateExtra = (
    tRef: string,
    extraId: string,
    patch: Partial<PcLayerExtra>
  ) => {
    setExtrasMap((prev) => {
      const list = [...(prev[tRef] || [])];
      return {
        ...prev,
        [tRef]: list.map((ex) => (ex.id === extraId ? { ...ex, ...patch } : ex)),
      };
    });
  };

  const removeExtra = (tRef: string, extraId: string) => {
    setExtrasMap((prev) => ({
      ...prev,
      [tRef]: (prev[tRef] || []).filter((ex) => ex.id !== extraId),
    }));
  };

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 sm:p-5">
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-6xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2.5 min-w-0">
            <Layers className="w-5 h-5 text-[#0B4499] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                {isVoirie
                  ? 'Configuration Voirie (tronçons VC / VE marqués Fait)'
                  : 'Configuration Démolition & Sciage (tronçons VC / VE marqués Fait)'}
              </h2>
              <p className="text-[11px] text-slate-500">
                Sélectionnez un poste sur la première ligne : il se propage en cascade vers les tronçons suivants non détachés. Les formules (=L*2) sont acceptées.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={includeAllMilieux}
                onChange={(e) => setIncludeAllMilieux(e.target.checked)}
              />
              Inclure TN
            </label>
            <input
              type="text"
              value={filterRef}
              onChange={(e) => setFilterRef(e.target.value)}
              placeholder="Filtrer tronçon…"
              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs w-36"
            />
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {nbFacturesMasques > 0 && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>
                {nbFacturesMasques} tronçon(s) déjà entièrement facturé(s) sur ce module masqué(s).
              </span>
            </div>
          )}

          {tronconsEligibles.length === 0 ? (
            <div className="text-center py-10 text-xs text-slate-500 border border-dashed border-slate-300 rounded-lg">
              Aucun tronçon VC ou VE marqué « Fait » disponible à configurer (cochez « Inclure TN » si besoin).
            </div>
          ) : (
            <>
              {layersDef.map(([layerKey, layerLabel]) => {
                const cands = getCandForRole(layerKey);
                const isOpen = openRoles[layerKey] !== false;
                const assignedCount = tronconsEligibles.filter((t) =>
                  Boolean(draftMap[t.ref]?.[layerKey]?.posteId)
                ).length;

                return (
                  <div
                    key={layerKey}
                    className="border border-slate-200 rounded-xl overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setOpenRoles((prev) => ({
                          ...prev,
                          [layerKey]: !isOpen,
                        }))
                      }
                      className="w-full px-4 py-2.5 bg-slate-100/90 hover:bg-slate-100 flex items-center justify-between text-left cursor-pointer border-b border-slate-200"
                    >
                      <div className="flex items-center gap-2">
                        {isOpen ? (
                          <ChevronDown className="w-4 h-4 text-slate-600" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-slate-600" />
                        )}
                        <span className="text-xs font-bold text-slate-900">
                          {layerLabel}
                        </span>
                        {assignedCount > 0 && (
                          <span className="px-2 py-0.5 rounded bg-sky-100 text-[#0B4499] text-[10px] font-bold">
                            {assignedCount} affecté(s)
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-500">
                        {cands.length} poste(s) candidat(s)
                      </span>
                    </button>

                    {isOpen && (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs border-collapse">
                          <thead>
                            <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                              <th className="py-1.5 px-2.5 text-left font-semibold w-44">
                                Tronçon
                              </th>
                              <th className="py-1.5 px-2.5 text-left font-semibold">
                                Poste attribué
                              </th>
                              <th className="py-1.5 px-2 text-left font-semibold w-24">
                                Forcer N°
                              </th>
                              <th className="py-1.5 px-2 text-right font-semibold w-24">
                                Long (m)
                              </th>
                              <th className="py-1.5 px-2 text-right font-semibold w-24">
                                Larg (m)
                              </th>
                              <th className="py-1.5 px-2 text-right font-semibold w-24">
                                Ép (m)
                              </th>
                              <th className="py-1.5 px-2.5 text-right font-semibold w-28">
                                Qté est.
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {tronconsEligibles.map((t, idx) => {
                              const cfg = draftMap[t.ref]?.[layerKey] || {};
                              const posteId = cfg.posteId || '';
                              const poste =
                                allPostes.find((p) => p.id === posteId) || null;
                              const detache = Boolean(cfg.detache);
                              const dims = getDims(t, layerKey, poste);
                              const { isVol, isSurf } = checkUnitType(poste?.u || '');
                              const isSciage = layerKey === 'sciage';
                              const showW =
                                !isSciage && (isVol || isSurf || !poste);
                              const showE = !isSciage && (isVol || !poste);
                              const qte = poste
                                ? computeQty(poste, dims, layerKey)
                                : 0;
                              const isBilledLine = isRowLocked(t.ref, layerKey);

                              return (
                                <tr key={t.ref} className="hover:bg-slate-50/70">
                                  <td className="py-1.5 px-2.5 align-middle">
                                    <div className="font-bold text-slate-800">
                                      {t.ref}{' '}
                                      <span className="font-mono text-[10px] text-slate-500 font-normal">
                                        ({t.milieu || 'TN'})
                                      </span>
                                    </div>
                                    <div className="text-[10px] text-slate-500 truncate max-w-[165px]">
                                      {t.de || '?'} → {t.a || '?'}
                                    </div>
                                  </td>
                                  <td className="py-1.5 px-2.5 align-middle">
                                    <div className="flex items-center gap-1.5">
                                      <select
                                        disabled={isBilledLine}
                                        value={posteId}
                                        onChange={(e) =>
                                          updatePosteCascade(
                                            idx,
                                            layerKey,
                                            e.target.value
                                          )
                                        }
                                        className="w-full min-w-[200px] px-2 py-1 text-xs rounded border border-slate-300 bg-white text-slate-800 disabled:opacity-60"
                                      >
                                        <option value="">
                                          — Ignorer / Aucun —
                                        </option>
                                        {cands.map((p) => (
                                          <option key={p.id} value={p.id}>
                                            {p.id} — {p.desc.slice(0, 66)} ({p.u})
                                          </option>
                                        ))}
                                        {posteId &&
                                          !cands.some(
                                            (c) => c.id === posteId
                                          ) && (
                                            <option value={posteId}>
                                              {posteId} —{' '}
                                              {poste?.desc.slice(0, 66) ||
                                                '(Forcé)'}
                                            </option>
                                          )}
                                      </select>
                                      {detache && idx > 0 && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            resetCascadeForRow(idx, layerKey)
                                          }
                                          title="Rattacher à la cascade"
                                          className="p-1 rounded text-amber-600 hover:bg-amber-50 cursor-pointer shrink-0"
                                        >
                                          <RotateCcw className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                      {isBilledLine && (
                                        <Lock
                                          className="w-3.5 h-3.5 text-emerald-600 shrink-0"
                                          aria-label="Ligne déjà facturée"
                                        />
                                      )}
                                    </div>
                                  </td>
                                  <td className="py-1.5 px-2 align-middle">
                                    <input
                                      type="text"
                                      disabled={isBilledLine}
                                      placeholder="N°..."
                                      value={
                                        forcePosteDrafts[`${t.ref}::${layerKey}`] !== undefined
                                          ? forcePosteDrafts[`${t.ref}::${layerKey}`]
                                          : posteId
                                      }
                                      onChange={(e) => {
                                        const k = `${t.ref}::${layerKey}`;
                                        const val = e.target.value;
                                        setForcePosteDrafts((prev) => ({ ...prev, [k]: val }));
                                      }}
                                      onBlur={(e) => {
                                        const k = `${t.ref}::${layerKey}`;
                                        const raw = e.target.value.trim();
                                        setForcePosteDrafts((prev) => {
                                          if (!(k in prev)) return prev;
                                          const copy = { ...prev };
                                          delete copy[k];
                                          return copy;
                                        });
                                        if (raw !== posteId) {
                                          updatePosteCascade(idx, layerKey, raw, true);
                                        }
                                      }}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          (e.currentTarget as HTMLInputElement).blur();
                                        }
                                      }}
                                      className="w-full px-2 py-1 text-xs font-mono rounded border border-slate-300 bg-white text-slate-800"
                                    />
                                  </td>
                                  <td className="py-1.5 px-2 align-middle">
                                    <input
                                      type="text"
                                      disabled={isBilledLine}
                                      key={`${t.ref}-${layerKey}-l-${dims.lExpr || dims.l}`}
                                      defaultValue={
                                        dims.lExpr ||
                                        String(Math.round(dims.l * 1000) / 1000)
                                      }
                                      onBlur={(e) =>
                                        updateDim(
                                          t,
                                          layerKey,
                                          'l',
                                          e.target.value,
                                          poste
                                        )
                                      }
                                      className="w-full px-2 py-1 text-xs text-right font-mono tabular-nums rounded border border-slate-300 bg-white text-slate-800"
                                    />
                                  </td>
                                  <td className="py-1.5 px-2 align-middle text-right">
                                    {showW ? (
                                      <input
                                        type="text"
                                        disabled={isBilledLine}
                                        key={`${t.ref}-${layerKey}-w-${dims.wExpr || dims.w}`}
                                        defaultValue={
                                          dims.wExpr || dims.w.toFixed(3)
                                        }
                                        onBlur={(e) =>
                                          updateDim(
                                            t,
                                            layerKey,
                                            'w',
                                            e.target.value,
                                            poste
                                          )
                                        }
                                        className="w-full px-2 py-1 text-xs text-right font-mono tabular-nums rounded border border-slate-300 bg-white text-slate-800"
                                      />
                                    ) : (
                                      <span className="text-slate-400">—</span>
                                    )}
                                  </td>
                                  <td className="py-1.5 px-2 align-middle text-right">
                                    {showE ? (
                                      <input
                                        type="text"
                                        disabled={isBilledLine}
                                        key={`${t.ref}-${layerKey}-e-${dims.eExpr || dims.e}`}
                                        defaultValue={
                                          dims.eExpr || dims.e.toFixed(3)
                                        }
                                        onBlur={(e) =>
                                          updateDim(
                                            t,
                                            layerKey,
                                            'e',
                                            e.target.value,
                                            poste
                                          )
                                        }
                                        className="w-full px-2 py-1 text-xs text-right font-mono tabular-nums rounded border border-slate-300 bg-white text-slate-800"
                                      />
                                    ) : (
                                      <span className="text-slate-400">—</span>
                                    )}
                                  </td>
                                  <td className="py-1.5 px-2.5 align-middle text-right font-mono tabular-nums font-bold text-[#0B4499]">
                                    {poste ? `${fmtFr(qte, 3)} ${poste.u}` : '—'}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Section Postes supplémentaires indépendants par tronçon */}
              <div className="border border-slate-200 rounded-xl p-3.5 space-y-2.5">
                <div className="text-xs font-bold text-slate-800">
                  Postes supplémentaires indépendants par tronçon (sans cascade)
                </div>
                <div className="space-y-2">
                  {tronconsEligibles.map((t) => {
                    const extras = extrasMap[t.ref] || [];
                    return (
                      <div
                        key={t.ref}
                        className="border border-slate-200 rounded-lg p-2.5 bg-slate-50/70 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-700">
                            {t.ref} — {t.de || '?'} → {t.a || '?'} ({t.milieu || 'TN'})
                          </span>
                          <button
                            type="button"
                            onClick={() => addExtra(t)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer"
                          >
                            <Plus className="w-3 h-3" /> Lier un poste supplémentaire à ce tronçon
                          </button>
                        </div>
                        {extras.map((ex) => {
                          const p =
                            allPostes.find((pp) => pp.id === ex.posteId) || null;
                          const lVal = ex.l ?? t.long ?? 0;
                          const wVal = ex.w ?? calcTronconMetrics(t).Wt;
                          const eVal = ex.e ?? 0.2;
                          const qte = p
                            ? computeQty(p, { l: lVal, w: wVal, e: eVal })
                            : 0;
                          return (
                            <div
                              key={ex.id}
                              className="grid grid-cols-12 gap-2 items-center pt-1"
                            >
                              <select
                                value={ex.posteId || ''}
                                onChange={(e) =>
                                  updateExtra(t.ref, ex.id, {
                                    posteId: e.target.value,
                                  })
                                }
                                className="col-span-5 px-2 py-1 text-xs rounded border border-slate-300 bg-white text-slate-800"
                              >
                                <option value="">— Choisir un poste —</option>
                                {allPostes.map((pp) => (
                                  <option key={pp.id} value={pp.id}>
                                    {pp.id} — {pp.desc.slice(0, 55)} ({pp.u})
                                  </option>
                                ))}
                              </select>
                              <input
                                type="text"
                                placeholder="L (m)"
                                defaultValue={ex.lExpr || String(lVal)}
                                onBlur={(e) => {
                                  const val = evalMathExpr(e.target.value);
                                  if (val !== null) {
                                    updateExtra(t.ref, ex.id, {
                                      l: Math.max(0, val),
                                      lExpr: e.target.value,
                                    });
                                  }
                                }}
                                className="col-span-2 px-2 py-1 text-xs text-right font-mono rounded border border-slate-300 bg-white"
                              />
                              <input
                                type="text"
                                placeholder="l (m)"
                                defaultValue={ex.wExpr || String(wVal)}
                                onBlur={(e) => {
                                  const val = evalMathExpr(e.target.value);
                                  if (val !== null) {
                                    updateExtra(t.ref, ex.id, {
                                      w: Math.max(0, val),
                                      wExpr: e.target.value,
                                    });
                                  }
                                }}
                                className="col-span-2 px-2 py-1 text-xs text-right font-mono rounded border border-slate-300 bg-white"
                              />
                              <input
                                type="text"
                                placeholder="ép (m)"
                                defaultValue={ex.eExpr || String(eVal)}
                                onBlur={(e) => {
                                  const val = evalMathExpr(e.target.value);
                                  if (val !== null) {
                                    updateExtra(t.ref, ex.id, {
                                      e: Math.max(0, val),
                                      eExpr: e.target.value,
                                    });
                                  }
                                }}
                                className="col-span-1 px-2 py-1 text-xs text-right font-mono rounded border border-slate-300 bg-white"
                              />
                              <div className="col-span-1 text-right text-xs font-mono tabular-nums font-bold text-[#0B4499]">
                                {p ? fmtFr(qte, 3) : '—'}
                              </div>
                              <div className="col-span-1 text-right">
                                <button
                                  type="button"
                                  onClick={() => removeExtra(t.ref, ex.id)}
                                  className="p-1 rounded text-rose-600 hover:bg-rose-50 cursor-pointer"
                                  title="Supprimer ce poste supplémentaire"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 px-5 py-3 border-t border-slate-200 bg-slate-50">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={() => {
              const active = document.activeElement as HTMLElement | null;
              if (active && typeof active.blur === 'function') {
                active.blur();
              }
              window.setTimeout(() => {
                onSaveConfig(kind, draftMapRef.current, extrasMapRef.current);
                onClose();
              }, 0);
            }}
            className="px-4 py-2 text-xs font-bold rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white cursor-pointer"
          >
            ✔ Valider et générer les lignes
          </button>
        </div>
      </div>
    </div>
  );
};
