/**
 * The world's objects (docs/design/foundation.md §3.3, F1): everything in the
 * sim that is not a soldier — dummies, weapons on the floor, racks, grenades
 * and later every projectile, area, mine, vehicle … — is an `Entity`, a flat
 * plain record in one array, `state.entities`, in id order. A record is the
 * common header below plus its kind's own fields, written in a fixed key
 * order by the kind's one factory (`World.spawn`), so hashes and snapshots
 * see the same shape every time.
 *
 * A kind (`EntityKindDef`, code: sim/world/kinds.ts ENTITY_KINDS) says when
 * its entities step (`PHASE`), under which spatial-hash layers they are
 * found (`LAYER`) and how far they reach, whether the client interpolates
 * them, and what they do: `step`, `body`, `interact`.
 */
import type { SimContext, SimRead } from "../context";
import type { TileOwner } from "../damage/owned-tiles";
import type { DamageInfo } from "../damage/types";
import type { Viewer } from "../perception/viewer";
import type { CrewDef } from "../seats/types";
import type { Soldier } from "../state";
import type { Obb } from "./obb";

/** A kind's id: "dummy", "pickup", "rack", "projectile" (later "area", "mine", "vehicle" …). */
export type EntityKindId = string;

/**
 * Where the ids of what the map places at populate (`World.place`: racks,
 * item spawns; later vehicles, emplacements) start: a range of their own,
 * above anything `state.nextId` reaches, so adding a map object never moves
 * the ids soldiers and what they throw and drop get (ids are behaviour:
 * shot jitter, pushes, bots giving way). They sort after the rest.
 */
export const MAP_IDS = 1_000_000_000;

/** The header every world object has. A kind adds its own fields beside these (flat: a grenade's `fuse`, a pickup's `item`). */
export interface Entity {
  /** From `state.nextId`, shared with soldiers (what the map places at populate: from `state.nextMapId`, MAP_IDS). */
  readonly id: number;
  readonly kind: EntityKindId;
  /** Position (m; z above the floor) and velocity (m/s). */
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** What the renderer turns it by, interpolated: a grenade's tumble, a pickup's rotation, a dummy's facing. */
  angle: number;
  /** The soldier credited for what it does (-1: the map, nobody). */
  owner: number;
  /** Who it fights for (-1: nobody): friendly fire, triggers, the fog of war. */
  team: number;
  /** Removed this phase: skipped by every query, compacted at the phase's end. Never true between ticks. */
  dead: boolean;
}

/**
 * When a kind's entities step, in this order after the soldiers (the tick,
 * sim/sim.ts): today's order is loose weapons → racks → dummies → blindness →
 * grenades → smoke, and the phases keep it. Within a phase, entities step in
 * id order.
 */
export const PHASE = {
  /** Vehicles, drones and emplacements integrate what their seats asked (phases 7–8). */
  Control: 10,
  /** Weapons on the floor tumble, settle and despawn. */
  Loose: 20,
  /** Racks and item spawns refill. */
  Spawners: 21,
  /** Dummies stand back up and heal. */
  Static: 30,
  /** Mines, tripwires, satchels, portals (phase 5). */
  Deployed: 35,
  /** Status effects tick on soldiers and entities (flash blindness today). */
  Status: 40,
  /** Everything in flight: grenades, rockets, shells (sim/projectiles/). */
  Projectile: 50,
  /** Smoke, fire, gas, flares, zones (sim/areas/): age, drift, smother, spread, dose. */
  Area: 60,
  /** The game mode's tick (F6). */
  Mode: 90,
} as const;

export type Phase = (typeof PHASE)[keyof typeof PHASE];

/** Every phase, in the order the tick runs them. */
export const PHASES: readonly Phase[] = (Object.values(PHASE) as Phase[]).sort((a, b) => a - b);

/** Spatial-hash layers (bits): what a query looks for. Soldiers are always under `Body`. */
export const LAYER = {
  /** What a bullet, a blade or a blast meets: soldiers, dummies (later vehicles, drones …). */
  Body: 1,
  /** What a body walking in sets off (mines, tripwires, zones). */
  Trigger: 2,
  /** What E acts on: weapons on the floor and on racks (later seats, bombs …). */
  Interact: 4,
  /** What stops lines (a vehicle's hull). */
  Blocker: 8,
  /** Areas (smoke, fire, gas). */
  Area: 16,
} as const;

/**
 * What E does to an entity (sim/world/interact.ts): the nearest one within
 * `reach` of the soldier's centre, with a clear floor line to it, that it
 * `can` use.
 */
export interface InteractDef<E extends Entity = Entity> {
  /** m from the soldier's centre (PICKUP_RADIUS 1.2 for weapons). */
  readonly reach: number;
  /** s to hold E (0: a press): defusing, leading a hostage, rearming (later). */
  readonly hold: number;
  /** What the HUD's hint says it does ("pick-up", later "enter", "man", "defuse" …). */
  readonly prompt: string;
  can(ctx: SimRead, s: Soldier, e: E): boolean;
  use(ctx: SimContext, s: Soldier, e: E): void;
  // appended (Heist's world pieces: doors and switches, sim/world/interact.ts)
  /**
   * Where the hand reaches for it: the floor line from the soldier to there must be clear. Absent: its centre. A door's
   * centre lies in its own (solid) tile, so it gives the near edge of that tile instead.
   */
  at?(s: Soldier, e: E, out: { x: number; y: number }): void;
  /**
   * What E must be held for, now, by `s` (a held E: sim/world/interact.ts): a channel of `time` s — a lock picked, a
   * fuse pulled — after which `done` happens. Null (or absent): E acts at once (`use`).
   */
  channel?(ctx: SimContext, s: Soldier, e: E): HoldDef | null;
  /** A held E ran its time on it: what that does (`what`: which hold it was, its `HoldDef.what` — a kind with several). */
  done?(ctx: SimContext, s: Soldier, e: E, what?: string): void;
}

/** A held E (sim/world/interact.ts `startHold`): what the soldier's hands are kept busy with, and for how long. */
export interface HoldDef {
  /** What it is, as `Soldier.busy.what` and the `busy` event name it ("pick-lock", "cut-power" …): the dial's label is by it. */
  readonly what: string;
  /** s it takes, E held all along. */
  readonly time: number;
  /** The carried item it needs (its uid: a lockpick — lost, the channel stops), or none: bare hands (NO_ITEM, -1). */
  readonly tool: number;
}

/** A kind of entity: its phase, its layers and reach, and what its entities do. Code, not data (sim/world/kinds.ts). */
export interface EntityKindDef<E extends Entity = Entity> {
  readonly id: EntityKindId;
  /** When it steps (PHASE); absent: it never steps (a wreck, a portal). */
  readonly phase?: Phase;
  /** Spatial-hash layers it is found under (LAYER bits; 0: not indexed). */
  readonly layers: number;
  /** How far it reaches from x, y (m): the hash buckets it in every cell this disc overlaps. */
  extent(e: E): number;
  /** The client draws it between ticks (projectiles, pickups; later vehicles, drones). */
  readonly interpolate: boolean;
  /** Cleared when a mode starts a round (projectiles, loose pickups; later areas, mines). */
  readonly roundScoped: boolean;
  /**
   * Once as its phase starts, before any of its entities steps (whether or not
   * any will): work shared by them all this tick — the projectiles gather the
   * bodies they bounce off, where they stand after the soldiers moved.
   */
  begin?(ctx: SimContext): void;
  /** One tick of one entity. */
  step?(ctx: SimContext, e: E): void;
  /** What a bullet, a blade, a blast or an area meets (null: nothing now, e.g. a dummy lying down). */
  body?(e: E): BodyShape | null;
  /** What E does to it. */
  readonly interact?: InteractDef<E>;
  // appended (foundation P2: the damage model, sim/damage/damage.ts)
  /**
   * A blow landed on it while it is a body (after the hooks and its body's
   * resistance profile): its hp, its `hit` event, what it does at 0. Returns
   * the damage it reports. Absent: blows do nothing to it.
   */
  damage?(ctx: SimContext, e: E, info: DamageInfo): number;
  // appended (foundation P3c: deployables, sim/items/deploy.ts and detonate.ts)
  /**
   * A soldier places one (a deploy action naming this kind): the kind's
   * factory — its record at `at`, owned by `by`, of the kind's definition
   * `def` (a mine's …). Absent: nothing places it.
   */
  deploy?(ctx: SimContext, by: Soldier, def: string, at: DeploySpot): E;
  /**
   * Its owner's detonator set it off (a detonate action naming this kind): it
   * goes off — the kind removes it or not. Absent: a detonator does nothing to it.
   */
  detonate?(ctx: SimContext, e: E, by: number): void;
  // appended (foundation P5: areas, sim/areas/)
  /** It hides what lies behind it (a smoke cloud: the world's `sightBlockers`). Absent: it never does. */
  blocksSight?(e: E): boolean;
  // appended (the emplacements: seats and mounts, sim/seats/)
  /**
   * Its seats and mounts (an emplacement's definition, later a vehicle's): soldiers man it (sim/seats/seats.ts) and
   * its record carries `seats` and `mounts` (sim/seats/types.ts CrewedEntity). Absent: nobody sits in it.
   */
  crew?(e: E): CrewDef;
  // appended (Phase 5: the deployables, sim/deployables/)
  /** How heavy it is (kg): an AT mine goes off under a body this heavy (the vehicles' pushes and crushes). Absent: weightless. */
  mass?(e: E): number;
  /** A detonator sets this one off (a satchel lying there, not a grenade in flight). Absent: every one of the kind is. */
  detonable?(e: E): boolean;
  /**
   * Why one of definition `def` may not be placed at `at` by `by` (a reason: "too-close" — a mine within another's
   * spacing), or null: it may. Asked before a deploy's channel starts and again as it is placed. Absent: never refused.
   */
  refuse?(ctx: SimRead, by: Soldier, def: string, at: DeploySpot): string | null;
  // appended (Phase 7: the drone station)
  /**
   * What it takes up on the floor: a circle soldiers walk round (an emplacement's tripod or tube, a drone station's
   * table: sim/soldier-step.ts `bodiesNear`). Absent (or null): nothing to walk round.
   */
  footprint?(e: E): { readonly x: number; readonly y: number; readonly r: number } | null;
  // appended (Buildings: a bot shoots a building that shoots it, sim/bot-buildings.ts)
  /** A bot one of these hurts holds it against it and shoots back (a building that fires). Absent: never. */
  readonly foe?: boolean;
  // appended (Buildings, batch 3: owned tiles, sim/damage/owned-tiles.ts)
  /**
   * What it makes of the blows the tiles it raised take: which count against them (a friend's), and what a blow or a
   * break means to it (a building comes down with its tile). Absent: its tiles take every blow, and break by themselves.
   */
  readonly tiles?: TileOwner<E>;
  /**
   * A box that stops soldier `s` and not everyone (sim/world/blockers.ts: a team gate's doorway, to those not of its
   * side), into `out`; false: it does not stop `s`. Asked of what lies under LAYER.Blocker. Absent: never.
   */
  bars?(ctx: SimRead, e: E, s: Readonly<Soldier>, out: Obb): boolean;
  // appended (a player's view: sim/perception/player.ts)
  /**
   * The eye soldier `s` looks through while it sits in this entity (a tower's glass, a camera's feed), beside its own:
   * where it is and how high, its arc and range, what it sees by (sim/perception/viewer.ts). Absent, or null: none.
   */
  view?(ctx: SimRead, e: E, s: Readonly<Soldier>): Viewer | null;
}

/** Where a deployed entity goes (sim/items/deploy.ts): a point (z above the floor) and the way it faces. */
export interface DeploySpot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly angle: number;
}

/**
 * What a bullet, blade, blast or area can hit (foundation §3.3 "Bodies"): a
 * circle or a box in plan, filling a band of heights. Today every body is a
 * circle from the floor to 1.8 m.
 */
export interface BodyShape {
  readonly shape: "circle" | "box";
  /** A circle's radius, or a box's half length along the entity's angle. */
  readonly r: number;
  /** A box's half width (0 for a circle). */
  readonly hw: number;
  /** The height band it fills (m). */
  readonly z0: number;
  readonly z1: number;
  /** Resistance profile id (F2: "soldier", "dummy" …). */
  readonly profile: string;
  // appended (the gadgets playtest)
  /** Rounds and beams pass it by (a land mine in the dirt): only blasts, blades and what flies meet it. */
  readonly roundsPass?: boolean;
  // appended (Buildings: a tent's canvas on its poles, sim/build/)
  /**
   * A box bodies walk in under (sim/world/blockers.ts: no solid box — soldiers and hulls pass, a thrown grenade flies
   * in); a blast and what flies fast (a rocket, a shell) still meet it. Absent: a box is solid.
   */
  readonly open?: boolean;
}

/** The header's fields: what `World.spawn` takes besides a kind's own. */
export type EntityFields<E extends Entity> = Omit<E, "id" | "kind" | "dead">;
