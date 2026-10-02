/**
 * Dust Strike's plan (docs/plan M6, piece C): Strike's first map — a desert
 * town in the family every player of bomb defusal knows, drawn for the
 * overhead camera: three lanes, two sites, a long flank, a middle with a
 * door, a short way up, tunnels. The geometry is our own. All in tiles (1 m);
 * rectangles are x0, y0 inclusive, x1, y1 exclusive.
 *
 *        window yard ── back alley ── DEFENDERS' SPAWN
 *            │ (window)                  │ CT street
 *   ┌────────┴───┐                       │                ┌─────────────┐ ┌─pit─┐
 *   │  B SITE    ├(doors)── cross street ┴────────────────┤   A SITE    ├─┤ramp │ A long
 *   │ walled     │                       │ CT mid         │  (terrace)  │ └──┬──┘
 *   └─(mouth)────┘                   [mid doors]          └──┬──────────┘    │
 *   ┌────┴───────┐                       │              catwalk              │ long
 *   │ upper      ├── lower tunnels ──── MID ── short stairs ─┘               │
 *   │ tunnels    │                       │                                   │
 *   └──(stairs)──┘                    top mid ── side alley ──┐         [long doors]
 *    outside tunnels ──┐                 │                    │              │
 *                      └──── ATTACKERS' SPAWN ── street ──── outside long (the market)
 *
 * What the camera decides (15 tiles tall by default, 26 at the widest, the
 * view leaning 5 more toward the cursor): the middle is twenty tiles from
 * its top to its doors, Long fourteen from its doors to A Long, the cross
 * street — the longest — twenty-eight, east to west where the screen is
 * wide; a site is 15 × 15, the whole of it on one screen; every choke is
 * three tiles or more, with a second way to it.
 *
 * "Raised" and "sunken" are told with what the tile field has — a wall the
 * height of a parapet (0.95 m: a body stops at it, a round and an eye go
 * over) and steps of two stones: Site A is a terrace behind a parapet over
 * A Long, its ramp a flight of steps through it; the pit a walled hollow at
 * the far end of Long; the catwalk a boarded walk up a flight from the middle.
 */
import type { FloorName } from "../../sim/map-types";
import type { Rect } from "../builder";

export const STRIKE_SIZE = { w: 90, h: 80, seed: 0x0d575e1e } as const;

/** One of the map's open grounds: its rectangle, its floor, and whether it is roofed (the tunnels). */
export interface Ground extends Rect {
  readonly floor: FloorName;
  readonly covered?: boolean;
}

/** Every open ground of the map, by name (the cover on it, the walls round it and its gates are the other modules'). */
export const AREAS = {
  // ---- the defenders' side
  ctYard: { x0: 35, y0: 5, x1: 51, y1: 14, floor: "paving" },
  backAlley: { x0: 24, y0: 7, x1: 35, y1: 11, floor: "earth" },
  windowYard: { x0: 13, y0: 6, x1: 24, y1: 14, floor: "earth" },
  ctStreet: { x0: 43, y0: 14, x1: 49, y1: 21, floor: "stone" },
  crossStreet: { x0: 25, y0: 21, x1: 53, y1: 26, floor: "stone" },
  ctMid: { x0: 35, y0: 27, x1: 45, y1: 36, floor: "stone" },
  // ---- B and the tunnels
  bCourt: { x0: 9, y0: 15, x1: 24, y1: 30, floor: "paving" },
  upperTunnels: { x0: 10, y0: 31, x1: 25, y1: 46, floor: "stone", covered: true },
  tunnelStairs: { x0: 20, y0: 46, x1: 24, y1: 51, floor: "stone", covered: true },
  lowerTunnels: { x0: 25, y0: 43, x1: 36, y1: 46, floor: "stone", covered: true },
  outsideTunnels: { x0: 16, y0: 51, x1: 30, y1: 59, floor: "sand" },
  // ---- the middle
  mid: { x0: 36, y0: 37, x1: 43, y1: 57, floor: "paving" },
  midNeck: { x0: 37, y0: 57, x1: 42, y1: 60, floor: "earth" },
  shortStairs: { x0: 43, y0: 40, x1: 46, y1: 43, floor: "stone" },
  catwalk: { x0: 46, y0: 40, x1: 52, y1: 43, floor: "planks" },
  catwalkNorth: { x0: 49, y0: 32, x1: 52, y1: 40, floor: "planks" },
  sideAlley: { x0: 43, y0: 52, x1: 57, y1: 56, floor: "earth" },
  // ---- A and Long
  aSite: { x0: 53, y0: 21, x1: 68, y1: 36, floor: "paving" },
  aLong: { x0: 69, y0: 21, x1: 84, y1: 32, floor: "sand" },
  long: { x0: 75, y0: 32, x1: 84, y1: 46, floor: "sand" },
  outsideLong: { x0: 57, y0: 49, x1: 84, y1: 66, floor: "earth" },
  // ---- the attackers' side
  tYard: { x0: 26, y0: 60, x1: 49, y1: 74, floor: "sand" },
  tStreet: { x0: 49, y0: 60, x1: 57, y1: 66, floor: "earth" },
} as const satisfies Record<string, Ground>;

export type AreaName = keyof typeof AREAS;

/** A way through a wall one tile thick: the run of floor tiles, and the floor laid in it. */
export interface Gate extends Rect {
  readonly floor: FloorName;
  readonly covered?: boolean;
}

/** The gates: every one three tiles wide or more but the window (two, between its sills). */
export const GATES = {
  /** B's window, in the court's north wall: two tiles to climb through, a sill either side to look over. */
  bWindow: { x0: 18, y0: 14, x1: 20, y1: 15, floor: "paving" },
  /** B's doors, in the court's east wall, onto the cross street. */
  bDoors: { x0: 24, y0: 22, x1: 25, y1: 25, floor: "stone" },
  /** The tunnels' mouth, in the court's south wall. */
  bMouth: { x0: 17, y0: 30, x1: 20, y1: 31, floor: "stone", covered: true },
  /**
   * From the cross street down into the defenders' middle: west of the defenders' street by more than the middle's
   * doors and this gap let a line lean, so nothing fired up the middle reaches their street or their yard.
   */
  ctMidLink: { x0: 37, y0: 26, x1: 41, y1: 27, floor: "stone" },
  /** The middle's doors: the line of sight from the middle to the defenders' side runs through them. */
  midDoors: { x0: 38, y0: 36, x1: 41, y1: 37, floor: "stone" },
  /** From outside the tunnels into the attackers' yard. */
  tunnelsGate: { x0: 26, y0: 59, x1: 30, y1: 60, floor: "sand" },
  /** The top of the short way: off the catwalk onto the site. */
  shortTop: { x0: 52, y0: 32, x1: 53, y1: 35, floor: "planks" },
  /** Long's doors: a pair, a pier between them (three rows deep: two of masonry, one of the leaves folded back). */
  longDoorsWest: { x0: 76, y0: 46, x1: 79, y1: 49, floor: "sand" },
  longDoorsEast: { x0: 80, y0: 46, x1: 83, y1: 49, floor: "sand" },
} as const satisfies Record<string, Gate>;

/** B's window sills (low: an eye and a round go over, a body does not). */
export const WINDOW_SILLS: readonly Rect[] = [
  { x0: 17, y0: 14, x1: 18, y1: 15 },
  { x0: 20, y0: 14, x1: 21, y1: 15 },
];

/** Site A's parapet: the terrace's east edge over A Long, and the gap its ramp climbs through. */
export const PARAPET = { x: 68, y0: 21, y1: 32, ramp: { y0: 25, y1: 29 } } as const;
/** The ramp: a flight of steps out from the parapet's gap, a low rail along its north side, a house wall along its south. */
export const RAMP: Rect = { x0: 69, y0: 25, x1: 73, y1: 29 };
/** The pit, at the far end of Long: a hollow behind a low wall, two steps down into it through the wall's south side. */
export const PIT = { floor: { x0: 79, y0: 21, x1: 84, y1: 26 }, steps: { x0: 81, y0: 26, x1: 84, y1: 28 } } as const satisfies Record<string, Rect>;

/** The two sites: where the bomb may be planted (the square of setts on each, a line painted round it, its letter in it). */
export const SITES = {
  A: { x0: 55, y0: 23, x1: 66, y1: 34 },
  B: { x0: 12, y0: 18, x1: 22, y1: 28 },
} as const satisfies Record<string, Rect>;

export type SiteName = keyof typeof SITES;

/** The ways into each site: the first floor inside it at each (m). The attackers' ways first. */
export const ENTRANCES = {
  A: {
    /** The head of the ramp, up from A Long. */
    ramp: { x: 67.5, y: 27 },
    /** The head of the short way, off the catwalk. */
    short: { x: 53.5, y: 33.5 },
    /** The steps up from the cross street: the defenders' way. */
    street: { x: 53.5, y: 23.5 },
  },
  B: {
    /** The tunnels' mouth. */
    tunnels: { x: 18.5, y: 29.5 },
    /** The doors and the window: the defenders' ways. */
    doors: { x: 23.5, y: 23.5 },
    window: { x: 19, y: 15.5 },
  },
} as const;

const NORTH = -Math.PI / 2;
const SOUTH = Math.PI / 2;

/** Team 0 attacks (the raiders), team 1 defends (the task force): the spawn groups the map's markers name. */
export const SIDE = { attackers: 0, defenders: 1 } as const;

/**
 * Where each side starts (tiles, each facing its way out): ten a side in staggered rows, three metres or more apart, so
 * nobody stands in the line the one behind looks along.
 */
export const SPAWNS = {
  attackers: {
    angle: NORTH,
    at: [[31, 63], [35, 63], [39, 63], [43, 63], [47, 63], [29, 67], [33, 67], [37, 67], [41, 67], [45, 67]],
  },
  defenders: {
    angle: SOUTH,
    at: [[37, 6], [40, 6], [43, 6], [46, 6], [38, 9], [41, 9], [44, 9], [36, 12], [39, 12], [42, 12]],
  },
} as const;

/** Where a side may buy: the yard it starts in. */
export const BUY_ZONES = { attackers: AREAS.tYard, defenders: AREAS.ctYard } as const satisfies Record<string, Rect>;

/** Places the tests, the timings and the shot scenario use (m). */
export const STRIKE_SPOTS = {
  attackers: { x: 38.5, y: 65.5 },
  defenders: { x: 41.1, y: 9.3 },
  siteA: { x: 60.5, y: 28.5 },
  siteB: { x: 16.5, y: 22.5 },
  /** The middle, by its crates; the top of it, where the attackers first see down it; behind its doors. */
  mid: { x: 37.5, y: 45.5 },
  topMid: { x: 39.5, y: 54.5 },
  ctMid: { x: 41.5, y: 31.5 },
  /** Inside the upper tunnels, and the lower. */
  upperTunnels: { x: 15.5, y: 36.5 },
  lowerTunnels: { x: 30.5, y: 44.5 },
  /** Long, half way up it and just inside its doors; A Long, at the ramp's foot; outside the doors, before the pair. */
  long: { x: 79.5, y: 39.5 },
  longDoors: { x: 79.5, y: 44.5 },
  beforeLongDoors: { x: 79.5, y: 49.5 },
  aLong: { x: 76.5, y: 27 },
  pit: { x: 81.5, y: 23.5 },
  /** Just south of the middle's doors, on the attackers' side. */
  midDoors: { x: 39.5, y: 38.5 },
  catwalk: { x: 50.5, y: 37.5 },
  outsideLong: { x: 72.5, y: 56.5 },
  outsideTunnels: { x: 22.5, y: 54.5 },
} as const;
