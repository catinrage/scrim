/**
 * The Depot's east yard (the owner, 2026-10-24: "make heist map bigger, more interesting, with more ways to do stuff,
 * make it 2x bigger"): the plan of the half the depot grew east into — its blocks, rooms, doors and named spots, in
 * tiles (1 m), rectangles x0, y0 inclusive, x1, y1 exclusive, as layout.ts has the west half's. layout.ts merges them.
 *
 *   lot ┬─[east gate]──── east back strip ─────────────────────────────────┐
 *       │       ┌──────── GARAGE ──[back]─┐       ┌──── COUNTING HOUSE ─[back]┐ east
 *  ─────┤ east  │ truck  ·  truck  │store │ mid-  │ guard │ corridor ─────[side]  strip
 *  office passage│                  └─────┤ dle   │ room  │ counting │ VAULT  │
 *  yard │       └──[roller]───[roller]────┘ pass- │ lobby │  room    │ (safe) │
 *  door─┤                                         └─[front]──────────────────┘
 *       │ ┌fuel canopy┐  trailers    the truck park       │drive│  ┌booth┐
 *  gap ─┤ └───────────┘                  containers       │     │  └─────┘
 *  ─────┴────────[cut]──────────────────────────────────[ EAST GATE ]────────┘
 *                         the street, on east to its far end: a third way out
 *
 * The old depot's east wall below the office is a wall between the two yards now, a door in it by the forecourt and a
 * gap knocked through it further south. Ways into the east yard, besides those two: its own gate, lit and watched from
 * a booth; a cut in the chain-link along the street, by the fuel canopy, in the dark; and the lot's second steel door,
 * onto the east back strip. In the counting house the safe may stand in the vault (a fourth spot for the shuffle), and
 * there is loot in the counting room and the vault's cage; in the garage, a locked store room.
 */
import type { Rect } from "../builder";
import type { DoorPlan } from "./layout";

const EAST = 0;
const SOUTH = Math.PI / 2;
const WEST = Math.PI;
const NORTH = -Math.PI / 2;

/** The east yard's blocks. */
export const EAST_BLOCKS = {
  /** The wall between the two yards: the old perimeter's east side below the office. */
  divider: { x0: 59, y0: 18, x1: 60, y1: 40 },
  /** Between the office (and the lot) and the garage, from the back strip down to the yard. */
  eastPassage: { x0: 60, y0: 10, x1: 66, y1: 29 },
  /** The truck garage: corrugated steel, two roller doorways in its south wall. */
  garage: { x0: 66, y0: 9, x1: 88, y1: 25 },
  /** The counting house: plaster, a lobby, a guard room, a corridor, the counting room and the vault. */
  bank: { x0: 95, y0: 9, x1: 120, y1: 23 },
  /** Its paved front, and the drive from the east gate up to it. */
  bankFront: { x0: 95, y0: 23, x1: 120, y1: 26 },
  eastDrive: { x0: 104, y0: 26, x1: 108, y1: 41 },
  /** The fuel canopy: a roof on posts over concrete and two pumps. */
  canopy: { x0: 64, y0: 29, x1: 74, y1: 35 },
  /** The east gate's booth: open to the west, toward the gate; the perimeter is its south wall. */
  booth: { x0: 109, y0: 36, x1: 114, y1: 40 },
  /** The back strip's east run, behind the garage and the counting house; the strip down the east wall. */
  eastBack: { x0: 64, y0: 5, x1: 123, y1: 9 },
  eastStrip: { x0: 120, y0: 9, x1: 123, y1: 40 },
  /** The neighbours' roofs east of the depot's wall. */
  eastRoofs: { x0: 124, y0: 4, x1: 127, y1: 41 },
} as const satisfies Record<string, Rect>;

/** The counting house's rooms and the garage's store (their floors: the walls between them are the partitions). */
export const EAST_ROOMS = {
  bankLobby: { x0: 96, y0: 16, x1: 103, y1: 22 },
  guardRoom: { x0: 96, y0: 10, x1: 103, y1: 15 },
  bankCorridor: { x0: 104, y0: 10, x1: 119, y1: 12 },
  counting: { x0: 104, y0: 13, x1: 111, y1: 22 },
  vault: { x0: 112, y0: 13, x1: 119, y1: 22 },
  store: { x0: 83, y0: 10, x1: 87, y1: 15 },
} as const satisfies Record<string, Rect>;

/** The east gate: a gap in the south wall (its first tile and width); the cut in the chain-link along the street. */
export const EAST_GATE = { x: 104, y: 40, width: 4 } as const;
export const CHAIN_LINK = { x0: 64, x1: 77, y: 40, cut: 70 } as const;

/** The east yard's doors (layout.ts DoorPlan). */
export const EAST_DOORS = {
  /** In the wall between the yards, by the forecourt. */
  yardDoor: { tx: 59, ty: 22, angle: EAST, floor: "gravel", outdoors: true, lockdown: true },
  /** The lot's second steel door, onto the east back strip. */
  lotEast: { tx: 63, ty: 6, angle: EAST, def: "steel-door", floor: "gravel", outdoors: true, lockdown: true },
  garageWest: { tx: 66, ty: 13, angle: WEST, floor: "concrete", lockdown: true },
  /** Locked at night, like the office's back door. */
  garageBack: { tx: 77, ty: 9, angle: NORTH, floor: "concrete", locked: true },
  /** The garage's store room: locked, the takings of the week inside. */
  store: { tx: 82, ty: 12, angle: WEST, floor: "concrete", locked: true },
  bankFront: { tx: 99, ty: 22, angle: SOUTH, lockdown: true },
  guardRoom: { tx: 99, ty: 15, angle: NORTH },
  guardCorridor: { tx: 103, ty: 11, angle: EAST },
  /** From the lobby into the counting room: the way past the guard room. */
  countingLobby: { tx: 103, ty: 18, angle: EAST },
  counting: { tx: 107, ty: 12, angle: NORTH },
  vault: { tx: 115, ty: 12, angle: NORTH, def: "steel-door" },
  bankBack: { tx: 110, ty: 9, angle: NORTH, locked: true },
  /** At the corridor's east end, onto the dark strip along the east wall. */
  bankSide: { tx: 119, ty: 11, angle: EAST, locked: true },
} as const satisfies Record<string, DoorPlan>;

/** The east yard's places (m). */
export const EAST_SPOTS = {
  /** The middle of the east gateway, of the cut in the chain-link. */
  eastGate: { x: 106, y: 40.5 },
  cut: { x: 70.5, y: 40.5 },
  /** The third way out, at the street's east end. */
  streetEast: { x: 123.5, y: 43.5, radius: 2.2 },
  /** The guards' posts in the east yard, in the placements' order. */
  eastGatePost: { x: 108.5, y: 37.5 },
  garagePost: { x: 77.5, y: 26.5 },
  bankPost: { x: 99.5, y: 19.5 },
  parkPost: { x: 96.5, y: 27.5 },
  /** The vault's safe spot, and where a thief stands to work it. */
  vaultSafe: { x: 118.45, y: 17 },
  atVaultSafe: { x: 117.35, y: 17 },
} as const;

/**
 * The east yard's loot: a cash box in the garage's store, a cash box and a jewel case in the counting room, a crate of
 * gold in the vault's cage; then its spare spots (no `def`) — under the fuel canopy, between the trailers, on the east
 * back strip, down the east strip.
 */
export const EAST_LOOT = [
  { def: "cash-box", x: 85, y: 13.3, angle: 0.5 },
  { def: "cash-box", x: 109.3, y: 15.5, angle: -0.8 },
  { def: "jewel-case", x: 105.5, y: 20.3, angle: 0.3 },
  { def: "gold-crate", x: 114.5, y: 20.3, angle: 1.4 },
  { x: 72.5, y: 33.5, angle: 2.4 },
  { x: 83, y: 33.5, angle: -0.4 },
  { x: 96.5, y: 6.5, angle: 0.7 },
  { x: 121.5, y: 33.5, angle: -2.2 },
] as const;
