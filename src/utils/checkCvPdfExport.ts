import jsPDF from 'jspdf';
import { Project } from '../types';
import { CHECK_CV_CRITERIA, CheckCvRow } from './checkCv';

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

async function loadFonts(doc: jsPDF): Promise<string> {
  const [sansReg, sansBold] = await Promise.all([
    fetchFontBase64(`${import.meta.env.BASE_URL}fonts/LiberationSans-Regular.ttf`),
    fetchFontBase64(`${import.meta.env.BASE_URL}fonts/LiberationSans-Bold.ttf`),
  ]);
  if (sansReg) {
    doc.addFileToVFS('LiberationSans-Regular.ttf', sansReg);
    doc.addFont('LiberationSans-Regular.ttf', 'ArialCV', 'normal');
    if (sansBold) {
      doc.addFileToVFS('LiberationSans-Bold.ttf', sansBold);
      doc.addFont('LiberationSans-Bold.ttf', 'ArialCV', 'bold');
    } else {
      doc.addFont('LiberationSans-Regular.ttf', 'ArialCV', 'bold');
    }
    doc.setFont('ArialCV', 'normal');
    return 'ArialCV';
  }
  return 'helvetica';
}

export async function generateCheckCvPdfBlob(params: {
  project: Project;
  rows: CheckCvRow[];
  blank?: boolean;
}): Promise<{ blob: Blob; fileName: string }> {
  const { project, rows, blank = false } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const font = await loadFonts(doc);

  const pw = doc.internal.pageSize.getWidth(); // 297 mm
  const ph = doc.internal.pageSize.getHeight(); // 210 mm
  const marginX = 6.5;
  const tableW = pw - marginX * 2; // 284 mm
  const headerTopY = 12;
  const tableTopY = 18.5;
  const footerY = ph - 9;

  // Largeurs de colonnes calquées sur le modèle PDF "Check CV" (total = 284 mm)
  const cvColW = 24;
  const subColWidths: number[] = [
    // Etanchéité
    7.5, 9.2,
    // Ressarge
    7.5, 9.2,
    // Joint mortier / taque
    7.5, 9.2,
    // Cunette
    7.5, 9.2,
    // libre (OK | A nettoyer)
    7.5, 13.8,
    // Trapillon
    7.5, 9.2,
    // Echelles
    7.5, 9.2,
    // Crosses
    7.5, 9.2,
  ];
  const criteriaTotalW = subColWidths.reduce((s, w) => s + w, 0); // 138.2 mm
  const remColW = tableW - cvColW - criteriaTotalW; // 121.8 mm

  const colX: number[] = [marginX, marginX + cvColW];
  for (let i = 0; i < subColWidths.length; i++) {
    colX.push(colX[colX.length - 1] + subColWidths[i]);
  }
  const remX = colX[colX.length - 1];
  const tableEndX = marginX + tableW;

  const headRow1H = 8.2;
  const headRow2H = 4.6;
  const headerH = headRow1H + headRow2H; // 12.8 mm
  const ROWS_PER_PAGE = 15;
  const minDataRowH = 10.6; // 15 × 10.6 = 159 mm -> fin à 190.3 mm
  const maxBodyH = ROWS_PER_PAGE * minDataRowH;
  const remFontSize = 7.4;
  const remLineStep = 3.0;
  const cvFontSize = 8.1;
  const cvLineStep = 3.1;

  const LW_THICK = 0.45;
  const LW_THIN = 0.2;

  const titleLeft = (project.commune || project.name || project.code || '').trim();

  type PreparedRow = {
    row: CheckCvRow | null;
    h: number;
    cvLines: string[];
    cvFontSz: number;
    cvStep: number;
    remLines: string[];
  };

  const prepareRow = (row: CheckCvRow | null): PreparedRow => {
    if (!row) {
      return { row: null, h: minDataRowH, cvLines: [], cvFontSz: cvFontSize, cvStep: cvLineStep, remLines: [] };
    }
    doc.setFont(font, 'normal');
    doc.setFontSize(cvFontSize);
    let cvLines = doc.splitTextToSize(row.label, cvColW - 2.6) as string[];
    let cvFontSz = cvFontSize;
    let cvStep = cvLineStep;
    if (cvLines.length > 2) {
      cvFontSz = 6.6;
      cvStep = 2.65;
      doc.setFontSize(cvFontSz);
      cvLines = doc.splitTextToSize(row.label, cvColW - 2.2) as string[];
    }
    let remLines: string[] = [];
    if (!blank && row.remarque.trim()) {
      doc.setFontSize(remFontSize);
      remLines = doc.splitTextToSize(row.remarque.trim(), remColW - 3.6) as string[];
    }
    const cvNeededH = cvLines.length > 0 ? cvLines.length * cvStep + 3.2 : minDataRowH;
    const remNeededH = remLines.length > 0 ? remLines.length * remLineStep + 3.4 : minDataRowH;
    const h = Math.max(minDataRowH, cvNeededH, remNeededH);
    return { row, h, cvLines, cvFontSz, cvStep, remLines };
  };

  const preparedAll = rows.map(prepareRow);
  const pages: PreparedRow[][] = [];
  if (preparedAll.length === 0) {
    pages.push(Array.from({ length: ROWS_PER_PAGE }, () => prepareRow(null)));
  } else {
    let current: PreparedRow[] = [];
    let currentH = 0;
    for (const item of preparedAll) {
      if (current.length > 0 && currentH + item.h > maxBodyH + 0.01) {
        pages.push(current);
        current = [];
        currentH = 0;
      }
      current.push(item);
      currentH += item.h;
    }
    if (current.length > 0) {
      // Complète la dernière page avec des lignes vierges si de la place reste (comme le modèle papier)
      while (currentH + minDataRowH <= maxBodyH + 0.01) {
        current.push(prepareRow(null));
        currentH += minDataRowH;
      }
      pages.push(current);
    }
  }
  const pageCount = Math.max(1, pages.length);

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

  const drawFitted = (
    text: string,
    x: number,
    yCenter: number,
    maxW: number,
    style: 'normal' | 'bold',
    baseSize: number,
    minSize: number,
    align: 'left' | 'center' | 'right' = 'center'
  ) => {
    if (!text) return;
    let sz = baseSize;
    doc.setFont(font, style);
    doc.setFontSize(sz);
    doc.setTextColor(0, 0, 0);
    while (sz > minSize && doc.getTextWidth(text) > maxW) {
      sz -= 0.2;
      doc.setFontSize(sz);
    }
    doc.text(text, x, yCenter + sz * 0.125, { align });
  };

  const drawLines = (
    lines: string[],
    x: number,
    yTop: number,
    boxH: number,
    style: 'normal' | 'bold',
    size: number,
    lineStep: number,
    align: 'left' | 'center' = 'left',
    vAlign: 'middle' | 'bottom' = 'middle'
  ) => {
    if (lines.length === 0) return;
    doc.setFont(font, style);
    doc.setFontSize(size);
    doc.setTextColor(0, 0, 0);
    const capH = size * 0.255;
    const blockH = (lines.length - 1) * lineStep + capH;
    const startY =
      vAlign === 'bottom'
        ? yTop + boxH - 1.3 - (lines.length - 1) * lineStep
        : yTop + (boxH - blockH) / 2 + capH;
    lines.forEach((ln, idx) => {
      if (ln) doc.text(ln, x, startY + idx * lineStep, { align });
    });
  };

  for (let p = 0; p < pageCount; p++) {
    if (p > 0) doc.addPage();
    const pageRows = pages[p];
    const bodyH = pageRows.reduce((sum, item) => sum + item.h, 0);

    // Titre de page (commune/chantier à gauche, "Check CV" au centre)
    doc.setFont(font, 'normal');
    doc.setFontSize(10.5);
    doc.setTextColor(0, 0, 0);
    if (titleLeft) {
      doc.text(titleLeft, marginX, headerTopY);
    }
    doc.text('Check CV', pw / 2, headerTopY, { align: 'center' });
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `${rows.length} ligne${rows.length > 1 ? 's' : ''}`,
      tableEndX,
      headerTopY,
      { align: 'right' }
    );
    doc.setTextColor(0, 0, 0);

    const tableBottomY = tableTopY + headerH + bodyH;

    // Fond blanc
    doc.setFillColor(255, 255, 255);
    doc.rect(marginX, tableTopY, tableW, tableBottomY - tableTopY, 'F');

    // En-tête du tableau
    drawHLine(colX[1], remX, tableTopY + headRow1H, LW_THIN);
    drawHLine(marginX, tableEndX, tableTopY + headerH, LW_THICK);

    // Séparateur vertical CV | Critères | Remarques (épais)
    drawVLine(colX[1], tableTopY, tableBottomY, LW_THICK);
    drawVLine(remX, tableTopY, tableBottomY, LW_THICK);

    // Libellé CV
    drawFitted('CV', marginX + cvColW / 2, tableTopY + headerH / 2 + 2.2, cvColW - 2, 'bold', 8.5, 6.5, 'center');

    // Libellé Remarques
    drawFitted('Remarques', remX + remColW / 2, tableTopY + headerH / 2 + 2.2, remColW - 4, 'bold', 8.5, 6.5, 'center');

    // Groupes de critères
    CHECK_CV_CRITERIA.forEach((crit, idx) => {
      const gxStart = colX[1 + idx * 2];
      const gxMid = colX[1 + idx * 2 + 1];
      const gxEnd = colX[1 + idx * 2 + 2];
      const groupW = gxEnd - gxStart;

      // Séparation entre groupes (épaisse) et entre Ok/Not Ok (fine)
      if (idx > 0) drawVLine(gxStart, tableTopY, tableBottomY, LW_THICK);
      drawVLine(gxMid, tableTopY + headRow1H, tableBottomY, LW_THIN);

      // Titre du critère (aligné en bas de la ligne 1 comme sur le modèle)
      drawLines(
        crit.pdfLines,
        gxStart + groupW / 2,
        tableTopY + 0.6,
        headRow1H - 0.6,
        'normal',
        6.9,
        2.75,
        'center',
        'bottom'
      );

      // Sous-en-têtes Ok / Not Ok (ou OK / A nettoyer)
      drawFitted(
        crit.okLabel,
        gxStart + (gxMid - gxStart) / 2,
        tableTopY + headRow1H + headRow2H / 2,
        gxMid - gxStart - 0.8,
        'normal',
        6.4,
        4.8,
        'center'
      );
      drawFitted(
        crit.nokLabel,
        gxMid + (gxEnd - gxMid) / 2,
        tableTopY + headRow1H + headRow2H / 2,
        gxEnd - gxMid - 0.8,
        'normal',
        6.4,
        4.6,
        'center'
      );
    });

    // Lignes de données avec hauteur dynamique si la remarque s'étend sur plusieurs lignes
    const boxSize = 3.9;
    let cursorY = tableTopY + headerH;
    pageRows.forEach((item, rIdx) => {
      const rTop = cursorY;
      const rowH = item.h;
      const rBot = rTop + rowH;
      cursorY = rBot;

      // Ligne horizontale de séparation
      if (rIdx < pageRows.length - 1) {
        drawHLine(marginX, tableEndX, rBot, LW_THIN);
      }

      const row = item.row;
      if (!row) return;

      // Libellé CV / DO
      drawLines(
        item.cvLines,
        marginX + 1.3,
        rTop,
        rowH,
        'normal',
        item.cvFontSz,
        item.cvStep,
        'left',
        item.cvLines.length === 1 && rowH <= minDataRowH + 0.1 ? 'bottom' : 'middle'
      );

      // Cases à cocher (16 cases par ligne, centrées verticalement sur les lignes hautes)
      const boxY =
        rowH > minDataRowH + 0.5
          ? rTop + (rowH - boxSize) / 2
          : rBot - boxSize - 1.1;

      CHECK_CV_CRITERIA.forEach((crit, cIdx) => {
        const val = blank ? '' : row.checks[crit.key];

        // Case OK
        const okX1 = colX[1 + cIdx * 2];
        const okX2 = colX[1 + cIdx * 2 + 1];
        const okBoxX = okX1 + (okX2 - okX1 - boxSize) / 2;

        doc.setDrawColor(0, 0, 0);
        doc.setLineWidth(0.32);
        doc.rect(okBoxX, boxY, boxSize, boxSize, 'S');
        if (val === 'ok') {
          doc.setDrawColor(4, 120, 87);
          doc.setLineWidth(0.55);
          doc.line(okBoxX + 0.7, boxY + 2.0, okBoxX + 1.55, boxY + 3.05);
          doc.line(okBoxX + 1.55, boxY + 3.05, okBoxX + 3.25, boxY + 0.85);
        }

        // Case Not Ok / A nettoyer
        const nokX1 = colX[1 + cIdx * 2 + 1];
        const nokX2 = colX[1 + cIdx * 2 + 2];
        const nokBoxX = nokX1 + (nokX2 - nokX1 - boxSize) / 2;
        doc.setDrawColor(0, 0, 0);
        doc.setLineWidth(0.32);
        doc.rect(nokBoxX, boxY, boxSize, boxSize, 'S');
        if (val === 'nok') {
          doc.setDrawColor(185, 28, 28);
          doc.setLineWidth(0.55);
          doc.line(nokBoxX + 0.8, boxY + 0.8, nokBoxX + boxSize - 0.8, boxY + boxSize - 0.8);
          doc.line(nokBoxX + boxSize - 0.8, boxY + 0.8, nokBoxX + 0.8, boxY + boxSize - 0.8);
        }
      });

      // Remarques intégrales (aucune troncature)
      if (item.remLines.length > 0) {
        drawLines(item.remLines, remX + 1.8, rTop, rowH, 'normal', remFontSize, remLineStep, 'left', 'middle');
      }
    });

    // Bordure extérieure épaisse
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(LW_THICK);
    doc.rect(marginX, tableTopY, tableW, tableBottomY - tableTopY, 'S');

    // Pied de page centré "Page X de Y"
    doc.setFont(font, 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(0, 0, 0);
    doc.text(`Page ${p + 1} de ${pageCount}`, pw / 2, footerY, { align: 'center' });
  }

  const cleanCode = (project.commune || project.code || 'CHANTIER').replace(/[^\w.-]+/g, '_');
  const suffix = blank ? '_VIERGE' : '';
  return {
    blob: doc.output('blob'),
    fileName: `Check_CV_${cleanCode}${suffix}.pdf`,
  };
}

export async function downloadCheckCvPdf(params: {
  project: Project;
  rows: CheckCvRow[];
  blank?: boolean;
}): Promise<void> {
  const { blob, fileName } = await generateCheckCvPdfBlob(params);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
