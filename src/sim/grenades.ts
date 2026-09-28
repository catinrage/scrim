/**
 * Grenades in the world (PLAN §4 "Grenades"), once they have left the hand
 * (sim/grenade-hand.ts: pin, hold, throw): entities of the `projectile` kind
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
import { explodeHe, popFlash, popSmoke } from "./blast";
import { GRENADE, isAudible, predictArc, stepGrenadeBody, type ArcPrediction, type Contact, type PhysicsMap } from "./grenade-physics";
import { bodyPost, type Post } from "./grenade-posts";
import { fuseTicks, throwLaunch, type Thrower } from "./grenade-throw";
import { DUMMY } from "./dummies";
import { TICK_DT, type GrenadeKind, type Team } from "./types";
import { PHASE, type Entity, type EntityKindDef } from "./world/entity";

// The arc the client draws while a grenade is held (ARCHITECTURE: grenades.ts exports predictArc and throwArc).
export { predictArc, type ArcPrediction } from "./grenade-physics";
export { fuseTicks, throwLaunch, type Thrower } from "./grenade-throw";
// The throw's timings belong to the hand; the rig (client/rig/actions.ts) and the tests read them here.
export { PIN_TIME, REDRAW_TIME, THROW_TIME } from "./grenade-hand";

/** Seconds from the throw until it goes off (smoke: until it starts at the latest). */
export const FUSE: Readonly<Record<GrenadeKind, number>> = { he: 1.6, flash: 1.4, smoke: 1.5 };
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
  /** What launched it: the kill feed's icon, the look (an ItemId from F3 on). */
  item: GrenadeKind;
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

/** Bodies grenades bounce off this tick, gathered as the projectile phase starts (derived, never in the state). */
let bodies: readonly Post[] = [];
/** One grenade's contacts this tick (reused). */
const contacts: Contact[] = [];

export const PROJECTILE: EntityKindDef<ProjectileEntity> = {
  id: "projectile",
  phase: PHASE.Projectile,
  // Never a query target: a projectile sweeps its own path (foundation §3.6).
  layers: 0,
  extent: () => GRENADE.radius,
  interpolate: true,
  roundScoped: true,
  begin: (ctx) => {
    bodies = ctx.world.all(PROJECTILE).some((g) => !g.resting) ? bodiesInTheWay(ctx) : [];
  },
  step: stepGrenade,
};

/** What a grenade leaving the hand is: whose, what, where, how fast, its fuse and tumble. */
export interface GrenadeLaunch {
  readonly kind: GrenadeKind;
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
    item: l.kind,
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
function bodiesInTheWay(ctx: SimContext): Post[] {
  const out: Post[] = [];
  for (const s of ctx.state.soldiers) if (s.alive) out.push(bodyPost(s.x, s.y, s.radius, "flesh"));
  for (const d of ctx.world.all(DUMMY)) if (d.resetTimer <= 0) out.push(bodyPost(d.x, d.y, d.radius, "cloth"));
  return out;
}

/** HE and flashbangs on their fuse; smoke once it rests, or when its fuse runs out. */
const goesOff = (g: ProjectileEntity): boolean => g.fuse <= 0 || (g.def === "smoke" && g.resting);

function fly(ctx: SimContext, g: ProjectileEntity): void {
  contacts.length = 0;
  stepGrenadeBody(ctx.map, g, TICK_DT, contacts, bodies);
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
