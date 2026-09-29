/**
 * Grenades in the world (PLAN §4 "Grenades"), once they have left the hand
 * (sim/items/throw.ts: pin, hold, throw): entities of the `projectile` kind
 * (sim/world/, foundation §3.3, §3.6), stepping in the projectile phase.
 * As the phase starts the kind gathers the bodies grenades bounce off — the
 * living soldiers and standing dummies, where they stand after this tick's
 * moves; then each grenade in id order flies its physics (`bounce` for each
 * audible contact, `rest` when it stops) off the walls, the props and those
 * bodies, its fuse burns (FUSE, by kind), and HE, flashbangs and smoke go
 * off (sim/blast.ts). `throwArc` is the path a held grenade would fly: what
 * the client draws.
 */
import type { SimContext } from "./context";
import type { ItemId } from "./items/types";
import { explodeHe, popSmoke } from "./blast";
import { popFlash } from "./flash";
import { GRENADE, isAudible, predictArc, stepGrenadeBody, type ArcPrediction, type Contact, type PhysicsMap } from "./grenade-physics";
import { bodyPost, type Post } from "./grenade-posts";
import { fuseTicks, throwLaunch, type Thrower } from "./grenade-throw";
import { DUMMY } from "./dummies";
import { GRENADE_KINDS, TICK_DT, type GrenadeKind, type Team } from "./types";
import { LAYER, PHASE, type Entity, type EntityKindDef } from "./world/entity";

// The arc the client draws while a grenade is held (ARCHITECTURE: grenades.ts exports predictArc and throwArc).
export { predictArc, type ArcPrediction } from "./grenade-physics";
export { fuseTicks, throwLaunch, type Thrower } from "./grenade-throw";
// The throw's timings are the grenades' throw actions (content/items-legacy.ts); the rig (client/rig/actions.ts) and the tests read them here.
export { PIN_TIME, REDRAW_TIME, THROW_TIME } from "./content/items-legacy";

/** Seconds from the throw until it goes off (smoke: until it starts at the latest). */
export const FUSE: Readonly<Record<GrenadeKind, number>> = { he: 1.6, flash: 1.4, smoke: 1.5 };

/**
 * A thrown projectile as today's grenades name it (the entity's `def`, FUSE,
 * what it does when it goes off), checked: only today's three fly until P4
 * brings projectile definitions.
 */
export function grenadeOf(projectile: string): GrenadeKind {
  if (!(GRENADE_KINDS as readonly string[]).includes(projectile)) throw new Error(`"${projectile}" is not one of today's grenades (sim/grenades.ts; P4 brings projectiles)`);
  return projectile as GrenadeKind;
}
const TAU = Math.PI * 2;

/**
 * The path the grenade of `kind` would fly, thrown now by `t` at its aim point
 * (throw, bounces, and where it rests or goes off): exactly the throw, props
 * included (soldiers, who move, are not). What the client draws while one is held.
 */
export function throwArc(map: PhysicsMap, t: Thrower, kind: GrenadeKind): ArcPrediction {
  return predictArc(map, throwLaunch(map, t, FUSE[kind]), fuseTicks(FUSE[kind]) * TICK_DT);
}

/**
 * A grenade in the world: the header's `angle` is its tumble (was `spin`),
 * `owner` the thrower. The fields after `bounces` are the projectile
 * framework's (F4): nothing reads them yet.
 */
export interface ProjectileEntity extends Entity {
  /** The thrower's team (a team index for everything from F6 on). */
  team: Team;
  /** What it is and does (a ProjectileId from F4 on): "he", "flash", "smoke". */
  def: GrenadeKind;
  /** The item thrown (its look draws it; the kill feed's icon, the payload events' `item`). */
  item: ItemId;
  /** Seconds until it goes off (smoke: until it may start). */
  fuse: number;
  /** Tumble rate (rad/s). */
  spinRate: number;
  resting: boolean;
  /** Audible contacts so far. */
  bounces: number;
  /** m flown (arming, F4: not counted yet). */
  travelled: number;
  /** Armed (F4; a grenade always is). */
  armed: boolean;
}

/**
 * Bodies grenades bounce off this tick, by id: the living soldiers and
 * standing dummies as the projectile phase starts (one killed by a blast this
 * tick still stops the grenades after it, as it did before the store).
 * Derived, never in the state; reused.
 */
const bodyPosts = new Map<number, Post>();
/** One grenade's contacts, the bodies near it and the query's ids (reused). */
const contacts: Contact[] = [];
const nearBodies: Post[] = [];
const nearIds: number[] = [];
/**
 * How far past a tick's flight a body can be met (m): the grenade's radius
 * and a body's, and a margin (the flight itself is its speed, gravity added, × TICK_DT).
 */
const BODY_MARGIN = GRENADE.radius + 0.3 + 0.25;

export const PROJECTILE: EntityKindDef<ProjectileEntity> = {
  id: "projectile",
  phase: PHASE.Projectile,
  // Never a query target: a projectile sweeps its own path (foundation §3.6).
  layers: 0,
  extent: () => GRENADE.radius,
  interpolate: true,
  roundScoped: true,
  begin: (ctx) => {
    bodyPosts.clear();
    if (ctx.world.all(PROJECTILE).some((g) => !g.resting)) gatherBodies(ctx);
  },
  step: stepGrenade,
};

/** What a grenade leaving the hand is: whose, what flies and what was thrown, where, how fast, its fuse and tumble. */
export interface GrenadeLaunch {
  readonly kind: GrenadeKind;
  readonly item: ItemId;
  readonly owner: number;
  readonly team: Team;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly fuse: number;
  readonly spinRate: number;
}

/** Put a thrown grenade into the world (its one factory: the record's fields in a fixed order). */
export function spawnGrenade(ctx: SimContext, l: GrenadeLaunch): ProjectileEntity {
  return ctx.world.spawn(PROJECTILE, {
    x: l.x,
    y: l.y,
    z: l.z,
    vx: l.vx,
    vy: l.vy,
    vz: l.vz,
    angle: 0,
    owner: l.owner,
    team: l.team,
    def: l.kind,
    item: l.item,
    fuse: l.fuse,
    spinRate: l.spinRate,
    resting: false,
    bounces: 0,
    travelled: 0,
    armed: true,
  });
}

/** One tick of a grenade in the world: it flies, and goes off (out of the world, then its effect). */
function stepGrenade(ctx: SimContext, g: ProjectileEntity): void {
  g.fuse = Math.max(0, g.fuse - TICK_DT);
  if (!g.resting) fly(ctx, g);
  if (!goesOff(g)) return;
  ctx.world.remove(g, "went-off");
  if (g.def === "he") explodeHe(ctx, g);
  else if (g.def === "flash") popFlash(ctx, g);
  else popSmoke(ctx, g);
}

/** Living soldiers and standing dummies, where they stand after this tick's moves: grenades bounce off them. */
function gatherBodies(ctx: SimContext): void {
  for (const s of ctx.state.soldiers) if (s.alive) bodyPosts.set(s.id, bodyPost(s.x, s.y, s.radius, "flesh"));
  for (const d of ctx.world.all(DUMMY)) if (d.resetTimer <= 0) bodyPosts.set(d.id, bodyPost(d.x, d.y, d.radius, "cloth"));
}

/**
 * The bodies gathered this tick that grenade `g` can reach in one tick, in
 * the order grenades always met them: soldiers (roster order), then dummies.
 */
function bodiesNear(ctx: SimContext, g: ProjectileEntity): readonly Post[] {
  nearBodies.length = 0;
  if (bodyPosts.size === 0) return nearBodies;
  const flight = (Math.hypot(g.vx, g.vy, g.vz) + GRENADE.gravity * TICK_DT) * TICK_DT;
  const ids = ctx.world.near(g.x, g.y, flight + BODY_MARGIN, LAYER.Body, nearIds);
  for (const id of ids) {
    const p = bodyPosts.get(id);
    if (p && ctx.world.soldier(id)) nearBodies.push(p);
  }
  for (const id of ids) {
    const p = bodyPosts.get(id);
    if (p && !ctx.world.soldier(id)) nearBodies.push(p);
  }
  return nearBodies;
}

/** HE and flashbangs on their fuse; smoke once it rests, or when its fuse runs out. */
const goesOff = (g: ProjectileEntity): boolean => g.fuse <= 0 || (g.def === "smoke" && g.resting);

function fly(ctx: SimContext, g: ProjectileEntity): void {
  contacts.length = 0;
  stepGrenadeBody(ctx.map, g, TICK_DT, contacts, bodiesNear(ctx, g));
  for (const c of contacts) {
    if (!isAudible(c)) continue;
    g.bounces++;
    ctx.emit("bounce", { grenadeId: g.id, kind: g.item, x: c.x, y: c.y, z: c.z, nx: c.nx, ny: c.ny, nz: c.nz, surface: c.surface, speed: c.speed });
  }
  // Tumbling in the air; rolling on the ground spins it by its speed.
  if (g.resting) g.spinRate = 0;
  else if (g.vz === 0) g.spinRate = Math.hypot(g.vx, g.vy) / GRENADE.radius;
  g.angle = (g.angle + g.spinRate * TICK_DT) % TAU;
  if (g.resting) ctx.emit("rest", { grenadeId: g.id, kind: g.item, x: g.x, y: g.y, z: g.z });
}
