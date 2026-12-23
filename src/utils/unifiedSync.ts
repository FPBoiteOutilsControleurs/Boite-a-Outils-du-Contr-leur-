import {
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  JdtEntry,
  JdtSpecialType,
  PcBudgetLine,
  PcDelayEvent,
  PcDossierMeta,
  PcEaStatement,
  Project,
} from '../types';
import {
  computeProjectControlerDelais,
  getWalloonHolidayByDate,
  parseLocalIsoDate,
  PcDelaisInput,
  toLocalIsoDate,
} from './walloonHolidays';

const MAX_RANGE_DAYS = 365;

const addDaysIso = (iso: string, offset: number): string => {
  const dt = parseLocalIsoDate(iso);
  if (!dt) return iso;
  dt.setDate(dt.getDate() + offset);
  return toLocalIsoDate(dt);
};

export const expandIsoDateRange = (
  startIso: string,
  endIso?: string,
  capDays = MAX_RANGE_DAYS
): string[] => {
  const s = parseLocalIsoDate(startIso);
  if (!s) return [];
  const effectiveEnd =
    endIso && /^\d{4}-\d{2}-\d{2}$/.test(endIso)
      ? parseLocalIsoDate(endIso)
      : s;
  if (!effectiveEnd || effectiveEnd < s) return [toLocalIsoDate(s)];

  const result: string[] = [];
  const cursor = new Date(s.getFullYear(), s.getMonth(), s.getDate());
  let count = 0;
  while (cursor <= effectiveEnd && count < capDays) {
    result.push(toLocalIsoDate(cursor));
    cursor.setDate(cursor.getDate() + 1);
    count += 1;
  }
  return result;
};

export const sanitizeFirestoreId = (raw: string, fallbackPrefix: string): string => {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .slice(0, 128);
  return cleaned.length > 0 ? cleaned : `${fallbackPrefix}-${Date.now()}`;
};

export interface PriorityCalendarTarget {
  entryType: 'Intempérie' | 'JC';
  title: string;
  details: string;
  location: string;
}

export interface PriorityJdtTarget {
  specialType: Exclude<JdtSpecialType, 'normal'>;
  label: string;
  travauxText: string;
  evenementsText: string;
}

export interface DelaySummaryResult {
  hasComputedRemaining: boolean;
  remainingDays: number;
  remainingJo: number;
  remainingJc: number;
  totalAllocatedDays: number;
  contractualEndDate: string | null;
  intemperieDaysCount: number;
  congeDaysCount: number;
  ferieDaysCount: number;
  arretDaysCount: number;
  prolongationDaysTotal: number;
  priorityCalendarDesired: Map<string, PriorityCalendarTarget>;
  priorityJdtDesired: Map<string, PriorityJdtTarget>;
}

const SPECIAL_PRECEDENCE: Record<Exclude<JdtSpecialType, 'normal'>, number> = {
  ferie: 1,
  conge: 2,
  intemperie: 3,
  statage: 4,
};

const PC_HEADER_MARKERS = [
  '(Feuille de délai Project-Controler)',
  '(Arrêt de chantier — Feuille de délai Project-Controler)',
];

const INTEMPERIE_HEADER_RE = /^intemp[eé]rie(?:\s*:\s*.*)?$/i;

export const isPriorityHeaderLine = (line: string): boolean => {
  const trimmed = String(line || '').trim();
  if (!trimmed) return false;
  return (
    PC_HEADER_MARKERS.some((marker) => trimmed.includes(marker)) ||
    INTEMPERIE_HEADER_RE.test(trimmed)
  );
};

export const stripPriorityHeaderLine = (existingText: string): string => {
  const raw = String(existingText || '');
  if (!raw.trim()) return '';
  const lines = raw.split('\n');
  if (isPriorityHeaderLine(lines[0])) {
    return lines.slice(1).join('\n').replace(/^\n+/, '');
  }
  return raw;
};

export const prependPriorityHeaderLine = (
  existingText: string,
  priorityLine: string,
  maxLen = 5000
): string => {
  const header = String(priorityLine || '').trim();
  if (!header) return String(existingText || '').slice(0, maxLen);
  const raw = String(existingText || '');
  if (!raw.trim()) return header.slice(0, maxLen);

  const lines = raw.split('\n');
  if (isPriorityHeaderLine(lines[0])) {
    const rest = lines.slice(1).join('\n').replace(/^\n+/, '');
    const combined = rest ? `${header}\n${rest}` : header;
    return combined.slice(0, maxLen);
  }
  if (lines.some((l) => l.trim() === header)) {
    return raw.slice(0, maxLen);
  }
  return `${header}\n${raw}`.slice(0, maxLen);
};

export function computeProjectDelaySummary(
  project: Pick<Project, 'id' | 'code' | 'name' | 'commune' | 'startDate'>,
  meta: PcDossierMeta | undefined,
  delayEvents: PcDelayEvent[],
  referenceDate = new Date()
): DelaySummaryResult {
  const todayIso = toLocalIsoDate(referenceDate);
  const joursMarques: Record<string, string> = {};
  const delaisCompl: Array<{ valeur: number; unite: 'JO' | 'JC' }> = [];
  const arrets: Array<{ dateDebut: string; dateReprise?: string }> = [];

  const priorityCalendarDesired = new Map<string, PriorityCalendarTarget>();
  const priorityJdtDesired = new Map<string, PriorityJdtTarget>();

  let prolongationDaysTotal = 0;
  const intemperieDates = new Set<string>();
  const congeDates = new Set<string>();
  const ferieDates = new Set<string>();
  const arretDates = new Set<string>();

  const setPriorityTarget = (
    dateIso: string,
    specialType: Exclude<JdtSpecialType, 'normal'>,
    label: string,
    motif: string,
    observation: string
  ) => {
    const existingJdt = priorityJdtDesired.get(dateIso);
    if (
      !existingJdt ||
      SPECIAL_PRECEDENCE[specialType] >=
        SPECIAL_PRECEDENCE[existingJdt.specialType]
    ) {
      const normSimple = (s: string) =>
        s
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .trim();
      const cleanedParts = [motif, observation]
        .map((part) => String(part || '').trim())
        .filter((part) => {
          if (!part) return false;
          if (specialType === 'intemperie') {
            const np = normSimple(part);
            if (
              np === 'intemperie' ||
              np === 'intemperie (feuille de delai)' ||
              np === 'intemperie (feuille de delai project-controler)' ||
              np === 'intemperie (arret chantier)'
            ) {
              return false;
            }
          }
          return true;
        });
      const detailLine = cleanedParts.join(' — ');
      const travauxText =
        specialType === 'statage'
          ? `Chantier staté (Arrêt de chantier — Feuille de délai Project-Controler)${
              detailLine ? ` : ${detailLine}` : ''
            }`
          : specialType === 'intemperie'
          ? detailLine
            ? `Intempérie : ${detailLine}`
            : 'Intempérie'
          : specialType === 'conge'
          ? `Congé Entreprise / JC (Feuille de délai Project-Controler)${
              detailLine ? ` : ${detailLine}` : ''
            }`
          : `Jour férié (Feuille de délai Project-Controler)${
              detailLine ? ` : ${detailLine}` : ''
            }`;

      const skipJdtForKingDay =
        specialType === 'ferie' &&
        getWalloonHolidayByDate(dateIso)?.category === 'king';

      if (!skipJdtForKingDay) {
        priorityJdtDesired.set(dateIso, {
          specialType,
          label,
          travauxText: travauxText.slice(0, 5000),
          evenementsText: (
            specialType === 'intemperie'
              ? detailLine || 'Intempérie'
              : detailLine ||
                `Synchronisé automatiquement en priorité depuis la feuille de délai (${project.code}).`
          ).slice(0, 2000),
        });
      }

      const entryType: 'Intempérie' | 'JC' =
        specialType === 'intemperie' ? 'Intempérie' : 'JC';
      const normTxt = (s: string) =>
        s
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .trim();
      const normMotif = normTxt(motif);
      const normLabel = normTxt(label);
      const motifIsRedundant =
        !motif ||
        normMotif === normLabel ||
        normMotif === 'conge entreprise' ||
        normMotif === 'conge entreprise (jc)' ||
        normMotif === 'conge entreprise (feuille de delai)' ||
        normMotif === 'jour ferie' ||
        normMotif === 'intemperie' ||
        normMotif === 'intemperie (feuille de delai)';
      const calTitle = (
        !motifIsRedundant
          ? `${label} · ${motif}`
          : `${label} · ${project.commune}`
      ).slice(0, 200);
      const calDetails = (
        observation
          ? `${observation} · Priorité Feuille de Délai Project-Controler.`
          : 'Priorité Feuille de Délai Project-Controler · Journée complète.'
      ).slice(0, 600);

      priorityCalendarDesired.set(dateIso, {
        entryType,
        title: calTitle,
        details: calDetails,
        location: project.commune.slice(0, 160),
      });
    }
  };

  for (const ev of delayEvents) {
    if (ev.kind === 'prolongation') {
      const val = Math.max(0, Number(ev.durationDays) || 0);
      if (val > 0) {
        prolongationDaysTotal += val;
        delaisCompl.push({
          valeur: val,
          unite: ev.unite === 'JC' ? 'JC' : 'JO',
        });
      }
      continue;
    }

    if (ev.kind === 'arret') {
      if (!ev.startDate || !/^\d{4}-\d{2}-\d{2}$/.test(ev.startDate)) continue;
      const endReprise =
        ev.endDate && /^\d{4}-\d{2}-\d{2}$/.test(ev.endDate)
          ? ev.endDate
          : undefined;
      arrets.push({ dateDebut: ev.startDate, dateReprise: endReprise });

      // Dans Project-Controler, dateReprise = jour de reprise (donc dernier jour staté = veille de reprise, sinon jusqu'à aujourd'hui si ouvert)
      const inclusiveEnd = endReprise
        ? addDaysIso(endReprise, -1)
        : todayIso >= ev.startDate
        ? todayIso
        : ev.startDate;

      const dates =
        inclusiveEnd >= ev.startDate
          ? expandIsoDateRange(ev.startDate, inclusiveEnd, MAX_RANGE_DAYS)
          : [ev.startDate];

      for (const dt of dates) {
        arretDates.add(dt);
        setPriorityTarget(
          dt,
          'statage',
          'Chantier staté (Arrêt)',
          ev.motif || 'Chantier staté',
          ev.observation || ''
        );
      }
      continue;
    }

    // intemperie, conge, ferie
    if (!ev.startDate || !/^\d{4}-\d{2}-\d{2}$/.test(ev.startDate)) continue;
    const dates = expandIsoDateRange(
      ev.startDate,
      ev.endDate || ev.startDate,
      MAX_RANGE_DAYS
    );
    for (const dt of dates) {
      if (ev.kind === 'intemperie') {
        joursMarques[dt] = 'intemperie';
        intemperieDates.add(dt);
        setPriorityTarget(
          dt,
          'intemperie',
          'Intempérie',
          ev.motif || 'Intempérie',
          ev.observation || ''
        );
      } else if (ev.kind === 'conge') {
        joursMarques[dt] = 'conge';
        congeDates.add(dt);
        setPriorityTarget(
          dt,
          'conge',
          'Congé entreprise (JC)',
          ev.motif || 'Congé entreprise',
          ev.observation || ''
        );
      } else if (ev.kind === 'ferie') {
        joursMarques[dt] = 'ferie';
        ferieDates.add(dt);
        const walloon = getWalloonHolidayByDate(dt);
        setPriorityTarget(
          dt,
          'ferie',
          'Jour férié',
          ev.motif || walloon?.name || 'Jour férié',
          ev.observation || ''
        );
      }
    }
  }

  const pcInput: PcDelaisInput = {
    os: meta?.osDate || project.startDate || undefined,
    base: meta ? meta.baseDelai : undefined,
    unite: meta?.uniteDelai || 'JO',
    delaisCompl,
    arrets,
    dateMes: meta?.dateMes || undefined,
    joursMarques,
  };

  const computed = computeProjectControlerDelais(pcInput, referenceDate);

  return {
    ...computed,
    intemperieDaysCount: intemperieDates.size,
    congeDaysCount: congeDates.size,
    ferieDaysCount: ferieDates.size,
    arretDaysCount: arretDates.size,
    prolongationDaysTotal,
    priorityCalendarDesired,
    priorityJdtDesired,
  };
}

export async function reconcileProjectPriorityCascade(params: {
  uid: string;
  project: Project;
  meta: PcDossierMeta | undefined;
  delayEvents: PcDelayEvent[];
  budgetLines?: PcBudgetLine[];
  eaStatements?: PcEaStatement[];
  recalcFinancials?: boolean;
}): Promise<{
  calendarUpdated: number;
  jdtUpdated: number;
  projectUpdated: boolean;
}> {
  const {
    uid,
    project,
    meta,
    delayEvents,
    budgetLines = [],
    eaStatements = [],
    recalcFinancials = false,
  } = params;

  const summary = computeProjectDelaySummary(project, meta, delayEvents);
  const projectLines = budgetLines.filter((l) => l.projectId === project.id);
  const projectEas = eaStatements.filter((e) => e.projectId === project.id);

  const nextStartDate =
    meta?.osDate && /^\d{4}-\d{2}-\d{2}$/.test(meta.osDate)
      ? meta.osDate
      : project.startDate;

  const nextContractualEnd =
    summary.hasComputedRemaining && summary.contractualEndDate
      ? summary.contractualEndDate
      : project.contractualEndDate;

  const nextRemainingDays = summary.hasComputedRemaining
    ? summary.remainingDays
    : project.delaiRestantJours;

  const nextEstimatedEnd =
    !project.estimatedEndDate ||
    project.estimatedEndDate === project.contractualEndDate
      ? nextContractualEnd
      : project.estimatedEndDate;

  let nextMarcheTotal = project.marcheTotalReviseEur;
  if (recalcFinancials || projectLines.length > 0) {
    const sumBudget = projectLines.reduce(
      (acc, l) => acc + Math.max(0, l.qtePrevue) * Math.max(0, l.pu),
      0
    );
    if (projectLines.length > 0 || recalcFinancials) {
      nextMarcheTotal = Math.round(sumBudget * 100) / 100;
    }
  }

  let nextCumulValides = project.cumulEaValidesEur;
  let nextEaEnCours = project.eaEnCoursEur;
  let nextEaCoche = project.eaEnCoursCoche;
  if (recalcFinancials || projectEas.length > 0) {
    let valSum = 0;
    let curSum = 0;
    let hasExplicitEnCours = false;
    for (const ea of projectEas) {
      const amt = Math.max(0, Number(ea.montant) || 0);
      if (ea.statut === 'en_cours') {
        curSum += amt;
        hasExplicitEnCours = true;
      } else {
        valSum += amt;
      }
    }
    nextCumulValides = Math.round(valSum * 100) / 100;
    if (hasExplicitEnCours) {
      nextEaEnCours = Math.round(curSum * 100) / 100;
      nextEaCoche = nextEaEnCours > 0;
    }
  }

  const projectNeedsUpdate =
    nextStartDate !== project.startDate ||
    nextContractualEnd !== project.contractualEndDate ||
    nextEstimatedEnd !== project.estimatedEndDate ||
    nextRemainingDays !== project.delaiRestantJours ||
    nextMarcheTotal !== project.marcheTotalReviseEur ||
    nextCumulValides !== project.cumulEaValidesEur ||
    nextEaEnCours !== project.eaEnCoursEur ||
    nextEaCoche !== project.eaEnCoursCoche;

  // Lire l'état frais des entrées calendrier et JDT pour ce chantier afin de garantir 0 doublon
  const [calSnap, jdtSnap] = await Promise.all([
    getDocs(
      query(
        collection(db, 'controllers', uid, 'calendarEntries'),
        where('ownerUid', '==', uid)
      )
    ),
    getDocs(
      query(
        collection(db, 'controllers', uid, 'jdtEntries'),
        where('ownerUid', '==', uid)
      )
    ),
  ]);

  type BatchOp = (b: ReturnType<typeof writeBatch>) => void;
  const deleteOps: BatchOp[] = [];
  const updateOps: BatchOp[] = [];
  const createOps: BatchOp[] = [];

  if (projectNeedsUpdate) {
    const projRef = doc(db, 'controllers', uid, 'projects', project.id);
    updateOps.push((b) =>
      b.update(projRef, {
        startDate: nextStartDate,
        contractualEndDate: nextContractualEnd,
        estimatedEndDate: nextEstimatedEnd,
        delaiRestantJours: Math.max(-3650, Math.min(10000, Math.round(nextRemainingDays))),
        marcheTotalReviseEur: nextMarcheTotal,
        cumulEaValidesEur: nextCumulValides,
        eaEnCoursEur: nextEaEnCours,
        eaEnCoursCoche: nextEaCoche,
        updatedAt: serverTimestamp(),
      })
    );
  }

  // 1) Synchronisation prioritaire -> Calendrier B.O.C
  const existingPcCalForProject = calSnap.docs
    .filter((d) => {
      const data = d.data();
      return (
        data.projectId === project.id && data.source === 'project-controler'
      );
    })
    .map((d) => ({
      id: d.id,
      date: String(d.data().date || ''),
      title: String(d.data().title || ''),
      details: String(d.data().details || ''),
      location: String(d.data().location || ''),
      entryType: String(d.data().entryType || ''),
      allDay: Boolean(d.data().allDay),
      startTime: String(d.data().startTime || ''),
    }));

  const keptCalById = new Map<string, (typeof existingPcCalForProject)[number]>();
  let calendarUpdated = 0;

  for (const oldDoc of existingPcCalForProject) {
    const canonicalId = sanitizeFirestoreId(
      `pc-${project.id}-${oldDoc.date}`,
      'pc'
    );
    const desired = summary.priorityCalendarDesired.get(oldDoc.date);
    if (
      !desired ||
      oldDoc.id !== canonicalId ||
      oldDoc.entryType !== desired.entryType
    ) {
      deleteOps.push((b) =>
        b.delete(doc(db, 'controllers', uid, 'calendarEntries', oldDoc.id))
      );
      calendarUpdated += 1;
    } else {
      keptCalById.set(oldDoc.id, oldDoc);
    }
  }

  for (const [dateStr, desired] of summary.priorityCalendarDesired.entries()) {
    const canonicalId = sanitizeFirestoreId(`pc-${project.id}-${dateStr}`, 'pc');
    const existing = keptCalById.get(canonicalId);
    const ref = doc(db, 'controllers', uid, 'calendarEntries', canonicalId);

    if (existing) {
      if (
        existing.title !== desired.title ||
        existing.details !== desired.details ||
        existing.location !== desired.location ||
        !existing.allDay ||
        existing.startTime !== ''
      ) {
        updateOps.push((b) =>
          b.update(ref, {
            title: desired.title,
            details: desired.details,
            startTime: '',
            durationMinutes: 480,
            allDay: true,
            location: desired.location,
            updatedAt: serverTimestamp(),
          })
        );
        calendarUpdated += 1;
      }
    } else {
      createOps.push((b) =>
        b.set(ref, {
          ownerUid: uid,
          projectId: project.id,
          date: dateStr,
          title: desired.title,
          details: desired.details,
          startTime: '',
          durationMinutes: 480,
          allDay: true,
          location: desired.location,
          entryType: desired.entryType,
          source: 'project-controler',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      calendarUpdated += 1;
    }
  }

  // 2) Synchronisation prioritaire -> JDT (Mes JDT)
  const existingJdtForProject = jdtSnap.docs
    .filter((d) => d.data().projectId === project.id)
    .map((d) => ({
      id: d.id,
      date: String(d.data().date || ''),
      journalNum: Number(d.data().journalNum) || 0,
      specialType: String(d.data().specialType || 'normal') as JdtSpecialType,
      prioritySource: String(d.data().prioritySource || 'manual'),
      travaux: String(d.data().travaux || ''),
      evenements: String(d.data().evenements || ''),
      horaireDebut: String(d.data().horaireDebut || ''),
      horaireFin: String(d.data().horaireFin || ''),
      prepose: String(d.data().prepose || ''),
      ouvriersCount: Number(d.data().ouvriersCount) || 0,
      materiel: String(d.data().materiel || ''),
      materiaux: String(d.data().materiaux || ''),
      essais: String(d.data().essais || ''),
      decisions: String(d.data().decisions || ''),
      visites: String(d.data().visites || ''),
      status: String(d.data().status || 'draft'),
      signedControleurHash: String(d.data().signedControleurHash || ''),
      signedControleurEidVerified: Boolean(d.data().signedControleurEidVerified),
    }));

  const hasUserJdtContent = (j: (typeof existingJdtForProject)[number]): boolean => {
    const remainingTravaux = stripPriorityHeaderLine(j.travaux).trim();
    return Boolean(
      remainingTravaux ||
        j.ouvriersCount > 0 ||
        j.materiel.trim() ||
        j.materiaux.trim() ||
        j.essais.trim() ||
        j.decisions.trim() ||
        j.visites.trim() ||
        j.status === 'completed' ||
        j.status === 'signed' ||
        j.signedControleurHash ||
        j.signedControleurEidVerified
    );
  };

  let maxJournalNum = existingJdtForProject.reduce(
    (max, item) => Math.max(max, item.journalNum),
    0
  );

  const byDateExistingJdt = new Map<string, (typeof existingJdtForProject)[number][]>();
  for (const j of existingJdtForProject) {
    const arr = byDateExistingJdt.get(j.date) ?? [];
    arr.push(j);
    byDateExistingJdt.set(j.date, arr);
  }

  let jdtUpdated = 0;

  // Nettoyer les JDT anciennement marqués 'feuille-delai' dont la date n'est plus dans la feuille de délai
  for (const j of existingJdtForProject) {
    if (
      j.prioritySource === 'feuille-delai' &&
      !summary.priorityJdtDesired.has(j.date)
    ) {
      const ref = doc(db, 'controllers', uid, 'jdtEntries', j.id);
      if (j.id.startsWith('pcjdt-') && !hasUserJdtContent(j)) {
        deleteOps.push((b) => b.delete(ref));
      } else {
        const cleanedTravaux = stripPriorityHeaderLine(j.travaux);
        updateOps.push((b) =>
          b.update(ref, {
            specialType: 'normal',
            prioritySource: 'manual',
            ...(cleanedTravaux !== j.travaux ? { travaux: cleanedTravaux } : {}),
            updatedAt: serverTimestamp(),
          })
        );
      }
      jdtUpdated += 1;
    }
  }

  // Appliquer / créer les entrées JDT prioritaires depuis la Feuille de Délai
  const sortedDesiredJdtDates = Array.from(
    summary.priorityJdtDesired.keys()
  ).sort();

  for (const dateStr of sortedDesiredJdtDates) {
    const desired = summary.priorityJdtDesired.get(dateStr)!;
    const matchesOnDate = byDateExistingJdt.get(dateStr) ?? [];
    const canonicalId = sanitizeFirestoreId(
      `pcjdt-${project.id}-${dateStr}`,
      'pcjdt'
    );

    if (matchesOnDate.length > 0) {
      // Ne JAMAIS écraser une page JDT existante : ajouter/actualiser uniquement 1 ligne en tête des activités
      const target =
        matchesOnDate.find((m) => m.id === canonicalId) ?? matchesOnDate[0];
      const ref = doc(db, 'controllers', uid, 'jdtEntries', target.id);
      const nextTravaux = prependPriorityHeaderLine(
        target.travaux,
        desired.travauxText,
        5000
      );
      const nextEvenements = target.evenements.trim()
        ? target.evenements
        : desired.evenementsText;
      const needsSync =
        target.prioritySource !== 'feuille-delai' ||
        target.specialType !== desired.specialType ||
        nextTravaux !== target.travaux ||
        nextEvenements !== target.evenements;

      if (needsSync) {
        updateOps.push((b) =>
          b.update(ref, {
            specialType: desired.specialType,
            prioritySource: 'feuille-delai',
            ...(nextTravaux !== target.travaux ? { travaux: nextTravaux } : {}),
            ...(nextEvenements !== target.evenements
              ? { evenements: nextEvenements }
              : {}),
            updatedAt: serverTimestamp(),
          })
        );
        jdtUpdated += 1;
      }
    } else {
      maxJournalNum += 1;
      const nextNum = maxJournalNum;
      const ref = doc(db, 'controllers', uid, 'jdtEntries', canonicalId);
      const normTime = (v: string | undefined, fb: string) => {
        const m = String(v || '').trim().match(/^(\d{1,2})\s*[:hH]\s*(\d{2})/);
        return m
          ? `${String(Math.min(23, parseInt(m[1], 10))).padStart(2, '0')}:${String(Math.min(59, parseInt(m[2], 10))).padStart(2, '0')}`
          : fb;
      };
      const hDebut = normTime(meta?.horaireDebut, '07:30');
      const hFin = normTime(meta?.horaireFin, '16:00');
      const prepose = (meta?.preposeSurveillance || '').slice(0, 120);

      createOps.push((b) =>
        b.set(ref, {
          ownerUid: uid,
          projectId: project.id,
          date: dateStr,
          periodEnd: '',
          journalNum: nextNum,
          horaireDebut: hDebut,
          horaireFin: hFin,
          prepose,
          tempMatin: '',
          tempApresMidi: '',
          meteo:
            desired.specialType === 'intemperie'
              ? 'Intempérie'
              : desired.specialType === 'statage'
              ? 'Chantier staté'
              : desired.specialType === 'conge'
              ? 'Congé Entreprise'
              : 'Jour férié',
          etatAtmo: [
            desired.specialType === 'intemperie'
              ? 'Intempérie'
              : desired.specialType === 'conge'
              ? 'Congé Entreprise'
              : desired.specialType === 'ferie'
              ? 'Férié'
              : 'Aucune activité',
          ],
          specialType: desired.specialType,
          prioritySource: 'feuille-delai',
          ouvriersCount: 0,
          ouvriersSummary: '',
          travaux: desired.travauxText,
          materiel: '',
          materiaux: '',
          essais: '',
          evenements: desired.evenementsText,
          decisions: '',
          visites: '',
          status: 'draft',
          sigEntrepreneur: '',
          sigSurveillant: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      jdtUpdated += 1;
    }
  }

  const runBatched = async (ops: BatchOp[], chunkSize: number, opPath: string) => {
    const chunks: BatchOp[][] = [];
    for (let i = 0; i < ops.length; i += chunkSize) {
      chunks.push(ops.slice(i, i + chunkSize));
    }
    const waveSize = chunkSize <= 2 ? 8 : chunkSize <= 10 ? 6 : 1;
    for (let w = 0; w < chunks.length; w += waveSize) {
      await Promise.all(
        chunks.slice(w, w + waveSize).map(async (chunk) => {
          const batch = writeBatch(db);
          chunk.forEach((fn) => fn(batch));
          try {
            await batch.commit();
          } catch (batchErr) {
            console.warn(
              `[B.O.C] Lot cascade rejeté (${opPath}, ${chunk.length} ops), récupération unitaire :`,
              batchErr
            );
            for (const fn of chunk) {
              try {
                const single = writeBatch(db);
                fn(single);
                await single.commit();
              } catch (itemErr) {
                console.warn(`[B.O.C] Opération cascade ignorée (${opPath}) :`, itemErr);
              }
            }
          }
        })
      );
    }
  };

  if (deleteOps.length > 0) {
    await runBatched(deleteOps, 200, `controllers/${uid}/priority-cascade-delete`);
  }
  if (updateOps.length > 0) {
    await runBatched(updateOps, 1, `controllers/${uid}/priority-cascade-update`);
  }
  if (createOps.length > 0) {
    await runBatched(createOps, 1, `controllers/${uid}/priority-cascade-create`);
  }

  return {
    calendarUpdated,
    jdtUpdated,
    projectUpdated: projectNeedsUpdate,
  };
}

export function buildLegacyExportFromNativeProject(params: {
  project: Project;
  meta: PcDossierMeta | undefined;
  budgetLines: PcBudgetLine[];
  measurements: PcMeasurementLite[];
  eaStatements: PcEaStatement[];
  delayEvents: PcDelayEvent[];
}) {
  const { project, meta, budgetLines, measurements, eaStatements, delayEvents } =
    params;

  const joursMarques: Record<string, string> = {};
  const observationsOverrides: Record<string, string> = {};
  const delaisCompl: Array<{ valeur: number; unite: 'JO' | 'JC'; motif: string }> =
    [];
  const arrets: Array<{
    dateDebut: string;
    dateReprise?: string;
    motif: string;
  }> = [];

  for (const ev of delayEvents) {
    if (ev.kind === 'prolongation') {
      delaisCompl.push({
        valeur: ev.durationDays,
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
      for (const dt of expandIsoDateRange(ev.startDate, ev.endDate || ev.startDate)) {
        joursMarques[dt] = ev.kind;
        if (ev.motif) observationsOverrides[dt] = ev.motif;
      }
    }
  }

  return {
    exportedFrom: 'B.O.C · Project-Controler intégré',
    exportedAt: new Date().toISOString(),
    nomProjet: project.code,
    infosAdministratives: {
      marche: project.code,
      intitule: project.name,
      lieu: project.commune,
      entreprise: meta?.entrepriseNom || '',
      entrepriseAdresse: meta?.entrepriseAdresse || '',
      adresseChantier: meta?.adresseChantier || '',
      preposeSurveillance: meta?.preposeSurveillance || '',
      horaireDebut: meta?.horaireDebut || '07:30',
      horaireFin: meta?.horaireFin || '16:00',
      notes: meta?.notesAdmin || '',
    },
    marche3P: budgetLines
      .filter((l) => l.kind === '3p')
      .map((l) => ({
        poste: l.poste,
        libelle: l.libelle,
        unite: l.unite,
        qte: l.qtePrevue,
        pu: l.pu,
        qteRealisee: l.qteRealisee,
        total: Math.round(l.qtePrevue * l.pu * 100) / 100,
      })),
    avenants: budgetLines
      .filter((l) => l.kind === 'avenant')
      .map((l) => ({
        poste: l.poste,
        libelle: l.libelle,
        unite: l.unite,
        qte: l.qtePrevue,
        pu: l.pu,
        qteRealisee: l.qteRealisee,
        total: Math.round(l.qtePrevue * l.pu * 100) / 100,
      })),
    carnetMesurage: measurements,
    historiqueEA: eaStatements.map((ea) => ({
      numero: ea.numero,
      date: ea.date,
      montant: ea.montant,
      statut: ea.statut,
      enCours: ea.statut === 'en_cours',
      note: ea.note,
    })),
    delais: {
      os: meta?.osDate || project.startDate,
      base: meta?.baseDelai ?? project.delaiRestantJours,
      unite: meta?.uniteDelai || 'JO',
      dateMes: meta?.dateMes || '',
      finCalendrier: project.contractualEndDate,
      delaisCompl,
      arrets,
      joursMarques,
      observationsOverrides,
    },
  };
}

interface PcMeasurementLite {
  poste: string;
  troncon: string;
  longueur: number;
  largeur: number;
  hauteur: number;
  quantite: number;
  date: string;
  note: string;
}
