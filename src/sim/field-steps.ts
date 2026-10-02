/**
 * How a field moves by itself (docs/plan M8a "the counters that tick"): beside
 * its group (sim/field-groups.ts: who may know it), a field may declare the
 * **step** it takes on a tick when nothing else happens to it — a clock that
 * runs, a timer that runs down, a place that moves on at its speed.
 *
 * Nothing in the sim reads these: the sim steps its fields as it always did.
 * They are for whoever keeps a copy of the state up to date from afar
 * (net/delta.ts): a server's diff calls a field that moved by its step
 * unchanged, and the copy's keeper takes the step itself as it applies a
 * tick's state. A declaration need only be right most of the time — whenever
 * the field does anything else (a timer set anew, a body stopped by a wall)
 * the diff finds the difference and sends the value, as for any field — but
 * it must say what the sim does to the bit, or it saves nothing: `x + vx·dt`
 * here is the very sum the sim makes. A field with no step declared is sent
 * whenever it changes, as before; a new counter is covered by declaring it.
 *
 * A step:
 *
 * - `up`: a tick's seconds more (`TICK_DT`), no further than its `cap`;
 * - `down`: a tick's seconds less, held at 0;
 * - `count`: one more;
 * - `by`: another field of the same record — a speed — times a tick's
 *   seconds, more: a place that moves on;
 * - `path`: as far as two fields of the record (`of`: its place) moved in
 *   the tick, more: a distance walked. Those two step themselves, and are
 *   declared before it.
 *
 * `while`: the step is taken only while that field of the record is truthy
 * (a sighting's time runs only while its team sees the enemy; a soldier's
 * hands only while it lives); else the field rests. A step may name only
 * fields that have no step themselves (`by`, `while`): both ends read them
 * as the tick left them.
 */
import type { Sighting } from "./state-parts";
import { SINCE_SHOT_CAP, type SimState, type Soldier } from "./state";
import type { Entity } from "./world/entity";

export interface FieldStep {
  readonly kind: "up" | "down" | "count" | "by" | "path";
  /** `up`: where it stops. */
  readonly cap?: number;
  /** `by`: the field it moves by, a tick. */
  readonly by?: string;
  /** `path`: the two fields whose move it adds. */
  readonly of?: readonly [string, string];
  /** The field that must be truthy for it to move at all. */
  readonly while?: string;
}

/** Steps for fields of `T`: any of them, none required. */
type Steps<T> = { readonly [K in keyof T]?: FieldStep };

const UP: FieldStep = { kind: "up" };
const DOWN: FieldStep = { kind: "down" };
const COUNT: FieldStep = { kind: "count" };
const by = (field: string): FieldStep => ({ kind: "by", by: field });
/** A soldier's hands are stepped only while it lives (sim/soldier-step.ts): its timers rest with it. */
const ALIVE_DOWN: FieldStep = { kind: "down", while: "alive" };

/** The state's own: its clock. */
export const STATE_STEPS: Steps<SimState> = { tick: COUNT, time: UP };

/**
 * A soldier's: where it stands moves on at its speed (sim/soldiers.ts `moveSoldier`: one sub-step a tick at a
 * soldier's speeds, so `x + vx·dt` exactly, wherever nothing stops it) and its stride grows by how far that was; the
 * hands' timers run down
 * (sim/items/hands.ts), the time since its last shot runs up to its cap (sim/items/spread.ts), its respawn and its
 * spawn protection run out (sim/respawn.ts, sim/spawn-guard.ts).
 */
export const SOLDIER_STEPS: Steps<Soldier> = {
  x: by("vx"),
  y: by("vy"),
  // (`s.stride += moved`, the distance from where it stood: until a footstep lands and takes a stride off it.)
  stride: { kind: "path", of: ["x", "y"] },
  drawTimer: ALIVE_DOWN,
  fireCooldown: ALIVE_DOWN,
  reloadTimer: ALIVE_DOWN,
  actionTimer: ALIVE_DOWN,
  sinceShot: { kind: "up", cap: SINCE_SHOT_CAP, while: "alive" },
  respawnTimer: DOWN,
  spawnGuard: DOWN,
};

/** Every entity's header: a thing in flight moves on at its speed. */
export const ENTITY_STEPS: Steps<Entity> = { x: by("vx"), y: by("vy"), z: by("vz") };

/** Each entity kind's own, by the kind's id (over the header's): how long a thing has been there, how it turns. */
export const KIND_STEPS: Readonly<Record<string, Readonly<Record<string, FieldStep>>>> = {
  // (A loose weapon turns by its spin as it tumbles: sim/drops.ts `moveDrop`; a grenade by its own, until it has gone round: sim/projectiles/motions.ts.)
  pickup: { age: UP, angle: by("spin") },
  projectile: { age: UP, angle: by("spinRate") },
  area: { age: UP },
  supply: { age: UP },
  wreck: { age: UP },
  ruin: { age: UP },
  force: { age: UP },
  decoy: { age: UP },
};

/** A team's sighting of an enemy (sim/team-sight.ts): when it was last seen is now, while it is seen. */
export const SIGHTING_STEPS: Steps<Sighting> = { at: { kind: "up", while: "seen" } };
