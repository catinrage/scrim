/**
 * Test maps for grenades, line of sight and bots (not a test file itself),
 * plus a few helpers to fly a grenade body outside a Sim.
 */
import { PROJECTILES } from "../src/sim/content";
import { GameMap } from "../src/sim/game-map";
import { bounceOf, stepGrenadeBody, type Contact, type GrenadeBody } from "../src/sim/projectiles/motion-bounce";
import { parseMap } from "../src/sim/map-parser";
import type { MapDef } from "../src/sim/map-types";
import { TICK_DT } from "../src/sim/types";

/**
 * 24 × 14 physics yard: a 3 × 3 crate block (x 6–8, y 3–5, 0.95 m, wood), a
 * one-tile-thick tall wall (x 16, y 4–9, 3 m), and a covered strip (x 1–9,
 * y 9–11) under the 2.2 m roof. Open sand elsewhere.
 */
export const PHYS_DEF: MapDef = {
  id: "test-phys",
  name: "Physics Yard",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHH",
    "H......................H",
    "H......................H",
    "H.....xxx..............H",
    "H.....xxx.......H......H",
    "H.....xxx.......H......H",
    "H...............H......H",
    "H.A.............H....B.H",
    "H...............H......H",
    "H---------......H......H",
    "H---------.............H",
    "H---------.............H",
    "H......................H",
    "HHHHHHHHHHHHHHHHHHHHHHHH",
  ],
};
export const PHYS = parseMap(PHYS_DEF);
export const PHYS_MAP = new GameMap(PHYS);

/**
 * 14 × 14 room split by a diagonal of tall blocks at (k, k) that touch only at
 * their corners: the lower-left half (cells with y > x) is sealed from the rest.
 */
export const DIAG = parseMap({
  id: "test-diag",
  name: "Diagonal",
  map: Array.from({ length: 14 }, (_, y) =>
    Array.from({ length: 14 }, (_, x) => {
      if (x === 0 || y === 0 || x === 13 || y === 13 || x === y) return "H";
      return x === 2 && y === 9 ? "A" : ".";
    }).join(""),
  ),
});
export const DIAG_MAP = new GameMap(DIAG);

/**
 * 30 × 13 bot arena: open floor round a 6 × 5 block of walls in the middle
 * (x 13–18, y 4–8), waypoints in the four corners, spawns A (west), B (east).
 */
export const ARENA = parseMap({
  id: "test-arena",
  name: "Arena",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    "H............................H",
    "H..w......................w..H",
    "H............................H",
    "H............######..........H",
    "H............######..........H",
    "H.A..........######........B.H",
    "H............######..........H",
    "H............######..........H",
    "H............................H",
    "H..w......................w..H",
    "H............................H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
});

/** Two rooms sealed from each other by a wall at x = 10. */
export const ROOMS = parseMap({
  id: "test-rooms",
  name: "Rooms",
  map: [
    "HHHHHHHHHHHHHHHHHHHHH",
    "H.........H.........H",
    "H.A.......H.......B.H",
    "H.........H.........H",
    "H..w......H......w..H",
    "HHHHHHHHHHHHHHHHHHHHH",
  ],
});

/**
 * 60 × 40 open sand with walls all round; both spawns on the west side (bots
 * patrol there, away from the east). Fair bot vision, flashbangs on bots.
 */
export const FIELD = parseMap({
  id: "test-field",
  name: "Field",
  map: Array.from({ length: 40 }, (_, y) =>
    Array.from({ length: 60 }, (_, x) => {
      if (x === 0 || y === 0 || x === 59 || y === 39) return "H";
      if (x === 2 && y === 2) return "A";
      if (x === 2 && y === 37) return "B";
      return ".";
    }).join(""),
  ),
});

/**
 * 40 × 13 yard of lanes (the heights track): open sand with one solid tile at
 * x = 10 in every other row — a crate (y 2), sandbags (y 4), a low sandstone
 * wall (y 6), all 0.95 m; a wall (y 8, 2.2 m) and a tall block (y 10, 3 m).
 * Stand west of the tile at x 5.5 and the target east at x 15.5, on the lane's
 * row (y + 0.5). Spawns A (1, 1) and B (38, 11).
 */
const lane = (c: string): string => `H${".".repeat(9)}${c}${".".repeat(28)}H`;
const open = `H${".".repeat(38)}H`;
export const LANES_ROWS: readonly string[] = [
  "H".repeat(40),
  `HA${".".repeat(37)}H`,
  lane("x"),
  open,
  lane("s"),
  open,
  lane("n"),
  open,
  lane("#"),
  open,
  lane("H"),
  `H${".".repeat(37)}BH`,
  "H".repeat(40),
];
export const LANES = parseMap({ id: "test-lanes", name: "Lanes", map: LANES_ROWS });
export const LANES_MAP = new GameMap(LANES);
/** The lanes' rows (y of the tile), by what stands at x = 10. */
export const LANE = { crate: 2, sandbags: 4, lowWall: 6, wall: 8, tall: 10 } as const;

/** Today's grenade body (the HE's definition; the three grenades share it), to fly bodies outside a Sim. */
export const HE_BODY = bounceOf(PROJECTILES.get("he"));
/** Today's grenade numbers, flattened (they were GRENADE, sim/grenade-physics.ts): radius, gravity and the bounce's. */
export const GRENADE = { radius: HE_BODY.radius, gravity: HE_BODY.gravity, ...HE_BODY.bounce } as const;
/** Today's fuses by kind (they were FUSE, sim/grenades.ts): the definitions'. */
export const FUSE = { he: PROJECTILES.get("he").fuse, flash: PROJECTILES.get("flash").fuse, smoke: PROJECTILES.get("smoke").fuse } as const;

/** A grenade body at rest-free defaults. */
export const body = (p: Partial<GrenadeBody>): GrenadeBody => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, resting: false, ...p });

export type TimedContact = Contact & { tick: number };

/**
 * Fly a body for up to `seconds` (stopping once it rests), calling `each`
 * after every tick. Returns every contact with the tick it happened on.
 */
export function fly(map: GameMap, b: GrenadeBody, seconds: number, each?: (b: GrenadeBody, tick: number) => void): TimedContact[] {
  const out: TimedContact[] = [];
  const ticks = Math.round(seconds / TICK_DT);
  for (let tick = 1; tick <= ticks && !b.resting; tick++) {
    const contacts: Contact[] = [];
    stepGrenadeBody(map, b, HE_BODY, TICK_DT, contacts);
    for (const c of contacts) out.push({ ...c, tick });
    each?.(b, tick);
  }
  return out;
}

/** True when the body's centre is inside a solid below its top (it went into a wall). */
export function insideSolid(map: GameMap, b: GrenadeBody): boolean {
  const tx = Math.floor(b.x);
  const ty = Math.floor(b.y);
  if (!map.inBounds(tx, ty)) return true;
  return b.z < map.heightAt(tx, ty) - 1e-6;
}
