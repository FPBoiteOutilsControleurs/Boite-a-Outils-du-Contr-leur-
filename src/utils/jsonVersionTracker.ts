import { useEffect, useState } from 'react';

export interface JsonVersionEntry {
  at: string; // ISO string
  fileName?: string;
}

export interface JsonVersionStore {
  lastImport?: JsonVersionEntry;
  lastExport?: JsonVersionEntry;
  byProject: Record<
    string,
    {
      lastImport?: JsonVersionEntry;
      lastExport?: JsonVersionEntry;
    }
  >;
}

const STORAGE_PREFIX = 'boc_json_versions_v1_';
const CHANGE_EVENT = 'boc:json-version-updated';

const getStorageKey = (uid?: string) => `${STORAGE_PREFIX}${uid || 'default'}`;

export function readJsonVersionStore(uid?: string): JsonVersionStore {
  try {
    const raw = window.localStorage.getItem(getStorageKey(uid));
    if (!raw) return { byProject: {} };
    const parsed = JSON.parse(raw) as Partial<JsonVersionStore>;
    return {
      lastImport: parsed.lastImport,
      lastExport: parsed.lastExport,
      byProject:
        parsed.byProject && typeof parsed.byProject === 'object'
          ? parsed.byProject
          : {},
    };
  } catch {
    return { byProject: {} };
  }
}

export function extractJsonFileVersionIso(
  parsed: unknown,
  file?: { lastModified?: number }
): string {
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    const candidates = [
      obj.exportedAt,
      obj.savedAt,
      obj.dateExport,
      obj.updatedAt,
      (obj.meta as Record<string, unknown> | undefined)?.exportedAt,
    ];
    for (const c of candidates) {
      if (typeof c === 'string' && c.length >= 10) {
        const dt = new Date(c);
        if (!Number.isNaN(dt.getTime())) return dt.toISOString();
      }
    }
  }
  if (file?.lastModified && file.lastModified > 0) {
    return new Date(file.lastModified).toISOString();
  }
  return new Date().toISOString();
}

export function recordJsonVersion(
  kind: 'import' | 'export',
  options?: { uid?: string; projectId?: string; fileName?: string; at?: string }
): void {
  const uid = options?.uid;
  const entry: JsonVersionEntry = {
    at: options?.at || new Date().toISOString(),
    ...(options?.fileName ? { fileName: options.fileName } : {}),
  };
  try {
    const store = readJsonVersionStore(uid);
    if (kind === 'import') {
      store.lastImport = entry;
    } else {
      store.lastExport = entry;
    }
    if (options?.projectId) {
      const prev = store.byProject[options.projectId] || {};
      store.byProject[options.projectId] =
        kind === 'import'
          ? { ...prev, lastImport: entry }
          : { ...prev, lastExport: entry };
    }
    window.localStorage.setItem(getStorageKey(uid), JSON.stringify(store));
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
  } catch {
    // ignore storage quota errors
  }
}

export function subscribeJsonVersionUpdates(cb: () => void): () => void {
  const handler = () => cb();
  window.addEventListener(CHANGE_EVENT, handler);
  return () => window.removeEventListener(CHANGE_EVENT, handler);
}

export function useJsonVersionStore(uid?: string): JsonVersionStore {
  const [store, setStore] = useState<JsonVersionStore>(() =>
    readJsonVersionStore(uid)
  );

  useEffect(() => {
    setStore(readJsonVersionStore(uid));
    return subscribeJsonVersionUpdates(() => {
      setStore(readJsonVersionStore(uid));
    });
  }, [uid]);

  return store;
}

export function formatJsonVersionDate(iso?: string, compact = false): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const yyyy = dt.getFullYear();
  const hh = String(dt.getHours()).padStart(2, '0');
  const min = String(dt.getMinutes()).padStart(2, '0');
  if (compact) return `${dd}/${mm} ${hh}:${min}`;
  return `${dd}/${mm}/${yyyy} à ${hh}:${min}`;
}
