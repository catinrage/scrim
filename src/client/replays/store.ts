/**
 * Where a player's replays are kept (docs/plan D23): one face for the page —
 * list, open, save, keep, remove, bring one in, hand one out, show it in the
 * file manager — over two backs:
 *
 * - **the desktop app** keeps them as files in its profile folder
 *   (`replays/`), reached through its bridge (client/replays/desktop.ts;
 *   desktop/replays.ts on the app's side): the page never names a path — a
 *   file is known by a name the app made;
 * - **a browser's page** keeps them in its origin's private storage
 *   (client/replays/browser.ts), and hands one out as a download, takes one
 *   in as an upload.
 *
 * A back (`TapeFiles`) only holds bytes under names; everything a replay is
 * — its header, whether it plays here, the bound on how many are kept by
 * themselves — is this face's, and the same over both. What a back hands
 * over is untrusted data all the same: a name that is none, a header that is
 * none, bytes that are no replay are passed over or refused with a sentence.
 *
 * **Kept by themselves, and by hand.** A match's tape is kept as it ends, by
 * itself (`save(bytes, false)`): of those only the newest are kept — as many
 * as the player's setting says (`bound`), the oldest going. One the player
 * kept by hand (`record`, an import, Keep) stays until it is removed.
 */
import { headerOf, isTapeName, tapeName, TAPE_FILE_MOST, type TapeHeader } from "../../replay/header";
import { decodeTape, headerProblems, reheadTape, type TapeMark } from "../../replay/tape";
import { mapById } from "../../maps";
import { parseReplay, replayMatch, replayProblems, type Replay } from "../../sim/replay";

/** Does the sim take the state `replay` begins at (its match made, the state loaded, a step taken)? */
function startTakes(replay: Replay): boolean {
  try {
    replayMatch(replay, mapById).sim.step(new Map());
    return true;
  } catch {
    return false;
  }
}

/** A file as a back lists it: its name, its size, and its first line. */
export interface TapeFile {
  readonly name: string;
  readonly size: number;
  /** The file's first line as text (its header: src/replay/header.ts), or what there is of it. */
  readonly head: string;
}

/** What a back answers a file the player picked elsewhere: the name it was kept under, why it was not, or null — none was picked. */
export type Picked = { readonly name: string; readonly refused?: undefined } | { readonly refused: string; readonly name?: undefined } | null;

/** Where tapes are kept as bytes under names (see the header). Every name is one the back made (`isTapeName`). */
export interface TapeFiles {
  /** The files kept, in any order. */
  list(): Promise<readonly TapeFile[]>;
  /** A file's bytes; null: there is none of that name, or it could not be read. */
  read(name: string): Promise<Uint8Array | null>;
  /** Keep `bytes` as a new file: the name the back gave it; null: it was not kept. */
  save(bytes: Uint8Array): Promise<string | null>;
  remove(name: string): Promise<boolean>;
  /** Show the file in the system's file manager; absent: this back has no folder to show. */
  reveal?(name: string): Promise<boolean>;
  /** Let the player pick a replay file elsewhere, and keep a copy of it (the app's own dialog); absent: the page asks for an upload. */
  pick?(): Promise<Picked>;
  /** What is kept lasts no longer than the page (a browser that gave no storage): said beside the list. */
  readonly fleeting?: boolean;
}

/** A tape as a list shows it. */
export interface TapeEntry {
  readonly name: string;
  readonly size: number;
  readonly header: TapeHeader;
  /** Why it would not play here as it was recorded — another build's — in a sentence; null: it plays. */
  readonly problem: string | null;
}

/** A tape opened to be watched (`header` null: a replay as plain JSON, which has none) — or why it cannot be. */
export type OpenedTape = { readonly name: string; readonly header: TapeHeader | null; readonly replay: Replay; readonly marks: readonly TapeMark[]; readonly refused?: undefined } | { readonly refused: string; readonly replay?: undefined };

/** What keeping a tape answers: its entry in the list, or why it was not kept. */
export type Saved = (TapeEntry & { readonly refused?: undefined }) | { readonly refused: string; readonly name?: undefined };

export interface StoreOptions {
  /** How many tapes are kept by themselves (the player's setting: client/config `game.replays_kept`); 0: none. */
  bound(): number;
  /** Hand `bytes` to the player as a file named `name` (a browser's download); absent: this page has no such way. */
  download?(name: string, bytes: Uint8Array): boolean;
  /** Ask the player for a file (a browser's upload): its bytes; null: none was given. Absent: the back picks (`TapeFiles.pick`), or nobody does. */
  upload?(): Promise<Uint8Array | null>;
}

/** The most tapes a list shows: the newest. */
export const TAPES_SHOWN = 200;

const when = (header: TapeHeader): number => Date.parse(header.date);
/**
 * Newest first; of two that began in the same second — two tapes of one match — the one named later first: a name
 * with a number after it (`tapeName`: "-2", "-10") is later than the one without, and a higher number later still.
 */
const newestFirst = (a: TapeEntry, b: TapeEntry): number => when(b.header) - when(a.header) || b.name.length - a.name.length || (a.name < b.name ? 1 : a.name > b.name ? -1 : 0);

export class ReplayStore {
  /** The tapes as they were last listed (the console's completion reads them without asking the back again). */
  known: readonly TapeEntry[] = [];

  constructor(
    private readonly files: TapeFiles,
    private readonly o: StoreOptions,
  ) {}

  /** What this page can do with a tape besides watching it: show it in the file manager, hand it out as a file, bring one in. */
  get can(): { readonly reveal: boolean; readonly export: boolean; readonly import: boolean } {
    return { reveal: this.files.reveal !== undefined, export: this.o.download !== undefined, import: this.files.pick !== undefined || this.o.upload !== undefined };
  }

  /** What is kept lasts no longer than the page. */
  get fleeting(): boolean {
    return this.files.fleeting === true;
  }

  /** How many tapes are kept by themselves, as the player's setting says now (0: none). */
  get bound(): number {
    const n = Number(this.o.bound());
    return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  }

  /** The tapes kept, newest first: every file of the back that is a replay's (by its name and its header). */
  async list(): Promise<readonly TapeEntry[]> {
    let files: readonly TapeFile[];
    try {
      files = await this.files.list();
    } catch {
      files = [];
    }
    const out: TapeEntry[] = [];
    if (Array.isArray(files)) for (const file of files) {
      const entry = entryOf(file);
      if (entry) out.push(entry);
    }
    out.sort(newestFirst);
    this.known = out.slice(0, TAPES_SHOWN);
    return this.known;
  }

  /** The tape `name`, read and checked, to be watched — or why it cannot be: it is gone, it is no replay, or another build's content made it. */
  async open(name: string): Promise<OpenedTape> {
    if (!isTapeName(name)) return { refused: "There is no such replay." };
    let bytes: Uint8Array | null;
    try {
      bytes = await this.files.read(name);
    } catch {
      bytes = null;
    }
    if (!(bytes instanceof Uint8Array)) return { refused: "This replay is no longer there." };
    return openBytes(bytes, name);
  }

  /**
   * Keep `bytes` — a replay file — `kept`: by the player's hand (it stays), or by itself (false: one of the newest
   * `bound`, the oldest of those going). Refused, saying why, when they are no replay; where the bound is none, a
   * tape kept by itself is not kept at all.
   */
  async save(bytes: Uint8Array, kept: boolean): Promise<Saved> {
    const read = await decodeTape(bytes);
    if (read.refused !== undefined) return { refused: read.refused };
    if (!kept && this.bound <= 0) return { refused: "No replays are kept by themselves (Settings › Game › Replays kept)." };
    const file = read.header.kept === kept ? bytes : reheadTape(bytes, { kept })!;
    let name: string | null;
    try {
      name = await this.files.save(file);
    } catch {
      name = null;
    }
    if (!isTapeName(name)) return { refused: "The replay could not be kept: there is no room for it, or its folder cannot be written to." };
    const entry: TapeEntry = { name, size: file.length, header: { ...read.header, kept }, problem: read.problems[0] ?? null };
    if (!kept) await this.prune();
    else await this.list();
    return entry;
  }

  /** Keep the tape `name` by hand (`kept`), or let it be one of those kept by themselves again: its file under a header that says so. Null: it is gone. */
  async keep(name: string, kept: boolean): Promise<TapeEntry | null> {
    if (!isTapeName(name)) return null;
    const bytes = await this.files.read(name).catch(() => null);
    if (!(bytes instanceof Uint8Array)) return null;
    const file = reheadTape(bytes, { kept });
    const header = file ? headerOf(headOf(file)) : null;
    if (!file || !header) return null;
    const saved = await this.files.save(file).catch(() => null);
    if (!isTapeName(saved)) return null;
    // (The same name: the back wrote over it — nothing to take away.)
    if (saved !== name) await this.files.remove(name).catch(() => false);
    await this.list();
    return { name: saved, size: file.length, header, problem: headerProblems(header)[0] ?? null };
  }

  async remove(name: string): Promise<boolean> {
    if (!isTapeName(name)) return false;
    const gone = await this.files.remove(name).catch(() => false);
    this.known = this.known.filter((e) => e.name !== name);
    return gone === true;
  }

  /** Show the tape's file in the system's file manager (false: this page cannot, or it is gone). */
  async reveal(name: string): Promise<boolean> {
    if (!isTapeName(name) || !this.files.reveal) return false;
    return (await this.files.reveal(name).catch(() => false)) === true;
  }

  /** Hand the tape out as a file the player keeps elsewhere (a download). False: this page cannot, or it is gone. */
  async export(name: string): Promise<boolean> {
    if (!isTapeName(name) || !this.o.download) return false;
    const bytes = await this.files.read(name).catch(() => null);
    return bytes instanceof Uint8Array && this.o.download(name, bytes);
  }

  /**
   * Bring in a replay file the player picks elsewhere: kept by hand. Its entry; why it was refused; or null: none
   * was picked.
   */
  async import(): Promise<Saved | null> {
    if (this.files.pick) {
      const picked = await this.files.pick().catch(() => null);
      if (!picked) return null;
      if (picked.refused !== undefined) return { refused: picked.refused };
      if (!isTapeName(picked.name)) return { refused: "The file could not be brought in." };
      // (What the app copied is read here as any file is: a replay, or refused — and then it does not stay.)
      const bytes = await this.files.read(picked.name).catch(() => null);
      const read = bytes instanceof Uint8Array ? await decodeTape(bytes) : { refused: "The file could not be read." };
      if (read.refused !== undefined) {
        await this.files.remove(picked.name).catch(() => false);
        return { refused: read.refused };
      }
      return (await this.keep(picked.name, true)) ?? { refused: "The file could not be kept." };
    }
    if (!this.o.upload) return null;
    const bytes = await this.o.upload().catch(() => null);
    if (!(bytes instanceof Uint8Array)) return null;
    if (bytes.length > TAPE_FILE_MOST) return { refused: (await decodeTape(bytes)).refused ?? "The file is too large." };
    return this.save(bytes, true);
  }

  /** Of the tapes kept by themselves, the oldest past the bound go. */
  private async prune(): Promise<void> {
    const all = await this.list();
    const own = all.filter((e) => !e.header.kept);
    for (const old of own.slice(this.bound)) await this.remove(old.name);
  }
}

/** A back's file as a list shows it; null: its name or its first line is not a replay's. */
export function entryOf(file: TapeFile): TapeEntry | null {
  if (file === null || typeof file !== "object" || !isTapeName(file.name) || typeof file.head !== "string") return null;
  const header = headerOf(file.head);
  if (!header) return null;
  const size = typeof file.size === "number" && Number.isFinite(file.size) && file.size >= 0 ? file.size : 0;
  return { name: file.name, size, header, problem: headerProblems(header)[0] ?? null };
}

/** `bytes` as a tape to watch (a file of the store's, one fetched, one dropped in): refused when they are no replay, or one another build's content made. */
export async function openBytes(bytes: Uint8Array, name = ""): Promise<OpenedTape> {
  const read = await decodeTape(bytes);
  if (read.refused !== undefined) return { refused: read.refused };
  if (read.problems.length > 0) return { refused: `${read.problems[0]} It would not play as it was recorded.` };
  // (A replay that begins at a state of its own — a server's next match — is made once here, in a guard: a state nobody
  // vouches for that the sim cannot take is refused now, not thrown as the match is made.)
  if (read.replay.start && !startTakes(read.replay)) return { refused: "This replay file is damaged: the state it begins at is not one the game can take." };
  return { name, header: read.header, replay: read.replay, marks: read.marks };
}

/**
 * A tape to watch from a file's bytes, whichever kind of file it is: a replay file (src/replay/tape.ts) — or a replay
 * as plain JSON (sim/replay.ts `encodeReplay`: what a tool writes, with no header and no marks). Refused, in a
 * sentence, when it is neither, or would not play here as it was recorded.
 */
export async function tapeFromBytes(bytes: Uint8Array, name = ""): Promise<OpenedTape> {
  // (A replay file's first line is its header; a JSON replay is one object, and says its format first.)
  if (bytes.length > TAPE_FILE_MOST || bytes[0] !== 0x7b || headerOf(headOf(bytes))) return openBytes(bytes, name);
  try {
    const replay = parseReplay(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    const problems = replayProblems(replay);
    if (problems.length > 0) return { refused: `This replay was ${problems[0]}: it would not play as it was recorded.` };
    return { name, header: null, replay, marks: [] };
  } catch {
    return openBytes(bytes, name);
  }
}

/** A back that keeps its files in memory: a test's, and a browser's page that was given no storage (what it keeps goes with the page). */
export class MemoryTapes implements TapeFiles {
  private readonly held = new Map<string, Uint8Array>();

  /** `fleeting`: what it keeps goes with the page, and the list says so (false: nothing is said — the shot harness's page). */
  constructor(readonly fleeting = true) {}

  /** The names kept (tests). */
  get names(): string[] {
    return [...this.held.keys()];
  }

  async list(): Promise<TapeFile[]> {
    return [...this.held].map(([name, bytes]) => ({ name, size: bytes.length, head: headOf(bytes) }));
  }

  async read(name: string): Promise<Uint8Array | null> {
    return this.held.get(name)?.slice() ?? null;
  }

  async save(bytes: Uint8Array): Promise<string | null> {
    const name = freeName(bytes, (n) => this.held.has(n));
    if (name === null) return null;
    this.held.set(name, bytes.slice());
    return name;
  }

  async remove(name: string): Promise<boolean> {
    return this.held.delete(name);
  }
}

/** A file's first line as text, as a listing hands it over (what there is of it: the face judges it). */
export function headOf(bytes: Uint8Array): string {
  const end = bytes.indexOf(0x0a);
  return new TextDecoder().decode(bytes.subarray(0, end < 0 ? Math.min(bytes.length, 4097) : Math.min(end, 4097)));
}

/** The name a back keeps `bytes` under — made of their header, the first that is not `taken` —; null: they have no replay's header. */
export function freeName(bytes: Uint8Array, taken: (name: string) => boolean): string | null {
  const header = headerOf(headOf(bytes));
  if (!header) return null;
  for (let n = 1; n < 1000; n++) {
    const name = tapeName(header, n);
    if (!taken(name)) return name;
  }
  return null;
}
