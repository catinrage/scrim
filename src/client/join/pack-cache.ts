/**
 * Downloaded `.scrimpack` bundles, keyed by SHA-256 hex digest, in this profile's IndexedDB (`scrim-packs-v1`, 128 MB LRU cap).
 * Falls back transparently to `MemoryPackCache` when IndexedDB is unavailable or fails.
 */
import { isPackHash, PACK_COMPRESSED_MAX } from "../../packages/pack";

export const PACK_CACHE_BYTES = 128 * 1024 * 1024;
export const PACK_CACHE_FILES = 64;
export const PACK_CACHE_DB = "scrim-packs-v1";
const STORE = "packs";

export interface PackCache {
  read(hash: string): Promise<Uint8Array | null>;
  write(hash: string, bytes: Uint8Array): Promise<void>;
  remove(hash: string): Promise<void>;
}

/** In-memory LRU pack cache (also used as fallback in private windows or headless tests). */
export class MemoryPackCache implements PackCache {
  private readonly files = new Map<string, Uint8Array>();

  constructor(
    private readonly bound = PACK_CACHE_BYTES,
    private readonly count = PACK_CACHE_FILES,
  ) {}

  async read(hash: string): Promise<Uint8Array | null> {
    if (!isPackHash(hash)) return null;
    const bytes = this.files.get(hash);
    if (!bytes) return null;
    this.files.delete(hash);
    this.files.set(hash, bytes);
    return bytes.slice();
  }

  async write(hash: string, bytes: Uint8Array): Promise<void> {
    if (!isPackHash(hash) || bytes.length === 0 || bytes.length > PACK_COMPRESSED_MAX || bytes.length > this.bound || this.count < 1) {
      return;
    }
    this.files.delete(hash);
    let size = bytes.length;
    for (const held of this.files.values()) size += held.length;
    while (this.files.size >= this.count || size > this.bound) {
      const oldest = this.files.keys().next().value;
      if (oldest === undefined) break;
      size -= this.files.get(oldest)!.length;
      this.files.delete(oldest);
    }
    this.files.set(hash, bytes.slice());
  }

  async remove(hash: string): Promise<void> {
    this.files.delete(hash);
  }
}

interface PackEntry {
  key: string;
  bytes: Uint8Array;
  used: number;
}

const isPackEntry = (v: unknown): v is PackEntry => {
  const e = v as Partial<PackEntry> | null;
  return !!e && typeof e.key === "string" && isPackHash(e.key) && e.bytes instanceof Uint8Array && e.bytes.length <= PACK_COMPRESSED_MAX && typeof e.used === "number" && Number.isFinite(e.used);
};

const entryKeyOf = (v: unknown): string | null =>
  v !== null && typeof v === "object" && typeof (v as { key?: unknown }).key === "string" ? (v as { key: string }).key : null;

/** Persistent IndexedDB LRU pack cache (`scrim-packs-v1`, 128 MB cap) backed by an in-memory hot layer. */
export class StoredPackCache implements PackCache {
  private readonly memory = new MemoryPackCache();
  private opened: Promise<IDBDatabase | null> | null = null;

  constructor(private readonly factory: IDBFactory | undefined = globalThis.indexedDB) {}

  private db(): Promise<IDBDatabase | null> {
    return (this.opened ??= new Promise((resolve) => {
      if (!this.factory) return resolve(null);
      try {
        const request = this.factory.open(PACK_CACHE_DB, 1);
        let done = false;
        const answer = (db: IDBDatabase | null): void => {
          if (done) {
            db?.close();
            return;
          }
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
      } catch {
        resolve(null);
      }
    }));
  }

  async read(hash: string): Promise<Uint8Array | null> {
    if (!isPackHash(hash)) return null;
    const held = await this.memory.read(hash);
    if (held) return held;
    const db = await this.db();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE, "readwrite");
        const store = tx.objectStore(STORE);
        const request = store.get(hash);
        let bytes: Uint8Array | null = null;
        request.onsuccess = () => {
          const e: unknown = request.result;
          if (!isPackEntry(e)) return;
          bytes = e.bytes.slice();
          store.put({ ...e, used: Date.now() });
        };
        tx.oncomplete = () => resolve(bytes);
        tx.onerror = tx.onabort = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async write(hash: string, bytes: Uint8Array): Promise<void> {
    if (!isPackHash(hash) || bytes.length === 0 || bytes.length > PACK_COMPRESSED_MAX) return;
    await this.memory.write(hash, bytes);
    const db = await this.db();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE, "readwrite");
        const store = tx.objectStore(STORE);
        const request = store.getAll();
        request.onsuccess = () => {
          const entries: PackEntry[] = [];
          for (const e of request.result as unknown[]) {
            if (isPackEntry(e) && e.key !== hash) entries.push(e);
            else if (entryKeyOf(e) !== null) store.delete(entryKeyOf(e)!);
          }
          entries.sort((a, b) => b.used - a.used || a.key.localeCompare(b.key));
          let total = bytes.length;
          let count = 1;
          for (const e of entries) {
            if (++count > PACK_CACHE_FILES || total + e.bytes.length > PACK_CACHE_BYTES) store.delete(e.key);
            else total += e.bytes.length;
          }
          store.put({ key: hash, bytes: bytes.slice(), used: Date.now() } satisfies PackEntry);
        };
        tx.oncomplete = tx.onerror = tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  async remove(hash: string): Promise<void> {
    await this.memory.remove(hash);
    const db = await this.db();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).delete(hash);
        tx.oncomplete = tx.onerror = tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }
}

export const downloadedPacks: PackCache = new StoredPackCache();
