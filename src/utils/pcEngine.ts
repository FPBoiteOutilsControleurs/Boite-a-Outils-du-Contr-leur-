import * as XLSX from 'xlsx';
import {
  PcBudgetLine,
  PcCarnetState,
  PcDelayEvent,
  PcDelayUnit,
  PcDossierMeta,
  PcEaStatement,
  PcTroncon,
  Project,
} from '../types';
import {
  getWalloonHolidaysForYear,
  isWalloonHolidayDate,
  toLocalIsoDate,
} from './walloonHolidays';

export const LIT_DE_POSE_H = 0.15;
export const RECOUVREMENT_H = 0.2;

export const TYPES_TERRES_D9000 = [
  'Type I',
  'Type II',
  'Type III',
  'Type IV',
  'Type V',
] as const;

export const MOIS_FR = [
  'Janvier',
  'Février',
  'Mars',
  'Avril',
  'Mai',
  'Juin',
  'Juillet',
  'Août',
  'Septembre',
  'Octobre',
  'Novembre',
  'Décembre',
] as const;

export const VOIRIE_LAYERS = [
  ['sousfond', 'Sous-fondation'],
  ['fondvoirie', 'Fondation'],
  ['souscouche', 'Sous-couche'],
  ['coucheroul', 'Couche de roulement'],
] as const;

export const DEMOLITION_LAYERS = [
  ['demolFondation', 'Démolition fondation'],
  ['demolSousFondation', 'Démolition sous-fondation'],
  ['sciage', 'Sciage de revêtement'],
  ['fraisage', 'Fraisage de revêtement'],
  ['demolRevetement', 'Démolition de revêtement'],
] as const;

export interface PcPosteItem {
  id: string;
  ref?: string;
  code?: string;
  remarques?: string;
  desc: string;
  u: string;
  qte: number;
  pu: number;
  type?: string;
}

export interface PcSupZone {
  l: number;
  p: number;
}

export interface PcCvDimensions {
  dint: number;
  h: number;
}

export interface PcTronconV2 {
  ref: string;
  ordreEncodage: number;
  de: string;
  a: string;
  long: number;
  p_amo: number;
  p_ava: number;
  sf: number;
  fond: number;
  rev: number;
  epExist: number;
  natureTuyau: string;
  dn: number;
  diamExt: number;
  milieu: string;
  remblaiType: string;
  chauxPourcent: number;
  d9000Type: string;
  fait: boolean;
  lt_force: number | null;
  insp_porter: boolean;
  insp_qte: number | null;
  cet_porter: boolean;
  cet_qte: number | null;
  cet_porteeA?: string;
  rocheux: PcSupZone | null;
  compact: PcSupZone | null;
  remplacement: PcSupZone | null;
  blindage: PcSupZone | null;
  avecEnrobage: boolean;
  cvAmo: PcCvDimensions;
  cvAva: PcCvDimensions;
}

export interface PcLayerExtra {
  id: string;
  posteId?: string | null;
  l?: number;
  w?: number;
  e?: number;
  lExpr?: string;
  wExpr?: string;
  eExpr?: string;
  qte?: number;
}

export interface PcLayerConfig {
  posteId?: string | null;
  detache?: boolean;
  l?: number;
  w?: number;
  e?: number;
  lExpr?: string;
  wExpr?: string;
  eExpr?: string;
  qte?: number;
}

export interface PcCarnetManualLine {
  id: string;
  posteId: string;
  libelle: string;
  unite: string;
  quantite: number;
  detailFormule: string;
  porteeA?: string | null;
}

export interface PcCarnetStatut {
  porteeA: string | null;
  coche: boolean;
  deverrouille?: boolean;
  qteSnapshot?: number;
  posteIdSnapshot?: string | null;
  annotation?: string;
  formuleSupplement?: string;
}

export interface PcCarnetOverride {
  posteId?: string | null;
  quantite?: number | null;
  annotation?: string;
  formuleSupplement?: string;
  _ignore?: boolean;
}

export interface PcEaDetailPoste {
  posteId: string;
  posteLabel?: string;
  qte: number;
  qteOrigine?: number;
  pu?: number;
  montant: number;
}

export interface PcEaHistoriqueItem {
  id?: string;
  indice: string;
  numero: number;
  date: string;
  montant: number;
  statut: 'valide' | 'en_cours';
  remarque?: string;
  detailParPoste: PcEaDetailPoste[];
}

export interface PcDelaiCompl {
  valeur: number;
  duree?: number;
  unite: PcDelayUnit;
  motif?: string;
  libelle?: string;
}

export interface PcDelaiArret {
  dateDebut: string;
  dateReprise?: string;
  motif?: string;
}

export interface PcDelaisV2 {
  os: string;
  base: number;
  unite: PcDelayUnit;
  finCalendrier: string;
  joursMarques: Record<string, string>;
  delaisCompl: PcDelaiCompl[];
  arrets: PcDelaiArret[];
  mesDuree: number;
  mesUnite: PcDelayUnit;
  dateMes: string;
  observationsOverrides: Record<string, string>;
}

export interface PcProjectV2 {
  nomProjet: string;
  pseudo?: string;
  infosAdministratives: {
    intitule: string;
    mo: string;
    auteur: string;
    entrepreneur: string;
    marche: string;
    lieu: string;
    controleur: string;
    entrepriseAdresse?: string;
    adresseChantier?: string;
    horaireDebut?: string;
    horaireFin?: string;
    notes?: string;
  };
  marche3P: PcPosteItem[];
  avenants: PcPosteItem[];
  tronconsEgout: PcTronconV2[];
  compteurTroncons: number;
  ordreTroncons: number;
  carnetMesurage: {
    lignesManuelles: PcCarnetManualLine[];
    statutsLignes: Record<string, PcCarnetStatut>;
    overrides: Record<string, PcCarnetOverride>;
    cvAutoGeneres: string[];
  };
  historiqueEA: PcEaHistoriqueItem[];
  delais: PcDelaisV2;
  configVoirie: {
    parTroncon: Record<string, Record<string, PcLayerConfig>>;
    extras?: Record<string, PcLayerExtra[]>;
  };
  configDemolition: {
    parTroncon: Record<string, Record<string, PcLayerConfig>>;
    extras?: Record<string, PcLayerExtra[]>;
  };
  justificationsCumul: Record<string, string>;
}

export interface PcCarnetRow {
  cle: string;
  posteAuto: PcPosteItem | null;
  posteEff: PcPosteItem | null;
  posteId: string | null;
  posteForceManuellement: boolean;
  unite: string;
  libPrestation: string;
  formuleTxt: string;
  libTroncon: string;
  ordreTroncon: number;
  qCalc: number;
  qEff: number;
  qForce: boolean;
  porteeA: string | null;
  coche: boolean;
  deverrouille: boolean;
  isManuelle: boolean;
  manuelleId?: string;
  annotation: string;
  formuleSupplement: string;
  isUpdatedAfterEA?: boolean;
  isCorrection?: boolean;
  diffCorrection?: number;
  cetType?: string;
  isCetOpen?: boolean;
}

export interface PcTronconMetrics {
  Wt: number;
  isForce: boolean;
  Hm: number;
  nbCvDo: number;
  dedAmo: number;
  dedAva: number;
  longPose: number;
  dM: number;
  v_fouille: number;
  v_enrob_rect: number;
  H_enrob: number;
  H_remb: number;
  v_remblai: number;
  qtChaux: number;
  v_fond: number;
  v_cv: number;
  v_cv_amo: number;
  v_cv_ava: number;
  isRemblaiApport: boolean;
  v_exced: number;
  v_roch: number;
  v_comp: number;
  v_remp: number;
  v_d9000: number;
  v_sousfond: number;
  v_fondVoirie: number;
  v_souscouche: number;
  v_coucheRoul: number;
  epProj: number;
  epExist: number;
  diffCoffre: number;
}

export interface PcDelayRow {
  y: number;
  m: number;
  nbJ: number;
  nSam: number;
  nDim: number;
  nFer: number;
  nCon: number;
  nInt: number;
  ded: number;
  emp: number;
  nMes: number;
  mesEmp: number;
  intDetail: string;
  eaLabel: string;
}

export interface PcDelayComputation {
  dl: PcDelaisV2;
  os: Date | null;
  today: Date;
  dateMes: Date | null;
  finAff: Date;
  groupes: { JO: number; JC: number };
  consumed: { JO: number; JC: number };
  executionRestant: { JO: number; JC: number };
  executionDepasse: { JO: number; JC: number };
  consumedExec: number;
  totalExec: number;
  mesDuree: number;
  mesUnite: PcDelayUnit;
  mesConsumed: number;
  mesRestant: number;
  mes: { JO: number; JC: number };
  rows: PcDelayRow[];
  estEnArret: (d: Date) => boolean;
  eligible: (d: Date, unit: PcDelayUnit) => boolean;
  jm: Record<string, string>;
}

export interface PcCumulRow {
  p: PcPosteItem;
  mBudget: number;
  qAvant: number;
  qEA: number;
  mEA: number;
  qCumul: number;
  mReel: number;
  solde: number;
  pct: number;
  ecart: number;
}

export function fmtFr(val: number, decimals = 2): string {
  if (!Number.isFinite(val)) return '0,00';
  const factor = Math.pow(10, decimals);
  return (Math.round(val * factor) / factor).toLocaleString('fr-FR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function calcMt(qte: number, pu: number): number {
  const n = (qte || 0) * (pu || 0);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

export function normSearch(s: string): string {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function evalMathExpr(raw: unknown): number | null {
  if (raw == null) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  let expr = String(raw).trim();
  if (!expr) return null;
  if (expr.startsWith('=')) expr = expr.slice(1).trim();
  expr = expr.replace(/,/g, '.').replace(/\s+/g, '');
  if (!expr || !/^[0-9+\-*/().]+$/.test(expr)) return null;

  let pos = 0;
  const peek = () => expr[pos];
  const next = () => expr[pos++];

  const parseAddSub = (): number => {
    let val = parseMulDiv();
    while (pos < expr.length && (peek() === '+' || peek() === '-')) {
      const op = next();
      const right = parseMulDiv();
      val = op === '+' ? val + right : val - right;
    }
    return val;
  };

  const parseMulDiv = (): number => {
    let val = parseAtom();
    while (pos < expr.length && (peek() === '*' || peek() === '/')) {
      const op = next();
      const right = parseAtom();
      if (op === '/') {
        if (right === 0) return NaN;
        val /= right;
      } else {
        val *= right;
      }
    }
    return val;
  };

  const parseAtom = (): number => {
    if (peek() === '+') {
      next();
      return parseAtom();
    }
    if (peek() === '-') {
      next();
      return -parseAtom();
    }
    if (peek() === '(') {
      next();
      const inside = parseAddSub();
      if (peek() === ')') {
        next();
        return inside;
      }
      return NaN;
    }
    const start = pos;
    let dots = 0;
    while (pos < expr.length && ((peek() >= '0' && peek() <= '9') || peek() === '.')) {
      if (peek() === '.') dots += 1;
      if (dots > 1) return NaN;
      pos += 1;
    }
    if (start === pos) return NaN;
    return parseFloat(expr.slice(start, pos));
  };

  const result = parseAddSub();
  return pos !== expr.length || !Number.isFinite(result) ? null : result;
}

export function getAllPostes(data: PcProjectV2): PcPosteItem[] {
  return [...(data.marche3P || []), ...(data.avenants || [])];
}

export function calcTotalBudget3P(data: PcProjectV2): number {
  return Math.round(
    (data.marche3P || []).reduce((acc, p) => acc + calcMt(p.qte, p.pu), 0) * 100
  ) / 100;
}

export function calcTotalAvenants(data: PcProjectV2): number {
  return Math.round(
    (data.avenants || []).reduce((acc, p) => acc + calcMt(p.qte, p.pu), 0) * 100
  ) / 100;
}

export function isCvOrDo(nodeName: string): boolean {
  return Boolean(nodeName && /^(cv|do)/i.test(String(nodeName).trim()));
}

export function isCvNode(nodeName: string): boolean {
  return Boolean(nodeName && /^cv/i.test(String(nodeName).trim()));
}

export function normNodeId(nodeName: string): string {
  return String(nodeName || '').toUpperCase().replace(/\s+/g, '');
}

export function calcLtAuto(dn: number, diamExt: number): number {
  const deM = (diamExt || dn || 0) / 1000;
  if (!dn) return 0.7;
  if (dn <= 225) return Math.max(0.7, deM + 0.4 + 0.3);
  if (dn <= 350) return Math.max(0.7, deM + 0.5 + 0.3);
  if (dn <= 700) return Math.max(0.7, deM + 0.7 + 0.3);
  return Math.max(0.7, deM + 0.85 + 0.3);
}

export function getLtEffective(t: PcTronconV2): { v: number; f: boolean } {
  return t.lt_force && t.lt_force > 0
    ? { v: t.lt_force, f: true }
    : { v: calcLtAuto(t.dn, t.diamExt), f: false };
}

export function calcTronconMetrics(t?: PcTronconV2): PcTronconMetrics {
  if (!t) {
    return {
      Wt: 0,
      isForce: false,
      Hm: 0,
      nbCvDo: 0,
      dedAmo: 0,
      dedAva: 0,
      longPose: 0,
      dM: 0,
      v_fouille: 0,
      v_enrob_rect: 0,
      H_enrob: 0,
      H_remb: 0,
      v_remblai: 0,
      qtChaux: 0,
      v_fond: 0,
      v_cv: 0,
      v_cv_amo: 0,
      v_cv_ava: 0,
      isRemblaiApport: false,
      v_exced: 0,
      v_roch: 0,
      v_comp: 0,
      v_remp: 0,
      v_d9000: 0,
      v_sousfond: 0,
      v_fondVoirie: 0,
      v_souscouche: 0,
      v_coucheRoul: 0,
      epProj: 0,
      epExist: 0,
      diffCoffre: 0,
    };
  }

  const L = !t.long || Number.isNaN(t.long) ? 0 : t.long;
  const pAmo = !t.p_amo || Number.isNaN(t.p_amo) ? 0 : t.p_amo;
  const pAva = !t.p_ava || Number.isNaN(t.p_ava) ? 0 : t.p_ava;
  const dn = !t.dn || Number.isNaN(t.dn) ? 0 : t.dn;
  const diamExt = !t.diamExt || Number.isNaN(t.diamExt) ? 0 : t.diamExt;
  const Hm = (pAmo + pAva) / 2;
  const lt = getLtEffective(t);
  const Wt = lt.v;

  const normalizeCvDintM = (val: number | undefined): number => {
    const n = Number(val) || 0;
    return n > 20 ? n / 1000 : n;
  };
  const cvAmoDintM = normalizeCvDintM(t.cvAmo?.dint);
  const cvAvaDintM = normalizeCvDintM(t.cvAva?.dint);
  const dedAmo = isCvOrDo(t.de) && cvAmoDintM > 0 ? cvAmoDintM / 2 : 0;
  const dedAva = isCvOrDo(t.a) && cvAvaDintM > 0 ? cvAvaDintM / 2 : 0;
  const nbCvDo = (dedAmo > 0 ? 1 : 0) + (dedAva > 0 ? 1 : 0);
  const longPose = Math.max(0, L - dedAmo - dedAva);
  const dM = (diamExt || dn || 0) / 1000;

  const v_fouille = L * Wt * Hm;
  const H_enrob = dM + LIT_DE_POSE_H + RECOUVREMENT_H;
  const v_enrob_rect = H_enrob * Wt * longPose;

  const calcHalfCv = (cv: PcCvDimensions | undefined, label: string) => {
    const dintM = normalizeCvDintM(cv?.dint);
    if (!isCvOrDo(label) || !dintM || !cv?.h) return 0;
    const rad = dintM / 2;
    return Math.PI * rad * rad * cv.h * 0.5;
  };
  const v_cv_amo = calcHalfCv(t.cvAmo, t.de);
  const v_cv_ava = calcHalfCv(t.cvAva, t.a);
  const v_cv = v_cv_amo + v_cv_ava;

  const epExist = t.epExist || 0;
  const epProj = (t.sf || 0) + (t.fond || 0) + (t.rev || 0);
  const diffCoffre = (epProj - epExist) * L * Wt;

  const H_remb = Math.max(0, Hm - epProj - (dn + (diamExt - dn) / 2 + 200) / 1000);
  const rembNorm = (t.remblaiType || '').toLowerCase();
  const isTn = rembNorm.includes('terrain naturel') || rembNorm === 'tn';
  const v_remblai = isTn ? 0 : H_remb * Wt * L;
  const qtChaux =
    rembNorm.includes('chaul') && t.chauxPourcent > 0
      ? v_remblai * 1.8 * (t.chauxPourcent / 100)
      : 0;

  const v_fond = ((t.sf || 0) + (t.fond || 0)) * Wt * L;
  const isRemblaiApport =
    !isTn &&
    (rembNorm.includes('apport') ||
      rembNorm.includes('béton') ||
      rembNorm.includes('beton') ||
      rembNorm.includes('sable') ||
      rembNorm.includes('empierrement'));

  const v_exced = Math.max(
    0,
    v_enrob_rect + v_cv + (isRemblaiApport ? v_remblai : 0) + diffCoffre
  );
  const v_roch = t.rocheux ? t.rocheux.l * Wt * t.rocheux.p : 0;
  const v_comp = t.compact ? t.compact.l * Wt * t.compact.p : 0;
  const v_remp = t.remplacement ? t.remplacement.l * Wt * t.remplacement.p : 0;

  const milieuRaw = (t.milieu || '').toUpperCase();
  const milieu =
    milieuRaw === 'VE' || milieuRaw.includes('ENROB') || milieuRaw.includes('HYDRO')
      ? 'VE'
      : milieuRaw === 'VC' || milieuRaw.includes('VOIRIE') || milieuRaw.includes('EMPIERR')
      ? 'VC'
      : 'TN';
  let v_sousfond = 0;
  let v_fondVoirie = 0;
  let v_souscouche = 0;
  let v_coucheRoul = 0;
  if (milieu === 'VC') {
    v_sousfond = Wt * L;
    v_fondVoirie = v_sousfond;
    v_souscouche = (Wt + 0.4) * L;
    v_coucheRoul = v_souscouche;
  } else if (milieu === 'VE') {
    v_sousfond = Wt * L;
    v_fondVoirie = (Wt + 0.4) * L;
    v_souscouche = (Wt + 0.8) * L;
    v_coucheRoul = v_souscouche;
  }

  const v_d9000 = v_exced + v_remp;

  return {
    Wt,
    isForce: lt.f,
    Hm,
    nbCvDo,
    dedAmo,
    dedAva,
    longPose,
    dM,
    v_fouille,
    v_enrob_rect,
    H_enrob,
    H_remb,
    v_remblai,
    qtChaux,
    v_fond,
    v_cv,
    v_cv_amo,
    v_cv_ava,
    isRemblaiApport,
    v_exced,
    v_roch,
    v_comp,
    v_remp,
    v_d9000,
    v_sousfond,
    v_fondVoirie,
    v_souscouche,
    v_coucheRoul,
    epProj,
    epExist,
    diffCoffre,
  };
}

export function matchPosteTerrassement(
  data: PcProjectV2,
  milieu: string,
  tranchePmr: string,
  dn: number
): PcPosteItem | null {
  if (!data.marche3P.length) return null;
  let bMin: number | null = null;
  let bMax: number | null = null;
  if (tranchePmr && tranchePmr.includes('-')) {
    const parts = tranchePmr.split('-').map(parseFloat);
    bMin = parts[0];
    bMax = parts[1];
  }
  const all = getAllPostes(data);
  const isTerr = (p: PcPosteItem) => {
    const d = normSearch(p.desc);
    return (
      d.includes('terrassement') &&
      (d.includes('canalisation') || d.includes('cv') || d.includes('appareil')) &&
      (d.includes('profondeur') || d.includes('pmr')) &&
      !d.includes('divers') &&
      !d.includes('supplement') &&
      !d.includes('excedentaire')
    );
  };
  const matchDn = (p: PcPosteItem) => {
    if (!dn) return true;
    const d = normSearch(p.desc);
    const mLe = d.match(/dn\s*<=\s*(\d+)/);
    const mEq = d.match(/dn\s*=\s*(\d+)/);
    if (mEq) return parseInt(mEq[1], 10) === dn;
    return !mLe || dn <= parseInt(mLe[1], 10);
  };
  const matchPmr = (p: PcPosteItem) => {
    if (bMin === null || bMax === null) return true;
    const d = normSearch(p.desc);
    const ranges = Array.from(
      d.matchAll(/(\d+(?:[.,]\d+)?)\s*m?\s*<\s*pmr\s*<=\s*(\d+(?:[.,]\d+)?)/g)
    );
    if (ranges.length > 0) {
      const lo = parseFloat(ranges[0][1].replace(',', '.'));
      const hi = parseFloat(ranges[0][2].replace(',', '.'));
      const mid = (bMin + bMax) / 2;
      return mid > lo && mid <= hi;
    }
    const le = d.match(/pmr\s*<=\s*(\d+(?:[.,]\d+)?)/);
    if (le) {
      return (bMin + bMax) / 2 <= parseFloat(le[1].replace(',', '.'));
    }
    return false;
  };
  const byTerr = all.filter(isTerr);
  let candidates = byTerr.filter((p) => matchDn(p) && matchPmr(p));
  if (!candidates.length) candidates = byTerr.filter(matchPmr);
  if (!candidates.length) candidates = byTerr.filter(matchDn);
  if (!candidates.length) candidates = byTerr;
  if (!candidates.length) return null;
  const milRaw = (milieu || 'TN').toUpperCase();
  const mil =
    milRaw === 'VE' || milRaw.includes('ENROB') || milRaw.includes('HYDRO')
      ? 'VE'
      : milRaw === 'VC' || milRaw.includes('VOIRIE') || milRaw.includes('EMPIERR')
      ? 'VC'
      : 'TN';
  const byMil = candidates.filter((p) => {
    const d = normSearch(p.desc);
    if (mil === 'VC') return d.includes('voirie') && !d.includes('enrobe');
    if (mil === 'VE') return d.includes('enrobe') || d.includes('hydrocarbone');
    return d.includes('terrain') || d.includes('non reve') || d.includes('naturel');
  });
  return byMil[0] || candidates[0] || null;
}

const TUYAU_MATERIAUX_KEYWORDS: Record<string, string[]> = {
  bna: ['beton non arme', 'bna'],
  ba: ['beton arme'],
  b: ['beton'],
  fonte: ['fonte ductile', 'fonte grise', 'fonte', 'ductile'],
  ft: ['fonte ductile', 'fonte grise', 'fonte', 'ductile'],
  pvc: ['pvc', 'chlorure de polyvinyle'],
  pp: ['polypropylene', 'polypropy'],
  pehd: ['polyethylene', 'pehd', 'pe hd'],
  gres: ['gres'],
  gr: ['gres'],
};

export function matchPosteTuyau(
  data: PcProjectV2,
  dn: number,
  nature: string
): PcPosteItem | null {
  if (!dn) return null;
  const all = getAllPostes(data);
  const nat = normSearch(nature || '');
  const dnRegex = new RegExp(`(?:^|\\D)${dn}(?:\\D|$)`);
  const candidates = all.filter((p) => {
    const d = normSearch(p.desc);
    const isPose =
      (d.includes('canalisation') ||
        d.includes('tuyau') ||
        d.includes('conduite') ||
        d.includes('egout') ||
        d.includes('collecteur') ||
        d.includes('pose de')) &&
      !d.includes('terrassement') &&
      !d.includes('fouille') &&
      !d.includes('deblai') &&
      !d.includes('inspection') &&
      !d.includes('camera') &&
      !d.includes('autotract') &&
      !d.includes('visuel') &&
      !d.includes('raccord') &&
      !d.includes('demolition') &&
      !d.includes('drainage') &&
      !d.includes('enrobage') &&
      !d.includes('joint');
    if (!isPose) return false;
    const mDeEq = d.match(/\bde\s*=\s*(\d+)/);
    if (mDeEq) return parseInt(mDeEq[1], 10) === dn;
    const mDnEq = d.match(/\bdn\s*=\s*(\d+)/);
    if (mDnEq) return parseInt(mDnEq[1], 10) === dn;
    const mDn = d.match(/(?:dn|ø|diam[eè]tre)\s*[:=]?\s*(\d+)/i);
    if (mDn && parseInt(mDn[1], 10) === dn) return true;
    const mDnLe = d.match(/\bdn\s*<=\s*(\d+)/);
    if (mDnLe && dn <= parseInt(mDnLe[1], 10)) return true;
    return dnRegex.test(d);
  });
  if (!candidates.length) return null;
  if (nat) {
    const matKeys = TUYAU_MATERIAUX_KEYWORDS[nat] || [nat];
    const withNat = candidates.find((p) => {
      const d = normSearch(p.desc);
      if (nat === 'ba' && d.includes('non arme')) return false;
      return matKeys.some((kw) => d.includes(kw));
    });
    if (withNat) return withNat;
    const looseNat = candidates.find((p) =>
      matKeys.some((kw) => normSearch(p.desc).includes(kw))
    );
    if (looseNat) return looseNat;
  }
  return candidates[0];
}

export function matchPosteEnrobage(data: PcProjectV2): PcPosteItem | null {
  return (
    getAllPostes(data).find((p) => {
      const d = normSearch(p.desc);
      return (
        d.includes('enrobage') && (d.includes('conduite') || d.includes('tuyau'))
      );
    }) || null
  );
}

export function matchPosteExced(data: PcProjectV2): PcPosteItem | null {
  const all = getAllPostes(data);
  return (
    all.find((p) => {
      const d = normSearch(p.desc);
      return (
        d.includes('supplement') &&
        d.includes('excedentaire') &&
        !d.includes('ouvrage')
      );
    }) ||
    all.find((p) => {
      const d = normSearch(p.desc);
      return (
        d.includes('deblai') &&
        d.includes('excedentaire') &&
        !d.includes('demolition') &&
        !d.includes('ouvrage')
      );
    }) ||
    null
  );
}

export function matchPosteRocheux(data: PcProjectV2): PcPosteItem | null {
  const all = getAllPostes(data);
  return (
    all.find((p) => {
      const d = normSearch(p.desc);
      return d.includes('supplement') && d.includes('rocheux') && !d.includes('ouvrage');
    }) ||
    all.find((p) => {
      const d = normSearch(p.desc);
      return (
        d.includes('rocheux') &&
        d.includes('deblai') &&
        !d.includes('ouvrage') &&
        !d.includes('demolition')
      );
    }) ||
    null
  );
}

export function matchPosteCompact(data: PcProjectV2): PcPosteItem | null {
  const all = getAllPostes(data);
  return (
    all.find((p) => {
      const d = normSearch(p.desc);
      return d.includes('supplement') && d.includes('compact') && !d.includes('ouvrage');
    }) ||
    all.find((p) => {
      const d = normSearch(p.desc);
      return (
        d.includes('compact') &&
        d.includes('deblai') &&
        !d.includes('ouvrage') &&
        !d.includes('demolition')
      );
    }) ||
    null
  );
}

export function matchPosteRemp(data: PcProjectV2): PcPosteItem | null {
  const all = getAllPostes(data);
  return (
    all.find((p) => {
      const d = normSearch(p.desc);
      return (
        d.includes('remplacement') && d.includes('sol') && d.includes('impropre')
      );
    }) ||
    all.find((p) => {
      const d = normSearch(p.desc);
      return (
        d.includes('remplacement') &&
        d.includes('sol') &&
        !d.includes('gazon') &&
        !d.includes('plant') &&
        !d.includes('retroussement')
      );
    }) ||
    null
  );
}

export function matchPosteRemblai(data: PcProjectV2, remblaiType?: string): PcPosteItem | null {
  const all = getAllPostes(data);
  const remb = normSearch(remblaiType || '');
  if (remb) {
    if (remb.includes('sable')) {
      const m =
        all.find((p) => {
          const d = normSearch(p.desc);
          return d.includes('remblai') && d.includes('sable') && d.includes('ciment');
        }) ||
        all.find((p) => {
          const d = normSearch(p.desc);
          return d.includes('remblai') && d.includes('sable');
        });
      if (m) return m;
    }
    if (remb.includes('empierrement') || remb.includes('0/32') || remb.includes('inerte')) {
      const m = all.find((p) => {
        const d = normSearch(p.desc);
        return (
          d.includes('remblai') &&
          (d.includes('empierrement') ||
            d.includes('0/32') ||
            d.includes('inerte') ||
            d.includes('concasse'))
        );
      });
      if (m) return m;
    }
    if (remb.includes('beton')) {
      const m = all.find((p) => {
        const d = normSearch(p.desc);
        return d.includes('remblai') && d.includes('beton');
      });
      if (m) return m;
    }
    if (remb.includes('apport')) {
      const m = all.find((p) => {
        const d = normSearch(p.desc);
        return d.includes('remblai') && (d.includes('apport') || d.includes('exterieur'));
      });
      if (m) return m;
    }
  }
  return (
    all.find((p) => {
      const d = normSearch(p.desc);
      return (
        d.includes('remblai') &&
        d.includes('special') &&
        (d.includes('fondation') || d.includes('beton'))
      );
    }) ||
    all.find((p) => {
      const d = normSearch(p.desc);
      return (
        d.includes('remblai') &&
        d.includes('supplement') &&
        !d.includes('gazon') &&
        !d.includes('plant') &&
        !d.includes('retroussement')
      );
    }) ||
    null
  );
}

export function matchPosteCet(
  data: PcProjectV2,
  d9000Type: string
): PcPosteItem | null {
  if (!d9000Type) return null;
  const all = getAllPostes(data);
  const regexMap: Record<string, RegExp[]> = {
    'type i': [/type\s+i(?!i|v)/, /usage\s+i(?!i|v)/],
    'type ii': [/type\s+ii(?!i)/, /usage\s+ii(?!i)/],
    'type iii': [/type\s+iii/, /usage\s+iii/],
    'type iv': [/type\s+iv/, /usage\s+iv/],
    'type v': [/type\s+v(?![i])/, /usage\s+v(?![i])/],
  };
  const regs = regexMap[normSearch(d9000Type)];
  const isSite = (d: string) =>
    (d.includes('site autorise') && d.includes('terres')) ||
    (d.includes('mise en site') && d.includes('terres')) ||
    (d.includes('cta') && d.includes('terres')) ||
    (d.includes('centre de traitement') && d.includes('terres'));

  if (regs) {
    const match = all.find((p) => {
      const d = normSearch(p.desc);
      if (
        !isSite(d) ||
        d.includes('pierre') ||
        d.includes('arbre') ||
        d.includes('enrobe') ||
        d.includes('beton') ||
        d.includes('metal') ||
        d.includes('maconnerie') ||
        d.includes('demolition')
      ) {
        return false;
      }
      return regs.some((r) => r.test(d));
    });
    if (match) return match;
  }
  return (
    all.find((p) => {
      const d = normSearch(p.desc);
      return (
        isSite(d) &&
        !d.includes('pierre') &&
        !d.includes('arbre') &&
        !d.includes('enrobe') &&
        !d.includes('beton') &&
        !d.includes('metal') &&
        !d.includes('maconnerie')
      );
    }) || null
  );
}

export function matchPosteGestionTerres(data: PcProjectV2): PcPosteItem | null {
  return (
    getAllPostes(data).find((p) => {
      const d = normSearch(p.desc);
      return (
        (d.includes('gestion') && d.includes('terres')) ||
        (d.includes('stockage') && d.includes('terres')) ||
        (d.includes('gestion') && (d.includes('excavee') || d.includes('excave')))
      );
    }) || null
  );
}

export function matchPosteCriblage(data: PcProjectV2): PcPosteItem | null {
  return (
    getAllPostes(data).find((p) => {
      const d = normSearch(p.desc);
      return d.includes('criblage') && d.includes('terres');
    }) || null
  );
}

export function matchPosteInspection(data: PcProjectV2): PcPosteItem | null {
  return (
    getAllPostes(data).find((p) => {
      const d = normSearch(p.desc);
      return d.includes('inspection') && (d.includes('camera') || d.includes('autotract'));
    }) || null
  );
}

export function matchPosteDemolFond(data: PcProjectV2): PcPosteItem | null {
  const all = getAllPostes(data);
  return (
    all.find((p) => {
      const d = normSearch(p.desc);
      return (d.includes('fondation') || d.includes('sous-fondation')) && d.includes('evacuation');
    }) ||
    all.find((p) => {
      const d = normSearch(p.desc);
      return d.includes('demolition') && (d.includes('fondation') || d.includes('sous-fondation'));
    }) ||
    null
  );
}

export function matchPosteChaux(data: PcProjectV2): PcPosteItem | null {
  const all = getAllPostes(data);
  return (
    all.find((p) => {
      const d = normSearch(p.desc);
      return d.includes('chaux') && (d.includes('remblai') || d.includes('traitement') || d.includes('amendement'));
    }) ||
    all.find((p) => normSearch(p.desc).includes('chaux')) ||
    null
  );
}

function isDemolKeyword(d: string): boolean {
  return d.includes('demolition') || d.includes('sciage') || d.includes('fraisage');
}

export function parseThicknessFromDesc(desc: string): number {
  const m = String(desc || '').match(/E\s*=\s*(\d+(?:[.,]\d+)?)\s*cm/i);
  return m ? parseFloat(m[1].replace(',', '.')) / 100 : 0;
}

export function getVoiriePostes(data: PcProjectV2, layerKey: string): PcPosteItem[] {
  return getAllPostes(data).filter((p) => {
    const d = normSearch(p.desc);
    if (isDemolKeyword(d)) return false;
    if (layerKey === 'sousfond') {
      return d.includes('sous-fondation') || (d.includes('sous') && d.includes('fondation')) || d.includes('granulaire');
    }
    if (layerKey === 'fondvoirie') {
      return (d.includes('fondation') && !d.includes('sous')) || d.includes('empierrement') || d.includes('beton maigre');
    }
    if (layerKey === 'souscouche') {
      return d.includes('enrobe') && (d.includes('base') || d.includes('sous'));
    }
    if (layerKey === 'coucheroul') {
      return (d.includes('enrobe') && d.includes('surf')) || (d.includes('revetement') && d.includes('granulat')) || d.includes('sma');
    }
    return false;
  });
}

export function getDemolPostes(data: PcProjectV2, layerKey: string): PcPosteItem[] {
  return getAllPostes(data).filter((p) => {
    const d = normSearch(p.desc);
    if (layerKey === 'demolFondation') {
      return d.includes('demolition') && d.includes('fondation') && !d.includes('sous-fondation');
    }
    if (layerKey === 'demolSousFondation') {
      return d.includes('demolition') && (d.includes('sous-fondation') || (d.includes('sous') && d.includes('fondation')));
    }
    if (layerKey === 'sciage') return d.includes('sciage') && d.includes('revetement');
    if (layerKey === 'fraisage') return d.includes('fraisage') && d.includes('revetement');
    if (layerKey === 'demolRevetement') {
      return d.includes('demolition') && d.includes('revetement') && !d.includes('fraisage');
    }
    return false;
  });
}

export function defaultLayerWidth(
  kind: 'voirie' | 'demolition',
  layerKey: string,
  t: PcTronconV2
): number {
  const wt = calcTronconMetrics(t).Wt;
  const isVe = (t.milieu || '').toUpperCase() === 'VE';
  if (kind === 'voirie') {
    if (layerKey === 'sousfond') return wt;
    if (layerKey === 'fondvoirie') return isVe ? wt + 0.4 : wt;
    if (layerKey === 'souscouche' || layerKey === 'coucheroul') return isVe ? wt + 0.8 : wt + 0.4;
  } else {
    if (layerKey === 'demolSousFondation') return wt;
    if (layerKey === 'demolFondation') return isVe ? wt + 0.4 : wt;
    if (layerKey === 'fraisage' || layerKey === 'demolRevetement') return isVe ? wt + 0.8 : wt + 0.4;
  }
  return wt;
}

export function defaultLayerThickness(
  kind: 'voirie' | 'demolition',
  layerKey: string,
  t: PcTronconV2,
  poste: PcPosteItem | null
): number {
  if (kind === 'voirie') {
    if (layerKey === 'sousfond' && (t.sf || 0) > 0) return t.sf;
    if (layerKey === 'fondvoirie' && (t.fond || 0) > 0) return t.fond;
    if ((layerKey === 'souscouche' || layerKey === 'coucheroul') && (t.rev || 0) > 0) return t.rev;
    const fromDesc = poste ? parseThicknessFromDesc(poste.desc) : 0;
    if (fromDesc > 0) return fromDesc;
    if (layerKey === 'sousfond') return 0.3;
    if (layerKey === 'fondvoirie') return 0.2;
    if (layerKey === 'souscouche') return 0.06;
    if (layerKey === 'coucheroul') return 0.04;
  } else {
    if (layerKey === 'demolSousFondation' && (t.sf || 0) > 0) return t.sf;
    if (layerKey === 'demolFondation' && (t.fond || 0) > 0) return t.fond;
    const fromDesc = poste ? parseThicknessFromDesc(poste.desc) : 0;
    if (fromDesc > 0) return fromDesc;
    if (layerKey === 'demolSousFondation') return 0.3;
    if (layerKey === 'demolFondation' || layerKey === 'demolRevetement') return 0.2;
    if (layerKey === 'fraisage') return 0.05;
  }
  return 0.2;
}

export function checkUnitType(u: string) {
  const norm = String(u || '').toLowerCase().trim();
  const isVol = norm.includes('m³') || norm.includes('m3');
  const isSurf = !isVol && (norm.includes('m²') || norm.includes('m2'));
  const isLin = !isVol && !isSurf && (norm === 'm' || norm.includes('ml') || norm.includes('m lin'));
  return { isVol, isSurf, isLin, reconnu: isVol || isSurf || isLin };
}

export function getHeightBracket(h: number): [number, number] {
  if (h <= 1) return [0, 1];
  if (h <= 2) return [1, 2];
  if (h <= 3) return [2, 3];
  if (h <= 4) return [3, 4];
  if (h <= 5) return [4, 5];
  if (h <= 6) return [5, 6];
  return [6, 7];
}

export function extractCvHeights(data: PcProjectV2): Map<string, { nom: string; h: number }> {
  const best = new Map<string, { nom: string; h: number }>();
  const active = new Set<string>();
  (data.tronconsEgout || []).forEach((t) => {
    (
      [
        ['de', t.cvAmo],
        ['a', t.cvAva],
      ] as const
    ).forEach(([field, cv]) => {
      const label = field === 'de' ? t.de : t.a;
      if (!isCvNode(label)) return;
      const h = cv && Number.isFinite(cv.h) ? cv.h : 0;
      if (h <= 0) return;
      const key = normNodeId(label);
      const prev = best.get(key);
      if (!prev || h > prev.h) {
        best.set(key, { nom: (prev && prev.nom) || String(label).trim(), h });
      }
      if (t.fait !== false) active.add(key);
    });
  });
  const res = new Map<string, { nom: string; h: number }>();
  best.forEach((v, k) => {
    if (active.has(k)) res.set(k, v);
  });
  return res;
}

function isRegardPoste(desc: string): boolean {
  const d = normSearch(desc);
  return (
    (d.includes('regard de visite') ||
      d.includes('chambre de visite') ||
      d.includes("chambre d'appareil") ||
      d.includes('chambre d appareil')) &&
    d.includes('complet') &&
    !d.includes('demolition') &&
    !d.includes('raccord') &&
    !d.includes('curage') &&
    !d.includes('infonet')
  );
}

function parseHeightBracketDesc(desc: string): [number, number] | null {
  const m = normSearch(desc).match(
    /(\d+(?:[.,]\d+)?)\s*m?\s*<\s*h\s*(?:<=|≤)\s*(\d+(?:[.,]\d+)?)\s*m?/i
  );
  return m
    ? [parseFloat(m[1].replace(',', '.')), parseFloat(m[2].replace(',', '.'))]
    : null;
}

export function getRegardPostes(data: PcProjectV2, h: number): PcPosteItem[] {
  const br = getHeightBracket(h);
  const all = getAllPostes(data);
  const exact = all.filter((p) => {
    if (!isRegardPoste(p.desc)) return false;
    const pb = parseHeightBracketDesc(p.desc);
    return pb ? Math.abs(pb[0] - br[0]) < 0.001 && Math.abs(pb[1] - br[1]) < 0.001 : false;
  });
  return exact.length > 0
    ? exact
    : all.filter((p) => isRegardPoste(p.desc) && !parseHeightBracketDesc(p.desc));
}

const mkAutoKey = (tRef: string, kind: string) => `auto_${tRef}_${kind}`;
export const mkManualKey = (id: string) => `manuelle_${id}`;
export const slugCet = (s: string) => s.replace(/\s+/g, '_');
export const mkCetEaKey = (t: string, ea: string) => `cet_${slugCet(t)}__ea_${ea}`;

function resolveTronconCetEa(
  t: PcTronconV2,
  statuts: Record<string, PcCarnetStatut>
): string | null {
  if (!t.cet_porter || !t.d9000Type) return null;
  if (t.cet_porteeA !== undefined) return t.cet_porteeA || null;
  const legacyKey = `cet_${slugCet(t.d9000Type)}`;
  return statuts?.[legacyKey]?.porteeA || null;
}

export function generateCarnetLines(data: PcProjectV2): PcCarnetRow[] {
  const allPostes = getAllPostes(data);
  const overrides = data.carnetMesurage?.overrides || {};
  const statuts = data.carnetMesurage?.statutsLignes || {};
  const activeTroncons = (data.tronconsEgout || []).filter((t) => t.fait !== false);
  const rows: PcCarnetRow[] = [];

  const coveredManualConfigs = new Set<string>();
  (data.carnetMesurage?.lignesManuelles || []).forEach((lm) => {
    const mColon = String(lm.id || '').match(/^(voirie|demolition|demol):([^:]+):(.+)$/);
    if (mColon) {
      const kind = mColon[1] === 'demol' ? 'demolition' : mColon[1];
      coveredManualConfigs.add(`${kind}::${mColon[2]}::${mColon[3]}`);
      return;
    }
    const mLegacy = String(lm.id || '').match(/^(voirie|demolition|demol)_([^_]+)_(.+)_cfg$/);
    if (mLegacy) {
      const kind = mLegacy[1] === 'demol' ? 'demolition' : mLegacy[1];
      coveredManualConfigs.add(`${kind}::${mLegacy[3]}::${mLegacy[2]}`);
    }
  });

  const pushRow = (
    cle: string,
    posteAuto: PcPosteItem | null,
    uniteFallback: string,
    libPrestation: string,
    formuleTxt: string,
    libTroncon: string,
    ordreTroncon: number,
    qCalc: number,
    manuelleId?: string,
    extra?: { cetType?: string; isCetOpen?: boolean }
  ) => {
    const ov = overrides[cle] || {};
    if (ov._ignore && !statuts[cle]?.porteeA) return;
    const st = statuts[cle] || { porteeA: null, coche: false };
    const posteEff = ov.posteId
      ? allPostes.find((p) => p.id === ov.posteId) || null
      : posteAuto;
    const qBase =
      ov.quantite !== undefined && ov.quantite !== null ? ov.quantite : qCalc;
    const lineAnnotation = st.annotation || ov.annotation || '';
    const lineFormuleSupp = st.formuleSupplement || ov.formuleSupplement || '';

    if (st.porteeA && !st.deverrouille) {
      const snapPosteId = st.posteIdSnapshot ?? posteEff?.id ?? null;
      const snapPoste =
        (snapPosteId && allPostes.find((p) => p.id === snapPosteId)) || posteEff;
      const snapQ = st.qteSnapshot === undefined ? qBase : st.qteSnapshot;
      const currentPosteId = posteEff?.id || null;
      const posteChanged =
        st.posteIdSnapshot !== undefined && currentPosteId !== st.posteIdSnapshot;
      const updated = Math.abs(qBase - snapQ) > 1e-4;
      rows.push({
        cle,
        posteAuto,
        posteEff: snapPoste,
        posteId: snapPoste ? snapPoste.id : null,
        posteForceManuellement: Boolean(ov.posteId),
        unite: snapPoste?.u || uniteFallback,
        libPrestation,
        formuleTxt,
        libTroncon,
        ordreTroncon,
        qCalc,
        qEff: snapQ,
        qForce: ov.quantite !== undefined && ov.quantite !== null,
        porteeA: st.porteeA,
        coche: false,
        deverrouille: Boolean(st.deverrouille),
        isManuelle: Boolean(manuelleId),
        manuelleId,
        annotation: lineAnnotation,
        formuleSupplement: lineFormuleSupp,
        isUpdatedAfterEA: updated && !posteChanged,
        ...(extra || {}),
      });

      if (posteChanged && snapPoste) {
        const cleNeg = `${cle}_corr_neg`;
        if (!overrides[cleNeg]?._ignore) {
          const stNeg = statuts[cleNeg] || { porteeA: null, coche: false };
          const ovNeg = overrides[cleNeg] || {};
          const qNeg =
            ovNeg.quantite !== undefined && ovNeg.quantite !== null
              ? ovNeg.quantite
              : -snapQ;
          rows.push({
            cle: cleNeg,
            posteAuto: snapPoste,
            posteEff: snapPoste,
            posteId: snapPoste.id,
            posteForceManuellement: false,
            unite: snapPoste.u || uniteFallback,
            libPrestation: `Correction annulation (${libPrestation})`,
            formuleTxt: `⚠ CORRECTION (${st.porteeA} déjà facturé sur poste ${snapPoste.id})\nAnnulation de la quantité facturée à tort : −${snapQ.toFixed(3)} ${uniteFallback}`,
            libTroncon,
            ordreTroncon: ordreTroncon + 0.4,
            qCalc: -snapQ,
            qEff: qNeg,
            qForce: ovNeg.quantite !== undefined && ovNeg.quantite !== null,
            porteeA: stNeg.porteeA || null,
            coche: Boolean(stNeg.coche),
            deverrouille: Boolean(stNeg.deverrouille),
            isManuelle: false,
            annotation: stNeg.annotation || ovNeg.annotation || '',
            formuleSupplement: stNeg.formuleSupplement || ovNeg.formuleSupplement || '',
            isCorrection: true,
            diffCorrection: qNeg,
          });
        }
        const cleMaj = `${cle}_corr_maj`;
        if (!overrides[cleMaj]?._ignore) {
          const stMaj = statuts[cleMaj] || { porteeA: null, coche: false };
          const ovMaj = overrides[cleMaj] || {};
          const qMaj =
            ovMaj.quantite !== undefined && ovMaj.quantite !== null
              ? ovMaj.quantite
              : qBase;
          rows.push({
            cle: cleMaj,
            posteAuto: posteEff,
            posteEff,
            posteId: currentPosteId,
            posteForceManuellement: false,
            unite: posteEff?.u || uniteFallback,
            libPrestation: `${libPrestation} (mis à jour)`,
            formuleTxt: `Nouveau poste ${currentPosteId || 'N/D'} suite à modification du tronçon :\n${formuleTxt}`,
            libTroncon,
            ordreTroncon: ordreTroncon + 0.6,
            qCalc: qBase,
            qEff: qMaj,
            qForce: ovMaj.quantite !== undefined && ovMaj.quantite !== null,
            porteeA: stMaj.porteeA || null,
            coche: Boolean(stMaj.coche),
            deverrouille: Boolean(stMaj.deverrouille),
            isManuelle: false,
            annotation: stMaj.annotation || ovMaj.annotation || '',
            formuleSupplement: stMaj.formuleSupplement || ovMaj.formuleSupplement || '',
            isUpdatedAfterEA: true,
          });
        }
      } else if (updated) {
        const diff = qBase - snapQ;
        const corrKey = `${cle}_corr`;
        if (!overrides[corrKey]?._ignore) {
          const corrSt = statuts[corrKey] || { porteeA: null, coche: false };
          const corrOv = overrides[corrKey] || {};
          const corrQ =
            corrOv.quantite !== undefined && corrOv.quantite !== null
              ? corrOv.quantite
              : diff;
          rows.push({
            cle: corrKey,
            posteAuto: posteEff,
            posteEff,
            posteId: posteEff ? posteEff.id : null,
            posteForceManuellement: false,
            unite: uniteFallback,
            libPrestation: `Correction (${libPrestation})`,
            formuleTxt: `⚠ CORRECTION — ${st.porteeA} déjà facturé\nNouvelle qté auto: ${qBase.toFixed(3)} − Facturée: ${snapQ.toFixed(3)} = ${diff > 0 ? '+' : ''}${diff.toFixed(3)} ${uniteFallback}`,
            libTroncon,
            ordreTroncon: ordreTroncon + 0.5,
            qCalc: diff,
            qEff: corrQ,
            qForce: corrOv.quantite !== undefined && corrOv.quantite !== null,
            porteeA: corrSt.porteeA || null,
            coche: Boolean(corrSt.coche),
            deverrouille: Boolean(corrSt.deverrouille),
            isManuelle: false,
            annotation: corrSt.annotation || corrOv.annotation || '',
            formuleSupplement: corrSt.formuleSupplement || corrOv.formuleSupplement || '',
            isCorrection: true,
            diffCorrection: corrQ,
          });
        }
      }
    } else {
      rows.push({
        cle,
        posteAuto,
        posteEff,
        posteId: posteEff ? posteEff.id : null,
        posteForceManuellement: Boolean(ov.posteId),
        unite: posteEff?.u || uniteFallback,
        libPrestation,
        formuleTxt,
        libTroncon,
        ordreTroncon,
        qCalc,
        qEff: qBase,
        qForce: ov.quantite !== undefined && ov.quantite !== null,
        porteeA: st.porteeA || null,
        coche: Boolean(st.coche),
        deverrouille: Boolean(st.deverrouille),
        isManuelle: Boolean(manuelleId),
        manuelleId,
        annotation: lineAnnotation,
        formuleSupplement: lineFormuleSupp,
        ...(extra || {}),
      });
    }
  };

  const nFix = (v: unknown, digits = 3): string => {
    const n = Number(v);
    return (Number.isFinite(n) ? n : 0).toFixed(digits);
  };

  activeTroncons.forEach((t, idx) => {
    const m = calcTronconMetrics(t);
    const ord = typeof t.ordreEncodage === 'number' ? t.ordreEncodage : idx;
    const libTr = `${t.ref} (${t.de || '?'} → ${t.a || '?'})`;
    const tranchePmr =
      m.Hm <= 1
        ? '0-1'
        : m.Hm <= 2
        ? '1-2'
        : m.Hm <= 3
        ? '2-3'
        : m.Hm <= 4
        ? '3-4'
        : m.Hm <= 5
        ? '4-5'
        : '5-6';
    const ecart = t.dn <= 225 ? '0.40' : t.dn <= 350 ? '0.50' : t.dn <= 700 ? '0.70' : '0.85';
    const ltTag = m.isForce ? 'Lt FORCÉ' : 'Lt AUTO';
    const milLabel =
      String(t.milieu || 'TN').toUpperCase() === 'VC'
        ? 'VC'
        : String(t.milieu || 'TN').toUpperCase() === 'VE'
        ? 'VE'
        : 'TN';

    const fBase =
      `L=${nFix(t.long)}m × Lt=${nFix(m.Wt)}m (${ltTag}) × Hm=${nFix(m.Hm)}m\n` +
      `Hm = (Amont ${nFix(t.p_amo)}m + Arrivée ${nFix(t.p_ava)}m) / 2\n` +
      `W = DiamExt(${t.diamExt}mm)/1000 + écart(${ecart}m) + 2×0.150m blindage\n` +
      `${milLabel}, DN${t.dn}mm → Poste terrassement correspondant\n` +
      `= ${nFix(t.long)} × ${nFix(m.Wt)} × ${nFix(m.Hm)} = ${nFix(m.v_fouille)} m³`;

    const pTerr = matchPosteTerrassement(data, t.milieu, tranchePmr, t.dn);
    const terrUnit = pTerr?.u?.toLowerCase().trim() || 'm³';
    const terrIsLin = terrUnit === 'm' || terrUnit === 'ml' || terrUnit === 'm lin';
    const qTerr = terrIsLin ? (Number(t.long) || 0) : m.v_fouille;
    const uTerr = terrIsLin ? 'm' : 'm³';
    const fTerr = terrIsLin
      ? `${fBase}\n→ Poste en m linéaire (axe à axe) : L_brute = ${nFix(t.long)} m`
      : fBase;

    pushRow(
      mkAutoKey(t.ref, 'fouille'),
      pTerr,
      uTerr,
      'Fouille / Terrassement tranchée',
      fTerr,
      libTr,
      ord * 20 + 1,
      qTerr
    );

    const fTuyau =
      `Long. brute: ${nFix(t.long)}m\n` +
      (m.dedAmo > 0
        ? `Déduction départ (${t.de}) : ½ × ∅int(${nFix(m.dedAmo * 2)}m) = −${nFix(m.dedAmo)}m\n`
        : isCvOrDo(t.de)
        ? `${t.de} = CV/DO mais ∅int non renseigné → déduction = 0\n`
        : '') +
      (m.dedAva > 0
        ? `Déduction arrivée (${t.a}) : ½ × ∅int(${nFix(m.dedAva * 2)}m) = −${nFix(m.dedAva)}m\n`
        : isCvOrDo(t.a)
        ? `${t.a} = CV/DO mais ∅int non renseigné → déduction = 0\n`
        : '') +
      `= ${nFix(t.long)} − ${nFix(m.dedAmo)} − ${nFix(m.dedAva)} = ${nFix(m.longPose)} m`;

    pushRow(
      mkAutoKey(t.ref, 'tuyau'),
      matchPosteTuyau(data, t.dn, t.natureTuyau),
      'm',
      `Pose tuyau ${t.natureTuyau || ''} DN${t.dn || '?'}`,
      fTuyau,
      libTr,
      ord * 20 + 2,
      m.longPose
    );

    if (t.insp_porter) {
      const qInsp =
        t.insp_qte !== null && Number.isFinite(t.insp_qte) ? t.insp_qte : m.longPose;
      pushRow(
        mkAutoKey(t.ref, 'insp'),
        matchPosteInspection(data),
        'm',
        'Inspection caméra',
        `Inspection caméra autotractée\nL_nette = ${nFix(m.longPose)} m\nQté portée = ${nFix(qInsp)} m`,
        libTr,
        ord * 20 + 3,
        qInsp
      );
    }

    if (m.v_fond > 0) {
      const sfN = Number(t.sf) || 0;
      const fondN = Number(t.fond) || 0;
      pushRow(
        mkAutoKey(t.ref, 'fond'),
        matchPosteDemolFond(data),
        'm³',
        'Déblais fondation / ss-fondation',
        `Épaisseur fond. = SF(${nFix(sfN)}m) + Fond.(${nFix(fondN)}m) = ${nFix(sfN + fondN)}m\nLong. ${nFix(t.long)}m × W ${nFix(m.Wt)}m × ép. ${nFix(sfN + fondN)}m = ${nFix(m.v_fond)} m³`,
        libTr,
        ord * 20 + 4,
        m.v_fond
      );
    }

    if (t.avecEnrobage) {
      pushRow(
        mkAutoKey(t.ref, 'enrob'),
        matchPosteEnrobage(data),
        'm³',
        'Enrobage (zone rectangulaire tuyau+lit+recouvrement)',
        `H_enrob = DiamExt(${nFix(m.dM)}m) + lit de pose(${nFix(LIT_DE_POSE_H)}m) + recouvrement(${nFix(RECOUVREMENT_H)}m) = ${nFix(m.H_enrob)}m\n= ${nFix(m.H_enrob)}m × ${nFix(m.Wt)}m × ${nFix(m.longPose)}m = ${nFix(m.v_enrob_rect)} m³`,
        libTr,
        ord * 20 + 5,
        m.v_enrob_rect
      );
    }

    if (m.v_remblai > 0) {
      const remblaiStr = String(t.remblaiType || 'TN');
      const pRemb =
        remblaiStr.toLowerCase().includes('chaul') && matchPosteChaux(data)
          ? matchPosteChaux(data)
          : matchPosteRemblai(data, remblaiStr);
      pushRow(
        mkAutoKey(t.ref, 'remblai'),
        pRemb,
        'm³',
        `Remblai (${remblaiStr})`,
        `H_remblai = Hm(${nFix(m.Hm)}) − epProj(${nFix(m.epProj)}) − DiamExt/2(${nFix(m.dM / 2)}) − recouvrement(${RECOUVREMENT_H}) = ${nFix(m.H_remb)}m\nV_remblai = H(${nFix(m.H_remb)}m) × Lt(${nFix(m.Wt)}m) × Long.(${nFix(t.long)}m) = ${nFix(m.v_remblai)} m³\nType : ${remblaiStr}`,
        libTr,
        ord * 20 + 6,
        m.v_remblai
      );
    }

    if (m.qtChaux > 0) {
      const chauxPct = Number(t.chauxPourcent) || 0;
      pushRow(
        mkAutoKey(t.ref, 'chaux'),
        matchPosteChaux(data),
        't',
        `Chaux (${chauxPct}%)`,
        `Apport chaux = V_remblai(${nFix(m.v_remblai)}m³) × densité(1.800 t/m³) × taux(${chauxPct}%)\n= ${nFix(m.v_remblai)} × 1.800 × ${nFix(chauxPct / 100)} = ${nFix(m.qtChaux)} t`,
        libTr,
        ord * 20 + 7,
        m.qtChaux
      );
    }

    if (m.v_exced > 0) {
      const hasAmoCv = isCvOrDo(t.de) && m.v_cv_amo > 0;
      const hasAvaCv = isCvOrDo(t.a) && m.v_cv_ava > 0;
      const amoDint = Number(t.cvAmo?.dint) || 0;
      const avaDint = Number(t.cvAva?.dint) || 0;
      const fExced =
        `V_enrob_rect = (DiamExt(${nFix(m.dM * 1000, 0)}mm)/1000 + lit(${LIT_DE_POSE_H}m) + rec(${RECOUVREMENT_H}m)) × Lt(${nFix(m.Wt)}m) × L_nette(${nFix(m.longPose)}m) = ${nFix(m.v_enrob_rect)}m³\n` +
        (hasAmoCv
          ? `V_CV départ (½ ${t.de}) = π×(∅int=${nFix(amoDint > 20 ? amoDint / 1000 : amoDint, 2)}m/2)² × H(${t.cvAmo?.h || 0}m) × ½ = ${nFix(m.v_cv_amo)}m³\n`
          : isCvOrDo(t.de)
          ? `⚠ ${t.de} = CV/DO mais dimensions non renseignées (∅int+H) → V=0\n`
          : '') +
        (hasAvaCv
          ? `V_CV arrivée (½ ${t.a}) = π×(∅int=${nFix(avaDint > 20 ? avaDint / 1000 : avaDint, 2)}m/2)² × H(${t.cvAva?.h || 0}m) × ½ = ${nFix(m.v_cv_ava)}m³\n`
          : isCvOrDo(t.a)
          ? `⚠ ${t.a} = CV/DO mais dimensions non renseignées (∅int+H) → V=0\n`
          : '') +
        `V_cv total = ${nFix(m.v_cv)}m³\n` +
        (m.isRemblaiApport
          ? `V_remblai_apport = ${nFix(m.v_remblai)}m³ (${t.remblaiType} → apport extérieur évacué)\n`
          : `V_remblai = non comptabilisé dans AG (${t.remblaiType || 'TN/VC'} = réutilisé sur site)\n`) +
        `ΔCoffre = (ép.proj(${nFix(m.epProj)}) − ép.exist(${nFix(m.epExist)})) × Lt(${nFix(m.Wt)}) × L(${nFix(t.long)}) = ${nFix(m.diffCoffre)}m³\n` +
        `= ${nFix(m.v_enrob_rect)} + ${nFix(m.v_cv)} + ${nFix(m.isRemblaiApport ? m.v_remblai : 0)} + ${nFix(m.diffCoffre)} = ${nFix(m.v_exced)} m³`;

      pushRow(
        mkAutoKey(t.ref, 'exced'),
        matchPosteExced(data),
        'm³',
        'Déblai excédentaire',
        fExced,
        libTr,
        ord * 20 + 8,
        m.v_exced
      );
    }

    if (m.v_roch > 0 && t.rocheux) {
      pushRow(
        mkAutoKey(t.ref, 'roch'),
        matchPosteRocheux(data),
        'm³',
        'Suppl. terrain rocheux',
        `Long.(${nFix(t.rocheux.l)}m) × Lt(${nFix(m.Wt)}m) × Prof.(${nFix(t.rocheux.p)}m) = ${nFix(m.v_roch)} m³`,
        libTr,
        ord * 20 + 9,
        m.v_roch
      );
    }

    if (m.v_comp > 0 && t.compact) {
      pushRow(
        mkAutoKey(t.ref, 'comp'),
        matchPosteCompact(data),
        'm³',
        'Suppl. terrain compact',
        `Long.(${nFix(t.compact.l)}m) × Lt(${nFix(m.Wt)}m) × Prof.(${nFix(t.compact.p)}m) = ${nFix(m.v_comp)} m³`,
        libTr,
        ord * 20 + 10,
        m.v_comp
      );
    }

    if (m.v_remp > 0 && t.remplacement) {
      pushRow(
        mkAutoKey(t.ref, 'remp'),
        matchPosteRemp(data),
        'm³',
        'Remplacement sol impropre',
        `Long.(${nFix(t.remplacement.l)}m) × Lt(${nFix(m.Wt)}m) × Prof.(${nFix(t.remplacement.p)}m) = ${nFix(m.v_remp)} m³`,
        libTr,
        ord * 20 + 11,
        m.v_remp
      );
    }

    if (m.v_fouille > 0) {
      pushRow(
        mkAutoKey(t.ref, 'gestion'),
        matchPosteGestionTerres(data),
        'm³',
        'Gestion des terres excavées',
        `Volume brut de tranchée = L(${nFix(t.long)}m) × Lt(${nFix(m.Wt)}m) × Hm(${nFix(m.Hm)}m) = ${nFix(m.v_fouille)} m³`,
        libTr,
        ord * 20 + 12,
        m.v_fouille
      );
      pushRow(
        mkAutoKey(t.ref, 'criblage'),
        matchPosteCriblage(data),
        'm³',
        'Criblage des terres excavées',
        `Volume criblage = Volume fouille = ${nFix(m.v_fouille)} m³`,
        libTr,
        ord * 20 + 13,
        m.v_fouille
      );
    }

    const voirieCfgMap = data.configVoirie?.parTroncon?.[t.ref] || {};
    VOIRIE_LAYERS.forEach(([layerKey, layerLabel], lIdx) => {
      if (coveredManualConfigs.has(`voirie::${t.ref}::${layerKey}`)) return;
      const cfg = voirieCfgMap[layerKey];
      if (!cfg || !cfg.posteId) return;
      const pLayer = allPostes.find((p) => p.id === cfg.posteId) || null;
      const unitInfo = checkUnitType(pLayer?.u || 'm²');
      const lVal =
        cfg.l !== undefined && Number.isFinite(cfg.l) ? cfg.l : Number(t.long) || 0;
      const wVal =
        cfg.w !== undefined && Number.isFinite(cfg.w)
          ? cfg.w
          : defaultLayerWidth('voirie', layerKey, t);
      const eVal =
        cfg.e !== undefined && Number.isFinite(cfg.e)
          ? cfg.e
          : defaultLayerThickness('voirie', layerKey, t, pLayer);
      const qLayer =
        cfg.qte !== undefined && cfg.qte !== null && Number.isFinite(cfg.qte)
          ? cfg.qte
          : unitInfo.isLin
          ? lVal
          : unitInfo.isSurf
          ? lVal * wVal
          : lVal * wVal * eVal;
      if (qLayer <= 0) return;
      const uTxt = pLayer?.u || 'm²';
      const fLayer = unitInfo.isLin
        ? `L(${cfg.lExpr || lVal.toFixed(2)}m) = ${qLayer.toFixed(3)} ${uTxt}`
        : unitInfo.isSurf
        ? `L(${cfg.lExpr || lVal.toFixed(2)}m) × l(${cfg.wExpr || wVal.toFixed(2)}m) = ${qLayer.toFixed(3)} ${uTxt}`
        : `L(${cfg.lExpr || lVal.toFixed(2)}m) × l(${cfg.wExpr || wVal.toFixed(2)}m) × e(${cfg.eExpr || eVal.toFixed(3)}m) = ${qLayer.toFixed(3)} ${uTxt}`;
      pushRow(
        mkAutoKey(t.ref, `voirie_${layerKey}`),
        pLayer,
        uTxt,
        `Voirie — ${layerLabel}`,
        fLayer,
        libTr,
        ord * 20 + 14 + lIdx * 0.1,
        qLayer
      );
    });

    const voirieExtras = data.configVoirie?.extras?.[t.ref] || [];
    voirieExtras.forEach((ex, exIdx) => {
      if (coveredManualConfigs.has(`voirie::${t.ref}::extra_${ex.id}`)) return;
      if (!ex || !ex.posteId) return;
      const pExtra = allPostes.find((p) => p.id === ex.posteId) || null;
      const unitInfo = checkUnitType(pExtra?.u || 'm²');
      const lVal = ex.l !== undefined && Number.isFinite(ex.l) ? ex.l : Number(t.long) || 0;
      const wVal = ex.w !== undefined && Number.isFinite(ex.w) ? ex.w : calcTronconMetrics(t).Wt;
      const eVal = ex.e !== undefined && Number.isFinite(ex.e) ? ex.e : 0.2;
      const qEx =
        ex.qte !== undefined && ex.qte !== null && Number.isFinite(ex.qte)
          ? ex.qte
          : unitInfo.isLin
          ? lVal
          : unitInfo.isSurf
          ? lVal * wVal
          : lVal * wVal * eVal;
      if (qEx <= 0) return;
      const uTxt = pExtra?.u || 'm²';
      const fEx = unitInfo.isLin
        ? `L(${ex.lExpr || lVal.toFixed(2)}m) = ${qEx.toFixed(3)} ${uTxt}`
        : unitInfo.isSurf
        ? `L(${ex.lExpr || lVal.toFixed(2)}m) × l(${ex.wExpr || wVal.toFixed(2)}m) = ${qEx.toFixed(3)} ${uTxt}`
        : `L(${ex.lExpr || lVal.toFixed(2)}m) × l(${ex.wExpr || wVal.toFixed(2)}m) × e(${ex.eExpr || eVal.toFixed(3)}m) = ${qEx.toFixed(3)} ${uTxt}`;
      pushRow(
        mkAutoKey(t.ref, `voirie_ex_${ex.id}`),
        pExtra,
        uTxt,
        `Voirie suppl. — ${pExtra?.desc.slice(0, 48) || ex.posteId}`,
        fEx,
        libTr,
        ord * 20 + 14.5 + exIdx * 0.05,
        qEx
      );
    });

    const demolCfgMap = data.configDemolition?.parTroncon?.[t.ref] || {};
    DEMOLITION_LAYERS.forEach(([layerKey, layerLabel], lIdx) => {
      if (coveredManualConfigs.has(`demolition::${t.ref}::${layerKey}`)) return;
      const cfg = demolCfgMap[layerKey];
      if (!cfg || !cfg.posteId) return;
      const pLayer = allPostes.find((p) => p.id === cfg.posteId) || null;
      const unitInfo = checkUnitType(pLayer?.u || 'm²');
      const lVal =
        cfg.l !== undefined && Number.isFinite(cfg.l) ? cfg.l : Number(t.long) || 0;
      const wVal =
        cfg.w !== undefined && Number.isFinite(cfg.w)
          ? cfg.w
          : defaultLayerWidth('demolition', layerKey, t);
      const eVal =
        cfg.e !== undefined && Number.isFinite(cfg.e)
          ? cfg.e
          : defaultLayerThickness('demolition', layerKey, t, pLayer);
      const qLayer =
        cfg.qte !== undefined && cfg.qte !== null && Number.isFinite(cfg.qte)
          ? cfg.qte
          : layerKey === 'sciage' || unitInfo.isLin
          ? lVal
          : unitInfo.isSurf
          ? lVal * wVal
          : lVal * wVal * eVal;
      if (qLayer <= 0) return;
      const uTxt = pLayer?.u || 'm²';
      const fLayer = layerKey === 'sciage' || unitInfo.isLin
        ? `L(${cfg.lExpr || lVal.toFixed(2)}m) = ${qLayer.toFixed(3)} ${uTxt}`
        : unitInfo.isSurf
        ? `L(${cfg.lExpr || lVal.toFixed(2)}m) × l(${cfg.wExpr || wVal.toFixed(2)}m) = ${qLayer.toFixed(3)} ${uTxt}`
        : `L(${cfg.lExpr || lVal.toFixed(2)}m) × l(${cfg.wExpr || wVal.toFixed(2)}m) × e(${cfg.eExpr || eVal.toFixed(3)}m) = ${qLayer.toFixed(3)} ${uTxt}`;
      pushRow(
        mkAutoKey(t.ref, `demol_${layerKey}`),
        pLayer,
        uTxt,
        `Démolition — ${layerLabel}`,
        fLayer,
        libTr,
        ord * 20 + 15 + lIdx * 0.1,
        qLayer
      );
    });

    const demolExtras = data.configDemolition?.extras?.[t.ref] || [];
    demolExtras.forEach((ex, exIdx) => {
      if (coveredManualConfigs.has(`demolition::${t.ref}::extra_${ex.id}`)) return;
      if (!ex || !ex.posteId) return;
      const pExtra = allPostes.find((p) => p.id === ex.posteId) || null;
      const unitInfo = checkUnitType(pExtra?.u || 'm²');
      const lVal = ex.l !== undefined && Number.isFinite(ex.l) ? ex.l : Number(t.long) || 0;
      const wVal = ex.w !== undefined && Number.isFinite(ex.w) ? ex.w : calcTronconMetrics(t).Wt;
      const eVal = ex.e !== undefined && Number.isFinite(ex.e) ? ex.e : 0.2;
      const qEx =
        ex.qte !== undefined && ex.qte !== null && Number.isFinite(ex.qte)
          ? ex.qte
          : unitInfo.isLin
          ? lVal
          : unitInfo.isSurf
          ? lVal * wVal
          : lVal * wVal * eVal;
      if (qEx <= 0) return;
      const uTxt = pExtra?.u || 'm²';
      const fEx = unitInfo.isLin
        ? `L(${ex.lExpr || lVal.toFixed(2)}m) = ${qEx.toFixed(3)} ${uTxt}`
        : unitInfo.isSurf
        ? `L(${ex.lExpr || lVal.toFixed(2)}m) × l(${ex.wExpr || wVal.toFixed(2)}m) = ${qEx.toFixed(3)} ${uTxt}`
        : `L(${ex.lExpr || lVal.toFixed(2)}m) × l(${ex.wExpr || wVal.toFixed(2)}m) × e(${ex.eExpr || eVal.toFixed(3)}m) = ${qEx.toFixed(3)} ${uTxt}`;
      pushRow(
        mkAutoKey(t.ref, `demol_ex_${ex.id}`),
        pExtra,
        uTxt,
        `Démolition suppl. — ${pExtra?.desc.slice(0, 48) || ex.posteId}`,
        fEx,
        libTr,
        ord * 20 + 15.5 + exIdx * 0.05,
        qEx
      );
    });
  });

  // CET / D9000 grouping
  const cetClosed = new Map<string, { type: string; ea: string; vol: number; refs: string[] }>();
  const cetOpen = new Map<string, { vol: number; refs: string[] }>();
  activeTroncons.forEach((t) => {
    if (!t.cet_porter || !t.d9000Type) return;
    const normT = normSearch(t.d9000Type);
    if (normT.includes('bitumin') || normT.includes('enrobe') || normT.includes('fraisa')) return;
    const m = calcTronconMetrics(t);
    const qCet =
      t.cet_qte !== null && Number.isFinite(t.cet_qte) ? t.cet_qte : m.v_d9000 || 0;
    const eaTag = resolveTronconCetEa(t, statuts);
    if (eaTag) {
      const k = `${t.d9000Type}\u0000${eaTag}`;
      const bucket = cetClosed.get(k) || { type: t.d9000Type, ea: eaTag, vol: 0, refs: [] };
      bucket.vol += qCet;
      bucket.refs.push(t.ref);
      cetClosed.set(k, bucket);
    } else {
      const bucket = cetOpen.get(t.d9000Type) || { vol: 0, refs: [] };
      bucket.vol += qCet;
      bucket.refs.push(t.ref);
      cetOpen.set(t.d9000Type, bucket);
    }
  });

  let cetOrder = 50000;
  Array.from(cetClosed.values())
    .sort((a, b) => {
      const cmp = a.type.localeCompare(b.type, 'fr', { numeric: true });
      return cmp === 0 ? a.ea.localeCompare(b.ea, 'fr', { numeric: true }) : cmp;
    })
    .forEach((entry) => {
      const slug = slugCet(entry.type);
      const eaKey = mkCetEaKey(entry.type, entry.ea);
      const legKey = `cet_${slug}`;
      const chosenKey =
        statuts[eaKey]?.porteeA === entry.ea
          ? eaKey
          : statuts[legKey]?.porteeA === entry.ea
          ? legKey
          : eaKey;
      const refsStr = entry.refs.join(', ');
      pushRow(
        chosenKey,
        matchPosteCet(data, entry.type),
        'm³',
        `CET / D9000 — ${entry.type} (${entry.ea})`,
        `CET (${entry.ea}) — Type de terre : ${entry.type}\nTronçons portés : ${refsStr}\nVolume total = ${entry.vol.toFixed(3)} m³`,
        refsStr,
        cetOrder++,
        entry.vol,
        undefined,
        { cetType: entry.type, isCetOpen: false }
      );
    });

  cetOpen.forEach((entry, cetType) => {
    const legKey = `cet_${slugCet(cetType)}`;
    const openKey = statuts[legKey]?.porteeA ? `${legKey}__courant` : legKey;
    const refsStr = entry.refs.join(', ');
    pushRow(
      openKey,
      matchPosteCet(data, cetType),
      'm³',
      `CET / D9000 — ${cetType}`,
      `CET — Type de terre : ${cetType}\nTronçons portés : ${refsStr}\nVolume total = ${entry.vol.toFixed(3)} m³`,
      refsStr,
      cetOrder++,
      entry.vol,
      undefined,
      { cetType, isCetOpen: true }
    );
  });

  (data.carnetMesurage?.lignesManuelles || []).forEach((lm) => {
    const p = allPostes.find((x) => x.id === lm.posteId) || null;
    pushRow(
      mkManualKey(lm.id),
      p,
      p ? p.u : lm.unite || '?',
      lm.libelle || 'Ligne manuelle',
      lm.detailFormule || '',
      'Manuel',
      1000000,
      lm.quantite,
      lm.id
    );
  });

  return rows;
}

export function getCurrentEaByPoste(data: PcProjectV2): Map<string, number> {
  const carnet = generateCarnetLines(data);
  const map = new Map<string, number>();
  carnet.forEach((row) => {
    if (!row.porteeA && row.coche && row.posteId && Number.isFinite(row.qEff) && row.qEff !== 0) {
      map.set(row.posteId, (map.get(row.posteId) || 0) + row.qEff);
    }
  });
  return map;
}

export function getCumulByPoste(data: PcProjectV2): Map<string, number> {
  const map = new Map<string, number>();
  const add = (posteId: string | undefined, qte: number) => {
    if (posteId && Number.isFinite(qte) && qte !== 0) {
      map.set(posteId, (map.get(posteId) || 0) + qte);
    }
  };
  (data.historiqueEA || []).forEach((ea) => {
    (ea.detailParPoste || []).forEach((dp) => add(dp.posteId, dp.qte || 0));
  });
  getCurrentEaByPoste(data).forEach((q, pid) => add(pid, q));
  return map;
}

export function getNextEaNumber(data: PcProjectV2): number {
  return (
    (data.historiqueEA || []).reduce((max, ea) => {
      const m = String(ea.indice || '').match(/EA\s*0*(\d+)/i);
      const n = m ? parseInt(m[1], 10) || 0 : ea.numero || 0;
      return Math.max(max, n);
    }, 0) + 1
  );
}

export function formatIsoYmd(d: Date): string {
  return toLocalIsoDate(d);
}

export function buildCumulConcordanceRows(data: PcProjectV2): {
  rows: PcCumulRow[];
  tBudget: number;
  tAvant: number;
  tEA: number;
  tReel: number;
  tEcart: number;
  tPct: number;
} {
  const postes = getAllPostes(data);
  const currentEa = getCurrentEaByPoste(data);
  const avantByPoste = new Map<string, number>();
  (data.historiqueEA || []).forEach((ea) => {
    if (ea.statut === 'en_cours') return;
    (ea.detailParPoste || []).forEach((dp) => {
      avantByPoste.set(dp.posteId, (avantByPoste.get(dp.posteId) || 0) + (dp.qte || 0));
    });
  });

  const rows: PcCumulRow[] = postes.map((p) => {
    const mBudget = calcMt(p.qte, p.pu);
    const qAvant = avantByPoste.get(p.id) || 0;
    const qEA = currentEa.get(p.id) || 0;
    const mEA = calcMt(qEA, p.pu);
    const qCumul = qAvant + qEA;
    const mReel = calcMt(qCumul, p.pu);
    const solde = p.qte - qCumul;
    const pct = p.qte > 0 ? (qCumul / p.qte) * 100 : qCumul > 0 ? 100 : 0;
    const ecart = Math.round((mReel - mBudget) * 100) / 100;
    return { p, mBudget, qAvant, qEA, mEA, qCumul, mReel, solde, pct, ecart };
  });

  const tBudget = Math.round(rows.reduce((s, r) => s + r.mBudget, 0) * 100) / 100;
  const tAvant = Math.round(rows.reduce((s, r) => s + calcMt(r.qAvant, r.p.pu), 0) * 100) / 100;
  const tEA = Math.round(rows.reduce((s, r) => s + r.mEA, 0) * 100) / 100;
  const tReel = Math.round(rows.reduce((s, r) => s + r.mReel, 0) * 100) / 100;
  const tEcart = Math.round((tReel - tBudget) * 100) / 100;
  const tPct = tBudget > 0 ? (tReel / tBudget) * 100 : 0;

  return { rows, tBudget, tAvant, tEA, tReel, tEcart, tPct };
}

export function getMonthObservationLines(
  row: PcDelayRow,
  dl: PcDelaisV2,
  withEmptyArret = false
): { lines: string[]; isOverridden: boolean; rawOverride: string; autoText: string } {
  const autoLines: string[] = [];
  if (row.eaLabel) autoLines.push(row.eaLabel);
  if (row.nMes > 0) autoLines.push(`MES : ${row.nMes} j`);
  if (withEmptyArret && row.nbJ === 0 && row.nMes === 0) autoLines.push('Arrêt de délai');
  const autoText = autoLines.join(' · ');
  const key = `${row.y}-${String(row.m + 1).padStart(2, '0')}`;
  const overrides = dl.observationsOverrides || {};
  if (Object.prototype.hasOwnProperty.call(overrides, key)) {
    const raw = String(overrides[key] ?? '');
    return {
      lines: raw
        .split(/\r?\n|\s*·\s*/)
        .map((x) => x.trim())
        .filter(Boolean),
      isOverridden: true,
      rawOverride: raw,
      autoText,
    };
  }
  return { lines: autoLines, isOverridden: false, rawOverride: '', autoText };
}

export function computeDelaySheetTable(
  data: PcProjectV2,
  overrideFinIso?: string
): PcDelayComputation {
  const dl: PcDelaisV2 = data.delais || {
    os: '',
    base: 60,
    unite: 'JO',
    finCalendrier: '',
    joursMarques: {},
    delaisCompl: [],
    arrets: [],
    mesDuree: 0,
    mesUnite: 'JO',
    dateMes: '',
    observationsOverrides: {},
  };
  const os = dl.os ? new Date(`${dl.os}T00:00:00`) : null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const dateMes = dl.dateMes ? new Date(`${dl.dateMes}T00:00:00`) : null;
  const finAff = dl.finCalendrier
    ? new Date(`${dl.finCalendrier}T00:00:00`)
    : overrideFinIso
    ? new Date(`${overrideFinIso}T00:00:00`)
    : today;

  const groupes = { JO: 0, JC: 0 };
  groupes[dl.unite === 'JC' ? 'JC' : 'JO'] += Number(dl.base) || 0;
  (dl.delaisCompl || []).forEach((c) => {
    const u: PcDelayUnit = c.unite === 'JC' ? 'JC' : 'JO';
    groupes[u] += Number(c.valeur ?? c.duree) || 0;
  });

  const mesDuree = Math.max(0, Number(dl.mesDuree) || 0);
  const mesUnite: PcDelayUnit = dl.mesUnite === 'JC' ? 'JC' : 'JO';
  const jm = dl.joursMarques || {};
  const arrets = dl.arrets || [];

  const estEnArret = (d: Date) =>
    arrets.some((a) => {
      if (!a.dateDebut) return false;
      const start = new Date(`${a.dateDebut}T00:00:00`);
      if (Number.isNaN(start.getTime())) return false;
      if (a.dateReprise) {
        const rep = new Date(`${a.dateReprise}T00:00:00`);
        if (Number.isNaN(rep.getTime())) return false;
        return d >= start && d < rep;
      }
      return d >= start && d <= today;
    });

  const eligible = (d: Date, unit: PcDelayUnit) => {
    if (unit === 'JC') return true;
    const dow = d.getDay();
    if (dow === 0 || dow === 6) return false;
    const iso = formatIsoYmd(d);
    const mark = jm[iso] || '';
    if (mark === 'ferie' || mark === 'conge' || mark === 'intemperie') return false;
    if (!mark && isWalloonHolidayDate(iso)) return false;
    return true;
  };

  const consumed = { JO: 0, JC: 0 };
  const mes = { JO: 0, JC: 0 };
  const order: [PcDelayUnit, PcDelayUnit] = dl.unite === 'JC' ? ['JC', 'JO'] : ['JO', 'JC'];
  const pool = { ...groupes };
  type Accum = {
    y: number;
    m: number;
    nbJ: number;
    nSam: number;
    nDim: number;
    nFer: number;
    nCon: number;
    nInt: number;
    ded: number;
    emp: number;
    nMes: number;
    mesEmp: number;
    intDetail: number[];
  };
  const byMonth = new Map<string, Accum>();

  if (os && !Number.isNaN(os.getTime())) {
    for (let cursor = new Date(os); cursor <= today; cursor.setDate(cursor.getDate() + 1)) {
      const d = new Date(cursor);
      const isMesPhase =
        dateMes && !Number.isNaN(dateMes.getTime()) && d >= dateMes;
      if (estEnArret(d)) continue;
      const y = d.getFullYear();
      const m = d.getMonth();
      const key = `${y}-${String(m + 1).padStart(2, '0')}`;
      if (!byMonth.has(key)) {
        byMonth.set(key, {
          y,
          m,
          nbJ: 0,
          nSam: 0,
          nDim: 0,
          nFer: 0,
          nCon: 0,
          nInt: 0,
          ded: 0,
          emp: 0,
          nMes: 0,
          mesEmp: 0,
          intDetail: [],
        });
      }
      const bucket = byMonth.get(key)!;
      const dow = d.getDay();
      const iso = formatIsoYmd(d);
      const explicitMark = jm[iso] || '';
      const mark =
        explicitMark || (isWalloonHolidayDate(iso) && dow !== 0 && dow !== 6 ? 'ferie' : '');

      if (isMesPhase) {
        bucket.nMes += 1;
        if (eligible(d, mesUnite)) {
          mes[mesUnite] += 1;
          bucket.mesEmp += 1;
        }
        continue;
      }

      bucket.nbJ += 1;
      if (dow === 6) bucket.nSam += 1;
      if (dow === 0) bucket.nDim += 1;
      if (mark === 'ferie') bucket.nFer += 1;
      if (mark === 'conge') bucket.nCon += 1;
      if (mark === 'intemperie') {
        bucket.nInt += 1;
        bucket.intDetail.push(d.getDate());
      }

      let picked: PcDelayUnit | null = null;
      for (const u of order) {
        if (pool[u] > 0 && eligible(d, u)) {
          picked = u;
          break;
        }
      }
      if (picked) {
        consumed[picked] += 1;
        pool[picked] -= 1;
        bucket.emp += 1;
      } else {
        const fallback = groupes[order[1]] > 0 ? order[1] : order[0];
        if (eligible(d, fallback)) {
          consumed[fallback] += 1;
          bucket.emp += 1;
        }
      }
      bucket.ded = bucket.nbJ - bucket.emp;
    }
  }

  const executionRestant = {
    JO: groupes.JO - consumed.JO,
    JC: groupes.JC - consumed.JC,
  };
  const executionDepasse = {
    JO: Math.max(0, consumed.JO - groupes.JO),
    JC: Math.max(0, consumed.JC - groupes.JC),
  };
  const mesRestant = mesDuree - (mes[mesUnite] || 0);
  const totalExec = (groupes.JO || 0) + (groupes.JC || 0);
  const consumedExec = (consumed.JO || 0) + (consumed.JC || 0);
  const horizon = finAff && !Number.isNaN(finAff.getTime()) && finAff > today ? finAff : today;

  const rows: PcDelayRow[] = [];
  if (os && !Number.isNaN(os.getTime())) {
    const startY = os.getFullYear();
    const startM = os.getMonth();
    const startsAfter1st = os.getDate() > 1;
    let eaIdx = 0;
    const cur = new Date(startY, startM, 1);
    const last = new Date(horizon.getFullYear(), horizon.getMonth(), 1);
    while (cur <= last) {
      const y = cur.getFullYear();
      const m = cur.getMonth();
      const key = `${y}-${String(m + 1).padStart(2, '0')}`;
      const b = byMonth.get(key) || {
        y,
        m,
        nbJ: 0,
        nSam: 0,
        nDim: 0,
        nFer: 0,
        nCon: 0,
        nInt: 0,
        ded: 0,
        emp: 0,
        nMes: 0,
        mesEmp: 0,
        intDetail: [],
      };
      const monthEnded = new Date(y, m + 1, 0) <= today;
      let eaLabel = '';
      if (monthEnded) {
        if (y === startY && m === startM && startsAfter1st) eaLabel = 'EA 0';
        else {
          eaIdx += 1;
          eaLabel = `EA ${String(eaIdx).padStart(2, '0')}`;
        }
      }
      rows.push({
        y,
        m,
        nbJ: b.nbJ,
        nSam: b.nSam,
        nDim: b.nDim,
        nFer: b.nFer,
        nCon: b.nCon,
        nInt: b.nInt,
        ded: b.ded,
        emp: b.emp,
        nMes: b.nMes,
        mesEmp: b.mesEmp,
        intDetail: b.intDetail.join('-') || '—',
        eaLabel,
      });
      cur.setMonth(cur.getMonth() + 1);
    }
  }

  return {
    dl,
    os,
    today,
    dateMes,
    finAff,
    groupes,
    consumed,
    executionRestant,
    executionDepasse,
    consumedExec,
    totalExec,
    mesDuree,
    mesUnite,
    mesConsumed: mes[mesUnite] || 0,
    mesRestant,
    mes,
    rows,
    estEnArret,
    eligible,
    jm,
  };
}

function escHtml(val: unknown): string {
  return String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildInasepDelaySheetHtml(data: PcProjectV2): string {
  const comp = computeDelaySheetTable(data);
  const dl = comp.dl;
  const info = data.infosAdministratives || {};
  const base = Number(dl.base) || 0;
  const unite = dl.unite || 'JO';
  const os = dl.os || '';
  const fmtFrDate = (s: string) => {
    if (!s) return '—';
    const m = String(s).match(/(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : s;
  };

  const rows = comp.rows;
  const sumJ = rows.reduce((s, r) => s + r.nbJ, 0);
  const sumSam = rows.reduce((s, r) => s + r.nSam, 0);
  const sumDim = rows.reduce((s, r) => s + r.nDim, 0);
  const sumFer = rows.reduce((s, r) => s + r.nFer, 0);
  const sumCon = rows.reduce((s, r) => s + r.nCon, 0);
  const sumInt = rows.reduce((s, r) => s + r.nInt, 0);
  const sumDed = rows.reduce((s, r) => s + r.ded, 0);
  const sumEmp = rows.reduce((s, r) => s + r.emp, 0);

  const arrets = dl.arrets || [];
  let suspHtml = '';
  let reprHtml = '';
  arrets.forEach((a, i) => {
    suspHtml += `<div>${i + 1}) ${escHtml(fmtFrDate(a.dateDebut))}</div>`;
    reprHtml += `<div>${i + 1}) ${escHtml(fmtFrDate(a.dateReprise || ''))}</div>`;
  });
  if (!suspHtml) suspHtml = '—';
  if (!reprHtml) reprHtml = '—';

  const items: Array<{ kind: 'yr' | 'row'; year: number; html: string; heightMm: number }> = [];
  let prevYear = -1;
  for (const r of rows) {
    if (r.y !== prevYear) {
      prevYear = r.y;
      items.push({
        kind: 'yr',
        year: r.y,
        html: `<tr><td colspan="11" class="yr">${r.y}</td></tr>`,
        heightMm: 4.9,
      });
    }
    const empty = r.nbJ === 0;
    const ded = empty ? '' : String(r.ded);
    const emp = empty ? '' : String(r.emp);
    const empClass = `num${!empty && r.emp > 0 ? ' emp' : ''}`;
    const { lines } = getMonthObservationLines(r, dl, false);
    const obsHtml = lines.map(escHtml).join('<br>');
    const det = empty ? '' : r.intDetail || '';
    const detLines = det ? Math.ceil(det.length / 35) : 1;
    const obsLines =
      lines.length > 0
        ? lines.reduce((acc, l) => acc + Math.max(1, Math.ceil(l.length / 20)), 0)
        : 1;
    const heightMm = Math.max(4.8, detLines * 2.85 + 1.2, obsLines * 3.4 + 1.2);
    items.push({
      kind: 'row',
      year: r.y,
      html:
        `<tr><td class="mois">${MOIS_FR[r.m]}</td>` +
        `<td>${empty ? '' : r.nbJ}</td>` +
        `<td>${empty ? '' : r.nSam}</td>` +
        `<td>${empty ? '' : r.nDim}</td>` +
        `<td>${empty ? '' : r.nFer}</td>` +
        `<td>${empty ? '' : r.nCon}</td>` +
        `<td class="det">${escHtml(det)}</td>` +
        `<td>${empty ? '' : r.nInt}</td>` +
        `<td class="ded">${ded}</td>` +
        `<td class="${empClass}">${emp}</td>` +
        `<td class="obs">${obsHtml}</td></tr>`,
      heightMm,
    });
  }

  const totRowHtml =
    `<tr class="tot"><td class="mois">TOTAUX</td><td>${sumJ}</td><td>${sumSam}</td><td>${sumDim}</td><td>${sumFer}</td><td>${sumCon}</td><td>—</td><td>${sumInt}</td><td class="ded">${sumDed}</td><td class="num emp">${sumEmp}</td><td></td></tr>`;

  const mesDuree = Number(dl.mesDuree) || 0;
  const mesUnite = dl.mesUnite || 'JC';
  let drestCount = 1;
  let drestHtml = `<tr class="drest"><td colspan="9" class="drest-l">Délai restant exécution :</td><td class="drest-n${comp.executionRestant.JO < 0 ? ' neg' : ''}">${comp.executionRestant.JO}</td><td class="drest-u">JO</td></tr>`;
  if (comp.executionRestant.JC !== 0 || comp.groupes.JC > 0) {
    drestCount += 1;
    drestHtml += `<tr class="drest"><td colspan="9" class="drest-l"></td><td class="drest-n${comp.executionRestant.JC < 0 ? ' neg' : ''}">${comp.executionRestant.JC}</td><td class="drest-u">JC</td></tr>`;
  }
  if (mesDuree > 0) {
    drestCount += 1;
    drestHtml += `<tr class="drest"><td colspan="9" class="drest-l">Délai restant mise en service :</td><td class="drest-n${comp.mesRestant < 0 ? ' neg' : ''}">${comp.mesRestant}</td><td class="drest-u">${escHtml(mesUnite)}</td></tr>`;
  }

  const summaryHtml = totRowHtml + drestHtml;
  const summaryH = 5.3 + drestCount * 6.2;
  const baseUrl = import.meta.env?.BASE_URL || '/';
  const logoSrc =
    typeof window !== 'undefined'
      ? new URL(`${baseUrl}assets/inasep-logo.png`, document.baseURI || window.location.href).href
      : `${baseUrl}assets/inasep-logo.png`;

  const hdrRight = `<div class="hdr-r"><img src="${escHtml(logoSrc)}" alt="INASEP"><span class="nom">Intercommunale Namuroise de Services Publics</span><span class="sub">S.C.R.L – Association de Communes</span><span class="sub">Parc industriel | Rue des Viaux 1b | 5100 Naninne</span><span class="sub">Tél. : 081 40 75 11 | Fax : 081 40 75 75</span><span class="sub">www.inasep.be | info@inasep.be</span></div>`;
  const hdrLeft = `<div class="hdr-l"><div class="admin-row"><span class="lbl">Maître d’ouvrage :</span><span class="val">${escHtml(info.mo || 'I.N.A.S.E.P.')}</span></div><div class="admin-row"><span class="lbl">Auteur de projet :</span><span class="val">${escHtml(info.auteur || 'I.N.A.S.E.P.')}</span></div><div class="admin-row"><span class="lbl">Travaux de :</span><span class="val">${escHtml(info.intitule || data.nomProjet || '')}</span></div><div class="admin-row"><span class="lbl">Entrepreneur :</span><span class="val">${escHtml(info.entrepreneur || '')}</span></div><div class="admin-row"><span class="lbl">N° de marché :</span><span class="val">${escHtml(info.marche || '')}</span></div><div class="admin-row"><span class="lbl">Lieu des travaux :</span><span class="val">${escHtml(info.lieu || '')}</span></div></div>`;

  let prolHtml = '';
  let prolRows = 0;
  const prolSum = { JO: 0, JC: 0 };
  (dl.delaisCompl || []).forEach((c) => {
    const val = Number(c.valeur ?? c.duree) || 0;
    const u: PcDelayUnit = c.unite === 'JC' ? 'JC' : 'JO';
    prolSum[u] += val;
  });
  (['JO', 'JC'] as const).forEach((u) => {
    if (prolSum[u]) {
      prolRows += 1;
      prolHtml += `<div class="prol">+${prolSum[u]} ${u}</div>`;
    }
  });

  let dlBlock = '<div class="dl">';
  dlBlock += `<div class="dl-row"><span class="dl-l">Délai d’exécution :</span><span class="dl-r">${base} ${escHtml(unite)}</span></div>`;
  if (prolHtml) dlBlock += `<div class="dl-row"><span class="dl-l">Prolongation(s) :</span><span class="dl-r">${prolHtml}</span></div>`;
  dlBlock += `<div class="dl-row"><span class="dl-l">Ordre de commencement :</span><span class="dl-r">${escHtml(fmtFrDate(os))}</span></div>`;
  if (suspHtml !== '—') dlBlock += `<div class="dl-row"><span class="dl-l">Suspension délai :</span><span class="dl-r">${suspHtml}</span></div>`;
  if (reprHtml !== '—') dlBlock += `<div class="dl-row"><span class="dl-l">Reprise délai :</span><span class="dl-r">${reprHtml}</span></div>`;
  dlBlock += '</div>';

  const dlH = 8.5 + prolRows * 4.2 + (arrets.length > 0 ? arrets.length * 7.7 + 0.8 : 0) + 2;
  const hdrH = 44.5 + ((info.intitule || data.nomProjet || '').length > 46 ? 3.5 : 0);
  const maxFirst = Math.max(45, 275 - hdrH - dlH - 38 - 7);
  const maxNext = Math.max(55, 275 - hdrH - 38 - 7);

  const pages: Array<{ includeDl: boolean; tbodyHtml: string; includeSummary: boolean }> = [];
  let cursor = 0;
  if (items.length === 0) {
    pages.push({ includeDl: true, tbodyHtml: '', includeSummary: true });
  } else {
    while (cursor < items.length) {
      const first = pages.length === 0;
      const limit = first ? maxFirst : maxNext;
      let acc = 0;
      let body = '';
      if (!first && items[cursor].kind === 'row') {
        body += `<tr><td colspan="11" class="yr">${items[cursor].year} (suite)</td></tr>`;
        acc += 4.9;
      }
      while (cursor < items.length) {
        const it = items[cursor];
        if (it.kind === 'yr') {
          const nextIt = items[cursor + 1];
          const pairH = it.heightMm + (nextIt ? nextIt.heightMm : 0);
          if (acc > 0 && acc + pairH > limit) break;
        }
        if (acc > 0 && acc + it.heightMm > limit) break;
        body += it.html;
        acc += it.heightMm;
        cursor += 1;
      }
      if (cursor >= items.length) {
        if (acc + summaryH + 13.5 <= limit) {
          pages.push({ includeDl: first, tbodyHtml: body, includeSummary: true });
        } else {
          pages.push({ includeDl: first, tbodyHtml: body, includeSummary: false });
          pages.push({ includeDl: false, tbodyHtml: '', includeSummary: true });
        }
      } else {
        pages.push({ includeDl: first, tbodyHtml: body, includeSummary: false });
      }
    }
  }

  const totalPages = pages.length;
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>Feuille de délais INASEP</title><style>*{margin:0;padding:0;box-sizing:border-box;}body{font-family:Arial,Helvetica,sans-serif;font-size:9pt;color:#000;background:#cbd5e1;padding:12px 0;font-variant-numeric:tabular-nums;}.page{width:210mm;height:297mm;margin:0 auto 14px auto;padding:10mm;background:#fff;box-shadow:0 8px 26px rgba(15,23,42,0.22);display:flex;flex-direction:column;overflow:hidden;}.page:last-child{margin-bottom:0;}.hdr{display:flex;align-items:flex-start;justify-content:space-between;margin-bottom:2.5mm;padding-bottom:2mm;border-bottom:0.75pt solid #000;gap:4mm;}.hdr-l{flex:1;font-size:9pt;font-family:Arial,Helvetica,sans-serif;}.hdr-l .admin-row{display:flex;gap:2mm;line-height:1.5;}.hdr-l .lbl{font-weight:400;min-width:29mm;white-space:nowrap;}.hdr-l .val{font-weight:700;}.hdr-r{text-align:right;flex-shrink:0;line-height:1.15;}.hdr-r img{height:18mm;width:auto;object-fit:contain;display:block;margin-bottom:1mm;margin-left:auto;}.hdr-r .nom{font-family:"Century Gothic","Trebuchet MS",Arial,sans-serif;font-size:8.5pt;font-weight:700;color:#0B4499;display:block;}.hdr-r .sub{font-family:"Century Gothic","Trebuchet MS",Arial,sans-serif;font-size:6.5pt;color:#0B4499;display:block;}.titre{text-align:center;font-size:13pt;font-weight:700;font-family:Verdana,Arial,sans-serif;color:#000;margin-bottom:2mm;}.dl{margin-bottom:2mm;font-size:9pt;font-family:Arial,Helvetica,sans-serif;}.dl-row{display:flex;gap:2mm;margin-bottom:0.4mm;align-items:baseline;}.dl-l{min-width:39mm;white-space:nowrap;font-weight:400;text-align:right;}.dl-r{font-weight:400;}.prol{font-weight:700;line-height:1.4;}table.cal{width:100%;border-collapse:collapse;font-size:8.5pt;margin-bottom:1.5mm;table-layout:fixed;font-variant-numeric:tabular-nums;}table.cal th{background:#fff;color:#000;text-align:center;vertical-align:middle;padding:0.8mm 0.4mm;border:0.75pt solid #000;font-size:7pt;font-family:Arial,Helvetica,sans-serif;line-height:1.1;font-weight:400;}table.cal thead tr:first-child th{height:31mm;}table.cal thead tr:nth-child(2) th{height:5mm;}table.cal th.thl{text-align:center;}table.cal th.rot{writing-mode:vertical-rl;transform:rotate(180deg);white-space:normal;padding:1.5mm 0.4mm;vertical-align:middle;text-align:center;line-height:1.1;font-size:7pt;}table.cal td{border:0.75pt solid #000;padding:0.45mm 0.4mm;text-align:center;vertical-align:middle;font-size:8.5pt;font-family:Arial,Helvetica,sans-serif;color:#000;overflow:hidden;}table.cal td.mois{text-align:center;white-space:normal;font-size:8.5pt;line-height:1.2;padding:0.45mm;font-weight:400;}table.cal td.det{font-size:7pt;font-family:Arial,Helvetica,sans-serif;white-space:normal;word-break:break-word;line-height:1.15;}table.cal td.ded{font-weight:700;}table.cal td.num.emp{font-weight:700;}table.cal td.obs{text-align:left;padding-left:1mm;font-size:8pt;white-space:normal;line-height:1.2;}table.cal tr.yr td,table.cal td.yr{font-weight:700;text-align:left;padding:0.4mm 1mm;font-size:9pt;border:0.75pt solid #000;background:#fff;}table.cal tr.tot td{font-weight:700;border:0.75pt solid #000;text-align:center;font-size:8.5pt;background:#fff;padding:0.65mm 0.4mm;}table.cal tr.tot td.mois{text-align:center;}table.cal tr.drest td{border:none;background:#fff;padding:0.75mm 0.4mm;}table.cal tr.drest:first-of-type td{border-top:0.75pt solid #000;}table.cal td.drest-l{font-size:8.5pt;font-family:Arial,Helvetica,sans-serif;text-align:right;white-space:nowrap;font-weight:700;padding-right:1mm;}table.cal td.drest-n{font-size:11pt;font-family:Arial,Helvetica,sans-serif;text-align:center;font-weight:700;}table.cal td.drest-n.neg{color:#c00;}table.cal td.drest-u{font-size:8.5pt;font-family:Arial,Helvetica,sans-serif;text-align:left;white-space:nowrap;padding-left:1.5mm;}.sig-spacer{flex:1 1 auto;min-height:2mm;}.page-bottom{flex:0 0 auto;page-break-inside:avoid;break-inside:avoid;}.sigs{display:grid;grid-template-columns:1fr 1fr;gap:8mm;}.sig{font-size:9.5pt;font-family:Calibri,Arial,Helvetica,sans-serif;}.sig .st{font-weight:400;margin-bottom:8mm;}.sig .sl{border-bottom:0.75pt solid #000;}.page-num{margin-top:2mm;text-align:right;font-family:Arial,Helvetica,sans-serif;font-size:8pt;color:#333;}@page{size:A4 portrait;margin:0;}@media print{body{background:#fff;padding:0;-webkit-print-color-adjust:exact;print-color-adjust:exact;}.page{width:210mm;height:296.5mm;margin:0;padding:10mm;box-shadow:none;}.page:not(:last-child){page-break-after:always;break-after:page;}}</style></head><body>${pages
    .map((p, idx) => {
      const tbody = `${p.tbodyHtml ? `<tbody>${p.tbodyHtml}</tbody>` : ''}${
        p.includeSummary ? `<tbody>${summaryHtml}</tbody>` : ''
      }`;
      const sigs =
        idx === totalPages - 1
          ? '<div class="sigs"><div class="sig"><div class="st">Vu par l’entrepreneur :</div><div class="sl"></div></div><div class="sig"><div class="st">Dressé par le contrôleur de travaux :</div><div class="sl"></div></div></div>'
          : '';
      return `<div class="page"><div class="hdr">${hdrLeft}${hdrRight}</div><div class="titre">CALCUL DU DÉLAI D’EXÉCUTION</div>${
        p.includeDl ? dlBlock : ''
      }<table class="cal"><colgroup><col style="width:24mm"><col style="width:10mm"><col style="width:8mm"><col style="width:12mm"><col style="width:12mm"><col style="width:11mm"><col><col style="width:10mm"><col style="width:11mm"><col style="width:12mm"><col style="width:31mm"></colgroup><thead><tr><th class="thl" rowspan="2" style="min-width:18mm">MOIS<br>ANNÉE</th><th class="rot" rowspan="2">NOMBRE DE<br>JOURS CALENDRIER</th><th class="rot" rowspan="2">NOMBRE DE<br>SAMEDI</th><th class="rot" rowspan="2">NOMBRE DE<br>DIMANCHE</th><th class="rot" rowspan="2">NOMBRE DE<br>JOURS FÉRIÉS</th><th class="rot" rowspan="2">NOMBRE DE JOURS<br>VACANCES ANNUELLES</th><th colspan="2">NOMBRE DE JOURS D’INTÉMPÉRIES</th><th class="rot" rowspan="2">NOMBRE TOTAL<br>J. À DÉDUIRE</th><th class="rot" rowspan="2">NOMBRE TOTAL<br>J. EMPLOYÉS</th><th class="thl" rowspan="2" style="min-width:20mm">SUSPENSIONS<br>REPRISES<br>OBSERVATIONS</th></tr><tr><th>DÉTAIL</th><th>TOTAL</th></tr></thead>${tbody}</table><div class="sig-spacer"></div><div class="page-bottom">${sigs}<div class="page-num">Page ${
        idx + 1
      } sur ${totalPages}</div></div></div>`;
    })
    .join('')}</body></html>`;
}

export function printHtmlIframe(html: string): void {
  const prev = document.getElementById('inasep-print-iframe');
  if (prev) prev.remove();
  const iframe = document.createElement('iframe');
  iframe.id = 'inasep-print-iframe';
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  document.body.appendChild(iframe);
  iframe.onload = () => {
    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {
        // ignore sandbox block
      }
      setTimeout(() => iframe.remove(), 60000);
    }, 150);
  };
  iframe.srcdoc = html;
}

export function getLegalAndWalloonHolidaysForYear(year: number) {
  return getWalloonHolidaysForYear(year).map((h) => ({
    date: new Date(`${h.date}T00:00:00`),
    iso: h.date,
    label: h.name,
  }));
}

function parseFrNum(raw: unknown): number {
  if (raw == null || raw === '') return 0;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  let s = String(raw).trim().replace(/\u00A0/g, ' ').replace(/\s+/g, '');
  if (!s) return 0;
  const hasC = s.includes(',');
  const hasD = s.includes('.');
  if (hasC && hasD) {
    s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (hasC) {
    s = s.replace(',', '.');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

function findColIdx(headers: unknown[], candidates: string[], required = true): number {
  const norm = (s: unknown) =>
    String(s ?? '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const normed = headers.map(norm);
  for (const c of candidates) {
    const nc = norm(c);
    const i = normed.findIndex((h) => h === nc);
    if (i >= 0) return i;
  }
  for (const c of candidates) {
    const nc = norm(c);
    const i = normed.findIndex((h) => h.includes(nc));
    if (i >= 0) return i;
  }
  if (required) throw new Error(`Colonne Excel introuvable : ${candidates.join(' / ')}`);
  return -1;
}

export function parseExcel3PBuffer(
  buffer: ArrayBuffer,
  fileName: string
): {
  infos: Partial<PcProjectV2['infosAdministratives']>;
  marche3P: PcPosteItem[];
  nomProjet: string;
} {
  const wb = XLSX.read(new Uint8Array(buffer), { type: 'array' });
  const infoSheetName =
    wb.SheetNames.find((n) => /aper|vua|info|synt/i.test(n)) || wb.SheetNames[0];
  const posteSheetName =
    wb.SheetNames.find((n) => /post|bordereau|metre|métré|3p/i.test(n)) ||
    wb.SheetNames[1] ||
    wb.SheetNames[0];

  const infoRows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[infoSheetName], {
    header: 1,
    defval: '',
  });
  const normLbl = (s: unknown) =>
    String(s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[''`]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const infos: Partial<PcProjectV2['infosAdministratives']> = {};
  infoRows.forEach((row) => {
    if (!row || row.length < 2) return;
    const k = normLbl(row[0]);
    const v = String(row[1] ?? '').trim();
    if (!k || !v) return;
    if ((k === 'marche' || k.startsWith('marche ') || k.includes('objet du marche')) && !k.includes('reference') && !k.includes('ref')) {
      infos.intitule = v;
    } else if (k === 'reference' || k.startsWith('reference ') || k.includes('n  dossier') || k.includes('n° dossier')) {
      infos.marche = v;
    } else if (k === 'lieu' || k === 'lieu des travaux') {
      infos.lieu = v;
    } else if (
      k === 'pouvoir adjudicateur' ||
      k.startsWith('pouvoir adjudicateur') ||
      k.includes('maitre d ouvrage') ||
      k.includes('commanditaire')
    ) {
      infos.mo = v;
    } else if (
      k === 'adjudicataire' ||
      k.startsWith('adjudicataire ') ||
      k.includes('soumissionnaire') ||
      k.includes('titulaire du marche') ||
      k.includes('entrepreneur')
    ) {
      infos.entrepreneur = v;
    } else if (
      k === 'auteur de projet' ||
      k.startsWith('auteur de projet') ||
      k.includes('fonctionnaire dirigeant') ||
      k.includes('chef de projet')
    ) {
      infos.auteur = v;
    }
  });

  const detectHeader = (rows: unknown[][]) => {
    for (let i = 0; i < Math.min(rows.length, 100); i++) {
      const row = rows[i] || [];
      const line = row.map((c) => normLbl(c)).join(' | ');
      if (
        /description|designation|libelle|intitule/.test(line) &&
        /unite|\bu\b|pu|prix unitaire|q prev|qte prev|quantite/.test(line)
      ) {
        const mc = {
          n: findColIdx(row, ['N°', 'No', 'N', 'N° poste', 'Poste', 'Numéro', 'Numero'], false),
          r: findColIdx(row, ['Réf', 'Réf.', 'Référence', 'Reference', 'Ref', 'Ref.', 'Art', 'Article', 'CCT', 'Qualiroutes'], false),
          d: findColIdx(row, ['Description', 'Désignation', 'Designation', 'Libellé', 'Intitulé'], true),
          u: findColIdx(row, ['Unité', 'Unite', 'Unit', 'U'], true),
          q: findColIdx(row, ['Q. prév', 'Q. prév.', 'Q prév', 'Qté prév', 'Qté prévue', 'Qte prevue', 'Quantité prévue', 'Quantite prevue', 'Quantité', 'Quantite', 'Qté'], true),
          pu: findColIdx(row, ['PU', 'P.U.', 'P.U', 'Prix unitaire', 'Prix Unit.', 'Prix unitaire HT', 'Prix'], true),
          rem: findColIdx(row, ['Remarques MR', 'Remarque MR', 'Remarques', 'Remarque', 'Précisions', 'Precisions', 'Observations'], false),
        };
        return { hIdx: i, mc };
      }
    }
    return null;
  };

  const candidates = [posteSheetName, ...wb.SheetNames.filter((n) => n !== posteSheetName)];
  let sheetRows: unknown[][] = [];
  let hIdx = -1;
  let mc: { n: number; r: number; d: number; u: number; q: number; pu: number; rem: number } | null = null;
  for (const name of candidates) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, defval: '' });
    try {
      const found = detectHeader(rows);
      if (found) {
        sheetRows = rows;
        hIdx = found.hIdx;
        mc = found.mc;
        break;
      }
    } catch {
      // try next sheet
    }
  }
  if (!mc) throw new Error('En-tête des postes introuvable dans la feuille Excel.');
  if (mc.n < 0 && mc.r < 0) throw new Error('Colonne N° / Réf. introuvable dans la feuille des postes.');

  const postes: PcPosteItem[] = [];
  for (let i = hIdx + 1; i < sheetRows.length; i++) {
    const row = sheetRows[i] || [];
    if (row.length < 4) continue;
    const rawN = mc.n >= 0 ? String(row[mc.n] ?? '').trim() : '';
    const rawR = mc.r >= 0 ? String(row[mc.r] ?? '').trim() : '';
    const cleanN = rawN && rawN !== 'undefined' ? rawN : '';
    const cleanR = rawR && rawR !== 'undefined' ? rawR.replace(/\s+/g, '').replace(/[;,]+$/g, '') : '';
    const id = cleanN || cleanR;
    const desc = String(row[mc.d] ?? '').trim();
    const u = String(row[mc.u] ?? '').trim();
    const qte = parseFrNum(row[mc.q]);
    const pu = parseFrNum(row[mc.pu]);
    const rem = mc.rem >= 0 ? String(row[mc.rem] ?? '').trim() : '';
    if (id && desc && !/^(sous[- ]?total|total\b)/i.test(desc) && id !== 'N°' && id !== 'Réf') {
      postes.push({
        id,
        ...(cleanR ? { ref: cleanR } : {}),
        ...(rem && rem !== 'undefined' ? { remarques: rem } : {}),
        desc,
        u,
        qte,
        pu,
      });
    }
  }
  if (!postes.length) throw new Error('Aucun poste exploitable trouvé dans la feuille Excel.');

  const marche = (infos.marche || '').trim();
  const lieu = (infos.lieu || '').trim().split(/[-,]/)[0].trim();
  const nomProjet =
    (marche && lieu ? `${marche}_${lieu}` : marche || lieu || '')
      .replace(/[^\w\-]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '') ||
    fileName.split('.')[0].replace(/[^\w\-]/g, '_');

  return { infos, marche3P: postes, nomProjet };
}

export function normalizePcTroncon(t: Partial<PcTronconV2>, idx = 0): PcTronconV2 {
  const dn = Number(t.dn) || 300;
  return {
    ref: String(t.ref || `L${idx + 1}`),
    ordreEncodage: typeof t.ordreEncodage === 'number' ? t.ordreEncodage : idx + 1,
    de: String(t.de || ''),
    a: String(t.a || ''),
    long: Number(t.long) || 0,
    p_amo: Number(t.p_amo) || 0,
    p_ava: Number(t.p_ava) || 0,
    sf: Number(t.sf) || 0,
    fond: Number(t.fond) || 0,
    rev: Number(t.rev) ?? 0.3,
    epExist: Number(t.epExist) || 0,
    natureTuyau: String(t.natureTuyau || 'BA'),
    dn,
    diamExt: Number(t.diamExt) || dn,
    milieu: String(t.milieu || 'TN'),
    remblaiType: String(t.remblaiType || 'Terrain Naturel'),
    chauxPourcent: Number(t.chauxPourcent) || 0,
    d9000Type: String(t.d9000Type || ''),
    fait: t.fait !== false,
    lt_force: t.lt_force !== undefined && t.lt_force !== null ? Number(t.lt_force) : null,
    insp_porter: Boolean(t.insp_porter),
    insp_qte: t.insp_qte !== undefined && t.insp_qte !== null ? Number(t.insp_qte) : null,
    cet_porter: Boolean(t.cet_porter),
    cet_qte: t.cet_qte !== undefined && t.cet_qte !== null ? Number(t.cet_qte) : null,
    cet_porteeA: t.cet_porteeA,
    rocheux: t.rocheux || null,
    compact: t.compact || null,
    remplacement: t.remplacement || null,
    blindage: t.blindage || null,
    avecEnrobage: Boolean(t.avecEnrobage),
    cvAmo: t.cvAmo
      ? {
          dint: (Number(t.cvAmo.dint) || 0) > 20 ? Number(t.cvAmo.dint) / 1000 : Number(t.cvAmo.dint) || 1,
          h: Number(t.cvAmo.h) || 0,
        }
      : { dint: 1, h: 0 },
    cvAva: t.cvAva
      ? {
          dint: (Number(t.cvAva.dint) || 0) > 20 ? Number(t.cvAva.dint) / 1000 : Number(t.cvAva.dint) || 1,
          h: Number(t.cvAva.h) || 0,
        }
      : { dint: 1, h: 0 },
  };
}

export function buildPcProjectV2FromFirestore(params: {
  project: Project;
  meta: PcDossierMeta | undefined;
  budgetLines: PcBudgetLine[];
  troncons: PcTroncon[];
  carnetStates: PcCarnetState[];
  eaStatements: PcEaStatement[];
  delayEvents: PcDelayEvent[];
  controllerName?: string;
}): PcProjectV2 {
  const {
    project,
    meta,
    budgetLines,
    troncons,
    carnetStates,
    eaStatements,
    delayEvents,
    controllerName,
  } = params;

  const pLines = budgetLines
    .filter((l) => l.projectId === project.id)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const marche3P: PcPosteItem[] = pLines
    .filter((l) => l.kind === '3p')
    .map((l) => ({
      id: l.poste,
      ...(l.ref ? { ref: l.ref } : {}),
      ...(l.code ? { code: l.code } : {}),
      ...(l.remarques ? { remarques: l.remarques } : {}),
      desc: l.libelle,
      u: l.unite,
      qte: l.qtePrevue,
      pu: l.pu,
    }));

  const avenants: PcPosteItem[] = pLines
    .filter((l) => l.kind === 'avenant')
    .map((l) => ({
      id: l.poste,
      ...(l.ref ? { ref: l.ref } : {}),
      ...(l.code ? { code: l.code } : {}),
      ...(l.remarques ? { remarques: l.remarques } : {}),
      ...(l.avenantType ? { type: l.avenantType } : {}),
      desc: l.libelle,
      u: l.unite,
      qte: l.qtePrevue,
      pu: l.pu,
    }));

  const budgetPosteLookup = new Map<string, { desc: string; pu: number }>();
  [...marche3P, ...avenants].forEach((p) => {
    if (p.id && !budgetPosteLookup.has(p.id)) {
      budgetPosteLookup.set(p.id, { desc: p.desc, pu: p.pu });
    }
  });

  const pTroncons: PcTronconV2[] = troncons
    .filter((t) => t.projectId === project.id)
    .sort((a, b) => a.ordreEncodage - b.ordreEncodage)
    .map((t) => ({
      ref: t.ref,
      ordreEncodage: t.ordreEncodage,
      de: t.de,
      a: t.a,
      long: t.long,
      p_amo: t.p_amo,
      p_ava: t.p_ava,
      sf: t.sf,
      fond: t.fond,
      rev: t.rev,
      epExist: t.epExist,
      natureTuyau: t.natureTuyau,
      dn: t.dn,
      diamExt: t.diamExt,
      milieu: t.milieu,
      remblaiType: t.remblaiType,
      chauxPourcent: t.chauxPourcent,
      d9000Type: t.d9000Type,
      fait: t.fait,
      lt_force: t.lt_force,
      insp_porter: t.insp_porter,
      insp_qte: t.insp_qte,
      cet_porter: t.cet_porter,
      cet_qte: t.cet_qte,
      ...(t.cet_porteeA ? { cet_porteeA: t.cet_porteeA } : {}),
      rocheux: t.hasRocheux ? { l: t.rocheuxL, p: t.rocheuxP } : null,
      compact: t.hasCompact ? { l: t.compactL, p: t.compactP } : null,
      remplacement: t.hasRemplacement
        ? { l: t.remplacementL, p: t.remplacementP }
        : null,
      blindage: t.hasBlindage ? { l: t.blindageL, p: t.blindageP } : null,
      avecEnrobage: t.avecEnrobage,
      cvAmo: { dint: t.cvAmoDint, h: t.cvAmoH },
      cvAva: { dint: t.cvAvaDint, h: t.cvAvaH },
    }));

  const pStates = carnetStates.filter((s) => s.projectId === project.id);
  const lignesManuelles: PcCarnetManualLine[] = [];
  const statutsLignes: Record<string, PcCarnetStatut> = {};
  const overrides: Record<string, PcCarnetOverride> = {};
  const cvAutoGeneres: string[] = [];
  const voirieParTroncon: Record<string, Record<string, PcLayerConfig>> = {};
  const voirieExtras: Record<string, PcLayerExtra[]> = {};
  const demolParTroncon: Record<string, Record<string, PcLayerConfig>> = {};
  const demolExtras: Record<string, PcLayerExtra[]> = {};
  const justificationsCumul: Record<string, string> = {};
  const observationsOverrides: Record<string, string> = {};
  const eaDetailsMap = new Map<string, PcEaDetailPoste[]>();

  pStates.forEach((s) => {
    if (s.stateType === 'manual_line') {
      lignesManuelles.push({
        id: s.key,
        posteId: s.posteId,
        libelle: s.libelle,
        unite: s.unite,
        quantite: s.quantite,
        detailFormule: s.formuleTxt,
        porteeA: s.porteeA || null,
      });
    } else if (s.stateType === 'statut_ligne') {
      const hasSnap = s.valNum === 1 || (s.valNum === 0 && s.qteSnapshot !== 0);
      statutsLignes[s.key] = {
        porteeA: s.porteeA || null,
        coche: s.coche,
        deverrouille: s.deverrouille,
        ...(hasSnap ? { qteSnapshot: s.qteSnapshot } : {}),
        ...(s.posteIdSnapshot ? { posteIdSnapshot: s.posteIdSnapshot } : {}),
        ...(s.annotation ? { annotation: s.annotation } : {}),
        ...(s.formuleSupplement ? { formuleSupplement: s.formuleSupplement } : {}),
      };
    } else if (s.stateType === 'override') {
      overrides[s.key] = {
        ...(s.posteId ? { posteId: s.posteId } : {}),
        ...(s.coche ? { quantite: s.quantite } : {}),
        ...(s.annotation ? { annotation: s.annotation } : {}),
        ...(s.formuleSupplement ? { formuleSupplement: s.formuleSupplement } : {}),
        ...(s.ignored ? { _ignore: true } : {}),
      };
    } else if (s.stateType === 'cv_auto') {
      cvAutoGeneres.push(s.key);
    } else if (s.stateType === 'voirie_config' || s.stateType === 'demolition_config') {
      const splitIdx = s.key.indexOf('::');
      const keyRef = splitIdx >= 0 ? s.key.slice(0, splitIdx) : '';
      const keyLayer = splitIdx >= 0 ? s.key.slice(splitIdx + 2) : '';
      const tRef = (s.textValue || keyRef || '').trim();
      const layerKey = (s.layerKey || keyLayer || '').trim();
      const mask = Number(s.valNum2) || 0;
      const hasMask = (mask & 8) !== 0;
      const hasL = hasMask ? (mask & 1) !== 0 : s.l !== 0 || Boolean(s.lExpr);
      const hasW = hasMask ? (mask & 2) !== 0 : s.w !== 0 || Boolean(s.wExpr);
      const hasE = hasMask ? (mask & 4) !== 0 : s.e !== 0 || Boolean(s.eExpr);
      const hasQte = s.valNum === 1 || (s.valNum === 0 && s.quantite !== 0);
      const targetParTroncon = s.stateType === 'voirie_config' ? voirieParTroncon : demolParTroncon;
      const targetExtras = s.stateType === 'voirie_config' ? voirieExtras : demolExtras;

      if (s.layerKey === '__extra__' || layerKey.startsWith('__extra__')) {
        if (tRef) {
          if (!targetExtras[tRef]) targetExtras[tRef] = [];
          targetExtras[tRef].push({
            id: s.libelle || keyLayer.replace(/^__extra__/, '') || `ex_${targetExtras[tRef].length + 1}`,
            posteId: s.posteId || null,
            ...(hasL ? { l: s.l } : {}),
            ...(hasW ? { w: s.w } : {}),
            ...(hasE ? { e: s.e } : {}),
            ...(s.lExpr ? { lExpr: s.lExpr } : {}),
            ...(s.wExpr ? { wExpr: s.wExpr } : {}),
            ...(s.eExpr ? { eExpr: s.eExpr } : {}),
            ...(hasQte ? { qte: s.quantite } : {}),
          });
        }
      } else if (tRef && layerKey) {
        if (!targetParTroncon[tRef]) targetParTroncon[tRef] = {};
        targetParTroncon[tRef][layerKey] = {
          posteId: s.posteId || null,
          detache: Boolean(s.coche),
          ...(hasL ? { l: s.l } : {}),
          ...(hasW ? { w: s.w } : {}),
          ...(hasE ? { e: s.e } : {}),
          ...(s.lExpr ? { lExpr: s.lExpr } : {}),
          ...(s.wExpr ? { wExpr: s.wExpr } : {}),
          ...(s.eExpr ? { eExpr: s.eExpr } : {}),
          ...(hasQte ? { qte: s.quantite } : {}),
        };
      }
    } else if (s.stateType === 'justif_cumul') {
      justificationsCumul[s.posteId || s.key] = s.textValue;
    } else if (s.stateType === 'observation_override') {
      observationsOverrides[s.key] = s.textValue;
    } else if (s.stateType === 'ea_detail') {
      const arr = eaDetailsMap.get(s.key) || [];
      const matchedPoste = budgetPosteLookup.get(s.posteId);
      const resolvedPu =
        s.valNum > 0
          ? s.valNum
          : matchedPoste && matchedPoste.pu > 0
          ? matchedPoste.pu
          : s.quantite !== 0 && s.valNum2 !== 0
          ? Math.round((s.valNum2 / s.quantite) * 10000) / 10000
          : 0;
      arr.push({
        posteId: s.posteId,
        posteLabel: s.libelle || matchedPoste?.desc || undefined,
        qte: s.quantite,
        qteOrigine: s.qteSnapshot,
        pu: resolvedPu,
        montant: s.valNum2,
      });
      eaDetailsMap.set(s.key, arr);
    }
  });

  const pEas = eaStatements
    .filter((ea) => ea.projectId === project.id)
    .sort((a, b) => a.numero - b.numero)
    .map((ea) => ({
      id: ea.id,
      numero: ea.numero,
      indice: ea.indice || `EA ${String(ea.numero).padStart(2, '0')}`,
      date: ea.date,
      montant: ea.montant,
      statut: ea.statut,
      remarque: ea.note,
      detailParPoste:
        ea.detailParPoste && ea.detailParPoste.length > 0
          ? ea.detailParPoste
          : eaDetailsMap.get(ea.id) || [],
    }));

  const pDelays = delayEvents.filter((ev) => ev.projectId === project.id);
  const joursMarques: Record<string, string> = {};
  const delaisCompl: PcDelaiCompl[] = [];
  const arrets: PcDelaiArret[] = [];

  for (const ev of pDelays) {
    if (ev.kind === 'prolongation') {
      delaisCompl.push({
        valeur: ev.durationDays,
        duree: ev.durationDays,
        unite: ev.unite,
        motif: ev.motif,
      });
    } else if (ev.kind === 'arret' && ev.startDate) {
      arrets.push({
        dateDebut: ev.startDate,
        ...(ev.endDate ? { dateReprise: ev.endDate } : {}),
        motif: ev.motif,
      });
    } else if (ev.startDate) {
      const start = new Date(`${ev.startDate}T00:00:00`);
      const end = new Date(`${(ev.endDate || ev.startDate)}T00:00:00`);
      if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime())) {
        for (let d = new Date(start), guard = 0; d <= end && guard < 365; d.setDate(d.getDate() + 1), guard++) {
          joursMarques[formatIsoYmd(d)] = ev.kind;
        }
      }
    }
  }

  return {
    nomProjet: project.code || project.name,
    pseudo: meta?.pseudo || '',
    infosAdministratives: {
      intitule: project.name,
      mo: meta?.mo || 'I.N.A.S.E.P.',
      auteur: meta?.auteur || 'I.N.A.S.E.P.',
      entrepreneur: meta?.entrepriseNom || '',
      marche: project.code,
      lieu: project.commune,
      controleur: meta?.controleur || meta?.preposeSurveillance || controllerName || '',
      entrepriseAdresse: meta?.entrepriseAdresse || '',
      adresseChantier: meta?.adresseChantier || '',
      horaireDebut: meta?.horaireDebut || '07:30',
      horaireFin: meta?.horaireFin || '16:00',
      notes: meta?.notesAdmin || '',
    },
    marche3P,
    avenants,
    tronconsEgout: pTroncons,
    compteurTroncons: meta?.compteurTroncons ?? pTroncons.length,
    ordreTroncons: meta?.ordreTroncons ?? pTroncons.length,
    carnetMesurage: {
      lignesManuelles,
      statutsLignes,
      overrides,
      cvAutoGeneres,
    },
    historiqueEA: pEas,
    delais: {
      os: meta?.osDate || project.startDate || '',
      base: meta?.baseDelai ?? 60,
      unite: meta?.uniteDelai || 'JO',
      finCalendrier: meta?.finCalendrier || '',
      joursMarques,
      delaisCompl,
      arrets,
      mesDuree: meta?.mesDuree ?? 0,
      mesUnite: meta?.mesUnite || 'JO',
      dateMes: meta?.dateMes || '',
      observationsOverrides,
    },
    configVoirie: { parTroncon: voirieParTroncon, extras: voirieExtras },
    configDemolition: { parTroncon: demolParTroncon, extras: demolExtras },
    justificationsCumul,
  };
}

export function mapPcTronconV2ToFirestore(
  projectId: string,
  t: PcTronconV2,
  idx: number
): PcTroncon {
  const safeRef = String(t.ref || `L${idx + 1}`).trim().slice(0, 40) || `L${idx + 1}`;
  const cleanRef = safeRef.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeProj = String(projectId || 'proj').replace(/[^a-zA-Z0-9_-]/g, '-');
  const id = `pctr-${safeProj}-${cleanRef || idx}`.slice(0, 128) || `pctr-${idx}`;
  return {
    id,
    projectId,
    ref: safeRef,
    ordreEncodage:
      typeof t.ordreEncodage === 'number' && Number.isFinite(t.ordreEncodage)
        ? Math.max(0, Math.min(100000, Math.round(t.ordreEncodage)))
        : Math.max(0, Math.min(100000, idx + 1)),
    de: t.de || '',
    a: t.a || '',
    long: Number(t.long) || 0,
    p_amo: Number(t.p_amo) || 0,
    p_ava: Number(t.p_ava) || 0,
    sf: Number(t.sf) || 0,
    fond: Number(t.fond) || 0,
    rev: Number(t.rev) || 0,
    epExist: Number(t.epExist) || 0,
    natureTuyau: t.natureTuyau || 'BA',
    dn: Number(t.dn) || 300,
    diamExt: Number(t.diamExt) || Number(t.dn) || 300,
    milieu: t.milieu || 'TN',
    remblaiType: t.remblaiType || 'Terrain Naturel',
    chauxPourcent: Number(t.chauxPourcent) || 0,
    d9000Type: t.d9000Type || '',
    fait: t.fait !== false,
    lt_force: t.lt_force,
    insp_porter: Boolean(t.insp_porter),
    insp_qte: t.insp_qte,
    cet_porter: Boolean(t.cet_porter),
    cet_qte: t.cet_qte,
    cet_porteeA: t.cet_porteeA || '',
    hasRocheux: Boolean(t.rocheux && (t.rocheux.l > 0 || t.rocheux.p > 0)),
    rocheuxL: t.rocheux?.l || 0,
    rocheuxP: t.rocheux?.p || 0,
    hasCompact: Boolean(t.compact && (t.compact.l > 0 || t.compact.p > 0)),
    compactL: t.compact?.l || 0,
    compactP: t.compact?.p || 0,
    hasRemplacement: Boolean(
      t.remplacement && (t.remplacement.l > 0 || t.remplacement.p > 0)
    ),
    remplacementL: t.remplacement?.l || 0,
    remplacementP: t.remplacement?.p || 0,
    hasBlindage: Boolean(t.blindage && (t.blindage.l > 0 || t.blindage.p > 0)),
    blindageL: t.blindage?.l || 0,
    blindageP: t.blindage?.p || 0,
    avecEnrobage: Boolean(t.avecEnrobage),
    cvAmoDint: t.cvAmo?.dint || 0,
    cvAmoH: t.cvAmo?.h || 0,
    cvAvaDint: t.cvAva?.dint || 0,
    cvAvaH: t.cvAva?.h || 0,
  };
}

export function buildCarnetStatesFromPcV2(
  projectId: string,
  v2: PcProjectV2
): PcCarnetState[] {
  const out: PcCarnetState[] = [];
  const usedIds = new Set<string>();
  const cleanId = (raw: string) => {
    const base = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128) || 'pccs';
    let cand = base;
    let suffix = 2;
    while (usedIds.has(cand)) {
      const tag = `-${suffix}`;
      cand = `${base.slice(0, 128 - tag.length)}${tag}`;
      suffix += 1;
    }
    usedIds.add(cand);
    return cand;
  };
  const blank = (
    suffix: string,
    stateType: PcCarnetState['stateType'],
    key: string,
    sortOrder = 0
  ): PcCarnetState => ({
    id: cleanId(`pccs-${projectId}-${suffix}`),
    projectId,
    stateType,
    key: key.trim().slice(0, 140) || 'state',
    posteId: '',
    libelle: '',
    unite: '',
    formuleTxt: '',
    quantite: 0,
    qteSnapshot: 0,
    valNum: 0,
    valNum2: 0,
    porteeA: '',
    coche: false,
    deverrouille: false,
    ignored: false,
    posteIdSnapshot: '',
    annotation: '',
    formuleSupplement: '',
    textValue: '',
    layerKey: '',
    lExpr: '',
    wExpr: '',
    eExpr: '',
    l: 0,
    w: 0,
    e: 0,
    sortOrder,
  });

  (v2.carnetMesurage?.lignesManuelles || []).forEach((lm, i) => {
    out.push({
      ...blank(`man-${lm.id}`, 'manual_line', lm.id, i + 1),
      posteId: (lm.posteId || '').slice(0, 80),
      libelle: (lm.libelle || 'Ligne manuelle').slice(0, 300),
      unite: (lm.unite || '').slice(0, 24),
      quantite: Number(lm.quantite) || 0,
      formuleTxt: (lm.detailFormule || '').slice(0, 600),
      porteeA: (lm.porteeA || '').slice(0, 32),
    });
  });

  Object.entries(v2.carnetMesurage?.statutsLignes || {}).forEach(
    ([key, st], i) => {
      const hasSnap = st.qteSnapshot !== undefined && st.qteSnapshot !== null;
      out.push({
        ...blank(`st-${key}`, 'statut_ligne', key, i + 1),
        porteeA: (st.porteeA || '').slice(0, 32),
        coche: Boolean(st.coche),
        deverrouille: Boolean(st.deverrouille),
        valNum: hasSnap ? 1 : 0,
        qteSnapshot: hasSnap ? Number(st.qteSnapshot) || 0 : 0,
        posteIdSnapshot: (st.posteIdSnapshot || '').slice(0, 80),
        annotation: (st.annotation || '').slice(0, 500),
        formuleSupplement: (st.formuleSupplement || '').slice(0, 500),
      });
    }
  );

  Object.entries(v2.carnetMesurage?.overrides || {}).forEach(([key, ov], i) => {
    out.push({
      ...blank(`ov-${key}`, 'override', key, i + 1),
      posteId: (ov.posteId || '').slice(0, 80),
      quantite: ov.quantite !== undefined && ov.quantite !== null ? Number(ov.quantite) || 0 : 0,
      ignored: Boolean(ov._ignore),
      coche: ov.quantite !== undefined && ov.quantite !== null,
      annotation: (ov.annotation || '').slice(0, 500),
      formuleSupplement: (ov.formuleSupplement || '').slice(0, 500),
    });
  });

  (v2.carnetMesurage?.cvAutoGeneres || []).forEach((cvKey, i) => {
    if (cvKey) out.push(blank(`cva-${i}-${cvKey}`, 'cv_auto', cvKey, i + 1));
  });

  const pushLayerCfgOut = (
    stateType: 'voirie_config' | 'demolition_config',
    prefix: string,
    parTroncon: Record<string, Record<string, PcLayerConfig>> | undefined,
    extras: Record<string, PcLayerExtra[]> | undefined
  ) => {
    Object.entries(parTroncon || {}).forEach(([tRef, layers]) => {
      Object.entries(layers || {}).forEach(([layerKey, cfg]) => {
        const hasL = cfg.l !== undefined && cfg.l !== null && Number.isFinite(Number(cfg.l));
        const hasW = cfg.w !== undefined && cfg.w !== null && Number.isFinite(Number(cfg.w));
        const hasE = cfg.e !== undefined && cfg.e !== null && Number.isFinite(Number(cfg.e));
        const hasQte = cfg.qte !== undefined && cfg.qte !== null && Number.isFinite(Number(cfg.qte));
        out.push({
          ...blank(`${prefix}-${tRef}-${layerKey}`, stateType, `${tRef}::${layerKey}`),
          posteId: (cfg.posteId || '').slice(0, 80),
          layerKey: layerKey.slice(0, 60),
          coche: Boolean(cfg.detache),
          lExpr: (cfg.lExpr || '').slice(0, 120),
          wExpr: (cfg.wExpr || '').slice(0, 120),
          eExpr: (cfg.eExpr || '').slice(0, 120),
          l: hasL ? Number(cfg.l) || 0 : 0,
          w: hasW ? Number(cfg.w) || 0 : 0,
          e: hasE ? Number(cfg.e) || 0 : 0,
          quantite: hasQte ? Number(cfg.qte) || 0 : 0,
          valNum: hasQte ? 1 : 0,
          valNum2: 8 | (hasL ? 1 : 0) | (hasW ? 2 : 0) | (hasE ? 4 : 0),
          textValue: tRef.slice(0, 1000),
        });
      });
    });

    Object.entries(extras || {}).forEach(([tRef, exList]) => {
      (exList || []).forEach((ex, exIdx) => {
        const hasL = ex.l !== undefined && ex.l !== null && Number.isFinite(Number(ex.l));
        const hasW = ex.w !== undefined && ex.w !== null && Number.isFinite(Number(ex.w));
        const hasE = ex.e !== undefined && ex.e !== null && Number.isFinite(Number(ex.e));
        const hasQte = ex.qte !== undefined && ex.qte !== null && Number.isFinite(Number(ex.qte));
        out.push({
          ...blank(`${prefix}-${tRef}-ex-${ex.id}`, stateType, `${tRef}::__extra__${ex.id}`, exIdx + 1),
          posteId: (ex.posteId || '').slice(0, 80),
          layerKey: '__extra__',
          libelle: ex.id.slice(0, 300),
          lExpr: (ex.lExpr || '').slice(0, 120),
          wExpr: (ex.wExpr || '').slice(0, 120),
          eExpr: (ex.eExpr || '').slice(0, 120),
          l: hasL ? Number(ex.l) || 0 : 0,
          w: hasW ? Number(ex.w) || 0 : 0,
          e: hasE ? Number(ex.e) || 0 : 0,
          quantite: hasQte ? Number(ex.qte) || 0 : 0,
          valNum: hasQte ? 1 : 0,
          valNum2: 8 | (hasL ? 1 : 0) | (hasW ? 2 : 0) | (hasE ? 4 : 0),
          textValue: tRef.slice(0, 1000),
        });
      });
    });
  };

  pushLayerCfgOut('voirie_config', 'voirie', v2.configVoirie?.parTroncon, v2.configVoirie?.extras);
  pushLayerCfgOut('demolition_config', 'demol', v2.configDemolition?.parTroncon, v2.configDemolition?.extras);

  Object.entries(v2.justificationsCumul || {}).forEach(([posteId, txt], i) => {
    if (!txt) return;
    out.push({
      ...blank(`justif-${posteId}`, 'justif_cumul', posteId, i + 1),
      posteId: posteId.slice(0, 80),
      textValue: txt.slice(0, 1000),
    });
  });

  Object.entries(v2.delais?.observationsOverrides || {}).forEach(([mKey, txt], i) => {
    out.push({
      ...blank(`obs-${mKey}`, 'observation_override', mKey, i + 1),
      textValue: (txt || '').slice(0, 1000),
    });
  });

  return out;
}
