import ExcelJS from 'exceljs';
import {
  buildCumulConcordanceRows,
  calcMt,
  calcTronconMetrics,
  computeDelaySheetTable,
  getAllPostes,
  getLtEffective,
  getMonthObservationLines,
  MOIS_FR,
  PcCarnetRow,
  PcCumulRow,
  PcPosteItem,
  PcProjectV2,
} from './pcEngine';

const BORDER_LIGHT: Partial<ExcelJS.Border> = { style: 'thin', color: { argb: 'FFCBD5E1' } };
const BORDER_DARK: Partial<ExcelJS.Border> = { style: 'thin', color: { argb: 'FF334155' } };
const BORDER_NAVY_TOP: Partial<ExcelJS.Border> = { style: 'thin', color: { argb: 'FF1E3A5F' } };
const BORDER_NAVY_DOUBLE: Partial<ExcelJS.Border> = { style: 'double', color: { argb: 'FF1E3A5F' } };

const CELL_BORDER: Partial<ExcelJS.Borders> = {
  top: BORDER_LIGHT,
  left: BORDER_LIGHT,
  bottom: BORDER_LIGHT,
  right: BORDER_LIGHT,
};

const HDR_BORDER: Partial<ExcelJS.Borders> = {
  top: BORDER_DARK,
  left: BORDER_DARK,
  bottom: BORDER_DARK,
  right: BORDER_DARK,
};

const TOT_BORDER: Partial<ExcelJS.Borders> = {
  top: BORDER_NAVY_TOP,
  left: BORDER_LIGHT,
  bottom: BORDER_NAVY_DOUBLE,
  right: BORDER_LIGHT,
};

const FMT_QTE = '#,##0.000';
const FMT_EUR = '#,##0.00 "€"';
const FMT_PCT = '0.0%';

async function downloadWorkbook(wb: ExcelJS.Workbook, fileName: string) {
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const cleanName = fileName.replace(/[^\w.\-]+/g, '_').replace(/_+/g, '_');
  const a = document.createElement('a');
  a.href = url;
  a.download = cleanName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeSheetName(name: string): string {
  return name.replace(/[\\/?*[\]:]/g, '_').slice(0, 31) || 'Feuille';
}

function setupSheetPrint(ws: ExcelJS.Worksheet, orient: 'landscape' | 'portrait' = 'landscape') {
  ws.pageSetup = {
    paperSize: 9,
    orientation: orient,
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    margins: { left: 0.35, right: 0.35, top: 0.45, bottom: 0.5, header: 0.2, footer: 0.25 },
  };
  ws.headerFooter = {
    oddFooter: '&L© ProjectController - F.Pirquin - INASEP&RPage &P sur &N',
  };
}

function addBannerBlock(
  ws: ExcelJS.Worksheet,
  data: PcProjectV2,
  title: string,
  colCount: number,
  extra?: { label: string; value: string | number; numFmt?: string }
): { nextRow: number; extraValueCellRef?: string } {
  const info = data.infosAdministratives || {};
  const split = Math.max(2, Math.floor(colCount / 2));
  ws.mergeCells(1, 1, 1, colCount);
  const titleRow = ws.getRow(1);
  titleRow.height = 28;
  const tc = titleRow.getCell(1);
  tc.value = `  ${title}`;
  tc.font = { name: 'Arial', size: 12, bold: true, color: { argb: 'FFFFFFFF' } };
  tc.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B4499' } };
  tc.alignment = { horizontal: 'left', vertical: 'middle' };

  let extraRef: string | undefined;
  if (colCount < 4) {
    const smallRows: Array<[string, string]> = [
      ['Projet :', info.intitule || data.nomProjet || '—'],
      ['N° de marché :', info.marche || '—'],
      ['Maître d’ouvrage :', info.mo || '—'],
      ['Exporté le :', new Date().toLocaleDateString('fr-FR')],
    ];
    smallRows.forEach(([lbl, val], idx) => {
      const r = idx + 2;
      const row = ws.getRow(r);
      row.height = 18;
      if (colCount > 2) ws.mergeCells(r, 2, r, colCount);
      const c1 = row.getCell(1);
      c1.value = lbl;
      c1.font = { name: 'Arial', size: 8.5, bold: true, color: { argb: 'FF334155' } };
      c1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
      c1.alignment = { horizontal: 'left', vertical: 'middle' };
      c1.border = CELL_BORDER;
      const c2 = row.getCell(2);
      c2.value = val;
      c2.font = { name: 'Arial', size: 8.5, color: { argb: 'FF0F172A' } };
      c2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
      c2.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
      for (let c = 2; c <= colCount; c++) row.getCell(c).border = CELL_BORDER;
    });
  } else {
    const wideRows: Array<[string, string, string, string | number, string?]> = [
      ['Projet :', info.intitule || data.nomProjet || '—', 'N° de marché :', info.marche || '—'],
      ['Maître d’ouvrage :', info.mo || '—', 'Adjudicataire :', info.entrepreneur || '—'],
      ['Auteur de projet :', info.auteur || '—', 'Contrôleur :', info.controleur || '—'],
      [
        'Exporté le :',
        new Date().toLocaleDateString('fr-FR'),
        extra ? extra.label : 'Généré par :',
        extra ? extra.value : 'ProjectController · B.O.C · INASEP',
        extra?.numFmt,
      ],
    ];
    wideRows.forEach(([l1, v1, l2, v2, fmt], idx) => {
      const r = idx + 2;
      const row = ws.getRow(r);
      row.height = 18;
      if (split > 2) ws.mergeCells(r, 2, r, split);
      const c1 = row.getCell(1);
      c1.value = l1;
      c1.font = { name: 'Arial', size: 8.5, bold: true, color: { argb: 'FF334155' } };
      c1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
      c1.alignment = { horizontal: 'left', vertical: 'middle' };
      c1.border = CELL_BORDER;
      const c2 = row.getCell(2);
      c2.value = v1;
      c2.font = { name: 'Arial', size: 8.5, color: { argb: 'FF0F172A' } };
      c2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
      c2.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
      for (let c = 2; c <= split; c++) row.getCell(c).border = CELL_BORDER;

      const cStart = split + 1;
      const cValStart = Math.min(colCount, cStart + 1);
      if (colCount > cValStart) ws.mergeCells(r, cValStart, r, colCount);
      const cl = row.getCell(cStart);
      cl.value = l2;
      cl.font = { name: 'Arial', size: 8.5, bold: true, color: { argb: 'FF334155' } };
      cl.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
      cl.alignment = { horizontal: 'left', vertical: 'middle' };
      cl.border = CELL_BORDER;
      const cv = row.getCell(cValStart);
      cv.value = v2;
      cv.font = { name: 'Arial', size: 8.5, bold: Boolean(extra && idx === 3), color: { argb: 'FF0F172A' } };
      cv.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
      cv.alignment = { horizontal: typeof v2 === 'number' ? 'right' : 'left', vertical: 'middle', wrapText: true };
      if (fmt) cv.numFmt = fmt;
      for (let c = cValStart; c <= colCount; c++) row.getCell(c).border = CELL_BORDER;
      if (extra && idx === 3) extraRef = cv.address;
    });
  }
  ws.getRow(6).height = 8;
  return { nextRow: 7, extraValueCellRef: extraRef };
}

function addTableHeaders(
  ws: ExcelJS.Worksheet,
  rowIdx: number,
  cols: Array<{ label: string; align?: 'left' | 'center' | 'right' }>
) {
  const row = ws.getRow(rowIdx);
  row.height = 26;
  cols.forEach((col, i) => {
    const cell = row.getCell(i + 1);
    cell.value = col.label;
    cell.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
    cell.alignment = { horizontal: col.align || 'left', vertical: 'middle', wrapText: true };
    cell.border = HDR_BORDER;
  });
  ws.views = [{ state: 'frozen', ySplit: rowIdx }];
  ws.autoFilter = {
    from: { row: rowIdx, column: 1 },
    to: { row: rowIdx, column: cols.length },
  };
}

function appendCarnetSheet(
  wb: ExcelJS.Workbook,
  data: PcProjectV2,
  rows: PcCarnetRow[],
  sheetTitle: string,
  bannerTitle: string
) {
  const ws = wb.addWorksheet(safeSheetName(sheetTitle));
  setupSheetPrint(ws, 'landscape');
  ws.columns = [
    { width: 13 },
    { width: 34 },
    { width: 8 },
    { width: 24 },
    { width: 28 },
    { width: 38 },
    { width: 13 },
    { width: 13 },
    { width: 15 },
    { width: 19 },
    { width: 24 },
  ];
  const { nextRow } = addBannerBlock(ws, data, bannerTitle, 11);
  addTableHeaders(ws, nextRow, [
    { label: 'N° Poste', align: 'center' },
    { label: 'Description poste', align: 'left' },
    { label: 'Unité', align: 'center' },
    { label: 'Tronçon / Localisation', align: 'left' },
    { label: 'Prestation', align: 'left' },
    { label: 'Détail / Formule', align: 'left' },
    { label: 'Quantité', align: 'right' },
    { label: 'PU (€)', align: 'right' },
    { label: 'Montant (€)', align: 'right' },
    { label: 'Statut EA', align: 'center' },
    { label: 'Annotation', align: 'left' },
  ]);

  const firstRow = nextRow + 1;
  let rIdx = firstRow;
  rows.forEach((row, idx) => {
    const pu = row.posteEff?.pu ?? 0;
    const qte = Math.round(row.qEff * 1000) / 1000;
    const puR = Math.round(pu * 100) / 100;
    const mt = calcMt(qte, puR);
    const statText = row.porteeA
      ? `${row.porteeA}${row.deverrouille ? ' (déverrouillé)' : ' (clôturé)'}`
      : row.coche
      ? 'À porter à l’EA'
      : 'En attente';
    const formClean = (row.formuleTxt || '').replace(/\n/g, ' | ');
    const linesEst = Math.max(
      (row.posteEff?.desc || '').length / 32,
      formClean.length / 36,
      (row.libPrestation || '').length / 26
    );
    const exRow = ws.getRow(rIdx);
    exRow.height = Math.max(19, Math.ceil(linesEst) * 12.5);
    const bg = idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF';
    const vals: ExcelJS.CellValue[] = [
      row.posteId || 'NON ATTRIBUÉ',
      row.posteEff?.desc || '—',
      row.unite || '',
      row.libTroncon,
      row.libPrestation,
      formClean,
      qte,
      puR,
      { formula: `ROUND(G${rIdx}*H${rIdx},2)`, result: mt },
      statText,
      row.annotation || '',
    ];
    vals.forEach((v, cIdx) => {
      const cNum = cIdx + 1;
      const cell = exRow.getCell(cNum);
      cell.value = v;
      cell.border = CELL_BORDER;
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      let color = 'FF0F172A';
      let bold = cNum === 1 || cNum === 9;
      if (cNum === 10) {
        bold = true;
        color = row.porteeA ? 'FF047857' : row.coche ? 'FF0369A1' : 'FF64748B';
      } else if (cNum === 7 && qte < 0) {
        color = 'FFDC2626';
      }
      cell.font = { name: 'Arial', size: 9, bold, color: { argb: color } };
      cell.alignment = {
        horizontal: cNum === 1 || cNum === 3 || cNum === 10 ? 'center' : cNum >= 7 && cNum <= 9 ? 'right' : 'left',
        vertical: 'middle',
        wrapText: true,
      };
      if (cNum === 7) cell.numFmt = FMT_QTE;
      if (cNum === 8 || cNum === 9) cell.numFmt = FMT_EUR;
    });
    rIdx += 1;
  });

  const lastRow = rIdx - 1;
  const totalMt = rows.reduce((acc, r) => Math.round((acc + calcMt(r.qEff, r.posteEff?.pu ?? 0)) * 100) / 100, 0);
  const totRow = ws.getRow(rIdx);
  totRow.height = 22;
  ws.mergeCells(rIdx, 1, rIdx, 8);
  totRow.getCell(1).value = `TOTAL CARNET AFFICHÉ (${rows.length} ligne${rows.length > 1 ? 's' : ''})`;
  totRow.getCell(1).alignment = { horizontal: 'right', vertical: 'middle' };
  totRow.getCell(9).value = lastRow >= firstRow ? { formula: `SUM(I${firstRow}:I${lastRow})`, result: totalMt } : 0;
  totRow.getCell(9).numFmt = FMT_EUR;
  totRow.getCell(9).alignment = { horizontal: 'right', vertical: 'middle' };
  for (let c = 1; c <= 11; c++) {
    const cell = totRow.getCell(c);
    cell.border = TOT_BORDER;
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    cell.font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
  }
}

export interface EaSyntheseGroup {
  poste: PcPosteItem;
  qte: number;
  montant: number;
  lines: PcCarnetRow[];
}

function appendEaEnCoursSheets(
  wb: ExcelJS.Workbook,
  data: PcProjectV2,
  indice: string,
  groups: EaSyntheseGroup[],
  totalMt: number,
  opts?: { dateArrete?: string }
) {
  const ws = wb.addWorksheet(safeSheetName(`Synthèse_${indice}`));
  setupSheetPrint(ws, 'landscape');
  ws.columns = [
    { width: 13 },
    { width: 42 },
    { width: 8 },
    { width: 13 },
    { width: 15 },
    { width: 15 },
    { width: 16 },
    { width: 15 },
  ];
  const { nextRow } = addBannerBlock(
    ws,
    data,
    `ÉTAT D’AVANCEMENT EN COURS — ${indice}${opts?.dateArrete ? ` (${opts.dateArrete})` : ''}`,
    8
  );
  addTableHeaders(ws, nextRow, [
    { label: 'N° Poste', align: 'center' },
    { label: 'Description', align: 'left' },
    { label: 'Unité', align: 'center' },
    { label: 'PU (€)', align: 'right' },
    { label: 'Qté EA', align: 'right' },
    { label: 'Montant EA (€)', align: 'right' },
    { label: 'Q. Prévue', align: 'right' },
    { label: 'Budget (€)', align: 'right' },
  ]);

  const firstRow = nextRow + 1;
  let rIdx = firstRow;
  groups.forEach((g, idx) => {
    const row = ws.getRow(rIdx);
    row.height = Math.max(19, Math.ceil((g.poste.desc || '').length / 38) * 12.5);
    const bg = idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF';
    const pu = Math.round((g.poste.pu || 0) * 100) / 100;
    const qte = Math.round(g.qte * 1000) / 1000;
    const mt = Math.round(g.montant * 100) / 100;
    const qPrev = Math.round((g.poste.qte || 0) * 1000) / 1000;
    const mPrev = calcMt(qPrev, pu);
    const vals: ExcelJS.CellValue[] = [
      g.poste.id,
      g.poste.desc,
      g.poste.u,
      pu,
      qte,
      { formula: `ROUND(D${rIdx}*E${rIdx},2)`, result: mt },
      qPrev,
      { formula: `ROUND(D${rIdx}*G${rIdx},2)`, result: mPrev },
    ];
    vals.forEach((v, cIdx) => {
      const cNum = cIdx + 1;
      const cell = row.getCell(cNum);
      cell.value = v;
      cell.border = CELL_BORDER;
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      cell.font = { name: 'Arial', size: 9, bold: cNum === 1 || cNum === 6, color: { argb: 'FF0F172A' } };
      cell.alignment = {
        horizontal: cNum === 1 || cNum === 3 ? 'center' : cNum >= 4 ? 'right' : 'left',
        vertical: 'middle',
        wrapText: true,
      };
      if (cNum === 4 || cNum === 6 || cNum === 8) cell.numFmt = FMT_EUR;
      if (cNum === 5 || cNum === 7) cell.numFmt = FMT_QTE;
    });
    rIdx += 1;
  });

  const lastRow = rIdx - 1;
  const totRow = ws.getRow(rIdx);
  totRow.height = 22;
  ws.mergeCells(rIdx, 1, rIdx, 5);
  totRow.getCell(1).value = `TOTAL ${indice}`;
  totRow.getCell(1).alignment = { horizontal: 'right', vertical: 'middle' };
  totRow.getCell(6).value = lastRow >= firstRow ? { formula: `SUM(F${firstRow}:F${lastRow})`, result: Math.round(totalMt * 100) / 100 } : 0;
  totRow.getCell(6).numFmt = FMT_EUR;
  totRow.getCell(6).alignment = { horizontal: 'right', vertical: 'middle' };
  for (let c = 1; c <= 8; c++) {
    const cell = totRow.getCell(c);
    cell.border = TOT_BORDER;
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } };
    cell.font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
  }

  // Detail sheet
  const dWs = wb.addWorksheet(safeSheetName(`Détail_${indice}`));
  setupSheetPrint(dWs, 'landscape');
  dWs.columns = [
    { width: 13 },
    { width: 26 },
    { width: 38 },
    { width: 8 },
    { width: 14 },
    { width: 13 },
    { width: 16 },
  ];
  const { nextRow: dNext } = addBannerBlock(dWs, data, `DÉTAIL JUSTIFICATIF — ${indice}`, 7);
  addTableHeaders(dWs, dNext, [
    { label: 'N° Poste', align: 'center' },
    { label: 'Tronçon / Localisation', align: 'left' },
    { label: 'Prestation', align: 'left' },
    { label: 'Unité', align: 'center' },
    { label: 'Quantité', align: 'right' },
    { label: 'PU (€)', align: 'right' },
    { label: 'Montant (€)', align: 'right' },
  ]);

  const dFirst = dNext + 1;
  let dr = dFirst;
  let zebra = 0;
  groups.forEach((g) => {
    g.lines.forEach((l) => {
      const exRow = dWs.getRow(dr);
      exRow.height = Math.max(19, Math.ceil((l.libPrestation || '').length / 36) * 12.5);
      const bg = zebra % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF';
      const qte = Math.round(l.qEff * 1000) / 1000;
      const pu = Math.round((g.poste.pu || 0) * 100) / 100;
      const mt = calcMt(qte, pu);
      [
        g.poste.id,
        l.libTroncon,
        l.libPrestation,
        l.unite,
        qte,
        pu,
        { formula: `ROUND(E${dr}*F${dr},2)`, result: mt },
      ].forEach((v, cIdx) => {
        const cNum = cIdx + 1;
        const cell = exRow.getCell(cNum);
        cell.value = v;
        cell.border = CELL_BORDER;
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
        cell.font = { name: 'Arial', size: 9, bold: cNum === 1 || cNum === 7, color: { argb: 'FF0F172A' } };
        cell.alignment = {
          horizontal: cNum === 1 || cNum === 4 ? 'center' : cNum >= 5 ? 'right' : 'left',
          vertical: 'middle',
          wrapText: true,
        };
        if (cNum === 5) cell.numFmt = FMT_QTE;
        if (cNum === 6 || cNum === 7) cell.numFmt = FMT_EUR;
      });
      dr += 1;
      zebra += 1;
    });
  });

  const dLast = dr - 1;
  const dTot = dWs.getRow(dr);
  dTot.height = 22;
  dWs.mergeCells(dr, 1, dr, 6);
  dTot.getCell(1).value = `TOTAL DÉTAIL ${indice}`;
  dTot.getCell(1).alignment = { horizontal: 'right', vertical: 'middle' };
  dTot.getCell(7).value = dLast >= dFirst ? { formula: `SUM(G${dFirst}:G${dLast})`, result: Math.round(totalMt * 100) / 100 } : 0;
  dTot.getCell(7).numFmt = FMT_EUR;
  dTot.getCell(7).alignment = { horizontal: 'right', vertical: 'middle' };
  for (let c = 1; c <= 7; c++) {
    const cell = dTot.getCell(c);
    cell.border = TOT_BORDER;
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } };
    cell.font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
  }
}

function appendCumulSheet(
  wb: ExcelJS.Workbook,
  data: PcProjectV2,
  rows: PcCumulRow[],
  withJustif = true
) {
  const ws = wb.addWorksheet(safeSheetName('Cumul_Concordance'));
  setupSheetPrint(ws, 'landscape');
  const colCount = withJustif ? 15 : 14;
  const cols = [
    { width: 12 },
    { width: 36 },
    { width: 8 },
    { width: 12 },
    { width: 13 },
    { width: 15 },
    { width: 13 },
    { width: 13 },
    { width: 15 },
    { width: 13 },
    { width: 15 },
    { width: 13 },
    { width: 13 },
    { width: 15 },
  ];
  if (withJustif) cols.push({ width: 32 });
  ws.columns = cols;

  const { nextRow } = addBannerBlock(ws, data, 'CUMUL & CONCORDANCE BUDGÉTAIRE', colCount);
  const headers: Array<{ label: string; align: 'left' | 'center' | 'right' }> = [
    { label: 'N° Poste', align: 'center' },
    { label: 'Description', align: 'left' },
    { label: 'Unité', align: 'center' },
    { label: 'PU (€)', align: 'right' },
    { label: 'Q. Prév.', align: 'right' },
    { label: 'Budget (€)', align: 'right' },
    { label: 'Q. Avant EA', align: 'right' },
    { label: 'Q. EA en cours', align: 'right' },
    { label: 'Montant EA (€)', align: 'right' },
    { label: 'Q. Cumulée', align: 'right' },
    { label: 'Montant Réel (€)', align: 'right' },
    { label: 'Solde Qté', align: 'right' },
    { label: '% Utilisation', align: 'right' },
    { label: 'Écart (€)', align: 'right' },
  ];
  if (withJustif) headers.push({ label: 'Justification', align: 'left' });
  addTableHeaders(ws, nextRow, headers);

  const firstRow = nextRow + 1;
  let rIdx = firstRow;
  let tBudget = 0;
  let tEA = 0;
  let tReel = 0;

  rows.forEach((r, idx) => {
    tBudget = Math.round((tBudget + r.mBudget) * 100) / 100;
    tEA = Math.round((tEA + r.mEA) * 100) / 100;
    tReel = Math.round((tReel + r.mReel) * 100) / 100;
    const justif = (withJustif && data.justificationsCumul?.[r.p.id]) || '';
    const exRow = ws.getRow(rIdx);
    exRow.height = Math.max(
      19,
      Math.ceil((r.p.desc || '').length / 34) * 12.5,
      Math.ceil(justif.length / 30) * 12.5
    );
    const bg = idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF';
    const pu = Math.round(r.p.pu * 100) / 100;
    const qPrev = Math.round(r.p.qte * 1000) / 1000;
    const qAv = Math.round(r.qAvant * 1000) / 1000;
    const qEa = Math.round(r.qEA * 1000) / 1000;
    const vals: ExcelJS.CellValue[] = [
      r.p.id,
      r.p.desc,
      r.p.u,
      pu,
      qPrev,
      { formula: `ROUND(E${rIdx}*D${rIdx},2)`, result: Math.round(r.mBudget * 100) / 100 },
      qAv,
      qEa,
      { formula: `ROUND(H${rIdx}*D${rIdx},2)`, result: Math.round(r.mEA * 100) / 100 },
      { formula: `G${rIdx}+H${rIdx}`, result: Math.round(r.qCumul * 1000) / 1000 },
      { formula: `ROUND(J${rIdx}*D${rIdx},2)`, result: Math.round(r.mReel * 100) / 100 },
      { formula: `E${rIdx}-J${rIdx}`, result: Math.round(r.solde * 1000) / 1000 },
      { formula: `IF(F${rIdx}>0,K${rIdx}/F${rIdx},0)`, result: r.pct / 100 },
      { formula: `K${rIdx}-F${rIdx}`, result: Math.round(r.ecart * 100) / 100 },
    ];
    if (withJustif) vals.push(justif);

    vals.forEach((v, cIdx) => {
      const cNum = cIdx + 1;
      const cell = exRow.getCell(cNum);
      cell.value = v;
      cell.border = CELL_BORDER;
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      let color = 'FF0F172A';
      if (cNum === 12 && r.solde < 0) color = 'FFB45309';
      if (cNum === 13 && r.pct > 100) color = 'FFB45309';
      if (cNum === 14 && r.ecart > 0) color = 'FFDC2626';
      if (cNum === 14 && r.ecart < 0) color = 'FF047857';
      cell.font = { name: 'Arial', size: 9, bold: cNum === 1 || cNum === 11 || cNum === 14, color: { argb: color } };
      cell.alignment = {
        horizontal: cNum === 1 || cNum === 3 ? 'center' : cNum >= 4 && cNum <= 14 ? 'right' : 'left',
        vertical: 'middle',
        wrapText: true,
      };
      if (cNum === 4 || cNum === 6 || cNum === 9 || cNum === 11 || cNum === 14) cell.numFmt = FMT_EUR;
      else if (cNum === 5 || cNum === 7 || cNum === 8 || cNum === 10 || cNum === 12) cell.numFmt = FMT_QTE;
      else if (cNum === 13) cell.numFmt = FMT_PCT;
    });
    rIdx += 1;
  });

  const lastRow = rIdx - 1;
  const tEcart = Math.round((tReel - tBudget) * 100) / 100;
  const tPct = tBudget > 0 ? tReel / tBudget : 0;
  const totRow = ws.getRow(rIdx);
  totRow.height = 22;
  ws.mergeCells(rIdx, 1, rIdx, 5);
  totRow.getCell(1).value = `TOTAUX (${rows.length} poste${rows.length > 1 ? 's' : ''})`;
  totRow.getCell(1).alignment = { horizontal: 'right', vertical: 'middle' };
  totRow.getCell(6).value = lastRow >= firstRow ? { formula: `SUM(F${firstRow}:F${lastRow})`, result: tBudget } : 0;
  totRow.getCell(6).numFmt = FMT_EUR;
  totRow.getCell(6).alignment = { horizontal: 'right', vertical: 'middle' };
  totRow.getCell(9).value = lastRow >= firstRow ? { formula: `SUM(I${firstRow}:I${lastRow})`, result: tEA } : 0;
  totRow.getCell(9).numFmt = FMT_EUR;
  totRow.getCell(9).alignment = { horizontal: 'right', vertical: 'middle' };
  totRow.getCell(11).value = lastRow >= firstRow ? { formula: `SUM(K${firstRow}:K${lastRow})`, result: tReel } : 0;
  totRow.getCell(11).numFmt = FMT_EUR;
  totRow.getCell(11).alignment = { horizontal: 'right', vertical: 'middle' };
  totRow.getCell(13).value = lastRow >= firstRow ? { formula: `IF(F${rIdx}>0,K${rIdx}/F${rIdx},0)`, result: tPct } : 0;
  totRow.getCell(13).numFmt = FMT_PCT;
  totRow.getCell(13).alignment = { horizontal: 'right', vertical: 'middle' };
  totRow.getCell(14).value = lastRow >= firstRow ? { formula: `K${rIdx}-F${rIdx}`, result: tEcart } : 0;
  totRow.getCell(14).numFmt = FMT_EUR;
  totRow.getCell(14).alignment = { horizontal: 'right', vertical: 'middle' };

  for (let c = 1; c <= colCount; c++) {
    const cell = totRow.getCell(c);
    cell.border = TOT_BORDER;
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    cell.font = {
      name: 'Arial',
      size: 9.5,
      bold: true,
      color: {
        argb: c === 14 && tEcart > 0 ? 'FFDC2626' : c === 14 && tEcart < 0 ? 'FF047857' : 'FF0F172A',
      },
    };
  }
}

export function buildCarnetWorkbook(data: PcProjectV2, rows: PcCarnetRow[]): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ProjectController - B.O.C - INASEP';
  wb.created = new Date();
  appendCarnetSheet(wb, data, rows, 'Carnet_Mesurage', 'CARNET DE MESURAGE');
  return wb;
}

export async function buildCarnetExcelBuffer(
  data: PcProjectV2,
  rows: PcCarnetRow[]
): Promise<ArrayBuffer> {
  const wb = buildCarnetWorkbook(data, rows);
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

export async function exportCarnetExcel(data: PcProjectV2, rows: PcCarnetRow[]) {
  const wb = buildCarnetWorkbook(data, rows);
  await downloadWorkbook(wb, `${data.nomProjet || 'Chantier'}_Carnet_Mesurage.xlsx`);
}

export function buildEaEnCoursWorkbook(
  data: PcProjectV2,
  indice: string,
  groups: EaSyntheseGroup[],
  totalMt: number,
  opts?: { dateArrete?: string }
): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ProjectController - B.O.C - INASEP';
  wb.created = new Date();
  appendEaEnCoursSheets(wb, data, indice, groups, totalMt, opts);
  return wb;
}

export async function buildEaEnCoursExcelBuffer(
  data: PcProjectV2,
  indice: string,
  groups: EaSyntheseGroup[],
  totalMt: number,
  opts?: { dateArrete?: string }
): Promise<ArrayBuffer> {
  const wb = buildEaEnCoursWorkbook(data, indice, groups, totalMt, opts);
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

export async function exportEaEnCoursExcel(
  data: PcProjectV2,
  indice: string,
  groups: EaSyntheseGroup[],
  totalMt: number,
  opts?: { dateArrete?: string }
) {
  const wb = buildEaEnCoursWorkbook(data, indice, groups, totalMt, opts);
  await downloadWorkbook(wb, `${data.nomProjet || 'Chantier'}_${indice}.xlsx`);
}

export function buildGlobalBordereauWorkbook(data: PcProjectV2): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ProjectController - B.O.C - INASEP';
  wb.created = new Date();

  const all3P = data.marche3P || [];
  const allAv = data.avenants || [];
  const tot3P = Math.round(all3P.reduce((s, p) => s + calcMt(p.qte, p.pu), 0) * 100) / 100;
  const totAv = Math.round(allAv.reduce((s, p) => s + calcMt(p.qte, p.pu), 0) * 100) / 100;
  const totGlobal = Math.round((tot3P + totAv) * 100) / 100;
  const totValide = Math.round(
    (data.historiqueEA || []).reduce((s, e) => s + (Number(e.montant) || 0), 0) * 100
  ) / 100;
  const { tEA } = buildCumulConcordanceRows(data);
  const totCumul = Math.round((totValide + tEA) * 100) / 100;
  const soldeRestant = Math.round((totGlobal - totCumul) * 100) / 100;
  const pctAv = totGlobal > 0 ? totCumul / totGlobal : 0;

  // Feuille 1 : Synthèse & Infos Administratives
  const wsS = wb.addWorksheet(safeSheetName('Synthèse_Dossier'));
  setupSheetPrint(wsS, 'landscape');
  wsS.columns = [{ width: 28 }, { width: 28 }, { width: 28 }, { width: 28 }];
  const { nextRow: sNext } = addBannerBlock(wsS, data, 'SYNTHÈSE GLOBALE DU CHANTIER — PROJECT-CONTROLER', 4, {
    label: 'Budget révisé (MR) :',
    value: totGlobal,
    numFmt: FMT_EUR,
  });

  const kpiPairs: Array<[string, number, string, string, number, string]> = [
    [`Marché initial 3P (${all3P.length} postes)`, tot3P, FMT_EUR, `Avenants & PC (${allAv.length} postes)`, totAv, FMT_EUR],
    ['Budget révisé (MR)', totGlobal, FMT_EUR, `EA Validés (${(data.historiqueEA || []).length})`, totValide, FMT_EUR],
    ['EA en cours', tEA, FMT_EUR, 'Cumul exécuté', totCumul, FMT_EUR],
    ['Solde restant sur marché', soldeRestant, FMT_EUR, 'Avancement global', pctAv, FMT_PCT],
  ];
  kpiPairs.forEach(([l1, v1, f1, l2, v2, f2], idx) => {
    const r = sNext + idx;
    const row = wsS.getRow(r);
    row.height = 22;
    row.getCell(1).value = l1;
    row.getCell(1).font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF334155' } };
    row.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
    row.getCell(1).border = CELL_BORDER;
    row.getCell(2).value = v1;
    row.getCell(2).numFmt = f1;
    row.getCell(2).font = { name: 'Arial', size: 10, bold: true, color: { argb: v1 < 0 ? 'FFDC2626' : 'FF0B4499' } };
    row.getCell(2).alignment = { horizontal: 'right', vertical: 'middle' };
    row.getCell(2).border = CELL_BORDER;

    row.getCell(3).value = l2;
    row.getCell(3).font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF334155' } };
    row.getCell(3).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
    row.getCell(3).border = CELL_BORDER;
    row.getCell(4).value = v2;
    row.getCell(4).numFmt = f2;
    row.getCell(4).font = { name: 'Arial', size: 10, bold: true, color: { argb: v2 < 0 ? 'FFDC2626' : 'FF0F172A' } };
    row.getCell(4).alignment = { horizontal: 'right', vertical: 'middle' };
    row.getCell(4).border = CELL_BORDER;
  });

  // Feuille 2 : Bordereau Marché Initial 3P
  const appendBordereauSheet = (
    items: PcPosteItem[],
    sheetTitle: string,
    bannerTitle: string,
    withTypeCol: boolean,
    totLabel: string,
    totExpected: number
  ) => {
    const ws = wb.addWorksheet(safeSheetName(sheetTitle));
    setupSheetPrint(ws, 'landscape');
    ws.columns = withTypeCol
      ? [
          { width: 18 },
          { width: 12 },
          { width: 16 },
          { width: 68 },
          { width: 8 },
          { width: 13 },
          { width: 13 },
          { width: 16 },
        ]
      : [
          { width: 12 },
          { width: 18 },
          { width: 72 },
          { width: 8 },
          { width: 13 },
          { width: 13 },
          { width: 16 },
        ];
    const colCount = withTypeCol ? 8 : 7;
    const { nextRow } = addBannerBlock(ws, data, bannerTitle, colCount);
    const cols: Array<{ label: string; align?: 'left' | 'center' | 'right' }> = withTypeCol
      ? [
          { label: 'Type', align: 'center' },
          { label: 'Poste', align: 'center' },
          { label: 'Réf. CCT', align: 'left' },
          { label: 'Description', align: 'left' },
          { label: 'Unité', align: 'center' },
          { label: 'Qté Prév.', align: 'right' },
          { label: 'PU (€)', align: 'right' },
          { label: 'Montant (€)', align: 'right' },
        ]
      : [
          { label: 'Poste', align: 'center' },
          { label: 'Réf. CCT', align: 'left' },
          { label: 'Description', align: 'left' },
          { label: 'Unité', align: 'center' },
          { label: 'Qté Prév.', align: 'right' },
          { label: 'PU (€)', align: 'right' },
          { label: 'Montant (€)', align: 'right' },
        ];
    addTableHeaders(ws, nextRow, cols);

    const firstRow = nextRow + 1;
    let rIdx = firstRow;
    items.forEach((p, idx) => {
      const qte = Math.round((Number(p.qte) || 0) * 1000) / 1000;
      const pu = Math.round((Number(p.pu) || 0) * 100) / 100;
      const mt = calcMt(qte, pu);
      const row = ws.getRow(rIdx);
      row.height = Math.max(19, Math.ceil((p.desc || '').length / 64) * 12.5);
      const bg = idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF';
      const colQ = withTypeCol ? 'F' : 'E';
      const colPu = withTypeCol ? 'G' : 'F';
      const vals: ExcelJS.CellValue[] = withTypeCol
        ? [
            p.type || 'AV',
            p.id,
            p.ref || p.code || '',
            p.desc || '',
            p.u || '',
            qte,
            pu,
            { formula: `ROUND(${colQ}${rIdx}*${colPu}${rIdx},2)`, result: mt },
          ]
        : [
            p.id,
            p.ref || p.code || '',
            p.desc || '',
            p.u || '',
            qte,
            pu,
            { formula: `ROUND(${colQ}${rIdx}*${colPu}${rIdx},2)`, result: mt },
          ];

      vals.forEach((v, cIdx) => {
        const cNum = cIdx + 1;
        const cell = row.getCell(cNum);
        cell.value = v;
        cell.border = CELL_BORDER;
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
        const qIdx = withTypeCol ? 6 : 5;
        const puIdx = withTypeCol ? 7 : 6;
        const mtIdx = withTypeCol ? 8 : 7;
        const posteIdx = withTypeCol ? 2 : 1;
        const uIdx = withTypeCol ? 5 : 4;
        cell.font = {
          name: 'Arial',
          size: 9,
          bold: cNum === posteIdx || cNum === mtIdx,
          color: { argb: 'FF0F172A' },
        };
        cell.alignment = {
          horizontal:
            cNum === posteIdx || cNum === uIdx || (withTypeCol && cNum === 1)
              ? 'center'
              : cNum >= qIdx && cNum <= mtIdx
              ? 'right'
              : 'left',
          vertical: 'middle',
          wrapText: true,
        };
        if (cNum === qIdx) cell.numFmt = FMT_QTE;
        if (cNum === puIdx || cNum === mtIdx) cell.numFmt = FMT_EUR;
      });
      rIdx += 1;

      const remText = (p.remarques || '').trim();
      if (remText) {
        const remFull = `Remarque MR : ${remText}`;
        const remRow = ws.getRow(rIdx);
        ws.mergeCells(rIdx, 1, rIdx, colCount);
        const lineChunks = remFull.split('\n');
        const wrappedLines = lineChunks.reduce(
          (acc, ln) => acc + Math.max(1, Math.ceil(ln.length / 135)),
          0
        );
        remRow.height = Math.max(18, wrappedLines * 13.5 + 4);
        remRow.getCell(1).value = remFull;
        remRow.getCell(1).font = {
          name: 'Arial',
          size: 8.5,
          italic: true,
          color: { argb: 'FF78350F' },
        };
        remRow.getCell(1).alignment = {
          horizontal: 'left',
          vertical: 'middle',
          wrapText: true,
        };
        for (let c = 1; c <= colCount; c++) {
          const rCell = remRow.getCell(c);
          rCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFBEB' } };
          rCell.border = CELL_BORDER;
        }
        rIdx += 1;
      }
    });

    const lastRow = rIdx - 1;
    const mtIdx = withTypeCol ? 8 : 7;
    const mtColLetter = withTypeCol ? 'H' : 'G';
    const totRow = ws.getRow(rIdx);
    totRow.height = 22;
    ws.mergeCells(rIdx, 1, rIdx, mtIdx - 1);
    totRow.getCell(1).value = totLabel;
    totRow.getCell(1).alignment = { horizontal: 'right', vertical: 'middle' };
    totRow.getCell(mtIdx).value =
      lastRow >= firstRow
        ? { formula: `SUM(${mtColLetter}${firstRow}:${mtColLetter}${lastRow})`, result: totExpected }
        : 0;
    totRow.getCell(mtIdx).numFmt = FMT_EUR;
    totRow.getCell(mtIdx).alignment = { horizontal: 'right', vertical: 'middle' };
    for (let c = 1; c <= colCount; c++) {
      const cell = totRow.getCell(c);
      cell.border = TOT_BORDER;
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
      cell.font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
    }
  };

  appendBordereauSheet(
    all3P,
    'Bordereau_3P',
    `BORDEREAU DU MARCHÉ INITIAL 3P (${all3P.length} postes)`,
    false,
    'TOTAL MARCHÉ INITIAL 3P (HTVA)',
    tot3P
  );
  appendBordereauSheet(
    allAv,
    'Avenants_PC',
    `AVENANTS & PRIX CONVENUS (${allAv.length} postes)`,
    true,
    'TOTAL AVENANTS & PRIX CONVENUS (HTVA)',
    totAv
  );

  return wb;
}

export async function buildGlobalBordereauExcelBuffer(data: PcProjectV2): Promise<ArrayBuffer> {
  const wb = buildGlobalBordereauWorkbook(data);
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

export async function exportGlobalBordereauExcel(data: PcProjectV2) {
  const wb = buildGlobalBordereauWorkbook(data);
  await downloadWorkbook(wb, `${data.nomProjet || 'Chantier'}_Global_Bordereau.xlsx`);
}

export async function exportDossierCompletExcel(
  data: PcProjectV2,
  indice: string,
  groups: EaSyntheseGroup[],
  totalMt: number,
  carnetRows: PcCarnetRow[],
  opts?: { dateArrete?: string }
) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ProjectController - B.O.C - INASEP';
  wb.created = new Date();
  appendEaEnCoursSheets(wb, data, indice, groups, totalMt, opts);
  appendCarnetSheet(wb, data, carnetRows, `Carnet_${indice}`, `EXTRAIT CARNET DE MESURAGE — ${indice}`);
  const { rows } = buildCumulConcordanceRows(data);
  appendCumulSheet(
    wb,
    data,
    rows,
    Object.values(data.justificationsCumul || {}).some((v) => Boolean(String(v || '').trim()))
  );
  await downloadWorkbook(wb, `${data.nomProjet || 'Chantier'}_Dossier_Complet_${indice}.xlsx`);
}

export function buildEaValidesWorkbook(data: PcProjectV2): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ProjectController - B.O.C - INASEP';
  wb.created = new Date();
  const allPostes = getAllPostes(data);
  const budgetGlobal = Math.round(allPostes.reduce((s, p) => s + calcMt(p.qte, p.pu), 0) * 100) / 100;

  const ws = wb.addWorksheet(safeSheetName('EA_Validés'));
  setupSheetPrint(ws, 'landscape');
  ws.columns = [
    { width: 14 },
    { width: 16 },
    { width: 18 },
    { width: 18 },
    { width: 14 },
    { width: 18 },
    { width: 32 },
  ];
  const { nextRow, extraValueCellRef } = addBannerBlock(
    ws,
    data,
    'HISTORIQUE DES ÉTATS D’AVANCEMENT VALIDÉS',
    7,
    { label: 'Budget global marché :', value: budgetGlobal, numFmt: FMT_EUR }
  );
  addTableHeaders(ws, nextRow, [
    { label: 'N° EA', align: 'center' },
    { label: 'Date clôture', align: 'center' },
    { label: 'Montant EA (€)', align: 'right' },
    { label: 'Cumulé (€)', align: 'right' },
    { label: '% Budget', align: 'right' },
    { label: 'Solde marché (€)', align: 'right' },
    { label: 'Remarque / Période', align: 'left' },
  ]);

  const firstRow = nextRow + 1;
  let rIdx = firstRow;
  let cumul = 0;
  const refCell = extraValueCellRef || '$F$5';

  (data.historiqueEA || []).forEach((ea, idx) => {
    const mt = Math.round((ea.montant || 0) * 100) / 100;
    cumul = Math.round((cumul + mt) * 100) / 100;
    const pct = budgetGlobal > 0 ? cumul / budgetGlobal : 0;
    const solde = Math.round((budgetGlobal - cumul) * 100) / 100;
    const row = ws.getRow(rIdx);
    row.height = Math.max(20, Math.ceil((ea.remarque || '').length / 30) * 12.5);
    const bg = idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF';
    [
      ea.indice,
      ea.date,
      mt,
      idx === 0 ? { formula: `C${rIdx}`, result: cumul } : { formula: `D${rIdx - 1}+C${rIdx}`, result: cumul },
      { formula: `IF(${refCell}>0,D${rIdx}/${refCell},0)`, result: pct },
      { formula: `${refCell}-D${rIdx}`, result: solde },
      ea.remarque || '',
    ].forEach((v, cIdx) => {
      const cNum = cIdx + 1;
      const cell = row.getCell(cNum);
      cell.value = v;
      cell.border = CELL_BORDER;
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      cell.font = {
        name: 'Arial',
        size: 9,
        bold: cNum === 1 || cNum === 3 || cNum === 4,
        color: { argb: cNum === 6 && solde < 0 ? 'FFDC2626' : 'FF0F172A' },
      };
      cell.alignment = {
        horizontal: cNum <= 2 ? 'center' : cNum === 7 ? 'left' : 'right',
        vertical: 'middle',
        wrapText: true,
      };
      if (cNum === 3 || cNum === 4 || cNum === 6) cell.numFmt = FMT_EUR;
      if (cNum === 5) cell.numFmt = FMT_PCT;
    });
    rIdx += 1;
  });

  const lastRow = rIdx - 1;
  const totRow = ws.getRow(rIdx);
  totRow.height = 22;
  ws.mergeCells(rIdx, 1, rIdx, 2);
  totRow.getCell(1).value = 'TOTAL VALIDÉ';
  totRow.getCell(1).alignment = { horizontal: 'right', vertical: 'middle' };
  totRow.getCell(3).value = lastRow >= firstRow ? { formula: `SUM(C${firstRow}:C${lastRow})`, result: cumul } : 0;
  totRow.getCell(3).numFmt = FMT_EUR;
  totRow.getCell(4).value = lastRow >= firstRow ? { formula: `D${lastRow}`, result: cumul } : 0;
  totRow.getCell(4).numFmt = FMT_EUR;
  totRow.getCell(5).value = lastRow >= firstRow ? { formula: `IF(${refCell}>0,D${rIdx}/${refCell},0)`, result: budgetGlobal > 0 ? cumul / budgetGlobal : 0 } : 0;
  totRow.getCell(5).numFmt = FMT_PCT;
  totRow.getCell(6).value = lastRow >= firstRow ? { formula: `${refCell}-D${rIdx}`, result: Math.round((budgetGlobal - cumul) * 100) / 100 } : budgetGlobal;
  totRow.getCell(6).numFmt = FMT_EUR;
  for (let c = 1; c <= 7; c++) {
    const cell = totRow.getCell(c);
    cell.border = TOT_BORDER;
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    cell.font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
  }

  // Detail postes EA validés
  const dWs = wb.addWorksheet(safeSheetName('Détail_Postes_EA'));
  setupSheetPrint(dWs, 'landscape');
  dWs.columns = [
    { width: 11 },
    { width: 14 },
    { width: 13 },
    { width: 38 },
    { width: 8 },
    { width: 15 },
    { width: 14 },
    { width: 13 },
    { width: 16 },
  ];
  const { nextRow: dNext } = addBannerBlock(dWs, data, 'DÉTAIL DES POSTES PAR ÉTAT D’AVANCEMENT VALIDÉ', 9);
  addTableHeaders(dWs, dNext, [
    { label: 'N° EA', align: 'center' },
    { label: 'Date clôture', align: 'center' },
    { label: 'N° Poste', align: 'center' },
    { label: 'Description', align: 'left' },
    { label: 'Unité', align: 'center' },
    { label: 'Qté retenue', align: 'right' },
    { label: 'Qté origine', align: 'right' },
    { label: 'PU (€)', align: 'right' },
    { label: 'Montant (€)', align: 'right' },
  ]);

  const dFirst = dNext + 1;
  let dr = dFirst;
  let zebra = 0;
  let totalDet = 0;
  (data.historiqueEA || []).forEach((ea) => {
    [...(ea.detailParPoste || [])]
      .sort((a, b) => a.posteId.localeCompare(b.posteId, 'fr', { numeric: true, sensitivity: 'base' }))
      .forEach((dp) => {
        const poste = allPostes.find((p) => p.id === dp.posteId);
        const qte = Math.round((dp.qte || 0) * 1000) / 1000;
        const qOrig = dp.qteOrigine === undefined ? '' : Math.round(dp.qteOrigine * 1000) / 1000;
        const pu = Math.round((poste?.pu || dp.pu || 0) * 100) / 100;
        const mt = Math.round((dp.montant || 0) * 100) / 100;
        totalDet = Math.round((totalDet + mt) * 100) / 100;
        const row = dWs.getRow(dr);
        row.height = Math.max(19, Math.ceil((poste?.desc || dp.posteLabel || '').length / 36) * 12.5);
        const bg = zebra % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF';
        [ea.indice, ea.date, dp.posteId, poste?.desc || dp.posteLabel || '—', poste?.u || '', qte, qOrig, pu, mt].forEach((v, cIdx) => {
          const cNum = cIdx + 1;
          const cell = row.getCell(cNum);
          cell.value = v;
          cell.border = CELL_BORDER;
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
          cell.font = { name: 'Arial', size: 9, bold: cNum === 1 || cNum === 3 || cNum === 9, color: { argb: 'FF0F172A' } };
          cell.alignment = {
            horizontal: cNum <= 3 || cNum === 5 ? 'center' : cNum >= 6 ? 'right' : 'left',
            vertical: 'middle',
            wrapText: true,
          };
          if (cNum === 6 || cNum === 7) cell.numFmt = FMT_QTE;
          if (cNum === 8 || cNum === 9) cell.numFmt = FMT_EUR;
        });
        dr += 1;
        zebra += 1;
      });
  });

  const dLast = dr - 1;
  const dTot = dWs.getRow(dr);
  dTot.height = 22;
  dWs.mergeCells(dr, 1, dr, 8);
  dTot.getCell(1).value = 'TOTAL DÉTAIL DES POSTES VALIDÉS';
  dTot.getCell(1).alignment = { horizontal: 'right', vertical: 'middle' };
  dTot.getCell(9).value = dLast >= dFirst ? { formula: `SUM(I${dFirst}:I${dLast})`, result: totalDet } : 0;
  dTot.getCell(9).numFmt = FMT_EUR;
  for (let c = 1; c <= 9; c++) {
    const cell = dTot.getCell(c);
    cell.border = TOT_BORDER;
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    cell.font = { name: 'Arial', size: 9.5, bold: true, color: { argb: 'FF0F172A' } };
  }

  return wb;
}

export async function buildEaValidesExcelBuffer(data: PcProjectV2): Promise<ArrayBuffer> {
  const wb = buildEaValidesWorkbook(data);
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

export async function exportEaValidesExcel(data: PcProjectV2) {
  const wb = buildEaValidesWorkbook(data);
  await downloadWorkbook(wb, `${data.nomProjet || 'Chantier'}_EA_Valides.xlsx`);
}

export function buildCumulConcordanceWorkbook(
  data: PcProjectV2,
  rows: PcCumulRow[],
  withJustif = true
): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ProjectController - B.O.C - INASEP';
  wb.created = new Date();
  appendCumulSheet(wb, data, rows, withJustif);
  return wb;
}

export async function buildCumulConcordanceExcelBuffer(
  data: PcProjectV2,
  rows: PcCumulRow[],
  withJustif = true
): Promise<ArrayBuffer> {
  const wb = buildCumulConcordanceWorkbook(data, rows, withJustif);
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

export async function exportCumulConcordanceExcel(
  data: PcProjectV2,
  rows: PcCumulRow[],
  withJustif = true
) {
  const wb = buildCumulConcordanceWorkbook(data, rows, withJustif);
  await downloadWorkbook(wb, `${data.nomProjet || 'Chantier'}_Cumul_Concordance.xlsx`);
}

export function buildEncodageTronconsWorkbook(data: PcProjectV2): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ProjectController - B.O.C - INASEP';
  wb.created = new Date();
  const ws = wb.addWorksheet(safeSheetName('Encodage_Tronçons'));
  setupSheetPrint(ws, 'landscape');
  ws.columns = [
    { width: 9 },
    { width: 11 },
    { width: 11 },
    { width: 10 },
    { width: 9 },
    { width: 9 },
    { width: 9 },
    { width: 9 },
    { width: 13 },
    { width: 11 },
    { width: 18 },
    { width: 11 },
    { width: 12 },
    { width: 12 },
    { width: 12 },
    { width: 12 },
    { width: 12 },
    { width: 12 },
    { width: 8 },
  ];
  const troncons = data.tronconsEgout || [];
  const totalLong = troncons.reduce((s, t) => s + (Number(t.long) || 0), 0);
  const { nextRow } = addBannerBlock(ws, data, 'ENCODAGE DES TRONÇONS D’ÉGOUTTAGE', 19, {
    label: 'Longueur totale :',
    value: `${totalLong.toFixed(2)} m (${troncons.length} tr.)`,
  });
  addTableHeaders(ws, nextRow, [
    { label: 'Réf.', align: 'center' },
    { label: 'De', align: 'center' },
    { label: 'À', align: 'center' },
    { label: 'Long. (m)', align: 'right' },
    { label: 'P. amo (m)', align: 'right' },
    { label: 'P. ava (m)', align: 'right' },
    { label: 'Hm (m)', align: 'right' },
    { label: 'Lt (m)', align: 'right' },
    { label: 'Ø DN / Nature', align: 'center' },
    { label: 'Milieu', align: 'center' },
    { label: 'Remblai / D9000', align: 'center' },
    { label: 'Long. pose (m)', align: 'right' },
    { label: 'V. fouille (m³)', align: 'right' },
    { label: 'V. remblai (m³)', align: 'right' },
    { label: 'V. excéd. (m³)', align: 'right' },
    { label: 'V. enrob. (m³)', align: 'right' },
    { label: 'Fond. lit (m³)', align: 'right' },
    { label: 'Voirie / Démol.', align: 'center' },
    { label: 'Fait', align: 'center' },
  ]);

  const firstRow = nextRow + 1;
  let rIdx = firstRow;
  let sLong = 0;
  let sPose = 0;
  let sFouille = 0;
  let sRemblai = 0;
  let sExced = 0;
  let sEnrob = 0;
  let sFond = 0;

  troncons.forEach((t, idx) => {
    const m = calcTronconMetrics(t);
    const lt = getLtEffective(t);
    const vCount = Object.keys(data.configVoirie?.parTroncon?.[t.ref] || {}).length;
    const dCount = Object.keys(data.configDemolition?.parTroncon?.[t.ref] || {}).length;
    const longV = Number(t.long) || 0;
    const poseV = Math.round(m.longPose * 1000) / 1000;
    const fouilleV = Math.round(m.v_fouille * 1000) / 1000;
    const remblaiV = Math.round(m.v_remblai * 1000) / 1000;
    const excedV = Math.round(m.v_exced * 1000) / 1000;
    const enrobV = Math.round(m.v_enrob_rect * 1000) / 1000;
    const fondV = Math.round(m.v_fond * 1000) / 1000;

    sLong = Math.round((sLong + longV) * 1000) / 1000;
    sPose = Math.round((sPose + poseV) * 1000) / 1000;
    sFouille = Math.round((sFouille + fouilleV) * 1000) / 1000;
    sRemblai = Math.round((sRemblai + remblaiV) * 1000) / 1000;
    sExced = Math.round((sExced + excedV) * 1000) / 1000;
    sEnrob = Math.round((sEnrob + enrobV) * 1000) / 1000;
    sFond = Math.round((sFond + fondV) * 1000) / 1000;

    const row = ws.getRow(rIdx);
    row.height = 19;
    const bg = idx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF';
    [
      t.ref,
      t.de || '',
      t.a || '',
      longV,
      Number(t.p_amo) || 0,
      Number(t.p_ava) || 0,
      Math.round(m.Hm * 1000) / 1000,
      Math.round(lt.v * 1000) / 1000,
      `${t.natureTuyau || 'BA'} Ø${t.dn || 300}`,
      `${t.milieu || 'TN'}${t.avecEnrobage ? ' · Enrob.' : ''}`,
      t.d9000Type ? `${t.remblaiType || ''} (${t.d9000Type})` : t.remblaiType || 'TN',
      poseV,
      fouilleV,
      remblaiV,
      excedV,
      enrobV,
      fondV,
      `V:${vCount} / D:${dCount}`,
      t.fait !== false ? 'Oui' : 'Non',
    ].forEach((v, cIdx) => {
      const cNum = cIdx + 1;
      const cell = row.getCell(cNum);
      cell.value = v;
      cell.border = CELL_BORDER;
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      cell.font = {
        name: 'Arial',
        size: 8.5,
        bold: cNum === 1 || cNum === 13 || cNum === 15,
        color: { argb: cNum === 15 ? 'FFB45309' : 'FF0F172A' },
      };
      cell.alignment = {
        horizontal:
          (cNum >= 4 && cNum <= 8) || (cNum >= 12 && cNum <= 17) ? 'right' : 'center',
        vertical: 'middle',
        wrapText: true,
      };
      if (typeof v === 'number' && cNum >= 4) cell.numFmt = FMT_QTE;
    });
    rIdx += 1;
  });

  const lastRow = rIdx - 1;
  const totRow = ws.getRow(rIdx);
  totRow.height = 22;
  ws.mergeCells(rIdx, 1, rIdx, 3);
  totRow.getCell(1).value = `TOTAUX (${troncons.length} tronçon${troncons.length > 1 ? 's' : ''})`;
  totRow.getCell(1).alignment = { horizontal: 'right', vertical: 'middle' };
  const sumCols: Array<[number, string, number]> = [
    [4, 'D', sLong],
    [12, 'L', sPose],
    [13, 'M', sFouille],
    [14, 'N', sRemblai],
    [15, 'O', sExced],
    [16, 'P', sEnrob],
    [17, 'Q', sFond],
  ];
  sumCols.forEach(([colIdx, letter, val]) => {
    const cell = totRow.getCell(colIdx);
    cell.value = lastRow >= firstRow ? { formula: `SUM(${letter}${firstRow}:${letter}${lastRow})`, result: val } : 0;
    cell.numFmt = FMT_QTE;
    cell.alignment = { horizontal: 'right', vertical: 'middle' };
  });
  for (let c = 1; c <= 19; c++) {
    const cell = totRow.getCell(c);
    cell.border = TOT_BORDER;
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
    cell.font = {
      name: 'Arial',
      size: 9,
      bold: true,
      color: { argb: c === 15 ? 'FFB45309' : 'FF0F172A' },
    };
  }

  return wb;
}

export async function buildEncodageTronconsExcelBuffer(data: PcProjectV2): Promise<ArrayBuffer> {
  const wb = buildEncodageTronconsWorkbook(data);
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

export async function exportEncodageTronconsExcel(data: PcProjectV2) {
  const wb = buildEncodageTronconsWorkbook(data);
  await downloadWorkbook(wb, `${data.nomProjet || 'Chantier'}_Encodage_Troncons.xlsx`);
}

export async function buildFeuilleDelaisWorkbook(data: PcProjectV2): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ProjectController - B.O.C - INASEP';
  wb.created = new Date();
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
  const thinBlack: Partial<ExcelJS.Border> = { style: 'thin', color: { argb: 'FF000000' } };
  const boxBorder: Partial<ExcelJS.Borders> = { top: thinBlack, left: thinBlack, bottom: thinBlack, right: thinBlack };

  const ws = wb.addWorksheet('Feuille_Delais_INASEP', {
    views: [{ showGridLines: false }],
    pageSetup: {
      paperSize: 9,
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.35, right: 0.35, top: 0.4, bottom: 0.55, header: 0.2, footer: 0.25 },
    },
    headerFooter: {
      oddFooter: '&L© ProjectController - F.Pirquin - INASEP&RPage &P sur &N',
    },
  });

  ws.columns = [
    { width: 15 },
    { width: 6.5 },
    { width: 5.5 },
    { width: 6.5 },
    { width: 6.5 },
    { width: 6.5 },
    { width: 25 },
    { width: 6.5 },
    { width: 7 },
    { width: 8 },
    { width: 21 },
  ];

  try {
    const resp = await fetch(`${import.meta.env.BASE_URL}assets/inasep-logo.png`);
    if (resp.ok) {
      const ab = await resp.arrayBuffer();
      const imgId = wb.addImage({ buffer: ab, extension: 'png' });
      ws.addImage(imgId, { tl: { col: 8.55, row: 0.1 }, ext: { width: 132, height: 50 } });
    }
  } catch {
    // ignore logo fetch failure
  }

  [
    ['Maître d’ouvrage :', info.mo || 'I.N.A.S.E.P.'],
    ['Auteur de projet :', info.auteur || 'I.N.A.S.E.P.'],
    ['Travaux de :', info.intitule || data.nomProjet || ''],
    ['Entrepreneur :', info.entrepreneur || ''],
    ['N° de marché :', info.marche || ''],
    ['Lieu des travaux :', info.lieu || ''],
  ].forEach(([lbl, val], idx) => {
    const r = idx + 1;
    const row = ws.getRow(r);
    row.height = 15.5;
    ws.mergeCells(r, 1, r, 2);
    ws.mergeCells(r, 3, r, 7);
    const c1 = row.getCell(1);
    c1.value = lbl;
    c1.font = { name: 'Arial', size: 9, bold: false, color: { argb: 'FF000000' } };
    c1.alignment = { vertical: 'middle', horizontal: 'left' };
    const c3 = row.getCell(3);
    c3.value = val;
    c3.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF000000' } };
    c3.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
  });

  ws.mergeCells('H4:K4');
  ws.getCell('H4').value = 'Intercommunale Namuroise de Services Publics';
  ws.getCell('H4').font = { name: 'Arial', size: 8.5, bold: true, color: { argb: 'FF0B4499' } };
  ws.getCell('H4').alignment = { horizontal: 'right', vertical: 'middle' };
  ws.mergeCells('H5:K5');
  ws.getCell('H5').value = 'S.C.R.L – Association de Communes | Rue des Viaux 1b | 5100 Naninne';
  ws.getCell('H5').font = { name: 'Arial', size: 6.5, color: { argb: 'FF0B4499' } };
  ws.getCell('H5').alignment = { horizontal: 'right', vertical: 'middle' };
  ws.mergeCells('H6:K6');
  ws.getCell('H6').value = 'Tél. : 081 40 75 11 | Fax : 081 40 75 75 | www.inasep.be';
  ws.getCell('H6').font = { name: 'Arial', size: 6.5, color: { argb: 'FF0B4499' } };
  ws.getCell('H6').alignment = { horizontal: 'right', vertical: 'middle' };
  for (let c = 1; c <= 11; c++) ws.getRow(6).getCell(c).border = { bottom: thinBlack };

  let rCur = 8;
  ws.mergeCells(rCur, 1, rCur, 11);
  ws.getCell(rCur, 1).value = 'CALCUL DU DÉLAI D’EXÉCUTION';
  ws.getCell(rCur, 1).font = { name: 'Verdana', size: 13, bold: true, color: { argb: 'FF000000' } };
  ws.getCell(rCur, 1).alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(rCur).height = 22;
  rCur += 2;

  const addInfoLine = (lbl: string, val: string | number, bold = false, numFmt?: string) => {
    const r = rCur;
    const row = ws.getRow(r);
    row.height = 14.5;
    ws.mergeCells(r, 1, r, 3);
    ws.mergeCells(r, 4, r, 11);
    row.getCell(1).value = lbl;
    row.getCell(1).font = { name: 'Arial', size: 9, color: { argb: 'FF000000' } };
    row.getCell(1).alignment = { horizontal: 'right', vertical: 'middle' };
    row.getCell(4).value = val;
    row.getCell(4).font = { name: 'Arial', size: 9, bold, color: { argb: 'FF000000' } };
    row.getCell(4).alignment = { horizontal: 'left', vertical: 'middle' };
    if (numFmt) row.getCell(4).numFmt = numFmt;
    rCur += 1;
  };

  addInfoLine('Délai d’exécution :', base, false, unite === 'JC' ? '0" JC"' : '0" JO"');
  const prol = { JO: 0, JC: 0 };
  (dl.delaisCompl || []).forEach((c) => {
    prol[c.unite === 'JC' ? 'JC' : 'JO'] += Number(c.duree ?? c.valeur) || 0;
  });
  let showedProl = false;
  if (prol.JO > 0) {
    addInfoLine('Prolongation(s) :', prol.JO, true, '+0" JO"');
    showedProl = true;
  }
  if (prol.JC > 0) {
    addInfoLine(showedProl ? '' : 'Prolongation(s) :', prol.JC, true, '+0" JC"');
  }
  addInfoLine('Ordre de commencement :', fmtFrDate(os));

  const arrets = dl.arrets || [];
  if (arrets.length > 0) {
    arrets.forEach((a, i) => addInfoLine(i === 0 ? 'Suspension délai :' : '', `${i + 1}) ${fmtFrDate(a.dateDebut)}`));
    arrets.forEach((a, i) => addInfoLine(i === 0 ? 'Reprise délai :' : '', `${i + 1}) ${fmtFrDate(a.dateReprise || '')}`));
  }
  rCur += 1;

  const hTop = rCur;
  const hSub = rCur + 1;
  ws.getRow(hTop).height = 76;
  ws.getRow(hSub).height = 16;
  ws.mergeCells(hTop, 1, hSub, 1);
  ws.mergeCells(hTop, 2, hSub, 2);
  ws.mergeCells(hTop, 3, hSub, 3);
  ws.mergeCells(hTop, 4, hSub, 4);
  ws.mergeCells(hTop, 5, hSub, 5);
  ws.mergeCells(hTop, 6, hSub, 6);
  ws.mergeCells(hTop, 7, hTop, 8);
  ws.mergeCells(hTop, 9, hSub, 9);
  ws.mergeCells(hTop, 10, hSub, 10);
  ws.mergeCells(hTop, 11, hSub, 11);

  [
    { col: 1, row: hTop, text: 'MOIS\nANNÉE', rot: false },
    { col: 2, row: hTop, text: 'NOMBRE DE\nJOURS CALENDRIER', rot: true },
    { col: 3, row: hTop, text: 'NOMBRE DE\nSAMEDI', rot: true },
    { col: 4, row: hTop, text: 'NOMBRE DE\nDIMANCHE', rot: true },
    { col: 5, row: hTop, text: 'NOMBRE DE\nJOURS FÉRIÉS', rot: true },
    { col: 6, row: hTop, text: 'NOMBRE DE JOURS\nVACANCES ANNUELLES', rot: true },
    { col: 7, row: hTop, text: 'NOMBRE DE JOURS D’INTEMPÉRIES', rot: false },
    { col: 7, row: hSub, text: 'DÉTAIL', rot: false },
    { col: 8, row: hSub, text: 'TOTAL', rot: false },
    { col: 9, row: hTop, text: 'NOMBRE TOTAL\nJ. À DÉDUIRE', rot: true },
    { col: 10, row: hTop, text: 'NOMBRE TOTAL\nJ. EMPLOYÉS', rot: true },
    { col: 11, row: hTop, text: 'SUSPENSIONS\nREPRISES\nOBSERVATIONS', rot: false },
  ].forEach(({ col, row, text, rot }) => {
    const cell = ws.getCell(row, col);
    cell.value = text;
    cell.font = { name: 'Arial', size: 7, bold: false, color: { argb: 'FF000000' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true, textRotation: rot ? 90 : 0 };
  });
  for (let rr = hTop; rr <= hSub; rr++) {
    for (let cc = 1; cc <= 11; cc++) ws.getCell(rr, cc).border = boxBorder;
  }
  ws.pageSetup.printTitlesRow = `${hTop}:${hSub}`;
  rCur = hSub + 1;

  let prevYear = -1;
  const empDataRows: number[] = [];
  comp.rows.forEach((r) => {
    if (r.y !== prevYear) {
      prevYear = r.y;
      ws.mergeCells(rCur, 1, rCur, 11);
      const yRow = ws.getRow(rCur);
      yRow.height = 15;
      yRow.getCell(1).value = r.y;
      yRow.getCell(1).font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF000000' } };
      yRow.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' };
      for (let cc = 1; cc <= 11; cc++) yRow.getCell(cc).border = boxBorder;
      rCur += 1;
    }
    const empty = r.nbJ === 0;
    const { lines } = getMonthObservationLines(r, dl, false);
    const det = empty ? '' : r.intDetail || '';
    const lineEst = Math.max(
      1,
      det ? Math.ceil(det.length / 26) : 1,
      lines.length > 0 ? lines.reduce((acc, l) => acc + Math.max(1, Math.ceil(l.length / 17)), 0) : 1
    );
    const exRow = ws.getRow(rCur);
    exRow.height = Math.max(16, lineEst * 11.5);
    const dedSum = r.nSam + r.nDim + r.nFer + r.nCon + r.nInt;
    const vals: ExcelJS.CellValue[] = [
      MOIS_FR[r.m],
      empty ? '' : r.nbJ,
      empty ? '' : r.nSam,
      empty ? '' : r.nDim,
      empty ? '' : r.nFer,
      empty ? '' : r.nCon,
      det,
      empty ? '' : r.nInt,
      empty ? '' : dedSum === r.ded ? { formula: `SUM(C${rCur}:F${rCur})+H${rCur}`, result: r.ded } : r.ded,
      empty ? '' : { formula: `B${rCur}-I${rCur}`, result: r.emp },
      lines.join('\n'),
    ];
    vals.forEach((v, idx) => {
      const cNum = idx + 1;
      const cell = exRow.getCell(cNum);
      cell.value = v;
      cell.border = boxBorder;
      cell.font = {
        name: 'Arial',
        size: cNum === 7 ? 7 : cNum === 11 ? 8 : 8.5,
        bold: cNum === 9 || (cNum === 10 && !empty && r.emp > 0),
        color: { argb: 'FF000000' },
      };
      cell.alignment = {
        horizontal: cNum === 11 ? 'left' : 'center',
        vertical: 'middle',
        wrapText: true,
      };
    });
    if (!empty) empDataRows.push(rCur);
    rCur += 1;
  });

  const totRow = ws.getRow(rCur);
  totRow.height = 18;
  const sumRefs = (colLetter: string) =>
    empDataRows.length > 0 ? `SUM(${empDataRows.map((rr) => `${colLetter}${rr}`).join(',')})` : '0';
  [
    'TOTAUX',
    empDataRows.length ? { formula: sumRefs('B'), result: comp.rows.reduce((s, r) => s + r.nbJ, 0) } : 0,
    empDataRows.length ? { formula: sumRefs('C'), result: comp.rows.reduce((s, r) => s + r.nSam, 0) } : 0,
    empDataRows.length ? { formula: sumRefs('D'), result: comp.rows.reduce((s, r) => s + r.nDim, 0) } : 0,
    empDataRows.length ? { formula: sumRefs('E'), result: comp.rows.reduce((s, r) => s + r.nFer, 0) } : 0,
    empDataRows.length ? { formula: sumRefs('F'), result: comp.rows.reduce((s, r) => s + r.nCon, 0) } : 0,
    '—',
    empDataRows.length ? { formula: sumRefs('H'), result: comp.rows.reduce((s, r) => s + r.nInt, 0) } : 0,
    empDataRows.length ? { formula: sumRefs('I'), result: comp.rows.reduce((s, r) => s + r.ded, 0) } : 0,
    empDataRows.length ? { formula: sumRefs('J'), result: comp.rows.reduce((s, r) => s + r.emp, 0) } : 0,
    '',
  ].forEach((v, idx) => {
    const cell = totRow.getCell(idx + 1);
    cell.value = v;
    cell.border = boxBorder;
    cell.font = { name: 'Arial', size: 8.5, bold: true, color: { argb: 'FF000000' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });
  rCur += 1;

  const writeRest = (label: string, val: number, u: string) => {
    ws.mergeCells(rCur, 1, rCur, 9);
    const row = ws.getRow(rCur);
    row.height = 18;
    row.getCell(1).value = label;
    row.getCell(1).font = { name: 'Arial', size: 8.5, bold: true, color: { argb: 'FF000000' } };
    row.getCell(1).alignment = { horizontal: 'right', vertical: 'middle' };
    row.getCell(10).value = val;
    row.getCell(10).font = {
      name: 'Arial',
      size: 11,
      bold: true,
      color: { argb: val < 0 ? 'FFCC0000' : 'FF000000' },
    };
    row.getCell(10).alignment = { horizontal: 'center', vertical: 'middle' };
    row.getCell(11).value = u;
    row.getCell(11).font = { name: 'Arial', size: 8.5, color: { argb: 'FF000000' } };
    row.getCell(11).alignment = { horizontal: 'left', vertical: 'middle' };
    rCur += 1;
  };
  writeRest('Délai restant exécution :', comp.executionRestant.JO, 'JO');
  if (comp.executionRestant.JC !== 0 || comp.groupes.JC > 0) {
    writeRest('', comp.executionRestant.JC, 'JC');
  }
  if ((Number(dl.mesDuree) || 0) > 0) {
    writeRest('Délai restant mise en service :', comp.mesRestant, dl.mesUnite || 'JC');
  }

  rCur += 2;
  ws.mergeCells(rCur, 1, rCur, 5);
  ws.mergeCells(rCur, 7, rCur, 11);
  ws.getRow(rCur).getCell(1).value = 'Vu par l’entrepreneur :';
  ws.getRow(rCur).getCell(1).font = { name: 'Calibri', size: 9.5 };
  ws.getRow(rCur).getCell(7).value = 'Dressé par le contrôleur de travaux :';
  ws.getRow(rCur).getCell(7).font = { name: 'Calibri', size: 9.5 };
  rCur += 2;
  for (let c = 1; c <= 5; c++) ws.getRow(rCur).getCell(c).border = { bottom: thinBlack };
  for (let c = 7; c <= 11; c++) ws.getRow(rCur).getCell(c).border = { bottom: thinBlack };

  return wb;
}

export async function buildFeuilleDelaisExcelBuffer(data: PcProjectV2): Promise<ArrayBuffer> {
  const wb = await buildFeuilleDelaisWorkbook(data);
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

export async function exportFeuilleDelaisExcel(data: PcProjectV2) {
  const wb = await buildFeuilleDelaisWorkbook(data);
  await downloadWorkbook(wb, `${data.nomProjet || 'Chantier'}_Feuille_Delais.xlsx`);
}
