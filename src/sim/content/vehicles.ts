/**
 * The vehicles (docs/ROADMAP.md Phase 8; docs/tracks/vehicles.md): their definitions (VEHICLES), the armour of their
 * hulls (PROFILES) and the blasts they go up in. A new vehicle is one definition here and its look
 * (client/looks/vehicles/). APPEND-ONLY.
 *
 * - **Pickup** (a civilian or a raiders' technical): a light truck — quick (19 m/s), nimble, a little loose at speed;
 *   a driver and a passenger in the cab. Its bonnet and bed are low: cover to crouch behind, a round crosses them. Its thin skin stops little: a 5.56 round takes ~4 % off its side, less off
 *   its engine block; one RPG, or two grenades, burn it out.
 * - **Humvee** (the task force's up-armoured M1114): wide, low, heavy — slower (16 m/s), planted; a driver, a
 *   passenger and two behind in its armoured cab, a gunner standing up through the roof in the ring with an M2 and its
 *   shield. Small arms chip it (~0.7 % a 5.56 round); the .50 bites; two RPGs or one AT mine wreck it.
 *
 * - **Quad** (appended: an ATV, a scout's or a farmer's): small, light, quick off the mark (0–50 km/h in ~2 s) and
 *   nimble (a 1.24 m wheelbase), its top speed under the pickup's on a road (16 m/s) but kept in the sand, where its
 *   knobbly tyres slide; a rider at the bars and a pillion behind who fights with its own weapon, both out in the open
 *   (no cab: rounds find them, a crash throws them about). Knee to waist high: cover for a crouched soldier, nobody's
 *   standing. Rifles hurt it (~11 % a 5.56 round off its side).
 *
 * All smoke from half their hit points, catch fire under a quarter and burn down in ~10 s — time to bail out — then
 * blow up, leaving a burning wreck. The pickup bogs down in sand (four fifths of its top speed there).
 */
import type { ResistanceProfile } from "../damage/types";
import type { BlastPayload } from "../projectiles/types";
import type { VehicleDef } from "../vehicles/types";
import { M2 } from "./emplacements";

/**
 * The hulls' armour (sim/damage/profiles.ts `resist`: the type's scale, then the facing's class against the round's
 * penetration, a `chip` getting through what cannot beat it). A blast's pressure is what wrecks a hull (explosive ×3.5
 * on an armoured one), a bullet only what beats its plate; gas and bleeding do nothing to steel.
 */
export const VEHICLE_PROFILES: readonly ResistanceProfile[] = [
  // An up-armoured Humvee: rifle rounds only chip it (a 5.56 or a 7.62 × 39: ~7 of 1000); a .50 or a .338 goes through
  // the sides; an RPG (0.95) beats every face.
  { id: "armoured-car", scale: { explosive: 3.5, fire: 0.35, melee: 0.05, blade: 0.05, gas: 0, bleed: 0 }, facing: { front: 0.75, side: 0.55, rear: 0.5, top: 0.4 }, chip: 0.2 },
  // A pickup's sheet metal: rounds go through it (half of each does harm), its engine block stops more.
  { id: "soft-car", scale: { explosive: 3, bullet: 0.5, pellet: 0.5, fire: 0.5, melee: 0.05, blade: 0.05, gas: 0, bleed: 0 }, facing: { front: 0.35, side: 0.25, rear: 0.25, top: 0.2 }, chip: 0.4 },
  // A burnt-out hull: blows ring off it and do nothing (sim/vehicles/wreck.ts).
  { id: "wreck", scale: { bullet: 0, pellet: 0, explosive: 0, fire: 0, gas: 0, melee: 0, laser: 0, crush: 0, fall: 0, bleed: 0, blade: 0 } },
];

/** A blast's bang, by how loud: whole within `near` m, gone by `far`, half through a wall. */
const bang = (near: number, far: number) => ({ near, far, throughWall: 0.5, min: 0.05, z: 1 }) as const;

/** A pickup going up: its tank and its cab — a big blast, a heavier one than an HE's (95 to 4.5 m). */
export const PICKUP_BLAST = {
  kind: "blast",
  damage: 170,
  radius: 6.5,
  lift: 0.6,
  bodyZ: 1.0,
  penetration: 0.6,
  push: true,
  carve: true,
  tiles: 0.5,
  bang: bang(5, 32),
} as const satisfies BlastPayload;

/** A Humvee going up: its fuel and whatever it carried. */
export const HUMVEE_BLAST = {
  kind: "blast",
  damage: 210,
  radius: 7.5,
  lift: 0.6,
  bodyZ: 1.0,
  penetration: 0.65,
  push: true,
  carve: true,
  tiles: 0.6,
  bang: bang(6, 36),
} as const satisfies BlastPayload;

/** A quad going up: its small tank — a blast about a grenade's. */
export const QUAD_BLAST = {
  kind: "blast",
  damage: 110,
  radius: 4.5,
  lift: 0.5,
  bodyZ: 0.7,
  penetration: 0.5,
  push: true,
  carve: true,
  tiles: 0.3,
  bang: bang(4, 26),
} as const satisfies BlastPayload;

/** How both crash: past 5 m/s a hit hurts the hull; past 3 m/s a soldier run over is hurt (and killed from ~10). */
const CRASH = { speed: 5, perSpeed: 10, bounce: 0.15, runOver: { speed: 3, perSpeed: 14 } } as const;

/** Smoking under half, burning under a quarter — down to nothing in ten seconds —, then it blows. */
const STATES = { smoking: 0.5, burning: 0.25, burnRate: 0.025 } as const;

/**
 * How tall a car's low front and rear count (m: `HullDef.sections`): a pickup's bonnet and bed — about a low wall
 * (0.95), the bonnet's top in its model (~1.1) and the bed's floor (~1.0) —, under a standing soldier's chest (1.2).
 */
const LOW_SECTION = 1.0;

/** A wreck burns black for 40 s, then smoulders; touching it while it burns hurts. */
const WRECK = { burn: 40, smoulder: 90, fire: 6, reach: 0.45 } as const;

export const PICKUP: VehicleDef = {
  id: "pickup",
  name: "Pickup",
  placement: "pickup",
  // Its bonnet (to the windscreen's foot) and its bed (behind the cab) are low — a round at a standing chest crosses
  // them; crouched behind them, a soldier is covered as behind a low wall —, its cab full height.
  hull: { length: 5.3, width: 2.0, height: 1.8, clearance: 0.3, sections: [{ length: 1.5, height: LOW_SECTION }, { length: 2.1, height: 1.8 }, { length: 1.7, height: LOW_SECTION }] },
  mass: 2000,
  drive: {
    kind: "wheeled",
    top: 19,
    reverse: 6,
    accel: 6.5,
    brake: 11,
    coast: 1,
    handbrake: 6,
    wheelbase: 3.1,
    steer: 0.62,
    steerRate: 2.6,
    steerFade: 12,
    grip: 8.5,
    drift: 0.35,
    handbrakeGrip: 0.35,
    // (appended, with the quad) It bogs down a little in the sand: four fifths of its top speed there, a little less grip.
    ground: { sand: { top: 0.8, grip: 0.9 } },
  },
  hp: 450,
  profile: "soft-car",
  states: STATES,
  // Thin doors: a blast on the hull reaches those inside.
  occupants: { blast: 0.3, wreck: 200, crash: 10, perSpeed: 5 },
  crash: CRASH,
  explosion: PICKUP_BLAST,
  wreck: WRECK,
  reach: 1.3,
  headlight: { x: 2.6, z: 0.92, reach: 28 },
  seatKeys: true,
  // Those aboard see a little wider, and ahead the way it goes (the pickup's look holds the camera to it).
  screen: { height: 21, lead: 0.55, leadMax: 9 },
  mounts: [],
  seats: [
    // The driver on the left of the cab, its passenger on the right; each gets out by its own door.
    { name: "driver", at: { x: 0.25, y: -0.42, z: 0 }, control: "drive", mounts: [], stance: "stand", exit: { x: 0.25, y: -1.55, z: 0 }, inside: true },
    { name: "passenger", at: { x: 0.25, y: 0.42, z: 0 }, control: "none", mounts: [], stance: "stand", exit: { x: 0.25, y: 1.55, z: 0 }, inside: true },
  ],
};

export const HUMVEE: VehicleDef = {
  id: "humvee",
  name: "Humvee",
  placement: "humvee",
  hull: { length: 4.9, width: 2.3, height: 1.85, clearance: 0.4 },
  mass: 4500,
  drive: {
    kind: "wheeled",
    top: 16,
    reverse: 5,
    accel: 5,
    brake: 10,
    coast: 1.2,
    handbrake: 6,
    wheelbase: 3.3,
    steer: 0.56,
    steerRate: 2.2,
    steerFade: 11,
    grip: 8,
    drift: 0.25,
    handbrakeGrip: 0.4,
  },
  hp: 1000,
  profile: "armoured-car",
  states: STATES,
  occupants: { blast: 0.12, wreck: 220, crash: 12, perSpeed: 4 },
  crash: CRASH,
  explosion: HUMVEE_BLAST,
  wreck: WRECK,
  reach: 1.3,
  headlight: { x: 2.34, z: 1.02, reach: 26 },
  seatKeys: true,
  screen: { height: 22, lead: 0.55, leadMax: 8 },
  // The M2 in the roof ring (its traverse about the ring's centre), all round; its muzzle over the roof.
  mounts: [{ item: M2.id, at: { x: -0.35, y: 0, z: 2.15 }, arc: Math.PI, turn: 2, reach: 1.65 }],
  seats: [
    { name: "driver", at: { x: 0.35, y: -0.5, z: 0 }, control: "drive", mounts: [], stance: "stand", exit: { x: 0.35, y: -1.7, z: 0 }, inside: true },
    // The gunner stands in the ring behind the gun's grips, its chest at the gun's height; Crouch drops it into the hull.
    { name: "gunner", at: { x: -0.5, y: 0, z: 0.95 }, control: "aim", mounts: [0], stance: "stand", exit: { x: -1.6, y: -1.7, z: 0 } },
    { name: "passenger", at: { x: 0.35, y: 0.5, z: 0 }, control: "none", mounts: [], stance: "stand", exit: { x: 0.35, y: 1.7, z: 0 }, inside: true },
    { name: "rear left", at: { x: -0.85, y: -0.5, z: 0 }, control: "none", mounts: [], stance: "stand", exit: { x: -0.85, y: -1.7, z: 0 }, inside: true },
    { name: "rear right", at: { x: -0.85, y: 0.5, z: 0 }, control: "none", mounts: [], stance: "stand", exit: { x: -0.85, y: 1.7, z: 0 }, inside: true },
  ],
};

/** A quad's wreck: a small fire on a bare frame. */
const QUAD_WRECK = { burn: 22, smoulder: 60, fire: 5, reach: 0.35 } as const;

/**
 * The quad's saddle: its rider ahead at the bars, its pillion behind; each steps off its own side. What a pillion's
 * hands may not do off a moving saddle: set something down (a mine, a sandbag, a building), cuff someone.
 */
const PILLION_BARS = ["deploy", "build", "restrain"] as const;

export const QUAD: VehicleDef = {
  id: "quad",
  name: "Quad",
  placement: "quad",
  // Its racks low (knee high), its tank and saddle about a low wall's height: a crouched soldier behind it is covered,
  // a standing one's chest is over it. Its riders sit above it, out in the open.
  hull: { length: 2.1, width: 1.2, height: 0.95, clearance: 0.25, sections: [{ length: 0.45, height: 0.8 }, { length: 1.2, height: 0.95 }, { length: 0.45, height: 0.85 }] },
  mass: 380,
  drive: {
    kind: "wheeled",
    top: 16,
    reverse: 5,
    accel: 11,
    brake: 10,
    coast: 1.4,
    handbrake: 7,
    wheelbase: 1.24,
    steer: 0.6,
    steerRate: 4.2,
    steerFade: 9,
    grip: 10,
    drift: 0.45,
    handbrakeGrip: 0.3,
    // Its knobbly tyres keep its speed off the road; the sand and the dirt let them slide.
    ground: { sand: { grip: 0.8, drift: 0.45 }, earth: { grip: 0.9, drift: 0.2 } },
  },
  hp: 160,
  profile: "soft-car",
  states: STATES,
  // Nothing round its riders: a blast reaches them as their own bodies meet it; a crash throws them about.
  occupants: { blast: 0, wreck: 120, crash: 8, perSpeed: 6, open: true },
  crash: { speed: 5, perSpeed: 10, bounce: 0.2, runOver: { speed: 3, perSpeed: 10 } },
  explosion: QUAD_BLAST,
  wreck: QUAD_WRECK,
  reach: 1.1,
  headlight: { x: 1.0, z: 0.6, reach: 22 },
  seatKeys: true,
  screen: { height: 20, lead: 0.5, leadMax: 8 },
  mounts: [],
  seats: [
    { name: "rider", at: { x: 0.12, y: 0, z: 0 }, control: "drive", mounts: [], stance: "sit", exit: { x: 0.12, y: -1.1, z: 0 } },
    { name: "pillion", at: { x: -0.5, y: 0, z: 0 }, control: "hands", mounts: [], stance: "sit", exit: { x: -0.5, y: 1.1, z: 0 }, barred: PILLION_BARS },
  ],
};

/** Every vehicle, in the registry's order. */
export const VEHICLE_DEFS: readonly VehicleDef[] = [PICKUP, HUMVEE, QUAD];

/**
 * The most hulls a match holds at once, vehicles and wrecks together (appended, M9): a `spawnVehicle` past it is
 * refused (sim/sim.ts) — whoever asks, the sandbox's operator or, on a server with `sv.cheats`, a guest.
 */
export const VEHICLES_MOST = 32;
