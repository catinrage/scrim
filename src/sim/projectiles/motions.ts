/**
 * MOTIONS (docs/design/foundation.md §3.6, F4): the code registry of how
 * projectiles move, by the `motion` a definition names. A motion flies a
 * projectile that is not at rest for one tick, reporting what it meets
 * through events; the projectile kind (sim/projectiles/projectile.ts) burns
 * its fuse before and checks its trigger after.
 *
 * - **bounce** — today's grenade physics (sim/projectiles/motion-bounce.ts):
 *   exact 2.5D flight in sub-steps off walls, floors, roofs, props and
 *   bodies, rolling to rest. As the phase starts it gathers the bodies
 *   grenades bounce off — the living soldiers and standing dummies, where
 *   they stand after this tick's moves (one a blast kills this tick still
 *   stops the grenades after it) — and each projectile meets those one
 *   tick's flight can reach (the world's hash). Every audible contact is a
 *   `bounce`, coming to rest a `rest`.
 */
import { PROJECTILES } from "../content";
import type { SimContext } from "../context";
import { DUMMY } from "../dummies";
import { TICK_DT, type GrenadeKind } from "../types";
import { LAYER } from "../world/entity";
import { bounceOf, isAudible, stepGrenadeBody, type BounceBody, type Contact } from "./motion-bounce";
import { bodyPost, type Post } from "./posts";
import type { ProjectileEntity } from "./projectile";
import type { MotionKind, ProjectileDef } from "./types";

export interface Motion {
  readonly id: MotionKind;
  /** Blasts shove what flies this way (sim/projectiles/blast-push.ts). */
  readonly pushable: boolean;
  /** As the projectile phase starts, before any projectile steps: work shared by them all this tick (the living projectiles, id order). */
  begin?(ctx: SimContext, projectiles: readonly ProjectileEntity[]): void;
  /** One tick of flight of `p` (not at rest), a projectile of `def`. */
  fly(ctx: SimContext, p: ProjectileEntity, def: ProjectileDef): void;
}

const TAU = Math.PI * 2;

/**
 * A projectile's item as today's `bounce` and `rest` events name it: a
 * GrenadeKind, until the looks read every item by id (P7a widens the field;
 * an item the client has no look for makes no special sound or mark).
 */
export const eventKind = (p: Readonly<ProjectileEntity>): GrenadeKind => p.item as GrenadeKind;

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
  for (const s of ctx.state.soldiers) if (s.alive) bodyPosts.set(s.id, bodyPost(s.x, s.y, s.radius, "flesh"));
  for (const d of ctx.world.all(DUMMY)) if (d.resetTimer <= 0) bodyPosts.set(d.id, bodyPost(d.x, d.y, d.radius, "cloth"));
}

/**
 * The bodies gathered this tick that projectile `p` can reach in one tick, in
 * the order grenades always met them: soldiers (roster order), then dummies.
 * How far past a tick's flight a body can be met: its radius and a body's,
 * and a margin (the flight itself is its speed, gravity added, × TICK_DT).
 */
function bodiesNear(ctx: SimContext, p: ProjectileEntity, body: BounceBody): readonly Post[] {
  nearBodies.length = 0;
  if (bodyPosts.size === 0) return nearBodies;
  const flight = (Math.hypot(p.vx, p.vy, p.vz) + body.gravity * TICK_DT) * TICK_DT;
  const ids = ctx.world.near(p.x, p.y, flight + (body.radius + 0.3 + 0.25), LAYER.Body, nearIds);
  for (const id of ids) {
    const post = bodyPosts.get(id);
    if (post && ctx.world.soldier(id)) nearBodies.push(post);
  }
  for (const id of ids) {
    const post = bodyPosts.get(id);
    if (post && !ctx.world.soldier(id)) nearBodies.push(post);
  }
  return nearBodies;
}

const bounce: Motion = {
  id: "bounce",
  pushable: true,
  begin(ctx, projectiles) {
    bodyPosts.clear();
    if (projectiles.some((p) => !p.resting && motionOf(p, PROJECTILES.get(p.def)) === bounce)) gatherBodies(ctx);
  },
  fly(ctx, p, def) {
    const body = bounceOf(def);
    contacts.length = 0;
    stepGrenadeBody(ctx.map, p, body, TICK_DT, contacts, bodiesNear(ctx, p, body));
    for (const c of contacts) {
      if (!isAudible(c, body.bounce)) continue;
      p.bounces++;
      ctx.emit("bounce", { grenadeId: p.id, kind: eventKind(p), x: c.x, y: c.y, z: c.z, nx: c.nx, ny: c.ny, nz: c.nz, surface: c.surface, speed: c.speed });
    }
    // Tumbling in the air; rolling on the ground spins it by its speed.
    if (p.resting) p.spinRate = 0;
    else if (p.vz === 0) p.spinRate = Math.hypot(p.vx, p.vy) / body.radius;
    p.angle = (p.angle + p.spinRate * TICK_DT) % TAU;
    if (p.resting) ctx.emit("rest", { grenadeId: p.id, kind: eventKind(p), x: p.x, y: p.y, z: p.z });
  },
};

// ------------------------------------------------------------------ the registry

/** Every motion, by the `motion` a projectile definition names. */
export const MOTIONS: { readonly [K in MotionKind]?: Motion } = { bounce };

/** How `p`, a projectile of `def`, moves now. */
export function motionOf(p: Readonly<ProjectileEntity>, def: ProjectileDef): Motion {
  const m = MOTIONS[def.motion];
  if (!m) throw new Error(`No motion "${def.motion}" moves projectile "${def.id}" yet`);
  return m;
}

/** Blasts shove it (a grenade, whatever rests or rolls; not a rocket or a shell in flight). */
export const pushable = (p: Readonly<ProjectileEntity>): boolean => motionOf(p, PROJECTILES.get(p.def)).pushable;
