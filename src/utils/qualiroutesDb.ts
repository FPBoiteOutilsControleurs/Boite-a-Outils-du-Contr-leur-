import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

export const BUNDLED_QUALIROUTES_URL =
  'https://doudoufab.github.io/Project-Controler-V2/assets/aistudio/Qualiroutes_2026_01_275f1d52.pdf';

const DB_NAME = 'boc_qualiroutes_idb_v1';
const DB_VERSION = 1;
const STORE_NAME = 'qualiroutes_cache';
const KEY_PDF_BYTES = 'pdf_bytes_v2026';
const KEY_PAGES_INDEX = 'pages_index_v2026';
const KEY_META = 'meta_v2026';

export interface QualiroutesPageRecord {
  pageNum: number;
  text: string;
  codes: string[];
  headings: string[];
}

export interface QualiroutesMeta {
  sourceName: string;
  loadedAt: string;
  numPages: number;
  bytesSize: number;
}

export interface QualiroutesSearchHit {
  pageNum: number;
  snippet: string;
  matchedCode?: string;
  heading?: string;
  score: number;
}

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponible dans ce navigateur'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Ouverture IndexedDB impossible'));
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const st = tx.objectStore(STORE_NAME);
    const req = st.get(key);
    req.onsuccess = () => resolve((req.result as T) ?? null);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet(key: string, val: unknown): Promise<void> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const st = tx.objectStore(STORE_NAME);
    const req = st.put(val, key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function idbClearAll(): Promise<void> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const st = tx.objectStore(STORE_NAME);
    const req = st.clear();
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function getQualiroutesCacheStatus(): Promise<{
  ready: boolean;
  meta: QualiroutesMeta | null;
  pages: QualiroutesPageRecord[];
}> {
  try {
    const [meta, pages] = await Promise.all([
      idbGet<QualiroutesMeta>(KEY_META),
      idbGet<QualiroutesPageRecord[]>(KEY_PAGES_INDEX),
    ]);
    return {
      ready: Boolean(meta && Array.isArray(pages) && pages.length > 0),
      meta,
      pages: Array.isArray(pages) ? pages : [],
    };
  } catch {
    return { ready: false, meta: null, pages: [] };
  }
}

export async function clearQualiroutesCache(): Promise<void> {
  await idbClearAll();
}

export async function getQualiroutesPdfBlobUrl(): Promise<string | null> {
  try {
    const bytes = await idbGet<ArrayBuffer>(KEY_PDF_BYTES);
    if (!bytes) return null;
    const blob = new Blob([bytes], { type: 'application/pdf' });
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

function extractCodesAndHeadings(text: string): { codes: string[]; headings: string[] } {
  const codeSet = new Set<string>();
  const reCode = /\b([A-Z]\.\d+(?:\.\d+){0,3})\b/g;
  let m: RegExpExecArray | null;
  while ((m = reCode.exec(text)) !== null) {
    codeSet.add(m[1]);
  }
  const headingLines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^[A-Z]\.\d+/.test(l) || /^CHAPITRE\s+[A-Z]/i.test(l))
    .slice(0, 12);
  return {
    codes: Array.from(codeSet).slice(0, 60),
    headings: headingLines,
  };
}

export async function indexQualiroutesArrayBuffer(
  buffer: ArrayBuffer,
  sourceName: string,
  onProgress?: (pct: number, page: number, total: number) => void
): Promise<{ meta: QualiroutesMeta; pages: QualiroutesPageRecord[] }> {
  const copy = buffer.slice(0);
  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(copy) }).promise;
  const pages: QualiroutesPageRecord[] = [];
  const total = doc.numPages;

  for (let p = 1; p <= total; p += 1) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const strings: string[] = [];
    let lastY: number | null = null;
    for (const item of content.items) {
      if (!('str' in item)) continue;
      const y = Array.isArray(item.transform) ? Math.round(item.transform[5]) : null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
        strings.push('\n');
      }
      strings.push(item.str);
      if (y !== null) lastY = y;
    }
    const rawText = strings.join(' ').replace(/ +/g, ' ').replace(/ \n /g, '\n').trim();
    const { codes, headings } = extractCodesAndHeadings(rawText);
    pages.push({ pageNum: p, text: rawText, codes, headings });
    if (onProgress && (p % 15 === 0 || p === total)) {
      onProgress(Math.round((p / total) * 100), p, total);
    }
  }

  const meta: QualiroutesMeta = {
    sourceName,
    loadedAt: new Date().toISOString(),
    numPages: total,
    bytesSize: buffer.byteLength,
  };

  await Promise.all([
    idbSet(KEY_PDF_BYTES, buffer),
    idbSet(KEY_PAGES_INDEX, pages),
    idbSet(KEY_META, meta),
  ]);

  return { meta, pages };
}

export async function fetchAndIndexBundledQualiroutes(
  onProgress?: (pct: number, page: number, total: number) => void
): Promise<{ meta: QualiroutesMeta; pages: QualiroutesPageRecord[] }> {
  const resp = await fetch(BUNDLED_QUALIROUTES_URL, { mode: 'cors' });
  if (!resp.ok) {
    throw new Error(`Téléchargement Qualiroutes impossible (HTTP ${resp.status}).`);
  }
  const buffer = await resp.arrayBuffer();
  return indexQualiroutesArrayBuffer(buffer, 'Qualiroutes_2026_01.pdf', onProgress);
}

export function normalizeQualiroutesRef(raw?: string): string {
  if (!raw) return '';
  const m = String(raw)
    .toUpperCase()
    .match(/\b([A-Z]\s*\.?\s*\d+(?:\s*\.?\s*\d+){0,3})\b/);
  if (!m) return String(raw).trim();
  return m[1].replace(/\s+/g, '').replace(/([A-Z])(\d)/, '$1.$2');
}

export function searchQualiroutesPages(
  pages: QualiroutesPageRecord[],
  queryRaw: string,
  limit = 40
): QualiroutesSearchHit[] {
  const q = queryRaw.trim();
  if (!q || pages.length === 0) return [];
  const normCode = normalizeQualiroutesRef(q);
  const qLower = q
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const terms = qLower.split(/\s+/).filter((t) => t.length >= 2);

  const hits: QualiroutesSearchHit[] = [];

  for (const page of pages) {
    const textNorm = page.text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

    let score = 0;
    let matchedCode: string | undefined;

    if (normCode && /^[A-Z]\.\d+/.test(normCode)) {
      if (page.codes.includes(normCode)) {
        score += 120;
        matchedCode = normCode;
      } else if (page.codes.some((c) => c.startsWith(`${normCode}.`) || normCode.startsWith(`${c}.`))) {
        score += 75;
        matchedCode = page.codes.find(
          (c) => c.startsWith(`${normCode}.`) || normCode.startsWith(`${c}.`)
        );
      }
      const escaped = normCode.replace(/\./g, '\\.');
      if (new RegExp(`^\\s*${escaped}\\b`, 'm').test(page.text)) {
        score += 80;
      }
    }

    if (textNorm.includes(qLower)) {
      score += 50;
    } else if (terms.length > 0 && terms.every((t) => textNorm.includes(t))) {
      score += 30;
    } else if (terms.length > 1) {
      const matchedTerms = terms.filter((t) => textNorm.includes(t));
      if (matchedTerms.length >= Math.ceil(terms.length * 0.6)) {
        score += matchedTerms.length * 8;
      }
    }

    if (score > 0) {
      // Excerpt around first match
      const anchor = matchedCode
        ? page.text.toLowerCase().indexOf(matchedCode.toLowerCase())
        : textNorm.indexOf(terms[0] || qLower);
      const start = Math.max(0, anchor - 90);
      const end = Math.min(page.text.length, (anchor >= 0 ? anchor : 0) + 260);
      const snippet =
        (start > 0 ? '…' : '') +
        page.text.slice(start, end).replace(/\n+/g, ' · ') +
        (end < page.text.length ? '…' : '');
      hits.push({
        pageNum: page.pageNum,
        snippet,
        matchedCode,
        heading: page.headings[0],
        score,
      });
    }
  }

  return hits
    .sort((a, b) => b.score - a.score || a.pageNum - b.pageNum)
    .slice(0, limit);
}
