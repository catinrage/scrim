/**
 * The town Old Town's lanes are cut through: before a street is laid, the
 * whole of the ground between the two bases is houses — lots of every size,
 * each with its own height and its own walls (sandstone, whitewash), so from
 * above no two neighbours share a roof line. The houses are not mirrored:
 * each half has its own (a house is never a way through, so the two sides
 * still play the same ground). Landmarks — the domed halls either side of
 * the central plaza, a hall over each base gate's corner — are laid over
 * the lots; what stands on a roof (domes, vents) comes last (`roofs`), on
 * the houses the streets left whole.
 */
import { SOLID, WALL } from "../../sim/map-types";
import { cityBlock, rect, type BlockOpts, type MapBuilder, type Rect } from "../builder";
import { BASE_DEPTH, OLD_TOWN_SIZE, mirrorRect } from "./layout";

const HOUSES: BlockOpts = {
  minLot: 3,
  maxLot: 40,
  // No alleys and no courtyards of its own: every open tile of the town is one the plan laid.
  alley: 0,
  alleyWidth: [2, 2],
  alleyFloor: "earth",
  courtyard: 0,
  courtyardMin: 99,
  yardFloor: "earth",
  walls: ["sandstone", "sandstone", "plaster"],
  tall: 0.6,
  domes: 0,
  vents: 0,
};

/** Share of the tall houses left whole that carry a dome, and of the rest that carry vents (a big roof two). */
const ROOFS = { dome: 0.28, vent: 0.6 } as const;

/** The landmarks (west half; mirrored): the domed hall north of the central plaza's west side, one south, the gate halls. */
const LANDMARKS_WEST: readonly (readonly [Rect, number])[] = [
  [rect(89, 25, 7, 10), 2.0],
  [rect(96, 76, 6, 8), 1.6],
  [rect(40, 46, 6, 6), 1.5],
  [rect(40, 69, 6, 6), 1.5],
];
const LANDMARKS: readonly (readonly [Rect, number])[] = LANDMARKS_WEST.flatMap(([r, s]) => [[r, s] as const, [mirrorRect(r), s] as const]);

/** Lay the map's border and the houses over the town; returns their lots (for `roofs`). */
export function town(b: MapBuilder): Rect[] {
  const { w, h } = OLD_TOWN_SIZE;
  b.block(rect(0, 0, w, h), "tall", { trim: true });
  const { lots } = cityBlock(b, { x0: BASE_DEPTH - 2, y0: 0, x1: w - BASE_DEPTH + 2, y1: h }, HOUSES, b.rng(11));
  for (const [r] of LANDMARKS) b.block(r, "tall", { wall: "plaster", trim: true });
  return lots;
}

/** Is every tile of `r` still the same house: solid, one height, one wall? */
function whole(b: MapBuilder, r: Rect): boolean {
  const first = b.index(r.x0, r.y0);
  let same = true;
  b.each(r, (_x, _y, i) => {
    if (b.solid[i] !== b.solid[first] || b.wall[i] !== b.wall[first] || b.solid[i] === SOLID.Floor) same = false;
  });
  return same;
}

/** Domes and vents on the tall houses the streets left whole, and the landmarks' great domes. */
export function roofs(b: MapBuilder, lots: readonly Rect[]): void {
  const rng = b.rng(12);
  const taken = (r: Rect): boolean => LANDMARKS.some(([l]) => r.x0 < l.x1 && l.x0 < r.x1 && r.y0 < l.y1 && l.y0 < r.y1);
  for (const lot of lots) {
    const w = lot.x1 - lot.x0;
    const h = lot.y1 - lot.y0;
    // (The dice are thrown for every lot, whole or not: a street moved a tile shifts no other house's roof.)
    const dome = rng.chance(ROOFS.dome);
    const vent = rng.chance(ROOFS.vent);
    const vx = lot.x0 + 1 + Math.floor(rng.next() * Math.max(1, w - 2));
    const vy = lot.y0 + 1 + Math.floor(rng.next() * Math.max(1, h - 2));
    if (!whole(b, lot) || b.solid[b.index(lot.x0, lot.y0)] !== SOLID.Tall || taken(lot)) continue;
    if (dome && w >= 4 && h >= 4) b.prop("dome", lot.x0 + w / 2, lot.y0 + h / 2, { scale: Math.min(1.5, Math.min(w, h) / 3.4) });
    else if (vent && w >= 3 && h >= 3) {
      b.prop("vent", vx + 0.5, vy + 0.5);
      if (w * h >= 24) b.prop("vent", lot.x0 + lot.x1 - vx - 0.5, lot.y0 + lot.y1 - vy - 0.5);
    }
  }
  for (const [r, scale] of LANDMARKS) {
    if (!whole(b, r) || b.wall[b.index(r.x0, r.y0)] !== WALL.plaster) continue;
    const cx = (r.x0 + r.x1) / 2;
    const cy = (r.y0 + r.y1) / 2;
    b.prop("dome", cx, cy, { scale });
    for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) b.prop("dome", cx + dx * ((r.x1 - r.x0) / 2 - 0.9), cy + dy * ((r.y1 - r.y0) / 2 - 0.9), { scale: 0.55 });
  }
}
