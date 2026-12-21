import { SiteRemark, SiteRemarkStatus } from '../types';

export const MAX_REMARK_PHOTO_DATA_URL_LEN = 90_000;

export const todayIsoLocal = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
};

export const formatDateFrShort = (iso: string): string => {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '—';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};

export const addDaysIso = (days: number): string => {
  const dt = new Date();
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
    dt.getDate()
  ).padStart(2, '0')}`;
};

export const addYearsIso = (years: number): string => {
  const dt = new Date();
  const targetYear = dt.getFullYear() + years;
  const month = dt.getMonth();
  const day = dt.getDate();
  const res = new Date(targetYear, month, 1);
  const lastDayOfMonth = new Date(targetYear, month + 1, 0).getDate();
  res.setDate(Math.min(day, lastDayOfMonth));
  return `${res.getFullYear()}-${String(res.getMonth() + 1).padStart(2, '0')}-${String(
    res.getDate()
  ).padStart(2, '0')}`;
};

export const msToIsoDate = (ms: number): string => {
  if (!ms) return '';
  const dt = new Date(ms);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
    dt.getDate()
  ).padStart(2, '0')}`;
};

export const normalizeEmailLower = (email: string): string =>
  email.trim().toLowerCase();

export const isValidEmailSyntax = (email: string): boolean =>
  /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(normalizeEmailLower(email));

/**
 * Deterministic safe Firestore ID for conductorDirectory documents
 * (strictly ^[a-zA-Z0-9_-]+$, <= 128 chars).
 */
export const buildConductorGrantDocId = (
  controllerId: string,
  projectId: string,
  email: string
): string => {
  const normalized = normalizeEmailLower(email);
  let h1 = 0xdeadbeef ^ normalized.length;
  let h2 = 0x41c6ce57 ^ normalized.length;
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hashHex = `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0)
    .toString(16)
    .padStart(8, '0')}`;
  const cleanCtrl = controllerId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 28);
  const cleanProj = projectId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
  return `cg-${cleanCtrl}-${cleanProj}-${hashHex}`.slice(0, 128);
};

export const REMARK_STATUS_META: Record<
  SiteRemarkStatus,
  { label: string; badgeClass: string; rowClass: string; dotClass: string }
> = {
  a_corriger: {
    label: 'À corriger',
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
    rowClass: 'bg-white hover:bg-rose-50/35',
    dotClass: 'bg-rose-500',
  },
  levee: {
    label: 'Levée (à valider)',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
    rowClass: 'bg-amber-50/35 hover:bg-amber-50/70',
    dotClass: 'bg-amber-500',
  },
  cloturee: {
    label: 'Clôturée',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    rowClass: 'bg-slate-50/75 text-slate-600 hover:bg-slate-100/80',
    dotClass: 'bg-emerald-500',
  },
};

/**
 * Exact requested table sorting:
 * 1. Non-closed remarks FIRST (status !== 'cloturee'), closed LAST.
 * 2. Oldest non-closed remark FIRST (createdDate ASC, createdAtMs ASC, chainNumber ASC, chainOrder ASC).
 * 3. Closed remarks at the bottom (createdDate ASC, chainNumber ASC, chainOrder ASC).
 */
export const sortSiteRemarks = (remarks: SiteRemark[]): SiteRemark[] => {
  return [...remarks].sort((a, b) => {
    const aClosed = a.status === 'cloturee' ? 1 : 0;
    const bClosed = b.status === 'cloturee' ? 1 : 0;
    if (aClosed !== bClosed) return aClosed - bClosed;

    const dateCmp = (a.createdDate || '').localeCompare(b.createdDate || '');
    if (dateCmp !== 0) return dateCmp;

    if (a.createdAtMs !== b.createdAtMs && a.createdAtMs > 0 && b.createdAtMs > 0) {
      return a.createdAtMs - b.createdAtMs;
    }

    if (a.chainNumber !== b.chainNumber) return a.chainNumber - b.chainNumber;
    return a.chainOrder - b.chainOrder;
  });
};

export const formatRemarkCode = (r: Pick<SiteRemark, 'chainNumber' | 'chainOrder'>, chainTotal: number): string => {
  const num = String(Math.max(1, r.chainNumber)).padStart(3, '0');
  if (chainTotal > 1 || r.chainOrder > 1) {
    return `R-${num}.${r.chainOrder}`;
  }
  return `R-${num}`;
};

/**
 * Detects whether the browser canvas can natively encode WebP images.
 */
const supportsCanvasWebp = (): boolean => {
  try {
    const c = document.createElement('canvas');
    c.width = 1;
    c.height = 1;
    return c.toDataURL('image/webp', 0.5).startsWith('data:image/webp');
  } catch {
    return false;
  }
};

/**
 * Compresses an image File into a lightweight WebP (or JPEG fallback) data URL
 * strictly <= MAX_REMARK_PHOTO_DATA_URL_LEN (~35-66 KB binary) to preserve Firestore
 * free-tier storage, read units, and write units.
 */
export const compressRemarkPhotoToDataUrl = async (file: File): Promise<string> => {
  if (!file.type.startsWith('image/')) {
    throw new Error('Veuillez sélectionner un fichier image valide (JPG, PNG, WebP).');
  }

  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Impossible de lire l'image sélectionnée."));
      el.src = bitmapUrl;
    });

    const useWebp = supportsCanvasWebp();
    const mimeType = useWebp ? 'image/webp' : 'image/jpeg';
    const maxDims = [720, 600, 480, 400, 360];
    const qualities = useWebp ? [0.62, 0.5, 0.38, 0.28] : [0.58, 0.46, 0.36, 0.26];
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas indisponible pour compresser la photo.');

    for (const maxDim of maxDims) {
      const ratio = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round(img.width * ratio));
      const h = Math.max(1, Math.round(img.height * ratio));
      canvas.width = w;
      canvas.height = h;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);

      for (const q of qualities) {
        const dataUrl = canvas.toDataURL(mimeType, q);
        if (dataUrl.length <= MAX_REMARK_PHOTO_DATA_URL_LEN) {
          return dataUrl;
        }
      }
    }

    throw new Error("La photo est trop volumineuse après compression. Essayez une image plus légère.");
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
};
