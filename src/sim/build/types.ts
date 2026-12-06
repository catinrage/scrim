/**
 * Buildings as data (docs/plan/milestones/buildings.md; README.md beside this file): what a builder's kit puts up is
 * one entity kind, `building` (sim/build/building.ts), configured by a `BuildingDef` in the BUILDINGS registry
 * (src/sim/content/buildings/). A definition says what it takes up (its geometry: a box on the floor, or tiles of the
 * map's height grid), how much it takes before it comes down and how it resists blows (its hit points and its
 * armour profile, as a vehicle's), how long it takes to put up and to take down, how many of it a player may have
 * standing, where it may stand, whether it needs power — and what it does once it stands: its `works`, each a
 * mechanic named by its `kind` (WORKS, sim/build/works.ts: a lamp, a store, a shelter; later a gun that thinks, a
 * gate, a camera). Content fills these shapes; code never names a building.
 *
 * Frames: a building's box is in its own frame — x along its facing (`Entity.angle`), y to its right.
 */
import type { FloorName, WallName } from "../map-types";
import type { BlastPayload } from "../projectiles/types";
import type { MountState } from "../seats/types";
import type { Entity } from "../world/entity";
import type { SentryWork } from "./sentry-types";

// ------------------------------------------------------------------ geometry

/**
 * An object building: a box standing on the floor (a mast, a stack of crates, a tent). Soldiers walk round it,
 * hulls stop at it, grenades bounce off it, and a round, a rocket or a blast's blow meets it below its top — as they
 * meet a vehicle's hull (sim/world/blockers.ts, sim/items/targets.ts). It blocks no line of sight: what stops eyes
 * and light is the map's height grid, which is what a tile building changes.
 */
export interface ObjectGeometry {
  readonly kind: "object";
  /** Its box in plan (m): along its facing, and across it. */
  readonly length: number;
  readonly width: number;
  /** How tall it stands when whole (m): half built, it stands half as tall. */
  readonly height: number;
  /**
   * Bodies walk in under it (a tent's canvas on its poles): no solid box, and rounds pass through it — only a blast
   * and what flies (a rocket, a shell) meet it. Absent: solid.
   */
  readonly open?: boolean;
  /**
   * It roofs the tiles under it for as long as it stands whole (TILE_FLAG.Covered: no sun and no rain under it, a
   * shell bursts on it, a drone's camera does not see in — the covered-tile rule, sim/roofs.ts, sim/drone/sky.ts).
   */
  readonly roof?: boolean;
}

/**
 * A tile building: tiles of the map's height grid raised through the sim's one tile-change path
 * (sim/damage/tiles.ts `changeTile`, as a shut door's tile is: sim/build/tiles.ts). Everything that reads the grid
 * follows with no rule of its own — bodies, the 2.5D line rule (rounds, sight, blasts), smoke, light, shadow, the
 * fog of war. It rises as it is built: half built, half as tall.
 */
export interface TileGeometry {
  readonly kind: "tile";
  /** How many tiles it takes up: along its facing, and across it (whole numbers; it turns by quarter turns). */
  readonly length: number;
  readonly width: number;
  /** How tall its tiles stand when whole (m): 0.95 is cover to shoot over, 2.2 a wall. */
  readonly height: number;
  /** What its tiles are made of (map-types WALL): their surface for a round, and their look. */
  readonly wall: WallName;
}

export type BuildGeometry = ObjectGeometry | TileGeometry;

// ------------------------------------------------------------------ what a building does

/**
 * A lamp on a mast (WORKS "light": sim/build/work-light.ts): a cone of light along the building's facing, from its
 * head `z` m up, `radius` m long, fading from `inner` to `outer` off its axis. Under the dark rule
 * (sim/dark-sight.ts) anyone in it is lit, for both sides. Switched on (E) it warms up over `warm` s; its head is
 * its weak spot — a blow landing at or over `head.z0` takes the head's own hit points, and at none the lamp is out
 * (the mast stands, dark) until a wrench mends it.
 */
export interface LightWork {
  readonly kind: "light";
  readonly radius: number;
  /** Half angles of the bright core and of the cone's edge (rad). */
  readonly inner: number;
  readonly outer: number;
  /** Height of the lamp (m). */
  readonly z: number;
  /** s from switched on to full, and from switched off to dark. */
  readonly warm: number;
  readonly cool: number;
  /** Its head: from this height up a blow strikes the lamp, which takes this much (after the profile). */
  readonly head: { readonly z0: number; readonly hp: number };
  /** Its light as the client draws it: colour (linear rgb) and strength. */
  readonly color: readonly [number, number, number];
  readonly power: number;
  // appended (soft cones: sim/lamps/cone.ts)
  /** How far its lamp is pitched down from level (rad; absent: level). */
  readonly pitch?: number;
}

/**
 * A store (WORKS "supply": sim/build/work-supply.ts): every `every` s, each friend within `reach` m with a clear
 * floor line to it, and each thing within reach, is offered what it stocks — the ammo box's restocks
 * (sim/supply/supply.ts RESTOCKS: "rounds", "grenades", "mounts"), when it is short of at least `need` of a full load.
 */
export interface SupplyWork {
  readonly kind: "supply";
  readonly every: number;
  readonly reach: number;
  readonly need: number;
  readonly stocks: readonly string[];
}

/**
 * A shelter (WORKS "shelter": sim/build/work-shelter.ts): friends standing inside its box mend at `heal` hit points
 * a second (the `mending` status, kept up while they stay) and lose what its `cleanse` tags end (bleeding).
 */
export interface ShelterWork {
  readonly kind: "shelter";
  readonly heal: number;
  readonly cleanse: readonly string[];
}

/**
 * A gate (WORKS "gate": sim/build/work-gate.ts), of a tile building: its tile stands shut — a wall to everyone — and
 * slides open over `slide` s for a living friend within `reach` m of it with the floor clear to it, passable from the
 * moment it starts; `linger` s after the last has gone it slides shut, never on a body. Open, its doorway still stops
 * whoever is not of its side. Its slide is heard `noise` m off.
 */
export interface GateWork {
  readonly kind: "gate";
  readonly reach: number;
  readonly slide: number;
  readonly linger: number;
  readonly noise: number;
}

/**
 * A snare (WORKS "snare": sim/build/work-snare.ts), of an object bodies walk into: every living body on the floor
 * inside its box is held back — the `slow` status, kept up while it is in and `hold` s after — and cut as it pushes
 * on: `dose` of the `wound` status as it steps in and every `pitch` m it moves inside. A bot's path counts each of
 * its tiles `avoid` tiles longer: it goes round where a way round is about as short.
 */
export interface SnareWork {
  readonly kind: "snare";
  readonly slow: string;
  readonly hold: number;
  readonly wound: string;
  readonly dose: number;
  readonly pitch: number;
  readonly avoid: number;
}

/**
 * A platform (WORKS "platform": sim/build/work-platform.ts), of an object building: a deck `z` m up, reached by its
 * ladder — E held `climb` s within `ladder` m of the back of its box, by anyone — and left by E held `down` s. At
 * most `room` stand on it, kept `margin` m inside its box; each one's feet, eyes and muzzle are `z` higher
 * (`Soldier.lift`). The local player's camera reaches `reach` m from it, as at a lookout.
 */
export interface PlatformWork {
  readonly kind: "platform";
  readonly z: number;
  readonly climb: number;
  readonly down: number;
  readonly ladder: number;
  readonly room: number;
  readonly margin: number;
  readonly reach: number;
}

/**
 * A teleporter pad (WORKS "pad": sim/build/work-pad.ts): the entrance (`role` "in") of a pair sends whoever stands
 * within `radius` m of its middle for `dwell` s — anyone: it does not ask whose it is — to its owner's exit ("out"),
 * where there is room for a body on it or within `nudge` m (the jumps' room rule), then rests `rest` s.
 */
export interface PadWork {
  readonly kind: "pad";
  readonly role: "in" | "out";
  readonly radius: number;
  readonly dwell: number;
  readonly rest: number;
  readonly nudge: number;
}

/**
 * A spawner (WORKS "spawner": sim/build/work-spawner.ts; base war, sim/basewar/): every `every` s it sends a squad
 * of `unit` (a UnitDef id) out of its front, down its lane — while its side is under its cap of living units (a mode's
 * `cap`: sim/basewar/cap.ts). `tier` is how far up its line it stands (1..3), `branches` the two definitions a tier
 * up it may become (absent: none: the top of its line), `age` the age its side needs for it (absent: 1).
 */
export interface SpawnerWork {
  readonly kind: "spawner";
  readonly unit: string;
  readonly every: number;
  readonly tier: number;
  readonly branches?: readonly [string, string];
  readonly age?: number;
}

/**
 * A shield (WORKS "shield": sim/build/work-shield.ts; base war's HQ): while it is up, every blow that lands on the
 * building is stopped by it and the structure is spared. What raises and drops it is the mode's (sim/basewar/shield.ts).
 */
export interface ShieldWork {
  readonly kind: "shield";
}

// appended (batch 4: intel, power and stealth)

/**
 * A generator's power plant (WORKS "power": sim/build/work-power.ts): supplies power to friendly buildings within
 * `radius` m (`BuildingDef.power.gives`). Runs while standing whole; hums softly and explodes on destruction.
 */
export interface PowerWork {
  readonly kind: "power";
  /** Power radius (m; matches `BuildingDef.power.gives`, drawn on the plan ghost). */
  readonly radius: number;
}

/**
 * A sweeping surveillance camera (WORKS "camera": sim/build/work-camera.ts): sweeps ±`sweep` rad around its facing
 * over `period` s, looking down a vision cone (`range` m, half-angle `arc` rad, eye height `z` m) through the shared
 * perception service (`viewerFoes`: walls, smoke and darkness blind it). Every `every` s visible hostile soldiers are
 * spotted for its team (`spotted` status for `hold` s).
 */
export interface CameraWork {
  readonly kind: "camera";
  readonly range: number;
  readonly arc: number;
  readonly z: number;
  readonly sweep: number;
  readonly period: number;
  readonly every: number;
  readonly hold: number;
}

/**
 * An acoustic listening post (WORKS "listener": sim/build/work-listener.ts): detects hostile running footsteps and
 * unsuppressed gunfire within `range` m — even through walls — and spots those enemies for its team (`hold` s),
 * emitting a periodic acoustic chime (`chime` s cooldown).
 */
export interface ListenerWork {
  readonly kind: "listener";
  readonly range: number;
  readonly hold: number;
  readonly chime: number;
}

/**
 * A decoy projector (WORKS "decoy": sim/build/work-decoy.ts): periodically emits fake running footsteps and gunfire
 * sound impulses (`sim/sounds.ts` `sound`, preceded by `decoy` "sound" for its own side) around the projector
 * (`range` m) to lure enemy bots and place false sound rings on enemy screens.
 */
export interface DecoyWork {
  readonly kind: "decoy";
  /** Seconds between fake burst cycles. */
  readonly every: number;
  /** How far around the projector its phantom steps and fires (m). */
  readonly range: number;
  /** Default gun id to mimic when its owner carries no hitscan weapon. */
  readonly gun: string;
}

// appended (batch 4/5: support & arcane buildings)

/**
 * A smoke chimney (WORKS "smokestack": sim/build/work-smokestack.ts): periodically emits lingering billowing
 * smoke clouds (`area`: AREAS id) that block sight and thermal/camera beams while standing whole and powered.
 */
export interface SmokeStackWork {
  readonly kind: "smokestack";
  /** Area definition id to emit (AREAS). */
  readonly area: string;
  /** Seconds between fresh cloud emissions / renewals. */
  readonly every: number;
  /** Radius of each emitted cloud (m). */
  readonly radius: number;
  /** Lifetime of each emitted cloud (s). */
  readonly duration: number;
  /** Forward offset from the chimney centre along its facing (m). */
  readonly offset: number;
}

/**
 * A forward team respawn anchor (WORKS "respawn": sim/build/work-respawn.ts): lets dead teammates respawn near
 * the beacon when `cooldown` has elapsed and no living hostile stands within `danger` m.
 */
export interface RespawnWork {
  readonly kind: "respawn";
  /** Seconds before another teammate may respawn at this beacon. */
  readonly cooldown: number;
  /** Enemy proximity safety radius (m): enemies inside block spawns at this beacon. */
  readonly danger: number;
  /** Ring radius around the beacon where respawning teammates are placed (m). */
  readonly radius: number;
}

/**
 * An arcane protective ward (WORKS "ward": sim/build/work-ward.ts): grants living allies within `radius` m
 * damage reduction / partial projectile mitigation (`status`, held for `hold` s, refreshed every `every` s).
 */
export interface WardWork {
  readonly kind: "ward";
  /** Protective aura radius (m). */
  readonly radius: number;
  /** Damage-mitigating status id applied to friendly soldiers inside the ward. */
  readonly status: string;
  /** Hold duration per pulse (s). */
  readonly hold: number;
  /** Pulse cadence (s). */
  readonly every: number;
}

/**
 * A focused daylight beam projector (WORKS "mirror": sim/build/work-mirror.ts): projects a real light cone
 * (`builtLamps`: illuminates dark zones and triggers Nightfall glare), reveals stealth/ghillie enemies inside its
 * cone (`status`), and slows Hollow enemies (`slowStatus`).
 */
export interface MirrorWork {
  readonly kind: "mirror";
  /** Daylight beam reach (m). */
  readonly range: number;
  /** Beam half-angle (rad). */
  readonly arc: number;
  /** Mirror emitter height (m). */
  readonly z: number;
  /** Scan cadence (s). */
  readonly every: number;
  /** Hold time for reveal & slow statuses (s). */
  readonly hold: number;
  /** Reveal status id applied to enemies in the beam (e.g. "spotted"). */
  readonly status: string;
  /** Slow status id applied to Hollow enemies in the beam (e.g. "chilled"). */
  readonly slowStatus: string;
}

/**
 * An arcane spire (WORKS "obelisk": sim/build/work-obelisk.ts): pulses on a deterministic cadence (`every` s) to
 * drain nearby enemies' health & stamina (`drain`, `drainStatus`) and bolster nearby allies (`heal`, `buffStatus`).
 */
export interface ObeliskWork {
  readonly kind: "obelisk";
  /** Aura radius (m). */
  readonly radius: number;
  /** Seconds between pulses. */
  readonly every: number;
  /** Health drained from hostile soldiers per pulse. */
  readonly drain: number;
  /** Health restored to injured friendly soldiers per pulse. */
  readonly heal: number;
  /** Debuff status id applied to drained enemies. */
  readonly drainStatus: string;
  /** Bolster status id applied to nearby allies. */
  readonly buffStatus: string;
  /** Hold duration for both statuses (s). */
  readonly hold: number;
}

/**
 * What a building does once it stands: one of the mechanics of WORKS, by `kind`. APPEND ONLY: a new mechanic, a new member.
 * (`SentryWork`, batch 2: a gun that thinks for itself — sim/build/sentry-types.ts.)
 */
export type WorkDef =
  | LightWork
  | SupplyWork
  | ShelterWork
  | SentryWork
  | GateWork
  | SnareWork
  | PlatformWork
  | PadWork
  | SpawnerWork
  | ShieldWork
  | PowerWork
  | CameraWork
  | ListenerWork
  | DecoyWork
  | SmokeStackWork
  | RespawnWork
  | WardWork
  | MirrorWork
  | ObeliskWork;
export type WorkKind = WorkDef["kind"];

/** A work's own state in the building's record (plain data: numbers and switches), made by its mechanic (`WorkBehaviour.init`). */
export type WorkState = Record<string, number | boolean>;

// ------------------------------------------------------------------ the definition

/** Where a building may stand (absent: anywhere there is room). */
export interface GroundRule {
  /** Only under the open sky: no covered tile under it (a mast taller than a roof, a tent that is its own). */
  readonly sky?: boolean;
  /** Only on these floors (map-types FLOOR). Absent: any. */
  readonly floors?: readonly FloorName[];
}

/**
 * Power (sim/build/power.ts): a building that `needs` it works only while one that `gives` it stands whole within
 * that one's range (m, centre to centre). Nothing needs any yet: the Generator comes with a later batch.
 */
export interface PowerRule {
  readonly needs?: boolean;
  readonly gives?: number;
}

export interface BuildingDef {
  /** "floodlight", "supply-depot", "med-tent". */
  readonly id: string;
  /** What the build menu and the HUD call it. */
  readonly name: string;
  /** The build menu's line under its name. */
  readonly blurb: string;
  readonly geometry: BuildGeometry;
  readonly hp: number;
  /** Its resistance profile (PROFILES: what each kind of damage does to it — bullets chip, explosives wreck). */
  readonly profile: string;
  /** s of one builder's work from the first plank to whole. */
  readonly buildTime: number;
  /** s a wrench takes to take it down. */
  readonly dismantle: number;
  /** The most of it one player has standing at once, sites counted (0: no limit). The rules may lift it (`buildCaps`). */
  readonly cap: number;
  /** What it costs where a mode has an economy (nothing reads it yet). */
  readonly price: number;
  /** The steps of a full turn its plan is turned through (4: quarter turns; 16: a lamp aimed finely). A tile building: 4. */
  readonly turns: number;
  /** m kept clear between it and any other building (the larger of the two's). */
  readonly spacing: number;
  readonly ground?: GroundRule;
  readonly power?: PowerRule;
  /** What it does once it stands, in the order they step. */
  readonly works: readonly WorkDef[];
  /** Under this share of its hit points it shows it (the client's smoke and sparks; nothing in the sim reads it). */
  readonly damaged: number;
  /** The wreck it leaves: how long it lies there, and how long of that it smoulders (s). */
  readonly wreck: { readonly life: number; readonly burn: number };
  /** What goes off as it is wrecked (a store of ammunition cooking off). Absent: it just comes down. */
  readonly explosion?: BlastPayload;
  // appended (batch 3: walls and ground)
  /**
   * It is laid in lines (sandbags, a wall, wire): Fire held and dragged stakes out a straight row of plans from where
   * it went down — as many as this at once, each a plan not begun (`progress` 0: nothing raised, in nobody's way) —
   * and a builder who finishes one piece goes on to the next in reach (sim/build/kit.ts, labour.ts). Absent: one
   * press, one site.
   */
  readonly line?: number;
  /** Anyone with a wrench in hand may take it down, not its side alone (wire is cut by whoever gets to it). */
  readonly cut?: boolean;
  // appended (base war: what a commander's order puts up — sim/basewar/orders.ts)
  /** Only an order puts it up: no kit's menu offers it, and a kit's Fire does not lay it (an HQ, a spawner). */
  readonly orders?: true;
}

// ------------------------------------------------------------------ the records

/** A building in the world, from the first moment of its site: an entity of the `building` kind. */
export interface BuildingEntity extends Entity {
  /** Its BUILDINGS id. */
  def: string;
  /** How much of it is built, SITE.start..1: whole at 1 (it works from then on). */
  progress: number;
  hp: number;
  /** Each of its definition's works' own state, in their order. */
  work: WorkState[];
  /** Who last hurt it, and with what (credited with its end): -1 nobody. */
  lastBy: number;
  lastSource: string;
  /** How tall its tiles stand now (a tile building: m; 0 for an object). */
  raised: number;
  // appended (batch 2: guns that think for themselves, sim/build/work-sentry.ts)
  /**
   * A crewed thing's record (sim/seats/types.ts `CrewedEntity`): nobody sits in a building — no seats —, and its
   * `mounts` are the guns of its works that have one (a sentry's), in the works' order. What restocks an
   * emplacement's belts restocks them, and the client finds a round's muzzle on them as it does on a nest's gun.
   */
  seats: number[];
  mounts: MountState[];
}

/** What a building leaves where it was wrecked: an entity of the `ruin` kind (sim/build/ruin.ts). */
export interface RuinEntity extends Entity {
  /** The BUILDINGS id of what it was. */
  def: string;
  /** How much of it was built when it came down (a site's wreck is a smaller heap). */
  progress: number;
  /** Seconds since it came down. */
  age: number;
}

/** Why a plan cannot be put up where it is held (`planRefusal`; the ghost turns red and the HUD says which). */
export type BuildRefusal = "off" | "cap" | "ground" | "no-room" | "too-close";

/** One piece of a line being staked out (sim/build/place.ts `planLine`): where it would stand, and why it may not (null: it may). */
export interface LinePiece {
  readonly spot: BuildSpot;
  readonly why: BuildRefusal | null;
}

/** Where a plan would stand: its centre snapped to the tile grid, and the way it faces. */
export interface BuildSpot {
  readonly x: number;
  readonly y: number;
  readonly angle: number;
}

/**
 * What a builder's hands do to a building (`Soldier.busy.what`, the `busy` event: the dial names it). `fit`
 * (appended, batch 2): a wrench fitting what one of its works takes next (a sentry's module).
 */
export const WORK = { build: "build", repair: "repair", dismantle: "dismantle", fit: "fit" } as const;
export type WorkName = (typeof WORK)[keyof typeof WORK];

/** The numbers every building shares. */
export const SITE = {
  /** A site starts this far built (and with that share of its hit points): the first planks laid. */
  start: 0.08,
  /** A site stands at least this tall (m) for what strikes it. */
  low: 0.3,
  /** Each builder after the first adds this much of one's work. */
  help: 0.75,
  /** A wrench mends at this share of the speed it builds at. */
  repair: 0.6,
  /** s a wrench takes to cancel a site. */
  cancel: 0.8,
  /**
   * How far from its box a soldier works on it, and works it (m): a body's radius, a kit's `hold` and the half tile
   * a plan may snap away, so a builder always reaches the site it has just laid.
   */
  reach: 1.9,
} as const;
