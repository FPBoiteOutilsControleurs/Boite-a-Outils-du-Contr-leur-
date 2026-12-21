import JSZip from 'jszip';
import jsPDF from 'jspdf';
import autoTable, { RowInput } from 'jspdf-autotable';
import {
  JdtEntry,
  PcBudgetLine,
  PcCarnetState,
  PcDelayEvent,
  PcDelayUnit,
  PcDossierMeta,
  PcEaStatement,
  PcMeasurement,
  PcTroncon,
  Project,
  SiteRemark,
  SiteRemarkStatus,
} from '../types';
import {
  buildCumulConcordanceRows,
  buildPcProjectV2FromFirestore,
  calcMt,
  calcTronconMetrics,
  computeDelaySheetTable,
  fmtFr,
  generateCarnetLines,
  getAllPostes,
  getLtEffective,
  getMonthObservationLines,
  MOIS_FR,
  PcProjectV2,
} from './pcEngine';
import {
  buildCarnetExcelBuffer,
  buildCumulConcordanceExcelBuffer,
  buildEaEnCoursExcelBuffer,
  buildEaValidesExcelBuffer,
  buildEncodageTronconsExcelBuffer,
  buildFeuilleDelaisExcelBuffer,
  buildGlobalBordereauExcelBuffer,
  EaSyntheseGroup,
} from './pcExcelExport';
import { formatDateFrShort, parseOuvriersFromEntry } from './jdtHelpers';
import { buildSiteRemarksExcelBuffer } from './siteRemarksExcelExport';

export interface BocArchiveBundleV2 {
  bocArchiveVersion: 2;
  exportedAt: string;
  exportedBy?: string;
  project: Project;
  meta: PcDossierMeta | null;
  budgetLines: PcBudgetLine[];
  troncons: PcTroncon[];
  carnetStates: PcCarnetState[];
  measurements: PcMeasurement[];
  eaStatements: PcEaStatement[];
  delayEvents: PcDelayEvent[];
  jdtEntries: JdtEntry[];
  siteRemarks?: SiteRemark[];
  legacyPcV2: PcProjectV2;
}

export interface ProjectFootprintItem {
  projectId: string;
  code: string;
  name: string;
  jsonBytes: number;
  docsCount: number;
  isArchived: boolean;
}

export interface BocStorageReport {
  totalJsonBytes: number;
  totalDocsCount: number;
  avgProjectBytes: number;
  browserUsageBytes: number | null;
  browserQuotaBytes: number | null;
  browserUsagePct: number | null;
  estimatedRemainingJsonProjects: number | null;
  perProject: ProjectFootprintItem[];
}

export function utf8Bytes(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).length;
  }
  return str.length * 2;
}

export function formatBytesFr(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 o';
  if (bytes < 1024) return `${Math.round(bytes)} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} Go`;
}

export function downloadBlobFile(blob: Blob, fileName: string): void {
  const cleanName = fileName.replace(/[^\w.\-()]+/g, '_').replace(/_+/g, '_');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = cleanName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function buildProjectArchivePayload(params: {
  project: Project;
  meta: PcDossierMeta | undefined;
  budgetLines: PcBudgetLine[];
  troncons: PcTroncon[];
  carnetStates: PcCarnetState[];
  measurements: PcMeasurement[];
  eaStatements: PcEaStatement[];
  delayEvents: PcDelayEvent[];
  jdtEntries: JdtEntry[];
  siteRemarks?: SiteRemark[];
  controllerName?: string;
}): BocArchiveBundleV2 {
  const { project, meta, controllerName } = params;
  const pBudget = params.budgetLines.filter((x) => x.projectId === project.id);
  const pTroncons = params.troncons.filter((x) => x.projectId === project.id);
  const pStates = params.carnetStates.filter((x) => x.projectId === project.id);
  const pMeas = params.measurements.filter((x) => x.projectId === project.id);
  const pEas = params.eaStatements.filter((x) => x.projectId === project.id);
  const pDelays = params.delayEvents.filter((x) => x.projectId === project.id);
  const pJdts = params.jdtEntries
    .filter((x) => x.projectId === project.id)
    .sort((a, b) => a.date.localeCompare(b.date) || a.journalNum - b.journalNum);
  const pRemarks = (params.siteRemarks || []).filter((x) => x.projectId === project.id);

  const legacyPcV2 = buildPcProjectV2FromFirestore({
    project,
    meta,
    budgetLines: pBudget,
    troncons: pTroncons,
    carnetStates: pStates,
    eaStatements: pEas,
    delayEvents: pDelays,
    controllerName,
  });

  return {
    bocArchiveVersion: 2,
    exportedAt: new Date().toISOString(),
    exportedBy: controllerName || '',
    project,
    meta: meta ?? null,
    budgetLines: pBudget,
    troncons: pTroncons,
    carnetStates: pStates,
    measurements: pMeas,
    eaStatements: pEas,
    delayEvents: pDelays,
    jdtEntries: pJdts,
    ...(pRemarks.length > 0 ? { siteRemarks: pRemarks } : {}),
    legacyPcV2,
  };
}

export function parseProjectArchivePayload(raw: unknown): BocArchiveBundleV2 | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (obj.bocArchiveVersion === 2 && obj.project && typeof obj.project === 'object') {
    const p = obj.project as Project;
    if (!p.id && !p.code && !p.name) return null;
    const bundle = obj as unknown as BocArchiveBundleV2;
    return {
      ...bundle,
      budgetLines: Array.isArray(bundle.budgetLines) ? bundle.budgetLines : [],
      troncons: Array.isArray(bundle.troncons) ? bundle.troncons : [],
      carnetStates: Array.isArray(bundle.carnetStates) ? bundle.carnetStates : [],
      measurements: Array.isArray(bundle.measurements) ? bundle.measurements : [],
      eaStatements: Array.isArray(bundle.eaStatements) ? bundle.eaStatements : [],
      delayEvents: Array.isArray(bundle.delayEvents) ? bundle.delayEvents : [],
      jdtEntries: Array.isArray(bundle.jdtEntries) ? bundle.jdtEntries : [],
      legacyPcV2:
        bundle.legacyPcV2 ||
        buildPcProjectV2FromFirestore({
          project: p,
          meta: bundle.meta || undefined,
          budgetLines: Array.isArray(bundle.budgetLines) ? bundle.budgetLines : [],
          troncons: Array.isArray(bundle.troncons) ? bundle.troncons : [],
          carnetStates: Array.isArray(bundle.carnetStates) ? bundle.carnetStates : [],
          eaStatements: Array.isArray(bundle.eaStatements) ? bundle.eaStatements : [],
          delayEvents: Array.isArray(bundle.delayEvents) ? bundle.delayEvents : [],
        }),
    };
  }
  return null;
}

export async function getBocStorageReport(params: {
  projects: Project[];
  pcDossiers: PcDossierMeta[];
  pcBudgetLines: PcBudgetLine[];
  pcTroncons: PcTroncon[];
  pcCarnetStates: PcCarnetState[];
  pcMeasurements: PcMeasurement[];
  pcEaStatements: PcEaStatement[];
  pcDelayEvents: PcDelayEvent[];
  jdtEntries: JdtEntry[];
}): Promise<BocStorageReport> {
  const perProject: ProjectFootprintItem[] = params.projects.map((p) => {
    const meta = params.pcDossiers.find((d) => d.projectId === p.id);
    const b = params.pcBudgetLines.filter((x) => x.projectId === p.id);
    const t = params.pcTroncons.filter((x) => x.projectId === p.id);
    const c = params.pcCarnetStates.filter((x) => x.projectId === p.id);
    const m = params.pcMeasurements.filter((x) => x.projectId === p.id);
    const e = params.pcEaStatements.filter((x) => x.projectId === p.id);
    const d = params.pcDelayEvents.filter((x) => x.projectId === p.id);
    const j = params.jdtEntries.filter((x) => x.projectId === p.id);
    const jsonBytes = utf8Bytes(
      JSON.stringify({ project: p, meta, b, t, c, m, e, d, j })
    );
    const docsCount =
      1 + (meta ? 1 : 0) + b.length + t.length + c.length + m.length + e.length + d.length + j.length;
    return {
      projectId: p.id,
      code: p.code,
      name: meta?.pseudo || p.name,
      jsonBytes,
      docsCount,
      isArchived: meta?.jdtStatus === 'archived',
    };
  });

  const totalJsonBytes = perProject.reduce((s, x) => s + x.jsonBytes, 0);
  const totalDocsCount = perProject.reduce((s, x) => s + x.docsCount, 0);
  const avgProjectBytes =
    perProject.length > 0 ? Math.round(totalJsonBytes / perProject.length) : 85_000;

  let browserUsageBytes: number | null = null;
  let browserQuotaBytes: number | null = null;
  let browserUsagePct: number | null = null;
  let estimatedRemainingJsonProjects: number | null = null;

  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === 'number') browserUsageBytes = est.usage;
      if (typeof est.quota === 'number' && est.quota > 0) {
        browserQuotaBytes = est.quota;
        browserUsagePct =
          browserUsageBytes !== null
            ? Math.min(100, Math.round((browserUsageBytes / est.quota) * 1000) / 10)
            : null;
        const free = Math.max(0, est.quota - (browserUsageBytes ?? 0));
        estimatedRemainingJsonProjects = Math.floor(free / Math.max(avgProjectBytes, 25_000));
      }
    }
  } catch {
    // ignore browser estimate block
  }

  return {
    totalJsonBytes,
    totalDocsCount,
    avgProjectBytes,
    browserUsageBytes,
    browserQuotaBytes,
    browserUsagePct,
    estimatedRemainingJsonProjects,
    perProject: perProject.sort((a, b) => b.jsonBytes - a.jsonBytes),
  };
}

const FONT_CACHE = new Map<string, string>();

async function fetchFontBase64(url: string): Promise<string | null> {
  if (FONT_CACHE.has(url)) return FONT_CACHE.get(url) || null;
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
    FONT_CACHE.set(url, b64);
    return b64;
  } catch {
    return null;
  }
}

interface PdfFontFamily {
  sans: string;
  mono: string;
}

async function ensurePdfFonts(doc: jsPDF): Promise<PdfFontFamily> {
  const [sansReg, sansBold, sansItal, monoReg, monoBold] = await Promise.all([
    fetchFontBase64(`${import.meta.env.BASE_URL}fonts/LiberationSans-Regular.ttf`),
    fetchFontBase64(`${import.meta.env.BASE_URL}fonts/LiberationSans-Bold.ttf`),
    fetchFontBase64(`${import.meta.env.BASE_URL}fonts/LiberationSans-Italic.ttf`),
    fetchFontBase64(`${import.meta.env.BASE_URL}fonts/JetBrainsMono-Regular.ttf`),
    fetchFontBase64(`${import.meta.env.BASE_URL}fonts/JetBrainsMono-Bold.ttf`),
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

function addPdfFooters(doc: jsPDF, fonts: PdfFontFamily, leftLabel = '© ProjectController - F.Pirquin - INASEP') {
  const pageCount = doc.getNumberOfPages();
  const pw = doc.internal.pageSize.getWidth();
  const ph = doc.internal.pageSize.getHeight();
  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);
    doc.line(10, ph - 10.5, pw - 10, ph - 10.5);
    doc.setFont(fonts.sans, 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(leftLabel, 10, ph - 6.5);
    doc.text(`Page ${p} sur ${pageCount}`, pw - 10, ph - 6.5, { align: 'right' });
  }
}

function addPcBanner(
  doc: jsPDF,
  fonts: PdfFontFamily,
  title: string,
  data: PcProjectV2,
  subtitleRight?: string
): number {
  const pw = doc.internal.pageSize.getWidth();
  const info = data.infosAdministratives || {};
  const m = 10;

  // Bandeau supérieur bleu officiel #0B4499
  doc.setFillColor(11, 68, 153);
  doc.rect(m, 9, pw - m * 2, 11, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont(fonts.sans, 'bold');
  doc.setFontSize(10.5);
  doc.text(title, m + 3.5, 16);
  if (subtitleRight) {
    doc.setFont(fonts.mono, 'bold');
    doc.setFontSize(8.2);
    doc.text(subtitleRight, pw - m - 3.5, 16, { align: 'right' });
  }

  // Grille d'informations administratives façon Project-Controler V2
  const boxY = 21.5;
  const boxH = 14.5;
  const halfW = (pw - m * 2) / 2;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.rect(m, boxY, pw - m * 2, boxH, 'FD');
  doc.line(m + halfW, boxY, m + halfW, boxY + boxH);

  const drawPair = (x: number, y: number, lbl: string, val: string, maxW: number) => {
    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(71, 85, 105);
    doc.text(lbl, x, y);
    const lblW = doc.getTextWidth(lbl) + 1.5;
    doc.setFont(fonts.sans, 'normal');
    doc.setTextColor(15, 23, 42);
    const clipped = doc.splitTextToSize(val || '—', Math.max(20, maxW - lblW))[0] || '—';
    doc.text(clipped, x + lblW, y);
  };

  drawPair(m + 2.5, boxY + 4.3, 'Projet :', info.intitule || data.nomProjet || '—', halfW - 5);
  drawPair(m + 2.5, boxY + 8.8, 'N° Marché :', info.marche || '—', halfW - 5);
  drawPair(m + 2.5, boxY + 13.1, 'Maître d’ouvrage :', info.mo || 'I.N.A.S.E.P.', halfW - 5);

  drawPair(m + halfW + 2.5, boxY + 4.3, 'Adjudicataire :', info.entrepreneur || '—', halfW - 5);
  drawPair(m + halfW + 2.5, boxY + 8.8, 'Commune / Lieu :', info.lieu || '—', halfW - 5);
  drawPair(
    m + halfW + 2.5,
    boxY + 13.1,
    'Contrôleur :',
    `${info.controleur || '—'} · Exporté le ${new Date().toLocaleDateString('fr-BE')}`,
    halfW - 5
  );

  return boxY + boxH + 3;
}

function drawPdfKpiStrip(
  doc: jsPDF,
  fonts: PdfFontFamily,
  startY: number,
  cards: Array<{ label: string; value: string; tone?: 'default' | 'blue' | 'emerald' | 'amber' | 'rose' }>
): number {
  const pw = doc.internal.pageSize.getWidth();
  const m = 10;
  const gap = 2.2;
  const cardW = (pw - m * 2 - gap * (cards.length - 1)) / cards.length;
  const cardH = 11.5;

  const toneColors: Record<string, { bg: [number, number, number]; border: [number, number, number]; text: [number, number, number] }> = {
    default: { bg: [248, 250, 252], border: [203, 213, 225], text: [15, 23, 42] },
    blue: { bg: [240, 249, 255], border: [125, 211, 252], text: [11, 68, 153] },
    emerald: { bg: [236, 253, 245], border: [167, 243, 208], text: [4, 120, 87] },
    amber: { bg: [255, 251, 235], border: [253, 230, 138], text: [180, 83, 9] },
    rose: { bg: [255, 241, 242], border: [254, 205, 211], text: [190, 18, 60] },
  };

  cards.forEach((c, idx) => {
    const x = m + idx * (cardW + gap);
    const palette = toneColors[c.tone || 'default'];
    doc.setFillColor(...palette.bg);
    doc.setDrawColor(...palette.border);
    doc.setLineWidth(0.25);
    doc.roundedRect(x, startY, cardW, cardH, 1.2, 1.2, 'FD');

    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(6.2);
    doc.setTextColor(100, 116, 139);
    doc.text(c.label.toUpperCase(), x + 2.2, startY + 4.2);

    doc.setFont(fonts.mono, 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...palette.text);
    const valStr = doc.splitTextToSize(c.value, cardW - 4)[0] || c.value;
    doc.text(valStr, x + 2.2, startY + 9.4);
  });

  return startY + cardH + 3.5;
}

export function computeEaEnCoursSummary(data: PcProjectV2) {
  const allP = getAllPostes(data);
  const carnetRows = generateCarnetLines(data);
  const linesToPort = carnetRows.filter(
    (r) => r.coche && !r.porteeA && r.posteId && Number.isFinite(r.qEff) && r.qEff !== 0
  );
  const byPoste = new Map<string, EaSyntheseGroup>();
  linesToPort.forEach((l) => {
    const p = allP.find((x) => x.id === l.posteId) || l.posteEff;
    if (!p) return;
    const g = byPoste.get(p.id) || { poste: p, qte: 0, montant: 0, lines: [] };
    g.qte += l.qEff;
    g.lines.push(l);
    byPoste.set(p.id, g);
  });
  const groups = Array.from(byPoste.values())
    .map((g) => ({
      ...g,
      qte: Math.round(g.qte * 1000) / 1000,
      montant: calcMt(g.qte, g.poste.pu),
    }))
    .sort((a, b) => a.poste.id.localeCompare(b.poste.id, 'fr', { numeric: true }));
  const total = Math.round(groups.reduce((s, g) => s + g.montant, 0) * 100) / 100;
  const nextIdx = `EA ${String((data.historiqueEA || []).length + 1).padStart(2, '0')}`;
  return { groups, total, linesToPort, nextIdx, carnetRows };
}

export async function generateJdtEntryPdfBlob(params: {
  entry: JdtEntry;
  project: Project;
  meta?: PcDossierMeta;
  controllerName?: string;
}): Promise<Blob> {
  const { entry, project, meta, controllerName } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const fonts = await ensurePdfFonts(doc);
  const pw = doc.internal.pageSize.getWidth();

  doc.setFillColor(10, 91, 156);
  doc.rect(10, 10, pw - 20, 12, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont(fonts.sans, 'bold');
  doc.setFontSize(11);
  doc.text('I.N.A.S.E.P. — JOURNAL DES TRAVAUX', 14, 17.5);
  doc.setFont(fonts.mono, 'bold');
  doc.setFontSize(9.5);
  doc.text(`JOURNAL N° ${entry.journalNum}  ·  ${formatDateFrShort(entry.date)}`, pw - 14, 17.5, {
    align: 'right',
  });

  doc.setTextColor(15, 23, 42);
  doc.setFont(fonts.sans, 'normal');
  doc.setFontSize(8.5);

  const ent = meta?.entrepriseNom || '—';
  const addrCh = meta?.adresseChantier || project.commune || '—';
  const prep = entry.prepose || meta?.preposeSurveillance || controllerName || '—';
  const atmoStr =
    (entry.etatAtmo && entry.etatAtmo.length > 0 ? entry.etatAtmo.join(', ') : '') ||
    entry.meteo ||
    '—';
  const dateDisplay =
    entry.periodStart && entry.periodEnd && entry.periodEnd > entry.periodStart
      ? `${formatDateFrShort(entry.periodStart)} au ${formatDateFrShort(entry.periodEnd)}`
      : formatDateFrShort(entry.date);

  autoTable(doc, {
    startY: 24,
    theme: 'grid',
    styles: {
      font: fonts.sans,
      fontSize: 8,
      cellPadding: 1.8,
      lineColor: [148, 163, 184],
      textColor: [15, 23, 42],
    },
    margin: { left: 10, right: 10 },
    body: [
      [
        { content: `N° Marché : ${project.code}`, styles: { fontStyle: 'bold' } },
        { content: `Chantier : ${meta?.pseudo || project.name}` },
      ],
      [
        { content: `Entrepreneur : ${ent}` },
        { content: `Adresse chantier : ${addrCh}` },
      ],
      [
        { content: `Date : ${dateDisplay}  |  Horaire : ${entry.horaireDebut || '07:30'} → ${entry.horaireFin || '16:00'}` },
        { content: `Préposé surveillance : ${prep}` },
      ],
      [
        { content: `T° 8h00 : ${entry.tempMatin || '—'}  |  T° 16h15 : ${entry.tempApresMidi || '—'}` },
        { content: `Météo / État atmosphérique : ${atmoStr}` },
      ],
    ],
  });

  const ouvRows = parseOuvriersFromEntry(entry);
  let y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 3;

  autoTable(doc, {
    startY: y,
    theme: 'grid',
    styles: { font: fonts.sans, fontSize: 8, cellPadding: 1.6, lineColor: [148, 163, 184] },
    headStyles: { fillColor: [30, 58, 95], textColor: [255, 255, 255], fontStyle: 'bold' },
    margin: { left: 10, right: 10 },
    head: [['A. Entreprise / Firme', 'Métier / Qualification', 'Effectif']],
    body:
      ouvRows.length > 0
        ? [
            ...ouvRows.map((r) => [r.firme || '—', r.metier || '—', String(r.nbre || 0)]),
            [
              { content: 'Total effectif présent sur chantier', colSpan: 2, styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } },
              { content: String(entry.ouvriersCount || ouvRows.reduce((s, r) => s + r.nbre, 0)), styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } },
            ],
          ]
        : [['Aucun ouvrier renseigné', '—', '0']],
  });

  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 3;

  const sections: Array<[string, string]> = [
    ['B. TRAVAUX EXÉCUTÉS', entry.travaux || '—'],
    ['C. MATÉRIEL EN SERVICE', entry.materiel || '—'],
    ['E. MATÉRIAUX ENTRÉS CE JOUR', entry.materiaux || '—'],
    ['F. ESSAIS SUR CHANTIER', entry.essais || '—'],
    ['H. ÉVÉNEMENTS IMPRÉVUS & INTEMPÉRIES', entry.evenements || '—'],
    ['J. DÉCISIONS PRISES', entry.decisions || '—'],
    ['K. VISITES DIVERS', entry.visites || '—'],
  ];

  autoTable(doc, {
    startY: y,
    theme: 'grid',
    styles: { font: fonts.sans, fontSize: 8, cellPadding: 2, lineColor: [148, 163, 184], textColor: [15, 23, 42] },
    headStyles: { fillColor: [30, 58, 95], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 52, fontStyle: 'bold', fillColor: [248, 250, 252] } },
    margin: { left: 10, right: 10 },
    body: sections.map(([lbl, val]) => [lbl, val]),
  });

  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 4;
  if (y > 260) {
    doc.addPage();
    y = 18;
  }

  autoTable(doc, {
    startY: y,
    theme: 'grid',
    styles: { font: fonts.sans, fontSize: 8, cellPadding: 2.5, lineColor: [148, 163, 184] },
    headStyles: { fillColor: [30, 58, 95], textColor: [255, 255, 255], fontStyle: 'bold' },
    margin: { left: 10, right: 10, bottom: 14 },
    head: [['Signature Entrepreneur / Délégué', 'Signature Contrôleur / Surveillant INASEP']],
    body: [
      [
        entry.signedLecteurEidVerified
          ? `${entry.signedLecteurCertSubject || entry.signedLecteurName || entry.sigEntrepreneur || 'Entrepreneur'}\nCertifié eID (${entry.signedLecteurCertIssuer || 'Citizen CA'})\nLe ${entry.signedLecteurAt ? formatDateFrShort(entry.signedLecteurAt.slice(0, 10)) : ''}`
          : entry.sigEntrepreneur || 'Non signé',
        entry.signedControleurEidVerified
          ? `${entry.signedControleurCertSubject || entry.signedControleurName || prep}\nCertifié eID (PAdES) · ${entry.signedControleurCertIssuer || 'Citizen CA'}\nCert. N° : ${entry.signedControleurCertSerial || '—'}\nLe ${entry.signedControleurAt ? formatDateFrShort(entry.signedControleurAt.slice(0, 10)) : ''}`
          : entry.signedControleurHash
          ? `${entry.signedControleurName || prep}\nCachet interne SHA-256 : ${entry.signedControleurHash}\nLe ${entry.signedControleurAt ? formatDateFrShort(entry.signedControleurAt.slice(0, 10)) : ''}`
          : entry.sigSurveillant || prep,
      ],
    ],
  });

  addPdfFooters(doc, fonts, 'I.N.A.S.E.P. — Journal des Travaux · B.O.C');
  return doc.output('blob');
}

export async function generateGlobalBordereauPdfBlob(data: PcProjectV2): Promise<Blob> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const fonts = await ensurePdfFonts(doc);

  const all3P = data.marche3P || [];
  const allAv = data.avenants || [];
  const tot3P = all3P.reduce((s, p) => s + calcMt(p.qte, p.pu), 0);
  const totAv = allAv.reduce((s, p) => s + calcMt(p.qte, p.pu), 0);
  const totGlobal = tot3P + totAv;
  const totValide = (data.historiqueEA || []).reduce((s, e) => s + (Number(e.montant) || 0), 0);
  const { tEA } = buildCumulConcordanceRows(data);
  const totCumul = totValide + tEA;
  const solde = totGlobal - totCumul;
  const pct = totGlobal > 0 ? (totCumul / totGlobal) * 100 : 0;

  let curY = addPcBanner(
    doc,
    fonts,
    'GLOBAL & BORDEREAUX 3P / AVENANTS — PROJECT-CONTROLER',
    data,
    `${all3P.length + allAv.length} poste(s)`
  );

  curY = drawPdfKpiStrip(doc, fonts, curY, [
    { label: `Marché 3P (${all3P.length} p.)`, value: `${fmtFr(tot3P)} €`, tone: 'default' },
    { label: `Avenants & PC (${allAv.length} p.)`, value: `${fmtFr(totAv)} €`, tone: 'amber' },
    { label: 'Budget révisé (MR)', value: `${fmtFr(totGlobal)} €`, tone: 'blue' },
    { label: `EA Validés (${(data.historiqueEA || []).length})`, value: `${fmtFr(totValide)} €`, tone: 'emerald' },
    { label: 'EA en cours', value: `${fmtFr(tEA)} €`, tone: 'blue' },
    { label: 'Solde restant', value: `${fmtFr(solde)} €`, tone: solde < 0 ? 'rose' : 'default' },
    { label: 'Avancement global', value: `${fmtFr(pct, 1)} %`, tone: 'blue' },
  ]);

  autoTable(doc, {
    startY: curY,
    theme: 'grid',
    styles: {
      font: fonts.sans,
      fontSize: 7.2,
      cellPadding: 1.5,
      lineColor: [203, 213, 225],
      textColor: [15, 23, 42],
      overflow: 'linebreak',
    },
    headStyles: { fillColor: [30, 58, 95], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 7.4 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 16, halign: 'center', font: fonts.mono, fontStyle: 'bold' },
      1: { cellWidth: 24, font: fonts.mono },
      2: { cellWidth: 155 },
      3: { cellWidth: 11, halign: 'center' },
      4: { cellWidth: 22, halign: 'right', font: fonts.mono },
      5: { cellWidth: 22, halign: 'right', font: fonts.mono },
      6: { cellWidth: 27, halign: 'right', font: fonts.mono, fontStyle: 'bold' },
    },
    margin: { left: 10, right: 10, bottom: 15 },
    head: [['Poste', 'Réf. CCT', 'Description (Marché Initial 3P)', 'U', 'Qté Prév.', 'PU (€)', 'Montant (€)']],
    body: [
      ...(all3P.length > 0
        ? all3P.flatMap((p) => {
            const rows: Array<Array<string | { content: string; colSpan?: number; styles?: Record<string, unknown> }>> = [
              [
                p.id,
                p.ref || p.code || '—',
                p.desc || '—',
                p.u || '',
                fmtFr(p.qte, 3),
                fmtFr(p.pu, 2),
                `${fmtFr(calcMt(p.qte, p.pu), 2)} €`,
              ],
            ];
            if (p.remarques && p.remarques.trim()) {
              rows.push([
                {
                  content: `Remarque MR : ${p.remarques.trim()}`,
                  colSpan: 7,
                  styles: {
                    fillColor: [255, 251, 235],
                    textColor: [120, 53, 15],
                    fontSize: 6.8,
                    fontStyle: 'italic',
                    cellPadding: 1.5,
                  },
                },
              ]);
            }
            return rows;
          })
        : [['—', '—', 'Aucun poste 3P encodé', '', '', '', '0,00 €']]),
      [
        { content: `TOTAL MARCHÉ INITIAL 3P (${all3P.length} postes)`, colSpan: 6, styles: { fontStyle: 'bold', halign: 'right', fillColor: [226, 232, 240] } },
        { content: `${fmtFr(tot3P, 2)} €`, styles: { font: fonts.mono, fontStyle: 'bold', halign: 'right', fillColor: [226, 232, 240], textColor: [30, 58, 95] } },
      ],
    ],
  });

  if (allAv.length > 0) {
    const y2 = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 5;
    autoTable(doc, {
      startY: y2,
      theme: 'grid',
      styles: {
        font: fonts.sans,
        fontSize: 7.2,
        cellPadding: 1.5,
        lineColor: [203, 213, 225],
        textColor: [15, 23, 42],
        overflow: 'linebreak',
      },
      headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 7.4 },
      alternateRowStyles: { fillColor: [255, 251, 235] },
      columnStyles: {
        0: { cellWidth: 26, halign: 'center', fontStyle: 'bold' },
        1: { cellWidth: 16, halign: 'center', font: fonts.mono, fontStyle: 'bold' },
        2: { cellWidth: 24, font: fonts.mono },
        3: { cellWidth: 130 },
        4: { cellWidth: 11, halign: 'center' },
        5: { cellWidth: 22, halign: 'right', font: fonts.mono },
        6: { cellWidth: 22, halign: 'right', font: fonts.mono },
        7: { cellWidth: 26, halign: 'right', font: fonts.mono, fontStyle: 'bold' },
      },
      margin: { left: 10, right: 10, bottom: 15 },
      head: [['Type', 'Poste', 'Réf. CCT', 'Description (Avenants & Prix Convenus)', 'U', 'Qté Prév.', 'PU (€)', 'Montant (€)']],
      body: [
        ...allAv.flatMap((p) => {
          const rows: Array<Array<string | { content: string; colSpan?: number; styles?: Record<string, unknown> }>> = [
            [
              p.type || 'AV',
              p.id,
              p.ref || p.code || '—',
              p.desc || '—',
              p.u || '',
              fmtFr(p.qte, 3),
              fmtFr(p.pu, 2),
              `${fmtFr(calcMt(p.qte, p.pu), 2)} €`,
            ],
          ];
          if (p.remarques && p.remarques.trim()) {
            rows.push([
              {
                content: `Remarque MR : ${p.remarques.trim()}`,
                colSpan: 8,
                styles: {
                  fillColor: [255, 251, 235],
                  textColor: [120, 53, 15],
                  fontSize: 6.8,
                  fontStyle: 'italic',
                  cellPadding: 1.5,
                },
              },
            ]);
          }
          return rows;
        }),
        [
          { content: `TOTAL AVENANTS & PRIX CONVENUS (${allAv.length} postes)`, colSpan: 7, styles: { fontStyle: 'bold', halign: 'right', fillColor: [254, 243, 199] } },
          { content: `${fmtFr(totAv, 2)} €`, styles: { font: fonts.mono, fontStyle: 'bold', halign: 'right', fillColor: [254, 243, 199], textColor: [180, 83, 9] } },
        ],
      ],
    });
  }

  addPdfFooters(doc, fonts);
  return doc.output('blob');
}

export async function generateCarnetPdfBlob(data: PcProjectV2): Promise<Blob> {
  const rows = generateCarnetLines(data);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const fonts = await ensurePdfFonts(doc);

  const totalMt = rows.reduce((acc, r) => Math.round((acc + calcMt(r.qEff, r.posteEff?.pu ?? 0)) * 100) / 100, 0);
  let curY = addPcBanner(
    doc,
    fonts,
    'CARNET DE MESURAGE CONTRADICTOIRE — PROJECT-CONTROLER',
    data,
    `${rows.length} ligne(s)`
  );

  const nbValidees = rows.filter((r) => Boolean(r.porteeA)).length;
  const nbAPorter = rows.filter((r) => !r.porteeA && r.coche).length;
  curY = drawPdfKpiStrip(doc, fonts, curY, [
    { label: 'Lignes totales', value: String(rows.length), tone: 'default' },
    { label: 'Déjà validées (EA)', value: String(nbValidees), tone: 'emerald' },
    { label: 'À porter (EA en cours)', value: String(nbAPorter), tone: 'blue' },
    { label: 'Montant total carnet', value: `${fmtFr(totalMt, 2)} €`, tone: 'blue' },
  ]);

  autoTable(doc, {
    startY: curY,
    theme: 'grid',
    styles: {
      font: fonts.sans,
      fontSize: 6.7,
      cellPadding: 1.3,
      lineColor: [203, 213, 225],
      textColor: [15, 23, 42],
      overflow: 'linebreak',
    },
    headStyles: { fillColor: [30, 58, 95], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 6.9 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 14, halign: 'center', font: fonts.mono, fontStyle: 'bold' },
      1: { cellWidth: 42 },
      2: { cellWidth: 9, halign: 'center' },
      3: { cellWidth: 27, fontStyle: 'bold' },
      4: { cellWidth: 36 },
      5: { cellWidth: 50, font: fonts.mono, fontSize: 6.2 },
      6: { cellWidth: 18, halign: 'right', font: fonts.mono, fontStyle: 'bold' },
      7: { cellWidth: 16, halign: 'right', font: fonts.mono },
      8: { cellWidth: 21, halign: 'right', font: fonts.mono, fontStyle: 'bold' },
      9: { cellWidth: 21, halign: 'center', fontStyle: 'bold' },
      10: { cellWidth: 23 },
    },
    margin: { left: 10, right: 10, bottom: 15 },
    head: [[
      'Poste',
      'Description poste',
      'U',
      'Tronçon / Localisation',
      'Prestation',
      'Détail / Formule',
      'Qté Retenue',
      'PU (€)',
      'Montant (€)',
      'Statut EA',
      'Annotation',
    ]],
    body: ([
      ...(rows.length > 0
        ? rows.map((r) => {
            const pu = r.posteEff?.pu ?? 0;
            const mt = calcMt(r.qEff, pu);
            const statText = r.porteeA
              ? `${r.porteeA}${r.deverrouille ? ' (déverr.)' : ' (clôturé)'}`
              : r.coche
              ? 'À porter à l’EA'
              : 'En attente';
            const statColor: [number, number, number] = r.porteeA
              ? [4, 120, 87]
              : r.coche
              ? [3, 105, 161]
              : [100, 116, 139];
            const qteColor: [number, number, number] = r.qEff < 0 ? [220, 38, 38] : [15, 23, 42];
            const formuleTxt = [
              r.formuleTxt,
              r.formuleSupplement,
              r.qForce ? `Qté calc. auto : ${fmtFr(r.qCalc, 3)}` : '',
            ]
              .filter(Boolean)
              .join('\n');
            return [
              r.posteId || 'NON ATTR.',
              r.posteEff?.desc || '—',
              r.unite || '—',
              r.libTroncon || '—',
              r.libPrestation || '—',
              formuleTxt || '—',
              {
                content: fmtFr(r.qEff, 3),
                styles: { textColor: qteColor },
              },
              fmtFr(pu, 2),
              `${fmtFr(mt, 2)} €`,
              { content: statText, styles: { textColor: statColor } },
              r.annotation || '',
            ];
          })
        : [['—', 'Aucune ligne dans le carnet de mesurage', '', '', '', '', '0,000', '0,00', '0,00 €', '—', '']]),
      [
        {
          content: `TOTAL CARNET AFFICHÉ (${rows.length} ligne${rows.length > 1 ? 's' : ''})`,
          colSpan: 8,
          styles: { fontStyle: 'bold', halign: 'right', fillColor: [226, 232, 240] },
        },
        {
          content: `${fmtFr(totalMt, 2)} €`,
          styles: { font: fonts.mono, fontStyle: 'bold', halign: 'right', fillColor: [226, 232, 240], textColor: [11, 68, 153] },
        },
        { content: '', colSpan: 2, styles: { fillColor: [226, 232, 240] } },
      ],
    ] as RowInput[]),
  });

  addPdfFooters(doc, fonts);
  return doc.output('blob');
}

export async function generateEaEnCoursPdfBlob(data: PcProjectV2): Promise<Blob> {
  const { groups, total, linesToPort, nextIdx } = computeEaEnCoursSummary(data);
  const { rows: cumulRows } = buildCumulConcordanceRows(data);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const fonts = await ensurePdfFonts(doc);

  let curY = addPcBanner(
    doc,
    fonts,
    `ÉTAT D’AVANCEMENT EN COURS (${nextIdx}) — PROJECT-CONTROLER`,
    data,
    `${groups.length} poste(s) · ${linesToPort.length} ligne(s)`
  );

  curY = drawPdfKpiStrip(doc, fonts, curY, [
    { label: 'Indice en préparation', value: nextIdx, tone: 'blue' },
    { label: 'Postes cochés', value: String(groups.length), tone: 'default' },
    { label: 'Lignes justificatives', value: String(linesToPort.length), tone: 'default' },
    { label: `Total ${nextIdx} (HTVA)`, value: `${fmtFr(total, 2)} €`, tone: 'emerald' },
  ]);

  autoTable(doc, {
    startY: curY,
    theme: 'grid',
    styles: {
      font: fonts.sans,
      fontSize: 7.2,
      cellPadding: 1.5,
      lineColor: [203, 213, 225],
      textColor: [15, 23, 42],
      overflow: 'linebreak',
    },
    headStyles: { fillColor: [30, 58, 95], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 7.4 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 16, halign: 'center', font: fonts.mono, fontStyle: 'bold' },
      1: { cellWidth: 105 },
      2: { cellWidth: 11, halign: 'center' },
      3: { cellWidth: 21, halign: 'right', font: fonts.mono },
      4: { cellWidth: 23, halign: 'right', font: fonts.mono },
      5: { cellWidth: 24, halign: 'right', font: fonts.mono, fontStyle: 'bold', textColor: [11, 68, 153] },
      6: { cellWidth: 24, halign: 'right', font: fonts.mono },
      7: { cellWidth: 23, halign: 'right', font: fonts.mono },
      8: { cellWidth: 30, halign: 'right', font: fonts.mono, fontStyle: 'bold' },
    },
    margin: { left: 10, right: 10, bottom: 15 },
    head: [['Poste', 'Description', 'U', 'PU (€)', 'Q. Avant', 'Q. EA', 'Q. Cumulée', 'Q. Prévue', 'Montant EA (€)']],
    body: [
      ...(groups.length > 0
        ? groups.map((g) => {
            const cr = cumulRows.find((r) => r.p.id === g.poste.id);
            const qAvant = cr?.qAvant ?? 0;
            const qCumul = qAvant + g.qte;
            return [
              g.poste.id,
              g.poste.desc || '—',
              g.poste.u || '',
              fmtFr(g.poste.pu, 2),
              fmtFr(qAvant, 3),
              fmtFr(g.qte, 3),
              fmtFr(qCumul, 3),
              fmtFr(g.poste.qte, 3),
              `${fmtFr(g.montant, 2)} €`,
            ];
          })
        : [['—', 'Aucune ligne cochée en attente dans le carnet', '', '', '', '0,000', '', '', '0,00 €']]),
      [
        { content: `TOTAL ${nextIdx} (HTVA)`, colSpan: 8, styles: { fontStyle: 'bold', halign: 'right', fillColor: [219, 234, 254] } },
        { content: `${fmtFr(total, 2)} €`, styles: { font: fonts.mono, fontStyle: 'bold', halign: 'right', fillColor: [219, 234, 254], textColor: [11, 68, 153] } },
      ],
    ],
  });

  if (linesToPort.length > 0) {
    const y2 = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 5;
    const detRows = groups.flatMap((g) =>
      g.lines.map((l) => [
        g.poste.id,
        l.libTroncon || '—',
        l.libPrestation || '—',
        [l.formuleTxt, l.formuleSupplement].filter(Boolean).join(' | ') || '—',
        l.unite || '',
        fmtFr(l.qEff, 3),
        fmtFr(g.poste.pu, 2),
        `${fmtFr(calcMt(l.qEff, g.poste.pu), 2)} €`,
      ])
    );

    autoTable(doc, {
      startY: y2,
      theme: 'grid',
      styles: {
        font: fonts.sans,
        fontSize: 6.9,
        cellPadding: 1.4,
        lineColor: [203, 213, 225],
        textColor: [15, 23, 42],
        overflow: 'linebreak',
      },
      headStyles: { fillColor: [30, 58, 95], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 7.1 },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: {
        0: { cellWidth: 16, halign: 'center', font: fonts.mono, fontStyle: 'bold' },
        1: { cellWidth: 34, fontStyle: 'bold' },
        2: { cellWidth: 72 },
        3: { cellWidth: 78, font: fonts.mono, fontSize: 6.4 },
        4: { cellWidth: 11, halign: 'center' },
        5: { cellWidth: 20, halign: 'right', font: fonts.mono },
        6: { cellWidth: 20, halign: 'right', font: fonts.mono },
        7: { cellWidth: 26, halign: 'right', font: fonts.mono, fontStyle: 'bold' },
      },
      margin: { left: 10, right: 10, bottom: 15 },
      head: [['Poste', 'Tronçon / Localisation', 'Prestation', 'Détail / Formule', 'U', 'Qté', 'PU (€)', 'Montant (€)']],
      body: [
        ...detRows,
        [
          { content: `TOTAL DÉTAIL JUSTIFICATIF ${nextIdx}`, colSpan: 7, styles: { fontStyle: 'bold', halign: 'right', fillColor: [219, 234, 254] } },
          { content: `${fmtFr(total, 2)} €`, styles: { font: fonts.mono, fontStyle: 'bold', halign: 'right', fillColor: [219, 234, 254], textColor: [11, 68, 153] } },
        ],
      ],
    });
  }

  addPdfFooters(doc, fonts);
  return doc.output('blob');
}

export async function generateEaValidesPdfBlob(data: PcProjectV2): Promise<Blob> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const fonts = await ensurePdfFonts(doc);
  const allPostes = getAllPostes(data);
  const budgetGlobal = allPostes.reduce((s, p) => s + calcMt(p.qte, p.pu), 0);
  const eas = data.historiqueEA || [];
  const totalValide = eas.reduce((s, e) => s + (Number(e.montant) || 0), 0);
  const resteMarche = Math.round((budgetGlobal - totalValide) * 100) / 100;
  const pctGlobal = budgetGlobal > 0 ? (totalValide / budgetGlobal) * 100 : 0;
  const dernierEa = eas.length > 0 ? eas[eas.length - 1] : null;

  let curY = addPcBanner(
    doc,
    fonts,
    'ÉTATS D’AVANCEMENT VALIDÉS — I.N.A.S.E.P.',
    data,
    `Budget révisé : ${fmtFr(budgetGlobal)} €`
  );

  curY = drawPdfKpiStrip(doc, fonts, curY, [
    { label: 'EA validés', value: `${eas.length} (${fmtFr(pctGlobal, 1)} %)`, tone: 'default' },
    { label: 'Cumul facturé', value: `${fmtFr(totalValide, 2)} €`, tone: 'emerald' },
    { label: 'Dernier EA', value: dernierEa ? `${dernierEa.indice} · ${fmtFr(dernierEa.montant)} €` : '—', tone: 'blue' },
    { label: 'Reste sur marché', value: `${fmtFr(resteMarche, 2)} €`, tone: resteMarche < 0 ? 'rose' : 'blue' },
  ]);

  let cumul = 0;
  autoTable(doc, {
    startY: curY,
    theme: 'grid',
    styles: {
      font: fonts.sans,
      fontSize: 7.8,
      cellPadding: 1.8,
      lineColor: [203, 213, 225],
      textColor: [15, 23, 42],
    },
    headStyles: { fillColor: [30, 58, 95], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 26, halign: 'center', font: fonts.mono, fontStyle: 'bold' },
      1: { cellWidth: 28, halign: 'center', font: fonts.mono },
      2: { cellWidth: 36, halign: 'right', font: fonts.mono, fontStyle: 'bold' },
      3: { cellWidth: 36, halign: 'right', font: fonts.mono, fontStyle: 'bold' },
      4: { cellWidth: 22, halign: 'right', font: fonts.mono },
      5: { cellWidth: 36, halign: 'right', font: fonts.mono },
      6: { cellWidth: 93 },
    },
    margin: { left: 10, right: 10, bottom: 15 },
    head: [['N° EA', 'Date clôture', 'Montant EA (€)', 'Cumul validé (€)', '% Budget', 'Solde marché (€)', 'Remarque / Période']],
    body: ([
      ...(eas.length > 0
        ? eas.map((ea) => {
            const mt = Number(ea.montant) || 0;
            cumul += mt;
            const pct = budgetGlobal > 0 ? (cumul / budgetGlobal) * 100 : 0;
            const solde = budgetGlobal - cumul;
            const soldeColor: [number, number, number] = solde < 0 ? [220, 38, 38] : [15, 23, 42];
            return [
              ea.indice,
              formatDateFrShort(ea.date),
              `${fmtFr(mt, 2)} €`,
              `${fmtFr(cumul, 2)} €`,
              `${fmtFr(pct, 1)} %`,
              {
                content: `${fmtFr(solde, 2)} €`,
                styles: { textColor: soldeColor },
              },
              ea.remarque || '',
            ];
          })
        : [['—', '—', '0,00 €', '0,00 €', '0,0 %', `${fmtFr(budgetGlobal, 2)} €`, 'Aucun EA validé']]),
      [
        { content: 'TOTAL VALIDÉ', colSpan: 2, styles: { fontStyle: 'bold', halign: 'right', fillColor: [226, 232, 240] } },
        { content: `${fmtFr(totalValide, 2)} €`, styles: { font: fonts.mono, fontStyle: 'bold', halign: 'right', fillColor: [226, 232, 240], textColor: [4, 120, 87] } },
        { content: `${fmtFr(totalValide, 2)} €`, styles: { font: fonts.mono, fontStyle: 'bold', halign: 'right', fillColor: [226, 232, 240] } },
        { content: `${fmtFr(pctGlobal, 1)} %`, styles: { font: fonts.mono, fontStyle: 'bold', halign: 'right', fillColor: [226, 232, 240] } },
        {
          content: `${fmtFr(resteMarche, 2)} €`,
          styles: {
            font: fonts.mono,
            fontStyle: 'bold',
            halign: 'right',
            fillColor: [226, 232, 240],
            textColor: resteMarche < 0 ? [220, 38, 38] : [15, 23, 42],
          },
        },
        { content: '', styles: { fillColor: [226, 232, 240] } },
      ],
    ] as RowInput[]),
  });

  const detailRows: Array<Array<string | Record<string, unknown>>> = [];
  let totalDet = 0;
  eas.forEach((ea) => {
    [...(ea.detailParPoste || [])]
      .sort((a, b) => a.posteId.localeCompare(b.posteId, 'fr', { numeric: true, sensitivity: 'base' }))
      .forEach((dp) => {
        const p = allPostes.find((x) => x.id === dp.posteId);
        const mt = Math.round((dp.montant || 0) * 100) / 100;
        totalDet = Math.round((totalDet + mt) * 100) / 100;
        detailRows.push([
          ea.indice,
          formatDateFrShort(ea.date),
          dp.posteId,
          p?.desc || dp.posteLabel || '—',
          p?.u || '',
          fmtFr(dp.qte, 3),
          dp.qteOrigine !== undefined ? fmtFr(dp.qteOrigine, 3) : '—',
          fmtFr(p?.pu ?? dp.pu ?? 0, 2),
          `${fmtFr(mt, 2)} €`,
        ]);
      });
  });

  if (detailRows.length > 0) {
    const y2 = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
    autoTable(doc, {
      startY: y2,
      theme: 'grid',
      styles: {
        font: fonts.sans,
        fontSize: 7.1,
        cellPadding: 1.4,
        lineColor: [203, 213, 225],
        textColor: [15, 23, 42],
        overflow: 'linebreak',
      },
      headStyles: { fillColor: [30, 58, 95], textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: {
        0: { cellWidth: 20, halign: 'center', font: fonts.mono, fontStyle: 'bold' },
        1: { cellWidth: 22, halign: 'center', font: fonts.mono },
        2: { cellWidth: 16, halign: 'center', font: fonts.mono, fontStyle: 'bold' },
        3: { cellWidth: 112 },
        4: { cellWidth: 11, halign: 'center' },
        5: { cellWidth: 24, halign: 'right', font: fonts.mono },
        6: { cellWidth: 24, halign: 'right', font: fonts.mono },
        7: { cellWidth: 21, halign: 'right', font: fonts.mono },
        8: { cellWidth: 27, halign: 'right', font: fonts.mono, fontStyle: 'bold' },
      },
      margin: { left: 10, right: 10, bottom: 15 },
      head: [['N° EA', 'Date clôture', 'N° Poste', 'Description', 'U', 'Qté retenue', 'Qté origine', 'PU (€)', 'Montant (€)']],
      body: [
        ...detailRows,
        [
          { content: 'TOTAL DÉTAIL DES POSTES VALIDÉS', colSpan: 8, styles: { fontStyle: 'bold', halign: 'right', fillColor: [226, 232, 240] } },
          { content: `${fmtFr(totalDet, 2)} €`, styles: { font: fonts.mono, fontStyle: 'bold', halign: 'right', fillColor: [226, 232, 240], textColor: [11, 68, 153] } },
        ],
      ],
    });
  }

  addPdfFooters(doc, fonts);
  return doc.output('blob');
}

export async function generateEncodageTronconsPdfBlob(data: PcProjectV2): Promise<Blob> {
  const troncons = data.tronconsEgout || [];
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const fonts = await ensurePdfFonts(doc);

  let sLong = 0;
  let sPose = 0;
  let sFouille = 0;
  let sRemblai = 0;
  let sExced = 0;
  let sEnrob = 0;
  let sFond = 0;

  const bodyRows = troncons.map((t) => {
    const m = calcTronconMetrics(t);
    const lt = getLtEffective(t);
    const vCount = Object.keys(data.configVoirie?.parTroncon?.[t.ref] || {}).length;
    const dCount = Object.keys(data.configDemolition?.parTroncon?.[t.ref] || {}).length;
    const longV = Number(t.long) || 0;
    sLong += longV;
    sPose += m.longPose;
    sFouille += m.v_fouille;
    sRemblai += m.v_remblai;
    sExced += m.v_exced;
    sEnrob += m.v_enrob_rect;
    sFond += m.v_fond;
    return [
      t.ref,
      `${t.de || '—'} → ${t.a || '—'}`,
      fmtFr(longV, 2),
      `${fmtFr(t.p_amo, 2)} / ${fmtFr(t.p_ava, 2)}`,
      fmtFr(m.Hm, 2),
      fmtFr(lt.v, 3),
      `${t.natureTuyau || 'BA'} Ø${t.dn}`,
      `${t.milieu || 'TN'}${t.avecEnrobage ? ' · Enrob.' : ''} / ${t.d9000Type ? `${t.remblaiType} (${t.d9000Type})` : t.remblaiType || 'TN'}`,
      fmtFr(m.longPose, 2),
      fmtFr(m.v_fouille, 2),
      fmtFr(m.v_remblai, 2),
      fmtFr(m.v_exced, 2),
      fmtFr(m.v_enrob_rect, 2),
      fmtFr(m.v_fond, 2),
      `V:${vCount}/D:${dCount}`,
      t.fait !== false ? 'Oui' : 'Non',
    ];
  });

  let curY = addPcBanner(
    doc,
    fonts,
    'ENCODAGE DES TRONÇONS D’ÉGOUTTAGE — PROJECT-CONTROLER',
    data,
    `${troncons.length} tronçon(s) · ${fmtFr(sLong, 2)} m`
  );

  curY = drawPdfKpiStrip(doc, fonts, curY, [
    { label: 'Tronçons encodés', value: String(troncons.length), tone: 'default' },
    { label: 'Longueur totale', value: `${fmtFr(sLong, 2)} m`, tone: 'blue' },
    { label: 'Volume fouille total', value: `${fmtFr(sFouille, 2)} m³`, tone: 'default' },
    { label: 'Excédent D9000 total', value: `${fmtFr(sExced, 2)} m³`, tone: 'amber' },
    { label: 'Enrobage / Fond. lit', value: `${fmtFr(sEnrob + sFond, 2)} m³`, tone: 'emerald' },
  ]);

  autoTable(doc, {
    startY: curY,
    theme: 'grid',
    styles: {
      font: fonts.sans,
      fontSize: 6.4,
      cellPadding: 1.2,
      lineColor: [203, 213, 225],
      textColor: [15, 23, 42],
      overflow: 'linebreak',
    },
    headStyles: { fillColor: [30, 58, 95], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 6.6 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 11, halign: 'center', font: fonts.mono, fontStyle: 'bold', textColor: [11, 68, 153] },
      1: { cellWidth: 26 },
      2: { cellWidth: 14, halign: 'right', font: fonts.mono },
      3: { cellWidth: 19, halign: 'center', font: fonts.mono },
      4: { cellWidth: 12, halign: 'right', font: fonts.mono },
      5: { cellWidth: 13, halign: 'right', font: fonts.mono },
      6: { cellWidth: 17, halign: 'center', font: fonts.mono },
      7: { cellWidth: 38 },
      8: { cellWidth: 15, halign: 'right', font: fonts.mono },
      9: { cellWidth: 16, halign: 'right', font: fonts.mono, fontStyle: 'bold' },
      10: { cellWidth: 16, halign: 'right', font: fonts.mono },
      11: { cellWidth: 16, halign: 'right', font: fonts.mono, fontStyle: 'bold', textColor: [180, 83, 9] },
      12: { cellWidth: 15, halign: 'right', font: fonts.mono },
      13: { cellWidth: 15, halign: 'right', font: fonts.mono },
      14: { cellWidth: 15, halign: 'center', font: fonts.mono },
      15: { cellWidth: 9, halign: 'center' },
    },
    margin: { left: 10, right: 10, bottom: 15 },
    head: [[
      'Réf.',
      'De → À',
      'Long (m)',
      'P.amo / ava',
      'Hm (m)',
      'Lt (m)',
      'Tuyau / Ø',
      'Milieu / Remblai / D9000',
      'L. pose',
      'V. fouille',
      'V. remblai',
      'V. excéd.',
      'V. enrob.',
      'Fond. lit',
      'Voirie / D.',
      'Fait',
    ]],
    body: [
      ...(bodyRows.length > 0
        ? bodyRows
        : [['—', 'Aucun tronçon encodé', '', '', '', '', '', '', '', '', '', '', '', '', '', '']]),
      [
        {
          content: `TOTAUX (${troncons.length} tr.)`,
          colSpan: 2,
          styles: { fontStyle: 'bold', halign: 'right', fillColor: [226, 232, 240] },
        },
        { content: `${fmtFr(sLong, 2)}`, styles: { font: fonts.mono, fontStyle: 'bold', halign: 'right', fillColor: [226, 232, 240], textColor: [30, 58, 95] } },
        { content: '', colSpan: 5, styles: { fillColor: [226, 232, 240] } },
        { content: `${fmtFr(sPose, 2)}`, styles: { font: fonts.mono, fontStyle: 'bold', halign: 'right', fillColor: [226, 232, 240] } },
        { content: `${fmtFr(sFouille, 2)}`, styles: { font: fonts.mono, fontStyle: 'bold', halign: 'right', fillColor: [226, 232, 240] } },
        { content: `${fmtFr(sRemblai, 2)}`, styles: { font: fonts.mono, fontStyle: 'bold', halign: 'right', fillColor: [226, 232, 240] } },
        { content: `${fmtFr(sExced, 2)}`, styles: { font: fonts.mono, fontStyle: 'bold', halign: 'right', fillColor: [226, 232, 240], textColor: [180, 83, 9] } },
        { content: `${fmtFr(sEnrob, 2)}`, styles: { font: fonts.mono, fontStyle: 'bold', halign: 'right', fillColor: [226, 232, 240] } },
        { content: `${fmtFr(sFond, 2)}`, styles: { font: fonts.mono, fontStyle: 'bold', halign: 'right', fillColor: [226, 232, 240] } },
        { content: '', colSpan: 2, styles: { fillColor: [226, 232, 240] } },
      ],
    ],
  });

  addPdfFooters(doc, fonts);
  return doc.output('blob');
}

export async function generateCumulConcordancePdfBlob(data: PcProjectV2): Promise<Blob> {
  const { rows, tBudget, tAvant, tEA, tReel, tEcart, tPct } = buildCumulConcordanceRows(data);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const fonts = await ensurePdfFonts(doc);

  let curY = addPcBanner(
    doc,
    fonts,
    'CUMUL & CONCORDANCE BUDGÉTAIRE — FORMAT I.N.A.S.E.P.',
    data,
    `Cumulé / Budget : ${fmtFr(tPct, 1)} %`
  );

  curY = drawPdfKpiStrip(doc, fonts, curY, [
    { label: 'Budget révisé (MR)', value: `${fmtFr(tBudget, 2)} €`, tone: 'default' },
    { label: 'Cumul validé', value: `${fmtFr(tAvant, 2)} €`, tone: 'emerald' },
    { label: 'EA en cours', value: `${fmtFr(tEA, 2)} €`, tone: 'blue' },
    { label: 'Cumul réel exécuté', value: `${fmtFr(tReel, 2)} €`, tone: 'blue' },
    { label: 'Écart global', value: `${tEcart > 0 ? '+' : ''}${fmtFr(tEcart, 2)} €`, tone: tEcart > 0 ? 'rose' : 'emerald' },
    { label: '% Avancement', value: `${fmtFr(tPct, 1)} %`, tone: tPct > 100 ? 'amber' : 'blue' },
  ]);

  autoTable(doc, {
    startY: curY,
    theme: 'grid',
    styles: {
      font: fonts.sans,
      fontSize: 6.2,
      cellPadding: 1.15,
      lineColor: [203, 213, 225],
      textColor: [15, 23, 42],
      overflow: 'linebreak',
    },
    headStyles: { fillColor: [30, 58, 95], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 6.3 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 13, halign: 'center', font: fonts.mono, fontStyle: 'bold' },
      1: { cellWidth: 46 },
      2: { cellWidth: 8, halign: 'center' },
      3: { cellWidth: 14, halign: 'right', font: fonts.mono },
      4: { cellWidth: 15, halign: 'right', font: fonts.mono },
      5: { cellWidth: 18, halign: 'right', font: fonts.mono },
      6: { cellWidth: 14, halign: 'right', font: fonts.mono },
      7: { cellWidth: 14, halign: 'right', font: fonts.mono, textColor: [3, 105, 161] },
      8: { cellWidth: 17, halign: 'right', font: fonts.mono, textColor: [3, 105, 161] },
      9: { cellWidth: 15, halign: 'right', font: fonts.mono, fontStyle: 'bold' },
      10: { cellWidth: 18, halign: 'right', font: fonts.mono, fontStyle: 'bold' },
      11: { cellWidth: 14, halign: 'right', font: fonts.mono },
      12: { cellWidth: 13, halign: 'center', font: fonts.mono, fontStyle: 'bold' },
      13: { cellWidth: 18, halign: 'right', font: fonts.mono, fontStyle: 'bold' },
      14: { cellWidth: 40 },
    },
    margin: { left: 10, right: 10, bottom: 15 },
    head: [[
      'Poste',
      'Description',
      'U',
      'PU (€)',
      'Q. Prév.',
      'Budget (€)',
      'Q. Avant',
      'Q. EA',
      'M. EA (€)',
      'Q. Cumul',
      'M. Réel (€)',
      'Solde Qté',
      '% Util.',
      'Écart (€)',
      'Justification dépassement',
    ]],
    body: [
      ...rows.map((r) => {
        const justif = data.justificationsCumul?.[r.p.id] || '';
        const over100 = r.pct > 100;
        const rowFill = over100 ? ([255, 241, 242] as [number, number, number]) : undefined;
        const cellStyle = (extra?: Record<string, unknown>) =>
          rowFill ? { fillColor: rowFill, ...(extra || {}) } : extra || {};

        return [
          { content: r.p.ref ? `${r.p.id}\n(${r.p.ref})` : r.p.id, styles: cellStyle() },
          { content: r.p.desc, styles: cellStyle() },
          { content: r.p.u, styles: cellStyle() },
          { content: fmtFr(r.p.pu, 2), styles: cellStyle() },
          { content: fmtFr(r.p.qte, 3), styles: cellStyle() },
          { content: fmtFr(r.mBudget, 2), styles: cellStyle() },
          { content: fmtFr(r.qAvant, 3), styles: cellStyle() },
          { content: fmtFr(r.qEA, 3), styles: cellStyle() },
          { content: fmtFr(r.mEA, 2), styles: cellStyle() },
          { content: fmtFr(r.qCumul, 3), styles: cellStyle() },
          { content: fmtFr(r.mReel, 2), styles: cellStyle() },
          {
            content: fmtFr(r.solde, 3),
            styles: cellStyle({
              textColor: r.solde < 0 ? [180, 83, 9] : [71, 85, 105],
              fontStyle: r.solde < 0 ? 'bold' : 'normal',
            }),
          },
          {
            content: `${fmtFr(r.pct, 1)} %`,
            styles: cellStyle({
              textColor: over100 ? [190, 18, 60] : r.pct >= 90 ? [180, 83, 9] : [51, 65, 85],
            }),
          },
          {
            content: `${r.ecart > 0 ? '+' : ''}${fmtFr(r.ecart, 2)}`,
            styles: cellStyle({
              textColor: r.ecart > 0 ? [220, 38, 38] : r.ecart < 0 ? [4, 120, 87] : [15, 23, 42],
            }),
          },
          { content: justif, styles: cellStyle() },
        ];
      }),
      [
        {
          content: `TOTAUX (${rows.length} poste${rows.length > 1 ? 's' : ''})`,
          colSpan: 5,
          styles: { fontStyle: 'bold', halign: 'right', fillColor: [30, 58, 95], textColor: [255, 255, 255] },
        },
        {
          content: `${fmtFr(tBudget, 2)} €`,
          styles: { font: fonts.mono, fontStyle: 'bold', halign: 'right', fillColor: [30, 58, 95], textColor: [255, 255, 255] },
        },
        { content: '', colSpan: 2, styles: { fillColor: [30, 58, 95] } },
        {
          content: `${fmtFr(tEA, 2)} €`,
          styles: { font: fonts.mono, fontStyle: 'bold', halign: 'right', fillColor: [30, 58, 95], textColor: [186, 230, 253] },
        },
        { content: '', styles: { fillColor: [30, 58, 95] } },
        {
          content: `${fmtFr(tReel, 2)} €`,
          styles: { font: fonts.mono, fontStyle: 'bold', halign: 'right', fillColor: [30, 58, 95], textColor: [255, 255, 255] },
        },
        { content: '', styles: { fillColor: [30, 58, 95] } },
        {
          content: `${fmtFr(tPct, 1)} %`,
          styles: { font: fonts.mono, fontStyle: 'bold', halign: 'center', fillColor: [30, 58, 95], textColor: [255, 255, 255] },
        },
        {
          content: `${tEcart > 0 ? '+' : ''}${fmtFr(tEcart, 2)} €`,
          styles: {
            font: fonts.mono,
            fontStyle: 'bold',
            halign: 'right',
            fillColor: [30, 58, 95],
            textColor: tEcart > 0 ? [254, 205, 211] : [167, 243, 208],
          },
        },
        { content: '', styles: { fillColor: [30, 58, 95] } },
      ],
    ],
  });

  addPdfFooters(doc, fonts);
  return doc.output('blob');
}

async function fetchInasepLogoDataUrl(): Promise<string | null> {
  try {
    const resp = await fetch(`${import.meta.env.BASE_URL}assets/inasep-logo.png`);
    if (!resp.ok) return null;
    const blob = await resp.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function generateFeuilleDelaisPdfBlob(data: PcProjectV2): Promise<Blob> {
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

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const fonts = await ensurePdfFonts(doc);
  const pw = doc.internal.pageSize.getWidth();
  const logoDataUrl = await fetchInasepLogoDataUrl();

  const drawHeader = (): number => {
    doc.setTextColor(0, 0, 0);
    doc.setFontSize(8.5);
    const leftPairs: Array<[string, string]> = [
      ['Maître d’ouvrage :', info.mo || 'I.N.A.S.E.P.'],
      ['Auteur de projet :', info.auteur || 'I.N.A.S.E.P.'],
      ['Travaux de :', info.intitule || data.nomProjet || '—'],
      ['Entrepreneur :', info.entrepreneur || '—'],
      ['N° de marché :', info.marche || '—'],
      ['Lieu des travaux :', info.lieu || '—'],
    ];
    let ly = 13.5;
    leftPairs.forEach(([lbl, val]) => {
      doc.setFont(fonts.sans, 'normal');
      doc.text(lbl, 10, ly);
      doc.setFont(fonts.sans, 'bold');
      const wrapped = doc.splitTextToSize(String(val || '—'), 82);
      doc.text(wrapped, 40, ly);
      ly += Math.max(4.3, wrapped.length * 3.8);
    });

    if (logoDataUrl) {
      try {
        doc.addImage(logoDataUrl, 'PNG', pw - 52, 9.5, 42, 16);
      } catch {
        // ignore logo render issue
      }
    }
    doc.setTextColor(11, 68, 153);
    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(8.2);
    doc.text('Intercommunale Namuroise de Services Publics', pw - 10, 29, { align: 'right' });
    doc.setFont(fonts.sans, 'normal');
    doc.setFontSize(6.5);
    doc.text('S.C.R.L – Association de Communes', pw - 10, 32.3, { align: 'right' });
    doc.text('Parc industriel | Rue des Viaux 1b | 5100 Naninne', pw - 10, 35.6, { align: 'right' });
    doc.text('Tél. : 081 40 75 11 | Fax : 081 40 75 75', pw - 10, 38.9, { align: 'right' });
    doc.text('www.inasep.be | info@inasep.be', pw - 10, 42.2, { align: 'right' });

    const ruleY = Math.max(ly + 1.2, 44.5);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.3);
    doc.line(10, ruleY, pw - 10, ruleY);

    doc.setTextColor(0, 0, 0);
    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(12.5);
    doc.text('CALCUL DU DÉLAI D’EXÉCUTION', pw / 2, ruleY + 6.5, { align: 'center' });
    return ruleY + 11.2;
  };

  let curY = drawHeader();
  doc.setFontSize(8.8);
  const drawDlLine = (lbl: string, val: string, boldVal = false) => {
    doc.setFont(fonts.sans, 'normal');
    doc.text(lbl, 49, curY, { align: 'right' });
    doc.setFont(fonts.sans, boldVal ? 'bold' : 'normal');
    doc.text(val, 51.5, curY);
    curY += 4.3;
  };

  drawDlLine('Délai d’exécution :', `${base} ${unite}`);
  const prolSum: Record<PcDelayUnit, number> = { JO: 0, JC: 0 };
  (dl.delaisCompl || []).forEach((c) => {
    const val = Number(c.duree ?? c.valeur) || 0;
    const u: PcDelayUnit = c.unite === 'JC' ? 'JC' : 'JO';
    prolSum[u] += val;
  });
  let showedProl = false;
  (['JO', 'JC'] as const).forEach((u) => {
    if (prolSum[u] > 0) {
      drawDlLine(showedProl ? '' : 'Prolongation(s) :', `+${prolSum[u]} ${u}`, true);
      showedProl = true;
    }
  });
  drawDlLine('Ordre de commencement :', fmtFrDate(os));
  const arrets = dl.arrets || [];
  if (arrets.length > 0) {
    arrets.forEach((a, i) =>
      drawDlLine(i === 0 ? 'Suspension délai :' : '', `${i + 1}) ${fmtFrDate(a.dateDebut)}`)
    );
    arrets.forEach((a, i) =>
      drawDlLine(i === 0 ? 'Reprise délai :' : '', `${i + 1}) ${fmtFrDate(a.dateReprise || '')}`)
    );
  }
  curY += 2;

  const bodyRows: Array<Array<string | { content: string; colSpan?: number; styles?: Record<string, unknown> }>> = [];
  let prevYear = -1;
  comp.rows.forEach((r) => {
    if (r.y !== prevYear) {
      prevYear = r.y;
      bodyRows.push([
        {
          content: String(r.y),
          colSpan: 11,
          styles: { fontStyle: 'bold', halign: 'left', fillColor: [255, 255, 255], fontSize: 8.8 },
        },
      ]);
    }
    const empty = r.nbJ === 0;
    const { lines } = getMonthObservationLines(r, dl, false);
    bodyRows.push([
      { content: MOIS_FR[r.m], styles: { halign: 'center' } },
      empty ? '' : String(r.nbJ),
      empty ? '' : String(r.nSam),
      empty ? '' : String(r.nDim),
      empty ? '' : String(r.nFer),
      empty ? '' : String(r.nCon),
      { content: empty ? '' : r.intDetail || '', styles: { fontSize: 6.8 } },
      empty ? '' : String(r.nInt),
      { content: empty ? '' : String(r.ded), styles: { fontStyle: 'bold' } },
      {
        content: empty ? '' : String(r.emp),
        styles: { fontStyle: !empty && r.emp > 0 ? 'bold' : 'normal' },
      },
      { content: lines.join('\n'), styles: { halign: 'left', fontSize: 7.6 } },
    ]);
  });

  const sumJ = comp.rows.reduce((s, r) => s + r.nbJ, 0);
  const sumSam = comp.rows.reduce((s, r) => s + r.nSam, 0);
  const sumDim = comp.rows.reduce((s, r) => s + r.nDim, 0);
  const sumFer = comp.rows.reduce((s, r) => s + r.nFer, 0);
  const sumCon = comp.rows.reduce((s, r) => s + r.nCon, 0);
  const sumInt = comp.rows.reduce((s, r) => s + r.nInt, 0);
  const sumDed = comp.rows.reduce((s, r) => s + r.ded, 0);
  const sumEmp = comp.rows.reduce((s, r) => s + r.emp, 0);

  bodyRows.push([
    { content: 'TOTAUX', styles: { fontStyle: 'bold' } },
    { content: String(sumJ), styles: { fontStyle: 'bold' } },
    { content: String(sumSam), styles: { fontStyle: 'bold' } },
    { content: String(sumDim), styles: { fontStyle: 'bold' } },
    { content: String(sumFer), styles: { fontStyle: 'bold' } },
    { content: String(sumCon), styles: { fontStyle: 'bold' } },
    { content: '—', styles: { fontStyle: 'bold' } },
    { content: String(sumInt), styles: { fontStyle: 'bold' } },
    { content: String(sumDed), styles: { fontStyle: 'bold' } },
    { content: String(sumEmp), styles: { fontStyle: 'bold' } },
    { content: '', styles: { fontStyle: 'bold' } },
  ]);

  const rotatedHeaders: Record<number, string[]> = {
    1: ['NOMBRE DE', 'JOURS CALENDRIER'],
    2: ['NOMBRE DE', 'SAMEDI'],
    3: ['NOMBRE DE', 'DIMANCHE'],
    4: ['NOMBRE DE', 'JOURS FÉRIÉS'],
    5: ['NOMBRE DE JOURS', 'VACANCES ANNUELLES'],
    8: ['NOMBRE TOTAL', 'J. À DÉDUIRE'],
    9: ['NOMBRE TOTAL', 'J. EMPLOYÉS'],
  };

  autoTable(doc, {
    startY: curY,
    theme: 'grid',
    margin: { left: 10, right: 10, bottom: 26 },
    styles: {
      font: fonts.sans,
      fontSize: 8.2,
      cellPadding: 1.15,
      lineColor: [0, 0, 0],
      lineWidth: 0.22,
      textColor: [0, 0, 0],
      halign: 'center',
      valign: 'middle',
    },
    headStyles: {
      font: fonts.sans,
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontStyle: 'normal',
      fontSize: 6.6,
      halign: 'center',
      valign: 'middle',
    },
    columnStyles: {
      0: { cellWidth: 24 },
      1: { cellWidth: 10 },
      2: { cellWidth: 8.5 },
      3: { cellWidth: 11 },
      4: { cellWidth: 11 },
      5: { cellWidth: 11 },
      6: { cellWidth: 42 },
      7: { cellWidth: 10 },
      8: { cellWidth: 11 },
      9: { cellWidth: 12 },
      10: { cellWidth: 37.5 },
    },
    head: [
      [
        { content: 'MOIS\nANNÉE', rowSpan: 2, styles: { minCellHeight: 36 } },
        { content: '', rowSpan: 2, styles: { minCellHeight: 36 } },
        { content: '', rowSpan: 2, styles: { minCellHeight: 36 } },
        { content: '', rowSpan: 2, styles: { minCellHeight: 36 } },
        { content: '', rowSpan: 2, styles: { minCellHeight: 36 } },
        { content: '', rowSpan: 2, styles: { minCellHeight: 36 } },
        { content: 'NOMBRE DE JOURS D’INTEMPÉRIES', colSpan: 2, styles: { minCellHeight: 30 } },
        { content: '', rowSpan: 2, styles: { minCellHeight: 36 } },
        { content: '', rowSpan: 2, styles: { minCellHeight: 36 } },
        { content: 'SUSPENSIONS\nREPRISES\nOBSERVATIONS', rowSpan: 2, styles: { minCellHeight: 36 } },
      ],
      [
        { content: 'DÉTAIL', styles: { minCellHeight: 6 } },
        { content: 'TOTAL', styles: { minCellHeight: 6 } },
      ],
    ],
    body: bodyRows,
    didDrawCell: (hookData) => {
      if (hookData.section === 'head' && hookData.row.index === 0) {
        const lines = rotatedHeaders[hookData.column.index];
        if (!lines) return;
        const { cell } = hookData;
        const cx = cell.x + cell.width / 2;
        const cy = cell.y + cell.height / 2;
        const fontSize = 6.2;
        const lineGap = 2.6;
        const capHeight = 1.55;
        doc.setFont(fonts.sans, 'normal');
        doc.setFontSize(fontSize);
        doc.setTextColor(0, 0, 0);
        lines.forEach((line, idx) => {
          const textW = doc.getTextWidth(line);
          const xBase = cx + (idx - (lines.length - 1) / 2) * lineGap + capHeight / 2;
          const yStart = cy + textW / 2;
          doc.text(line, xBase, yStart, { angle: 90 });
        });
      }
    },
  });

  let afterY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 4;
  if (afterY > 250) {
    doc.addPage();
    afterY = 18;
  }

  const drawRestLine = (label: string, val: number, u: string) => {
    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(0, 0, 0);
    doc.text(label, 146, afterY, { align: 'right' });
    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(10.8);
    if (val < 0) doc.setTextColor(204, 0, 0);
    else doc.setTextColor(0, 0, 0);
    doc.text(String(val), 153.5, afterY, { align: 'center' });
    doc.setFont(fonts.sans, 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(0, 0, 0);
    doc.text(u, 160.5, afterY);
    afterY += 5.5;
  };

  drawRestLine('Délai restant exécution :', comp.executionRestant.JO, 'JO');
  if (comp.executionRestant.JC !== 0 || comp.groupes.JC > 0) {
    drawRestLine('', comp.executionRestant.JC, 'JC');
  }
  const mesDuree = Number(dl.mesDuree) || 0;
  if (mesDuree > 0) {
    drawRestLine('Délai restant mise en service :', comp.mesRestant, dl.mesUnite || 'JC');
  }

  const sigY = Math.max(afterY + 7, 268);
  doc.setFont(fonts.sans, 'normal');
  doc.setFontSize(9.2);
  doc.setTextColor(0, 0, 0);
  doc.text('Vu par l’entrepreneur :', 10, sigY);
  doc.text('Dressé par le contrôleur de travaux :', 112, sigY);
  doc.setLineWidth(0.3);
  doc.line(10, sigY + 10, 96, sigY + 10);
  doc.line(112, sigY + 10, pw - 10, sigY + 10);

  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    doc.setFont(fonts.sans, 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(51, 51, 51);
    doc.text(`Page ${p} sur ${pageCount}`, pw - 10, 290, { align: 'right' });
  }

  return doc.output('blob');
}

export async function buildCompleteProjectArchiveZip(
  bundle: BocArchiveBundleV2,
  onStep?: (label: string) => void,
  options?: {
    includeRemarks?: boolean;
    remarkStatuses?: SiteRemarkStatus[];
    includeRemarkPhotos?: boolean;
    onLoadRemarkPhoto?: (ownerUid: string, photoId: string) => Promise<string | null>;
  }
): Promise<Blob> {
  const zip = new JSZip();
  const safeCode = (bundle.project.code || 'Chantier').replace(/[^\w\-]+/g, '_');
  const v2 = bundle.legacyPcV2;
  const carnetRows = generateCarnetLines(v2);
  const { rows: cumulRows } = buildCumulConcordanceRows(v2);
  const eaEnCours = computeEaEnCoursSummary(v2);

  // JSON complet à la racine du ZIP
  zip.file(`${safeCode}_Archive_Complete.json`, JSON.stringify(bundle, null, 2));

  // 0) Global & Bordereau 3P / Avenants (Excel + PDF)
  onStep?.('Génération Global & Bordereaux 3P / Avenants (Excel + PDF)…');
  const globalFolder = zip.folder('Global_Bordereau_3P_Avenants');
  if (globalFolder) {
    const [globalXlsx, globalPdf] = await Promise.all([
      buildGlobalBordereauExcelBuffer(v2),
      generateGlobalBordereauPdfBlob(v2),
    ]);
    globalFolder.file(`${safeCode}_Global_Bordereau.xlsx`, globalXlsx);
    globalFolder.file(`${safeCode}_Global_Bordereau.pdf`, globalPdf);
  }

  // 1) Dossier JDT (tous les PDF individuels)
  onStep?.(`Génération des PDF JDT (${bundle.jdtEntries.length})…`);
  const jdtFolder = zip.folder('JDT');
  if (jdtFolder) {
    if (bundle.jdtEntries.length === 0) {
      jdtFolder.file('Aucun_JDT_enregistre.txt', 'Aucune feuille JDT enregistrée pour ce chantier.\n');
    } else {
      for (const entry of bundle.jdtEntries) {
        const pdfBlob = await generateJdtEntryPdfBlob({
          entry,
          project: bundle.project,
          meta: bundle.meta || undefined,
          controllerName: bundle.exportedBy,
        });
        const jNum = String(entry.journalNum || 0).padStart(3, '0');
        jdtFolder.file(`JDT_${jNum}_${entry.date}.pdf`, pdfBlob);
      }
    }
  }

  // 2) Carnet de mesurage (Excel + PDF)
  onStep?.('Génération Carnet de mesurage (Excel + PDF)…');
  const carnetFolder = zip.folder('Carnet_de_mesurage');
  if (carnetFolder) {
    const [carnetXlsx, carnetPdf] = await Promise.all([
      buildCarnetExcelBuffer(v2, carnetRows),
      generateCarnetPdfBlob(v2),
    ]);
    carnetFolder.file(`${safeCode}_Carnet_Mesurage.xlsx`, carnetXlsx);
    carnetFolder.file(`${safeCode}_Carnet_Mesurage.pdf`, carnetPdf);
  }

  // 3) EA en cours (Excel + PDF si des lignes sont cochées)
  if (eaEnCours.groups.length > 0) {
    onStep?.(`Génération ${eaEnCours.nextIdx} en cours (Excel + PDF)…`);
    const eaCoursFolder = zip.folder('EA_en_cours');
    if (eaCoursFolder) {
      const [eaCoursXlsx, eaCoursPdf] = await Promise.all([
        buildEaEnCoursExcelBuffer(v2, eaEnCours.nextIdx, eaEnCours.groups, eaEnCours.total),
        generateEaEnCoursPdfBlob(v2),
      ]);
      eaCoursFolder.file(`${safeCode}_${eaEnCours.nextIdx.replace(/\s+/g, '_')}.xlsx`, eaCoursXlsx);
      eaCoursFolder.file(`${safeCode}_${eaEnCours.nextIdx.replace(/\s+/g, '_')}.pdf`, eaCoursPdf);
    }
  }

  // 4) EA Validé (Excel + PDF)
  onStep?.('Génération EA Validés (Excel + PDF)…');
  const eaFolder = zip.folder('EA_Valides');
  if (eaFolder) {
    const [eaXlsx, eaPdf] = await Promise.all([
      buildEaValidesExcelBuffer(v2),
      generateEaValidesPdfBlob(v2),
    ]);
    eaFolder.file(`${safeCode}_EA_Valides.xlsx`, eaXlsx);
    eaFolder.file(`${safeCode}_EA_Valides.pdf`, eaPdf);
  }

  // 5) Encodage tronçons (Excel + PDF)
  onStep?.('Génération Encodage tronçons (Excel + PDF)…');
  const trFolder = zip.folder('Encodage_troncons');
  if (trFolder) {
    const [trXlsx, trPdf] = await Promise.all([
      buildEncodageTronconsExcelBuffer(v2),
      generateEncodageTronconsPdfBlob(v2),
    ]);
    trFolder.file(`${safeCode}_Encodage_Troncons.xlsx`, trXlsx);
    trFolder.file(`${safeCode}_Encodage_Troncons.pdf`, trPdf);
  }

  // 6) Cumul et concordance INASEP (Excel + PDF)
  onStep?.('Génération Cumul & Concordance INASEP (Excel + PDF)…');
  const cumulFolder = zip.folder('Cumul_et_concordance');
  if (cumulFolder) {
    const [cumulXlsx, cumulPdf] = await Promise.all([
      buildCumulConcordanceExcelBuffer(
        v2,
        cumulRows,
        Object.values(v2.justificationsCumul || {}).some((v) => Boolean(String(v || '').trim()))
      ),
      generateCumulConcordancePdfBlob(v2),
    ]);
    cumulFolder.file(`${safeCode}_Cumul_Concordance_INASEP.xlsx`, cumulXlsx);
    cumulFolder.file(`${safeCode}_Cumul_Concordance_INASEP.pdf`, cumulPdf);
  }

  // 7) Feuille de délais format INASEP (Excel + PDF)
  onStep?.('Génération Feuille de délais INASEP (Excel + PDF)…');
  const delaisFolder = zip.folder('Feuille_de_delais_INASEP');
  if (delaisFolder) {
    const [delaisXlsx, delaisPdf] = await Promise.all([
      buildFeuilleDelaisExcelBuffer(v2),
      generateFeuilleDelaisPdfBlob(v2),
    ]);
    delaisFolder.file(`${safeCode}_Feuille_Delais_INASEP.xlsx`, delaisXlsx);
    delaisFolder.file(`${safeCode}_Feuille_Delais_INASEP.pdf`, delaisPdf);
  }

  // 8) Remarques de chantier (Excel avec photos en option)
  const shouldIncludeRemarks =
    options?.includeRemarks !== false &&
    Array.isArray(bundle.siteRemarks) &&
    bundle.siteRemarks.length > 0;
  if (shouldIncludeRemarks && bundle.siteRemarks) {
    const allowedStatuses: SiteRemarkStatus[] =
      options?.remarkStatuses && options.remarkStatuses.length > 0
        ? options.remarkStatuses
        : ['a_corriger', 'levee', 'cloturee'];
    const allowedSet = new Set<SiteRemarkStatus>(allowedStatuses);
    const matchingRemarks = bundle.siteRemarks.filter((r) => allowedSet.has(r.status));
    if (matchingRemarks.length > 0) {
      onStep?.(`Génération de la liste des remarques (${matchingRemarks.length})…`);
      const remFolder = zip.folder('Remarques_de_chantier');
      if (remFolder) {
        const { buffer, fileName } = await buildSiteRemarksExcelBuffer({
          project: bundle.project,
          projects: [bundle.project],
          remarks: matchingRemarks,
          selectedStatuses: allowedStatuses,
          actorName: bundle.exportedBy,
          includePhotos: options?.includeRemarkPhotos !== false,
          onLoadPhoto: options?.onLoadRemarkPhoto,
        });
        remFolder.file(fileName, buffer);
      }
    }
  }

  onStep?.('Compression de l’archive ZIP…');
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}
