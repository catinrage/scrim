/**
 * The player's replays, as files in the app's profile (docs/plan D23:
 * `<profile>\replays\`): what the page asks through the bridge
 * (desktop/bridge.ts; src/client/desktop-api.ts `ReplayBridge`) is carried
 * out here — list, read, keep, remove, the path to show in the file manager,
 * and a file the player picked in the app's own dialog copied in.
 *
 * The page names no path, and no file name of its own:
 *
 * - a file is **named by the app**, from the header of what it is given
 *   (src/replay/header.ts `tapeName`: the date, the mode and the map — digits,
 *   lower-case letters and hyphens) — and a name the page hands back is taken
 *   only when it is such a name (`isTapeName`: no separator, no dot but the
 *   extension's, nothing that climbs out of the folder);
 * - what is kept must begin with a replay's header and be as long as that
 *   header says: nothing else is written into the folder;
 * - sizes are capped: a file by `TAPE_FILE_MOST`, the folder by
 *   `FOLDER_FILES` files and `FOLDER_BYTES` in all — a page that keeps asking
 *   fills no disk.
 *
 * No Electron and no file system in here: both are handed in (`ReplayFs`),
 * so it is tested without the app.
 */
import { bodyStart, headerOf, headText, isTapeName, tapeName, TAPE_FILE_MOST, TAPE_HEAD_MOST } from "../src/replay/header";
import type { ReplayFileInfo, ReplayPicked } from "../src/client/desktop-api";

/** The folder's name in the profile. */
export const REPLAYS_DIR = "replays";
/** Files the folder holds at most, and bytes in all (1 GiB): one more is not kept. */
export const FOLDER_FILES = 500;
export const FOLDER_BYTES = 1024 * 1024 * 1024;

/** The file system, as far as the folder uses it (desktop/main.ts hands in Node's; a test its own). */
export interface ReplayFs {
  /** The names in directory `dir` ([]: it is not there). */
  names(dir: string): string[];
  /** The size of the file at `path` (null: there is none, or it is no plain file). */
  size(path: string): number | null;
  /** The file's first bytes, `most` at the most (null: it cannot be read). */
  head(path: string, most: number): Uint8Array | null;
  /** The file's bytes, no more than `most` when given (null: missing, not a plain file, or larger). */
  read(path: string, most?: number): Uint8Array | null;
  /** Write a new file at `path` (its directory made when it is not there). False: it could not be written — or one is there already. */
  write(path: string, bytes: Uint8Array): boolean;
  remove(path: string): boolean;
}

export class ReplayFolder {
  constructor(
    /** The folder itself: `<profile>/replays`. */
    readonly dir: string,
    private readonly fs: ReplayFs,
    /** Joins a directory and a name (the system's own separator). */
    private readonly join: (dir: string, name: string) => string,
  ) {}

  /** The replay files in the folder, by name (a name begins with its date: the newest are last). */
  private names(): string[] {
    return this.fs.names(this.dir).filter(isTapeName).sort();
  }

  /** The path of file `name`, when that is a name the app made (null: it is none — nothing outside the folder is ever named). */
  path(name: unknown): string | null {
    return isTapeName(name) ? this.join(this.dir, name) : null;
  }

  /** The replay files kept — the newest `FOLDER_FILES` by name —, each with its size and its first line. */
  list(): ReplayFileInfo[] {
    const out: ReplayFileInfo[] = [];
    for (const name of this.names().reverse().slice(0, FOLDER_FILES)) {
      const path = this.join(this.dir, name);
      const size = this.fs.size(path);
      const first = size === null ? null : this.fs.head(path, TAPE_HEAD_MOST + 1);
      if (size === null || !first) continue;
      // (A file that does not begin with a replay's header is no replay, whatever it is called: not listed.)
      const head = headText(first);
      if (headerOf(head)) out.push({ name, size, head });
    }
    return out;
  }

  /** Is there a file `name` in the folder? */
  has(name: unknown): boolean {
    const path = this.path(name);
    return path !== null && this.fs.size(path) !== null;
  }

  read(name: unknown): Uint8Array | null {
    const path = this.path(name);
    if (path === null) return null;
    const size = this.fs.size(path);
    if (size === null || size > TAPE_FILE_MOST) return null;
    const bytes = this.fs.read(path, TAPE_FILE_MOST);
    return bytes !== null && bytes.length <= TAPE_FILE_MOST ? bytes : null;
  }

  /**
   * Keep `bytes` as a new file: its name, made of its header — or null: they are no replay file (no header, another
   * length than the header says, too large), or the folder is full.
   */
  save(bytes: unknown): string | null {
    if (!(bytes instanceof Uint8Array) || bytes.length > TAPE_FILE_MOST) return null;
    const start = bodyStart(bytes);
    const header = start < 0 ? null : headerOf(headText(bytes));
    if (!header || bytes.length - start !== header.bytes) return null;
    const names = this.names();
    if (names.length >= FOLDER_FILES) return null;
    let held = bytes.length;
    for (const name of names) held += this.fs.size(this.join(this.dir, name)) ?? 0;
    if (held > FOLDER_BYTES) return null;
    const taken = new Set(names);
    for (let n = 1; n < 1000; n++) {
      const name = tapeName(header, n);
      if (taken.has(name)) continue;
      // (A name of the app's own making, held to the pattern once more before it is a path.)
      const path = this.path(name);
      return path !== null && this.fs.write(path, bytes) ? name : null;
    }
    return null;
  }

  remove(name: unknown): boolean {
    const path = this.path(name);
    return path !== null && this.fs.remove(path);
  }

  /**
   * A file the player picked elsewhere (`path`: the dialog's own answer, never the page's): copied into the folder
   * when it is a replay file — its name there — or why not, in words the player can read.
   */
  take(path: string): NonNullable<ReplayPicked> {
    const size = this.fs.size(path);
    if (size === null) return { refused: "That file could not be read." };
    if (size > TAPE_FILE_MOST) return { refused: `That file is ${(size / 1048576).toFixed(0)} MB: a replay is ${TAPE_FILE_MOST / 1048576} MB at most.` };
    const bytes = this.fs.read(path, TAPE_FILE_MOST);
    if (!bytes || bytes.length > TAPE_FILE_MOST) return { refused: "That file could not be read." };
    const name = this.save(bytes);
    if (name !== null) return { name };
    const start = bodyStart(bytes);
    const header = start < 0 ? null : headerOf(headText(bytes));
    if (!header) return { refused: "That is not a replay file: it does not begin with a replay's header." };
    if (bytes.length - start !== header.bytes) return { refused: "That replay file is cut short, or not the file that was written." };
    return { refused: "The replays folder is full: remove some replays first." };
  }
}
