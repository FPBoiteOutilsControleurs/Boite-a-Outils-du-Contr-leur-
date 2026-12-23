import {
  JdtEntry,
  JdtOuvrierRow,
  JdtSpecialType,
  JdtStandbyPeriod,
  PcDossierMeta,
  Project,
} from '../types';
import {
  getJdtWalloonHolidayByDate,
  isJdtWalloonHolidayDate,
  parseLocalIsoDate,
  toLocalIsoDate,
} from './walloonHolidays';

export const JDT_METEO_OPTIONS = [
  'Sec',
  'Nuageux',
  'Pluie',
  'Averses',
  'Neige',
  'Gel',
  'Vent fort',
  'Brouillard',
  'Orage',
] as const;

export const JDT_NON_ACTIVITY_PHRASES = [
  'Aucune activité',
  'Intempérie',
  'Congé Entreprise',
  'Férié',
] as const;

export const JDT_SECTION_LABELS = {
  A: 'Ouvriers',
  B: 'Travaux exécutés',
  C: 'Matériel en service',
  E: 'Matériaux entrés ce jour',
  F: 'Essais sur chantier',
  H: 'Événements imprévus',
  J: 'Décisions prises',
  K: 'Visite divers',
} as const;

export const JDT_MONTH_NAMES_FR = [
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

export const JDT_WEEKDAYS_SHORT = ['L', 'M', 'M', 'J', 'V', 'S', 'D'] as const;

export function todayIsoLocal(): string {
  return toLocalIsoDate(new Date());
}

export function addDaysIsoLocal(iso: string, delta: number): string {
  const dt = parseLocalIsoDate(iso);
  if (!dt) return iso;
  dt.setDate(dt.getDate() + delta);
  return toLocalIsoDate(dt);
}

export function formatDateFrLong(iso: string): string {
  const dt = parseLocalIsoDate(iso);
  if (!dt) return iso || '—';
  return dt.toLocaleDateString('fr-BE', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

export function formatDateFrShort(iso: string): string {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso || '—';
}

export function isWeekendIso(iso: string): boolean {
  const dt = parseLocalIsoDate(iso);
  if (!dt) return false;
  const d = dt.getDay();
  return d === 0 || d === 6;
}

export function isBelgianOrWalloonHolidayIso(iso: string): string | null {
  return getJdtWalloonHolidayByDate(iso)?.name ?? null;
}

export function normalizeTimeStr(val: unknown, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  if (!trimmed) return fallback;
  const m = trimmed.match(/^(\d{1,2})\s*[:hH]\s*(\d{2})/);
  if (m) {
    const hh = Math.min(23, Math.max(0, parseInt(m[1], 10)));
    const mm = Math.min(59, Math.max(0, parseInt(m[2], 10)));
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }
  const hOnly = trimmed.match(/^(\d{1,2})\s*[hH]?$/);
  if (hOnly) {
    const hh = Math.min(23, Math.max(0, parseInt(hOnly[1], 10)));
    return `${String(hh).padStart(2, '0')}:00`;
  }
  return fallback;
}

export function isDateInStandbyPeriods(
  iso: string,
  periods?: JdtStandbyPeriod[]
): JdtStandbyPeriod | null {
  if (!Array.isArray(periods) || !iso) return null;
  for (const p of periods) {
    if (!p.startDate) continue;
    const endIso = p.endDate
      ? p.endDate
      : p.resumeDate
      ? addDaysIsoLocal(p.resumeDate, -1)
      : todayIsoLocal();
    if (iso >= p.startDate && iso <= endIso) return p;
  }
  return null;
}

export interface JdtChantierMetrics {
  effectiveStatus: 'active' | 'standby' | 'archived';
  hasOpenJdt: boolean;
  journalCount: number;
  completedCount: number;
  readyToSignCount: number;
  inProgressCount: number;
  missingWorkdaysCount: number;
  remainingToValidateCount: number;
  todayJournal: JdtEntry | undefined;
  todayCompleted: boolean;
  latestJournal: JdtEntry | undefined;
}

export function computeJdtChantierMetrics(
  project: Project,
  meta: PcDossierMeta | undefined,
  entries: JdtEntry[],
  today = todayIsoLocal()
): JdtChantierMetrics {
  const sorted = entries
    .filter((e) => e.projectId === project.id)
    .sort((a, b) => a.date.localeCompare(b.date) || a.journalNum - b.journalNum);

  const effectiveStatus = meta?.jdtStatus || 'active';
  const latestJournal = sorted[sorted.length - 1];
  const todayJournal = sorted.find((e) => e.date === today);
  const todayCompleted = Boolean(
    todayJournal && (todayJournal.status === 'completed' || todayJournal.status === 'signed')
  );
  const completedCount = sorted.filter(
    (e) => e.status === 'completed' || e.status === 'signed'
  ).length;
  const readyToSignCount = sorted.filter(
    (e) => e.status === 'completed' && !e.signedControleurHash
  ).length;
  const inProgressCount = sorted.length - completedCount;

  const rawStart = (meta?.osDate || project.startDate || '').trim();
  const minEntryDate = sorted.find((e) => /^\d{4}-\d{2}-\d{2}$/.test(e.date))?.date || '';
  const startDate =
    /^\d{4}-\d{2}-\d{2}$/.test(rawStart) && (!minEntryDate || rawStart <= minEntryDate)
      ? rawStart
      : minEntryDate;

  const closedRaw = (meta?.closedAt || '').trim();
  const endLimit =
    /^\d{4}-\d{2}-\d{2}$/.test(closedRaw) && closedRaw < today ? closedRaw : today;

  let missingWorkdaysCount = 0;
  if (effectiveStatus === 'active' && startDate && startDate <= endLimit) {
    const existingDates = new Set(sorted.map((e) => e.date).filter(Boolean));
    let cur = startDate;
    let guard = 0;
    while (cur <= endLimit && guard < 366) {
      guard += 1;
      if (
        !isWeekendIso(cur) &&
        !existingDates.has(cur) &&
        !isDateInStandbyPeriods(cur, meta?.standbyPeriods) &&
        !isJdtWalloonHolidayDate(cur)
      ) {
        missingWorkdaysCount += 1;
      }
      cur = addDaysIsoLocal(cur, 1);
    }
  }

  const hasOpenJdt =
    sorted.length > 0 ||
    effectiveStatus === 'standby' ||
    Boolean(startDate && startDate <= endLimit);

  const remainingToValidateCount =
    effectiveStatus === 'active' && hasOpenJdt
      ? inProgressCount + missingWorkdaysCount
      : 0;

  return {
    effectiveStatus,
    hasOpenJdt,
    journalCount: sorted.length,
    completedCount,
    readyToSignCount,
    inProgressCount,
    missingWorkdaysCount,
    remainingToValidateCount,
    todayJournal,
    todayCompleted,
    latestJournal,
  };
}

export function getChantierDisplayName(project: Project, meta?: PcDossierMeta): string {
  const pseudo = (meta?.pseudo || '').trim();
  return pseudo || project.name || project.code || 'Chantier';
}

export function formatJdtEntryLabel(entry: JdtEntry): string {
  if (entry.periodStart && entry.periodEnd && entry.periodEnd > entry.periodStart) {
    return `${formatDateFrShort(entry.periodStart)} → ${formatDateFrShort(entry.periodEnd)}`;
  }
  return formatDateFrShort(entry.date);
}

const HOUR_ONLY_METIER_RE = /^\d+(?:[.,]\d+)?\s*(?:h|hr|hrs|heure|heures)\.?$/i;

export function normalizeOuvrierMetier(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (HOUR_ONLY_METIER_RE.test(trimmed)) return 'Homme';
  return trimmed;
}

export function parseOuvriersFromEntry(entry: JdtEntry): JdtOuvrierRow[] {
  if (Array.isArray(entry.ouvriersList) && entry.ouvriersList.length > 0) {
    return entry.ouvriersList.map((r) => ({
      firme: r.firme || '',
      metier: normalizeOuvrierMetier(r.metier || ''),
      nbre: Number(r.nbre) || 0,
    }));
  }
  if (!entry.ouvriersSummary?.trim()) return [];
  return entry.ouvriersSummary
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 15)
    .map((line) => {
      const m = line.match(/^(.+?)\s*:\s*(.+?)\s*\((\d+)\)$/);
      if (m) {
        return {
          firme: m[1].trim(),
          metier: normalizeOuvrierMetier(m[2].trim()),
          nbre: parseInt(m[3], 10) || 0,
        };
      }
      return { firme: '', metier: normalizeOuvrierMetier(line), nbre: 1 };
    });
}

export function serializeOuvriersList(rows: JdtOuvrierRow[]): {
  ouvriersCount: number;
  ouvriersSummary: string;
  ouvriersList: JdtOuvrierRow[];
} {
  const cleaned = rows
    .filter((r) => r.firme.trim() || r.metier.trim() || r.nbre > 0)
    .slice(0, 15)
    .map((r) => ({
      firme: r.firme.trim().slice(0, 120),
      metier: r.metier.trim().slice(0, 120),
      nbre: Math.max(0, Math.min(5000, Math.round(Number(r.nbre) || 0))),
    }));
  const ouvriersCount = cleaned.reduce((s, r) => s + r.nbre, 0);
  const ouvriersSummary = cleaned
    .map((r) => `${r.firme || 'Entreprise'} : ${r.metier || 'Équipe'} (${r.nbre})`)
    .join('\n')
    .slice(0, 1000);
  return { ouvriersCount, ouvriersSummary, ouvriersList: cleaned };
}

export function deriveSpecialTypeFromAtmo(tags: string[]): JdtSpecialType {
  const lower = tags.map((t) => t.toLowerCase());
  if (lower.some((t) => t.includes('stat'))) return 'statage';
  if (lower.some((t) => t.includes('intemp'))) return 'intemperie';
  if (lower.some((t) => t.includes('cong'))) return 'conge';
  if (lower.some((t) => t.includes('fé') || t.includes('fe'))) return 'ferie';
  return 'normal';
}

export type JdtCalendarSpecialKind = 'standby' | 'jc' | 'intemperie' | 'jf';

export function resolveEntrySpecialKind(
  entry?: JdtEntry | null
): JdtCalendarSpecialKind | null {
  if (!entry) return null;
  if (entry.specialType === 'statage') return 'standby';
  if (entry.specialType === 'conge') return 'jc';
  if (entry.specialType === 'intemperie') return 'intemperie';
  if (entry.specialType === 'ferie') return 'jf';
  const firstLine = (entry.travaux || '').split('\n')[0]?.trim() || '';
  if (/^Chantier stat[ée]\b/i.test(firstLine)) return 'standby';
  if (/^Cong[ée](?:\s+Entreprise|\s*\(C\)|$)/i.test(firstLine)) return 'jc';
  if (/^Jour f[ée]ri[ée]\b/i.test(firstLine)) return 'jf';
  if (/^Intemp[ée]rie\b/i.test(firstLine)) return 'intemperie';
  const atmo = deriveSpecialTypeFromAtmo(entry.etatAtmo || []);
  if (atmo === 'statage') return 'standby';
  if (atmo === 'conge') return 'jc';
  if (atmo === 'intemperie') return 'intemperie';
  if (atmo === 'ferie') return 'jf';
  return null;
}

export function hasJdtEntryContent(
  entry: JdtEntry,
  entrepriseNom = ''
): boolean {
  const hasText = (s?: string) => Boolean(s && s.trim().length > 0);
  if (
    hasText(entry.travaux) ||
    hasText(entry.materiel) ||
    hasText(entry.materiaux) ||
    hasText(entry.essais) ||
    hasText(entry.evenements) ||
    hasText(entry.decisions) ||
    hasText(entry.visites) ||
    (Array.isArray(entry.etatAtmo) &&
      entry.etatAtmo.some((x) => x.trim().length > 0)) ||
    hasText(entry.meteo) ||
    hasText(entry.tempMatin) ||
    hasText(entry.tempApresMidi) ||
    hasText(entry.sigEntrepreneur)
  ) {
    return true;
  }
  const rows = parseOuvriersFromEntry(entry);
  if (rows.length > 1) return true;
  const entLower = entrepriseNom.trim().toLowerCase();
  return rows.some(
    (r) =>
      r.metier.trim().length > 0 ||
      r.nbre > 1 ||
      (r.firme.trim().length > 0 && r.firme.trim().toLowerCase() !== entLower)
  );
}

// Correcteur orthographique français (fidèle à Mes JDT)
const SPELL_STORAGE_KEY = 'boc_jdt_custom_dict';

const JDT_DICT: Record<string, string> = {
  activite: 'activité',
  activites: 'activités',
  intemperie: 'intempérie',
  intemperies: 'intempéries',
  entrepise: 'entreprise',
  entrepises: 'entreprises',
  entreprisse: 'entreprise',
  ferie: 'férié',
  feries: 'fériés',
  conge: 'congé',
  conges: 'congés',
  egouttage: 'égouttage',
  egout: 'égout',
  egouts: 'égouts',
  impetrant: 'impétrant',
  impetrants: 'impétrants',
  impetran: 'impétrant',
  tranchee: 'tranchée',
  tranchees: 'tranchées',
  chaussee: 'chaussée',
  chaussees: 'chaussées',
  chausee: 'chaussée',
  trotoir: 'trottoir',
  trotoirs: 'trottoirs',
  trottoires: 'trottoirs',
  bordur: 'bordure',
  bordurs: 'bordures',
  avaloire: 'avaloir',
  avaloires: 'avaloirs',
  regars: 'regards',
  racordement: 'raccordement',
  racordements: 'raccordements',
  raccordemnt: 'raccordement',
  canalisaton: 'canalisation',
  canalisatons: 'canalisations',
  terassement: 'terrassement',
  terassements: 'terrassements',
  terrasemnt: 'terrassement',
  terassier: 'terrassier',
  terassiers: 'terrassiers',
  ramblai: 'remblai',
  ramblais: 'remblais',
  ramblayage: 'remblaiement',
  ramblayement: 'remblaiement',
  remblayement: 'remblaiement',
  compactge: 'compactage',
  conpactage: 'compactage',
  conpacteur: 'compacteur',
  pelteuse: 'pelleteuse',
  pelleteuze: 'pelleteuse',
  camoin: 'camion',
  camoins: 'camions',
  tuyauxx: 'tuyaux',
  tuayux: 'tuyaux',
  tuyautrie: 'tuyauterie',
  beton: 'béton',
  betons: 'bétons',
  betonnage: 'bétonnage',
  enrobe: 'enrobé',
  enrobes: 'enrobés',
  stabilise: 'stabilisé',
  macon: 'maçon',
  macons: 'maçons',
  maconnerie: 'maçonnerie',
  manoeuvre: 'manœuvre',
  manoeuvres: 'manœuvres',
  oeuvre: 'œuvre',
  geometre: 'géomètre',
  ingenieur: 'ingénieur',
  ingenieurs: 'ingénieurs',
  operateur: 'opérateur',
  operateurs: 'opérateurs',
  equipe: 'équipe',
  equipes: 'équipes',
  prepose: 'préposé',
  controle: 'contrôle',
  controles: 'contrôles',
  controleur: 'contrôleur',
  securite: 'sécurité',
  etancheite: 'étanchéité',
  evacuation: 'évacuation',
  evacuations: 'évacuations',
  deblai: 'déblai',
  deblais: 'déblais',
  deblaiement: 'déblaiement',
  ecoulement: 'écoulement',
  ecoulements: 'écoulements',
  reservoir: 'réservoir',
  epuration: 'épuration',
  demarrage: 'démarrage',
  arret: 'arrêt',
  arrets: 'arrêts',
  acces: 'accès',
  reception: 'réception',
  receptions: 'réceptions',
  reparation: 'réparation',
  reparations: 'réparations',
  degradation: 'dégradation',
  degradations: 'dégradations',
  defaut: 'défaut',
  defauts: 'défauts',
  netoyage: 'nettoyage',
  eletricite: 'électricité',
  electricite: 'électricité',
  chaufage: 'chauffage',
  vehicule: 'véhicule',
  vehicules: 'véhicules',
  materiau: 'matériau',
  materiaux: 'matériaux',
  materiel: 'matériel',
  equipement: 'équipement',
  equipements: 'équipements',
  realise: 'réalisé',
  realises: 'réalisés',
  realisee: 'réalisée',
  realisees: 'réalisées',
  effectue: 'effectué',
  effectues: 'effectués',
  effectuee: 'effectuée',
  effectuees: 'effectuées',
  execute: 'exécuté',
  executes: 'exécutés',
  executee: 'exécutée',
  executees: 'exécutées',
  termine: 'terminé',
  termines: 'terminés',
  terminee: 'terminée',
  terminees: 'terminées',
  verifie: 'vérifié',
  verifies: 'vérifiés',
  verifiee: 'vérifiée',
  verifiees: 'vérifiées',
  depose: 'déposé',
  deposes: 'déposés',
  deposee: 'déposée',
  repare: 'réparé',
  repares: 'réparés',
  reparee: 'réparée',
  nettoye: 'nettoyé',
  nettoyes: 'nettoyés',
  nettoyee: 'nettoyée',
  evacue: 'évacué',
  evacues: 'évacués',
  evacuee: 'évacuée',
  remblaye: 'remblayé',
  remblayes: 'remblayés',
  remblayee: 'remblayée',
  compacte: 'compacté',
  compactee: 'compactée',
  raccorde: 'raccordé',
  raccordes: 'raccordés',
  raccordee: 'raccordée',
  coule: 'coulé',
  coulee: 'coulée',
  decoupe: 'découpé',
  decoupee: 'découpée',
  demonte: 'démonté',
  demontee: 'démontée',
  deplace: 'déplacé',
  deplacee: 'déplacée',
  remplace: 'remplacé',
  remplacee: 'remplacée',
  livre: 'livré',
  livree: 'livrée',
  livres: 'livrés',
  valide: 'validé',
  validee: 'validée',
  refuse: 'refusé',
  refusee: 'refusée',
  signale: 'signalé',
  signalee: 'signalée',
  constate: 'constaté',
  constatee: 'constatée',
  demande: 'demandé',
  demandee: 'demandée',
  prevu: 'prévu',
  prevue: 'prévue',
  prevus: 'prévus',
  prevues: 'prévues',
  meteo: 'météo',
  generalement: 'généralement',
  leger: 'léger',
  legere: 'légère',
  legeres: 'légères',
  legerement: 'légèrement',
  modere: 'modéré',
  moderee: 'modérée',
  humidite: 'humidité',
  temperature: 'température',
  temperatures: 'températures',
  etat: 'état',
  etats: 'états',
  matinee: 'matinée',
  apres: 'après',
  tres: 'très',
  deja: 'déjà',
  malgre: 'malgré',
  beaucoups: 'beaucoup',
  toujour: 'toujours',
  pandant: 'pendant',
  plusieures: 'plusieurs',
  parceque: 'parce que',
  aujourdhui: "aujourd'hui",
  presence: 'présence',
  reunion: 'réunion',
  reunions: 'réunions',
  decision: 'décision',
  decisions: 'décisions',
  evenement: 'événement',
  evenements: 'événements',
  probleme: 'problème',
  problemes: 'problèmes',
  delai: 'délai',
  delais: 'délais',
  duree: 'durée',
  reglement: 'règlement',
  reglementaire: 'réglementaire',
  diametre: 'diamètre',
  diametres: 'diamètres',
  epaisseur: 'épaisseur',
  epaisseurs: 'épaisseurs',
  quantite: 'quantité',
  quantites: 'quantités',
  numero: 'numéro',
  numeros: 'numéros',
  reference: 'référence',
  references: 'références',
  camera: 'caméra',
  cameras: 'caméras',
  achevement: 'achèvement',
  tolerances: 'tolérances',
  tolerance: 'tolérance',
  traversee: 'traversée',
  traversees: 'traversées',
  troncon: 'tronçon',
  troncons: 'tronçons',
  unite: 'unité',
  unites: 'unités',
  verification: 'vérification',
  verifications: 'vérifications',
  verifier: 'vérifier',
  vetuste: 'vétuste',
  viabilite: 'viabilité',
};

const PHRASE_RULES = [
  { regex: /\baujourd\s+hui\b/gi, replacement: "aujourd'hui", label: "aujourd'hui" },
  { regex: /\bc\s+est\b/gi, replacement: "c'est", label: "c'est" },
  { regex: /\bn\s+est\b/gi, replacement: "n'est", label: "n'est" },
  { regex: /\bqu\s+il\b/gi, replacement: "qu'il", label: "qu'il" },
  { regex: /\bqu\s+elle\b/gi, replacement: "qu'elle", label: "qu'elle" },
  { regex: /\bjusqu\s+(à|a)\b/gi, replacement: "jusqu'à", label: "jusqu'à" },
  { regex: /\bd\s+(un|une)\b/gi, replacement: "d'$1", label: "d'un(e)" },
  {
    regex: /\bl\s+(eau|égout|egout|entreprise|entrepreneur|équipe|equipe|essai|ouvrage)\b/gi,
    replacement: "l'$1",
    label: "l'…",
  },
  { regex: /\bmise\s+a\s+jour\b/gi, replacement: 'mise à jour', label: 'mise à jour' },
  { regex: /\bmise\s+a\s+niveau\b/gi, replacement: 'mise à niveau', label: 'mise à niveau' },
  { regex: /\bmain\s+d['’ ]?\s*oeuvre\b/gi, replacement: "main-d'œuvre", label: "main-d'œuvre" },
  { regex: /\bmaitre\s+d['’ ]?\s*ouvrage\b/gi, replacement: "maître d'ouvrage", label: "maître d'ouvrage" },
];

export function getIgnoredSpellWords(): Set<string> {
  try {
    const raw = localStorage.getItem(SPELL_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map((w) => String(w).toLowerCase())) : new Set();
  } catch {
    return new Set();
  }
}

export function addIgnoredSpellWord(word: string): Set<string> {
  const cur = getIgnoredSpellWords();
  cur.add(word.trim().toLowerCase());
  try {
    localStorage.setItem(SPELL_STORAGE_KEY, JSON.stringify(Array.from(cur)));
  } catch {
    // ignore storage quota errors
  }
  return cur;
}

function matchCasing(src: string, target: string): string {
  if (!src) return target;
  if (src === src.toUpperCase() && src.length > 1) return target.toUpperCase();
  if (src[0] === src[0].toUpperCase() && src[0] !== src[0].toLowerCase()) {
    return target[0].toUpperCase() + target.slice(1);
  }
  return target;
}

export type JdtSpellTarget =
  | { kind: 'etatNote' }
  | { kind: 'ouvrierMetier'; index: number }
  | { kind: 'field'; field: 'travaux' | 'materiel' | 'materiaux' | 'essais' | 'evenements' | 'decisions' | 'visites'; lineIndex: number };

export interface JdtSpellIssue {
  id: string;
  target: JdtSpellTarget;
  sectionLabel: string;
  flagged: string;
  suggestion: string;
  reason: string;
  canAddToDict: boolean;
  apply: (text: string) => string;
}

export function checkTextSpelling(
  text: string,
  target: JdtSpellTarget,
  sectionLabel: string,
  ignored = getIgnoredSpellWords()
): JdtSpellIssue[] {
  if (!text || !text.trim()) return [];
  const out: JdtSpellIssue[] = [];

  if (/ {2,}/.test(text)) {
    out.push({
      id: `${sectionLabel}-spaces`,
      target,
      sectionLabel,
      flagged: 'espaces multiples',
      suggestion: 'Supprimer les doubles espaces',
      reason: 'Typographie',
      canAddToDict: false,
      apply: (t) => t.replace(/ {2,}/g, ' ').trim(),
    });
  }

  const repRe = /\b(le|la|les|de|du|des|un|une|et|en|à|au|aux|pour|sur|par|avec|dans)\s+\1\b/gi;
  let mRep: RegExpExecArray | null;
  while ((mRep = repRe.exec(text)) !== null) {
    const full = mRep[0];
    const w = mRep[1];
    out.push({
      id: `${sectionLabel}-rep-${mRep.index}`,
      target,
      sectionLabel,
      flagged: full,
      suggestion: w,
      reason: 'Mot répété',
      canAddToDict: false,
      apply: (t) => t.replace(full, w),
    });
  }

  for (const rule of PHRASE_RULES) {
    rule.regex.lastIndex = 0;
    const m = rule.regex.exec(text);
    if (m) {
      const flagged = m[0];
      const repl = matchCasing(
        flagged,
        flagged.replace(new RegExp(rule.regex.source, 'i'), rule.replacement)
      );
      out.push({
        id: `${sectionLabel}-phrase-${rule.label}-${m.index}`,
        target,
        sectionLabel,
        flagged,
        suggestion: repl,
        reason: 'Apostrophe / expression',
        canAddToDict: false,
        apply: (t) =>
          t.replace(rule.regex, (whole, g1) =>
            matchCasing(
              whole,
              typeof g1 === 'string' ? rule.replacement.replace('$1', g1) : rule.replacement
            )
          ),
      });
    }
    rule.regex.lastIndex = 0;
  }

  const wordRe = /[A-Za-zÀ-ÖØ-öø-ÿ]{3,}/g;
  const seen = new Set<string>();
  let mw: RegExpExecArray | null;
  while ((mw = wordRe.exec(text)) !== null) {
    const raw = mw[0];
    const lower = raw.toLowerCase();
    if (ignored.has(lower) || seen.has(lower)) continue;
    const corr = JDT_DICT[lower];
    if (corr && corr !== lower) {
      seen.add(lower);
      const sugg = matchCasing(raw, corr);
      const esc = raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(^|[^A-Za-zÀ-ÖØ-öø-ÿ])${esc}(?![A-Za-zÀ-ÖØ-öø-ÿ])`, 'g');
      out.push({
        id: `${sectionLabel}-word-${lower}-${mw.index}`,
        target,
        sectionLabel,
        flagged: raw,
        suggestion: sugg,
        reason: 'Orthographe / accent',
        canAddToDict: true,
        apply: (t) => t.replace(re, `$1${sugg}`),
      });
    }
  }

  const trimmedStart = text.trimStart();
  if (/^[a-zàâäéèêëîïôöùûüç]{2,}/.test(trimmedStart)) {
    const firstWord = /^[a-zàâäéèêëîïôöùûüç]+/.exec(trimmedStart)?.[0] || '';
    if (firstWord && !['ml', 'kg', 'cm', 'mm', 'km', 'etc', 'env'].includes(firstWord)) {
      const cap = firstWord[0].toUpperCase() + firstWord.slice(1);
      out.push({
        id: `${sectionLabel}-cap`,
        target,
        sectionLabel,
        flagged: firstWord,
        suggestion: cap,
        reason: 'Majuscule en début de ligne',
        canAddToDict: false,
        apply: (t) =>
          t.replace(/^(\s*)([a-zàâäéèêëîïôöùûüç])/, (_, s, ch) => `${s}${ch.toUpperCase()}`),
      });
    }
  }

  return out;
}

export function checkJdtEntrySpelling(
  params: {
    etatNote?: string;
    ouvriers: JdtOuvrierRow[];
    fields: Record<
      'travaux' | 'materiel' | 'materiaux' | 'essais' | 'evenements' | 'decisions' | 'visites',
      string[]
    >;
  },
  ignored = getIgnoredSpellWords()
): JdtSpellIssue[] {
  const issues: JdtSpellIssue[] = [];
  if (params.etatNote?.trim()) {
    issues.push(...checkTextSpelling(params.etatNote, { kind: 'etatNote' }, 'Météo', ignored));
  }
  params.ouvriers.forEach((row, idx) => {
    if (row.metier?.trim()) {
      issues.push(
        ...checkTextSpelling(
          row.metier,
          { kind: 'ouvrierMetier', index: idx },
          `A. Ouvriers (ligne ${idx + 1})`,
          ignored
        )
      );
    }
  });
  (
    [
      ['travaux', 'B. Travaux'],
      ['materiel', 'C. Matériel'],
      ['materiaux', 'E. Matériaux'],
      ['essais', 'F. Essais'],
      ['evenements', 'H. Événements'],
      ['decisions', 'J. Décisions'],
      ['visites', 'K. Visites'],
    ] as const
  ).forEach(([field, label]) => {
    (params.fields[field] || []).forEach((line, idx) => {
      if (line?.trim()) {
        issues.push(
          ...checkTextSpelling(
            line,
            { kind: 'field', field, lineIndex: idx },
            `${label} (l.${idx + 1})`,
            ignored
          )
        );
      }
    });
  });
  return issues;
}

export async function sha256ShortHex(payload: string): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 32)
        .toUpperCase();
    }
  } catch {
    // fallback below
  }
  let h = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    h ^= payload.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `HASH-${(h >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
}
