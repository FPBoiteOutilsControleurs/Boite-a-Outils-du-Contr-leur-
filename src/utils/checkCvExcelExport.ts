import ExcelJS from 'exceljs';
import { Project } from '../types';
import { CHECK_CV_CRITERIA, CheckCvRow } from './checkCv';

const THIN: Partial<ExcelJS.Border> = { style: 'thin', color: { argb: 'FF000000' } };
const MEDIUM: Partial<ExcelJS.Border> = { style: 'medium', color: { argb: 'FF000000' } };

export async function buildCheckCvExcelBuffer(params: {
  project: Project;
  rows: CheckCvRow[];
  blank?: boolean;
}): Promise<{ buffer: ArrayBuffer; fileName: string }> {
  const { project, rows, blank = false } = params;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'B.O.C — Boîte à Outils du Contrôleur';
  wb.created = new Date();

  const ws = wb.addWorksheet('Check CV', {
    views: [{ state: 'frozen', ySplit: 4 }],
    pageSetup: {
      paperSize: 9, // A4
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      horizontalCentered: true,
      margins: {
        left: 0.25,
        right: 0.25,
        top: 0.35,
        bottom: 0.4,
        header: 0.15,
        footer: 0.2,
      },
    },
    headerFooter: {
      oddFooter: '&CPage &P de &N',
    },
  });

  // 18 colonnes : 1 (CV) + 16 (8 critères x 2 cases) + 1 (Remarques)
  ws.columns = [
    { width: 18 }, // A: CV
    // Etanchéité
    { width: 5.5 }, { width: 7.2 },
    // Ressarge
    { width: 5.5 }, { width: 7.2 },
    // Joint mortier / taque
    { width: 5.5 }, { width: 7.2 },
    // Cunette
    { width: 5.5 }, { width: 7.2 },
    // libre
    { width: 5.5 }, { width: 10.5 },
    // Trapillon
    { width: 5.5 }, { width: 7.2 },
    // Echelles
    { width: 5.5 }, { width: 7.2 },
    // Crosses
    { width: 5.5 }, { width: 7.2 },
    // R: Remarques
    { width: 52 },
  ];

  const titleLeft = (project.commune || project.name || project.code || '').trim();
  const countLabel = `${rows.length} ligne${rows.length > 1 ? 's' : ''}`;

  // Ligne 1 : Titre
  const r1 = ws.getRow(1);
  r1.height = 22;
  ws.mergeCells('A1:E1');
  ws.mergeCells('F1:O1');
  ws.mergeCells('P1:R1');
  const cLeft = ws.getCell('A1');
  cLeft.value = titleLeft;
  cLeft.font = { name: 'Arial', size: 11, bold: false, color: { argb: 'FF000000' } };
  cLeft.alignment = { horizontal: 'left', vertical: 'middle' };

  const cMid = ws.getCell('F1');
  cMid.value = 'Check CV';
  cMid.font = { name: 'Arial', size: 12, bold: true, color: { argb: 'FF000000' } };
  cMid.alignment = { horizontal: 'center', vertical: 'middle' };

  const cRight = ws.getCell('P1');
  cRight.value = countLabel;
  cRight.font = { name: 'Arial', size: 9, color: { argb: 'FF475569' } };
  cRight.alignment = { horizontal: 'right', vertical: 'middle' };

  // Ligne 2 : espace fin
  ws.getRow(2).height = 6;

  // Lignes 3-4 : En-tête du tableau fidèle au modèle PDF
  ws.getRow(3).height = 24;
  ws.getRow(4).height = 15;

  ws.mergeCells(3, 1, 4, 1);
  const hCv = ws.getCell(3, 1);
  hCv.value = 'CV';
  hCv.font = { name: 'Arial', size: 9.5, bold: true };
  hCv.alignment = { horizontal: 'center', vertical: 'bottom' };

  ws.mergeCells(3, 18, 4, 18);
  const hRem = ws.getCell(3, 18);
  hRem.value = 'Remarques';
  hRem.font = { name: 'Arial', size: 9.5, bold: true };
  hRem.alignment = { horizontal: 'center', vertical: 'bottom' };

  CHECK_CV_CRITERIA.forEach((crit, idx) => {
    const cStart = 2 + idx * 2;
    const cEnd = cStart + 1;
    ws.mergeCells(3, cStart, 3, cEnd);
    const groupCell = ws.getCell(3, cStart);
    groupCell.value = crit.pdfLines.join('\n');
    groupCell.font = { name: 'Arial', size: 8, bold: false };
    groupCell.alignment = { horizontal: 'center', vertical: 'bottom', wrapText: true };

    const okCell = ws.getCell(4, cStart);
    okCell.value = crit.okLabel;
    okCell.font = { name: 'Arial', size: 7.5, bold: false };
    okCell.alignment = { horizontal: 'center', vertical: 'middle' };

    const nokCell = ws.getCell(4, cEnd);
    nokCell.value = crit.nokLabel;
    nokCell.font = { name: 'Arial', size: 7.5, bold: false };
    nokCell.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  // Bordures de l'en-tête
  for (let col = 1; col <= 18; col++) {
    const isGroupStart = col === 1 || col === 2 || col === 18 || (col >= 2 && col <= 17 && (col - 2) % 2 === 0);
    const isGroupEnd = col === 1 || col === 18 || (col >= 2 && col <= 17 && (col - 2) % 2 === 1);

    ws.getCell(3, col).border = {
      top: MEDIUM,
      left: isGroupStart ? MEDIUM : THIN,
      right: isGroupEnd ? MEDIUM : THIN,
      bottom: col === 1 || col === 18 ? MEDIUM : THIN,
    };
    ws.getCell(4, col).border = {
      top: THIN,
      left: isGroupStart ? MEDIUM : THIN,
      right: isGroupEnd ? MEDIUM : THIN,
      bottom: MEDIUM,
    };
  }

  // Lignes de données + lignes vierges pour compléter un multiple de 15 (comme le modèle PDF)
  const ROWS_PER_PAGE = 15;
  const totalSlots =
    rows.length === 0
      ? ROWS_PER_PAGE
      : Math.ceil(rows.length / ROWS_PER_PAGE) * ROWS_PER_PAGE;

  for (let i = 0; i < totalSlots; i++) {
    const rIdx = 5 + i;
    const isLast = i === totalSlots - 1;
    const rowData = rows[i];
    const xlRow = ws.getRow(rIdx);
    const estimateLines = (text: string, charsPerLine: number): number => {
      if (!text) return 1;
      return text.split(/\r?\n/).reduce((sum, part) => {
        return sum + Math.max(1, Math.ceil(part.length / charsPerLine));
      }, 0);
    };
    const labelLines = rowData ? estimateLines(rowData.label, 18) : 1;
    const remLines = rowData && !blank ? estimateLines(rowData.remarque, 58) : 1;
    const maxLines = Math.max(labelLines, remLines);
    xlRow.height = Math.max(28, maxLines * 13 + 8);

    const cvCell = ws.getCell(rIdx, 1);
    cvCell.value = rowData ? rowData.label : '';
    cvCell.font = { name: 'Arial', size: 9, color: { argb: 'FF000000' } };
    cvCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    cvCell.border = {
      top: THIN,
      left: MEDIUM,
      right: MEDIUM,
      bottom: isLast ? MEDIUM : THIN,
    };

    CHECK_CV_CRITERIA.forEach((crit, cIdx) => {
      const val = rowData && !blank ? rowData.checks[crit.key] : '';
      const okCol = 2 + cIdx * 2;
      const nokCol = okCol + 1;

      const okCell = ws.getCell(rIdx, okCol);
      okCell.value = !rowData ? '' : val === 'ok' ? '✓' : '☐';
      okCell.font = {
        name: 'Arial',
        size: val === 'ok' ? 12 : 13,
        bold: val === 'ok',
        color: { argb: val === 'ok' ? 'FF047857' : 'FF000000' },
      };
      okCell.alignment = { horizontal: 'center', vertical: 'middle' };
      okCell.border = {
        top: THIN,
        left: MEDIUM,
        right: THIN,
        bottom: isLast ? MEDIUM : THIN,
      };

      const nokCell = ws.getCell(rIdx, nokCol);
      nokCell.value = !rowData ? '' : val === 'nok' ? '✗' : '☐';
      nokCell.font = {
        name: 'Arial',
        size: val === 'nok' ? 12 : 13,
        bold: val === 'nok',
        color: { argb: val === 'nok' ? 'FFB91C1C' : 'FF000000' },
      };
      nokCell.alignment = { horizontal: 'center', vertical: 'middle' };
      nokCell.border = {
        top: THIN,
        left: THIN,
        right: MEDIUM,
        bottom: isLast ? MEDIUM : THIN,
      };
    });

    const remCell = ws.getCell(rIdx, 18);
    remCell.value = rowData && !blank ? rowData.remarque : '';
    remCell.font = { name: 'Arial', size: 8.5, color: { argb: 'FF000000' } };
    remCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    remCell.border = {
      top: THIN,
      left: MEDIUM,
      right: MEDIUM,
      bottom: isLast ? MEDIUM : THIN,
    };
  }

  // Listes de validation cliquables (1 règle propre par colonne, sans chevauchement)
  const lastDataRow = 4 + totalSlots;
  const colLetter = (colNum: number) => String.fromCharCode(64 + colNum);
  const dvRegistry = (
    ws as unknown as {
      dataValidations: { add: (ref: string, rule: ExcelJS.DataValidation) => void };
    }
  ).dataValidations;

  CHECK_CV_CRITERIA.forEach((crit, cIdx) => {
    const okL = colLetter(2 + cIdx * 2);
    const nokL = colLetter(3 + cIdx * 2);
    dvRegistry.add(`${okL}5:${okL}${lastDataRow}`, {
      type: 'list',
      allowBlank: true,
      showErrorMessage: true,
      errorStyle: 'information',
      errorTitle: 'Case de validation',
      error: 'Sélectionnez ☐ (vide) ou ✓ (OK).',
      formulae: ['"☐,✓"'],
    });
    dvRegistry.add(`${nokL}5:${nokL}${lastDataRow}`, {
      type: 'list',
      allowBlank: true,
      showErrorMessage: true,
      errorStyle: 'information',
      errorTitle: 'Case de validation',
      error: `Sélectionnez ☐ (vide) ou ✗ (${crit.nokLabel}).`,
      formulae: ['"☐,✗"'],
    });
  });

  // Mise en forme conditionnelle automatique lors du clic / choix dans Excel
  ws.addConditionalFormatting({
    ref: `B5:Q${lastDataRow}`,
    rules: [
      {
        priority: 1,
        type: 'cellIs',
        operator: 'equal',
        formulae: ['"✓"'],
        style: {
          font: { bold: true, color: { argb: 'FF047857' } },
          fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFECFDF5' } },
        },
      },
      {
        priority: 2,
        type: 'cellIs',
        operator: 'equal',
        formulae: ['"✗"'],
        style: {
          font: { bold: true, color: { argb: 'FFB91C1C' } },
          fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFEF2F2' } },
        },
      },
      {
        priority: 3,
        type: 'cellIs',
        operator: 'equal',
        formulae: ['"☐"'],
        style: {
          font: { bold: false, color: { argb: 'FF000000' } },
          fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFFFFFF' } },
        },
      },
    ],
  });

  // Répète les lignes d'en-tête 1 à 4 sur chaque page imprimée
  ws.pageSetup.printTitlesRow = '1:4';

  // Sauts de page propres toutes les 15 lignes
  for (let p = 1; p < Math.ceil(totalSlots / ROWS_PER_PAGE); p++) {
    const breakRow = 4 + p * ROWS_PER_PAGE;
    ws.getRow(breakRow).addPageBreak();
  }

  const raw = await wb.xlsx.writeBuffer();
  const buffer = raw instanceof ArrayBuffer ? raw : new Uint8Array(raw).slice().buffer;
  const cleanCode = (project.commune || project.code || 'CHANTIER').replace(/[^\w.-]+/g, '_');
  const suffix = blank ? '_VIERGE' : '';
  return {
    buffer,
    fileName: `Check_CV_${cleanCode}${suffix}.xlsx`,
  };
}

export async function downloadCheckCvExcel(params: {
  project: Project;
  rows: CheckCvRow[];
  blank?: boolean;
}): Promise<void> {
  const { buffer, fileName } = await buildCheckCvExcelBuffer(params);
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
