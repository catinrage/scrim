/** Downloaded maps, by content hash, in this profile's IndexedDB. A storage failure still permits joining. */
import { MAP_BYTES_MOST, mapKey } from "../../maps/transfer";

export const MAP_CACHE_BYTES = 64 * 1024 * 1024;
export const MAP_CACHE_FILES = 32;
export const MAP_CACHE_DB = "scrim-maps-v1";
const STORE = "maps";

export interface MapCache {
  read(hash: number): Promise<Uint8Array | null>;
  write(hash: number, bytes: Uint8Array): Promise<void>;
  remove(hash: number): Promise<void>;
}

/** Also used when a private window or an unavailable profile gives the page no persistent storage. */
export class MemoryMapCache implements MapCache {
  private readonly files = new Map<number, Uint8Array>();

  constructor(private readonly bound = MAP_CACHE_BYTES, private readonly count = MAP_CACHE_FILES) {}

  async read(hash: number): Promise<Uint8Array | null> {
    const bytes = this.files.get(hash);
    if (!bytes) return null;
    this.files.delete(hash);
    this.files.set(hash, bytes);
    return bytes.slice();
  }

  async write(hash: number, bytes: Uint8Array): Promise<void> {
    if (bytes.length > MAP_BYTES_MOST || bytes.length > this.bound || this.count < 1) return;
    this.files.delete(hash);
    let size = bytes.length;
    for (const held of this.files.values()) size += held.length;
    while (this.files.size >= this.count || size > this.bound) {
      const first = this.files.keys().next().value!;
      size -= this.files.get(first)!.length;
      this.files.delete(first);
    }
    this.files.set(hash, bytes.slice());
  }

  async remove(hash: number): Promise<void> { this.files.delete(hash); }
}

interface Entry { key: string; bytes: Uint8Array; used: number }
const entry = (v: unknown): v is Entry => {
  const e = v as Partial<Entry> | null;
  return !!e && typeof e.key === "string" && e.bytes instanceof Uint8Array && e.bytes.length <= MAP_BYTES_MOST && typeof e.used === "number" && Number.isFinite(e.used);
};

export class StoredMapCache implements MapCache {
  private readonly memory = new MemoryMapCache();
  private opened: Promise<IDBDatabase | null> | null = null;

  constructor(private readonly factory: IDBFactory | undefined = globalThis.indexedDB) {}

  private db(): Promise<IDBDatabase | null> {
    return this.opened ??= new Promise((resolve) => {
      if (!this.factory) return resolve(null);
      try {
        const request = this.factory.open(MAP_CACHE_DB, 1);
        let done = false;
        const answer = (db: IDBDatabase | null): void => {
          if (done) { db?.close(); return; }
          done = true;
          clearTimeout(timer);
          resolve(db);
        };
        const timer = setTimeout(() => answer(null), 1500);
        request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "key" });
        request.onsuccess = () => {
          const db = request.result;
          db.onversionchange = () => db.close();
          answer(db);
        };
        request.onerror = request.onblocked = () => answer(null);
      } catch { resolve(null); }
    });
  }

  async read(hash: number): Promise<Uint8Array | null> {
    const held = await this.memory.read(hash);
    if (held) return held;
    const db = await this.db();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE, "readwrite");
        const store = tx.objectStore(STORE);
        const request = store.get(mapKey(hash));
        let bytes: Uint8Array | null = null;
        request.onsuccess = () => {
          const e: unknown = request.result;
          if (!entry(e)) return;
          bytes = e.bytes.slice();
          store.put({ ...e, used: Date.now() });
        };
        tx.oncomplete = () => resolve(bytes);
        tx.onerror = tx.onabort = () => resolve(null);
      } catch { resolve(null); }
    });
  }

  async write(hash: number, bytes: Uint8Array): Promise<void> {
    if (bytes.length === 0 || bytes.length > MAP_BYTES_MOST) return;
    await this.memory.write(hash, bytes);
    const db = await this.db();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE, "readwrite");
        const store = tx.objectStore(STORE);
        const key = mapKey(hash);
        const request = store.getAll();
        request.onsuccess = () => {
          const entries: Entry[] = [];
          for (const e of request.result as unknown[]) {
            if (entry(e) && e.key !== key) entries.push(e);
            else if (objectKey(e) !== null) store.delete(objectKey(e)!);
          }
          entries.sort((a, b) => b.used - a.used || a.key.localeCompare(b.key));
          let total = bytes.length;
          let count = 1;
          for (const e of entries) {
            if (++count > MAP_CACHE_FILES || total + e.bytes.length > MAP_CACHE_BYTES) store.delete(e.key);
            else total += e.bytes.length;
          }
          store.put({ key, bytes: bytes.slice(), used: Date.now() } satisfies Entry);
        };
        tx.oncomplete = tx.onerror = tx.onabort = () => resolve();
      } catch { resolve(); }
    });
  }

  async remove(hash: number): Promise<void> {
    await this.memory.remove(hash);
    const db = await this.db();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).delete(mapKey(hash));
        tx.oncomplete = tx.onerror = tx.onabort = () => resolve();
      } catch { resolve(); }
    });
  }
}

const objectKey = (v: unknown): string | null => v !== null && typeof v === "object" && typeof (v as { key?: unknown }).key === "string" ? (v as { key: string }).key : null;
export const downloadedMaps: MapCache = new StoredMapCache();
