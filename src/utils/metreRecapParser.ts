import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { normSearch, PcPosteItem, PcProjectV2 } from './pcEngine';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

export interface MetreRecapPoste {
  code?: string;
  numero: string;
  chapitre?: string;
  typePrix?: string;
  libelle: string;
  unite: string;
  qte: number;
  quantite?: number;
  qteUnitaire: boolean;
  section?: string;
  remarques?: string;
  ref?: string;
  page?: number;
}

export interface MetreRecapParseResult {
  fileName: string;
  numPages: number;
  postes: MetreRecapPoste[];
  marcheRef?: string;
  titre?: string;
  rawTextPreview: string;
}

export interface RapprochementMatch {
  statut: 'exact' | 'ecart_qte' | 'ecart_libelle' | 'absent_3p' | 'absent_mr';
  poste3p?: PcPosteItem;
  posteMr?: MetreRecapPoste;
  ecartQte?: number;
  note: string;
}

export interface Rapprochement3PMRReport {
  total3p: number;
  totalMr: number;
  exacts: number;
  ecartsQte: number;
  absents3p: number;
  absentsMr: number;
  rows: RapprochementMatch[];
}

interface PdfTextItem {
  str: string;
  x: number;
  y: number;
  h: number;
}

interface PdfRow {
  y: number;
  items: PdfTextItem[];
}

interface RawPosteBuilder {
  numero: string;
  code: string;
  libLines: string[];
  chapitre: string;
  typePrix: string;
  unite: string;
  quantite: number;
  section: string;
  remLines: string[];
  page: number;
}

const REMARK_PREFIX_RE =
  /^(Remarque\(?s?\)?|Localisation\(?s?\)?|Type|Information\(?s?\)?|Caract[ée]ristiques?|Dimensions?|Diam[èe]tre|Destination|Concerne|Appui|Remblai(?:\s+lat[ée]ral(?:\s+et\s+initial)?)?|Mat[ée]riau(?:x)?|Mati[èe]re|Hauteur|Larg(?:u)?eur|[EÉ]paisseur|Voici\s+quelques\s+donn[ée]es|Plan(?:\s+terrier)?)\s*:/i;

/**
 * Extrait un code article Qualiroutes normalisé (ex. "G.2.2.8.2") depuis une chaîne Chapitre
 * (ex. "G. 2.2.8.2." -> "G.2.2.8.2", "A.R. 14/01/2013 art 36" -> "").
 */
export function extractQualiroutesRefFromChapitre(chapitre: string): string {
  const clean = String(chapitre || '').trim();
  if (!clean) return '';
  const m = clean.match(/\b([A-Q])\s*\.\s*(\d+(?:\s*\.\s*\d+)*)/i);
  if (!m) return '';
  const letter = m[1].toUpperCase();
  const nums = m[2].replace(/\s+/g, '').replace(/\.+$/, '');
  return nums ? `${letter}.${nums}` : '';
}

function parseFrNum(raw: string): number | null {
  const cleaned = raw
    .replace(/\u00A0/g, '')
    .replace(/\s+/g, '')
    .replace(/\.(?=\d{3}(?:[,.]|$))/g, '')
    .replace(',', '.');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

const KNOWN_UNITS = new Set([
  'm',
  'ml',
  'm²',
  'm2',
  'm³',
  'm3',
  'p',
  'pce',
  'pces',
  'pc',
  'u',
  'fft',
  'ff',
  'forf',
  'kg',
  't',
  'to',
  'h',
  'j',
  'jo',
  'jc',
  'mois',
  'sem',
  'l',
  'km',
  'm3/km',
  '%',
  'pm',
  'qf',
]);

function looksLikeUnit(tok: string): boolean {
  const t = tok.toLowerCase().trim();
  return KNOWN_UNITS.has(t) || /^[m³²pufjkt]{1,4}$/i.test(t);
}

function normUnit(u: string): string {
  const s = normSearch(u)
    .replace(/³/g, '3')
    .replace(/²/g, '2')
    .replace(/\./g, '')
    .replace(/\s+/g, '');
  if (s === 'pce' || s === 'pces' || s === 'piece' || s === 'pieces' || s === 'u' || s === 'pc') {
    return 'p';
  }
  if (s === 'ff' || s === 'forf' || s === 'forfait' || s === 'ft') return 'f';
  if (s === 'mct' || s === 'ml') return 'm';
  return s;
}

function tokenOverlapScore(a: string, b: string): number {
  const tok = (s: string) =>
    new Set(
      normSearch(s)
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 3)
    );
  const sa = tok(a);
  const sb = tok(b);
  if (sa.size === 0 || sb.size === 0) return 0;
  let common = 0;
  sa.forEach((w) => {
    if (sb.has(w)) common += 1;
  });
  return common / Math.max(sa.size, sb.size);
}

async function parseGenericFallback(
  pdf: pdfjsLib.PDFDocumentProxy
): Promise<{ postes: MetreRecapPoste[]; rawChunks: string[] }> {
  const allLines: Array<{ page: number; text: string }> = [];
  const rawChunks: string[] = [];

  for (let p = 1; p <= pdf.numPages; p += 1) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();

    const rowMap = new Map<number, Array<{ x: number; str: string }>>();
    for (const it of tc.items) {
      if (!('str' in it) || !it.str.trim()) continue;
      const tr = Array.isArray(it.transform) ? it.transform : [1, 0, 0, 1, 0, 0];
      const x = Number(tr[4]) || 0;
      const rawY = Number(tr[5]) || 0;
      let matchedY: number | null = null;
      for (const existingY of rowMap.keys()) {
        if (Math.abs(existingY - rawY) <= 3.5) {
          matchedY = existingY;
          break;
        }
      }
      const keyY = matchedY ?? Math.round(rawY);
      const bucket = rowMap.get(keyY) || [];
      bucket.push({ x, str: it.str.trim() });
      rowMap.set(keyY, bucket);
    }

    const sortedYs = Array.from(rowMap.keys()).sort((a, b) => b - a);
    for (const y of sortedYs) {
      const cells = (rowMap.get(y) || []).sort((a, b) => a.x - b.x);
      const lineText = cells.map((c) => c.str).join('  ').replace(/\s{3,}/g, '  ').trim();
      if (lineText) {
        allLines.push({ page: p, text: lineText });
        if (rawChunks.length < 40) rawChunks.push(lineText);
      }
    }
  }

  const postes: MetreRecapPoste[] = [];
  let currentPoste: MetreRecapPoste | null = null;
  const seenKey = new Set<string>();

  const pushCurrent = () => {
    if (!currentPoste) return;
    const key = `${currentPoste.numero}::${normSearch(currentPoste.libelle).slice(0, 40)}`;
    if (!seenKey.has(key) && (currentPoste.libelle.length > 2 || currentPoste.qte > 0)) {
      seenKey.add(key);
      postes.push(currentPoste);
    }
    currentPoste = null;
  };

  const rePosteStart =
    /^(?:(\d{1,3}(?:[.-]\d{1,3}){1,4})|([A-Z]\.\d+(?:\.\d+){1,3}))\s+(.+)$/;
  const reTailQte =
    /\s+([a-zA-Zéè²³%/.]{1,8})\s+(QF|PM|[\d\s.,]+)(?:\s+[\d\s.,€]+){0,2}$/i;

  for (const { page, text } of allLines) {
    if (/^(total|sous-total|report|a reporter|page\s+\d|métré récapitulatif)/i.test(text)) {
      pushCurrent();
      continue;
    }

    const mStart = text.match(rePosteStart);
    if (mStart) {
      pushCurrent();
      const numero = (mStart[1] || mStart[2] || '').trim();
      let rest = mStart[3].trim();
      let unite = 'fft';
      let qte = 0;
      let qteUnitaire = false;
      let ref = '';

      const refMatch = rest.match(/\b([A-Q]\.\d+(?:\.\d+){0,4})\b/);
      if (refMatch) ref = refMatch[1];

      const tail = rest.match(reTailQte);
      if (tail && looksLikeUnit(tail[1])) {
        unite = tail[1].trim();
        const rawQ = tail[2].trim().toUpperCase();
        if (rawQ === 'QF' || rawQ === 'PM') {
          qte = 0;
          qteUnitaire = true;
        } else {
          const parsed = parseFrNum(rawQ);
          if (parsed !== null) qte = parsed;
        }
        rest = rest.slice(0, rest.length - tail[0].length).trim();
      } else {
        const endNum = rest.match(/\s+([\d\s]+[,.]\d{1,4}|\d+)$/);
        if (endNum) {
          const parsed = parseFrNum(endNum[1]);
          if (parsed !== null && parsed < 1e7) {
            qte = parsed;
            rest = rest.slice(0, rest.length - endNum[0].length).trim();
          }
        }
      }

      currentPoste = {
        numero,
        code: numero,
        libelle: rest,
        unite,
        qte,
        quantite: qte,
        qteUnitaire,
        ref,
        page,
      };
      continue;
    }

    if (currentPoste) {
      if (REMARK_PREFIX_RE.test(text)) {
        currentPoste.remarques = currentPoste.remarques
          ? `${currentPoste.remarques}\n${text}`
          : text;
        continue;
      }
      const tailOnly = text.match(/^(.*?)\s+([a-zA-Zéè²³%/.]{1,8})\s+(QF|PM|[\d\s.,]+)$/i);
      if (tailOnly && looksLikeUnit(tailOnly[2])) {
        if (tailOnly[1].trim()) {
          currentPoste.libelle = `${currentPoste.libelle} ${tailOnly[1].trim()}`.trim();
        }
        currentPoste.unite = tailOnly[2].trim();
        const rawQ = tailOnly[3].trim().toUpperCase();
        if (rawQ === 'QF' || rawQ === 'PM') {
          currentPoste.qte = 0;
          currentPoste.quantite = 0;
          currentPoste.qteUnitaire = true;
        } else {
          const parsed = parseFrNum(rawQ);
          if (parsed !== null) {
            currentPoste.qte = parsed;
            currentPoste.quantite = parsed;
          }
        }
      } else if (text.length > 2 && text.length < 180 && !/^\d+$/.test(text)) {
        currentPoste.libelle = `${currentPoste.libelle} ${text}`.trim();
        if (!currentPoste.ref) {
          const rm = text.match(/\b([A-Q]\.\d+(?:\.\d+){0,4})\b/);
          if (rm) currentPoste.ref = rm[1];
        }
      }
    }
  }
  pushCurrent();

  return { postes, rawChunks };
}

export async function parseMetreRecapPdf(
  file: File
): Promise<MetreRecapParseResult> {
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buffer) }).promise;

  const postes: MetreRecapPoste[] = [];
  const rawChunks: string[] = [];
  let currentSection = '';
  let current: RawPosteBuilder | null = null;

  const flush = () => {
    if (!current) return;
    const libelle = current.libLines.join(' ').replace(/\s+/g, ' ').trim();
    const remarques = current.remLines
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join('\n')
      .trim();
    const chapitre = current.chapitre.replace(/\s+/g, ' ').trim();
    const ref = extractQualiroutesRefFromChapitre(chapitre);
    const qteUnitaire =
      /^(QF|PM)$/i.test(current.typePrix) ||
      (current.quantite === 0 && /^(QF|PM)$/i.test(current.unite));

    if (current.numero && (libelle || current.code || remarques)) {
      postes.push({
        numero: current.numero,
        code: current.code,
        chapitre,
        typePrix: current.typePrix,
        libelle,
        unite: current.unite,
        qte: current.quantite,
        quantite: current.quantite,
        qteUnitaire,
        ...(current.section ? { section: current.section } : {}),
        ...(ref ? { ref } : {}),
        remarques,
        page: current.page,
      });
    }
    current = null;
  };

  for (let p = 1; p <= pdf.numPages; p += 1) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    const rawItems: PdfTextItem[] = [];

    for (const raw of tc.items) {
      const it = raw as { str?: string; transform?: number[]; height?: number };
      if (typeof it.str !== 'string' || !it.str.trim() || !Array.isArray(it.transform)) continue;
      rawItems.push({
        str: it.str.trim(),
        x: Number(it.transform[4]) || 0,
        y: Number(it.transform[5]) || 0,
        h: Number(it.height) || 0,
      });
    }
    rawItems.sort((a, b) => b.y - a.y || a.x - b.x);

    const headerAnchor = rawItems.find(
      (it) => it.y > 550 && /^(Quantit[ée]|Prix Unitaire|Chapitre)$/i.test(it.str)
    );
    const maxBodyY = headerAnchor ? headerAnchor.y - 4 : 735;

    const footerItems = rawItems.filter(
      (it) => it.y < 80 && /^(Service d['’]étude|Imprimé le)/i.test(it.str)
    );
    const minBodyY =
      footerItems.length > 0 ? Math.max(...footerItems.map((it) => it.y)) + 4 : 42;

    const rows: PdfRow[] = [];
    for (const it of rawItems) {
      if (it.y >= maxBodyY || it.y <= minBodyY) continue;
      let row = rows.find((r) => Math.abs(r.y - it.y) <= 2.5);
      if (!row) {
        row = { y: it.y, items: [] };
        rows.push(row);
      }
      row.items.push(it);
    }
    rows.sort((a, b) => b.y - a.y);

    for (const row of rows) {
      row.items.sort((a, b) => a.x - b.x);
      const first = row.items[0];
      if (!first) continue;

      const joinedRow = row.items.map((i) => i.str).join(' ');
      if (rawChunks.length < 40 && joinedRow.trim()) {
        rawChunks.push(joinedRow.trim());
      }

      // Bannière de section (police >= 11.2pt alignée à gauche)
      if (first.h >= 11.2 && first.x < 65 && row.items.length <= 2) {
        flush();
        const bannerTxt = joinedRow.trim();
        if (bannerTxt && !/^Collecteur$/i.test(bannerTxt)) {
          currentSection = bannerTxt;
        }
        continue;
      }

      // Ligne de précision / remarque (police ~9pt à gauche, ou préfixe Remarque/Localisation/...)
      const isRemark =
        (first.h > 0 && first.h <= 9.4 && first.x < 65) ||
        (first.x < 65 && REMARK_PREFIX_RE.test(joinedRow));
      if (isRemark) {
        if (current) {
          current.remLines.push(joinedRow);
        }
        continue;
      }

      // Début d'un poste : N° entier à gauche (x < 85) + Code ou Libellé sur la même ligne
      const hasCodeOrLib = row.items.some((i) => i.x >= 95);
      if (/^\d{1,5}$/.test(first.str) && first.x < 85 && hasCodeOrLib) {
        flush();
        const codeItem = row.items.find((i) => i.x >= 90 && i.x < 170);
        const libItems = row.items.filter((i) => i.x >= 170);
        current = {
          numero: first.str.replace(/^0+(?=\d)/, ''),
          code: codeItem ? codeItem.str : '',
          libLines: libItems.length ? [libItems.map((i) => i.str).join(' ')] : [],
          chapitre: '',
          typePrix: '',
          unite: '',
          quantite: 0,
          section: currentSection,
          remLines: [],
          page: p,
        };
        continue;
      }

      if (!current) continue;

      // Ligne métadonnées (Chapitre | Type de prix | Unité | Quantité)
      const metaType = row.items.find(
        (i) => i.x >= 95 && i.x < 165 && /^(QP|PG|SR|F|TP)$/i.test(i.str)
      );
      const metaQty = row.items.find(
        (i) => i.x >= 225 && i.x < 355 && /^\d[\d\s]*[.,]\d+$/.test(i.str)
      );
      if (metaType || metaQty) {
        const chapItem = row.items.find((i) => i.x < 95);
        const unitItem = row.items.find((i) => i.x >= 170 && i.x < 235);
        if (chapItem) {
          current.chapitre = current.chapitre
            ? `${current.chapitre} ${chapItem.str}`
            : chapItem.str;
        }
        if (metaType) current.typePrix = metaType.str.toUpperCase();
        if (unitItem) current.unite = unitItem.str;
        if (metaQty) {
          const val = parseFrNum(metaQty.str);
          if (val !== null) current.quantite = val;
        }
        continue;
      }

      // Suite multi-ligne du Chapitre à gauche (ex. "A.R." -> "14/01/2013" -> "art 36")
      if (first.x < 95 && current.chapitre && current.remLines.length === 0) {
        const chapParts = row.items.filter((i) => i.x < 95).map((i) => i.str);
        if (chapParts.length > 0) {
          current.chapitre = `${current.chapitre} ${chapParts.join(' ')}`.trim();
        }
        const extraLib = row.items.filter((i) => i.x >= 165);
        if (extraLib.length > 0) {
          current.libLines.push(extraLib.map((i) => i.str).join(' '));
        }
        continue;
      }

      // Suite multi-ligne du Libellé (x >= 165)
      const libCont = row.items.filter((i) => i.x >= 165);
      if (libCont.length > 0 && current.remLines.length === 0) {
        current.libLines.push(libCont.map((i) => i.str).join(' '));
      }
    }
  }
  flush();

  if (postes.length === 0) {
    const fallback = await parseGenericFallback(pdf);
    return {
      fileName: file.name,
      numPages: pdf.numPages,
      postes: fallback.postes,
      rawTextPreview: fallback.rawChunks.join('\n'),
    };
  }

  return {
    fileName: file.name,
    numPages: pdf.numPages,
    postes,
    rawTextPreview: rawChunks.join('\n'),
  };
}

function matchMrPosteFor3P(
  p: PcPosteItem,
  byNumero: Map<string, MetreRecapPoste>,
  byCode: Map<string, MetreRecapPoste[]>,
  usedMrNums: Set<string>
): MetreRecapPoste | undefined {
  const cleanId = p.id.trim();
  const numId = cleanId.replace(/^0+(?=\d)/, '');
  let matched: MetreRecapPoste | undefined = byNumero.get(numId);

  if (!matched) {
    const candidates =
      byCode.get(cleanId.toUpperCase()) ||
      (p.code ? byCode.get(p.code.trim().toUpperCase()) : undefined);
    if (candidates && candidates.length > 0) {
      const available = candidates.filter((c) => !usedMrNums.has(c.numero));
      const pool = available.length > 0 ? available : candidates;
      if (pool.length === 1) {
        matched = pool[0];
      } else {
        matched = [...pool].sort((a, b) => {
          const sa =
            tokenOverlapScore(p.desc, a.libelle) +
            (Math.abs((p.qte || 0) - (a.qte || 0)) < 0.01 ? 0.5 : 0);
          const sb =
            tokenOverlapScore(p.desc, b.libelle) +
            (Math.abs((p.qte || 0) - (b.qte || 0)) < 0.01 ? 0.5 : 0);
          return sb - sa;
        })[0];
      }
    }
  }

  return matched;
}

function buildMrIndexes(mrPostes: MetreRecapPoste[]) {
  const byNumero = new Map<string, MetreRecapPoste>();
  const byCode = new Map<string, MetreRecapPoste[]>();
  for (const mr of mrPostes) {
    const numKey = mr.numero.trim().replace(/^0+(?=\d)/, '');
    if (numKey && !byNumero.has(numKey)) {
      byNumero.set(numKey, mr);
    }
    const codeKey = (mr.code || '').trim().toUpperCase();
    if (codeKey) {
      const list = byCode.get(codeKey) || [];
      list.push(mr);
      byCode.set(codeKey, list);
    }
  }
  return { byNumero, byCode };
}

/**
 * Lie les remarques/précisions, codes et chapitres Qualiroutes extraits d'un Métré Récapitulatif
 * aux postes du bordereau 3P.
 */
export function lierMetreRecapAuMarche3P(
  marche3P: PcPosteItem[],
  mrPostes: MetreRecapPoste[]
): {
  updated: PcPosteItem[];
  matchedCount: number;
  linkedCount: number;
  enrichedRemarksCount: number;
  enrichedRefCount: number;
} {
  if (!mrPostes.length || !marche3P.length) {
    return {
      updated: marche3P,
      matchedCount: 0,
      linkedCount: 0,
      enrichedRemarksCount: 0,
      enrichedRefCount: 0,
    };
  }

  const { byNumero, byCode } = buildMrIndexes(mrPostes);
  const usedMrNums = new Set<string>();
  let linkedCount = 0;
  let enrichedRemarksCount = 0;
  let enrichedRefCount = 0;

  const updated = marche3P.map((p) => {
    const matched = matchMrPosteFor3P(p, byNumero, byCode, usedMrNums);
    if (!matched) {
      return p;
    }
    usedMrNums.add(matched.numero);
    linkedCount += 1;

    const qualiRef = matched.ref || extractQualiroutesRefFromChapitre(matched.chapitre || '');
    const nextRef = p.ref || qualiRef || '';
    if (!p.ref && qualiRef) {
      enrichedRefCount += 1;
    }
    const nextRemarks = matched.remarques?.trim() || p.remarques || '';
    if (matched.remarques?.trim()) {
      enrichedRemarksCount += 1;
    }

    return {
      ...p,
      ...(nextRef ? { ref: nextRef } : {}),
      ...(matched.code ? { code: matched.code } : {}),
      ...(nextRemarks ? { remarques: nextRemarks } : {}),
    };
  });

  return {
    updated,
    matchedCount: linkedCount,
    linkedCount,
    enrichedRemarksCount,
    enrichedRefCount,
  };
}

export function analyserRapprochement3PMR(
  data: PcProjectV2,
  mrPostes: MetreRecapPoste[]
): Rapprochement3PMRReport {
  const rows: RapprochementMatch[] = [];
  const usedMrNums = new Set<string>();
  const { byNumero, byCode } = buildMrIndexes(mrPostes);

  let exacts = 0;
  let ecartsQte = 0;
  let absentsMr = 0;

  for (const p3 of data.marche3P || []) {
    let found = matchMrPosteFor3P(p3, byNumero, byCode, usedMrNums);
    if (!found && p3.desc) {
      const targetLib = normSearch(p3.desc).slice(0, 36);
      if (targetLib.length >= 10) {
        found = mrPostes.find(
          (x) => !usedMrNums.has(x.numero) && normSearch(x.libelle).includes(targetLib)
        );
      }
    }

    if (!found) {
      absentsMr += 1;
      rows.push({
        statut: 'absent_mr',
        poste3p: p3,
        note: 'Présent au 3P, introuvable dans le Métré Récapitulatif PDF.',
      });
      continue;
    }

    usedMrNums.add(found.numero);
    const ecartQte = Math.round(((Number(p3.qte) || 0) - (Number(found.qte) || 0)) * 1000) / 1000;
    const unitDiffers =
      Boolean(p3.u && found.unite) && normUnit(p3.u) !== normUnit(found.unite);
    if ((Math.abs(ecartQte) > 0.005 && !found.qteUnitaire) || unitDiffers) {
      ecartsQte += 1;
      const parts: string[] = [];
      if (Math.abs(ecartQte) > 0.005 && !found.qteUnitaire) {
        parts.push(`Écart Qté : 3P = ${p3.qte} vs MR = ${found.qte}`);
      }
      if (unitDiffers) {
        parts.push(`Unité : 3P = "${p3.u}" vs MR = "${found.unite}"`);
      }
      rows.push({
        statut: 'ecart_qte',
        poste3p: p3,
        posteMr: found,
        ecartQte,
        note: parts.join(' · '),
      });
    } else {
      exacts += 1;
      rows.push({
        statut: 'exact',
        poste3p: p3,
        posteMr: found,
        ecartQte: 0,
        note: 'Concordant 3P ↔ Métré Récapitulatif',
      });
    }
  }

  let absents3p = 0;
  for (const mr of mrPostes) {
    if (!usedMrNums.has(mr.numero)) {
      absents3p += 1;
      rows.push({
        statut: 'absent_3p',
        posteMr: mr,
        note: 'Présent dans le Métré Récapitulatif PDF, absent du bordereau 3P.',
      });
    }
  }

  return {
    total3p: (data.marche3P || []).length,
    totalMr: mrPostes.length,
    exacts,
    ecartsQte,
    absents3p,
    absentsMr,
    rows,
  };
}
