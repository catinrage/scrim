/**
 * A server's replays (docs/plan D23: "a server records every match as a small replay file"): the files in its
 * folder (`replays/` beside it unless `--replays` names another), newest first, each known by its header
 * (src/replay/header.ts) — what was played, when, how it ended — and, for the files this run of the server wrote, who
 * played in it: the players a guest may fetch its own by (server/admin/runs-replays.ts).
 *
 * - **Written** as its matches end (server/taping.ts): a sitting's file is written again under the same name as it
 *   grows (a mode that plays match after match), one write at a time.
 * - **Rotated**: of the files in the folder only the newest `sv.replays_keep` stay; the oldest go as a new one comes
 *   (0: none are written at all).
 * - **Names** are the store's own (`tapeName`: a date, a mode, a map — no path, nothing that climbs out of the
 *   folder), made here from a header; a name a line of the console gives is looked up among them, never used as a path.
 *
 * The disk is handed in (`ReplayDisk`: server/replay-disk.ts on Bun's, a test its own). Its answers are checked as
 * any file is: a file that does not begin with a replay's header is no replay, whatever its name.
 */
import { headerOf, headText, isTapeName, tapeName, TAPE_FILE_MOST, TAPE_HEAD_MOST, type TapeHeader } from "../src/replay/header";

/** The folder as far as the server uses it: a name is always a store's (`isTapeName`), never a path. */
export interface ReplayDisk {
  /** The names in the folder ([]: there is none yet). */
  names(): string[];
  /** File `name`'s first `most` bytes (null: none, or it cannot be read). */
  head(name: string, most: number): Uint8Array | null;
  /** File `name`'s size (null: none). */
  size(name: string): number | null;
  read(name: string): Promise<Uint8Array | null>;
  /** Write file `name` whole, in place of whatever was there (the folder made if it is not). False: it could not be. */
  write(name: string, bytes: Uint8Array): Promise<boolean>;
  remove(name: string): boolean;
}

/** A replay of the server's. */
export interface ServerTape {
  readonly name: string;
  readonly size: number;
  readonly header: TapeHeader;
  /** Who played in it (src/server/admin: a player's key — its address and its name), as this run knows it; empty for a file of an earlier run. */
  readonly players: ReadonlySet<string>;
}

export interface ReplaysOptions {
  /** How many files the folder keeps (`sv.replays_keep`, as it stands when asked; 0: none are written). */
  keep(): number;
  /** A line of the server's log. */
  log(line: string): void;
}

const when = (h: TapeHeader): number => Date.parse(h.date);
/** Newest first; of two of one second, the one named later first (as the page's store: client/replays/store.ts). */
const newestFirst = (a: ServerTape, b: ServerTape): number => when(b.header) - when(a.header) || b.name.length - a.name.length || (a.name < b.name ? 1 : a.name > b.name ? -1 : 0);

const NO_PLAYERS: ReadonlySet<string> = new Set();

export class ServerReplays {
  private tapes: ServerTape[] = [];
  /** What is being written: the next write waits for it. */
  private busy: Promise<unknown> = Promise.resolve();

  /** `disk` null: the server keeps no folder (`--replays=off`) — what it records is fetched while its sitting runs, and nothing is written. */
  constructor(
    private readonly disk: ReplayDisk | null,
    private readonly o: ReplaysOptions,
  ) {
    if (!disk) return;
    for (const name of disk.names()) {
      if (!isTapeName(name)) continue;
      const size = disk.size(name);
      const head = size === null || size > TAPE_FILE_MOST ? null : disk.head(name, TAPE_HEAD_MOST + 1);
      const header = head ? headerOf(headText(head)) : null;
      if (header && size !== null) this.tapes.push({ name, size, header, players: NO_PLAYERS });
    }
    this.tapes.sort(newestFirst);
  }

  /** It writes files (it has a folder, and keeps some). */
  get writes(): boolean {
    return this.disk !== null && this.keep > 0;
  }

  private get keep(): number {
    const n = Number(this.o.keep());
    return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  }

  /** The files kept, newest first. */
  get all(): readonly ServerTape[] {
    return this.tapes;
  }

  /**
   * The replay `which` names: its place in the list (1: the newest, as `replays` prints it), or its file's name — with
   * or without the extension, or the start of one name alone. Null: none, or more than one.
   */
  find(which: string): ServerTape | null {
    const text = which.trim().toLowerCase();
    if (/^\d{1,4}$/.test(text)) return this.tapes[Number(text) - 1] ?? null;
    const exact = this.tapes.find((t) => t.name === text || t.name === `${text}.scrim-replay`);
    if (exact) return exact;
    const starts = this.tapes.filter((t) => t.name.startsWith(text));
    return starts.length === 1 ? starts[0]! : null;
  }

  /** The bytes of `tape` (null: they could not be read — gone since, or no longer a replay of that size). */
  async read(tape: ServerTape): Promise<Uint8Array | null> {
    if (!this.disk || !isTapeName(tape.name)) return null;
    const bytes = await this.disk.read(tape.name).catch(() => null);
    return bytes instanceof Uint8Array && bytes.length <= TAPE_FILE_MOST ? bytes : null;
  }

  /**
   * Write `bytes` — a replay file whose header is `header` — as `name` (null: a new file, named from its header), with
   * who played in it. The name it is kept under (at once; the write follows, one at a time) — or null: it is not
   * written (no folder, none kept). The oldest past `sv.replays_keep` go.
   */
  write(bytes: Uint8Array, header: TapeHeader, name: string | null, players: ReadonlySet<string>): string | null {
    const disk = this.disk;
    if (!disk || this.keep <= 0) return null;
    const taken = new Set(this.tapes.map((t) => t.name));
    let as = name !== null && isTapeName(name) ? name : null;
    for (let n = 1; as === null && n < 1000; n++) if (!taken.has(tapeName(header, n))) as = tapeName(header, n);
    if (as === null) return null;
    const tape: ServerTape = { name: as, size: bytes.length, header, players: new Set(players) };
    this.tapes = [tape, ...this.tapes.filter((t) => t.name !== as)].sort(newestFirst);
    const file = as;
    const copy = bytes.slice();
    this.busy = this.busy
      .then(() => disk.write(file, copy))
      .then((ok) => {
        if (!ok) this.o.log(`replays: ${file} could not be written`);
      })
      .catch(() => this.o.log(`replays: ${file} could not be written`));
    this.rotate(file);
    return file;
  }

  /** Wait for `work` too before saying every write is done (a file still being made: server/taping.ts). */
  track(work: Promise<unknown>): void {
    this.busy = Promise.all([this.busy, work.catch(() => undefined)]);
  }

  /** Every write asked for is done — those asked for while it waited too (tests; a server that stops waits for it). */
  async settled(): Promise<void> {
    for (let seen: Promise<unknown> | null = null; seen !== this.busy; ) {
      seen = this.busy;
      await seen;
    }
  }

  /** The oldest past the count kept go — never `spare` (the file being written). */
  private rotate(spare: string): void {
    const keep = Math.max(1, this.keep);
    const old = this.tapes.slice(keep).filter((t) => t.name !== spare);
    for (const tape of old) {
      this.tapes = this.tapes.filter((t) => t !== tape);
      // (After what is being written: a file is never taken away under its own write.)
      this.busy = this.busy.then(() => this.disk?.remove(tape.name));
    }
  }
}
