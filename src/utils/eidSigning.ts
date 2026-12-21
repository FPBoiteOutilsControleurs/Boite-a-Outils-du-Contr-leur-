import * as asn1js from 'asn1js';
import * as pkijs from 'pkijs';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { JdtEntry, PcDossierMeta, Project } from '../types';
import { formatDateFrShort, parseOuvriersFromEntry } from './jdtHelpers';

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

function renderSingleJdtOnDoc(params: {
  doc: jsPDF;
  fonts: { sans: string; mono: string };
  logoDataUrl: string | null;
  entry: JdtEntry;
  project: Project;
  meta?: PcDossierMeta;
  controllerName?: string;
  canonicalShortHex: string;
}): void {
  const { doc, fonts, logoDataUrl, entry, project, meta, controllerName, canonicalShortHex } =
    params;
  const pw = doc.internal.pageSize.getWidth();
  const marginX = 10;

  // Bandeau supérieur bleu officiel INASEP
  doc.setFillColor(10, 91, 156);
  doc.rect(marginX, 10, pw - marginX * 2, 13, 'F');

  if (logoDataUrl) {
    try {
      doc.setFillColor(255, 255, 255);
      doc.rect(marginX + 1.5, 11.2, 22, 10.6, 'F');
      doc.addImage(logoDataUrl, 'JPEG', marginX + 2, 11.6, 21, 9.8);
    } catch {
      // ignore image placement error
    }
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont(fonts.sans, 'bold');
  doc.setFontSize(11);
  doc.text('I.N.A.S.E.P. — JOURNAL DES TRAVAUX', logoDataUrl ? marginX + 26 : marginX + 3.5, 18);

  const dateDisplay =
    entry.periodStart && entry.periodEnd && entry.periodEnd > entry.periodStart
      ? `${formatDateFrShort(entry.periodStart)} → ${formatDateFrShort(entry.periodEnd)}`
      : formatDateFrShort(entry.date);

  doc.setFont(fonts.mono, 'bold');
  doc.setFontSize(9.5);
  doc.text(`JOURNAL N° ${entry.journalNum}  ·  ${dateDisplay}`, pw - marginX - 3, 18, {
    align: 'right',
  });

  const ent = meta?.entrepriseNom || '—';
  const addrEnt = (meta?.entrepriseAdresse || '').replace(/\n/g, ', ');
  const addrCh = (meta?.adresseChantier || project.commune || '—').replace(/\n/g, ', ');
  const prep =
    entry.signedControleurName ||
    entry.prepose ||
    meta?.preposeSurveillance ||
    meta?.controleur ||
    controllerName ||
    '—';
  const atmoStr =
    Array.from(
      new Set([
        ...(entry.etatAtmo || []).map((x) => x.trim()).filter(Boolean),
        ...((entry.meteo || '')
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean)),
      ])
    ).join(', ') || '—';

  autoTable(doc, {
    startY: 25,
    theme: 'grid',
    styles: {
      font: fonts.sans,
      fontSize: 7.8,
      cellPadding: 1.7,
      lineColor: [148, 163, 184],
      textColor: [15, 23, 42],
    },
    margin: { left: marginX, right: marginX },
    body: [
      [
        { content: `N° chantier : ${project.code || '—'}`, styles: { fontStyle: 'bold' } },
        { content: `Chantier : ${meta?.pseudo ? `${meta.pseudo} — ` : ''}${project.name || '—'}` },
      ],
      [
        { content: `Entrepreneur : ${ent}${addrEnt ? ` (${addrEnt})` : ''}` },
        { content: `Références : ${meta?.references || '—'}` },
      ],
      [
        {
          content: `Date : ${dateDisplay}  |  Horaire : ${entry.horaireDebut || meta?.horaireDebut || '07:30'} → ${entry.horaireFin || meta?.horaireFin || '16:00'}`,
        },
        { content: `Préposé surveillance : ${prep}` },
      ],
      [
        {
          content: `T° 8h00 : ${entry.tempMatin || '—'} °C  |  T° 16h15 : ${entry.tempApresMidi || '—'} °C`,
        },
        { content: `Adresse chantier : ${addrCh}` },
      ],
      [
        {
          colSpan: 2,
          content: `État atmosphérique : ${atmoStr}`,
        },
      ],
    ],
  });

  const ouvRows = parseOuvriersFromEntry(entry).filter(
    (r) => r.firme.trim() || r.metier.trim() || (r.nbre && r.nbre > 0)
  );
  let y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 2.5;

  autoTable(doc, {
    startY: y,
    theme: 'grid',
    styles: { font: fonts.sans, fontSize: 7.8, cellPadding: 1.5, lineColor: [148, 163, 184] },
    headStyles: { fillColor: [30, 58, 95], textColor: [255, 255, 255], fontStyle: 'bold' },
    margin: { left: marginX, right: marginX },
    head: [['A. Firme / Entreprise', 'Métier / Qualification', 'Nbre']],
    columnStyles: { 2: { cellWidth: 18, halign: 'center', font: fonts.mono } },
    body:
      ouvRows.length > 0
        ? [
            ...ouvRows.map((r) => [r.firme || '—', r.metier || '—', String(r.nbre || 0)]),
            [
              {
                content: 'TOTAL EFFECTIF',
                colSpan: 2,
                styles: { fontStyle: 'bold', fillColor: [241, 245, 249], halign: 'right' },
              },
              {
                content: String(
                  entry.ouvriersCount || ouvRows.reduce((s, r) => s + (Number(r.nbre) || 0), 0)
                ),
                styles: { fontStyle: 'bold', fillColor: [241, 245, 249], halign: 'center' },
              },
            ],
          ]
        : [['Aucun ouvrier renseigné', '—', '0']],
  });

  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 2.5;

  const sections: Array<[string, string]> = [
    ['B. TRAVAUX EXÉCUTÉS', entry.travaux || '—'],
    ['C. MATÉRIEL EN SERVICE', entry.materiel || '—'],
    ['E. MATÉRIAUX ENTRÉS CE JOUR', entry.materiaux || '—'],
    ['F. ESSAIS SUR CHANTIER', entry.essais || '—'],
    ['H. ÉVÉNEMENTS IMPRÉVUS', entry.evenements || '—'],
    ['J. DÉCISIONS PRISES', entry.decisions || '—'],
    ['K. VISITES DIVERS', entry.visites || '—'],
  ];

  autoTable(doc, {
    startY: y,
    theme: 'grid',
    styles: {
      font: fonts.sans,
      fontSize: 7.8,
      cellPadding: 1.8,
      lineColor: [148, 163, 184],
      textColor: [15, 23, 42],
    },
    columnStyles: {
      0: { cellWidth: 50, fontStyle: 'bold', fillColor: [248, 250, 252] },
    },
    margin: { left: marginX, right: marginX },
    body: sections.map(([lbl, val]) => [lbl, val]),
  });

  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 3;
  if (y > 246) {
    doc.addPage();
    y = 18;
  }

  const controleurSigSummary = entry.signedControleurEidVerified
    ? [
        `Certifié eID (PAdES) : ${entry.signedControleurCertSubject || entry.signedControleurName || prep}`,
        entry.signedControleurCertIssuer ? `Émetteur : ${entry.signedControleurCertIssuer}` : '',
        entry.signedControleurCertSerial ? `N° cert. : ${entry.signedControleurCertSerial}` : '',
        entry.signedControleurAt
          ? `Le ${new Date(entry.signedControleurAt).toLocaleString('fr-BE')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n')
    : entry.signedControleurHash
    ? [
        `Cachet interne SHA-256 : ${entry.signedControleurName || prep}`,
        `Empreinte : ${entry.signedControleurHash}`,
        entry.signedControleurAt
          ? `Le ${new Date(entry.signedControleurAt).toLocaleString('fr-BE')}`
          : '',
        '(Pour valeur probante eID : signer ce PDF via eID sur esign.belgium.be ou Adobe Reader)',
      ]
        .filter(Boolean)
        .join('\n')
    : `${prep}\n\n[ Zone réservée à la signature électronique belge eID ]\nRéf. B.O.C : ${entry.id} · SHA256:${canonicalShortHex.slice(0, 16)}`;

  const entrepreneurSigSummary = entry.signedLecteurEidVerified
    ? [
        `Contre-signature eID : ${entry.signedLecteurCertSubject || entry.signedLecteurName || entry.sigEntrepreneur}`,
        entry.signedLecteurCertIssuer ? `Émetteur : ${entry.signedLecteurCertIssuer}` : '',
        entry.signedLecteurAt
          ? `Le ${new Date(entry.signedLecteurAt).toLocaleString('fr-BE')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n')
    : entry.signedLecteurName || entry.sigEntrepreneur
    ? [
        entry.signedLecteurName || entry.sigEntrepreneur,
        entry.signedLecteurAt
          ? `Le ${new Date(entry.signedLecteurAt).toLocaleString('fr-BE')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n')
    : '[ Zone réservée à la signature électronique eID de l’entrepreneur / délégué ]';

  autoTable(doc, {
    startY: y,
    theme: 'grid',
    styles: {
      font: fonts.sans,
      fontSize: 7.5,
      cellPadding: 2.5,
      lineColor: [148, 163, 184],
      minCellHeight: 22,
    },
    headStyles: { fillColor: [30, 58, 95], textColor: [255, 255, 255], fontStyle: 'bold' },
    margin: { left: marginX, right: marginX, bottom: 16 },
    head: [['Le préposé à la surveillance (INASEP)', "L'entrepreneur ou son délégué"]],
    body: [[controleurSigSummary, entrepreneurSigSummary]],
  });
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

  renderSingleJdtOnDoc({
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
    doc.line(10, ph - 11, pw - 10, ph - 11);
    doc.setFont(fonts.mono, 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `BOC-JDT-REF:${entry.id} · BOC-SHA256:${shortHex}`,
      10,
      ph - 6.5
    );
    doc.text(`Page ${p}/${pageCount}`, pw - 10, ph - 6.5, { align: 'right' });
  }

  const cleanCode = (project.code || 'CHANTIER').replace(/[^\w.-]+/g, '_');
  const fileName = `JDT_${cleanCode}_J${String(entry.journalNum).padStart(3, '0')}_${entry.date}_A_SIGNER_eID.pdf`;

  return {
    blob: doc.output('blob'),
    fileName,
    canonicalDigest: fullHex,
  };
}

export async function generateSignableBatchJdtPdfBlob(params: {
  entries: JdtEntry[];
  project: Project;
  meta?: PcDossierMeta;
  controllerName?: string;
}): Promise<{
  blob: Blob;
  fileName: string;
  digestsByEntryId: Record<string, string>;
}> {
  const { entries, project, meta, controllerName } = params;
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

  sorted.forEach((entry, idx) => {
    if (idx > 0) doc.addPage();
    renderSingleJdtOnDoc({
      doc,
      fonts,
      logoDataUrl,
      entry,
      project,
      meta,
      controllerName,
      canonicalShortHex: digests[idx].shortHex,
    });
  });

  const pageCount = doc.getNumberOfPages();
  const pw = doc.internal.pageSize.getWidth();
  const ph = doc.internal.pageSize.getHeight();
  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);
    doc.line(10, ph - 11, pw - 10, ph - 11);
    doc.setFont(fonts.mono, 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Lot B.O.C (${sorted.length} JDT) · ${project.code} · Signer avec eID`,
      10,
      ph - 6.5
    );
    doc.text(`Page ${p}/${pageCount}`, pw - 10, ph - 6.5, { align: 'right' });
  }

  const cleanCode = (project.code || 'CHANTIER').replace(/[^\w.-]+/g, '_');
  const firstDate = sorted[0].date;
  const lastDate = sorted[sorted.length - 1].date;
  const fileName = `LOT_${sorted.length}_JDT_${cleanCode}_${firstDate}_au_${lastDate}_A_SIGNER_eID.pdf`;

  return {
    blob: doc.output('blob'),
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
    const dictWindow = latin1.slice(
      Math.max(0, match.index - 1500),
      Math.min(latin1.length, match.index + 1500)
    );
    const subFilterMatch = dictWindow.match(/\/SubFilter\s*\/([A-Za-z0-9._-]+)/);
    const subFilter = subFilterMatch ? subFilterMatch[1] : 'unknown';
    const isTimestampOnly = subFilter === 'ETSI.RFC3161';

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
