/**
 * A command's values as a tape of format 2 writes them (src/replay/commands.ts): each against the same soldier's
 * value of the same key before it — a hand on a mouse moves the aim a little each tick, and steadily.
 *
 * Each key has its unit (`unitOf`: 2⁻ᵘ — the grid the sim's own sanitising holds that field to, sim/command.ts: the
 * aim's turn, its reach, the move, a rewind; 1 for any other), written in the tape as the key is first named. A number
 * on its key's grid is its place there, written as how far it is from where the last two places said it would be
 * (`k − (k₁ + (k₁ − k₂))`: the second difference), folded, a varint with its low bit clear — a steady turn is a byte.
 * Anything else — another number, null, true, false, a record — is a varint with its low bit set saying which, and
 * the value itself; it starts the soldier's guess afresh.
 *
 * Both ends keep the same guess (`GridState`): a value written moves it, a value left out (not changed) says the hand
 * stood still. Every number comes back to the bit: a place times a power of two is exact.
 */
import { Reader, TEXT, textOf, WireFault, Writer } from "../net/wire/bytes";
import { AIM_REACH_GRID, AIM_TURN_GRID, MOVE_GRID, REWIND_GRID } from "../sim/command";

/** The largest place a number may have on its grid and still be written as one (|k|; well within a varint's reach). */
const GRID_MOST = 2 ** 47;
/** The finest unit a tape may name for a key: 2⁻³⁰. */
export const UNIT_MOST = 30;
/** Each key's unit, as this build writes it (the reader takes the tape's own): the grids of sim/command.ts. */
const UNITS: Readonly<Record<string, number>> = { aimAngle: Math.log2(AIM_TURN_GRID), aimDist: Math.log2(AIM_REACH_GRID), aimZ: Math.log2(AIM_REACH_GRID), moveX: Math.log2(MOVE_GRID), moveY: Math.log2(MOVE_GRID), rewind: Math.log2(REWIND_GRID) };

/** The unit a key is written in (u: 2⁻ᵘ; 0: whole numbers). */
export const unitOf = (key: string): number => (Object.hasOwn(UNITS, key) ? UNITS[key]! : 0);
/** What a value that is no place on the grid is (its varint's value, the low bit set). */
const T = { Null: 0, False: 1, True: 2, Number: 3, Json: 4 } as const;

/**
 * What both ends guess of a soldier's command, a key at a time: its unit's scale (2ᵘ), the last place on the grid
 * (null: none), how far it moved last, where it has been on the whole (`m`, a running mean) — and how well each of
 * three guesses has done of late (`c`: the second difference, the place before, the running mean). The guess is the
 * one that has done best: a hand's steady turn is the first's, a picture's age that wobbles round a mean is the
 * last's. Whole numbers all: both ends reckon them alike, to the bit.
 */
export interface GridState {
  readonly scale: readonly number[];
  readonly k: (number | null)[];
  readonly d: number[];
  readonly m: number[];
  readonly c: number[][];
}

/** A guess for a command of keys whose units are `units`. */
export function gridState(units: readonly number[]): GridState {
  const n = units.length;
  return { scale: units.map((u) => 2 ** u), k: new Array<number | null>(n).fill(null), d: new Array<number>(n).fill(0), m: new Array<number>(n).fill(0), c: Array.from({ length: n }, () => [0, 0, 0]) };
}

/** `v`'s place on a grid of `scale` steps a unit, or null: it is none. */
function placeOf(v: unknown, scale: number): number | null {
  if (typeof v !== "number" || !Number.isFinite(v) || Object.is(v, -0)) return null;
  const k = v * scale;
  return Number.isInteger(k) && Math.abs(k) <= GRID_MOST ? k : null;
}

/** How much a guess's record of late forgets each time (1/8), and the most one miss counts. */
const FORGET = 3;
const MISS_MOST = 2 ** 40;

/** The three guesses of key `i`'s place now. */
function guesses(s: GridState, i: number, out: number[]): number[] {
  const k = s.k[i]!;
  out[0] = k + s.d[i]!;
  out[1] = k;
  out[2] = s.m[i]!;
  return out;
}

const scratch = [0, 0, 0];

/** Where the guess says key `i`'s place is now: the one of the three that has done best of late. */
function guess(s: GridState, i: number): number {
  if (s.k[i] === null) return 0;
  const g = guesses(s, i, scratch);
  const c = s.c[i]!;
  const best = c[0]! <= c[1]! && c[0]! <= c[2]! ? 0 : c[1]! <= c[2]! ? 1 : 2;
  return g[best]!;
}

/** A place `k` was taken for key `i` (written, or standing as it was): every guess is scored, and moves on. */
function moved(s: GridState, i: number, k: number): void {
  const last = s.k[i];
  if (last === null) {
    s.d[i] = 0;
    s.m[i] = k;
    s.c[i]!.fill(0);
  } else {
    const g = guesses(s, i, scratch);
    const c = s.c[i]!;
    for (let j = 0; j < 3; j++) c[j] = c[j]! - Math.floor(c[j]! / 2 ** FORGET) + Math.min(MISS_MOST, Math.abs(k - g[j]!));
    s.d[i] = k - (last as number);
    s.m[i] = s.m[i]! + Math.trunc((k - s.m[i]!) / 2 ** FORGET);
  }
  s.k[i] = k;
}

/** Key `i` was not written: its value stood where it was. */
export function stood(s: GridState, i: number): void {
  if (s.k[i] !== null) moved(s, i, s.k[i]!);
}

/** The value is no place on a grid: every guess of key `i` starts afresh. */
function afresh(s: GridState, i: number): void {
  s.k[i] = null;
  s.d[i] = 0;
}

function writeJson(w: Writer, v: unknown): void {
  const text = JSON.stringify(v) ?? "null";
  const how = textOf(text) === TEXT.Ascii ? TEXT.Ascii : TEXT.Utf8;
  w.varuint(Writer.textSize(text, how));
  w.text(text, how);
}

/** Write `v`, key `i` of a soldier's command whose guess is `s`. */
export function writeGrid(w: Writer, v: unknown, s: GridState, i: number): void {
  const k = placeOf(v, s.scale[i]!);
  if (k !== null) {
    const r = k - guess(s, i);
    w.varuint((r >= 0 ? r * 2 : -r * 2 - 1) * 2);
    return moved(s, i, k);
  }
  afresh(s, i);
  if (v === null || v === undefined) return w.varuint(T.Null * 2 + 1);
  if (v === false) return w.varuint(T.False * 2 + 1);
  if (v === true) return w.varuint(T.True * 2 + 1);
  if (typeof v === "number") {
    // (What JSON has no word for — NaN, an infinity — is null: the tape holds a command's JSON image.)
    if (!Number.isFinite(v)) return w.varuint(T.Null * 2 + 1);
    w.varuint(T.Number * 2 + 1);
    return w.f64(v);
  }
  w.varuint(T.Json * 2 + 1);
  writeJson(w, v);
}

/** Read key `i`'s value of a soldier's command whose guess is `s`. Throws a `WireFault` for bytes that are none. */
export function readGrid(r: Reader, s: GridState, i: number): unknown {
  const x = r.varuint();
  if (x % 2 === 0) {
    const z = x / 2;
    const k = guess(s, i) + (z % 2 === 0 ? z / 2 : -(z + 1) / 2);
    if (Math.abs(k) > GRID_MOST) throw new WireFault("a value off its grid");
    moved(s, i, k);
    // (A place of 0 is 0, never −0: −0 is written as a number of its own.)
    return k / s.scale[i]! + 0;
  }
  afresh(s, i);
  switch ((x - 1) / 2) {
    case T.Null:
      return null;
    case T.False:
      return false;
    case T.True:
      return true;
    case T.Number:
      return r.f64();
    case T.Json: {
      const text = r.text(r.count(), TEXT.Utf8);
      try {
        return JSON.parse(text) as unknown;
      } catch {
        throw new WireFault("a value that is no JSON");
      }
    }
    default:
      throw new WireFault("a value of no kind");
  }
}
