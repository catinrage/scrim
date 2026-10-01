/**
 * A small night test map for the world pieces Heist is built from (sim/doors/, sim/lamps/, sim/noise.ts): a walled,
 * roofed annex in a yard, with a porch along its south wall.
 *
 * - Two doorways in the south wall, onto the porch: a **wooden door** (tile 10, 9) and a **steel door**, locked
 *   (tile 14, 9). Both face south, out of the annex.
 * - **Two lanterns on a switch**: the porch's (circuit "porch": tiles 9 and 15, 10), their switch on the wall between
 *   the doors. Two more inside (circuit "room": tiles 9 and 15, 8, a step inside the doors, so their light falls out
 *   through an open one), their switch on the inside of that wall.
 * - **A fuse box** on the annex's west wall, outside: every lamp of the map is its.
 * - Waypoints in the yard and one in the annex, so a patrolling bot uses the door.
 *
 * `ANNEX` names its spots for the tests and the stills (tools/scenarios/heist-world.ts).
 */
import type { MapDef } from "../sim/map-types";

/** Where things are (m; tiles for the doors): the tests' and the stills' spots. */
export const ANNEX = {
  woodDoor: { tx: 10, ty: 9 },
  steelDoor: { tx: 14, ty: 9 },
  /** In front of each door on the porch, and just inside the wooden one. */
  porchWood: { x: 10.5, y: 10.6 },
  porchSteel: { x: 14.5, y: 10.6 },
  inside: { x: 10.5, y: 8.4 },
  /** By the porch's switch, the room's, and the fuse box. */
  porchSwitch: { x: 12.5, y: 10.7 },
  roomSwitch: { x: 12.5, y: 8.3 },
  fuseBox: { x: 6.3, y: 7.5 },
  /** The middle of the yard south of the porch: where the stills look from, and where a noise maker lands. */
  yard: { x: 12.5, y: 13.5 },
} as const;

export const TEST_ANNEX: MapDef = {
  id: "test-annex",
  name: "Test Annex",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    "H..........................H",
    "H.A......................B.H",
    "H..........................H",
    "H......###########.........H",
    "H......#---------#.........H",
    "H......#---------#.........H",
    "H......#----W----#.........H",
    "H......#-r-----r-#.........H",
    "H......###+###+###.........H",
    "H......--p-----p--.........H",
    "H..........................H",
    "H....w...............w.....H",
    "H..........................H",
    "H..........................H",
    "H..............o...........H",
    "H..........................H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
  legend: {
    "+": { tile: { floor: "paving", covered: true } },
    r: { tile: { floor: "paving", covered: true }, marker: { kind: "prop", prop: "lantern", circuit: "room" } },
    p: { tile: { floor: "paving", covered: true }, marker: { kind: "prop", prop: "lantern", circuit: "porch" } },
    W: { tile: { floor: "paving", covered: true }, marker: { kind: "waypoint" } },
  },
  entities: [
    { kind: "door", x: 10.5, y: 9.5, angle: Math.PI / 2 },
    { kind: "door", x: 14.5, y: 9.5, angle: Math.PI / 2, params: { def: "steel-door" } },
    { kind: "switch", x: 12.5, y: 10.3, angle: Math.PI / 2, params: { circuit: "porch" } },
    { kind: "switch", x: 12.5, y: 8.7, angle: -Math.PI / 2, params: { circuit: "room" } },
    { kind: "switch", x: 6.6, y: 7.5, angle: Math.PI, params: { def: "fuse-box" } },
  ],
};
