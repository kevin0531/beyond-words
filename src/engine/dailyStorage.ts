import { DailyTopicRecord } from '../types/game';

const DB_NAME = 'beyond-words-daily-v1';
const STORE_NAME = 'topics';
const FALLBACK_KEY = 'beyond-words:daily-topics-fallback:v1';

export const DAILY_RETENTION_DAYS = 15;
export const DAILY_RETENTION_MS = DAILY_RETENTION_DAYS * 24 * 60 * 60 * 1000;

function openDailyDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('無法開啟本機資料庫'));
  });
}

function readFallback(): DailyTopicRecord[] {
  try {
    const raw = localStorage.getItem(FALLBACK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DailyTopicRecord[]) : [];
  } catch {
    return [];
  }
}

function writeFallback(records: DailyTopicRecord[]): void {
  try {
    localStorage.setItem(FALLBACK_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage quota fallback errors
  }
}

export function isRecordExpiredOrEmpty(
  record: DailyTopicRecord,
  now: number = Date.now()
): boolean {
  return record.expiresAt <= now || !Array.isArray(record.entries) || record.entries.length === 0;
}

export async function loadActiveDailyTopics(
  now: number = Date.now()
): Promise<DailyTopicRecord[]> {
  try {
    const db = await openDailyDb();
    const all = await new Promise<DailyTopicRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as DailyTopicRecord[]) ?? []);
      req.onerror = () => reject(req.error);
    });

    const removableIds = all
      .filter((r) => isRecordExpiredOrEmpty(r, now))
      .map((r) => r.id);
    if (removableIds.length > 0) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        for (const id of removableIds) {
          store.delete(id);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }

    return all
      .map((r) => ({
        ...r,
        expiresAt: Math.min(r.expiresAt, r.createdAt + DAILY_RETENTION_MS),
      }))
      .filter((r) => !isRecordExpiredOrEmpty(r, now))
      .sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    const valid = readFallback()
      .map((r) => ({
        ...r,
        expiresAt: Math.min(r.expiresAt, r.createdAt + DAILY_RETENTION_MS),
      }))
      .filter((r) => !isRecordExpiredOrEmpty(r, now))
      .sort((a, b) => b.createdAt - a.createdAt);
    writeFallback(valid);
    return valid;
  }
}

export async function saveDailyTopic(record: DailyTopicRecord): Promise<void> {
  try {
    const db = await openDailyDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const list = readFallback().filter((r) => r.id !== record.id);
    writeFallback([record, ...list]);
  }
}

export async function deleteDailyTopic(id: string): Promise<void> {
  try {
    const db = await openDailyDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const list = readFallback().filter((r) => r.id !== id);
    writeFallback(list);
  }
}

export function getDaysRemaining(
  expiresAt: number,
  now: number = Date.now()
): number {
  return Math.max(0, Math.ceil((expiresAt - now) / (24 * 60 * 60 * 1000)));
}
