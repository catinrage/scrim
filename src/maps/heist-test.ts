/**
 * Heist's test map (docs/plan M14: the mode's proof, not the level — that is
 * the level track's): a walled depot yard at night, 36 × 24 m.
 *
 *  - The gate is in the west wall; the thieves start on the driveway inside
 *    it, and the way out is there too (an `extraction` placement).
 *  - The office stands in the east: a hall behind the front door (west,
 *    under the yard's floodlight), a south room behind the side door (south,
 *    in the dark), and the safe's room in its north-east corner, reached
 *    through the hall. Doorways are open gaps until doors come. Lanterns
 *    hang inside.
 *  - Two guard posts (`guard-post` placements): one on the path outside the
 *    front door, in the floodlight's pool, facing the gate; one in the hall,
 *    facing the front door. Waypoints mark two patrol routes for the guards'
 *    brain to come: "yard" and "office".
 *  - Crates, sandbags and a low wall give the yard its shadows and cover.
 */
import type { MapDef } from "../sim/map-types";

/** Spots the tests and the shot scenarios use (m). */
export const HEIST_SPOTS = {
  /** Where the first thief starts, on the driveway inside the gate. */
  start: { x: 2.5, y: 10.5 },
  /** The way out's middle and radius. */
  wayOut: { x: 3.5, y: 11.5, radius: 2.2 },
  /** The safe, and where a thief stands to work its lock (a metre in front of its door, which faces west). */
  safe: { x: 32.5, y: 5.5 },
  atSafe: { x: 31.4, y: 5.5 },
  /** The doors (open gaps): the front one in the west wall, the side one in the south wall, the safe room's. */
  frontDoor: { x: 20.5, y: 9.5 },
  sideDoor: { x: 27.5, y: 13.5 },
  safeDoor: { x: 27.5, y: 7.5 },
  /** The guards' posts, in the placements' order. */
  yardPost: { x: 17.5, y: 9.5 },
  hallPost: { x: 23.5, y: 9.5 },
} as const;

export const HEIST_TEST: MapDef = {
  // A test map's id starts with "test-" (as the test yard's): that keeps it out of the lists of maps players pick from.
  id: "test-heist",
  name: "Depot (test)",
  radarRange: 22,
  map: [
    "ZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ",
    "Z,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,Z",
    "Z,,,,,,,,,xX,,,,,q,,,,,,,,,,,,,b,,,Z",
    "Z,,,,,,,,,xx,,,,,,,ccccccccccccccc,Z",
    "Z,,,,,,,,,,,,,,,,,,cWWWWWWWWWWWWWWcZ",
    "Z,,,,,,,,,,,,,,,,,,cW------W-----WcZ",
    "Z,,,,,,,,,,,,,,,,,,cW--l---W--l--WcZ",
    "Z,,,,,,,,,,,,,,,,,,cW---i--------WyZ",
    "Z,,,,,,,,,,,,,,,,,,cW------W-----WcZ",
    "Z,,,,,,,,,,,,,cccccc-------WWWWWWWcZ",
    "Mk1kkkkkkkkkk,,,,,,cW------------WcZ",
    "Mkkkkkkkkkkkk,,,,,,cW--l---i--l--WcZ",
    "Mk1kkkkkkkkkk,,,,,,cW2---------2-WcZ",
    "Z,,,,,,,,,,,,,,,,,,cWWWWWWW-WWWWWWcZ",
    "Z,,,,,,,,,,,,,,,,G,ccccccccccccccccZ",
    "Z,,,,,,,,,,,,,,,,,,,,,,,,,,q,,,,,,,Z",
    "Z,,,,,xx,,,,,,,,,,,,,,,,,,,,,,,,,,,Z",
    "Z,,,,,xX,,,,,sss,,,,,,,,,,,,,,b,,,,Z",
    "Z,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,Z",
    "Z,,,,,,,,q,,,,,,,,,,,,,nn,,,,,,,,,,Z",
    "Z,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,Z",
    "Z,,,,,,,,,,,,,,,,,,,,,,,,,,,,,xx,,,Z",
    "Z,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,,Z",
    "ZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ",
  ],
  legend: {
    // The yard's wall of concrete slabs, and the gate's steel leaves in it.
    Z: { tile: { solid: "tall", wall: "concrete" } },
    M: { tile: { solid: "wall", wall: "metal" } },
    // The office: plaster walls under a flat roof.
    W: { tile: { solid: "wall", wall: "plaster", trim: true } },
    // The driveway's asphalt, the concrete round the office.
    k: { tile: { floor: "asphalt" } },
    c: { tile: { floor: "concrete" } },
    // Lanterns hanging inside the office.
    l: { tile: { floor: "paving", covered: true }, marker: { kind: "prop", prop: "lantern" } },
    // The yard's floodlight on its pole, aimed at the path to the front door and the driveway beyond it.
    G: { tile: { floor: "earth" }, marker: { kind: "prop", prop: "floodlight", rot: -2.1 } },
    b: { tile: { floor: "earth" }, marker: { kind: "prop", prop: "barrel" } },
    // Where the thieves start (the driveway) and where guards without a post do (the south room).
    "1": { tile: { floor: "asphalt" }, marker: { kind: "spawn", team: 0, angle: 0 } },
    "2": { tile: { floor: "paving", covered: true }, marker: { kind: "spawn", team: 1, angle: Math.PI } },
    // The patrol routes' waypoints: round the yard, and through the office.
    q: { tile: { floor: "earth" }, marker: { kind: "waypoint", route: "yard" } },
    y: { tile: { floor: "concrete" }, marker: { kind: "waypoint", route: "yard" } },
    i: { tile: { floor: "paving", covered: true }, marker: { kind: "waypoint", route: "office" } },
  },
  entities: [
    // The safe in the north-east room, its door toward the room (west).
    { kind: "safe", x: HEIST_SPOTS.safe.x, y: HEIST_SPOTS.safe.y, angle: Math.PI },
    // The way out, inside the gate.
    { kind: "extraction", x: HEIST_SPOTS.wayOut.x, y: HEIST_SPOTS.wayOut.y, angle: 0, params: { radius: HEIST_SPOTS.wayOut.radius } },
    // The guards' posts: outside the front door, facing the gate; in the hall, facing the front door.
    { kind: "guard-post", x: HEIST_SPOTS.yardPost.x, y: HEIST_SPOTS.yardPost.y, angle: Math.PI, params: { route: "yard" } },
    { kind: "guard-post", x: HEIST_SPOTS.hallPost.x, y: HEIST_SPOTS.hallPost.y, angle: Math.PI, params: { route: "office" } },
  ],
};
