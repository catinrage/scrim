/**
 * Old Town's lamps (laid in the west half and mirrored): the map is played
 * at every hour, so every lane has light where a town would put it.
 *
 *  - **Street lamps** along the lanes' kerbs, staggered side to side, their
 *    arms out over the street; on the avenue's walks between its palms; at
 *    the central plaza's corners; down the bases' spines.
 *  - **Floodlights**: one in the corner of every pad's square, across the
 *    pad; at the corners of each HQ's apron and over the base gates.
 *  - **Bulkheads** on house walls in the alleys and the plaza's side
 *    streets, where a pole would stand in the way.
 *  - **Lanterns** under the arch and in the stalls (kit.ts `stall`).
 */
import * as smath from "../../core/smath";
import type { MapBuilder } from "../builder";
import { EAST, NORTH, SOUTH, twinProp, WEST } from "./kit";
import { ALLEYS_WEST, BASE_YARD, CENTRAL_PLAZA, CLOCK_STREETS, FRONT_WALL, HQ_APRON, HQS, LANES, MIDDLE, PADS, PLAZA_ISLAND, SPINE, STREETS } from "./layout";

/** How far off a wall's face a bulkhead is placed (m): on it, in the open tile before it. */
const FACE = 0.02;
/** How far in from its kerb's outer edge a lamp's pole stands (m). */
const KERB = 0.4;
/** Street lamps along a lane: this far apart (m), staggered. */
const SPACING = 15;

const street = (b: MapBuilder, x: number, y: number, rot: number): void => twinProp(b, "streetlight", x, y, { rot, scale: 0.85 });

export function lamps(b: MapBuilder): void {
  lanes(b);
  avenue(b);
  plaza(b);
  pads(b);
  alleys(b);
  bases(b);
}

/** The Top and Bottom lanes: a lamp every SPACING m on alternate kerbs, from the town's edge to the middle. */
function lanes(b: MapBuilder): void {
  for (const s of [STREETS.top, STREETS.bottom]) {
    const half = s.width / 2 + 1;
    let side = 0;
    for (const [k, { from, to }] of s.stretches.entries()) {
      if (from[1] !== to[1]) continue;
      const y = from[1];
      // (Past a bend by more than the street is wide: no pole in the corner.)
      for (let x = k === 0 ? FRONT_WALL.x1 + 4 : from[0] + s.width; x < to[0] - 4; x += SPACING) {
        const north = side++ % 2 === 0;
        street(b, x + 0.5, north ? y - half + KERB : y + half - KERB, north ? SOUTH : NORTH);
      }
    }
  }
}

/** (And the Top lane's corner where it turns north: a lamp on the far kerb, out of the turn.) */
const CORNER = { x: 70.5, y: 30.6 } as const;

/** The avenue's walks: a lamp between each pair of palms (streets.ts), the arms out over the asphalt. */
function avenue(b: MapBuilder): void {
  street(b, CORNER.x, CORNER.y, NORTH);
  for (const x of [50, 62, 78]) street(b, x + 0.5, 54 + KERB, SOUTH);
  for (const x of [44, 56, 72, 84]) street(b, x + 0.5, 66 - KERB, NORTH);
}

/** The central plaza: a lamp in each corner, its arm toward the island. */
function plaza(b: MapBuilder): void {
  const p = CENTRAL_PLAZA;
  const cx = (PLAZA_ISLAND.x0 + PLAZA_ISLAND.x1) / 2;
  const cy = (PLAZA_ISLAND.y0 + PLAZA_ISLAND.y1) / 2;
  for (const [x, y] of [[p.x0 + 0.6, p.y0 + 0.6], [p.x0 + 0.6, p.y1 - 0.6]] as const) street(b, x, y, smath.atan2(cy - y, cx - x));
  // The island's own: lanterns low among its palms, either side of the pad.
  twinProp(b, "lantern", PLAZA_ISLAND.x0 + 0.5, cy);
}

/**
 * A floodlight in each far corner of every pad's square (the west and middle pads': the east are their mirrors), across the
 * pad: the corner on the side away from the lane, so its pole stands out of the street.
 */
function pads(b: MapBuilder): void {
  for (const p of PADS) {
    if (p.order === 2 || p.square === PLAZA_ISLAND) continue;
    const q = p.square;
    // The lane's line nearest the pad: the pad is on one side of it, its lamp in the far corner.
    const lane = LANES[p.lane]!.route.reduce((best, pt) => (Math.abs(pt.x - p.x) < Math.abs(best.x - p.x) ? pt : best));
    const awayNorth = lane.y > p.y;
    const y = awayNorth ? q.y0 + 0.6 : q.y1 - 0.6;
    // Both far corners (the middle's pads: one, and its mirror is the other).
    for (const x of p.x === MIDDLE ? [q.x0 + 0.6] : [q.x0 + 0.6, q.x1 - 0.6]) twinProp(b, "floodlight", x, y, { rot: smath.atan2(p.y - y, p.x - x) });
  }
}

/** Bulkheads in the alleys: on a wall of each stretch, half way along it; a lantern under the arch. */
function alleys(b: MapBuilder): void {
  for (const a of ALLEYS_WEST) {
    for (const r of a.parts) {
      const tall = r.y1 - r.y0 > r.x1 - r.x0;
      // Half way along it, or (where that is under an arch) two tiles in from its start.
      const roofed = (y: number): boolean => (a.covered ?? []).some((c) => y >= c.y0 && y < c.y1);
      const mid = Math.floor((r.y0 + r.y1) / 2);
      // On the west face of a north–south stretch (looking east), the north face of an east–west one (looking south).
      const at = tall ? { x: r.x0 + FACE, y: (roofed(mid) ? r.y0 + 2 : mid) + 0.5, out: EAST } : { x: Math.floor((r.x0 + r.x1) / 2) + 0.5, y: r.y0 + FACE, out: SOUTH };
      if (!b.isSolid(Math.floor(at.x - (tall ? 1 : 0)), Math.floor(at.y - (tall ? 0 : 1)))) continue;
      twinProp(b, "bulkhead", at.x, at.y, { rot: at.out });
    }
    for (const c of a.covered ?? []) twinProp(b, "lantern", (c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2);
  }
  for (const r of CLOCK_STREETS) twinProp(b, "bulkhead", r.x0 + FACE, (r.y0 + r.y1) / 2, { rot: EAST });
}

/** The bases: lamps down the spine, floodlights at the apron's front corners and inside each gate. */
function bases(b: MapBuilder): void {
  const x = SPINE[0]!.from[0] + 3 - KERB;
  for (const y of [10, 20, 34, 50, 72, 88, 100, 110]) street(b, x, y + 0.5, WEST);
  // The lanes' streets inside the base, a lamp either kerb; the back wall behind the grids there.
  for (const s of [STREETS.top, STREETS.mid, STREETS.bottom]) {
    const ly = s.stretches[0]!.from[1];
    const half = s.width / 2 + 1;
    street(b, 28.5, ly - half + KERB, SOUTH);
    street(b, 28.5, ly + half - KERB, NORTH);
  }
  for (const fy of [18, 36, 84, 102]) twinProp(b, "floodlight", BASE_YARD.x0 + 0.6, fy + 0.5, { rot: EAST });
  // The yard's corners, across it.
  const y = BASE_YARD;
  twinProp(b, "floodlight", y.x0 + 0.6, y.y0 + 0.6, { rot: Math.PI / 4 });
  twinProp(b, "floodlight", y.x0 + 0.6, y.y1 - 0.6, { rot: -Math.PI / 4 });
  twinProp(b, "floodlight", y.x1 - 0.6, y.y0 + 0.6, { rot: (3 * Math.PI) / 4 });
  twinProp(b, "floodlight", y.x1 - 0.6, y.y1 - 0.6, { rot: (-3 * Math.PI) / 4 });
  // The front wall between the gates, over the grids inside it.
  for (const fy of [43.5, 77.5]) twinProp(b, "floodlight", y.x1 - 0.6, fy, { rot: WEST });
  const a = HQ_APRON;
  // At the apron's back corners (its front is the spine), across it to where the HQ stands.
  for (const y of [a.y0 + 0.6, a.y1 - 0.6]) twinProp(b, "floodlight", a.x0 + 0.6, y, { rot: smath.atan2(HQS[0].y - y, HQS[0].x - (a.x0 + 0.6)) });
  for (const s of [STREETS.top, STREETS.bottom]) {
    const y = s.stretches[0]!.from[1];
    twinProp(b, "floodlight", FRONT_WALL.x0 - 0.6, y - s.width / 2 - 0.4, { rot: WEST - 0.5 });
  }
}
