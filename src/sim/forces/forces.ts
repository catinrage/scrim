/**
 * Forces (FORCES, by the `kind` of a `ForceDef`: sim/forces/types.ts): something that draws what is round it for as
 * long as it holds — the blast push (sim/projectiles/blast-push.ts) held over time, and turned round. A force stands
 * at a point of the world. Whatever exerts one says so in its definition — today a projectile's `field`
 * (`ProjectileDef.field`: from when it is armed until it goes off; `field` announces it, `fieldEnd` its end) — and
 * whatever can be moved asks, each tick, what the forces that hold now do to it:
 *
 * - **a soldier** (`soldierDrift`; sim/soldier-step.ts carries it): moved on top of its own step, at up to the
 *   force's `drift` m/s, against the same walls, props, bodies and hulls. Its velocity is its legs' and stays so.
 *   One that sits in something, or rides inside a hull, is not drawn.
 * - **a loose thing** (`pullLoose`: a projectile of any motion — a grenade lying, rolling or flying, a rocket, a
 *   shell, a bolt of light —, a weapon on the floor; and by the same rule, through `forceAt`, what only the client
 *   has: casings, chips, the bodies of the fallen): its velocity gains up to `accel` m/s² toward the point. What lies
 *   at rest is taken up only where the pull beats the floor's grip (`wake`); on the floor it is drawn along the
 *   floor, in the air toward the point itself (a rocket dives into it).
 *
 * The one kind, **pull**: toward the force's point from everywhere within `radius` that the point reaches by the
 * blast's rule (sim/projectiles/blast-reach.ts), whole at the point and nothing at `radius` — the blast push's
 * fall-off — and eased to nothing inside its `core`, where loose things are slowed (`hold`) and lie still: they come
 * to it, they are not flung through it.
 *
 * What exerts a force never feels its own. Deterministic: the forces in id order, the sim's maths, no dice.
 */
import * as smath from "../../core/smath";
import { PROJECTILES } from "../content";
import type { SimRead } from "../context";
import type { HeightQuery } from "../hitscan";
import { clearLine } from "../los";
import { blastReaches } from "../projectiles/blast-reach";
import { PROJECTILE, type ProjectileEntity } from "../projectiles/projectile";
import type { RoofQuery } from "../roofs";
import type { Soldier } from "../state";
import { TICK_DT } from "../types";
import type { ForceDef, PullForce } from "./types";

/** A force that holds now: what exerts it (an entity's id), whose it is, where its point is, and what it is. */
export interface Field {
  id: number;
  owner: number;
  x: number;
  y: number;
  z: number;
  def: ForceDef;
}

/** What a force does at a point: the unit direction it draws along, how much of it is there (0..1) and how far its point is (m). */
export interface Draw {
  dx: number;
  dy: number;
  dz: number;
  share: number;
  dist: number;
}

/** The height a soldier is reached at (m over its feet): its torso, as a blast reaches it. */
const BODY_Z = 1.0;
/** The height a loose thing is reached at (m over its base): as a blast's push reaches it. */
const LOOSE_Z = 0.15;

type ForceMap = HeightQuery & RoofQuery;

/**
 * How a force's point must reach what it draws: by the blast's rule (open lines and a little round an edge: the
 * sim's own), along the one open line only, or not asked at all — the last two for what only the client has loose,
 * by the hundred, where the dearer test buys nothing (a wisp of dust or smoke keeps out of walls by itself).
 */
export const REACH = { Wrap: 0, Line: 1, None: 2 } as const;
export type Reach = (typeof REACH)[keyof typeof REACH];

/** The field `p` holds now (null: none): its definition's, once it is armed. */
export const fieldOf = (p: Readonly<ProjectileEntity>): ForceDef | null => (p.armed && !p.dead ? (PROJECTILES.get(p.def).field ?? null) : null);

/** The forces that hold now, in the order of what exerts them (id order), into `out` (its records reused). */
export function openFields(ctx: Pick<SimRead, "world">, out: Field[]): Field[] {
  let n = 0;
  for (const p of ctx.world.all(PROJECTILE)) {
    const def = fieldOf(p);
    if (!def) continue;
    const f = out[n] ?? (out[n] = { id: 0, owner: 0, x: 0, y: 0, z: 0, def });
    f.id = p.id;
    f.owner = p.owner;
    f.x = p.x;
    f.y = p.y;
    f.z = p.z + def.rise;
    f.def = def;
    n++;
  }
  out.length = n;
  return out;
}

type At<D extends ForceDef> = (map: ForceMap, f: Readonly<Field>, def: D, x: number, y: number, z: number, reachZ: number, out: Draw, reach: Reach) => boolean;

const pull: At<PullForce> = (map, f, def, x, y, z, reachZ, out, reach) => {
  const dx = f.x - x;
  const dy = f.y - y;
  const dz = f.z - z;
  const dist = smath.hypot3(dx, dy, dz);
  // Out of its radius — or at the very point: nothing to draw along.
  if (dist >= def.radius || dist < 1e-6) return false;
  if (reach === REACH.Wrap ? !blastReaches(map, f.x, f.y, f.z, x, y, reachZ) : reach === REACH.Line && !clearLine(map, f.x, f.y, f.z, x, y, reachZ)) return false;
  out.dx = dx / dist;
  out.dy = dy / dist;
  out.dz = dz / dist;
  out.dist = dist;
  out.share = (1 - dist / def.radius) * Math.min(1, dist / def.core);
  return true;
};

/** Every force, by kind: what it does at a point. */
const FORCES: { readonly [K in ForceDef["kind"]]: At<Extract<ForceDef, { kind: K }>> } = { pull };

/**
 * What force `f` does to a point at (x, y, z) that it must reach at height `reachZ` (into `out`); false: nothing —
 * out of its radius, or not reached (`reach`: how that is asked; the blast's rule by default).
 */
export function forceAt(map: ForceMap, f: Readonly<Field>, x: number, y: number, z: number, reachZ: number, out: Draw, reach: Reach = REACH.Wrap): boolean {
  return FORCES[f.def.kind](map, f, f.def, x, y, z, reachZ, out, reach);
}

const fields: Field[] = [];
const draw: Draw = { dx: 0, dy: 0, dz: 0, share: 0, dist: 0 };

/**
 * How far the forces that hold now carry soldier `s` this tick (m, into `out`): toward each along the floor, at its
 * `drift` × its share there, never past its point. False: nothing draws it.
 */
export function soldierDrift(ctx: Pick<SimRead, "world" | "map">, s: Readonly<Soldier>, out: { x: number; y: number }): boolean {
  out.x = 0;
  out.y = 0;
  if (s.seat >= 0 || s.hidden) return false;
  let drawn = false;
  for (const f of openFields(ctx, fields)) {
    // Along the floor: as if the soldier stood at the point's own height.
    if (!forceAt(ctx.map, f, s.x, s.y, f.z, ctx.map.groundAt(s.x, s.y) + s.lift + BODY_Z, draw)) continue;
    const step = Math.min(draw.dist, f.def.drift * draw.share * TICK_DT);
    out.x += draw.dx * step;
    out.y += draw.dy * step;
    drawn = true;
  }
  return drawn;
}

/** A loose thing as the forces see it: an entity that flies, rolls or lies (a projectile, a weapon on the floor). */
export interface Loose {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  vx: number;
  vy: number;
  vz: number;
}

/**
 * The forces that hold now on loose thing `e` for one tick: its velocity gains toward each — along the floor when it
 * is `grounded` (lying or rolling), toward the point itself in the air — and inside a core it is slowed. `resting`:
 * it lies still, and is taken up only where a pull beats the floor's grip on it (and not inside a core). True when its
 * velocity changed (what lay at rest lies no more). `held`: the forces, when the caller has them already (a phase
 * that steps many gathers them once, as it starts: `openFields`).
 */
export function pullLoose(ctx: Pick<SimRead, "world" | "map">, e: Loose, grounded: boolean, resting: boolean, held: readonly Field[] = openFields(ctx, fields)): boolean {
  let moved = false;
  for (const f of held) {
    if (f.id === e.id) continue;
    if (!forceAt(ctx.map, f, e.x, e.y, grounded ? f.z : e.z, e.z + LOOSE_Z, draw)) continue;
    const def = f.def;
    const inCore = draw.dist < def.core;
    const a = def.accel * draw.share;
    if (resting && (inCore || a < def.wake)) continue;
    if (inCore) {
      const keep = Math.max(0, 1 - def.hold * TICK_DT);
      e.vx *= keep;
      e.vy *= keep;
      if (!grounded) e.vz *= keep;
    }
    e.vx += draw.dx * a * TICK_DT;
    e.vy += draw.dy * a * TICK_DT;
    if (!grounded) e.vz += draw.dz * a * TICK_DT;
    moved = true;
  }
  return moved;
}
