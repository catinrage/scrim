/**
 * A browser's page keeps its replays in its origin's private storage
 * (client/replays/store.ts has the store's face; docs/plan D23): the origin
 * private file system — a folder only this origin's pages see, `replays/` in
 * it, a file a tape under a name made of its header. A page that is given no
 * such storage (a private window, a browser without it) keeps them in memory,
 * and the list says they go with the page.
 *
 * Out of the page a tape goes as a download (`downloadTape`), and comes in
 * as a file the player picks (`uploadTape`): the browser's own dialogs, a
 * file never named by the page.
 */
import { isTapeName, TAPE_EXT, TAPE_FILE_MOST, TAPE_HEAD_MOST } from "../../replay/header";
import { freeName, MemoryTapes, type TapeFile, type TapeFiles } from "./store";

/** A file of the origin's private storage, as far as this reads it. */
export interface StoredFile {
  getFile(): Promise<{ readonly size: number; slice(start: number, end: number): { text(): Promise<string> }; arrayBuffer(): Promise<ArrayBuffer> }>;
  createWritable(): Promise<{ write(data: Uint8Array<ArrayBuffer>): Promise<void>; close(): Promise<void> }>;
}

/** A folder of it. */
export interface StoredFolder {
  keys(): AsyncIterable<string>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<StoredFile>;
  removeEntry(name: string): Promise<void>;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<StoredFolder>;
}

/** The folder's name in the origin's storage. */
export const REPLAYS_FOLDER = "replays";
/** Files a folder holds at most: one more is not kept. */
export const FOLDER_MOST = 500;

/** Tapes in a folder of the origin's private storage. */
export class StoredTapes implements TapeFiles {
  constructor(private readonly folder: StoredFolder) {}

  private async names(): Promise<string[]> {
    const out: string[] = [];
    for await (const name of this.folder.keys()) if (isTapeName(name)) out.push(name);
    return out;
  }

  async list(): Promise<TapeFile[]> {
    const out: TapeFile[] = [];
    // (The newest by name — a name begins with its date — where the folder holds more than a list shows.)
    for (const name of (await this.names()).sort().reverse().slice(0, FOLDER_MOST)) {
      try {
        const file = await (await this.folder.getFileHandle(name)).getFile();
        const head = await file.slice(0, TAPE_HEAD_MOST + 1).text();
        const end = head.indexOf("\n");
        out.push({ name, size: file.size, head: end < 0 ? head : head.slice(0, end) });
      } catch {
        // (Gone since it was listed, or not to be read: not a tape of the list.)
      }
    }
    return out;
  }

  async read(name: string): Promise<Uint8Array | null> {
    if (!isTapeName(name)) return null;
    try {
      const file = await (await this.folder.getFileHandle(name)).getFile();
      if (file.size > TAPE_FILE_MOST) return null;
      return new Uint8Array(await file.arrayBuffer());
    } catch {
      return null;
    }
  }

  async save(bytes: Uint8Array): Promise<string | null> {
    if (bytes.length > TAPE_FILE_MOST) return null;
    const taken = new Set(await this.names());
    if (taken.size >= FOLDER_MOST) return null;
    const name = freeName(bytes, (n) => taken.has(n));
    if (name === null) return null;
    try {
      const out = await (await this.folder.getFileHandle(name, { create: true })).createWritable();
      // (A copy in a buffer of its own: what is written is not a view into someone else's.)
      await out.write(new Uint8Array(bytes));
      await out.close();
      return name;
    } catch {
      // (Half written: it is not left behind.)
      await this.folder.removeEntry(name).catch(() => {});
      return null;
    }
  }

  async remove(name: string): Promise<boolean> {
    if (!isTapeName(name)) return false;
    try {
      await this.folder.removeEntry(name);
      return true;
    } catch {
      return false;
    }
  }
}

/** The page's storage, as far as this asks it (`navigator.storage`). */
interface StorageRoot {
  getDirectory?(): Promise<StoredFolder>;
}

/**
 * Where this browser's page keeps its tapes: the origin's private storage when the page is given one — else memory,
 * for as long as the page lives (`TapeFiles.fleeting`). Never throws: a storage that fails is no storage.
 */
export async function browserTapes(storage: StorageRoot | undefined = typeof navigator === "undefined" ? undefined : (navigator.storage as unknown as StorageRoot | undefined)): Promise<TapeFiles> {
  try {
    if (!storage?.getDirectory) return new MemoryTapes();
    const root = await storage.getDirectory();
    return new StoredTapes(await root.getDirectoryHandle(REPLAYS_FOLDER, { create: true }));
  } catch {
    return new MemoryTapes();
  }
}

/** A back that is made later (the origin's storage answers in a moment): what is asked of it meanwhile waits for it. */
export function laterTapes(made: Promise<TapeFiles>): TapeFiles {
  let known: TapeFiles | null = null;
  void made.then((files) => (known = files));
  return {
    list: async () => (await made).list(),
    read: async (name) => (await made).read(name),
    save: async (bytes) => (await made).save(bytes),
    remove: async (name) => (await made).remove(name),
    // (Until it is known, it may be either: said once it is.)
    get fleeting() {
      return known?.fleeting === true;
    },
  };
}

/** `bytes` as base64 (a few thousand at a time: an argument list has its limits). */
export function base64Of(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x6000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x6000));
  return btoa(binary);
}

/**
 * Hand `bytes` to the player as a file named `name`: the browser's own download, from a link whose address is the
 * file itself (`data:` — the page's policy grants no `blob:`, and a download needs none: it loads nothing into the
 * page). False where there is no page to do it from.
 */
export function downloadTape(name: string, bytes: Uint8Array): boolean {
  if (typeof document === "undefined" || typeof btoa !== "function") return false;
  const link = document.createElement("a");
  link.href = `data:application/octet-stream;base64,${base64Of(bytes)}`;
  link.download = isTapeName(name) ? name : `replay${TAPE_EXT}`;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  return true;
}

/** Ask the player for a replay file: the browser's own picker. Its bytes; null: none was picked, it is too large, or it could not be read. */
export function uploadTape(): Promise<Uint8Array | null> {
  if (typeof document === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = TAPE_EXT;
    input.hidden = true;
    let done = false;
    const answer = (bytes: Uint8Array | null): void => {
      if (done) return;
      done = true;
      input.remove();
      resolve(bytes);
    };
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      // (One of absurd size is not read at all: a few bytes over the most are enough to have it refused by its size.)
      if (!file) return answer(null);
      void file
        .slice(0, TAPE_FILE_MOST + 1)
        .arrayBuffer()
        .then(
          (buffer) => answer(new Uint8Array(buffer)),
          () => answer(null),
        );
    });
    input.addEventListener("cancel", () => answer(null));
    document.body.append(input);
    input.click();
  });
}
