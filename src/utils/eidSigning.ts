import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';
import jsPDF from 'jspdf';
import JSZip from 'jszip';
import { PDFArray, PDFDocument, PDFName, PDFRef, PDFString } from 'pdf-lib';
import { JdtEntry, PcDossierMeta, Project } from '../types';
import { formatDateFrShort, parseOuvriersFromEntry } from './jdtHelpers';

const MM_TO_PT = 72 / 25.4;

interface SignatureFieldSpec {
  pageNumber: number; // 1-indexed
  fieldName: string;
  tooltip: string;
  role: 'ctrl' | 'ent';
  rectMm: { x: number; y: number; w: number; h: number };
}

interface RenderedJdtSignatureAnchor {
  pageNumber: number;
  sigRectMm: { x: number; y: number; w: number; h: number };
  entSigRectMm: { x: number; y: number; w: number; h: number };
}

function buildSigFieldName(entry: JdtEntry, idx: number, role: 'ctrl' | 'ent'): string {
  const num = String(entry.journalNum || idx + 1).padStart(3, '0');
  const safeDate = (entry.date || '').replace(/[^0-9-]/g, '');
  const safeId = (entry.id || String(idx + 1)).replace(/[^A-Za-z0-9_-]/g, '').slice(-12);
  const prefix = role === 'ctrl' ? 'Sig_Ctrl_JDT' : 'Sig_Ent_JDT';
  return `${prefix}_${num}_${safeDate}_${safeId}`;
}

function getIsoWeekKeyForFile(iso: string): string {
  const m = (iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return 'AUTRES';
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const dayNum = (dt.getDay() + 6) % 7;
  const thursday = new Date(dt);
  thursday.setDate(dt.getDate() + 3 - dayNum);
  const yearStart = new Date(thursday.getFullYear(), 0, 1);
  const weekNo = Math.ceil(((thursday.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${thursday.getFullYear()}-S${String(weekNo).padStart(2, '0')}`;
}

async function injectEmptySignatureFieldsIntoPdf(
  pdfBytes: ArrayBuffer,
  specs: SignatureFieldSpec[]
): Promise<Uint8Array> {
  if (specs.length === 0) return new Uint8Array(pdfBytes);

  const pdfDoc = await PDFDocument.load(pdfBytes);
  // jsPDF ajoute /OpenAction par défaut, ce qui déclenche l'alerte de sécurité Acrobat à la signature.
  pdfDoc.catalog.delete(PDFName.of('OpenAction'));

  const context = pdfDoc.context;
  const pages = pdfDoc.getPages();
  const fieldRefs: PDFRef[] = [];

  for (const spec of specs) {
    const page = pages[spec.pageNumber - 1];
    if (!page) continue;
    const pageHeightPt = page.getHeight();
    const wPt = Number((spec.rectMm.w * MM_TO_PT).toFixed(2));
    const hPt = Number((spec.rectMm.h * MM_TO_PT).toFixed(2));
    const x1 = Number((spec.rectMm.x * MM_TO_PT).toFixed(2));
    const x2 = Number((x1 + wPt).toFixed(2));
    const y1 = Number((pageHeightPt - (spec.rectMm.y + spec.rectMm.h) * MM_TO_PT).toFixed(2));
    const y2 = Number((y1 + hPt).toFixed(2));

    const strokeRgb = spec.role === 'ent' ? '0.02 0.47 0.34' : '0.039 0.357 0.612';
    const fillRgb = spec.role === 'ent' ? '0.935 0.99 0.965' : '0.945 0.976 1';
    const apContent = [
      'q',
      `${fillRgb} rg`,
      `0 0 ${wPt} ${hPt} re f`,
      `${strokeRgb} RG`,
      '0.75 w',
      '[3 2] 0 d',
      `0.5 0.5 ${Math.max(1, wPt - 1).toFixed(2)} ${Math.max(1, hPt - 1).toFixed(2)} re S`,
      'Q',
    ].join('\n');

    const apStream = context.flateStream(apContent, {
      Type: 'XObject',
      Subtype: 'Form',
      FormType: 1,
      BBox: [0, 0, wPt, hPt],
      Resources: context.obj({}),
    });
    const apRef = context.register(apStream);

    const widgetDict = context.obj({
      Type: PDFName.of('Annot'),
      Subtype: PDFName.of('Widget'),
      FT: PDFName.of('Sig'),
      T: PDFString.of(spec.fieldName),
      TU: PDFString.of(spec.tooltip),
      F: 132, // Print (4) + Locked (128)
      Rect: [x1, y1, x2, y2],
      P: page.ref,
      Border: [0, 0, 0],
      AP: context.obj({ N: apRef }),
    });

    const widgetRef = context.register(widgetDict);
    fieldRefs.push(widgetRef);

    const existingAnnots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    if (existingAnnots) {
      existingAnnots.push(widgetRef);
    } else {
      page.node.set(PDFName.of('Annots'), context.obj([widgetRef]));
    }
  }

  if (fieldRefs.length > 0) {
    const acroForm = context.obj({
      Fields: fieldRefs,
      NeedAppearances: false,
    });
    pdfDoc.catalog.set(PDFName.of('AcroForm'), context.register(acroForm));
  }

  return pdfDoc.save({ useObjectStreams: false });
}

const MAX_PDF_BYTES = 25 * 1024 * 1024; // 25 Mo max par PDF
const MAX_CMS_CONTENTS_BYTES = 2 * 1024 * 1024; // 2 Mo max par bloc PKCS#7

let pkiEngineReady = false;
function ensurePkiEngine(): void {
  if (pkiEngineReady) return;
  if (typeof globalThis === 'undefined' || !globalThis.crypto?.subtle) {
    throw new Error(
      'Web Crypto API (crypto.subtle) indisponible dans ce contexte navigateur.'
    );
  }
  pkijs.setEngine(
    'webcrypto',
    new pkijs.CryptoEngine({
      name: 'webcrypto',
      crypto: globalThis.crypto,
      subtle: globalThis.crypto.subtle,
    })
  );
  pkiEngineReady = true;
}

export async function sha256FullHex(data: BufferSource | string): Promise<string> {
  if (typeof globalThis === 'undefined' || !globalThis.crypto?.subtle) {
    throw new Error(
      'Impossible de calculer une empreinte cryptographique SHA-256 (Web Crypto indisponible).'
    );
  }
  const input: BufferSource =
    typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const buf = await globalThis.crypto.subtle.digest('SHA-256', input);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

export async function computeCanonicalJdtDigest(
  entry: JdtEntry,
  projectCode?: string
): Promise<{ fullHex: string; shortHex: string }> {
  const normalizedWorkers = parseOuvriersFromEntry(entry)
    .map((r) => `${r.firme.trim()}|${r.metier.trim()}|${Number(r.nbre) || 0}`)
    .join(';');
  const payload = [
    'BOC-JDT-CANONICAL-V1',
    entry.id,
    projectCode || entry.projectId,
    entry.date,
    entry.periodStart || '',
    entry.periodEnd || '',
    String(entry.journalNum || 0),
    entry.horaireDebut || '',
    entry.horaireFin || '',
    entry.prepose || '',
    entry.tempMatin || '',
    entry.tempApresMidi || '',
    (entry.etatAtmo || []).map((x) => x.trim()).filter(Boolean).join('|'),
    entry.meteo || '',
    entry.specialType || 'normal',
    String(entry.ouvriersCount || 0),
    normalizedWorkers,
    entry.travaux || '',
    entry.materiel || '',
    entry.materiaux || '',
    entry.essais || '',
    entry.evenements || '',
    entry.decisions || '',
    entry.visites || '',
  ].join('\n§\n');
  const fullHex = await sha256FullHex(payload);
  return {
    fullHex,
    shortHex: fullHex.slice(0, 32),
  };
}

// ---------------------------------------------------------------------------
// PDF Fonts & Logo helpers (autonomes pour éviter les imports circulaires)
// ---------------------------------------------------------------------------
const JDT_FONT_CACHE = new Map<string, string>();
let JDT_LOGO_DATA_URL_CACHE: string | null | undefined = undefined;

async function fetchAssetBase64(url: string): Promise<string | null> {
  if (JDT_FONT_CACHE.has(url)) return JDT_FONT_CACHE.get(url) || null;
  try {
    const resp = await fetch(url);
    if (!resp.ok) return null;
    const ab = await resp.arrayBuffer();
    const bytes = new Uint8Array(ab);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    const b64 = btoa(binary);
    JDT_FONT_CACHE.set(url, b64);
    return b64;
  } catch {
    return null;
  }
}

async function fetchInasepLogoDataUrl(): Promise<string | null> {
  if (JDT_LOGO_DATA_URL_CACHE !== undefined) return JDT_LOGO_DATA_URL_CACHE;
  const b64 = await fetchAssetBase64(`${import.meta.env.BASE_URL}assets/inasep-jdt-logo.jpg`);
  JDT_LOGO_DATA_URL_CACHE = b64 ? `data:image/jpeg;base64,${b64}` : null;
  return JDT_LOGO_DATA_URL_CACHE;
}

async function loadJdtPdfFonts(doc: jsPDF): Promise<{ sans: string; mono: string }> {
  const [sansReg, sansBold, sansItal, monoReg, monoBold] = await Promise.all([
    fetchAssetBase64(`${import.meta.env.BASE_URL}fonts/LiberationSans-Regular.ttf`),
    fetchAssetBase64(`${import.meta.env.BASE_URL}fonts/LiberationSans-Bold.ttf`),
    fetchAssetBase64(`${import.meta.env.BASE_URL}fonts/LiberationSans-Italic.ttf`),
    fetchAssetBase64(`${import.meta.env.BASE_URL}fonts/JetBrainsMono-Regular.ttf`),
    fetchAssetBase64(`${import.meta.env.BASE_URL}fonts/JetBrainsMono-Bold.ttf`),
  ]);

  let sans = 'helvetica';
  if (sansReg) {
    doc.addFileToVFS('LiberationSans-Regular.ttf', sansReg);
    doc.addFont('LiberationSans-Regular.ttf', 'ArialPC', 'normal');
    doc.addFont('LiberationSans-Regular.ttf', 'ArialPC', 'italic');
    if (sansItal) {
      doc.addFileToVFS('LiberationSans-Italic.ttf', sansItal);
      doc.addFont('LiberationSans-Italic.ttf', 'ArialPC', 'italic');
    }
    if (sansBold) {
      doc.addFileToVFS('LiberationSans-Bold.ttf', sansBold);
      doc.addFont('LiberationSans-Bold.ttf', 'ArialPC', 'bold');
      doc.addFont('LiberationSans-Bold.ttf', 'ArialPC', 'bolditalic');
    } else {
      doc.addFont('LiberationSans-Regular.ttf', 'ArialPC', 'bold');
      doc.addFont('LiberationSans-Regular.ttf', 'ArialPC', 'bolditalic');
    }
    sans = 'ArialPC';
  }

  let mono = 'courier';
  if (monoReg) {
    doc.addFileToVFS('JetBrainsMono-Regular.ttf', monoReg);
    doc.addFont('JetBrainsMono-Regular.ttf', 'MonoPC', 'normal');
    if (monoBold) {
      doc.addFileToVFS('JetBrainsMono-Bold.ttf', monoBold);
      doc.addFont('JetBrainsMono-Bold.ttf', 'MonoPC', 'bold');
    } else {
      doc.addFont('JetBrainsMono-Regular.ttf', 'MonoPC', 'bold');
    }
    mono = 'MonoPC';
  }

  doc.setFont(sans, 'normal');
  return { sans, mono };
}

const INASEP_LOGO_ASPECT_RATIO = 323 / 105; // Ratio naturel de public/assets/inasep-jdt-logo.jpg

const cleanJdtLines = (raw: string | undefined): string[] =>
  (raw || '')
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);

const splitQtyTextForPdf = (line: string): { qty: string; text: string } => {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*[x×]?\s+(.+)$/i.exec(line);
  return m ? { qty: m[1], text: m[2].trim() } : { qty: '', text: line };
};

const formatHeureJdt = (hhmm: string | undefined): string => {
  if (!hhmm) return '';
  return hhmm.replace(':', 'h');
};

interface PdfGroupedWorkerRow {
  firme: string;
  metier: string;
  nbre: number | string;
  firmeRowSpan: number;
}

function groupWorkersForPdf(entry: JdtEntry): { rows: PdfGroupedWorkerRow[]; total: number } {
  const raw = parseOuvriersFromEntry(entry).filter(
    (r) => r.firme.trim() || r.metier.trim() || (r.nbre && r.nbre > 0)
  );
  const rows: PdfGroupedWorkerRow[] = raw.map((r) => ({
    firme: r.firme.trim(),
    metier: r.metier.trim(),
    nbre: r.nbre || '',
    firmeRowSpan: 1,
  }));

  let i = 0;
  while (i < rows.length) {
    const firm = rows[i].firme;
    if (!firm) {
      i += 1;
      continue;
    }
    let span = 1;
    while (
      i + span < rows.length &&
      rows[i + span].firme.toLowerCase() === firm.toLowerCase()
    ) {
      rows[i + span].firmeRowSpan = 0;
      span += 1;
    }
    rows[i].firmeRowSpan = span;
    i += span;
  }

  const total =
    raw.length > 0
      ? raw.reduce((s, r) => s + (Number(r.nbre) || 0), 0)
      : entry.ouvriersCount || 0;

  return { rows, total };
}

function renderSingleJdtOnDoc(params: {
  doc: jsPDF;
  fonts: { sans: string; mono: string };
  logoDataUrl: string | null;
  entry: JdtEntry;
  project: Project;
  meta?: PcDossierMeta;
  controllerName?: string;
  canonicalShortHex: string;
}): RenderedJdtSignatureAnchor {
  const { doc, fonts, logoDataUrl, entry, project, meta, controllerName, canonicalShortHex } =
    params;

  // Dimensions A4 portrait identiques à .a4-sheet (padding: 7mm 8mm)
  const pw = doc.internal.pageSize.getWidth(); // 210
  const ph = doc.internal.pageSize.getHeight(); // 297
  const marginX = 8;
  const marginTop = 7;
  const tableW = pw - marginX * 2; // 194 mm
  const maxBottomY = ph - 13.5; // 283.5 mm (au-dessus de la ligne de pied eID à ph-11)
  const maxTableH = maxBottomY - marginTop; // 276.5 mm

  // Épaisseurs de traits fidèles au CSS (.a4-master-table: 1.5px, td: 1px)
  const LW_THICK = 0.4;
  const LW_THIN = 0.18;

  // Grille maîtresse 9 colonnes identique à JdtA4Sheet.tsx
  const colPct = [9, 3.5, 9.5, 5.5, 11, 5.5, 19, 7.5, 29.5];
  const colW = colPct.map((p) => (p / 100) * tableW);
  const colX: number[] = [marginX];
  for (let i = 0; i < colW.length; i++) {
    colX.push(colX[i] + colW[i]);
  }
  const spanW = (startCol: number, endCol: number): number => colX[endCol] - colX[startCol];

  // Sous-colonnes de l'en-tête droit (col 4..9 = 72.5%)
  const rightHeaderW = spanW(4, 9);
  const rColPct = [15.2, 27.6, 21.5, 9.5, 9.2, 17];
  const rColW = rColPct.map((p) => (p / 100) * rightHeaderW);
  const rColX: number[] = [colX[4]];
  for (let i = 0; i < rColW.length; i++) {
    rColX.push(rColX[i] + rColW[i]);
  }

  // Outils typographiques compacts et fiables
  const setText = (
    font: string,
    style: 'normal' | 'bold' | 'italic' | 'bolditalic',
    sizePt: number,
    rgb: [number, number, number] = [0, 0, 0]
  ) => {
    doc.setFont(font, style);
    doc.setFontSize(sizePt);
    doc.setTextColor(rgb[0], rgb[1], rgb[2]);
  };

  const drawHLine = (x1: number, x2: number, y: number, lw = LW_THIN) => {
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(lw);
    doc.line(x1, y, x2, y);
  };

  const drawVLine = (x: number, y1: number, y2: number, lw = LW_THIN) => {
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(lw);
    doc.line(x, y1, x, y2);
  };

  const wrapLines = (
    text: string,
    maxW: number,
    font: string,
    style: 'normal' | 'bold' | 'italic' | 'bolditalic',
    sizePt: number
  ): string[] => {
    const clean = (text || '').trim();
    if (!clean) return [];
    setText(font, style, sizePt);
    const out: string[] = [];
    for (const para of clean.split(/\r?\n/)) {
      const p = para.trim();
      if (!p) {
        out.push('');
        continue;
      }
      const split = doc.splitTextToSize(p, Math.max(2, maxW)) as string[];
      if (split.length === 0) out.push('');
      else out.push(...split);
    }
    return out;
  };

  const drawFittedSingleLine = (
    text: string,
    x: number,
    yCenter: number,
    maxW: number,
    font: string,
    style: 'normal' | 'bold' | 'italic' | 'bolditalic',
    baseSizePt: number,
    minSizePt: number,
    align: 'left' | 'center' | 'right' = 'left',
    rgb: [number, number, number] = [0, 0, 0]
  ) => {
    if (!text) return;
    let sz = baseSizePt;
    setText(font, style, sz, rgb);
    while (sz > minSizePt && doc.getTextWidth(text) > maxW) {
      sz -= 0.2;
      doc.setFontSize(sz);
    }
    const baselineY = yCenter + sz * 0.125;
    doc.text(text, x, baselineY, { align });
  };

  const drawLinesBlock = (
    lines: string[],
    x: number,
    yTop: number,
    boxH: number,
    font: string,
    style: 'normal' | 'bold' | 'italic' | 'bolditalic',
    sizePt: number,
    lineStepMm: number,
    align: 'left' | 'center' | 'right' = 'left',
    vAlign: 'top' | 'middle' = 'middle',
    rgb: [number, number, number] = [0, 0, 0]
  ) => {
    if (lines.length === 0) return;
    setText(font, style, sizePt, rgb);
    const capH = sizePt * 0.255;
    const blockH = (lines.length - 1) * lineStepMm + capH;
    const firstBaseline =
      vAlign === 'top'
        ? yTop + capH
        : yTop + (boxH - blockH) / 2 + capH;
    lines.forEach((ln, idx) => {
      if (ln) doc.text(ln, x, firstBaseline + idx * lineStepMm, { align });
    });
  };

  // Données normalisées (identiques à JdtA4Sheet.tsx)
  const { rows: workerRows, total: workerTotal } = groupWorkersForPdf(entry);
  const travauxLines = cleanJdtLines(entry.travaux);
  const materielRows = cleanJdtLines(entry.materiel).map(splitQtyTextForPdf);
  const materiauxLines = cleanJdtLines(entry.materiaux);
  const essaisLines = cleanJdtLines(entry.essais);
  const evenementsLines = cleanJdtLines(entry.evenements);
  const decisionsLines = cleanJdtLines(entry.decisions);
  const visitesLines = cleanJdtLines(entry.visites);

  const atmoTags = (entry.etatAtmo || []).map((x) => x.trim()).filter(Boolean);
  const meteoExtra = (entry.meteo || '').trim();
  const atmoCombined = Array.from(
    new Set([
      ...atmoTags,
      ...(meteoExtra
        ? meteoExtra
            .split(',')
            .map((x) => x.trim())
            .filter(Boolean)
        : []),
    ])
  ).join(', ');

  const hDeb = formatHeureJdt(entry.horaireDebut || meta?.horaireDebut || '07:30');
  const hFin = formatHeureJdt(entry.horaireFin || meta?.horaireFin || '16:00');
  const preposeName =
    entry.signedControleurName ||
    entry.prepose ||
    meta?.preposeSurveillance ||
    meta?.controleur ||
    controllerName ||
    '';
  const arrowSep = fonts.sans === 'helvetica' ? ' - ' : ' → ';
  const dateDisplay =
    entry.periodStart && entry.periodEnd && entry.periodEnd > entry.periodStart
      ? `${formatDateFrShort(entry.periodStart)}${arrowSep}${formatDateFrShort(entry.periodEnd)}`
      : formatDateFrShort(entry.date);

  const padX = 1.3;
  const lineStepBody = 2.85;
  const fontBody = 7.0;
  const fontFirm = 6.5;

  // -------------------------------------------------------------------------
  // 1) Calcul de l'en-tête officiel (gauche + droite)
  // -------------------------------------------------------------------------
  const leftW = spanW(0, 4);
  const logoBoxH = 19.6;
  const projectLines = wrapLines(
    (project.name || '—').toUpperCase(),
    leftW - 3.2,
    fonts.sans,
    'bold',
    8.0
  );
  const projectBoxH = Math.max(7.8, projectLines.length * 3.15 + 2.4);

  const companyNameLines = meta?.entrepriseNom
    ? wrapLines(meta.entrepriseNom, leftW - 3.0, fonts.sans, 'normal', 7.3)
    : [];
  const companyAddrLines = meta?.entrepriseAdresse
    ? wrapLines(meta.entrepriseAdresse, leftW - 3.0, fonts.sans, 'normal', 7.1)
    : [];
  const companyNaturalH =
    (companyNameLines.length > 0 ? companyNameLines.length * 2.85 + 1.8 : 0) +
    companyAddrLines.length * 2.85 +
    2.6;
  const companyBoxHBase = Math.max(12.2, companyNaturalH);
  const leftTotalH = logoBoxH + projectBoxH + companyBoxHBase;

  const refLines = wrapLines(meta?.references || '', rColW[1] - 2.6, fonts.sans, 'normal', 7.4);
  const addrText = (meta?.adresseChantier || project.commune || '').replace(/\n/g, ', ');
  const addrLines = wrapLines(addrText, spanW(4, 9) - rColW[0] - 2.8, fonts.sans, 'normal', 7.5);
  const dateWrapLines = wrapLines(dateDisplay, rColW[5] - 2.0, fonts.sans, 'normal', 7.0);

  const rRow1H = Math.max(5.0, dateWrapLines.length > 1 ? dateWrapLines.length * 2.8 + 1.6 : 5.0);
  const rRow2H = 5.0;
  const rRow3H = Math.max(5.0, refLines.length * 2.85 + 1.6);
  const rRow4H = Math.max(5.0, addrLines.length * 2.85 + 1.6);

  const atmoFullText = atmoCombined
    ? `Etat atmosphérique : ${atmoCombined}`
    : 'Etat atmosphérique :';
  const atmoLines = wrapLines(atmoFullText, rightHeaderW - 4.2, fonts.sans, 'normal', 7.3);
  const rRow5HBase = Math.max(19.5, atmoLines.length * 3.15 + 3.2);
  const rightTotalH = rRow1H + rRow2H + rRow3H + rRow4H + rRow5HBase;

  const headerH = Math.max(leftTotalH, rightTotalH);
  const companyBoxH = headerH - logoBoxH - projectBoxH;
  const rRow5H = headerH - (rRow1H + rRow2H + rRow3H + rRow4H);

  // -------------------------------------------------------------------------
  // 2) Pré-calcul des lignes des sections A/B, C/E, F, H, J/K
  // -------------------------------------------------------------------------
  const minAb = Math.max(18, workerRows.length + 1, travauxLines.length - 1);
  const minCe = Math.max(8, materielRows.length, materiauxLines.length);
  const minF = Math.max(5, essaisLines.length);
  const minH = Math.max(5, evenementsLines.length);
  const minJk = Math.max(4, decisionsLines.length, visitesLines.length);

  // Construction des données par ligne et mesure de hauteur naturelle
  const abBodyMinData = Math.max(workerRows.length, Math.max(0, travauxLines.length - 2));
  const abDataNeeded = Math.max(1, abBodyMinData + 1); // inclut au moins 1 ligne après workerRows si travaux longs

  interface AbRowData {
    kind: 'subhead' | 'body' | 'total';
    worker?: PdfGroupedWorkerRow;
    travaux: string[];
    metier: string[];
    extraH: number;
  }

  const buildSectionHeights = (
    abCount: number,
    ceCount: number,
    fCount: number,
    hCount: number,
    jkCount: number,
    baseRowH: number
  ) => {
    const abRows: AbRowData[] = [];
    const subTrav = wrapLines(travauxLines[0] || '', spanW(4, 9) - padX * 2, fonts.sans, 'normal', fontBody);
    abRows.push({
      kind: 'subhead',
      travaux: subTrav,
      metier: [],
      extraH: Math.max(baseRowH, subTrav.length * lineStepBody + 1.4),
    });

    for (let idx = 0; idx < abCount - 1; idx++) {
      const w = workerRows[idx];
      const tLines = wrapLines(travauxLines[idx + 1] || '', spanW(4, 9) - padX * 2, fonts.sans, 'normal', fontBody);
      const mLines = w
        ? wrapLines(w.metier, spanW(1, 3) - padX * 2, fonts.sans, 'normal', fontBody)
        : [];
      const rowH = Math.max(
        baseRowH,
        tLines.length * lineStepBody + 1.3,
        mLines.length * lineStepBody + 1.3
      );
      abRows.push({ kind: 'body', worker: w, travaux: tLines, metier: mLines, extraH: rowH });
    }

    // Garantit que la hauteur cumulée de chaque groupe "firmeRowSpan" suffit au texte "firme"
    for (let idx = 0; idx < abCount - 1; idx++) {
      const row = abRows[idx + 1];
      const w = row.worker;
      if (w && w.firmeRowSpan > 0 && w.firme) {
        const fLines = wrapLines(w.firme, colW[0] - 1.6, fonts.sans, 'normal', fontFirm);
        const fNeeded = fLines.length * 2.6 + 1.4;
        const spanEnd = Math.min(abCount - 1, idx + w.firmeRowSpan);
        let spanSum = 0;
        for (let k = idx; k < spanEnd; k++) spanSum += abRows[k + 1].extraH;
        if (fNeeded > spanSum) {
          abRows[spanEnd].extraH += fNeeded - spanSum;
        }
      }
    }

    const totTrav = wrapLines(
      travauxLines[abCount] || '',
      spanW(4, 9) - padX * 2,
      fonts.sans,
      'normal',
      fontBody
    );
    abRows.push({
      kind: 'total',
      travaux: totTrav,
      metier: [],
      extraH: Math.max(baseRowH, totTrav.length * lineStepBody + 1.4),
    });

    const ceRows = Array.from({ length: ceCount }, (_, idx) => {
      const m = materielRows[idx];
      const mTxt = wrapLines(m?.text || '', spanW(2, 7) - padX * 2, fonts.sans, 'normal', fontBody);
      const eTxt = wrapLines(materiauxLines[idx] || '', spanW(7, 9) - padX * 2, fonts.sans, 'normal', fontBody);
      const h = Math.max(baseRowH, mTxt.length * lineStepBody + 1.3, eTxt.length * lineStepBody + 1.3);
      return { qty: m?.qty || '', mTxt, eTxt, h };
    });

    const fRows = Array.from({ length: fCount }, (_, idx) => {
      const txt = wrapLines(essaisLines[idx] || '', spanW(0, 7) - padX * 2, fonts.sans, 'normal', fontBody);
      return { txt, h: Math.max(baseRowH, txt.length * lineStepBody + 1.3) };
    });

    const hRows = Array.from({ length: hCount }, (_, idx) => {
      const txt = wrapLines(evenementsLines[idx] || '', spanW(0, 7) - padX * 2, fonts.sans, 'normal', fontBody);
      return { txt, h: Math.max(baseRowH, txt.length * lineStepBody + 1.3) };
    });

    const jkRows = Array.from({ length: jkCount }, (_, idx) => {
      const dTxt = wrapLines(decisionsLines[idx] || '', spanW(0, 5) - padX * 2, fonts.sans, 'normal', fontBody);
      const vTxt = wrapLines(visitesLines[idx] || '', spanW(5, 9) - padX * 2, fonts.sans, 'normal', fontBody);
      const h = Math.max(baseRowH, dTxt.length * lineStepBody + 1.3, vTxt.length * lineStepBody + 1.3);
      return { dTxt, vTxt, h };
    });

    const abH = abRows.reduce((s, r) => s + r.extraH, 0);
    const ceH = ceRows.reduce((s, r) => s + r.h, 0);
    const fH = fRows.reduce((s, r) => s + r.h, 0);
    const hH = hRows.reduce((s, r) => s + r.h, 0);
    const jkH = jkRows.reduce((s, r) => s + r.h, 0);

    return { abRows, ceRows, fRows, hRows, jkRows, bodyTotalH: abH + ceH + fH + hH + jkH };
  };

  let abRowsCount = minAb;
  let ceRowsCount = minCe;
  let fRowsCount = minF;
  let hRowsCount = minH;
  let jkRowsCount = minJk;
  let baseRowH = 4.25;
  let barH = 4.65;
  const signHeadH = 5.2;
  const signBodyH = 24.5;

  let plan = buildSectionHeights(abRowsCount, ceRowsCount, fRowsCount, hRowsCount, jkRowsCount, baseRowH);
  let totalH = headerH + barH * 5 + plan.bodyTotalH + signHeadH + signBodyH;

  // Si les textes longs font dépasser 1 page A4, on resserre d'abord les hauteurs
  if (totalH > maxTableH) {
    baseRowH = 3.8;
    barH = 4.4;
    plan = buildSectionHeights(abRowsCount, ceRowsCount, fRowsCount, hRowsCount, jkRowsCount, baseRowH);
    totalH = headerH + barH * 5 + plan.bodyTotalH + signHeadH + signBodyH;
  }

  // Puis on réduit les lignes vides excédentaires (sans jamais supprimer une donnée)
  const minFloorAb = Math.max(abDataNeeded, 6);
  const minFloorCe = Math.max(materielRows.length, materiauxLines.length, 3);
  const minFloorF = Math.max(essaisLines.length, 2);
  const minFloorH = Math.max(evenementsLines.length, 2);
  const minFloorJk = Math.max(decisionsLines.length, visitesLines.length, 2);

  while (
    totalH > maxTableH &&
    (abRowsCount > minFloorAb ||
      ceRowsCount > minFloorCe ||
      fRowsCount > minFloorF ||
      hRowsCount > minFloorH ||
      jkRowsCount > minFloorJk)
  ) {
    if (abRowsCount > minFloorAb) abRowsCount -= 1;
    else if (ceRowsCount > minFloorCe) ceRowsCount -= 1;
    else if (fRowsCount > minFloorF) fRowsCount -= 1;
    else if (hRowsCount > minFloorH) hRowsCount -= 1;
    else if (jkRowsCount > minFloorJk) jkRowsCount -= 1;

    plan = buildSectionHeights(abRowsCount, ceRowsCount, fRowsCount, hRowsCount, jkRowsCount, baseRowH);
    totalH = headerH + barH * 5 + plan.bodyTotalH + signHeadH + signBodyH;
  }

  // -------------------------------------------------------------------------
  // 3) Helpers de pagination et bordure extérieure
  // -------------------------------------------------------------------------
  let y = marginTop;
  let pageFrameTop = marginTop;

  const closeCurrentPageFrame = (bottomY: number) => {
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(LW_THICK);
    doc.rect(marginX, pageFrameTop, tableW, bottomY - pageFrameTop, 'S');
  };

  const ensurePageSpace = (neededH: number, onNewPage?: () => void) => {
    if (y + neededH > maxBottomY && y > marginTop + 5) {
      closeCurrentPageFrame(y);
      doc.addPage();
      y = marginTop;
      pageFrameTop = marginTop;
      drawHLine(marginX, marginX + tableW, y, LW_THICK);
      if (onNewPage) onNewPage();
    }
  };

  // Fond blanc propre
  doc.setFillColor(255, 255, 255);
  doc.rect(marginX, marginTop, tableW, Math.min(headerH, maxTableH), 'F');

  // -------------------------------------------------------------------------
  // 4) Rendu de l'en-tête officiel INASEP
  // -------------------------------------------------------------------------
  // Colonne gauche : logo, titre projet, entreprise
  const leftY1 = y + logoBoxH;
  const leftY2 = leftY1 + projectBoxH;
  const headerBottomY = y + headerH;

  if (logoDataUrl) {
    try {
      const maxLogoW = leftW - 6.0; // ~47.3 mm
      const maxLogoH = logoBoxH - 3.6; // ~16.0 mm
      let imgW = maxLogoW;
      let imgH = imgW / INASEP_LOGO_ASPECT_RATIO;
      if (imgH > maxLogoH) {
        imgH = maxLogoH;
        imgW = imgH * INASEP_LOGO_ASPECT_RATIO;
      }
      const imgX = colX[0] + (leftW - imgW) / 2;
      const imgY = y + (logoBoxH - imgH) / 2;
      doc.addImage(logoDataUrl, 'JPEG', imgX, imgY, imgW, imgH);
    } catch {
      drawFittedSingleLine(
        'INASEP',
        colX[0] + leftW / 2,
        y + logoBoxH / 2,
        leftW - 4,
        fonts.sans,
        'bold',
        12,
        8,
        'center',
        [10, 91, 156]
      );
    }
  } else {
    drawFittedSingleLine(
      'INASEP',
      colX[0] + leftW / 2,
      y + logoBoxH / 2,
      leftW - 4,
      fonts.sans,
      'bold',
      12,
      8,
      'center',
      [10, 91, 156]
    );
  }

  drawHLine(colX[0], colX[4], leftY1, LW_THIN);
  drawLinesBlock(
    projectLines,
    colX[0] + leftW / 2,
    leftY1,
    projectBoxH,
    fonts.sans,
    'bold',
    8.0,
    3.15,
    'center',
    'middle'
  );

  drawHLine(colX[0], colX[4], leftY2, LW_THIN);
  const companyBlockTotalH =
    (companyNameLines.length > 0 ? companyNameLines.length * 2.85 + 1.8 : 0) +
    companyAddrLines.length * 2.85;
  let compCursorY = leftY2 + Math.max(1.2, (companyBoxH - companyBlockTotalH) / 2);
  if (companyNameLines.length > 0) {
    drawLinesBlock(
      companyNameLines,
      colX[0] + leftW / 2,
      compCursorY,
      companyNameLines.length * 2.85,
      fonts.sans,
      'normal',
      7.3,
      2.85,
      'center',
      'top'
    );
    compCursorY += companyNameLines.length * 2.85 + 1.8;
  }
  if (companyAddrLines.length > 0) {
    drawLinesBlock(
      companyAddrLines,
      colX[0] + leftW / 2,
      compCursorY,
      companyAddrLines.length * 2.85,
      fonts.sans,
      'normal',
      7.1,
      2.85,
      'center',
      'top'
    );
  }

  // Séparateur vertical épais entre en-tête gauche et droit
  drawVLine(colX[4], y, headerBottomY, LW_THICK);

  // Colonne droite : 5 lignes imbriquées
  const rY1 = y + rRow1H;
  const rY2 = rY1 + rRow2H;
  const rY3 = rY2 + rRow3H;
  const rY4 = rY3 + rRow4H;

  // Lignes horizontales droites
  drawHLine(colX[4], colX[9], rY1, LW_THIN);
  drawHLine(colX[4], colX[9], rY2, LW_THIN);
  drawHLine(colX[4], colX[9], rY3, LW_THIN);
  drawHLine(colX[4], colX[9], rY4, LW_THIN);

  // Lignes verticales droites : lignes 1-3 ont 6 colonnes, ligne 4 a 2 colonnes
  for (let c = 1; c < 6; c++) {
    drawVLine(rColX[c], y, rY3, LW_THIN);
  }
  drawVLine(rColX[1], rY3, rY4, LW_THIN);

  // Ligne 1 : N° de chantier | code | Journal n° : | num | Date: | dateDisplay
  drawFittedSingleLine(
    'N° de chantier',
    rColX[1] - 1.2,
    y + rRow1H / 2,
    rColW[0] - 2.0,
    fonts.sans,
    'normal',
    6.7,
    5.0,
    'right'
  );
  drawFittedSingleLine(
    project.code || '',
    rColX[1] + 1.4,
    y + rRow1H / 2,
    rColW[1] - 2.6,
    fonts.sans,
    'normal',
    8.0,
    5.5,
    'left'
  );
  drawFittedSingleLine(
    'Journal n° :',
    rColX[3] - 1.2,
    y + rRow1H / 2,
    rColW[2] - 2.0,
    fonts.sans,
    'normal',
    6.7,
    5.0,
    'right'
  );
  drawFittedSingleLine(
    entry.journalNum !== undefined && entry.journalNum !== null ? String(entry.journalNum) : '',
    rColX[3] + 1.4,
    y + rRow1H / 2,
    rColW[3] - 2.4,
    fonts.sans,
    'normal',
    8.0,
    5.5,
    'left'
  );
  drawFittedSingleLine(
    'Date:',
    rColX[5] - 1.2,
    y + rRow1H / 2,
    rColW[4] - 2.0,
    fonts.sans,
    'normal',
    6.7,
    5.0,
    'right'
  );
  if (dateWrapLines.length > 1) {
    drawLinesBlock(
      dateWrapLines,
      rColX[5] + 1.1,
      y,
      rRow1H,
      fonts.sans,
      'normal',
      6.9,
      2.75,
      'left',
      'middle'
    );
  } else {
    drawFittedSingleLine(
      dateDisplay,
      rColX[5] + 1.2,
      y + rRow1H / 2,
      rColW[5] - 2.2,
      fonts.sans,
      'normal',
      7.9,
      5.5,
      'left'
    );
  }

  // Ligne 2 : vide | vide | Horaires de travail de: | hDeb | à: | hFin
  drawFittedSingleLine(
    'Horaires de travail de:',
    rColX[3] - 1.2,
    rY1 + rRow2H / 2,
    rColW[2] - 1.8,
    fonts.sans,
    'normal',
    6.7,
    5.0,
    'right'
  );
  drawFittedSingleLine(
    hDeb,
    rColX[3] + 1.4,
    rY1 + rRow2H / 2,
    rColW[3] - 2.4,
    fonts.sans,
    'normal',
    7.9,
    5.5,
    'left'
  );
  drawFittedSingleLine(
    'à:',
    rColX[5] - 1.2,
    rY1 + rRow2H / 2,
    rColW[4] - 2.0,
    fonts.sans,
    'normal',
    6.7,
    5.0,
    'right'
  );
  drawFittedSingleLine(
    hFin,
    rColX[5] + 1.2,
    rY1 + rRow2H / 2,
    rColW[5] - 2.2,
    fonts.sans,
    'normal',
    7.9,
    5.5,
    'left'
  );

  // Ligne 3 : Références : | meta.references | Température (en°C) à 8h00: | tMatin | à 16h15 : | tApresMidi
  drawFittedSingleLine(
    'Références :',
    rColX[1] - 1.2,
    rY2 + rRow3H / 2,
    rColW[0] - 2.0,
    fonts.sans,
    'normal',
    6.7,
    5.0,
    'right'
  );
  drawLinesBlock(
    refLines,
    rColX[1] + 1.4,
    rY2,
    rRow3H,
    fonts.sans,
    'normal',
    7.4,
    2.85,
    'left',
    'middle'
  );
  drawFittedSingleLine(
    'Température (en°C) à 8h00:',
    rColX[3] - 1.2,
    rY2 + rRow3H / 2,
    rColW[2] - 1.6,
    fonts.sans,
    'normal',
    6.6,
    4.9,
    'right'
  );
  drawFittedSingleLine(
    entry.tempMatin || '',
    rColX[3] + 1.4,
    rY2 + rRow3H / 2,
    rColW[3] - 2.4,
    fonts.sans,
    'normal',
    7.9,
    5.5,
    'left'
  );
  drawFittedSingleLine(
    'à 16h15 :',
    rColX[5] - 1.2,
    rY2 + rRow3H / 2,
    rColW[4] - 1.8,
    fonts.sans,
    'normal',
    6.6,
    4.9,
    'right'
  );
  drawFittedSingleLine(
    entry.tempApresMidi || '',
    rColX[5] + 1.2,
    rY2 + rRow3H / 2,
    rColW[5] - 2.2,
    fonts.sans,
    'normal',
    7.9,
    5.5,
    'left'
  );

  // Ligne 4 : Adresse chantier: | adresse
  drawFittedSingleLine(
    'Adresse chantier:',
    rColX[1] - 1.2,
    rY3 + rRow4H / 2,
    rColW[0] - 1.8,
    fonts.sans,
    'normal',
    6.6,
    4.9,
    'right'
  );
  drawLinesBlock(
    addrLines,
    rColX[1] + 1.4,
    rY3,
    rRow4H,
    fonts.sans,
    'normal',
    7.5,
    2.85,
    'left',
    'middle'
  );

  // Ligne 5 : Etat atmosphérique
  drawLinesBlock(
    atmoLines,
    colX[4] + 2.1,
    rY4 + 1.6,
    rRow5H - 2.4,
    fonts.sans,
    'normal',
    7.3,
    3.15,
    'left',
    'top'
  );

  y = headerBottomY;

  // -------------------------------------------------------------------------
  // 5) Sections A & B — Ouvriers & Travaux exécutés
  // -------------------------------------------------------------------------
  const drawAbBar = () => {
    drawHLine(colX[0], colX[9], y, LW_THICK);
    drawHLine(colX[0], colX[9], y + barH, LW_THICK);
    drawVLine(colX[1], y, y + barH, LW_THIN);
    drawVLine(colX[4], y, y + barH, LW_THICK);
    drawVLine(colX[5], y, y + barH, LW_THIN);

    drawFittedSingleLine('A', colX[0] + spanW(0, 1) / 2, y + barH / 2, spanW(0, 1) - 1, fonts.sans, 'bold', 7.9, 6, 'center');
    drawFittedSingleLine('OUVRIERS', colX[1] + spanW(1, 4) / 2, y + barH / 2, spanW(1, 4) - 2, fonts.sans, 'bold', 7.9, 6, 'center');
    drawFittedSingleLine('B', colX[4] + spanW(4, 5) / 2, y + barH / 2, spanW(4, 5) - 1, fonts.sans, 'bold', 7.9, 6, 'center');
    drawFittedSingleLine('TRAVAUX EXECUTES', colX[5] + 1.8, y + barH / 2, spanW(5, 9) - 3, fonts.sans, 'bold', 7.9, 6, 'left');
    y += barH;
  };

  drawAbBar();

  // Pré-calcul des coordonnées verticales des lignes A/B sur une même page pour la fusion "Firme"
  let activeSpan: {
    startY: number;
    endRowIdx: number;
    firme: string;
    lastDrawY: number;
  } | null = null;

  const flushActiveFirmSpan = (endY: number) => {
    if (!activeSpan) return;
    const fLines = wrapLines(activeSpan.firme, colW[0] - 1.6, fonts.sans, 'normal', fontFirm);
    drawLinesBlock(
      fLines,
      colX[0] + colW[0] / 2,
      activeSpan.startY,
      endY - activeSpan.startY,
      fonts.sans,
      'normal',
      fontFirm,
      2.6,
      'center',
      'middle'
    );
    activeSpan = null;
  };

  plan.abRows.forEach((row, rIdx) => {
    const h = row.extraH;
    const willBreak = y + h > maxBottomY && y > marginTop + 5;
    if (willBreak) {
      if (activeSpan) {
        flushActiveFirmSpan(y);
      }
      closeCurrentPageFrame(y);
      doc.addPage();
      y = marginTop;
      pageFrameTop = marginTop;
      drawAbBar();
    }

    const rTop = y;
    const rBot = y + h;

    // Lignes verticales
    drawVLine(colX[1], rTop, rBot, LW_THIN);
    drawVLine(colX[3], rTop, rBot, LW_THIN);
    drawVLine(colX[4], rTop, rBot, LW_THICK);

    if (row.kind === 'subhead') {
      drawFittedSingleLine('Firme', colX[0] + colW[0] / 2, rTop + h / 2, colW[0] - 1.4, fonts.sans, 'bold', 7.2, 5.5, 'center');
      drawFittedSingleLine('Métiers', colX[1] + spanW(1, 3) / 2, rTop + h / 2, spanW(1, 3) - 1.4, fonts.sans, 'bold', 7.2, 5.5, 'center');
      drawFittedSingleLine('Nbre', colX[3] + colW[3] / 2, rTop + h / 2, colW[3] - 1.0, fonts.sans, 'bold', 7.2, 5.5, 'center');
      drawLinesBlock(row.travaux, colX[4] + padX, rTop, h, fonts.sans, 'normal', fontBody, lineStepBody, 'left', 'middle');
      drawHLine(colX[0], colX[9], rBot, LW_THIN);
    } else if (row.kind === 'total') {
      if (activeSpan) flushActiveFirmSpan(rTop);
      drawFittedSingleLine('TOTAL', colX[1] + spanW(1, 3) / 2, rTop + h / 2, spanW(1, 3) - 1.4, fonts.sans, 'bold', 7.6, 5.8, 'center');
      drawFittedSingleLine(
        workerTotal ? String(workerTotal) : '',
        colX[3] + colW[3] / 2,
        rTop + h / 2,
        colW[3] - 1.0,
        fonts.sans,
        'bold',
        7.6,
        5.8,
        'center'
      );
      drawLinesBlock(row.travaux, colX[4] + padX, rTop, h, fonts.sans, 'normal', fontBody, lineStepBody, 'left', 'middle');
      drawHLine(colX[0], colX[9], rBot, LW_THIN);
    } else {
      const bodyIdx = rIdx - 1;
      const w = row.worker;
      let drawLeftBottomBorder = true;

      if (w) {
        if (w.firmeRowSpan > 0 && w.firme) {
          if (activeSpan) flushActiveFirmSpan(rTop);
          activeSpan = {
            startY: rTop,
            endRowIdx: bodyIdx + w.firmeRowSpan - 1,
            firme: w.firme,
            lastDrawY: rBot,
          };
          drawLeftBottomBorder = activeSpan.endRowIdx <= bodyIdx;
        } else if (w.firmeRowSpan === 0 && activeSpan) {
          activeSpan.lastDrawY = rBot;
          drawLeftBottomBorder = activeSpan.endRowIdx <= bodyIdx;
        } else if (activeSpan) {
          flushActiveFirmSpan(rTop);
        }

        drawLinesBlock(row.metier, colX[1] + padX, rTop, h, fonts.sans, 'normal', fontBody, lineStepBody, 'left', 'middle');
        drawFittedSingleLine(
          w.nbre !== '' ? String(w.nbre) : '',
          colX[3] + colW[3] / 2,
          rTop + h / 2,
          colW[3] - 1.0,
          fonts.sans,
          'normal',
          fontBody,
          5.2,
          'center'
        );
      } else if (activeSpan) {
        flushActiveFirmSpan(rTop);
      }

      drawLinesBlock(row.travaux, colX[4] + padX, rTop, h, fonts.sans, 'normal', fontBody, lineStepBody, 'left', 'middle');

      if (drawLeftBottomBorder) {
        drawHLine(colX[0], colX[9], rBot, LW_THIN);
        if (activeSpan && activeSpan.endRowIdx <= bodyIdx) {
          flushActiveFirmSpan(rBot);
        }
      } else {
        drawHLine(colX[1], colX[9], rBot, LW_THIN);
      }
    }

    y = rBot;
  });
  if (activeSpan) flushActiveFirmSpan(y);

  // -------------------------------------------------------------------------
  // 6) Sections C & E — Matériel en service & Matériaux entrés ce jour
  // -------------------------------------------------------------------------
  const drawCeBar = () => {
    drawHLine(colX[0], colX[9], y, LW_THICK);
    drawHLine(colX[0], colX[9], y + barH, LW_THICK);
    drawVLine(colX[2], y, y + barH, LW_THIN);
    drawVLine(colX[7], y, y + barH, LW_THICK);
    drawVLine(colX[8], y, y + barH, LW_THIN);

    drawFittedSingleLine('C', colX[0] + spanW(0, 2) / 2, y + barH / 2, spanW(0, 2) - 1, fonts.sans, 'bold', 7.9, 6, 'center');
    drawFittedSingleLine('MATERIEL EN SERVICE', colX[2] + spanW(2, 7) / 2, y + barH / 2, spanW(2, 7) - 2, fonts.sans, 'bold', 7.9, 6, 'center');
    drawFittedSingleLine('E', colX[7] + spanW(7, 8) / 2, y + barH / 2, spanW(7, 8) - 1, fonts.sans, 'bold', 7.9, 6, 'center');
    drawFittedSingleLine('MATERIAUX ENTRES CE JOUR', colX[8] + spanW(8, 9) / 2, y + barH / 2, spanW(8, 9) - 2, fonts.sans, 'bold', 7.7, 5.8, 'center');
    y += barH;
  };

  ensurePageSpace(barH + (plan.ceRows[0]?.h || baseRowH));
  drawCeBar();

  for (const r of plan.ceRows) {
    ensurePageSpace(r.h, drawCeBar);
    const rTop = y;
    const rBot = y + r.h;
    drawVLine(colX[2], rTop, rBot, LW_THIN);
    drawVLine(colX[7], rTop, rBot, LW_THICK);
    drawHLine(colX[0], colX[9], rBot, LW_THIN);

    if (r.qty) {
      drawFittedSingleLine(r.qty, colX[2] - 1.5, rTop + r.h / 2, spanW(0, 2) - 2.2, fonts.sans, 'normal', fontBody, 5.2, 'right');
    }
    drawLinesBlock(r.mTxt, colX[2] + padX, rTop, r.h, fonts.sans, 'normal', fontBody, lineStepBody, 'left', 'middle');
    drawLinesBlock(r.eTxt, colX[7] + padX, rTop, r.h, fonts.sans, 'normal', fontBody, lineStepBody, 'left', 'middle');
    y = rBot;
  }

  // -------------------------------------------------------------------------
  // 7) Section F — Essais sur chantier
  // -------------------------------------------------------------------------
  const drawFBar = () => {
    drawHLine(colX[0], colX[9], y, LW_THICK);
    drawHLine(colX[0], colX[9], y + barH, LW_THICK);
    drawVLine(colX[2], y, y + barH, LW_THIN);
    drawVLine(colX[7], y, y + barH, LW_THICK);

    drawFittedSingleLine('F', colX[0] + spanW(0, 2) / 2, y + barH / 2, spanW(0, 2) - 1, fonts.sans, 'bold', 7.9, 6, 'center');
    drawFittedSingleLine('ESSAIS SUR CHANTIER', colX[2] + spanW(2, 7) / 2, y + barH / 2, spanW(2, 7) - 2, fonts.sans, 'bold', 7.9, 6, 'center');
    y += barH;
  };

  ensurePageSpace(barH + (plan.fRows[0]?.h || baseRowH));
  drawFBar();

  for (const r of plan.fRows) {
    ensurePageSpace(r.h, drawFBar);
    const rTop = y;
    const rBot = y + r.h;
    drawVLine(colX[7], rTop, rBot, LW_THICK);
    drawHLine(colX[0], colX[9], rBot, LW_THIN);
    drawLinesBlock(r.txt, colX[0] + padX, rTop, r.h, fonts.sans, 'normal', fontBody, lineStepBody, 'left', 'middle');
    y = rBot;
  }

  // -------------------------------------------------------------------------
  // 8) Section H — Evénements imprévus
  // -------------------------------------------------------------------------
  const drawHBar = () => {
    drawHLine(colX[0], colX[9], y, LW_THICK);
    drawHLine(colX[0], colX[9], y + barH, LW_THICK);
    drawVLine(colX[2], y, y + barH, LW_THIN);
    drawVLine(colX[7], y, y + barH, LW_THICK);

    drawFittedSingleLine('H', colX[0] + spanW(0, 2) / 2, y + barH / 2, spanW(0, 2) - 1, fonts.sans, 'bold', 7.9, 6, 'center');
    drawFittedSingleLine('EVENEMENTS IMPREVUS', colX[2] + spanW(2, 7) / 2, y + barH / 2, spanW(2, 7) - 2, fonts.sans, 'bold', 7.9, 6, 'center');
    y += barH;
  };

  ensurePageSpace(barH + (plan.hRows[0]?.h || baseRowH));
  drawHBar();

  for (const r of plan.hRows) {
    ensurePageSpace(r.h, drawHBar);
    const rTop = y;
    const rBot = y + r.h;
    drawVLine(colX[7], rTop, rBot, LW_THICK);
    drawHLine(colX[0], colX[9], rBot, LW_THIN);
    drawLinesBlock(r.txt, colX[0] + padX, rTop, r.h, fonts.sans, 'normal', fontBody, lineStepBody, 'left', 'middle');
    y = rBot;
  }

  // -------------------------------------------------------------------------
  // 9) Sections J & K — Décisions prises & Visites divers
  // -------------------------------------------------------------------------
  const drawJkBar = () => {
    drawHLine(colX[0], colX[9], y, LW_THICK);
    drawHLine(colX[0], colX[9], y + barH, LW_THICK);
    drawVLine(colX[2], y, y + barH, LW_THIN);
    drawVLine(colX[5], y, y + barH, LW_THICK);
    drawVLine(colX[6], y, y + barH, LW_THIN);

    drawFittedSingleLine('J', colX[0] + spanW(0, 2) / 2, y + barH / 2, spanW(0, 2) - 1, fonts.sans, 'bold', 7.9, 6, 'center');
    drawFittedSingleLine('DECISION PRISES', colX[2] + spanW(2, 5) / 2, y + barH / 2, spanW(2, 5) - 2, fonts.sans, 'bold', 7.9, 6, 'center');
    drawFittedSingleLine('K', colX[5] + spanW(5, 6) / 2, y + barH / 2, spanW(5, 6) - 1, fonts.sans, 'bold', 7.9, 6, 'center');
    drawFittedSingleLine('VISITE DIVERS', colX[6] + spanW(6, 9) / 2, y + barH / 2, spanW(6, 9) - 2, fonts.sans, 'bold', 7.9, 6, 'center');
    y += barH;
  };

  ensurePageSpace(barH + (plan.jkRows[0]?.h || baseRowH));
  drawJkBar();

  for (const r of plan.jkRows) {
    ensurePageSpace(r.h, drawJkBar);
    const rTop = y;
    const rBot = y + r.h;
    drawVLine(colX[5], rTop, rBot, LW_THICK);
    drawHLine(colX[0], colX[9], rBot, LW_THIN);
    drawLinesBlock(r.dTxt, colX[0] + padX, rTop, r.h, fonts.sans, 'normal', fontBody, lineStepBody, 'left', 'middle');
    drawLinesBlock(r.vTxt, colX[5] + padX, rTop, r.h, fonts.sans, 'normal', fontBody, lineStepBody, 'left', 'middle');
    y = rBot;
  }

  // -------------------------------------------------------------------------
  // 10) Signatures officielles (cachet INASEP + contre-signature entrepreneur)
  // -------------------------------------------------------------------------
  ensurePageSpace(signHeadH + signBodyH);

  drawHLine(colX[0], colX[9], y, LW_THICK);
  drawHLine(colX[0], colX[9], y + signHeadH, LW_THIN);
  drawVLine(colX[6], y, y + signHeadH + signBodyH, LW_THICK);

  drawFittedSingleLine(
    'Le préposé à la surveillance :',
    colX[0] + spanW(0, 6) / 2,
    y + signHeadH / 2,
    spanW(0, 6) - 4,
    fonts.sans,
    'bold',
    7.9,
    6,
    'center'
  );
  drawFittedSingleLine(
    "L'entrepreneur ou son délégué :",
    colX[6] + spanW(6, 9) / 2,
    y + signHeadH / 2,
    spanW(6, 9) - 4,
    fonts.sans,
    'bold',
    7.9,
    6,
    'center'
  );

  const sBodyTop = y + signHeadH;
  const sBodyBot = sBodyTop + signBodyH;

  // Carte cachet INASEP (gauche du bloc contrôleur, fidèle à .a4-stamp-card)
  const stampX = colX[0] + 2.5;
  const stampW = 26.5;
  let scY = sBodyTop + 2.2;
  drawLinesBlock(
    wrapLines(preposeName || 'INASEP', stampW, fonts.sans, 'bold', 5.6),
    stampX,
    scY,
    2.6,
    fonts.sans,
    'bold',
    5.6,
    2.2,
    'left',
    'top',
    [10, 91, 156]
  );
  scY += 2.3;
  drawLinesBlock(
    ['// Contrôleur de chantier'],
    stampX,
    scY,
    2.4,
    fonts.sans,
    'italic',
    5.3,
    2.1,
    'left',
    'top',
    [10, 91, 156]
  );
  scY += 2.2;
  drawLinesBlock(
    ["Bureau d'études Distribution", 'Et assainissement des eaux'],
    stampX,
    scY,
    4.6,
    fonts.sans,
    'normal',
    5.1,
    2.1,
    'left',
    'top',
    [30, 41, 59]
  );
  scY += 4.9;
  if (logoDataUrl) {
    try {
      const miniW = 23.8;
      const miniH = miniW / INASEP_LOGO_ASPECT_RATIO;
      doc.addImage(logoDataUrl, 'JPEG', stampX, scY, miniW, miniH);
    } catch {
      // ignore mini logo error
    }
  }

  // Bloc droit du contrôleur (nom + statut eID / SHA-256)
  const ctrlX = stampX + stampW + 3.0;
  const ctrlMaxW = colX[6] - ctrlX - 2.2;
  const ctrlDisplayName =
    entry.signedControleurCertSubject || entry.signedControleurName || preposeName;
  let cY = sBodyTop + 2.2;
  if (ctrlDisplayName) {
    const nLines = wrapLines(ctrlDisplayName, ctrlMaxW, fonts.sans, 'bold', 8.8);
    drawLinesBlock(nLines, ctrlX, cY, nLines.length * 3.4, fonts.sans, 'bold', 8.8, 3.4, 'left', 'top');
    cY += nLines.length * 3.4 + 1.4;
  }

  if (entry.signedControleurEidVerified) {
    drawLinesBlock(
      ['Signature certifiée eID (PAdES)'],
      ctrlX,
      cY,
      2.8,
      fonts.sans,
      'bold',
      6.3,
      2.5,
      'left',
      'top',
      [4, 120, 87]
    );
    cY += 2.7;
    if (entry.signedControleurCertIssuer) {
      const issLines = wrapLines(`Émetteur : ${entry.signedControleurCertIssuer}`, ctrlMaxW, fonts.sans, 'normal', 6.0);
      drawLinesBlock(issLines, ctrlX, cY, issLines.length * 2.4, fonts.sans, 'normal', 6.0, 2.4, 'left', 'top');
      cY += issLines.length * 2.4;
    }
    if (entry.signedControleurCertSerial) {
      const serLines = wrapLines(`N° cert. : ${entry.signedControleurCertSerial}`, ctrlMaxW, fonts.sans, 'normal', 6.0);
      drawLinesBlock(serLines, ctrlX, cY, serLines.length * 2.4, fonts.sans, 'normal', 6.0, 2.4, 'left', 'top');
      cY += serLines.length * 2.4;
    }
    if (entry.signedControleurAt) {
      drawLinesBlock(
        [`Le ${new Date(entry.signedControleurAt).toLocaleString('fr-BE')}`],
        ctrlX,
        cY,
        2.4,
        fonts.sans,
        'normal',
        6.0,
        2.4,
        'left',
        'top'
      );
      cY += 2.5;
    }
    if (entry.signedControleurPdfSha256) {
      drawLinesBlock(
        [`PDF SHA-256 : ${entry.signedControleurPdfSha256.slice(0, 20)}…`],
        ctrlX,
        cY,
        2.3,
        fonts.mono,
        'normal',
        5.2,
        2.2,
        'left',
        'top',
        [30, 41, 59]
      );
    }
  } else if (entry.signedControleurAt) {
    drawLinesBlock(
      [
        'Cachet interne SHA-256 (non eID)',
        `Le ${new Date(entry.signedControleurAt).toLocaleString('fr-BE')}`,
      ],
      ctrlX,
      cY,
      5.0,
      fonts.sans,
      'normal',
      6.0,
      2.4,
      'left',
      'top'
    );
    cY += 5.0;
    if (entry.signedControleurHash) {
      const hashLines = wrapLines(
        `SHA-256 : ${entry.signedControleurHash}`,
        ctrlMaxW,
        fonts.mono,
        'normal',
        5.1
      );
      drawLinesBlock(
        hashLines,
        ctrlX,
        cY,
        hashLines.length * 2.2,
        fonts.mono,
        'normal',
        5.1,
        2.2,
        'left',
        'top',
        [30, 41, 59]
      );
    }
  } else {
    setText(fonts.mono, 'normal', 4.9, [100, 116, 139]);
    doc.text(
      `Réf. B.O.C : ${entry.id} · SHA256:${canonicalShortHex.slice(0, 16)}`,
      ctrlX,
      sBodyBot - 2.2
    );
  }

  // Bloc entrepreneur / délégué
  const entX = colX[6] + 2.5;
  const entMaxW = colX[9] - entX - 2.5;
  const entDisplayName =
    entry.signedLecteurCertSubject || entry.signedLecteurName || entry.sigEntrepreneur || '';
  if (entDisplayName) {
    let eY = sBodyTop + 2.2;
    const eLines = wrapLines(entDisplayName, entMaxW, fonts.sans, 'bold', 8.8);
    drawLinesBlock(eLines, entX, eY, eLines.length * 3.4, fonts.sans, 'bold', 8.8, 3.4, 'left', 'top');
    eY += eLines.length * 3.4 + 1.4;

    if (entry.signedLecteurEidVerified) {
      drawLinesBlock(
        ['Contre-signature certifiée eID'],
        entX,
        eY,
        2.8,
        fonts.sans,
        'bold',
        6.3,
        2.5,
        'left',
        'top',
        [4, 120, 87]
      );
      eY += 2.7;
      if (entry.signedLecteurCertIssuer) {
        const issLines = wrapLines(`Émetteur : ${entry.signedLecteurCertIssuer}`, entMaxW, fonts.sans, 'normal', 6.0);
        drawLinesBlock(issLines, entX, eY, issLines.length * 2.4, fonts.sans, 'normal', 6.0, 2.4, 'left', 'top');
        eY += issLines.length * 2.4;
      }
      if (entry.signedLecteurAt) {
        drawLinesBlock(
          [`Le ${new Date(entry.signedLecteurAt).toLocaleString('fr-BE')}`],
          entX,
          eY,
          2.4,
          fonts.sans,
          'normal',
          6.0,
          2.4,
          'left',
          'top'
        );
      }
    } else if (entry.signedLecteurAt) {
      drawLinesBlock(
        [
          'Contre-signature enregistrée',
          `Le ${new Date(entry.signedLecteurAt).toLocaleString('fr-BE')}`,
        ],
        entX,
        eY,
        5.0,
        fonts.sans,
        'normal',
        6.0,
        2.4,
        'left',
        'top'
      );
      eY += 5.0;
      if (entry.signedLecteurHash) {
        const hLines = wrapLines(
          `SHA-256 : ${entry.signedLecteurHash}`,
          entMaxW,
          fonts.mono,
          'normal',
          5.1
        );
        drawLinesBlock(
          hLines,
          entX,
          eY,
          hLines.length * 2.2,
          fonts.mono,
          'normal',
          5.1,
          2.2,
          'left',
          'top',
          [30, 41, 59]
        );
      }
    }
  }

  y = sBodyBot;
  closeCurrentPageFrame(y);

  const sigBoxX = ctrlX - 0.5;
  const sigBoxW = Math.max(25, colX[6] - sigBoxX - 1.5);
  const sigBoxY = sBodyTop + 1.5;
  const sigBoxH = Math.max(12, sBodyBot - sBodyTop - 5.2);

  const entSigBoxX = colX[6] + 2.0;
  const entSigBoxW = Math.max(25, colX[9] - entSigBoxX - 1.5);
  return {
    pageNumber: doc.getNumberOfPages(),
    sigRectMm: {
      x: sigBoxX,
      y: sigBoxY,
      w: sigBoxW,
      h: sigBoxH,
    },
    entSigRectMm: {
      x: entSigBoxX,
      y: sigBoxY,
      w: entSigBoxW,
      h: sigBoxH,
    },
  };
}

export async function generateSignableJdtPdfBlob(params: {
  entry: JdtEntry;
  project: Project;
  meta?: PcDossierMeta;
  controllerName?: string;
}): Promise<{ blob: Blob; fileName: string; canonicalDigest: string }> {
  const { entry, project, meta, controllerName } = params;
  const { fullHex, shortHex } = await computeCanonicalJdtDigest(entry, project.code);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const [fonts, logoDataUrl] = await Promise.all([
    loadJdtPdfFonts(doc),
    fetchInasepLogoDataUrl(),
  ]);

  doc.setProperties({
    title: `JDT N°${entry.journalNum} — ${project.code} — ${entry.date}`,
    subject: `BOC-JDT-REF:${entry.id} BOC-SHA256:${shortHex}`,
    keywords: `BOC-JDT-REF:${entry.id} BOC-SHA256:${shortHex} BOC-PROJ:${project.code}`,
    creator: 'B.O.C — Boîte à Outils du Contrôleur',
  });

  const anchor = renderSingleJdtOnDoc({
    doc,
    fonts,
    logoDataUrl,
    entry,
    project,
    meta,
    controllerName,
    canonicalShortHex: shortHex,
  });

  const pageCount = doc.getNumberOfPages();
  const pw = doc.internal.pageSize.getWidth();
  const ph = doc.internal.pageSize.getHeight();
  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);
    doc.line(8, ph - 11, pw - 8, ph - 11);
    doc.setFont(fonts.mono, 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `BOC-JDT-REF:${entry.id} · BOC-SHA256:${shortHex}`,
      8,
      ph - 6.5
    );
    doc.text(`Page ${p}/${pageCount}`, pw - 8, ph - 6.5, { align: 'right' });
  }

  const rawArrayBuffer = doc.output('arraybuffer');
  const withFieldBytes = await injectEmptySignatureFieldsIntoPdf(rawArrayBuffer, [
    {
      pageNumber: anchor.pageNumber,
      fieldName: buildSigFieldName(entry, 0, 'ctrl'),
      tooltip: `Signature eID Préposé à la surveillance — JDT N° ${entry.journalNum} (${entry.date})`,
      role: 'ctrl',
      rectMm: anchor.sigRectMm,
    },
    {
      pageNumber: anchor.pageNumber,
      fieldName: buildSigFieldName(entry, 0, 'ent'),
      tooltip: `Contre-signature eID Conducteur / Entrepreneur — JDT N° ${entry.journalNum} (${entry.date})`,
      role: 'ent',
      rectMm: anchor.entSigRectMm,
    },
  ]);

  const cleanCode = (project.code || 'CHANTIER').replace(/[^\w.-]+/g, '_');
  const fileName = `JDT_${cleanCode}_J${String(entry.journalNum).padStart(3, '0')}_${entry.date}_A_SIGNER_eID.pdf`;

  return {
    blob: new Blob([withFieldBytes.slice().buffer], { type: 'application/pdf' }),
    fileName,
    canonicalDigest: fullHex,
  };
}

export async function generateSignableBatchJdtPdfBlob(params: {
  entries: JdtEntry[];
  project: Project;
  meta?: PcDossierMeta;
  controllerName?: string;
  fileNameOverride?: string;
}): Promise<{
  blob: Blob;
  fileName: string;
  digestsByEntryId: Record<string, string>;
  signatureFieldCount: number;
}> {
  const { entries, project, meta, controllerName, fileNameOverride } = params;
  if (entries.length === 0) {
    throw new Error('Aucune page JDT sélectionnée pour le PDF à signer.');
  }
  const sorted = [...entries].sort(
    (a, b) => a.date.localeCompare(b.date) || a.journalNum - b.journalNum
  );
  const digests = await Promise.all(
    sorted.map((e) => computeCanonicalJdtDigest(e, project.code))
  );
  const digestsByEntryId: Record<string, string> = {};
  const batchTokens: string[] = [];
  sorted.forEach((e, idx) => {
    digestsByEntryId[e.id] = digests[idx].fullHex;
    batchTokens.push(`${e.id}=${digests[idx].shortHex}`);
  });

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const [fonts, logoDataUrl] = await Promise.all([
    loadJdtPdfFonts(doc),
    fetchInasepLogoDataUrl(),
  ]);

  doc.setProperties({
    title: `Lot JDT (${sorted.length} pages) — ${project.code}`,
    subject: `BOC-JDT-BATCH:${batchTokens.join(',')}`,
    keywords: `BOC-JDT-BATCH:${batchTokens.join(',')} BOC-PROJ:${project.code}`,
    creator: 'B.O.C — Boîte à Outils du Contrôleur',
  });

  const ctrlSpecs: SignatureFieldSpec[] = [];
  const entSpecs: SignatureFieldSpec[] = [];
  sorted.forEach((entry, idx) => {
    if (idx > 0) doc.addPage();
    const anchor = renderSingleJdtOnDoc({
      doc,
      fonts,
      logoDataUrl,
      entry,
      project,
      meta,
      controllerName,
      canonicalShortHex: digests[idx].shortHex,
    });
    ctrlSpecs.push({
      pageNumber: anchor.pageNumber,
      fieldName: buildSigFieldName(entry, idx, 'ctrl'),
      tooltip: `Signature eID Préposé à la surveillance — JDT N° ${entry.journalNum} (${entry.date})`,
      role: 'ctrl',
      rectMm: anchor.sigRectMm,
    });
    entSpecs.push({
      pageNumber: anchor.pageNumber,
      fieldName: buildSigFieldName(entry, idx, 'ent'),
      tooltip: `Contre-signature eID Conducteur / Entrepreneur — JDT N° ${entry.journalNum} (${entry.date})`,
      role: 'ent',
      rectMm: anchor.entSigRectMm,
    });
  });

  // Regrouper d'abord tous les champs Préposé/Contrôleur, puis tous les champs Conducteur/Entrepreneur
  const fieldSpecs: SignatureFieldSpec[] = [...ctrlSpecs, ...entSpecs];

  const pageCount = doc.getNumberOfPages();
  const pw = doc.internal.pageSize.getWidth();
  const ph = doc.internal.pageSize.getHeight();
  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);
    doc.line(8, ph - 11, pw - 8, ph - 11);
    doc.setFont(fonts.mono, 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Lot B.O.C (${sorted.length} JDT) · ${project.code} · Champs eID Préposé + Conducteur par page`,
      8,
      ph - 6.5
    );
    doc.text(`Page ${p}/${pageCount}`, pw - 8, ph - 6.5, { align: 'right' });
  }

  const rawArrayBuffer = doc.output('arraybuffer');
  const withFieldsBytes = await injectEmptySignatureFieldsIntoPdf(rawArrayBuffer, fieldSpecs);

  const cleanCode = (project.code || 'CHANTIER').replace(/[^\w.-]+/g, '_');
  const firstDate = sorted[0].date;
  const lastDate = sorted[sorted.length - 1].date;
  const fileName =
    fileNameOverride ||
    `LOT_${sorted.length}_JDT_${cleanCode}_${firstDate}_au_${lastDate}_A_SIGNER_eID.pdf`;

  return {
    blob: new Blob([withFieldsBytes.slice().buffer], { type: 'application/pdf' }),
    fileName,
    digestsByEntryId,
    signatureFieldCount: fieldSpecs.length,
  };
}

export async function generateSignableWeeklyJdtZipBlob(params: {
  entries: JdtEntry[];
  project: Project;
  meta?: PcDossierMeta;
  controllerName?: string;
  onProgress?: (done: number, total: number) => void;
}): Promise<{
  blob: Blob;
  fileName: string;
  weekCount: number;
  digestsByEntryId: Record<string, string>;
}> {
  const { entries, project, meta, controllerName, onProgress } = params;
  if (entries.length === 0) {
    throw new Error('Aucune page JDT sélectionnée.');
  }
  const sorted = [...entries].sort(
    (a, b) => a.date.localeCompare(b.date) || a.journalNum - b.journalNum
  );
  const byWeek = new Map<string, JdtEntry[]>();
  for (const e of sorted) {
    const wk = getIsoWeekKeyForFile(e.date);
    const list = byWeek.get(wk) || [];
    list.push(e);
    byWeek.set(wk, list);
  }
  const weeks = Array.from(byWeek.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  const zip = new JSZip();
  const digestsByEntryId: Record<string, string> = {};
  const cleanCode = (project.code || 'CHANTIER').replace(/[^\w.-]+/g, '_');

  for (let i = 0; i < weeks.length; i++) {
    const [wkKey, wkEntries] = weeks[i];
    const firstDate = wkEntries[0].date;
    const lastDate = wkEntries[wkEntries.length - 1].date;
    const pdfName = `${wkKey}_${cleanCode}_${wkEntries.length}JDT_${firstDate}_au_${lastDate}_A_SIGNER_eID.pdf`;
    const res = await generateSignableBatchJdtPdfBlob({
      entries: wkEntries,
      project,
      meta,
      controllerName,
      fileNameOverride: pdfName,
    });
    Object.assign(digestsByEntryId, res.digestsByEntryId);
    zip.file(res.fileName, res.blob);
    onProgress?.(i + 1, weeks.length);
  }

  const firstAll = sorted[0].date;
  const lastAll = sorted[sorted.length - 1].date;
  const fileName = `LOT_${weeks.length}_SEMAINES_${cleanCode}_${firstAll}_au_${lastAll}_eID.zip`;
  const blob = await zip.generateAsync({ type: 'blob' });

  return {
    blob,
    fileName,
    weekCount: weeks.length,
    digestsByEntryId,
  };
}

export async function generateSignableIndividualJdtZipBlob(params: {
  entries: JdtEntry[];
  project: Project;
  meta?: PcDossierMeta;
  controllerName?: string;
  onProgress?: (done: number, total: number) => void;
}): Promise<{
  blob: Blob;
  fileName: string;
  digestsByEntryId: Record<string, string>;
}> {
  const { entries, project, meta, controllerName, onProgress } = params;
  if (entries.length === 0) {
    throw new Error('Aucune page JDT sélectionnée.');
  }
  const sorted = [...entries].sort(
    (a, b) => a.date.localeCompare(b.date) || a.journalNum - b.journalNum
  );
  const zip = new JSZip();
  const digestsByEntryId: Record<string, string> = {};

  for (let i = 0; i < sorted.length; i++) {
    const entry = sorted[i];
    const single = await generateSignableJdtPdfBlob({
      entry,
      project,
      meta,
      controllerName,
    });
    digestsByEntryId[entry.id] = single.canonicalDigest;
    zip.file(single.fileName, single.blob);
    onProgress?.(i + 1, sorted.length);
  }

  const cleanCode = (project.code || 'CHANTIER').replace(/[^\w.-]+/g, '_');
  const firstDate = sorted[0].date;
  const lastDate = sorted[sorted.length - 1].date;
  const fileName = `LOT_${sorted.length}_JDT_INDIVIDUELS_${cleanCode}_${firstDate}_au_${lastDate}_eID.zip`;
  const blob = await zip.generateAsync({ type: 'blob' });

  return {
    blob,
    fileName,
    digestsByEntryId,
  };
}

// ---------------------------------------------------------------------------
// Vérificateur cryptographique PAdES / PKCS#7 pour PDF signés par eID belge
// ---------------------------------------------------------------------------

export interface VerifiedPdfSignatureInfo {
  index: number;
  subFilter: string;
  isTimestampOnly: boolean;
  mathValid: boolean;
  verificationMessage: string;
  signerCommonName: string;
  signerDisplayName: string;
  signerCountry: string;
  issuerCommonName: string;
  issuerOrganization: string;
  issuerDisplay: string;
  certSerialHex: string;
  certThumbprintSha256: string;
  certNotBeforeIso: string;
  certNotAfterIso: string;
  signingTimeIso: string;
  certValidAtSigningTime: boolean;
  belgianEidDetected: boolean;
  belgianEidIndicators: string[];
  chainSelfConsistent: boolean;
  nonRepudiationKeyUsage: boolean;
  pdfSignerNameHint: string;
  pdfReasonHint: string;
}

export interface VerifiedEidPdfReport {
  fileName: string;
  fileSizeBytes: number;
  pdfSha256: string;
  signatureCount: number;
  userSignatures: VerifiedPdfSignatureInfo[];
  timestampSignatures: VerifiedPdfSignatureInfo[];
  embeddedRefs: Array<{ entryId: string; shortDigest: string }>;
  allUserSignaturesValid: boolean;
  hasBelgianEidSignature: boolean;
}

function unescapePdfLiteral(raw: string): string {
  return raw
    .replace(/\\([()\\])/g, '$1')
    .replace(/\\r/g, '\r')
    .replace(/\\n/g, '\n');
}

function extractEmbeddedBocRefs(
  latin1Pdf: string
): Array<{ entryId: string; shortDigest: string }> {
  const unescaped = unescapePdfLiteral(latin1Pdf);
  const refs = new Map<string, string>();

  // 1) Lot batch token: BOC-JDT-BATCH:id1=HEX1,id2=HEX2
  const batchRegex = /BOC-JDT-BATCH:([a-zA-Z0-9_=-]+(?:,[a-zA-Z0-9_=-]+)*)/g;
  let m: RegExpExecArray | null;
  while ((m = batchRegex.exec(unescaped)) !== null) {
    const items = m[1].split(',');
    for (const pair of items) {
      const eq = pair.indexOf('=');
      if (eq > 0) {
        const entryId = pair.slice(0, eq).trim();
        const digest = pair.slice(eq + 1).trim().toUpperCase();
        if (/^[a-zA-Z0-9_-]+$/.test(entryId) && /^[A-F0-9]{16,64}$/.test(digest)) {
          refs.set(entryId, digest);
        }
      }
    }
  }

  // 2) Single token: BOC-JDT-REF:<id> ... BOC-SHA256:<HEX>
  const singleRegex =
    /BOC-JDT-REF:([a-zA-Z0-9_-]{3,128})[\s·,|/]{1,12}(?:BOC-)?SHA256:([A-Fa-f0-9]{16,64})/g;
  while ((m = singleRegex.exec(unescaped)) !== null) {
    refs.set(m[1], m[2].toUpperCase());
  }

  return Array.from(refs.entries()).map(([entryId, shortDigest]) => ({
    entryId,
    shortDigest,
  }));
}

function decodeHexToBytes(hexStr: string): Uint8Array {
  const clean = hexStr.replace(/\s+/g, '');
  if (clean.length === 0 || clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) {
    throw new Error('Bloc hexadécimal /Contents invalide dans le PDF.');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * Extrait la longueur exacte du premier objet DER ASN.1 (ContentInfo SEQUENCE)
 * afin d'éliminer proprement le bourrage 0x00 final des blocs /Contents PDF.
 */
function extractFirstDerBytes(padded: Uint8Array): ArrayBuffer {
  if (padded.length < 2) {
    throw new Error('Contenu ASN.1 CMS trop court.');
  }
  // Vérifier tag SEQUENCE (0x30) ou tag générique non nul
  if (padded[0] === 0) {
    throw new Error('Contenu /Contents vide ou non signé.');
  }
  const lenByte = padded[1];
  let headerLen = 2;
  let contentLen = 0;
  if ((lenByte & 0x80) === 0) {
    contentLen = lenByte;
  } else {
    const numOctets = lenByte & 0x7f;
    if (numOctets === 0 || numOctets > 4 || 2 + numOctets > padded.length) {
      // BER indefinite length ou format exotique : laisser asn1js borner
      const asn1 = asn1js.fromBER(padded.buffer.slice(padded.byteOffset, padded.byteOffset + padded.byteLength));
      if (asn1.offset === -1) {
        throw new Error('Structure ASN.1 PKCS#7/CMS illisible.');
      }
      return padded.slice(0, asn1.offset).buffer;
    }
    headerLen = 2 + numOctets;
    for (let i = 0; i < numOctets; i++) {
      contentLen = (contentLen << 8) | padded[2 + i];
    }
  }
  const totalLen = headerLen + contentLen;
  if (contentLen <= 0 || totalLen > padded.length) {
    throw new Error('Longueur DER CMS incohérente dans le PDF.');
  }
  return padded.slice(0, totalLen).buffer;
}

function bytesToHexUpper(buf: ArrayBuffer | Uint8Array): string {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return Array.from(u8)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

function stripBelgianNationalNumber(text: string): string {
  return text
    .replace(/\b\d{2}\.?\d{2}\.?\d{2}[-\s.]?\d{3}[-\s.]?\d{2}\b/g, '')
    .replace(/\b\d{11}\b/g, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function getRdnAttribute(
  rdn: pkijs.RelativeDistinguishedNames | undefined,
  oid: string
): string {
  if (!rdn) return '';
  const values: string[] = [];
  for (const attr of rdn.typesAndValues) {
    if (attr.type === oid) {
      const v = attr.value?.valueBlock?.value;
      if (typeof v === 'string' && v.trim()) {
        values.push(v.trim());
      }
    }
  }
  return values.join(' ');
}

function parsePdfDateString(raw: string): string {
  const m = raw.match(/D:(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?/);
  if (!m) return '';
  const [, y, mo, d, h, mi, s = '00'] = m;
  return `${y}-${mo}-${d}T${h}:${mi}:${s}Z`;
}

function extractSigningTimeFromSignerInfo(
  signerInfo: pkijs.SignerInfo,
  pdfDateHint: string
): string {
  const signedAttrs = signerInfo.signedAttrs?.attributes || [];
  for (const attr of signedAttrs) {
    if (attr.type === '1.2.840.113549.1.9.5' && attr.values.length > 0) {
      try {
        const t = new pkijs.Time({ schema: attr.values[0] });
        if (t.value instanceof Date && !Number.isNaN(t.value.getTime())) {
          return t.value.toISOString();
        }
      } catch {
        // ignore time parse failure
      }
    }
  }
  return parsePdfDateString(pdfDateHint);
}

function findSignerCertInSignedData(
  signedData: pkijs.SignedData,
  signerInfo: pkijs.SignerInfo
): pkijs.Certificate | null {
  const certs = (signedData.certificates || []).filter(
    (c): c is pkijs.Certificate => c instanceof pkijs.Certificate
  );
  if (certs.length === 0) return null;

  if (signerInfo.sid instanceof pkijs.IssuerAndSerialNumber) {
    const sid = signerInfo.sid;
    const targetSerial = bytesToHexUpper(sid.serialNumber.valueBlock.valueHexView);
    const match = certs.find((c) => {
      const cSerial = bytesToHexUpper(c.serialNumber.valueBlock.valueHexView);
      return cSerial === targetSerial && c.issuer.isEqual(sid.issuer);
    });
    if (match) return match;
  }

  return certs[0] || null;
}

function inspectBelgianEidCertificate(cert: pkijs.Certificate): {
  belgianEidDetected: boolean;
  indicators: string[];
  nonRepudiationKeyUsage: boolean;
} {
  const indicators: string[] = [];
  const issuerCn = getRdnAttribute(cert.issuer, '2.5.4.3');
  const issuerO = getRdnAttribute(cert.issuer, '2.5.4.10');
  const issuerC = getRdnAttribute(cert.issuer, '2.5.4.6');
  const subjectC = getRdnAttribute(cert.subject, '2.5.4.6');
  const issuerCombined = `${issuerCn} ${issuerO}`.toLowerCase();

  if (
    /citizen ca|belgium root ca|government of belgium|fps bosa|spf bosa|bosa|certipost|zetes|belgian eid|eid/i.test(
      issuerCombined
    )
  ) {
    indicators.push(`Émetteur PKI belge (${issuerCn || issuerO})`);
  }
  if (issuerC.toUpperCase() === 'BE') {
    indicators.push('Pays émetteur BE');
  }
  if (subjectC.toUpperCase() === 'BE') {
    indicators.push('Titulaire pays BE');
  }

  let nonRepudiationKeyUsage = false;
  for (const ext of cert.extensions || []) {
    if (ext.extnID === '2.5.29.15' && ext.parsedValue) {
      // KeyUsage BIT STRING
      try {
        const bs = ext.parsedValue as asn1js.BitString;
        const firstByte = bs.valueBlock.valueHexView?.[0] ?? 0;
        // Bit 1 (0x40 in MSB) = nonRepudiation / contentCommitment
        if ((firstByte & 0x40) !== 0) {
          nonRepudiationKeyUsage = true;
          indicators.push('Usage non-répudiation (eID Signature)');
        }
      } catch {
        // ignore key usage parse error
      }
    }
    if (ext.extnID === '2.5.29.32' && ext.parsedValue) {
      try {
        const jsonStr = JSON.stringify(ext.parsedValue);
        if (jsonStr.includes('2.16.56.')) {
          indicators.push('Politique certificat eID belge (OID 2.16.56.*)');
        }
        if (jsonStr.includes('0.4.0.194112.1.2') || jsonStr.includes('0.4.0.194121.1.2')) {
          indicators.push('Politique qualifiée eIDAS / QCP');
        }
      } catch {
        // ignore
      }
    }
    if (ext.extnID === '1.3.6.1.5.5.7.1.3') {
      indicators.push('Déclaration certificat qualifié (QCStatements)');
    }
  }

  const hasBelgianIssuerOrPolicy = indicators.some(
    (s) =>
      s.startsWith('Émetteur PKI belge') ||
      s.startsWith('Politique certificat eID belge')
  );
  const belgianEidDetected =
    hasBelgianIssuerOrPolicy ||
    (issuerC.toUpperCase() === 'BE' &&
      indicators.some((s) => s.includes('qualifié') || s.includes('QCP')));

  return {
    belgianEidDetected,
    indicators,
    nonRepudiationKeyUsage,
  };
}

export async function verifyEidSignedPdf(
  fileBuffer: ArrayBuffer,
  fileName = 'document.pdf'
): Promise<VerifiedEidPdfReport> {
  if (!(fileBuffer instanceof ArrayBuffer) || fileBuffer.byteLength === 0) {
    throw new Error('Fichier PDF vide ou invalide.');
  }
  if (fileBuffer.byteLength > MAX_PDF_BYTES) {
    throw new Error('Le fichier PDF dépasse la limite sécurisée de 25 Mo.');
  }

  ensurePkiEngine();

  const bytes = new Uint8Array(fileBuffer);
  // Vérifier signature magique %PDF-
  const headStr = new TextDecoder('latin1').decode(bytes.subarray(0, 16));
  if (!headStr.includes('%PDF-')) {
    throw new Error("Ce fichier n'est pas un document PDF valide.");
  }

  const latin1 = new TextDecoder('latin1').decode(bytes);
  const pdfSha256 = await sha256FullHex(bytes);
  const embeddedRefs = extractEmbeddedBocRefs(latin1);

  const byteRangeRegex = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g;
  const userSignatures: VerifiedPdfSignatureInfo[] = [];
  const timestampSignatures: VerifiedPdfSignatureInfo[] = [];

  let match: RegExpExecArray | null;
  let sigIdx = 0;

  while ((match = byteRangeRegex.exec(latin1)) !== null) {
    const off1 = Number(match[1]);
    const len1 = Number(match[2]);
    const off2 = Number(match[3]);
    const len2 = Number(match[4]);

    // Validation stricte des bornes /ByteRange
    if (
      !Number.isSafeInteger(off1) ||
      !Number.isSafeInteger(len1) ||
      !Number.isSafeInteger(off2) ||
      !Number.isSafeInteger(len2) ||
      off1 < 0 ||
      len1 <= 0 ||
      off2 < off1 + len1 ||
      len2 <= 0 ||
      off2 + len2 > bytes.length
    ) {
      continue;
    }

    const gapStart = off1 + len1;
    const gapEnd = off2;
    const gapLen = gapEnd - gapStart;
    if (gapLen < 8 || gapLen > MAX_CMS_CONTENTS_BYTES * 2) {
      continue;
    }

    // Dans ISO 32000-1, l'écart [off1+len1, off2) correspond exactement au bloc <HEX> de /Contents
    if (bytes[gapStart] !== 0x3c || bytes[gapEnd - 1] !== 0x3e) {
      continue;
    }

    sigIdx += 1;
    const hexSlice = latin1.slice(gapStart + 1, gapEnd - 1);
    const dictStart = latin1.lastIndexOf('<<', match.index);
    const dictEnd = latin1.indexOf('>>', match.index);
    const safeStart =
      dictStart >= 0 && match.index - dictStart <= 6000
        ? dictStart
        : Math.max(0, match.index - 2000);
    const safeEnd =
      dictEnd >= 0 && dictEnd - match.index <= 6000
        ? dictEnd + 2
        : Math.min(latin1.length, match.index + 2000);
    const dictWindow = latin1.slice(safeStart, safeEnd);
    const subFilterMatch = dictWindow.match(/\/SubFilter\s*\/([A-Za-z0-9._-]+)/);
    const subFilter = subFilterMatch ? subFilterMatch[1] : 'unknown';
    let isTimestampOnly = subFilter === 'ETSI.RFC3161';

    const nameHintMatch = dictWindow.match(/\/Name\s*\(([^)]{1,200})\)/);
    const reasonHintMatch = dictWindow.match(/\/Reason\s*\(([^)]{1,200})\)/);
    const dateHintMatch = dictWindow.match(/\/M\s*\(([^)]{1,60})\)/);

    const pdfSignerNameHint = nameHintMatch ? unescapePdfLiteral(nameHintMatch[1]).trim() : '';
    const pdfReasonHint = reasonHintMatch ? unescapePdfLiteral(reasonHintMatch[1]).trim() : '';
    const pdfDateHint = dateHintMatch ? unescapePdfLiteral(dateHintMatch[1]).trim() : '';

    // Reconstruire exactement le flux d'octets signé par /ByteRange
    const signedBytes = new Uint8Array(len1 + len2);
    signedBytes.set(bytes.subarray(off1, off1 + len1), 0);
    signedBytes.set(bytes.subarray(off2, off2 + len2), len1);

    let mathValid = false;
    let verificationMessage = '';
    let signerCert: pkijs.Certificate | null = null;
    let chainSelfConsistent = false;
    let signingTimeIso = '';

    try {
      const paddedCms = decodeHexToBytes(hexSlice);
      const cmsDer = extractFirstDerBytes(paddedCms);
      const contentInfo = pkijs.ContentInfo.fromBER(cmsDer);
      if (contentInfo.contentType !== pkijs.ContentInfo.SIGNED_DATA) {
        throw new Error(`Type CMS non supporté (${contentInfo.contentType}).`);
      }

      const signedData = new pkijs.SignedData({ schema: contentInfo.content });
      if (!signedData.signerInfos || signedData.signerInfos.length === 0) {
        throw new Error('Aucun SignerInfo présent dans le bloc CMS.');
      }

      const signerInfo = signedData.signerInfos[0];
      signingTimeIso = extractSigningTimeFromSignerInfo(signerInfo, pdfDateHint);

      try {
        const res = await signedData.verify({
          signer: 0,
          data: signedBytes.buffer,
          checkChain: false,
          extendedMode: true,
        });
        mathValid = Boolean(res.signatureVerified);
        signerCert = res.signerCertificate || findSignerCertInSignedData(signedData, signerInfo);
        verificationMessage = mathValid
          ? 'Signature cryptographique CMS/PKCS#7 valide sur l’intégralité du document.'
          : res.message || 'Échec de vérification cryptographique de la signature.';
      } catch (verifyErr) {
        if (verifyErr instanceof pkijs.SignedDataVerifyError) {
          mathValid = Boolean(verifyErr.signatureVerified);
          signerCert =
            verifyErr.signerCertificate || findSignerCertInSignedData(signedData, signerInfo);
          verificationMessage =
            verifyErr.message || 'Signature CMS invalide ou document modifié.';
        } else {
          throw verifyErr;
        }
      }

      // Vérifier si le certificat signataire est validé par une CA embarquée dans le PDF
      if (signerCert && signedData.certificates && signedData.certificates.length > 0) {
        const certs = signedData.certificates.filter(
          (c): c is pkijs.Certificate => c instanceof pkijs.Certificate
        );
        const issuerCert = certs.find(
          (c) => c !== signerCert && signerCert!.issuer.isEqual(c.subject)
        );
        if (issuerCert) {
          try {
            chainSelfConsistent = await signerCert.verify(issuerCert);
          } catch {
            chainSelfConsistent = false;
          }
        } else if (signerCert.issuer.isEqual(signerCert.subject)) {
          try {
            chainSelfConsistent = await signerCert.verify(signerCert);
          } catch {
            chainSelfConsistent = false;
          }
        }
      }
    } catch (err) {
      mathValid = false;
      verificationMessage =
        err instanceof Error ? err.message : 'Erreur lors du décodage de la signature PDF.';
    }

    let signerCommonName = pdfSignerNameHint || 'Signataire inconnu';
    let signerDisplayName = signerCommonName;
    let signerCountry = '';
    let issuerCommonName = '';
    let issuerOrganization = '';
    let issuerDisplay = '';
    let certSerialHex = '';
    let certThumbprintSha256 = '';
    let certNotBeforeIso = '';
    let certNotAfterIso = '';
    let certValidAtSigningTime = false;
    let belgianEidDetected = false;
    let belgianEidIndicators: string[] = [];
    let nonRepudiationKeyUsage = false;

    if (signerCert) {
      const cn = getRdnAttribute(signerCert.subject, '2.5.4.3');
      const gn = getRdnAttribute(signerCert.subject, '2.5.4.42');
      const sn = getRdnAttribute(signerCert.subject, '2.5.4.4');
      signerCountry = getRdnAttribute(signerCert.subject, '2.5.4.6');
      const fullName = [gn, sn].filter(Boolean).join(' ').trim();
      signerCommonName = stripBelgianNationalNumber(cn || fullName || signerCommonName);
      signerDisplayName = stripBelgianNationalNumber(fullName || signerCommonName);

      issuerCommonName = getRdnAttribute(signerCert.issuer, '2.5.4.3');
      issuerOrganization = getRdnAttribute(signerCert.issuer, '2.5.4.10');
      issuerDisplay = [issuerCommonName, issuerOrganization].filter(Boolean).join(' · ');

      certSerialHex = bytesToHexUpper(signerCert.serialNumber.valueBlock.valueHexView);
      try {
        certThumbprintSha256 = await sha256FullHex(signerCert.toSchema().toBER());
      } catch {
        certThumbprintSha256 = '';
      }

      const nb = signerCert.notBefore?.value;
      const na = signerCert.notAfter?.value;
      if (nb instanceof Date && !Number.isNaN(nb.getTime())) {
        certNotBeforeIso = nb.toISOString();
      }
      if (na instanceof Date && !Number.isNaN(na.getTime())) {
        certNotAfterIso = na.toISOString();
      }

      const refTime = signingTimeIso ? new Date(signingTimeIso) : new Date();
      if (nb instanceof Date && na instanceof Date && !Number.isNaN(refTime.getTime())) {
        certValidAtSigningTime = refTime >= nb && refTime <= na;
      }

      const eidCheck = inspectBelgianEidCertificate(signerCert);
      belgianEidDetected = eidCheck.belgianEidDetected;
      belgianEidIndicators = eidCheck.indicators;
      nonRepudiationKeyUsage = eidCheck.nonRepudiationKeyUsage;
    }

    if (!isTimestampOnly && signerCert) {
      const ekuExt = signerCert.extensions?.find((ext) => ext.extnID === '2.5.29.37');
      if (ekuExt?.parsedValue && Array.isArray(ekuExt.parsedValue.keyPurposes)) {
        if (ekuExt.parsedValue.keyPurposes.includes('1.3.6.1.5.5.7.3.8')) {
          isTimestampOnly = true;
        }
      }
      if (!isTimestampOnly) {
        const tsPattern = /\btimestamp(?:ing)?\b|\bhorodatage\b/i;
        if (
          tsPattern.test(signerCommonName) ||
          tsPattern.test(signerDisplayName) ||
          tsPattern.test(issuerCommonName) ||
          tsPattern.test(issuerDisplay)
        ) {
          isTimestampOnly = true;
        }
      }
    }

    const info: VerifiedPdfSignatureInfo = {
      index: sigIdx,
      subFilter,
      isTimestampOnly,
      mathValid,
      verificationMessage,
      signerCommonName,
      signerDisplayName,
      signerCountry,
      issuerCommonName,
      issuerOrganization,
      issuerDisplay,
      certSerialHex,
      certThumbprintSha256,
      certNotBeforeIso,
      certNotAfterIso,
      signingTimeIso,
      certValidAtSigningTime,
      belgianEidDetected,
      belgianEidIndicators,
      chainSelfConsistent,
      nonRepudiationKeyUsage,
      pdfSignerNameHint,
      pdfReasonHint,
    };

    if (isTimestampOnly) {
      timestampSignatures.push(info);
    } else {
      userSignatures.push(info);
    }
  }

  // Propager la date certifiée d'un horodatage officiel (ex. Timestamp CA BE) aux signatures utilisateur sans date /M
  if (timestampSignatures.length > 0) {
    for (const sig of userSignatures) {
      if (!sig.signingTimeIso) {
        const pairedTs =
          timestampSignatures.find((ts) => ts.index > sig.index && ts.signingTimeIso) ||
          timestampSignatures.find((ts) => ts.signingTimeIso);
        if (pairedTs?.signingTimeIso) {
          sig.signingTimeIso = pairedTs.signingTimeIso;
        }
      }
    }
  }

  return {
    fileName,
    fileSizeBytes: bytes.length,
    pdfSha256,
    signatureCount: userSignatures.length + timestampSignatures.length,
    userSignatures,
    timestampSignatures,
    embeddedRefs,
    allUserSignaturesValid:
      userSignatures.length > 0 && userSignatures.every((s) => s.mathValid),
    hasBelgianEidSignature: userSignatures.some((s) => s.mathValid && s.belgianEidDetected),
  };
}
