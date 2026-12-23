import { PcCarnetState, PcTroncon } from '../types';

export type CheckCvCriterionKey =
  | 'etancheite'
  | 'ressarge'
  | 'joint'
  | 'cunette'
  | 'libre'
  | 'trapillon'
  | 'echelles'
  | 'crosses';

export type CheckCvValue = '' | 'ok' | 'nok';

export type CheckCvChecks = Record<CheckCvCriterionKey, CheckCvValue>;

export interface CheckCvCriterionDef {
  key: CheckCvCriterionKey;
  label: string;
  pdfLines: string[];
  okLabel: string;
  nokLabel: string;
}

export const CHECK_CV_CRITERIA: CheckCvCriterionDef[] = [
  { key: 'etancheite', label: 'Etanchéité', pdfLines: ['Etanchéité'], okLabel: 'Ok', nokLabel: 'Not Ok' },
  { key: 'ressarge', label: 'Ressarge', pdfLines: ['Ressarge'], okLabel: 'Ok', nokLabel: 'Not Ok' },
  { key: 'joint', label: 'Joint mortier / taque', pdfLines: ['Joint mortier/', 'taque'], okLabel: 'Ok', nokLabel: 'Not Ok' },
  { key: 'cunette', label: 'Cunette', pdfLines: ['Cunette'], okLabel: 'Ok', nokLabel: 'Not Ok' },
  { key: 'libre', label: 'libre', pdfLines: ['libre'], okLabel: 'OK', nokLabel: 'A nettoyer' },
  { key: 'trapillon', label: 'Trapillon', pdfLines: ['Trapillon'], okLabel: 'OK', nokLabel: 'Not Ok' },
  { key: 'echelles', label: 'Echelles', pdfLines: ['Echelles'], okLabel: 'OK', nokLabel: 'Not Ok' },
  { key: 'crosses', label: 'Crosses', pdfLines: ['Crosses'], okLabel: 'OK', nokLabel: 'Not Ok' },
];

export interface CheckCvRow {
  id: string;
  projectId: string;
  key: string;
  label: string;
  source: 'auto' | 'manual' | 'orphan';
  sortOrder: number;
  checks: CheckCvChecks;
  remarque: string;
  isPersisted: boolean;
}

export function emptyCheckCvChecks(): CheckCvChecks {
  return {
    etancheite: '',
    ressarge: '',
    joint: '',
    cunette: '',
    libre: '',
    trapillon: '',
    echelles: '',
    crosses: '',
  };
}

export function normalizeCvLabel(raw: string): string {
  return (raw || '').replace(/\s+/g, ' ').trim();
}

export function normalizeCvKeyToken(raw: string): string {
  return normalizeCvLabel(raw)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

/**
 * Détecte si un repère de tranchée correspond à une chambre de visite (CV)
 * ou un déversoir d'orage (DO), en évitant les faux positifs (ex: "Donnée", "Conduite", "Domicile").
 */
export function isCvOrDoLabel(raw: string): boolean {
  const s = normalizeCvLabel(raw);
  if (!s) return false;
  // Matches: "CV 0", "CV2", "CV16a", "CVJ 31", "CV DO 32", "DO Lat 1", "DO or 7",
  // "DO orr 15", "CV conexion apres CV 14", "CV aveugle 21a", "CV-4", etc.
  return /(?:^|[\s\-_/.,;:()])(cvj?|do)(?=$|[\s\-_/.,;:()0-9]|[a-z](?=$|[\s\-_/.,;:()0-9]))/i.test(s);
}

function stableShortHash(str: string): string {
  let h1 = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h1 ^= str.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
  }
  return (h1 >>> 0).toString(36);
}

export function makeCheckCvDocId(projectId: string, key: string): string {
  const safeProj = projectId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 40) || 'proj';
  const safeKey = normalizeCvKeyToken(key).slice(0, 48) || 'cv';
  const hash = stableShortHash(`${projectId}::${key}`);
  return `ccv-${safeProj}-${safeKey}-${hash}`.slice(0, 120);
}

export function parseCheckCvChecks(rawJson: string | undefined): CheckCvChecks {
  const out = emptyCheckCvChecks();
  if (!rawJson) return out;
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return out;
    for (const c of CHECK_CV_CRITERIA) {
      const v = parsed[c.key];
      if (v === 'ok' || v === 'nok') out[c.key] = v;
    }
  } catch {
    // ignore malformed json
  }
  return out;
}

export function serializeCheckCvChecks(checks: CheckCvChecks): string {
  const compact: Record<string, 'ok' | 'nok'> = {};
  for (const c of CHECK_CV_CRITERIA) {
    if (checks[c.key] === 'ok' || checks[c.key] === 'nok') {
      compact[c.key] = checks[c.key] as 'ok' | 'nok';
    }
  }
  return JSON.stringify(compact);
}

export function getCheckCvRowStatus(row: CheckCvRow): 'empty' | 'ok' | 'nok' {
  let hasOk = false;
  let hasNok = false;
  for (const c of CHECK_CV_CRITERIA) {
    if (row.checks[c.key] === 'nok') hasNok = true;
    else if (row.checks[c.key] === 'ok') hasOk = true;
  }
  if (hasNok) return 'nok';
  if (hasOk) return 'ok';
  return 'empty';
}

export function hasAnyCheckCvData(row: CheckCvRow): boolean {
  if (row.remarque.trim().length > 0) return true;
  return CHECK_CV_CRITERIA.some((c) => row.checks[c.key] === 'ok' || row.checks[c.key] === 'nok');
}

export function extractCheckCvLabelsFromTroncons(troncons: PcTroncon[]): string[] {
  const sorted = [...troncons].sort(
    (a, b) => (a.ordreEncodage || 0) - (b.ordreEncodage || 0) || a.ref.localeCompare(b.ref, 'fr', { numeric: true })
  );
  const seen = new Set<string>();
  const labels: string[] = [];
  const push = (raw: string | undefined) => {
    const clean = normalizeCvLabel(raw || '');
    if (!clean || !isCvOrDoLabel(clean)) return;
    const token = normalizeCvKeyToken(clean);
    if (!token || seen.has(token)) return;
    seen.add(token);
    labels.push(clean);
  };
  for (const t of sorted) {
    push(t.de);
    push(t.a);
  }
  return labels;
}

export function mergeCheckCvRows(
  projectId: string,
  troncons: PcTroncon[],
  carnetStates: PcCarnetState[]
): CheckCvRow[] {
  const projTroncons = troncons.filter((t) => t.projectId === projectId);
  const autoLabels = extractCheckCvLabelsFromTroncons(projTroncons);

  const savedByKey = new Map<string, PcCarnetState>();
  for (const s of carnetStates) {
    if (s.projectId !== projectId || s.stateType !== 'check_cv') continue;
    savedByKey.set(s.key, s);
  }

  const usedKeys = new Set<string>();
  const rows: CheckCvRow[] = [];

  autoLabels.forEach((label, idx) => {
    const token = normalizeCvKeyToken(label);
    const key = `auto::${token}`.slice(0, 140);
    usedKeys.add(key);
    const saved = savedByKey.get(key);
    const sortVal =
      saved && typeof saved.sortOrder === 'number' && Number.isFinite(saved.sortOrder)
        ? saved.sortOrder
        : idx;
    rows.push({
      id: saved?.id || makeCheckCvDocId(projectId, key),
      projectId,
      key,
      label: saved?.libelle || label,
      source: 'auto',
      sortOrder: sortVal,
      checks: parseCheckCvChecks(saved?.textValue),
      remarque: saved?.annotation || '',
      isPersisted: Boolean(saved),
    });
  });

  // Ajoute les lignes manuelles puis les éventuelles lignes enregistrées dont le tronçon a été renommé/supprimé
  const extras = Array.from(savedByKey.values()).filter((s) => !usedKeys.has(s.key));
  extras.forEach((s, idx) => {
    const sortVal =
      typeof s.sortOrder === 'number' && Number.isFinite(s.sortOrder)
        ? s.sortOrder
        : autoLabels.length + idx;
    rows.push({
      id: s.id,
      projectId,
      key: s.key,
      label: s.libelle || s.key.replace(/^(auto|manual)::/, ''),
      source: s.coche ? 'manual' : 'orphan',
      sortOrder: sortVal,
      checks: parseCheckCvChecks(s.textValue),
      remarque: s.annotation || '',
      isPersisted: true,
    });
  });

  // Respecte exactement sortOrder (par défaut : ordre d'encodage des tranchées puis ajouts manuels)
  rows.sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    if (a.source === 'auto' && b.source !== 'auto') return -1;
    if (a.source !== 'auto' && b.source === 'auto') return 1;
    return a.label.localeCompare(b.label, 'fr', { numeric: true });
  });

  return rows;
}

export function buildAutoOrderIndexMap(
  projectId: string,
  troncons: PcTroncon[]
): Map<string, number> {
  const autoLabels = extractCheckCvLabelsFromTroncons(
    troncons.filter((t) => t.projectId === projectId)
  );
  const map = new Map<string, number>();
  autoLabels.forEach((label, idx) => {
    map.set(`auto::${normalizeCvKeyToken(label)}`.slice(0, 140), idx);
  });
  return map;
}

export function buildCheckCvCarnetState(row: CheckCvRow): PcCarnetState {
  return {
    id: row.id || makeCheckCvDocId(row.projectId, row.key),
    projectId: row.projectId,
    stateType: 'check_cv',
    key: row.key.slice(0, 140),
    posteId: '',
    libelle: row.label.slice(0, 300),
    unite: '',
    formuleTxt: '',
    quantite: 0,
    qteSnapshot: 0,
    valNum: 0,
    valNum2: 0,
    porteeA: '',
    coche: row.source === 'manual',
    deverrouille: false,
    ignored: false,
    posteIdSnapshot: '',
    annotation: row.remarque.slice(0, 500),
    formuleSupplement: '',
    textValue: serializeCheckCvChecks(row.checks),
    layerKey: '',
    lExpr: '',
    wExpr: '',
    eExpr: '',
    l: 0,
    w: 0,
    e: 0,
    sortOrder: Math.max(0, Math.round(row.sortOrder || 0)),
  };
}
