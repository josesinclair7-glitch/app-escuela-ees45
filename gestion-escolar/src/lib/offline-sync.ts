/**
 * Fase 7 Módulo 1: Motor Local-First / Modo Offline (IndexedDB + fallback localStorage)
 *  - Caché de lectura para consultas GET /api/...
 *  - Cola persistente de mutaciones (POST / PUT / PATCH / DELETE)
 *  - Sincronización automática al recuperar conexión con resolución Last-Write-Wins (LWW).
 */

export interface OfflineMutationItem {
  id: string;
  url: string;
  method: string;
  body: string | null;
  contentType: string | null;
  clientTimestamp: number;
}

const DB_NAME = "gei_ees45_offline_v1";
const DB_VERSION = 1;
const STORE_CACHE = "api_cache";
const STORE_QUEUE = "mutation_queue";
const LS_QUEUE_KEY = "gei_ees45_offline_queue_v1";
const LS_CACHE_PREFIX = "gei_ees45_cache_";

function openDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_CACHE)) {
          db.createObjectStore(STORE_CACHE, { keyPath: "url" });
        }
        if (!db.objectStoreNames.contains(STORE_QUEUE)) {
          db.createObjectStore(STORE_QUEUE, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function cacheApiGet(url: string, bodyText: string): Promise<void> {
  const db = await openDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_CACHE, "readwrite");
        tx.objectStore(STORE_CACHE).put({ url, bodyText, updatedAt: Date.now() });
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    return;
  }
  try {
    window.localStorage.setItem(LS_CACHE_PREFIX + url, bodyText);
  } catch {
    // Cuota de localStorage alcanzada: ignorar silenciosamente
  }
}

export async function readCachedApiGet(url: string): Promise<string | null> {
  const db = await openDb();
  if (db) {
    return new Promise<string | null>((resolve) => {
      try {
        const tx = db.transaction(STORE_CACHE, "readonly");
        const req = tx.objectStore(STORE_CACHE).get(url);
        req.onsuccess = () => resolve(req.result?.bodyText ?? null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  try {
    return window.localStorage.getItem(LS_CACHE_PREFIX + url);
  } catch {
    return null;
  }
}

export async function getOfflineQueue(): Promise<OfflineMutationItem[]> {
  const db = await openDb();
  if (db) {
    return new Promise<OfflineMutationItem[]>((resolve) => {
      try {
        const tx = db.transaction(STORE_QUEUE, "readonly");
        const req = tx.objectStore(STORE_QUEUE).getAll();
        req.onsuccess = () => {
          const items = (req.result ?? []) as OfflineMutationItem[];
          items.sort((a, b) => a.clientTimestamp - b.clientTimestamp);
          resolve(items);
        };
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
  }
  try {
    const raw = window.localStorage.getItem(LS_QUEUE_KEY);
    const items = raw ? (JSON.parse(raw) as OfflineMutationItem[]) : [];
    items.sort((a, b) => a.clientTimestamp - b.clientTimestamp);
    return items;
  } catch {
    return [];
  }
}

export async function enqueueOfflineMutation(
  item: Omit<OfflineMutationItem, "id" | "clientTimestamp">,
): Promise<OfflineMutationItem> {
  const full: OfflineMutationItem = {
    ...item,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    clientTimestamp: Date.now(),
  };
  const db = await openDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_QUEUE, "readwrite");
        tx.objectStore(STORE_QUEUE).put(full);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    return full;
  }
  const cur = await getOfflineQueue();
  cur.push(full);
  try {
    window.localStorage.setItem(LS_QUEUE_KEY, JSON.stringify(cur));
  } catch {
    // ignore
  }
  return full;
}

export async function removeOfflineMutation(id: string): Promise<void> {
  const db = await openDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_QUEUE, "readwrite");
        tx.objectStore(STORE_QUEUE).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    return;
  }
  const cur = (await getOfflineQueue()).filter((x) => x.id !== id);
  try {
    window.localStorage.setItem(LS_QUEUE_KEY, JSON.stringify(cur));
  } catch {
    // ignore
  }
}

/**
 * Sincroniza la cola local en orden cronológico ascendente (Last-Write-Wins: prevalece el último cambio sincronizado).
 */
export async function flushOfflineQueue(
  nativeFetch: typeof window.fetch,
): Promise<{ synced: number; remaining: number; failed: number }> {
  const queue = await getOfflineQueue();
  let synced = 0;
  let failed = 0;

  for (const item of queue) {
    try {
      const headers: Record<string, string> = {
        "X-GEI-Offline-Sync": "1",
        "X-GEI-Client-Timestamp": String(item.clientTimestamp),
      };
      if (item.contentType) headers["Content-Type"] = item.contentType;

      const res = await nativeFetch(item.url, {
        method: item.method,
        headers,
        body: item.body ?? undefined,
      });

      // Si el servidor respondió (2xx o error de validación 4xx definitivo), retiramos de la cola;
      // si es 5xx o caída de red, la mantenemos para reintento.
      if (res.ok || (res.status >= 400 && res.status < 500)) {
        await removeOfflineMutation(item.id);
        if (res.ok) synced++;
        else failed++;
      } else {
        failed++;
        break;
      }
    } catch {
      failed++;
      break;
    }
  }

  const remaining = (await getOfflineQueue()).length;
  return { synced, remaining, failed };
}
