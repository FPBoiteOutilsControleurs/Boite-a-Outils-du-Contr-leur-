export interface WalloonHoliday {
  date: string; // YYYY-MM-DD
  name: string;
  category: 'legal' | 'walloon' | 'king';
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

export const toLocalIsoDate = (d: Date): string =>
  `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

export const parseLocalIsoDate = (str: string): Date | null => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return null;
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (
    dt.getFullYear() !== y ||
    dt.getMonth() !== m - 1 ||
    dt.getDate() !== d
  ) {
    return null;
  }
  return dt;
};

const addCalendarDays = (base: Date, days: number): Date => {
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  next.setDate(next.getDate() + days);
  return next;
};

/**
 * Calcul de la date du dimanche de Pâques (algorithme grégorien anonyme).
 */
export const getEasterSunday = (year: number): Date => {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); // 3 = mars, 4 = avril
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
};

const yearCache = new Map<number, WalloonHoliday[]>();
const yearMapCache = new Map<number, Map<string, WalloonHoliday>>();

/**
 * Liste des jours fériés officiels applicables en Wallonie :
 * - 10 jours fériés légaux belges
 * - 27 septembre : Fête de la Fédération Wallonie-Bruxelles (JF wallon)
 * - 15 novembre : Fête du Roi
 */
export const getWalloonHolidaysForYear = (year: number): WalloonHoliday[] => {
  const cached = yearCache.get(year);
  if (cached) return cached;

  const easter = getEasterSunday(year);
  const easterMonday = addCalendarDays(easter, 1);
  const ascension = addCalendarDays(easter, 39);
  const whitMonday = addCalendarDays(easter, 50);

  const list: WalloonHoliday[] = [
    { date: `${year}-01-01`, name: 'Jour de l’an', category: 'legal' },
    {
      date: toLocalIsoDate(easterMonday),
      name: 'Lundi de Pâques',
      category: 'legal',
    },
    { date: `${year}-05-01`, name: 'Fête du Travail', category: 'legal' },
    { date: toLocalIsoDate(ascension), name: 'Ascension', category: 'legal' },
    {
      date: toLocalIsoDate(whitMonday),
      name: 'Lundi de Pentecôte',
      category: 'legal',
    },
    { date: `${year}-07-21`, name: 'Fête nationale', category: 'legal' },
    { date: `${year}-08-15`, name: 'Assomption', category: 'legal' },
    {
      date: `${year}-09-27`,
      name: 'Fête de la Fédération Wallonie-Bruxelles',
      category: 'walloon',
    },
    { date: `${year}-11-01`, name: 'Toussaint', category: 'legal' },
    { date: `${year}-11-11`, name: 'Armistice', category: 'legal' },
    { date: `${year}-11-15`, name: 'Fête du Roi', category: 'king' },
    { date: `${year}-12-25`, name: 'Noël', category: 'legal' },
  ];

  list.sort((a, b) => a.date.localeCompare(b.date));
  yearCache.set(year, list);
  const byDate = new Map<string, WalloonHoliday>();
  for (const item of list) {
    byDate.set(item.date, item);
  }
  yearMapCache.set(year, byDate);
  return list;
};

export const getWalloonHolidayByDate = (
  dateStr: string
): WalloonHoliday | null => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const year = Number(dateStr.slice(0, 4));
  if (!Number.isFinite(year)) return null;
  if (!yearMapCache.has(year)) {
    getWalloonHolidaysForYear(year);
  }
  return yearMapCache.get(year)?.get(dateStr) ?? null;
};

export const isWalloonHolidayDate = (dateStr: string): boolean =>
  Boolean(getWalloonHolidayByDate(dateStr));

/**
 * Pour Mes JDT : jours fériés belges + JF wallon (27 septembre) uniquement,
 * sans la Fête du Roi (15 novembre).
 */
export const getJdtWalloonHolidayByDate = (
  dateStr: string
): WalloonHoliday | null => {
  const hol = getWalloonHolidayByDate(dateStr);
  if (!hol || hol.category === 'king') return null;
  return hol;
};

export const isJdtWalloonHolidayDate = (dateStr: string): boolean =>
  Boolean(getJdtWalloonHolidayByDate(dateStr));

export interface PcDelaisInput {
  os?: string;
  base?: number;
  unite?: string;
  delaisCompl?: Array<{
    valeur?: number;
    duree?: number;
    unite?: string;
    motif?: string;
  }>;
  arrets?: Array<{
    dateDebut?: string;
    dateReprise?: string;
    motif?: string;
  }>;
  dateMes?: string;
  finCalendrier?: string;
  joursMarques?: Record<string, string>;
  jcRestants?: number;
  joursRestants?: number;
  delaiRestant?: number;
  joRestants?: number;
}

const NON_WORKING_MARK_KINDS = new Set([
  'ferie',
  'férié',
  'feries',
  'fériés',
  'jf',
  'j.f.',
  'j_f',
  'jour_ferie',
  'jour ferie',
  'f',
  'conge',
  'congé',
  'conges',
  'congés',
  'conge_entreprise',
  'conge entreprise',
  'intemperie',
  'intempérie',
  'intemperies',
  'intempéries',
  'i',
  'jc',
  'j.c.',
  'j_c',
  'jour_chome',
  'jour chome',
  'chome',
  'repos',
  'c',
]);

const normalizeIsoKey = (val: unknown): string => {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
  const fr = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
  if (fr) return `${fr[3]}-${fr[2]}-${fr[1]}`;
  return '';
};

/**
 * Calcule le délai restant réel à partir de la date d'OS, du délai initial (`base`),
 * des prolongations (`delaisCompl`), des arrêts (`arrets`), de la mise en service (`dateMes`),
 * des jours marqués (`joursMarques` : intempérie/congé/férié) et des jours fériés wallons
 * (y compris la Fête du Roi). Fidèle à la formule d'exécution de Project-Controler V2.
 */
export const computeProjectControlerDelais = (
  delais: PcDelaisInput | undefined,
  referenceDate = new Date()
): {
  hasComputedRemaining: boolean;
  remainingDays: number;
  remainingJo: number;
  remainingJc: number;
  totalAllocatedDays: number;
  contractualEndDate: string | null;
} => {
  if (!delais || typeof delais !== 'object') {
    return {
      hasComputedRemaining: false,
      remainingDays: 0,
      remainingJo: 0,
      remainingJc: 0,
      totalAllocatedDays: 0,
      contractualEndDate: null,
    };
  }

  const today = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );
  const todayIso = toLocalIsoDate(today);

  const normalizedMarks = new Map<string, string>();
  for (const [k, v] of Object.entries(delais.joursMarques ?? {})) {
    const iso = normalizeIsoKey(k);
    if (!iso) continue;
    normalizedMarks.set(iso, String(v || '').trim().toLowerCase());
  }

  const arretIntervals: Array<{ start: Date; end: Date | null }> = [];
  for (const arret of Array.isArray(delais.arrets) ? delais.arrets : []) {
    const startIso = normalizeIsoKey(arret?.dateDebut);
    const startDt = startIso ? parseLocalIsoDate(startIso) : null;
    if (!startDt) continue;
    const endIso = normalizeIsoKey(arret?.dateReprise);
    const endDt = endIso ? parseLocalIsoDate(endIso) : null;
    arretIntervals.push({ start: startDt, end: endDt });
  }

  const isEnArret = (d: Date): boolean =>
    arretIntervals.some((a) => {
      if (a.end) {
        return d >= a.start && d < a.end;
      }
      return d >= a.start && d <= today;
    });

  const isEligible = (d: Date, unit: 'JO' | 'JC'): boolean => {
    if (unit === 'JC') return true;
    const dow = d.getDay();
    if (dow === 0 || dow === 6) return false;
    const iso = toLocalIsoDate(d);
    if (isWalloonHolidayDate(iso)) return false;
    const mark = normalizedMarks.get(iso) || '';
    if (NON_WORKING_MARK_KINDS.has(mark)) return false;
    return true;
  };

  // Si un export fournit déjà explicitement les jours restants (hors `base`)
  const explicitRemaining =
    typeof delais.jcRestants === 'number'
      ? delais.jcRestants
      : typeof delais.joursRestants === 'number'
      ? delais.joursRestants
      : typeof delais.delaiRestant === 'number'
      ? delais.delaiRestant
      : typeof delais.joRestants === 'number'
      ? delais.joRestants
      : null;

  const primaryUnit: 'JO' | 'JC' = delais.unite === 'JC' ? 'JC' : 'JO';
  const groupes: Record<'JO' | 'JC', number> = { JO: 0, JC: 0 };
  const hasBase = typeof delais.base === 'number' && Number.isFinite(delais.base);
  if (hasBase) {
    groupes[primaryUnit] += Math.max(0, Number(delais.base) || 0);
  }
  for (const compl of Array.isArray(delais.delaisCompl) ? delais.delaisCompl : []) {
    const u: 'JO' | 'JC' = compl?.unite === 'JC' ? 'JC' : 'JO';
    groupes[u] += Math.max(0, Number(compl?.valeur ?? compl?.duree) || 0);
  }
  const totalAllocatedDays = groupes.JO + groupes.JC;

  const osIso = normalizeIsoKey(delais.os);
  const osDate = osIso ? parseLocalIsoDate(osIso) : null;
  const mesIso = normalizeIsoKey(delais.dateMes);
  const dateMes = mesIso ? parseLocalIsoDate(mesIso) : null;

  // Cas 1 : l'export fournit explicitement un reste sans `os`/`base`, on l'utilise directement
  if (explicitRemaining !== null && (!osDate || !hasBase)) {
    const rem = Math.round(explicitRemaining);
    let cursor = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    let left = Math.abs(rem);
    const step = rem >= 0 ? 1 : -1;
    let guard = 0;
    while (left > 0 && guard < 3650) {
      cursor = addCalendarDays(cursor, step);
      if (isEligible(cursor, primaryUnit)) {
        left -= 1;
      }
      guard += 1;
    }
    return {
      hasComputedRemaining: true,
      remainingDays: rem,
      remainingJo: primaryUnit === 'JO' ? rem : 0,
      remainingJc: primaryUnit === 'JC' ? rem : 0,
      totalAllocatedDays: totalAllocatedDays || Math.max(0, rem),
      contractualEndDate: rem !== 0 ? toLocalIsoDate(cursor) : todayIso,
    };
  }

  // Cas 2 : calcul exact depuis l'OS et le délai de départ (`base` + `delaisCompl`)
  if (!hasBase && totalAllocatedDays === 0) {
    return {
      hasComputedRemaining: false,
      remainingDays: 0,
      remainingJo: 0,
      remainingJc: 0,
      totalAllocatedDays: 0,
      contractualEndDate: null,
    };
  }

  const order: ['JO' | 'JC', 'JO' | 'JC'] =
    primaryUnit === 'JC' ? ['JC', 'JO'] : ['JO', 'JC'];
  const consumed: Record<'JO' | 'JC', number> = { JO: 0, JC: 0 };
  const pool: Record<'JO' | 'JC', number> = { ...groupes };
  let lastConsumedIso: string | null = null;

  if (osDate && osDate <= today) {
    for (
      let cursor = new Date(osDate.getFullYear(), osDate.getMonth(), osDate.getDate());
      cursor <= today;
      cursor = addCalendarDays(cursor, 1)
    ) {
      if (isEnArret(cursor)) continue;
      if (dateMes && cursor >= dateMes) continue;

      let picked: 'JO' | 'JC' | null = null;
      for (const unit of order) {
        if (pool[unit] > 0 && isEligible(cursor, unit)) {
          picked = unit;
          break;
        }
      }

      if (picked) {
        consumed[picked] += 1;
        pool[picked] -= 1;
        lastConsumedIso = toLocalIsoDate(cursor);
      } else {
        const fallbackUnit = groupes[order[1]] > 0 ? order[1] : order[0];
        if (isEligible(cursor, fallbackUnit)) {
          consumed[fallbackUnit] += 1;
        }
      }
    }
  }

  const remainingJo = groupes.JO - consumed.JO;
  const remainingJc = groupes.JC - consumed.JC;
  const remainingDays =
    explicitRemaining !== null
      ? Math.round(explicitRemaining)
      : remainingJo + remainingJc;

  // Projeter la date de fin contractuelle en avançant les jours restants depuis demain (ou OS si futur)
  let contractualEndDate: string | null = null;
  if (remainingDays <= 0) {
    contractualEndDate = lastConsumedIso || osIso || todayIso;
  } else {
    let remJo =
      explicitRemaining !== null && primaryUnit === 'JO'
        ? remainingDays
        : remainingJo;
    let remJc =
      explicitRemaining !== null && primaryUnit === 'JC'
        ? remainingDays
        : remainingJc;

    let cursor =
      osDate && osDate > today
        ? addCalendarDays(osDate, -1)
        : new Date(today.getFullYear(), today.getMonth(), today.getDate());
    let guard = 0;

    while ((remJo > 0 || remJc > 0) && guard < 3650) {
      cursor = addCalendarDays(cursor, 1);
      guard += 1;
      if (isEnArret(cursor)) continue;

      for (const unit of order) {
        if (unit === 'JO' && remJo > 0 && isEligible(cursor, 'JO')) {
          remJo -= 1;
          break;
        }
        if (unit === 'JC' && remJc > 0 && isEligible(cursor, 'JC')) {
          remJc -= 1;
          break;
        }
      }
    }
    contractualEndDate = toLocalIsoDate(cursor);
  }

  return {
    hasComputedRemaining: true,
    remainingDays,
    remainingJo,
    remainingJc,
    totalAllocatedDays,
    contractualEndDate,
  };
};
