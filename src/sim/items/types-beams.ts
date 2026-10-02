/**
 * Actions that hold a line of something on the world (parts of `ActionDef`, sim/items/types.ts, which names them
 * too): a beam (sim/items/beam.ts: the laser rifle, a storm's bolt) with what it may do to what it is on — burn it,
 * arc on from it —, and a stream of burning fuel (sim/items/stream.ts: the flamethrower). Their own file: that one
 * is as long as a module may be.
 */
import type { AreaId, DamageTypeId, StatusId, TriggerDef } from "./types";

/**
 * A continuous beam (Phase 4: the laser rifle, sim/items/beam.ts). While its button is held — a `hold` trigger at
 * `rpm`: 3,840 is a tick of beam every sim tick — a line under the one line rule leaves the muzzle along the aim
 * (chest to chest, or through the command's aim point), to the first solid or body in its `range`, through linked
 * portals; each tick of it spends a round of the magazine (a cell's charge) and heats the item (`HeatDef.perShot`).
 * What it is on takes `damage` every `pulse` s — the first the tick it touches it —, and after `burn.after` s on the
 * same body a `burn` dose. It goes where it is aimed, but wanders `wander` rad at full run speed (× the stance's and
 * statuses' steadiness): walk or stand to hold it on a target.
 */
export interface BeamAction {
  readonly kind: "beam";
  readonly trigger: TriggerDef;
  /** m it reaches. */
  readonly range: number;
  /** Whole points to what it is on, each pulse. */
  readonly damage: number;
  /** s between its pulses (a whole number of ticks). */
  readonly pulse: number;
  readonly damageType: DamageTypeId;
  /** Share of a pulse that goes through worn body armour to health (absent: the wearer's profile decides). */
  readonly armourPierce?: number;
  /** Sustained contact sets a body burning. */
  readonly burn?: BeamBurn;
  /** Rad it wanders either side of the aim at full run speed (0 standing still; less crouched). */
  readonly wander?: number;
  /** How far bots hear it hum (m; absent: silent). */
  readonly heard?: number;
  // appended (the elements: a storm's bolt — a beam of one tick a press; sim/damage/chain.ts)
  /** s: a pulse on a soldier stuns it this long (a taser's stun: sim/damage/stun.ts `jolt`), unless it resists. Absent: none. */
  readonly stun?: number;
  /** A pulse on a body arcs on from it to the bodies near it (chain targeting: sim/damage/chain.ts). Absent: none. */
  readonly chain?: ChainDef;
  /** m: every discharge is a report bots hear this far, and through walls as they hear a blast (a storm's thunder). Absent: its hum only. */
  readonly report?: number;
}

/** A beam kept on one body `after` s doses `status` (burning) at `dose` for `hold` s, every pulse it stays on. */
export interface BeamBurn {
  readonly after: number;
  readonly status: StatusId;
  readonly dose: number;
  readonly hold: number;
}

/**
 * Chain targeting (sim/damage/chain.ts): what has struck one body arcs on to the nearest body it has not struck yet
 * within `range` m of the last (edge to edge) — up to `jumps` times, each arc needing a clear line from chest to
 * chest. Each arc deals `keep` of what the one before dealt, and stuns a soldier `stun` s. Across wet ground an arc
 * reaches `wet` × as far (× less on ground less wet: sim/areas/ground.ts `wetAt`, the least along the arc).
 */
export interface ChainDef {
  readonly jumps: number;
  readonly range: number;
  readonly wet: number;
  readonly keep: number;
  readonly stun: number;
}

/**
 * A stream of burning fuel (sim/items/stream.ts: the flamethrower): every `pulse` s while its trigger lets it (the
 * trigger's rpm is 60 / pulse), `rays` arcs fanned over ±`cone` round the aim, each flying from the nozzle to where
 * it comes down — the aim point on the floor, between `near` m and `range` m out — bowed up `arc` m over the straight
 * line, and stopped by the first wall, post, roof, floor or body it meets. Each body reached takes `damage` (fire) and
 * a `dose` of `status` once a pulse; where a ray comes down (or runs down a wall) a `patch` area starts, unless one of
 * the wielder's own lies within its radius. The tank (the magazine) loses `usePerSecond` × `pulse` a pulse.
 */
export interface StreamAction {
  readonly kind: "stream";
  readonly trigger: TriggerDef;
  readonly range: number;
  readonly cone: number;
  readonly rays: number;
  readonly damage: number;
  readonly pulse: number;
  readonly status: StatusId;
  readonly patch: AreaId;
  readonly usePerSecond: number;
  // appended (Phase 4: the flamethrower, sim/items/stream.ts)
  /** The status's amount dosed on a body the stream reaches, each pulse, and how long it holds (s; absent: the status's own rule). */
  readonly dose?: number;
  readonly hold?: number;
  /** m the stream bows up over the straight line from the nozzle to where it comes down, at full range (less aimed closer). */
  readonly arc?: number;
  /** The nearest it comes down (m from the nozzle): aimed closer than this, it still flies this far. */
  readonly near?: number;
  /** m: the stream's half width at the nozzle and at `range` (what a ray reaches either side of its line). */
  readonly width?: readonly [number, number];
}
