/**
 * Forces (FORCES, by the `kind` of a `ForceDef`: sim/forces/types.ts): something that moves what is round it for as
 * long as it holds — the blast push (sim/projectiles/blast-push.ts) held over time. A force stands at a point of the
 * world. Whatever exerts one says so in its definition — a projectile's `field` (`ProjectileDef.field`: from when it
 * is armed until it goes off), or a force left standing for a moment (sim/forces/held.ts: a scream's cone); `field`
 * announces it, `fieldEnd` its end — and whatever can be moved asks, each tick, what the forces that hold now do to
 * it:
 *
 * - **a soldier** (`soldierDrift`; sim/soldier-step.ts carries it): moved on top of its own step, at up to the
 *   force's `drift` m/s, against the same walls, props, bodies and hulls. Its velocity is its legs' and stays so.
 *   One that sits in something, or rides inside a hull, is not moved.
 * - **a loose thing** (`pullLoose`: a projectile of any motion — a grenade lying, rolling or flying, a rocket, a
 *   shell, a bolt of light —, a weapon on the floor; and by the same rule, through `forceAt`, what only the client
 *   has: casings, chips, the bodies of the fallen): its velocity gains up to `accel` m/s² along the force.
 *
 * The kinds:
 *
 * - **pull**: toward the force's point from everywhere within `radius` that the point reaches by the blast's rule
 *   (sim/projectiles/blast-reach.ts), whole at the point and nothing at `radius` — the blast push's fall-off — and
 *   eased to nothing inside its `core`, where loose things are slowed (`hold`) and lie still: they come to it, they
 *   are not flung through it. What lies at rest is taken up only where the pull beats the floor's grip (`wake`); on
 *   the floor it is drawn along the floor, in the air toward the point itself (a rocket dives into it).
 * - **push**: away from the force's point (its mouth) down a cone — `arc` either side of the way it faces, `radius`
 *   long, by the cone's own share (sim/cone.ts) —, where the mouth reaches by the same rule: a wall stops it. A
 *   thing on the floor is thrown up off it as it is taken (`lift`); what flies into it is batted back, once (`bat`:
 *   `pullLoose` says who batted it). It never moves whoever it is credited to: a scream does not carry its screamer.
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
import { TICK_DT } from "../types";
import { gone } from "../world/entity";
import { coneShare } from "../cone";
import { pushShare } from "../armour/worn";
import { FORCE_KIND } from "./held";
import type { ForceDef, PullForce, PushForce } from "./types";
import type { Known, KnownSoldier } from "../known";

/** A force that holds now: what exerts it (an entity's id), whose it is, where its point is, which way it faces (rad: a cone's; 0 for one that faces nowhere), and what it is. */
export interface Field {
  id: number;
  owner: number;
  x: number;
  y: number;
  z: number;
  angle: number;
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
export const fieldOf = (p: Readonly<Known<ProjectileEntity>>): ForceDef | null => (p.armed && !gone(p) ? (PROJECTILES.get(p.def).field ?? null) : null);

/** Record `n` of `out` filled (made when there is none yet). */
function fieldAt(out: Field[], n: number, id: number, owner: number, x: number, y: number, z: number, angle: number, def: ForceDef): void {
  const f = out[n] ?? (out[n] = { id: 0, owner: 0, x: 0, y: 0, z: 0, angle: 0, def });
  f.id = id;
  f.owner = owner;
  f.x = x;
  f.y = y;
  f.z = z;
  f.angle = angle;
  f.def = def;
}

/**
 * The forces that hold now, into `out` (its records reused): the fields projectiles carry, in id order, then the
 * forces that stand by themselves (sim/forces/held.ts), in id order.
 */
export function openFields(ctx: Pick<SimRead, "world">, out: Field[]): Field[] {
  let n = 0;
  for (const p of ctx.world.all(PROJECTILE)) {
    const def = fieldOf(p);
    // (A field a projectile carries is one it holds round itself: a pull, its point a little over it.)
    if (def) fieldAt(out, n++, p.id, p.owner, p.x, p.y, p.z + (def.kind === "pull" ? def.rise : 0), p.angle, def);
  }
  // (One left this very tick holds from the world's phases on — it has aged by then —, so every soldier is carried
  // by it from the next tick, whoever stepped before or after the one that left it.)
  for (const e of ctx.world.all(FORCE_KIND)) if (!gone(e) && e.age > 0) fieldAt(out, n++, e.id, e.owner, e.x, e.y, e.z, e.angle, e.force);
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

const push: At<PushForce> = (map, f, def, x, y, _z, reachZ, out, reach) => {
  const share = coneShare(f.x, f.y, smath.cos(f.angle), smath.sin(f.angle), def.arc, def.radius, x, y, 0);
  if (share <= 0) return false;
  if (reach === REACH.Wrap ? !blastReaches(map, f.x, f.y, f.z, x, y, reachZ) : reach === REACH.Line && !clearLine(map, f.x, f.y, f.z, x, y, reachZ)) return false;
  // Away from its mouth, level (the way it faces for what is right at the mouth).
  const dx = x - f.x;
  const dy = y - f.y;
  const dist = smath.hypot(dx, dy);
  out.dx = dist > 1e-3 ? dx / dist : smath.cos(f.angle);
  out.dy = dist > 1e-3 ? dy / dist : smath.sin(f.angle);
  out.dz = 0;
  out.dist = dist;
  out.share = share;
  return true;
};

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

/** What a kind of force is: what it does at a point, how far it carries a soldier in a tick, and what it does to a loose thing in one. */
interface ForceRules<D extends ForceDef> {
  readonly at: At<D>;
  /** It moves whoever it is credited to as it moves anyone (a pull draws its thrower in; a push never carries who made it). */
  readonly self: boolean;
  /** m it carries a soldier this tick, where it does `d` to it. */
  carry(def: D, d: Readonly<Draw>): number;
  /**
   * One tick of it on loose thing `e`, where it does `d` to it. LOOSE.Still: it left it be; LOOSE.Moved: its velocity
   * changed; LOOSE.Turned: it was batted back (and moved).
   */
  loose(def: D, e: Loose, d: Readonly<Draw>, grounded: boolean, resting: boolean): number;
}

/** What a force did to a loose thing in a tick. */
export const LOOSE = { Still: 0, Moved: 1, Turned: 2 } as const;

const pullRules: ForceRules<PullForce> = {
  at: pull,
  self: true,
  // Never past its point.
  carry: (def, d) => Math.min(d.dist, def.drift * d.share * TICK_DT),
  loose(def, e, d, grounded, resting) {
    const inCore = d.dist < def.core;
    const a = def.accel * d.share;
    if (resting && (inCore || a < def.wake)) return LOOSE.Still;
    if (inCore) {
      const keep = Math.max(0, 1 - def.hold * TICK_DT);
      e.vx *= keep;
      e.vy *= keep;
      if (!grounded) e.vz *= keep;
    }
    e.vx += d.dx * a * TICK_DT;
    e.vy += d.dy * a * TICK_DT;
    if (!grounded) e.vz += d.dz * a * TICK_DT;
    return LOOSE.Moved;
  },
};

const pushRules: ForceRules<PushForce> = {
  at: push,
  self: false,
  carry: (def, d) => def.drift * d.share * TICK_DT,
  loose(def, e, d, grounded) {
    let did: number = LOOSE.Moved;
    // In the air and coming at its mouth: batted back — what speed it had toward the mouth, thrown back out.
    const toward = -(e.vx * d.dx + e.vy * d.dy);
    if (def.bat > 0 && !grounded && toward > 0) {
      e.vx += d.dx * toward * (1 + def.bat);
      e.vy += d.dy * toward * (1 + def.bat);
      did = LOOSE.Turned;
    }
    const a = def.accel * d.share * TICK_DT;
    e.vx += d.dx * a;
    e.vy += d.dy * a;
    // Off the floor as it is taken up: thrown, not rolled (in the air it is only driven on).
    if (grounded) e.vz += def.lift * d.share;
    return did;
  },
};

/** Every force, by kind. */
const FORCES: { readonly [K in ForceDef["kind"]]: ForceRules<Extract<ForceDef, { kind: K }>> } = { pull: pullRules, push: pushRules };

/** The rules of the force `f` holds (one entry per kind, each typed for its kind: the lookup by its kind is that entry). */
const rulesOf = (f: Readonly<Field>): ForceRules<ForceDef> => FORCES[f.def.kind] as unknown as ForceRules<ForceDef>;

/**
 * What force `f` does to a point at (x, y, z) that it must reach at height `reachZ` (into `out`); false: nothing —
 * out of its reach, or not reached (`reach`: how that is asked; the blast's rule by default).
 */
export function forceAt(map: ForceMap, f: Readonly<Field>, x: number, y: number, z: number, reachZ: number, out: Draw, reach: Reach = REACH.Wrap): boolean {
  return rulesOf(f).at(map, f, f.def, x, y, z, reachZ, out, reach);
}

const fields: Field[] = [];
const draw: Draw = { dx: 0, dy: 0, dz: 0, share: 0, dist: 0 };

/**
 * How far the forces that hold now carry soldier `s` this tick (m, into `out`): along each, on the floor, at its
 * `drift` × its share there — toward a pull's point and never past it, away from a push's mouth. False: nothing
 * moves it.
 */
export function soldierDrift(ctx: Pick<SimRead, "world" | "map">, s: Readonly<KnownSoldier>, out: { x: number; y: number }): boolean {
  out.x = 0;
  out.y = 0;
  if (s.seat >= 0 || s.hidden) return false;
  let drawn = false;
  for (const f of openFields(ctx, fields)) {
    const rules = rulesOf(f);
    if (!rules.self && f.owner === s.id) continue;
    // Along the floor: as if the soldier stood at the point's own height.
    if (!forceAt(ctx.map, f, s.x, s.y, f.z, ctx.map.groundAt(s.x, s.y) + s.lift + BODY_Z, draw)) continue;
    const step = rules.carry(f.def, draw);
    out.x += draw.dx * step;
    out.y += draw.dy * step;
    drawn = true;
  }
  // (Its body armour may take some of it: the bomb suit's `push`, a half — sim/armour/types.ts.)
  const k = drawn ? pushShare(s) : 1;
  if (k !== 1) {
    out.x *= k;
    out.y *= k;
  }
  return drawn;
}

/** Who batted a loose thing back this tick (`pullLoose`): the soldier the force that turned it is credited to (-1: nobody did). */
export interface Bat {
  by: number;
}

/**
 * The forces that hold now on loose thing `e` for one tick: its velocity gains along each — along the floor when it
 * is `grounded` (lying or rolling), in the air toward a pull's point itself — and inside a pull's core it is slowed.
 * `resting`: it lies still, and a pull takes it up only where it beats the floor's grip on it (and not inside its
 * core). True when its velocity changed (what lay at rest lies no more). `held`: the forces, when the caller has
 * them already (a phase that steps many gathers them once, as it starts: `openFields`). `bat`: set to who batted it
 * back, when a force did (a push with a `bat`), else to nobody.
 */
export function pullLoose(ctx: Pick<SimRead, "world" | "map">, e: Loose, grounded: boolean, resting: boolean, held: readonly Field[] = openFields(ctx, fields), bat?: Bat): boolean {
  let moved = false;
  if (bat) bat.by = -1;
  for (const f of held) {
    if (f.id === e.id) continue;
    if (!forceAt(ctx.map, f, e.x, e.y, grounded ? f.z : e.z, e.z + LOOSE_Z, draw)) continue;
    const did = rulesOf(f).loose(f.def, e, draw, grounded, resting);
    if (did === LOOSE.Still) continue;
    if (did === LOOSE.Turned && bat) bat.by = f.owner;
    moved = true;
  }
  return moved;
}
