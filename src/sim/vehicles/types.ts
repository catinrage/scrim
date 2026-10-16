/**
 * Vehicles (docs/design/foundation.md §3.8; docs/tracks/vehicles.md): one entity kind, `vehicle`, configured by a
 * definition — plain data in the VEHICLES registry (src/sim/content/vehicles.ts) — and driven by a drive model named
 * by the definition (DRIVES, code: sim/vehicles/drive.ts). A new vehicle is a definition (and its look): its hull, its
 * drive, its seats and mounts (the seat and mount framework of sim/seats/, which it extends as a `CrewDef`), its armour
 * by facing, its hit points, what it does as it is wrecked, and the wreck it leaves.
 *
 * Frames: a point on a vehicle is in its own frame — x forward along its heading, y to its right, z up from the floor.
 */
import type { BlastPayload } from "../projectiles/types";
import type { CrewDef, CrewedEntity } from "../seats/types";
import type { Entity } from "../world/entity";
import type { Surface } from "../map-types";

/** The hull: a box in plan filling a band of heights from the floor. */
export interface HullDef {
  /** Along its heading, across it, and how tall (m): its body and what soldiers, walls and other hulls meet. */
  readonly length: number;
  readonly width: number;
  readonly height: number;
  /** How far its belly is off the floor (m): it cannot climb a solid taller than this (every solid, today). */
  readonly clearance: number;
  // appended (the owner's ask: a car's low front and rear are cover to crouch behind, and a round crosses them)
  /**
   * Its height along its length, nose to tail: each section `length` m long and `height` m tall (whatever they leave
   * of the hull at its tail: `height`). A pickup's bonnet and bed are low — about a low wall —, its cab full height.
   * Every line that meets the hull meets each section only below its top (sim/world/steps.ts): a level round at a
   * standing chest crosses the bonnet, a crouched soldier behind it is covered as behind a low wall, the cab stops
   * both. Walking into it, driving into it: the whole box, as tall as `height`. Absent: `height` all along (a van, a
   * bus, a Humvee).
   */
  readonly sections?: readonly HullSection[];
}

/** A stretch of a hull along its length (`HullDef.sections`): how long (m) and how tall (m). */
export interface HullSection {
  readonly length: number;
  readonly height: number;
}

/**
 * A wheeled drive (DRIVES "wheeled"): a bicycle model. The engine pulls it forward to its top speed (weaker as it
 * nears it), the brakes stop it, it backs up slower; the front wheels steer toward the stick at `steerRate`, less far
 * at speed (half as far at `steerFade` m/s); the turn is the bicycle's (speed × tan(steer) / wheelbase), held to what
 * the tyres grip (`grip`: the most sideways acceleration), and `drift` past that — so at speed it slides a little
 * wide; the handbrake locks the rear: less grip, a skid.
 */
export interface WheeledDrive {
  readonly kind: "wheeled";
  /** Top speed forward and in reverse (m/s). */
  readonly top: number;
  readonly reverse: number;
  /** Pull from rest (m/s²), fading to nothing at the top speed. */
  readonly accel: number;
  /** Braking (m/s²): the service brake; rolling to a stop off the throttle; the handbrake's lock. */
  readonly brake: number;
  readonly coast: number;
  readonly handbrake: number;
  /** Axle to axle (m), the front wheels' lock (rad) and how fast they turn to it (rad/s); half the lock at `steerFade` m/s. */
  readonly wheelbase: number;
  readonly steer: number;
  readonly steerRate: number;
  readonly steerFade: number;
  /** The most sideways acceleration the tyres hold (m/s²), and how far past it the turn may go as a slide (0..1). */
  readonly grip: number;
  readonly drift: number;
  /** The rear's grip under the handbrake (a share of `grip`). */
  readonly handbrakeGrip: number;
  // appended (the quad: off the road)
  /**
   * What the ground under it does to its drive, by the floor's surface (sim/map-types.ts `Surface`: sand, earth —
   * packed earth and gravel —, stone — asphalt, paving, setts): a share of its top speed and of its tyres' grip there
   * (each 1 where absent), and how much more it slides. A pickup bogs down a little in the sand; a quad's knobbly
   * tyres keep their speed on it, and slide. Absent: the same on every ground.
   */
  readonly ground?: Readonly<Partial<Record<Surface, GroundShare>>>;
}

/**
 * What one ground does to a wheeled drive (`WheeledDrive.ground`): shares of its top speed and its grip (1 absent),
 * and how much further past its grip a turn goes as a slide there (added to its `drift`; 0 absent): loose sand.
 */
export interface GroundShare {
  readonly top?: number;
  readonly grip?: number;
  readonly drift?: number;
}

/** A drive, by kind (a tracked one comes with the tank). */
export type DriveDef = WheeledDrive;

/** What happens as it is hurt: smoke under `smoking` of its hit points, fire under `burning`, burning down to 0. */
export interface DamageStates {
  /** Shares of its hit points (0..1) under which it smokes, and under which it burns. */
  readonly smoking: number;
  readonly burning: number;
  /** Hit points a second a fire takes (it burns down and blows up); a share of its hit points. */
  readonly burnRate: number;
}

/** What getting hurt inside does (the driver and passengers: hidden and protected, but not from everything). */
export interface OccupantHarm {
  /** Share of an explosive blow the hull takes (after its armour) that each soldier inside takes too. */
  readonly blast: number;
  /** What each soldier inside takes as it blows up (damage, before their armour). */
  readonly wreck: number;
  /** A crash harder than `crash` m/s hurts those inside by `perSpeed` a m/s past it. */
  readonly crash: number;
  readonly perSpeed: number;
  // appended (the quad)
  /**
   * Its riders sit out in the open (a quad's): a blow is theirs as their own bodies meet it — no share of the hull's —,
   * but a crash throws them about as it would those inside (`crash`, `perSpeed`). Absent: only those inside feel one.
   */
  readonly open?: boolean;
}

/** Collisions: a crash into something solid hurts the hull past `speed` m/s, `perSpeed` a m/s more. */
export interface CrashDef {
  readonly speed: number;
  readonly perSpeed: number;
  /** How much of the closing speed bounces back (0..1). */
  readonly bounce: number;
  /** Running a soldier over: past `speed` m/s it hurts, `perSpeed` a m/s more (crush). */
  readonly runOver: { readonly speed: number; readonly perSpeed: number };
}

/** The wreck it leaves (the `wreck` entity kind): how long it burns, then smoulders, and its fire's blows. */
export interface WreckDef {
  /** Seconds it burns (black smoke, flames), then smoulders (a thin smoke) for `smoulder` more; it stays for good. */
  readonly burn: number;
  readonly smoulder: number;
  /** Fire damage a second to a soldier touching it while it burns (within `reach` m of its hull). */
  readonly fire: number;
  readonly reach: number;
}

export interface VehicleDef extends CrewDef {
  /** Its VEHICLES id: "pickup", "humvee". */
  readonly id: string;
  /** What the HUD calls it: "Pickup", "Humvee". */
  readonly name: string;
  /** The map's placement kind it stands for (sim/map-placements.ts PLACEMENT_KINDS: "pickup", "humvee"). */
  readonly placement: string;
  readonly hull: HullDef;
  /** Its weight (kg): what it pushes, what an AT mine feels, how hard it hits. */
  readonly mass: number;
  readonly drive: DriveDef;
  readonly hp: number;
  /** Its resistance profile (PROFILES: armour by facing, what each damage type does to it). */
  readonly profile: string;
  readonly states: DamageStates;
  readonly occupants: OccupantHarm;
  readonly crash: CrashDef;
  /** The blast as it blows up (sim/projectiles/blast.ts). */
  readonly explosion: BlastPayload;
  readonly wreck: WreckDef;
  /** How near its hull a soldier must be to get in (m). */
  readonly reach: number;
  // appended (the owner's ask, 2026-10-16: its lights on F, its engine on and off — sim/vehicles/switches.ts)
  /**
   * Its headlamps as the dark rule reads them (sim/dark-sight.ts, a kind's lamp): one cone from the middle of its nose,
   * `x` m ahead of its centre and `z` m up, shining `reach` m down the road. Absent: it has no lights to switch.
   */
  readonly headlight?: HeadlightDef;
}

/** A vehicle's headlamps, as the sim reads them (`VehicleDef.headlight`): where the beam starts and how far it reaches. */
export interface HeadlightDef {
  readonly x: number;
  readonly z: number;
  readonly reach: number;
}

/** Its lights' switch (`VehicleEntity.lights`): as they always were (lit after dark with someone aboard), off, on. */
export const VEHICLE_LIGHTS = { Auto: -1, Off: 0, On: 1 } as const;
export type VehicleLights = (typeof VEHICLE_LIGHTS)[keyof typeof VEHICLE_LIGHTS];

/** How hurt it is: fine, smoking, burning (sim/vehicles/wreck.ts: under 0 it is gone, a wreck in its place). */
export const VEHICLE_STATE = { Fine: 0, Smoking: 1, Burning: 2 } as const;
export type VehicleState = (typeof VEHICLE_STATE)[keyof typeof VEHICLE_STATE];

/** A vehicle in the world: its definition, its crew and mounts (CrewedEntity), and what it is doing. */
export interface VehicleEntity extends CrewedEntity {
  /** Its VEHICLES id. */
  def: string;
  hp: number;
  /** What its driver asks this tick (the "drive" control writes it; its step reads it): throttle and steering (-1..1). */
  throttle: number;
  steerIn: number;
  /** The handbrake and the horn, held. */
  handbrake: boolean;
  horn: boolean;
  /** Its front wheels' angle (rad, + to the right) and how fast it turns (rad/s). */
  steer: number;
  spin: number;
  /** How fast it slides sideways (m/s) this tick: a skid's screech and tyre marks. */
  slip: number;
  /** VEHICLE_STATE: fine, smoking, burning. */
  state: VehicleState;
  /** The team it belongs to when nobody drives it (its placement's; -1: nobody's): its crew's team otherwise. */
  home: number;
  /** Who last hurt it, and with what (credited with its end): -1 nobody. */
  lastBy: number;
  lastSource: string;
  /** The hardest crash this tick (m/s into what it hit: 0 none). */
  crash: number;
  // appended (defect A1: one blow per contact)
  /**
   * The soldiers its hull has run over and not yet come apart from (their ids, in the order it struck them): none of
   * them is struck again until it has (sim/vehicles/collide.ts).
   */
  struck: number[];
  // appended (the owner's ask, 2026-10-16: its lights and its engine — sim/vehicles/switches.ts)
  /**
   * Its lights' switch (VEHICLE_LIGHTS): Auto until anyone at its wheel has pressed F — lit after dark while someone is
   * aboard, as they always were —, then off or on for good, whoever drives it.
   */
  lights: VehicleLights;
  /** Its engine runs: off, the throttle does nothing and it rolls to a stop. */
  engine: boolean;
}

/** A burnt-out hull where a vehicle blew up: cover that blocks, burning for a while, then smouldering for good. */
export interface WreckEntity extends Entity {
  /** The VEHICLES id of what it was. */
  def: string;
  /** Seconds since it blew up. */
  age: number;
}
