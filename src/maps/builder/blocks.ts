/**
 * A town block for the map builder: a rectangle split again and again into
 * lots (binary space partition), some splits leaving an alley between the
 * halves, each lot a building — solid, with its own height and walls so
 * neighbours read as separate houses from above, roof domes and vents here
 * and there — or, when it is big enough, a courtyard house (a ring of rooms
 * round a sunlit yard, entered by a covered passage from the nearest alley).
 * Deterministic from the rng it is given.
 */
import type { Rng } from "../../core/rng";
import type { FloorName, WallName } from "../../sim/map-types";
import { rect, type MapBuilder, type Rect } from "./map-builder";

export interface BlockOpts {
  /** Shortest side of a lot (tiles). */
  readonly minLot: number;
  /** Lots at most this big (tiles²) are not split further. */
  readonly maxLot: number;
  /** Chance a split leaves an alley, and the alley's width range (at least 2: no one-tile squeezes). */
  readonly alley: number;
  readonly alleyWidth: readonly [number, number];
  readonly alleyFloor: FloorName;
  /** Share of lots at least `courtyardMin` tiles a side that become courtyard houses; their yard's floor. */
  readonly courtyard: number;
  readonly courtyardMin: number;
  readonly yardFloor: FloorName;
  /** Wall materials to pick from, and the share of tall (3 m) houses. */
  readonly walls: readonly WallName[];
  readonly tall: number;
  /** Chance of a dome or vents on a tall roof. */
  readonly domes: number;
  readonly vents: number;
}

export interface BlockResult {
  readonly lots: Rect[];
  readonly alleys: Rect[];
  /** Lots picked to become courtyard houses (still solid: open them with courtyards() once every block is built). */
  readonly courts: Rect[];
}

/**
 * Fill `r` with a town block: its lots built solid, its alleys open. The
 * lots it picks for courtyard houses come back in `courts`: hollow them with
 * courtyards() after every neighbouring block is built, so each yard's
 * passage finds ground that stays open.
 */
export function cityBlock(b: MapBuilder, r: Rect, o: BlockOpts, rng: Rng): BlockResult {
  const out: BlockResult = { lots: [], alleys: [], courts: [] };
  split(r, 0, o, rng, out);
  for (const a of out.alleys) b.ground(a, o.alleyFloor);
  for (const lot of out.lots) {
    const w = lot.x1 - lot.x0;
    const h = lot.y1 - lot.y0;
    const tall = rng.chance(o.tall);
    const wall = rng.pick(o.walls);
    b.block(lot, tall ? "tall" : "wall", { wall, trim: true, cracks: rng.chance(0.25) });
    if (w >= o.courtyardMin && h >= o.courtyardMin && rng.chance(o.courtyard)) out.courts.push(lot);
    else if (tall) roofProps(b, lot, o, rng);
  }
  return out;
}

/** Hollow courtyard houses out of lots (see cityBlock); returns the yards opened. */
export function courtyards(b: MapBuilder, lots: readonly Rect[], o: BlockOpts, rng: Rng): Rect[] {
  const out: Rect[] = [];
  for (const lot of lots) {
    const yard = courtyard(b, lot, o, rng);
    if (yard) out.push(yard);
  }
  return out;
}

function split(r: Rect, depth: number, o: BlockOpts, rng: Rng, out: BlockResult): void {
  const w = r.x1 - r.x0;
  const h = r.y1 - r.y0;
  if (w * h <= o.maxLot || (w < 2 * o.minLot && h < 2 * o.minLot)) {
    out.lots.push(r);
    return;
  }
  const alongX = w > h * 1.2 ? true : h > w * 1.2 ? false : rng.chance(0.5);
  const len = alongX ? w : h;
  const alley = rng.chance(o.alley * (depth < 2 ? 1 : 0.6)) ? rng.int(o.alleyWidth[0], o.alleyWidth[1] + 1) : 0;
  const room = len - alley - 2 * o.minLot;
  if (room < 0) {
    out.lots.push(r);
    return;
  }
  const cut = (alongX ? r.x0 : r.y0) + o.minLot + Math.round(room * (0.3 + 0.4 * rng.next()));
  const a = alongX ? { ...r, x1: cut } : { ...r, y1: cut };
  const c = alongX ? { ...r, x0: cut + alley } : { ...r, y0: cut + alley };
  if (alley > 0) out.alleys.push(alongX ? { ...r, x0: cut, x1: cut + alley } : { ...r, y0: cut, y1: cut + alley });
  split(a, depth + 1, o, rng, out);
  split(c, depth + 1, o, rng, out);
}

function roofProps(b: MapBuilder, lot: Rect, o: BlockOpts, rng: Rng): void {
  const w = lot.x1 - lot.x0;
  const h = lot.y1 - lot.y0;
  if (w >= 3 && h >= 3 && rng.chance(o.domes)) b.prop("dome", lot.x0 + w / 2, lot.y0 + h / 2, { scale: Math.min(1.6, Math.min(w, h) / 3.2) });
  else if (rng.chance(o.vents)) b.prop("vent", lot.x0 + 1 + Math.floor(rng.next() * (w - 2)) + 0.5, lot.y0 + 1 + Math.floor(rng.next() * (h - 2)) + 0.5);
}

/**
 * Hollow a lot into a courtyard house: rooms (solid) two or three deep all
 * round an open yard, and a covered passage two wide through the side that
 * faces the most open ground. Null (the lot stays solid) when no side
 * reaches open ground.
 */
function courtyard(b: MapBuilder, lot: Rect, o: BlockOpts, rng: Rng): Rect | null {
  const d = lot.x1 - lot.x0 >= 12 && lot.y1 - lot.y0 >= 12 ? 3 : 2;
  const yard = { x0: lot.x0 + d, y0: lot.y0 + d, x1: lot.x1 - d, y1: lot.y1 - d };
  // The side with the most open tiles right outside it, and where along it the passage goes.
  type Side = { open: number; pass: Rect };
  const sides: Side[] = [];
  const cx = Math.floor((yard.x0 + yard.x1) / 2) - 1;
  const cy = Math.floor((yard.y0 + yard.y1) / 2) - 1;
  const openRun = (xs: number[], ys: number[]) => xs.reduce((n, x, i) => n + (b.isOpen(x, ys[i]!) ? 1 : 0), 0);
  sides.push({ open: openRun([cx, cx + 1], [lot.y0 - 1, lot.y0 - 1]), pass: rect(cx, lot.y0, 2, d) });
  sides.push({ open: openRun([cx, cx + 1], [lot.y1, lot.y1]), pass: rect(cx, yard.y1, 2, d) });
  sides.push({ open: openRun([lot.x0 - 1, lot.x0 - 1], [cy, cy + 1]), pass: rect(lot.x0, cy, d, 2) });
  sides.push({ open: openRun([lot.x1, lot.x1], [cy, cy + 1]), pass: rect(yard.x1, cy, d, 2) });
  const best = sides.filter((s) => s.open === 2);
  if (best.length === 0) return null;
  const side = best[Math.floor(rng.next() * best.length)]!;
  b.ground(yard, o.yardFloor);
  b.ground(side.pass, "stone", { covered: true });
  return yard;
}
