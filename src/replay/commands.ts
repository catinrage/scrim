/**
 * A tape's commands, packed (src/replay/tape.ts has the file whole): who was
 * given which command from which step on (sim/replay.ts `CommandEntry`), as
 * bytes written once, while the match is played — a player who moves the
 * pointer changes its command every tick, and a list of such records is five
 * times what these bytes are.
 *
 * An entry:
 *
 *   varuint   steps since the entry before
 *   varuint   the soldier
 *   byte      what follows: nothing (no command from here on) — or a command,
 *             with the keys of the soldier's command before, or with its own
 *   [keys]    how many, then each: its place in the tape's key table plus
 *             one — or 0 and the key itself, which joins the table
 *   varuint   which of its keys changed (a bit each; all of them the first time)
 *   values    of those, in order: a small whole number in one byte, a larger
 *             one as a varint, a number exact in 32 bits as four bytes, any
 *             other as eight, null and true and false as a byte, anything
 *             else (a ping, a plan held up) as its JSON
 *
 * So a soldier turning its aim is twenty-two bytes a tick, one holding still
 * nothing, and a command comes back key for key, each number to the bit —
 * the sim is given what it was given (a command is made safe as it is taken,
 * once, live and replayed). The keys are the tape's own: a field a later
 * build adds to a command travels with no word here changed.
 *
 * `unpackCommands` reads bytes it does not trust: it never reads past their
 * end, holds every count against what is left, and says what is wrong
 * (`WireFault`, caught by whoever reads the file).
 */
import { Reader, TEXT, textOf, WireFault, Writer } from "../net/wire/bytes";
import type { Command } from "../sim/command";
import type { CommandEntry, CommandLog } from "../sim/replay";
import { gridState, readGrid, stood, UNIT_MOST, unitOf, writeGrid, type GridState } from "./command-grid";

/**
 * How a tape packs its commands: 1 — each changed value as it is; 2 (what is written now) — each against the same
 * soldier's before it, on the grid the sim's sanitising keeps a command's numbers to (src/replay/command-grid.ts).
 */
export const COMMANDS_FORMAT = 2;

type Rec = Record<string, unknown>;

/** An entry's third byte: no command; a command with keys of its own; one with the keys of the soldier's command before; one that fits no such frame, as its JSON. */
const E = { None: 0, Command: 1, SameKeys: 2, Whole: 3 } as const;
/** A value's tag (a byte from `V.Small` up is a whole number, −32 .. 95, in the tag itself). */
const V = { Null: 0, False: 1, True: 2, Whole: 3, F32: 4, F64: 5, Json: 6, Small: 0x80 } as const;
const SMALL_LEAST = -32;
/** The most keys a command has here (one bit each in the changed mask), and the most the tape's table holds. */
const KEYS_MOST = 30;
const TABLE_MOST = 256;
const KEY_BYTES_MOST = 64;
/** The largest soldier id an entry may name. */
const ID_MOST = 0x7fffffff;

const fault = (what: string): never => {
  throw new WireFault(what);
};

/** Text with its length before it (bytes), as UTF-8. */
function writeText(w: Writer, text: string): void {
  const how = textOf(text) === TEXT.Ascii ? TEXT.Ascii : TEXT.Utf8;
  w.varuint(Writer.textSize(text, how));
  w.text(text, how);
}

/** A value as its JSON (null: JSON has no word for it — a function, a symbol). */
function writeJson(w: Writer, v: unknown): void {
  writeText(w, JSON.stringify(v) ?? "null");
}

function readJson(r: Reader): unknown {
  const text = r.text(r.count(), TEXT.Utf8);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return fault("a value that is no JSON");
  }
}

function writeValue(w: Writer, v: unknown): void {
  if (v === null || v === undefined) return w.u8(V.Null);
  if (v === false) return w.u8(V.False);
  if (v === true) return w.u8(V.True);
  if (typeof v === "number") {
    if (Number.isInteger(v) && !Object.is(v, -0)) {
      if (v >= SMALL_LEAST && v < SMALL_LEAST + 128) return w.u8(V.Small + (v - SMALL_LEAST));
      if (Math.abs(v) < 2 ** 52) {
        w.u8(V.Whole);
        return w.fold(v);
      }
    }
    // (What JSON has no word for — NaN, an infinity — it writes as null: the tape holds a command's JSON image.)
    if (!Number.isFinite(v)) return w.u8(V.Null);
    if (Math.fround(v) === v && !Object.is(v, -0)) {
      w.u8(V.F32);
      return w.f32(v);
    }
    w.u8(V.F64);
    return w.f64(v);
  }
  w.u8(V.Json);
  writeJson(w, v);
}

function readValue(r: Reader): unknown {
  const tag = r.u8();
  if (tag >= V.Small) return tag - V.Small + SMALL_LEAST;
  switch (tag) {
    case V.Null:
      return null;
    case V.False:
      return false;
    case V.True:
      return true;
    case V.Whole:
      return r.fold();
    case V.F32:
      return r.f32();
    case V.F64:
      return r.f64();
    case V.Json:
      return readJson(r);
    default:
      return fault("a value of no kind");
  }
}

/** A recorder's command log, as bytes (see the header). */
export class PackedCommands implements CommandLog {
  private readonly w = new Writer(1 << 12);
  /** Format 2: the values, apart from the entries that frame them (a stream of near-random small numbers, and one that repeats itself: each deflates the better for it). */
  private readonly v = new Writer(1 << 12);
  /** The tape's keys, each at its place (format 2: each written with its unit — src/replay/command-grid.ts). */
  private readonly table = new Map<string, number>();
  /** What each soldier was last given: its keys in order, and the command itself. */
  private readonly last = new Map<number, { keys: readonly string[]; command: Rec; grid: GridState }>();
  private step = 0;
  /** Entries written. */
  count = 0;

  /** `format`: how the values are packed (`COMMANDS_FORMAT`; 1: as the tapes of the first format were). */
  constructor(readonly format: 1 | 2 = COMMANDS_FORMAT) {}

  /** Bytes written so far. */
  get size(): number {
    return this.w.at + this.v.at;
  }

  add(step: number, soldier: number, command: Command | null): void {
    const w = this.w;
    w.varuint(Math.max(0, step - this.step));
    this.step = Math.max(this.step, step);
    w.varuint(soldier);
    this.count++;
    if (command === null) {
      this.last.delete(soldier);
      return w.u8(E.None);
    }
    const c = command as unknown as Rec;
    const keys = Object.keys(c);
    // A command that fits no frame (more keys than a mask has bits, a key that is no plain word): as the value it is.
    if (keys.length > KEYS_MOST || keys.some((k) => k === "__proto__" || k.length > KEY_BYTES_MOST / 4 || textOf(k) !== TEXT.Ascii)) {
      this.last.delete(soldier);
      w.u8(E.Whole);
      return writeJson(w, c);
    }
    const before = this.last.get(soldier);
    const same = before !== undefined && before.keys.length === keys.length && before.keys.every((k, i) => k === keys[i]);
    w.u8(same ? E.SameKeys : E.Command);
    if (!same) {
      w.varuint(keys.length);
      for (const key of keys) {
        const at = this.table.get(key);
        if (at !== undefined) w.varuint(at + 1);
        else {
          w.varuint(0);
          writeText(w, key);
          // (Its unit, as it is first named: the reader takes the tape's word for it, whatever its own build's is.)
          if (this.format === 2) w.varuint(unitOf(key));
          if (this.table.size < TABLE_MOST) this.table.set(key, this.table.size);
        }
      }
    }
    let changed = 0;
    for (let i = 0; i < keys.length; i++) if (!same || !Object.is(c[keys[i]!], before!.command[keys[i]!]) || typeof c[keys[i]!] === "object") changed |= 1 << i;
    w.varuint(changed >>> 0);
    // (A soldier's guess goes on while its keys stand; new keys start it afresh.)
    const grid = same ? before!.grid : gridState(keys.map(unitOf));
    for (let i = 0; i < keys.length; i++) {
      if ((changed & (1 << i)) === 0) stood(grid, i);
      else if (this.format === 2) writeGrid(this.v, c[keys[i]!], grid, i);
      else writeValue(w, c[keys[i]!]);
    }
    this.last.set(soldier, { keys, command: c, grid });
  }

  /** What was written, as bytes of its own. */
  bytes(): Uint8Array<ArrayBuffer> {
    if (this.format === 1 || this.w.at === 0) return this.w.take();
    // (Format 2: the entries' length, the entries, then the values.)
    const lead = new Writer(8);
    lead.varuint(this.w.at);
    const out = new Uint8Array(lead.at + this.w.at + this.v.at);
    out.set(lead.bytes.subarray(0, lead.at));
    out.set(this.w.bytes.subarray(0, this.w.at), lead.at);
    out.set(this.v.bytes.subarray(0, this.v.at), lead.at + this.w.at);
    return out;
  }

  list(): CommandEntry[] {
    return unpackCommands(this.bytes(), Number.MAX_SAFE_INTEGER, this.format);
  }
}

/**
 * The entries `bytes` hold, in order — every step within 1 .. `steps`, none before the one before it. Throws a
 * `WireFault`, saying what is wrong, for bytes that are no command log.
 */
export function unpackCommands(bytes: Uint8Array, steps: number, format: 1 | 2 = COMMANDS_FORMAT): CommandEntry[] {
  // (Format 2: the entries, then the values they frame — read side by side.)
  let r = new Reader(bytes);
  let rv = r;
  if (format === 2 && bytes.length > 0) {
    const size = r.count();
    rv = new Reader(bytes.subarray(r.at + size));
    r = new Reader(bytes.subarray(r.at, r.at + size));
  }
  const table: string[] = [];
  /** Each key's unit, as the tape named it (format 2). */
  const unitBy = new Map<string, number>();
  const last = new Map<number, { keys: readonly string[]; command: Rec; grid: GridState }>();
  const out: CommandEntry[] = [];
  let step = 0;
  while (r.left > 0) {
    step += r.varuint();
    if (step < 1 || step > steps) fault("a command out of step");
    const soldier = r.varuint();
    if (soldier > ID_MOST) fault("a command for nobody");
    const kind = r.u8();
    if (kind === E.None) {
      last.delete(soldier);
      out.push([step, soldier, null]);
      continue;
    }
    if (kind === E.Whole) {
      const command = readJson(r);
      if (command === null || typeof command !== "object" || Array.isArray(command)) fault("a command that is none");
      last.delete(soldier);
      out.push([step, soldier, command as Command]);
      continue;
    }
    const before = last.get(soldier);
    let keys: readonly string[];
    if (kind === E.SameKeys) {
      if (!before) return fault("a command that stands to none before it");
      keys = before.keys;
    } else if (kind === E.Command) {
      const n = r.varuint();
      if (n > KEYS_MOST || n > r.left) fault("a command of too many keys");
      const own: string[] = [];
      for (let i = 0; i < n; i++) {
        const place = r.varuint();
        if (place > 0) {
          const key = table[place - 1];
          if (key === undefined) return fault("a key the tape has not named");
          own.push(key);
          continue;
        }
        const size = r.varuint();
        if (size < 1 || size > KEY_BYTES_MOST) fault("a key of no length a key has");
        const key = r.text(size, TEXT.Utf8);
        if (key === "__proto__" || own.includes(key)) fault("a key no command has");
        const unit = format === 2 ? r.varuint() : 0;
        if (unit > UNIT_MOST) fault("a key of a unit no grid has");
        unitBy.set(key, unit);
        if (table.length < TABLE_MOST) table.push(key);
        own.push(key);
      }
      if (new Set(own).size !== own.length) fault("a key given twice");
      keys = own;
    } else return fault("an entry of no kind");
    const changed = r.varuint();
    if (changed >= 2 ** keys.length) fault("a change to a key the command has not");
    const command: Rec = {};
    const grid = kind === E.SameKeys ? before!.grid : gridState(keys.map((k) => unitBy.get(k) ?? 0));
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i]!;
      if ((changed & (1 << i)) !== 0) command[key] = format === 2 ? readGrid(rv, grid, i) : readValue(r);
      else if (kind === E.SameKeys) {
        command[key] = before!.command[key];
        stood(grid, i);
      } else fault("a new key with no value");
    }
    last.set(soldier, { keys, command, grid });
    out.push([step, soldier, command as unknown as Command]);
  }
  if (rv !== r && rv.left > 0) fault("more values than its commands have");
  return out;
}
