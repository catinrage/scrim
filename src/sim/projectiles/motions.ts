import { impact } from "../hooks/control-projectiles";
/**
 * MOTIONS (docs/design/foundation.md §3.6, F4): the code registry of how
 * projectiles move, by the `motion` a definition names. A motion flies a
 * projectile that is not at rest for one tick, reporting what it meets
 * through events and, when it goes off on impact, through the `Strike`; the
 * projectile kind (sim/projectiles/projectile.ts) burns its fuse before and
 * checks its trigger after. A dud (`dudAt`) always flies the bounce motion.
 *
 * - **bounce** — today's grenade physics (sim/projectiles/motion-bounce.ts):
 *   exact 2.5D flight in sub-steps off walls, floors, roofs, props and
 *   bodies, rolling to rest — further over ground that gives little grip
 *   (sim/areas/ground.ts: an ice pool). As the phase starts it gathers the bodies
 *   grenades bounce off — the living soldiers and standing dummies, where
 *   they stand after this tick's moves (one a blast kills this tick still
 *   stops the grenades after it) — and each projectile meets those one
 *   tick's flight can reach (the world's hash). Every audible contact is a
 *   `bounce`, coming to rest a `rest`. One that goes off on impact (a
 *   Molotov's bottle, later) does at its first contact once armed.
 * - **ballistic**, **rocket** — swept flight (sim/projectiles/motion-swept.ts,
 *   flight.ts): gravity and drag, a rocket's motor first.
 */
import * as smath from "../../core/smath";
import { PROJECTILES } from "../content";
import type { SimContext } from "../context";
import { DUMMY } from "../dummies";
import { bodyOf } from "../summons/remains";
import { bodyTop } from "../stance";
import { TICK_DT } from "../types";
import { LAYER } from "../world/entity";
import { armedBy, integrateBallistic, type FlightPrediction, type Integrate } from "./flight";
import { bounceOf, isAudible, predictArc, stepGrenadeBody, strikePoint, supported, type BounceBody, type Contact, type PhysicsMap } from "./motion-bounce";
import { integrateRocket } from "./motion-rocket";
import { gateFor } from "../portals/transit";
import { groundGrip } from "../areas/ground";
import { stick } from "./sticky";
import { sweptMotion } from "./motion-swept";
import { bodyPost, type Post } from "./posts";
import { hullPosts } from "./hull-posts";
import type { ProjectileEntity } from "./projectile";
import type { SweepMap } from "./sweep";
import type { MotionKind, ProjectileDef } from "./types";
import type { Known } from "../known";

/** What a tick's flight struck, when the projectile goes off on impact: the surface's outward normal, the body (-1: the world). */
export interface Strike {
  struck: boolean;
  nx: number;
  ny: number;
  nz: number;
  body: number;
}

export interface Motion {
  readonly id: MotionKind;
  /** Blasts shove what flies this way (sim/projectiles/blast-push.ts). */
  readonly pushable: boolean;
  /** How it moves through the open air (a launch's pitch is solved with it: sim/projectiles/launch.ts). */
  readonly integrate: Integrate;
  /** As the projectile phase starts, before any projectile steps: work shared by them all this tick (the living projectiles, id order). */
  begin?(ctx: SimContext, projectiles: readonly ProjectileEntity[]): void;
  /** One tick of flight of `p` (not at rest), a projectile of `def`; `strike` set when it struck and goes off on impact. */
  fly(ctx: SimContext, p: ProjectileEntity, def: ProjectileDef, strike: Strike): void;
  /** Where and when its flight will end, `seconds` ahead at most, the map alone (bodies, which move, aside): `incoming`. */
  predict?(map: SweepMap, p: Readonly<Known<ProjectileEntity>>, def: ProjectileDef, seconds: number): FlightPrediction;
}

const TAU = Math.PI * 2;

// ------------------------------------------------------------------ bounce

/**
 * Bodies grenades bounce off this tick, by id: the living soldiers and
 * standing dummies as the projectile phase starts. Derived, never in the
 * state; reused.
 */
const bodyPosts = new Map<number, Post>();
/** One grenade's contacts, the bodies near it and the query's ids (reused). */
const contacts: Contact[] = [];
const nearBodies: Post[] = [];
const nearIds: number[] = [];

/** Living soldiers and standing dummies, where they stand after this tick's moves: grenades bounce off them. */
function gatherBodies(ctx: SimContext): void {
  // Each as tall as it stands (its stance's top over its feet; a dummy's body's): above that a grenade meets nothing.
  // One riding inside a hull is no body of its own (`hidden`: nobody bumps into it): the hull is what a grenade meets.
  for (const s of ctx.state.soldiers) if (s.alive && !s.hidden) bodyPosts.set(s.id, { ...bodyPost(s.x, s.y, s.radius, s.lift + bodyTop(s), "flesh"), targetId: s.id });
  for (const d of ctx.world.all(DUMMY)) {
    const shape = DUMMY.body?.(d);
    if (shape) bodyPosts.set(d.id, { ...bodyPost(d.x, d.y, d.radius, shape.z1, "cloth"), targetId: d.id });
  }
}

/**
 * The hulls round a grenade (appended, Phase 8: vehicles and wrecks — entities whose body is a box), each as posts of
 * its height along its length (sim/projectiles/hull-posts.ts): a grenade bounces off its sides, lands on its roof and
 * rolls off. Gathered as they are met (they are few).
 */
const hullPostsOf = (ctx: SimContext, id: number): readonly Post[] | null => {
  if (ctx.world.soldier(id)) return null;
  const e = ctx.world.get(id);
  return e ? hullPosts(e) : null;
};

/**
 * The bodies gathered this tick that projectile `p` can reach in one tick, in
 * the order grenades always met them: soldiers (roster order), then dummies
 * — and the hulls near it, soldiers gathered or not.
 * How far past a tick's flight a body can be met: its radius and a body's,
 * and a margin (the flight itself is its speed, gravity added, × TICK_DT).
 */
function bodiesNear(ctx: SimContext, p: ProjectileEntity, body: BounceBody): readonly Post[] {
  nearBodies.length = 0;
  const flight = (smath.hypot3(p.vx, p.vy, p.vz) + body.gravity * TICK_DT) * TICK_DT;
  const ids = ctx.world.near(p.x, p.y, flight + (body.radius + 0.3 + 0.25), LAYER.Body, nearIds);
  for (const id of ids) {
    const post = bodyPosts.get(id);
    if (post && ctx.world.soldier(id)) nearBodies.push(post);
  }
  for (const id of ids) {
    const post = bodyPosts.get(id);
    if (post && !ctx.world.soldier(id)) nearBodies.push(post);
    else if (!post) for (const h of hullPostsOf(ctx, id) ?? NO_POSTS) nearBodies.push(h);
  }
  if (PROJECTILES.get(p.def).sticky) for (const s of ctx.state.soldiers) {
    const remains = bodyOf(ctx, s);
    if (!remains || smath.hypot(remains.x - p.x, remains.y - p.y) > flight + body.radius + 0.8) continue;
    nearBodies.push({ x: remains.x, y: remains.y, r: 0.65, top: 0.25, surface: "flesh", targetId: s.id, corpse: true });
  }
  return nearBodies;
}

const NO_POSTS: readonly Post[] = [];

/** `p`, at rest, has nothing under it any more (what it lay on is gone: sim/projectiles/motion-bounce.ts `supported`). */
function hangs(ctx: SimContext, p: ProjectileEntity): boolean {
  const body = bounceOf(PROJECTILES.get(p.def));
  return !supported(ctx.map, p, body, bodiesNear(ctx, p, body));
}

const bounce: Motion = {
  id: "bounce",
  pushable: true,
  // In the air a bounce body flies gravity alone (and its drag, 0 for a grenade): the exact parabola.
  integrate: integrateBallistic,
  begin(ctx, projectiles) {
    bodyPosts.clear();
    // One at rest above the floor lies on something — a crate, a prop, a roof, or a hull's roof, and a hull may have
    // driven off: with nothing under it any more (the hulls near it: no bodies are gathered yet) it falls again.
    for (const p of projectiles) if (p.resting && !p.attachment && p.z > 0 && hangs(ctx, p)) p.resting = false;
    if (projectiles.some((p) => !p.resting && motionOf(p, PROJECTILES.get(p.def)) === bounce)) gatherBodies(ctx);
  },
  fly(ctx, p, def, strike) {
    const body = bounceOf(def);
    const x = p.x;
    const y = p.y;
    const z = p.z;
    contacts.length = 0;
    // Through a linked portal it flies on out of the other end (sim/portals/transit.ts): `transit`.
    const gate = gateFor(ctx, p.id, "projectile");
    const next = ctx.hooks.projectileImpact.size ? { ...p } : p;
    stepGrenadeBody(ctx.map, next, body, TICK_DT, contacts, bodiesNear(ctx, p, body), gate, groundGrip(ctx));
    const contact = contacts[0];
    if (contact && !impact(ctx, p, contact.targetId ?? -1, contact.x, contact.y, contact.z, next)) {
      p.x += p.vx * TICK_DT; p.y += p.vy * TICK_DT; p.z += p.vz * TICK_DT;
      p.travelled += speedOf(p) * TICK_DT;
      return;
    }
    if (next !== p) Object.assign(p, next);
    gate?.announce(ctx);
    // Through a portal its displacement is a jump: the tick's flight is its speed's.
    p.travelled += gate && gate.passed > 0 ? speedOf(p) * TICK_DT : smath.hypot3(p.x - x, p.y - y, p.z - z);
    const first = contacts[0];
    if (first && def.sticky && p.dudAt < 0) {
      if (isAudible(first, body.bounce)) {
        p.bounces++;
        ctx.emit("bounce", { grenadeId: p.id, kind: p.item, x: first.x, y: first.y, z: first.z, nx: first.nx, ny: first.ny, nz: first.nz, surface: first.surface, speed: first.speed });
      }
      stick(ctx, p, def, first);
      ctx.emit("rest", { grenadeId: p.id, kind: p.item, x: p.x, y: p.y, z: p.z });
      return;
    }
    if (first && def.trigger === "impact" && p.dudAt < 0 && armedBy(def, p.travelled, p.age)) {
      // It goes off at its first contact (a bottle breaking), a hair off the surface.
      strikePoint(first, p);
      strike.struck = true;
      strike.nx = first.nx;
      strike.ny = first.ny;
      strike.nz = first.nz;
      strike.body = -1;
      return;
    }
    for (const c of contacts) {
      if (!isAudible(c, body.bounce)) continue;
      p.bounces++;
      ctx.emit("bounce", { grenadeId: p.id, kind: p.item, x: c.x, y: c.y, z: c.z, nx: c.nx, ny: c.ny, nz: c.nz, surface: c.surface, speed: c.speed });
    }
    // Tumbling in the air; rolling on the ground spins it by its speed.
    if (p.resting) p.spinRate = 0;
    else if (p.vz === 0) p.spinRate = smath.hypot(p.vx, p.vy) / body.radius;
    p.angle = (p.angle + p.spinRate * TICK_DT) % TAU;
    if (p.resting) ctx.emit("rest", { grenadeId: p.id, kind: p.item, x: p.x, y: p.y, z: p.z });
  },
  // Where one that goes off on impact (the drone's grenade, a bottle) first strikes, the map alone (props included):
  // `incoming`. One on a fuse strikes nothing (it rests or goes off where it is): no prediction.
  predict(map, p, def, seconds) {
    if (def.trigger !== "impact") return { points: [], t: 0, x: p.x, y: p.y, z: p.z, struck: false };
    const arc = predictArc(map as PhysicsMap, p, bounceOf(def), seconds, true);
    return { points: arc.points, t: (arc.points.length - 1) * TICK_DT, x: arc.end.x, y: arc.end.y, z: arc.end.z, struck: arc.struck };
  },
};

/** How fast it flies now (m/s): what a tick through a portal counts toward its arming, the jump aside. */
const speedOf = (p: ProjectileEntity): number => smath.hypot3(p.vx, p.vy, p.vz);

// ------------------------------------------------------------------ the registry

/** Every motion, by the `motion` a projectile definition names. */
export const MOTIONS: { readonly [K in MotionKind]: Motion } = {
  bounce,
  ballistic: sweptMotion("ballistic", integrateBallistic),
  rocket: sweptMotion("rocket", integrateRocket),
};

/** How `p`, a projectile of `def`, moves now: its definition's motion, or — a dud — the bounce motion. */
export const motionOf = (p: Readonly<Known<ProjectileEntity>>, def: ProjectileDef): Motion => (p.dudAt >= 0 ? bounce : MOTIONS[def.motion]);

/** Blasts shove it (a grenade, whatever rests or rolls, a dud; not a rocket or a shell in flight). */
export const pushable = (p: Readonly<Known<ProjectileEntity>>): boolean => motionOf(p, PROJECTILES.get(p.def)).pushable;
