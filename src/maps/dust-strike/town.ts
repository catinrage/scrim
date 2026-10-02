/**
 * The town Dust Strike is cut out of: before a street is laid, the whole map
 * is houses — lots of every size, each with its own height (a wall high, or
 * tall) and its own walls (sandstone, whitewash), so from above no two
 * neighbours share a roof line and every lane runs between house fronts of
 * different heights. The lanes are cut afterwards (lanes.ts); the houses a
 * lane left whole get what stands on a roof — a dome, vents — last (`roofs`).
 */
import { SOLID, WALL } from "../../sim/map-types";
import { cityBlock, rect, type BlockOpts, type MapBuilder, type Rect } from "../builder";
import { STRIKE_SIZE } from "./layout";

const HOUSES: BlockOpts = {
  minLot: 3,
  maxLot: 34,
  // No alleys and no courtyards of its own: every open tile of this map is one a lane or a yard laid.
  alley: 0,
  alleyWidth: [2, 2],
  alleyFloor: "earth",
  courtyard: 0,
  courtyardMin: 99,
  yardFloor: "earth",
  walls: ["sandstone", "sandstone", "plaster"],
  tall: 0.58,
  domes: 0,
  vents: 0,
};

/** Share of the tall houses left whole that carry a dome, and of the rest that carry vents (a big roof two). */
const ROOFS = { dome: 0.3, vent: 0.6 } as const;

/** The landmarks: a great dome north of Site A, one over B's west side, a third across the street from the attackers. */
const LANDMARKS: readonly (readonly [Rect, number])[] = [
  [rect(57, 12, 7, 7), 2.1],
  [rect(1, 18, 6, 7), 1.7],
  [rect(60, 69, 7, 7), 1.8],
];

/** Lay the houses over the whole map; returns their lots (for `roofs`). */
export function town(b: MapBuilder): Rect[] {
  const { w, h } = STRIKE_SIZE;
  b.block(rect(0, 0, w, h), "tall", { trim: true });
  const { lots } = cityBlock(b, rect(0, 0, w, h), HOUSES, b.rng(11));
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

/** Domes and vents on the tall houses the lanes left whole, and the landmarks' great domes. */
export function roofs(b: MapBuilder, lots: readonly Rect[]): void {
  const rng = b.rng(12);
  const taken = (r: Rect): boolean => LANDMARKS.some(([l]) => r.x0 < l.x1 && l.x0 < r.x1 && r.y0 < l.y1 && l.y0 < r.y1);
  for (const lot of lots) {
    const w = lot.x1 - lot.x0;
    const h = lot.y1 - lot.y0;
    // (The dice are thrown for every lot, whole or not: a lane moved a tile shifts no other house's roof.)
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
    // A small dome at each corner of the great one's roof.
    for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) b.prop("dome", cx + dx * ((r.x1 - r.x0) / 2 - 0.9), cy + dy * ((r.y1 - r.y0) / 2 - 0.9), { scale: 0.6 });
  }
}
