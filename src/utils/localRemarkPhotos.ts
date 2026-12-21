export interface LocalRemarkPhotoRecord {
  key: string; // `${ownerUid}:${photoId}`
  ownerUid: string;
  photoId: string;
  projectId: string;
  remarkId: string;
  stage: 'creation' | 'resolution';
  dataUrl: string;
  savedAt: number;
}

const DB_NAME = 'boc_local_remark_photos_v1';
const DB_VERSION = 1;
const STORE_NAME = 'photos';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB indisponible sur cet appareil.'));
  }
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'key' });
          store.createIndex('by_owner', 'ownerUid', { unique: false });
          store.createIndex('by_owner_project', ['ownerUid', 'projectId'], { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        reject(req.error || new Error('Impossible d’ouvrir le stockage local photos.'));
      };
    });
  }
  return dbPromise;
}

export const buildLocalPhotoKey = (ownerUid: string, photoId: string): string =>
  `${ownerUid}:${photoId}`;

export async function saveLocalRemarkPhoto(input: {
  ownerUid: string;
  photoId: string;
  projectId: string;
  remarkId: string;
  stage: 'creation' | 'resolution';
  dataUrl: string;
}): Promise<void> {
  if (!input.ownerUid || !input.photoId || !input.dataUrl) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const record: LocalRemarkPhotoRecord = {
        key: buildLocalPhotoKey(input.ownerUid, input.photoId),
        ownerUid: input.ownerUid,
        photoId: input.photoId,
        projectId: input.projectId,
        remarkId: input.remarkId,
        stage: input.stage,
        dataUrl: input.dataUrl,
        savedAt: Date.now(),
      };
      store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Échec sauvegarde locale photo.'));
    });
  } catch {
    // fallback silencieux si le navigateur bloque IndexedDB (ex: navigation privée stricte)
  }
}

export async function getLocalRemarkPhoto(
  ownerUid: string,
  photoId: string
): Promise<string | null> {
  if (!ownerUid || !photoId) return null;
  try {
    const db = await openDb();
    return await new Promise<string | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(buildLocalPhotoKey(ownerUid, photoId));
      req.onsuccess = () => {
        const res = req.result as LocalRemarkPhotoRecord | undefined;
        resolve(res?.dataUrl || null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function deleteLocalRemarkPhoto(
  ownerUid: string,
  photoId: string
): Promise<void> {
  if (!ownerUid || !photoId) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(buildLocalPhotoKey(ownerUid, photoId));
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

export async function listLocalRemarkPhotos(
  ownerUid: string,
  projectFilter?: string
): Promise<LocalRemarkPhotoRecord[]> {
  if (!ownerUid) return [];
  try {
    const db = await openDb();
    return await new Promise<LocalRemarkPhotoRecord[]>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const idx = store.index('by_owner');
      const req = idx.getAll(IDBKeyRange.only(ownerUid));
      req.onsuccess = () => {
        const all = (req.result as LocalRemarkPhotoRecord[]) || [];
        resolve(
          projectFilter
            ? all.filter((r) => r.projectId === projectFilter)
            : all
        );
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function getLocalRemarkPhotoIds(
  ownerUid: string
): Promise<Set<string>> {
  const set = new Set<string>();
  if (!ownerUid) return set;
  try {
    const db = await openDb();
    return await new Promise<Set<string>>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const idx = store.index('by_owner');
      const req = idx.openCursor(IDBKeyRange.only(ownerUid));
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve(set);
          return;
        }
        const rec = cursor.value as LocalRemarkPhotoRecord | undefined;
        if (rec?.photoId) set.add(rec.photoId);
        cursor.continue();
      };
      req.onerror = () => resolve(set);
    });
  } catch {
    return set;
  }
}
