/**
 * What is fixed to the Depot: its doors, its lamps and what switches them,
 * the safe and the way out (the placement contracts: docs/plan M14).
 *
 * **Lamps and circuits.** Every lamp is on a named circuit with a switch
 * where a hand would look for it; the fuse box on the warehouse's back wall
 * names no circuit, so every lamp of the depot is its.
 *
 * | circuit   | lamps                                             | switch                                   |
 * | --------- | ------------------------------------------------- | ---------------------------------------- |
 * | gate      | the floodlight across the gateway, the hut's lamp | in the hut                               |
 * | yard      | the lamp post over the forecourt's parking bays   | on the hut's back wall, outside          |
 * | dock      | the floodlight over the apron                     | inside the dock door, west jamb          |
 * | warehouse | the loading floor's, the middle aisle's, and the  | inside the dock door, east jamb          |
 * |           | bulkhead on its back wall, by the fuse box        |                                          |
 * | walkway   | the lamp under the canopy                         | in the warehouse, by its east door       |
 * | lobby     | the lobby's lamp, the bulkhead by the front door  | in the lobby, by the front door          |
 * | corridor  | two big lamps along it: no dark stretch           | at both of its ends                      |
 * | office    | the first office's lamp (the lit window)          | in that office, on the corridor's wall   |
 * | safe      | the lamp in the safe's room                       | in the room, on its west wall            |
 * | back      | the bulkhead by the back door                     | in the corridor, east of the back door   |
 *
 * The yard's big lights leave three pools — the apron (a fan south of the
 * dock), the gate (a fan east across the gateway and the hut's front), the
 * forecourt (a disc) — and between them the dark lane up the drive. The
 * bulkheads leave small ones where a hand has work to do in the open: the
 * front door (the yard guard stops in it), the back door's lock, the fuse
 * box — whoever pulls it stands in the light it kills.
 *
 * Fifteen lamps: with the way out's glow, one frame's sixteen lights
 * (render/frame-uniforms.ts MAX_LIGHTS) show the whole depot; in play the
 * view holds a handful, and the guards' flashlights have room.
 */
import type { MapBuilder } from "../builder";
import { BLOCKS, DEPOT_SPOTS, DOORS, LOOT_SPOTS, SAFE_SPOTS, type Circuit, type DoorName, type DoorPlan } from "./layout";

const EAST = 0;
const SOUTH = Math.PI / 2;
const WEST = Math.PI;
const NORTH = -Math.PI / 2;
/** How far off a wall's face a bulkhead is placed (m): on it, in the open tile before it. */
const WALL_FACE = 0.02;

export function doors(b: MapBuilder): void {
  for (const name of Object.keys(DOORS) as DoorName[]) {
    const d: DoorPlan = DOORS[name];
    const params = { ...(d.def ? { def: d.def } : {}), ...(d.locked === undefined ? {} : { locked: d.locked }), ...(d.lockdown ? { lockdown: true } : {}) };
    b.entity("door", d.tx + 0.5, d.ty + 0.5, d.angle, Object.keys(params).length > 0 ? params : undefined);
  }
}

/** A lantern hung under a roof (`scale` under 0.95: an old one that dips and stutters; over 1: a big one that reaches further). */
const lantern = (b: MapBuilder, x: number, y: number, circuit: Circuit, scale = 1): void => void b.prop("lantern", x, y, { circuit, scale });

/** A bulkhead on the wall's face at (x, y), looking `out` of it. */
const bulkhead = (b: MapBuilder, x: number, y: number, out: number, circuit: Circuit): void => void b.prop("bulkhead", x, y, { rot: out, circuit });

export function lamps(b: MapBuilder): void {
  // The gate: a floodlight inside its west jamb, across the gateway and the hut's front; the hut's own lamp.
  b.prop("floodlight", 29.5, 37.5, { rot: 0.17, circuit: "gate" });
  lantern(b, 38.4, 38.1, "gate", 1.2);
  // The forecourt's lamp post, at the foot of the line between the first two parking bays: its arm reaches north over
  // them, near enough the office for its front — the window, the walk — to stand in its light, and a bay away from the
  // container parked in the third, whose shadow it throws at the east wall.
  b.prop("streetlight", 46.5, 27.1, { rot: NORTH, scale: 0.8, circuit: "yard" });
  // The dock: a floodlight on the warehouse's corner of the door, down across the apron.
  b.prop("floodlight", 20.5, 24.5, { rot: 1.75, circuit: "dock" });
  // The warehouse: one lamp over the loading floor — its light falls out of the dock door —, one over the middle aisle
  // between the shelving's north runs (the cross aisle south of it stays in the dark); and outside, on its back wall,
  // the bulkhead a step east of the fuse box.
  lantern(b, 17.5, 21.2, "warehouse");
  lantern(b, 17.5, 12.2, "warehouse");
  bulkhead(b, 12.2, BLOCKS.warehouse.y0 - WALL_FACE, NORTH, "warehouse");
  lantern(b, DEPOT_SPOTS.walkway.x, DEPOT_SPOTS.walkway.y, "walkway");
  // The office: the lobby and the bulkhead outside its front door, the corridor's two, the first office's by its
  // window, the safe's room.
  lantern(b, 37.5, 13.2, "lobby");
  bulkhead(b, DOORS.front.tx + 1.7, BLOCKS.office.y1 + WALL_FACE, SOUTH, "lobby");
  for (const x of [45.5, 54.5]) lantern(b, x, 11, "corridor", 1.35);
  lantern(b, 43.9, 16.2, "office", 1.5);
  lantern(b, 56.2, 14.2, "safe");
  // By the back door, under its porch: a bulkhead.
  bulkhead(b, DOORS.back.tx + 1.5, BLOCKS.office.y0 - WALL_FACE, NORTH, "back");
}

/** A switch on the wall behind (x, y), facing `angle` out of it. */
const lightSwitch = (b: MapBuilder, x: number, y: number, angle: number, circuit: Circuit): void => void b.entity("switch", x, y, angle, { circuit });

export function switches(b: MapBuilder): void {
  // Each a good step from any door or the safe, and two metres from the next: E is never in doubt between two things.
  lightSwitch(b, 39.6, 38.5, WEST, "gate");
  lightSwitch(b, 41.4, 38.5, EAST, "yard");
  lightSwitch(b, 15.5, 22.6, NORTH, "dock");
  lightSwitch(b, 19.5, 22.6, NORTH, "warehouse");
  lightSwitch(b, 26.6, 13.5, WEST, "walkway");
  lightSwitch(b, 35.5, 16.6, NORTH, "lobby");
  lightSwitch(b, 41.5, 10.4, SOUTH, "corridor");
  lightSwitch(b, 57.5, 10.4, SOUTH, "corridor");
  lightSwitch(b, 46.5, 10.4, SOUTH, "back");
  lightSwitch(b, 45.5, 13.4, SOUTH, "office");
  lightSwitch(b, 54.4, 15.5, EAST, "safe");
  // The fuse box, on the warehouse's back wall: no circuit named, every lamp is its.
  b.entity("switch", DEPOT_SPOTS.fuseBox.x, DEPOT_SPOTS.fuseBox.y, NORTH, { def: "fuse-box" });
}

/**
 * The safes, each its door toward its room (layout.ts SAFE_SPOTS: the heist keeps one); the ways out, in the lot and at
 * the street's west end; the loot lying about, and its spare spots (layout.ts LOOT_SPOTS).
 */
export function objectives(b: MapBuilder): void {
  for (const safe of SAFE_SPOTS) b.entity("safe", safe.x, safe.y, safe.angle);
  b.entity("extraction", DEPOT_SPOTS.wayOut.x, DEPOT_SPOTS.wayOut.y, 0, { radius: DEPOT_SPOTS.wayOut.radius });
  b.entity("extraction", DEPOT_SPOTS.street.x, DEPOT_SPOTS.street.y, 0, { radius: DEPOT_SPOTS.street.radius });
  for (const l of LOOT_SPOTS) b.entity("loot", l.x, l.y, l.angle, l.def ? { def: l.def } : undefined);
}

/**
 * Depot security cameras & breakable side-room glass windows (Heist Security Pass, M14).
 *
 * - 4 mounted sweeping cameras covering the Forecourt, Warehouse Dock Apron, East Garage Apron,
 *   and East Counting House Vault corridor (power down when the fuse box is pulled).
 * - 4 breakable glass windows over the Office and Counting House side-room sills so thieves can
 *   smash through for alternate entry/escape routes (emitting a loud sound ring).
 */
export function security(b: MapBuilder): void {
  // Mounted sweeping security cameras (wall-mounted, high enough to scan over low cover).
  b.entity("security-camera", 47.5, 18.2, SOUTH, { range: 11, sweep: 0.65, period: 9.0, phase: 0.0 });
  b.entity("security-camera", 17.5, 24.2, SOUTH, { range: 11, sweep: 0.6, period: 8.5, phase: 1.5 });
  b.entity("security-camera", 75.5, 25.2, SOUTH, { range: 12, sweep: 0.65, period: 9.5, phase: 3.1 });
  b.entity("security-camera", 118.4, 11.0, WEST, { range: 12, sweep: 0.32, period: 7.5, phase: 0.7 });

  // Breakable glass windows sitting on side-room sill tiles (SOLID.Low until smashed).
  b.entity("window", 43.5, 17.5, SOUTH); // Office A onto Forecourt
  b.entity("window", 50.5, 17.5, SOUTH); // Office B onto Forecourt
  b.entity("window", 101.5, 22.5, SOUTH); // Counting House Lobby onto Front
  b.entity("window", 106.5, 22.5, SOUTH); // Counting Room onto Front
}
