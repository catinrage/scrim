/**
 * Dust Valley's plan: the map's size, every district's rectangle, the road
 * nodes and the named spots the scenarios and tests use. All in tiles
 * (1 m); rectangles are x0, y0 inclusive, x1, y1 exclusive.
 *
 *            north ridge
 *   ┌──────────────────────────────────────────────────────────┐
 *   │  oasis        north road ═══════════════ village ▣▣▣     │
 *   │ ┌──────┐          ║                        ║             │
 *   │ │ FOB  │  rocks   ║   ruins       ┌────────╨──────┐      │
 *   │ │(task │═══ checkpoint ═══ crossroads ═══ gate TOWN  B   │
 *   │ │force)│              ║             │ (raiders)     │    │
 *   │ └──────┘  wadi   ┌────╨─────┐       │               │    │
 *   │  south track ═══ │ compound │ ═════ └───────────────┘    │
 *   └──────────────────────────────────────────────────────────┘
 *            south ridge
 *
 * Team 1 (the task force) holds the forward operating base in the west,
 * team 0 (the raiders) the town in the east: 150 m apart, joined by three
 * lanes (north road through the village, the highway through the
 * checkpoint and the crossroads, the south track past the compound) and the
 * open desert between them.
 */
import type { Rect } from "../builder";

export const VALLEY = { w: 192, h: 128, seed: 0x0d57a11e } as const;

export const DISTRICTS = {
  base: { x0: 6, y0: 38, x1: 53, y1: 97 },
  checkpoint: { x0: 56, y0: 54, x1: 78, y1: 80 },
  crossroads: { x0: 86, y0: 52, x1: 112, y1: 80 },
  village: { x0: 118, y0: 5, x1: 188, y1: 45 },
  compound: { x0: 78, y0: 86, x1: 117, y1: 119 },
  town: { x0: 124, y0: 46, x1: 188, y1: 123 },
  oasis: { x0: 44, y0: 5, x1: 80, y1: 21 },
  ruins: { x0: 100, y0: 32, x1: 118, y1: 50 },
  northDesert: { x0: 30, y0: 30, x1: 90, y1: 60 },
  southDesert: { x0: 36, y0: 76, x1: 78, y1: 124 },
} as const satisfies Record<string, Rect>;

export type DistrictName = keyof typeof DISTRICTS;

/**
 * Road nodes (centre lines between whole tiles for even widths): the
 * highway on y 67 (tiles 62–71), the north road on y 26 (22–29), the
 * crossroads' north–south road on x 96 (92–99), the base's inner roads on
 * x 28 / y 67, the town's streets on x 156 / y 67.
 */
export const NODES = {
  baseYard: [28, 67],
  baseGate: [52, 67],
  checkpointWest: [57, 67],
  checkpointEast: [77, 67],
  crossroads: [96, 67],
  townGate: [128, 67],
  plaza: [156, 67],
  baseNorthGate: [28, 40],
  northBend: [28, 26],
  northJunction: [96, 26],
  villageSquare: [156, 26],
  townNorth: [156, 47],
  compoundGate: [96, 84],
  villa: [96, 98],
  baseSouthGate: [28, 95],
  southBend: [28, 110],
  compoundWest: [72, 110],
  townSouth: [156, 103],
  compoundEast: [122, 103],
} as const satisfies Record<string, readonly [number, number]>;

export type NodeName = keyof typeof NODES;

/** Places the scenarios and tests use (tile centres, on open floor). */
export const SPOTS = {
  baseSpawn: { x: 13.5, y: 79.5 },
  motorPool: { x: 16.5, y: 55.5 },
  vehicleBay: { x: 15.5, y: 44.5 },
  helipad: { x: 42.5, y: 82.5 },
  mortarPits: { x: 15.5, y: 94.5 },
  baseGate: { x: 50.5, y: 66.5 },
  checkpoint: { x: 66.5, y: 66.5 },
  crossroads: { x: 96.5, y: 66.5 },
  teaHouse: { x: 104.5, y: 58.5 },
  highway: { x: 112.5, y: 66.5 },
  townGate: { x: 131.5, y: 66.5 },
  plaza: { x: 156.5, y: 66.5 },
  market: { x: 156.5, y: 54.5 },
  townSpawn: { x: 179.5, y: 71.5 },
  tunnel: { x: 168.5, y: 90.5 },
  townSouth: { x: 156.5, y: 103.5 },
  villageSquare: { x: 156.5, y: 25.5 },
  village: { x: 138.5, y: 20.5 },
  mosque: { x: 170.5, y: 20.5 },
  compound: { x: 96.5, y: 94.5 },
  villa: { x: 96.5, y: 108.5 },
  garden: { x: 84.5, y: 95.5 },
  oasis: { x: 60.5, y: 12.5 },
  ruins: { x: 109.5, y: 41.5 },
  wadi: { x: 58.5, y: 100.5 },
  northRoad: { x: 64.5, y: 25.5 },
  desert: { x: 70.5, y: 44.5 },
} as const;
