import ExcelJS from 'exceljs';
import { Project, SiteRemark, SiteRemarkStatus } from '../types';
import {
  formatDateFrShort,
  formatRemarkCode,
  REMARK_STATUS_META,
  sortSiteRemarks,
  todayIsoLocal,
} from './siteRemarks';

export interface ExportSiteRemarksOptions {
  project: Project | null;
  projects: Project[];
  remarks: SiteRemark[];
  selectedStatuses: SiteRemarkStatus[];
  actorName?: string;
  includePhotos?: boolean;
  onLoadPhoto?: (ownerUid: string, photoId: string) => Promise<string | null>;
}

const BORDER_LIGHT: Partial<ExcelJS.Border> = {
  style: 'thin',
  color: { argb: 'FFCBD5E1' },
};
const BORDER_DARK: Partial<ExcelJS.Border> = {
  style: 'thin',
  color: { argb: 'FF1E293B' },
};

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

const STATUS_EXCEL_STYLE: Record<
  SiteRemarkStatus,
  { fill: string; font: string; rowTint: string }
> = {
  a_corriger: {
    fill: 'FFFEE2E2',
    font: 'FF9F1239',
    rowTint: 'FFFFFFFF',
  },
  levee: {
    fill: 'FFFEF3C7',
    font: 'FF92400E',
    rowTint: 'FFFFFBEB',
  },
  cloturee: {
    fill: 'FFD1FAE5',
    font: 'FF065F46',
    rowTint: 'FFF8FAFC',
  },
};

function sanitizeFileSegment(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w\-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 60);
}

function parseImageDataUrl(
  dataUrl: string
): { base64: string; extension: 'jpeg' | 'png' | 'gif' } | null {
  const match = /^data:image\/(jpeg|jpg|png|gif);base64,(.+)$/i.exec(dataUrl.trim());
  if (!match) return null;
  const rawExt = match[1].toLowerCase();
  const extension: 'jpeg' | 'png' | 'gif' =
    rawExt === 'png' ? 'png' : rawExt === 'gif' ? 'gif' : 'jpeg';
  return { base64: match[2], extension };
}

async function parseExcelImageDataUrl(
  dataUrl: string
): Promise<{ base64: string; extension: 'jpeg' | 'png' | 'gif' } | null> {
  const direct = parseImageDataUrl(dataUrl);
  if (direct) return direct;
  if (!/^data:image\/webp;base64,/i.test(dataUrl.trim())) return null;
  if (typeof document === 'undefined' || typeof Image === 'undefined') return null;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image WebP illisible'));
      el.src = dataUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, img.width || 1);
    canvas.height = Math.max(1, img.height || 1);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const jpegUrl = canvas.toDataURL('image/jpeg', 0.72);
    return parseImageDataUrl(jpegUrl);
  } catch {
    return null;
  }
}

export async function buildSiteRemarksExcelBuffer({
  project,
  projects,
  remarks,
  selectedStatuses,
  actorName,
  includePhotos = true,
  onLoadPhoto,
}: ExportSiteRemarksOptions): Promise<{
  buffer: ArrayBuffer;
  exportedCount: number;
  fileName: string;
}> {
  const allowedSet = new Set<SiteRemarkStatus>(selectedStatuses);
  const scopedBase = project
    ? remarks.filter((r) => r.projectId === project.id)
    : remarks;
  const sortedScoped = sortSiteRemarks(scopedBase);
  const filtered = sortedScoped.filter((r) => allowedSet.has(r.status));

  if (filtered.length === 0) {
    throw new Error(
      'Aucune remarque ne correspond aux statuts sélectionnés pour cet export.'
    );
  }

  const chainCounts = new Map<string, number>();
  sortedScoped.forEach((r) => {
    chainCounts.set(r.chainId, (chainCounts.get(r.chainId) || 0) + 1);
  });

  const projectById = new Map<string, Project>();
  projects.forEach((p) => projectById.set(p.id, p));

  const showProjectCol = !project;
  const wb = new ExcelJS.Workbook();
  wb.creator = actorName || 'B.O.C — Boîte à Outils du Contrôleur';
  wb.created = new Date();

  const sheetTitle = project
    ? `Remarques ${project.code}`.replace(/[\\/?*[\]:]/g, '_').slice(0, 31)
    : 'Remarques chantiers';
  const ws = wb.addWorksheet(sheetTitle || 'Remarques', {
    views: [{ state: 'frozen', ySplit: 6 }],
  });

  ws.pageSetup = {
    paperSize: 9,
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    margins: {
      left: 0.3,
      right: 0.3,
      top: 0.4,
      bottom: 0.45,
      header: 0.15,
      footer: 0.2,
    },
  };
  ws.headerFooter = {
    oddFooter: '&LSuivi des remarques de chantier — B.O.C&RPage &P / &N',
  };

  const columns: { header: string; width: number }[] = [
    { header: 'Réf.', width: 11 },
    ...(showProjectCol ? [{ header: 'Chantier', width: 22 }] : []),
    { header: 'Statut', width: 18 },
    { header: 'Chaîne', width: 10 },
    { header: 'Zone / Repère', width: 20 },
    { header: '1. Date', width: 12 },
    { header: '1. Auteur', width: 17 },
    { header: '1. Remarque', width: 34 },
    { header: '1. Photo', width: includePhotos ? 17 : 10 },
    { header: '2. Date levée', width: 13 },
    { header: '2. Intervenant', width: 19 },
    { header: '2. Contre-remarque', width: 32 },
    { header: '2. Contre-photo', width: includePhotos ? 17 : 12 },
    { header: 'Clôturée le', width: 13 },
    { header: 'Clôturée par', width: 18 },
  ];

  const colCount = columns.length;
  columns.forEach((col, i) => {
    ws.getColumn(i + 1).width = col.width;
  });

  // Banner row
  ws.mergeCells(1, 1, 1, colCount);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = project
    ? `  Suivi des remarques — ${project.code} · ${project.name}`
    : '  Suivi des remarques de chantier — Tous les chantiers';
  titleCell.font = {
    name: 'Arial',
    size: 13,
    bold: true,
    color: { argb: 'FFFFFFFF' },
  };
  titleCell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF0F766E' },
  };
  titleCell.alignment = { horizontal: 'left', vertical: 'middle' };
  ws.getRow(1).height = 30;

  // Metadata rows (2..4)
  const statusLabels = (['a_corriger', 'levee', 'cloturee'] as SiteRemarkStatus[])
    .filter((st) => allowedSet.has(st))
    .map((st) => REMARK_STATUS_META[st].label)
    .join(', ');

  const countACorriger = filtered.filter((r) => r.status === 'a_corriger').length;
  const countLevee = filtered.filter((r) => r.status === 'levee').length;
  const countCloturee = filtered.filter((r) => r.status === 'cloturee').length;

  const summaryParts: string[] = [];
  if (allowedSet.has('a_corriger')) summaryParts.push(`${countACorriger} à corriger`);
  if (allowedSet.has('levee')) summaryParts.push(`${countLevee} levée(s)`);
  if (allowedSet.has('cloturee')) summaryParts.push(`${countCloturee} clôturée(s)`);

  const metaRows: Array<[string, string, string, string]> = [
    [
      project ? 'Dossier / Commune' : 'Périmètre',
      project
        ? `${project.code} — ${project.name}${project.commune ? ` (${project.commune})` : ''}`
        : `Multi-chantiers (${new Set(filtered.map((r) => r.projectId)).size} dossier(s))`,
      'Exporté le',
      formatDateFrShort(todayIsoLocal()),
    ],
    [
      'Statuts exportés',
      statusLabels,
      'Exporté par',
      actorName || 'Contrôleur',
    ],
    [
      'Total exporté',
      `${filtered.length} remarque(s) (${summaryParts.join(' · ')})`,
      'Tri appliqué',
      'Plus ancienne non clôturée en premier, clôturées en bas',
    ],
  ];

  const leftValEnd = Math.max(2, Math.floor(colCount * 0.58));
  const rightLblCol = leftValEnd + 1;
  const rightValStart = Math.min(colCount, rightLblCol + 1);

  metaRows.forEach(([lLbl, lVal, rLbl, rVal], idx) => {
    const r = idx + 2;
    const row = ws.getRow(r);
    row.height = 19;

    const cL = row.getCell(1);
    cL.value = lLbl;
    cL.font = { name: 'Arial', size: 8.5, bold: true, color: { argb: 'FF334155' } };
    cL.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    cL.alignment = { horizontal: 'left', vertical: 'middle' };
    cL.border = CELL_BORDER;

    if (leftValEnd > 2) ws.mergeCells(r, 2, r, leftValEnd);
    const cLV = row.getCell(2);
    cLV.value = lVal;
    cLV.font = { name: 'Arial', size: 8.5, color: { argb: 'FF0F172A' } };
    cLV.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    cLV.border = CELL_BORDER;

    const cR = row.getCell(rightLblCol);
    cR.value = rLbl;
    cR.font = { name: 'Arial', size: 8.5, bold: true, color: { argb: 'FF334155' } };
    cR.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    cR.alignment = { horizontal: 'left', vertical: 'middle' };
    cR.border = CELL_BORDER;

    if (colCount > rightValStart) ws.mergeCells(r, rightValStart, r, colCount);
    const cRV = row.getCell(rightValStart);
    cRV.value = rVal;
    cRV.font = { name: 'Arial', size: 8.5, color: { argb: 'FF0F172A' } };
    cRV.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    cRV.border = CELL_BORDER;
  });

  // Spacer row 5
  ws.getRow(5).height = 8;

  // Table header row 6
  const hdrRow = ws.getRow(6);
  hdrRow.height = 26;
  columns.forEach((col, i) => {
    const cell = hdrRow.getCell(i + 1);
    cell.value = col.header;
    cell.font = {
      name: 'Arial',
      size: 9,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1E293B' },
    };
    cell.alignment = {
      horizontal: 'left',
      vertical: 'middle',
      wrapText: true,
    };
    cell.border = HDR_BORDER;
  });

  ws.autoFilter = {
    from: { row: 6, column: 1 },
    to: { row: 6, column: colCount },
  };

  // Pre-compute column indices (1-based) for photo cells
  const baseOffset = showProjectCol ? 1 : 0;
  const statusColIdx = 2 + baseOffset;
  const photo1ColIdx = 8 + baseOffset;
  const photo2ColIdx = 12 + baseOffset;

  for (let idx = 0; idx < filtered.length; idx += 1) {
    const r = filtered[idx];
    const rowIdx = 7 + idx;
    const row = ws.getRow(rowIdx);
    const stMeta = REMARK_STATUS_META[r.status];
    const stStyle = STATUS_EXCEL_STYLE[r.status];
    const chainTotal = chainCounts.get(r.chainId) || 1;
    const code = formatRemarkCode(r, chainTotal);
    const proj = projectById.get(r.projectId);

    let createdPhotoData: string | null = null;
    let resPhotoData: string | null = null;

    if (includePhotos && onLoadPhoto) {
      if (r.createdPhotoId) {
        try {
          createdPhotoData = await onLoadPhoto(r.ownerUid, r.createdPhotoId);
        } catch {
          createdPhotoData = null;
        }
      }
      if (r.resolutionPhotoId) {
        try {
          resPhotoData = await onLoadPhoto(r.ownerUid, r.resolutionPhotoId);
        } catch {
          resPhotoData = null;
        }
      }
    }

    const parsed1 = createdPhotoData ? await parseExcelImageDataUrl(createdPhotoData) : null;
    const parsed2 = resPhotoData ? await parseExcelImageDataUrl(resPhotoData) : null;

    const actor2 = r.resolvedByRole
      ? `${r.resolvedByRole === 'controleur' ? 'Contrôleur' : 'Conducteur'}${
          r.resolvedByName ? ` (${r.resolvedByName})` : ''
        }`
      : '';

    const values: (string | number)[] = [
      code,
      ...(showProjectCol ? [proj ? `${proj.code} — ${proj.commune}` : '—'] : []),
      stMeta.label,
      chainTotal > 1 ? `${r.chainOrder}/${chainTotal}` : '—',
      r.location || '—',
      r.createdDate ? formatDateFrShort(r.createdDate) : '—',
      r.createdByName || 'Contrôleur',
      r.createdText || (r.createdPhotoId ? '(Photo seule)' : '—'),
      parsed1 ? '' : r.createdPhotoId ? 'Oui (non intégrée)' : '—',
      r.resolutionDate ? formatDateFrShort(r.resolutionDate) : '—',
      actor2 || '—',
      r.resolutionText || (r.resolutionPhotoId ? '(Contre-photo seule)' : '—'),
      parsed2 ? '' : r.resolutionPhotoId ? 'Oui (non intégrée)' : '—',
      r.status === 'cloturee' && r.closedDate ? formatDateFrShort(r.closedDate) : '—',
      r.status === 'cloturee' && r.closedByName ? r.closedByName : '—',
    ];

    values.forEach((val, i) => {
      const cell = row.getCell(i + 1);
      cell.value = val;
      cell.font = { name: 'Arial', size: 8.5, color: { argb: 'FF0F172A' } };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: stStyle.rowTint },
      };
      cell.alignment = {
        horizontal:
          i === 0 || i + 1 === statusColIdx || i + 1 === photo1ColIdx || i + 1 === photo2ColIdx
            ? 'center'
            : 'left',
        vertical: 'top',
        wrapText: true,
      };
      cell.border = CELL_BORDER;
    });

    // Bold code & colored status cell
    const codeCell = row.getCell(1);
    codeCell.font = { name: 'Arial', size: 8.5, bold: true, color: { argb: 'FF0F172A' } };

    const stCell = row.getCell(statusColIdx);
    stCell.font = { name: 'Arial', size: 8.5, bold: true, color: { argb: stStyle.font } };
    stCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: stStyle.fill },
    };

    const textLines1 = Math.ceil((r.createdText || '').length / 40);
    const textLines2 = Math.ceil((r.resolutionText || '').length / 38);
    const maxTextLines = Math.max(textLines1, textLines2, 1);
    const textHeight = Math.max(22, maxTextLines * 12.5 + 8);
    row.height = parsed1 || parsed2 ? Math.max(76, textHeight) : textHeight;

    if (parsed1) {
      const imgId = wb.addImage({
        base64: parsed1.base64,
        extension: parsed1.extension,
      });
      ws.addImage(imgId, {
        tl: { col: photo1ColIdx - 1 + 0.08, row: rowIdx - 1 + 0.08 },
        ext: { width: 96, height: 88 },
      });
    }

    if (parsed2) {
      const imgId = wb.addImage({
        base64: parsed2.base64,
        extension: parsed2.extension,
      });
      ws.addImage(imgId, {
        tl: { col: photo2ColIdx - 1 + 0.08, row: rowIdx - 1 + 0.08 },
        ext: { width: 96, height: 88 },
      });
    }
  }

  const fileSegment = project
    ? sanitizeFileSegment(`${project.code}_${project.name}`)
    : 'Tous_chantiers';
  const statusSegment =
    selectedStatuses.length === 3
      ? 'tous_statuts'
      : selectedStatuses
          .map((s) => (s === 'a_corriger' ? 'a_corriger' : s === 'levee' ? 'levees' : 'cloturees'))
          .join('-');
  const fileName = `Remarques_${fileSegment || 'chantier'}_${statusSegment}_${todayIsoLocal()}.xlsx`;

  const rawBuf = await wb.xlsx.writeBuffer();
  const buffer = rawBuf instanceof ArrayBuffer ? rawBuf : new Uint8Array(rawBuf).buffer;
  return { buffer, exportedCount: filtered.length, fileName };
}

export async function exportSiteRemarksToExcel(
  options: ExportSiteRemarksOptions
): Promise<{ exportedCount: number; fileName: string }> {
  const { buffer, exportedCount, fileName } =
    await buildSiteRemarksExcelBuffer(options);
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);

  return { exportedCount, fileName };
}
