/**
 * The Depot's plan (docs/plan M14: Heist's first level): the map's size, every
 * block's rectangle, the doors, the lamp circuits and the named spots the
 * tests and the shot scenario use. All in tiles (1 m); rectangles are x0, y0
 * inclusive, x1, y1 exclusive.
 *
 *      the neighbours' roofs ──────────────────────────── the lot: the way out
 *   ┌───────────────────────────────────────────────────┬─[back gate]
 *   │ fuse box            back strip        back door   │
 *   │ ┌──────────────────┐ walk ┌───────────────────────┴───┐
 * a │ │ WAREHOUSE        ├──────┤ lobby │ corridor          │
 * l │ │ shelving, crates │ way  │       │ A │ B │ SAFE ROOM │ east yard
 * l gap                  │      └─front─┴─window────────────┤
 * e │ └────[dock door]───┘         │     forecourt: bays,   │
 * y │   apron (floodlit)      the dark lane   a lamp post   │
 *   │ containers                   │     ┌hut┐  containers  │
 *   └────────────────────────[ GATE ]────┴───┴──────────────┘
 *      the street: the thieves start here, west of the gate
 *
 * Three ways to the safe, different in kind:
 *  - **the yard**: in by the fence's gap (or the gate, behind smoke), south of
 *    the apron's floodlight, up the dark lane between the pools — the yard
 *    patrol's beat — to the office's front door; in while the lobby guard
 *    walks his round, and on through the door behind his desk into the first
 *    office;
 *  - **the warehouse**: in by its west door, along the shelving, out of its
 *    east door under the lit walkway (its switch is inside, by that door) to
 *    the office's west door, and along the lobby's north wall to the
 *    corridor's door while the lobby guard stands at his post, his back to it;
 *  - **the back**: north along the fence to the fuse box on the warehouse's
 *    back wall — every lamp of the depot is its: pulled, the depot is dark
 *    until a guard resets it, and the guards who see a lamp go out come to
 *    look —, then east along the back strip (a skip to stand behind while its
 *    guard walks by), to the office's back door (locked) and the corridor,
 *    which the lobby guard walks on his round.
 * No lane runs round the outside (the owner, 2026-10-24: a path round the whole
 * map, to the lot and in by the back gate, made the heist too easy): the
 * neighbours' roofs come up to the wall behind the depot and along its east
 * side. The lot is walled all round; its one door is the back gate, a steel
 * door onto the east end of the back strip — the way out picked from inside.
 *
 * The depot grew east (east-plan.ts): a second yard, its garage, counting
 * house and truck park, its own gate. Three ways out: the lot, the street's
 * west end, where the alley comes down, and the street's east end. The alarm
 * locks the depot down (sim/heist/police.ts): the lot's two gates, the
 * office's front and west doors, the warehouse's west door, the door between
 * the yards, the garage's west door and the counting house's front shut and
 * lock — the guards carry keys, a thief must pick his way out.
 */
import type { FloorName } from "../../sim/map-types";
import type { Rect } from "../builder";
import { CHAIN_LINK, EAST_BLOCKS, EAST_DOORS, EAST_GATE, EAST_LOOT, EAST_ROOMS, EAST_SPOTS } from "./east-plan";

export { CHAIN_LINK, EAST_GATE };

export const DEPOT_SIZE = { w: 128, h: 48, seed: 0x0de907 } as const;

/** The depot's blocks. */
export const BLOCKS = {
  /** The street along the south: a sidewalk under the wall, four lanes of asphalt. */
  street: { x0: 1, y0: 41, x1: 127, y1: 46 },
  /** The alley down the west side, from under the neighbours' roofs to the street: the one way along the outside. */
  alley: { x0: 1, y0: 10, x1: 4, y1: 41 },
  /** The lot behind the depot's north-east corner, where the way out is: walled all round, its one door the back gate. */
  lot: { x0: 55, y0: 1, x1: 63, y1: 9 },
  /** The perimeter wall's ring, round both yards (the lot is cut out of its north side, above the office). */
  wall: { x0: 4, y0: 4, x1: 124, y1: 41 },
  warehouse: { x0: 7, y0: 9, x1: 28, y1: 24 },
  /** The canopy between the warehouse's east door and the office's west door. */
  walkway: { x0: 28, y0: 10, x1: 34, y1: 13 },
  /** The office block: its east wall is the perimeter's. */
  office: { x0: 34, y0: 9, x1: 60, y1: 18 },
  /** The guard hut: a booth open to the west, toward the gate; the perimeter is its south wall. */
  hut: { x0: 36, y0: 36, x1: 41, y1: 40 },
  /** The back strip between the buildings and the north wall, the west strip along the fence. */
  backStrip: { x0: 5, y0: 5, x1: 54, y1: 9 },
  westStrip: { x0: 5, y0: 9, x1: 7, y1: 24 },
  /** The passage between the two buildings, from the yard to the back strip. */
  passage: { x0: 28, y0: 9, x1: 34, y1: 24 },
  /** The dock's apron, the drive from the gate, the paved forecourt in front of the office (its parking bays under the lamp post). */
  apron: { x0: 8, y0: 24, x1: 28, y1: 31 },
  drive: { x0: 30, y0: 24, x1: 34, y1: 42 },
  forecourt: { x0: 35, y0: 18, x1: 59, y1: 30 },
  ...EAST_BLOCKS,
} as const satisfies Record<string, Rect>;

/** The office's rooms (their floors: the walls between them are the partitions at x 40, 47, 53 and y 12). */
export const ROOMS = {
  lobby: { x0: 35, y0: 10, x1: 40, y1: 17 },
  corridor: { x0: 41, y0: 10, x1: 59, y1: 12 },
  officeA: { x0: 41, y0: 13, x1: 47, y1: 17 },
  officeB: { x0: 48, y0: 13, x1: 53, y1: 17 },
  safeRoom: { x0: 54, y0: 13, x1: 59, y1: 17 },
  ...EAST_ROOMS,
} as const satisfies Record<string, Rect>;

/** The main gate: a gap in the south wall (its first tile and width). */
export const GATE = { x: 30, y: 40, width: 4 } as const;
/** The fence: corrugated sheet in the west wall from y0 to y1, a sheet missing (the gap), two bent down low enough to look over. */
export const FENCE = { x: 4, y0: 12, y1: 31, gap: 21, low: [26, 27] } as const;

const EAST = 0;
const SOUTH = Math.PI / 2;
const WEST = Math.PI;
const NORTH = -Math.PI / 2;

/**
 * A door: its tile, the way it faces, its definition and lock when they are not the default's (a wooden door,
 * unlocked), the floor of its doorway (paving when it says nothing) and whether it stands under the sky (a gate in the
 * perimeter: every other doorway is roofed like the room it leads to).
 */
export interface DoorPlan {
  readonly tx: number;
  readonly ty: number;
  readonly angle: number;
  readonly def?: string;
  readonly locked?: boolean;
  readonly floor?: FloorName;
  readonly outdoors?: boolean;
  /** The alarm locks it (sim/heist/police.ts): shut, and locked until a pick or keys open it again. */
  readonly lockdown?: boolean;
}

/** Every door of the depot, by name. */
export const DOORS = {
  warehouseWest: { tx: 7, ty: 14, angle: WEST, floor: "concrete", lockdown: true },
  warehouseEast: { tx: 27, ty: 11, angle: EAST, floor: "concrete" },
  officeWest: { tx: 34, ty: 11, angle: WEST, lockdown: true },
  front: { tx: 37, ty: 17, angle: SOUTH, lockdown: true },
  /** Locked at night: three seconds' work for a pick, in the back porch's light. */
  back: { tx: 44, ty: 9, angle: NORTH, locked: true },
  /** The door that closes the lit corridor off from the lobby. */
  corridor: { tx: 40, ty: 11, angle: EAST },
  officeA: { tx: 43, ty: 12, angle: NORTH },
  officeB: { tx: 50, ty: 12, angle: NORTH },
  /** Between the two offices: a way past five metres of corridor. */
  between: { tx: 47, ty: 15, angle: EAST },
  safeRoom: { tx: 55, ty: 12, angle: NORTH, def: "steel-door" },
  /** The short cut: from the lot onto the back strip. */
  backGate: { tx: 54, ty: 6, angle: EAST, def: "steel-door", floor: "gravel", outdoors: true, lockdown: true },
  /** Behind the lobby's desk, into the first office: the way on from the front door while the lobby guard walks his round. */
  reception: { tx: 40, ty: 15, angle: EAST },
  ...EAST_DOORS,
} as const satisfies Record<string, DoorPlan>;

export type DoorName = keyof typeof DOORS;

/** The lamp circuits: every lamp is on one, every one has a switch (fixtures.ts); the fuse box cuts them all. */
export const CIRCUITS = ["gate", "yard", "dock", "warehouse", "walkway", "lobby", "corridor", "office", "safe", "back", "east-gate", "park", "fuel", "garage", "bank", "counting", "vault"] as const;
export type Circuit = (typeof CIRCUITS)[number];

/** Places the tests and the shot scenario use (m). */
export const DEPOT_SPOTS = {
  /** Where the first thief starts: on the street, west of the gate, out of its light and of the gate guard's view. */
  start: { x: 18.5, y: 44.5 },
  /** The middle of the gateway, of the fence's gap, and the alley's corner on the way to it. */
  gate: { x: 32, y: 40.5 },
  gap: { x: 4.5, y: 21.5 },
  /** The way out, in the lot: its middle and radius. */
  wayOut: { x: 58.5, y: 4.5, radius: 2.5 },
  /** The second way out, at the street's west end where the alley comes down: the long way, round by the gate or the fence's gap. */
  street: { x: 4.5, y: 43.5, radius: 2.2 },
  /** The safe against the safe room's east wall, its door to the west, and where a thief stands to work it. */
  safe: { x: 58.45, y: 14.5 },
  atSafe: { x: 57.35, y: 14.5 },
  /** The fuse box on the warehouse's back wall, and where a thief stands to pull it. */
  fuseBox: { x: 10.5, y: 8.6 },
  atFuseBox: { x: 10.5, y: 8.2 },
  /** The guards' posts, in the placements' order. */
  gatePost: { x: 35.5, y: 37.5 },
  yardPost: { x: 33.5, y: 21.5 },
  dockPost: { x: 17.5, y: 27.5 },
  /** (In the lobby: more than a latch's five metres from the west door and from the corridor's: they open and shut behind his back unheard.) */
  lobbyPost: { x: 37, y: 16.3 },
  backPost: { x: 22.5, y: 6.5 },
  /** The middle of the yard's dark lane, of the forecourt's pool (the parking bays), of the apron's, of the corridor and of the safe room. */
  lane: { x: 31.5, y: 27.5 },
  parking: { x: 48.5, y: 24.5 },
  apronPool: { x: 18.5, y: 28.5 },
  corridor: { x: 49.5, y: 11 },
  safeRoom: { x: 56.5, y: 15 },
  lobby: { x: 37.5, y: 13.5 },
  walkway: { x: 31, y: 11.5 },
  lot: { x: 58.5, y: 4.5 },
  ...EAST_SPOTS,
} as const;

/**
 * The loot about the depot besides the safe's (the heist places it: sim/teams/mode-heist.ts), each a good step from any
 * switch or door: a crate of gold in the warehouse's middle aisle, under its lamp; a cash box by the warehouse's west
 * door, in the dark; a jewel case in the first office, a cash box in the second, by its window; a cash box on the floor
 * of the guard hut, at the gate guard's feet. Then the spare spots (no `def`): where a run's shuffle may put a piece
 * instead (sim/heist/shuffle.ts) — on the warehouse's loading floor, behind a skip on the back strip, in the yard behind
 * the containers south of the apron, in the shadow of the container parked on the forecourt.
 */
export const LOOT_SPOTS: readonly { readonly def?: string; readonly x: number; readonly y: number; readonly angle: number }[] = [
  { def: "gold-crate", x: 17.5, y: 13.5, angle: 0.4 },
  { def: "cash-box", x: 9.5, y: 16.5, angle: -0.3 },
  { def: "jewel-case", x: 43, y: 16.3, angle: 0.2 },
  { def: "cash-box", x: 51, y: 16.3, angle: 1.1 },
  { def: "cash-box", x: 37.6, y: 39.2, angle: 2.6 },
  { x: 12.5, y: 20.3, angle: 0.9 },
  { x: 36.5, y: 6.2, angle: -0.6 },
  { x: 21.5, y: 36.6, angle: 2.1 },
  { x: 55.5, y: 24.5, angle: -1.2 },
  ...EAST_LOOT,
];

/**
 * Where the safe may stand (the heist keeps one each run: sim/heist/shuffle.ts — the first when the level is as drawn):
 * in its own room against the east wall, its door to the west (DEPOT_SPOTS.safe); against the warehouse's back wall by
 * its east door, its door to the south; in the second office, the store, against its east wall, its door to the west;
 * in the counting house's vault, in the east yard, against its east wall. `at`: where a thief stands to work it.
 */
export const SAFE_SPOTS = [
  { x: 58.45, y: 14.5, angle: Math.PI, at: { x: 57.35, y: 14.5 } },
  { x: 24.5, y: 10.55, angle: Math.PI / 2, at: { x: 24.5, y: 11.65 } },
  { x: 52.45, y: 15, angle: Math.PI, at: { x: 51.35, y: 15 } },
  { ...EAST_SPOTS.vaultSafe, angle: Math.PI, at: EAST_SPOTS.atVaultSafe },
] as const;

/** The middle of a door's tile. */
export const doorSpot = (name: DoorName): { x: number; y: number } => ({ x: DOORS[name].tx + 0.5, y: DOORS[name].ty + 0.5 });
