import { control } from "../hooks/control";
/**
 * The projectile kind (foundation §3.3, §3.6, F4): everything in flight —
 * grenades once they have left the hand (sim/items/throw.ts: pin, hold,
 * throw), and whatever a launcher fires (sim/projectiles/launch.ts) — is an
 * entity of the `projectile` kind, stepping in the projectile phase,
 * configured by its definition (PROJECTILES, content: sim/projectiles/
 * types.ts `ProjectileDef`).
 *
 * As the phase starts each motion does what its projectiles share (the
 * bounce motion gathers the bodies grenades bounce off: sim/projectiles/
 * motions.ts); then each projectile in id order ages, burns its fuse, flies
 * its motion (events for what it meets), announces itself when it is about to
 * strike (`incoming`, its definition's seconds before), and goes off when its
 * trigger says — its fuse run out; resting (smoke); striking something once
 * armed (impact); a body coming near once armed (proximity) — out of the
 * world (`entityEnd` "went-off"), then its payload where it is (PAYLOADS,
 * sim/projectiles/payloads.ts). A dud (struck before it armed, or never meant
 * to go off on impact) tumbles as a bounce body, goes off only by its fuse,
 * and is gone DUD_LINGER s after it went dud once it rests ("expired"). One
 * with a `life` is gone that long after its launch, spent ("lapsed"). One
 * with a `trail` (a rocket) lays smoke along the way it flies each tick —
 * smoke as a grenade's (sim/projectiles/trail.ts).
 *
 * Forces (sim/forces/forces.ts): every projectile but one at rest out of
 * their grip is drawn by the forces that hold as the phase starts, before it
 * flies; one whose definition has a `field` holds it from when it is armed
 * (`field`) until it is gone (`fieldEnd`). One batted back by a push (`bat`)
 * is its batter's from then on.
 */
import * as smath from "../../core/smath";
import { sear, searsNow } from "../areas/swallow";
import { PROJECTILES } from "../content";
import { isPrediction, type SimContext, type SimRead } from "../context";
import type { ItemId, ProjectileId } from "../items/types";
import { bodyTop } from "../stance";
import { TICK_DT, type Team } from "../types";
import { LAYER, PHASE, type Entity, type EntityKindDef } from "../world/entity";
import { kindOf } from "../world/kind-registry";
import { devoured, drawRemains } from "../forces/devour";
import { findStickContact, followAttachment, stick as attachToContact } from "./sticky";
import { openFields, pullLoose, type Bat, type Field } from "../forces/forces";
import { armedBy } from "./flight";
import { MOTIONS, motionOf, type Strike } from "./motions";
import { ready, setOff } from "./payloads";
import type { ProjectileDef } from "./types";
import type { Known } from "../known";
import { layTrail, trailFrom, type TrailFrom } from "./trail";

/**
 * A projectile in the world: the header's `angle` is how the renderer turns
 * it (a grenade's tumble, a rocket's or a shell's heading), `owner` who
 * launched it.
 */
export interface ProjectileEntity extends Entity {
  /** The launcher's team (a team index for everything from F6 on). */
  team: Team;
  /** What it is and does: a projectile definition's id ("he", "flash", "smoke"). */
  def: ProjectileId;
  /** What launched it: the kill feed's icon, the look (an item: "he"). */
  item: ItemId;
  /** Seconds until it goes off by itself (smoke: until it may start); -1: no fuse. */
  fuse: number;
  /** Tumble rate (rad/s). */
  spinRate: number;
  resting: boolean;
  /** Contacts so far: audible bounces, a swept flight's skips. */
  bounces: number;
  /** m flown (arming). */
  travelled: number;
  /** It has flown its arming distance and time (its definition's `arm`; none: from launch). */
  armed: boolean;
  // appended (foundation P4.2)
  /** s since it was launched. */
  age: number;
  /** When it became a dud (its `age` then; -1: it is none). */
  dudAt: number;
  /** When it is predicted to strike (its `age` then) until it announces it (`incoming`); -1: not predicted, or announced. */
  strike: number;
  // appended (plates that reflect: sim/melee/reflect.ts)
  /** Times a plate that reflects has thrown it back (each such plate has its limit: `PlateReflect.bounces`). */
  mirrored: number;
  /** Adhesive contact, in the target body’s local coordinates (-1: fixed world surface). */
  attachment?: { target: number; x: number; y: number; z: number; angle: number; life?: number; corpse?: boolean };
  /** Mounted flush on a vertical surface (wall, vehicle flank, prop, body): `angle` is the outward normal yaw. */
  wallMount?: boolean;
}

/** s a dud stays once it rests, after it went dud (a spent round lying there), before it is gone. */
export const DUD_LINGER = 10;
/** How far ahead a strike is predicted (s): a mortar's longest flight and more. */
const STRIKE_HORIZON = 30;

export const PROJECTILE: EntityKindDef<ProjectileEntity> = {
  id: "projectile",
  phase: PHASE.Projectile,
  // Never a query target: a projectile sweeps its own path (foundation §3.6).
  layers: 0,
  extent: (p) => PROJECTILES.get(p.def).radius,
  interpolate: true,
  roundScoped: true,
  begin: (ctx) => {
    const all = ctx.world.all(PROJECTILE);
    // The forces that hold as the phase starts (sim/forces/forces.ts): every projectile is drawn by these, whatever
    // order they step in. Derived, never in the state; none in most ticks.
    openFields(ctx, forces);
    drawRemains(ctx, forces);
    for (const kind in MOTIONS) MOTIONS[kind as keyof typeof MOTIONS].begin?.(ctx, all);
  },
  step: stepProjectile,
  // appended (Phase 5: the satchel charge): its owner's detonator sets off what waits for one — trigger "command".
  detonable: (p) => PROJECTILES.get(p.def).trigger === "command",
  // A round's end: gone where it is, without going off (the field it held closes with it).
  clear: (ctx, p) => endProjectile(ctx, p, "round"),
  // What cannot go off where it lies (a teleport with no room for its thrower there) stays, to be set off again.
  detonate: (ctx, p) => {
    const def = PROJECTILES.get(p.def);
    if (ready(ctx, p, def.payload)) goOff(ctx, p, def);
  },
  stick: (ctx, s, def, item, reach) => {
    const contact = findStickContact(ctx, s, reach);
    if (!contact) return null;
    const angle = smath.atan2(contact.ny, contact.nx);
    if (isPrediction(ctx)) return { entityId: -1, x: contact.x, y: contact.y, z: contact.z, angle };
    const flies = PROJECTILES.get(def);
    const g = trySpawnProjectile(ctx, {
      def: flies.id,
      item,
      owner: s.id,
      team: s.team,
      x: contact.x,
      y: contact.y,
      z: contact.z,
      vx: 0,
      vy: 0,
      vz: 0,
      spinRate: 0,
    });
    if (!g) return null;
    g.angle = angle;
    attachToContact(ctx, g, flies, contact);
    return { entityId: g.id, x: g.x, y: g.y, z: g.z, angle: g.angle };
  },
};

/** The forces that hold this tick, gathered as the projectile phase starts (`PROJECTILE.begin`). */
const forces: Field[] = [];

/** What leaves a hand or a launcher: what flies (`def`) and what launched it (`item`), whose, where, how fast, its fuse and tumble. */
export interface ProjectileLaunch {
  readonly def: ProjectileId;
  readonly item: ItemId;
  readonly owner: number;
  readonly team: Team;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  /** s until it goes off by itself (-1: none); its definition's by default. */
  readonly fuse?: number;
  /** Tumble rate (rad/s); none by default. */
  readonly spinRate?: number;
  /** Where it points (the header's angle); 0 by default. */
  readonly angle?: number;
}

/** Put a projectile into the world (its one factory: the record's fields in a fixed order). */
export function trySpawnProjectile(ctx: SimContext, l: ProjectileLaunch): ProjectileEntity | null {
  const def = PROJECTILES.get(l.def);
  if (ctx.hooks.projectileLaunch.size) {
    const p = control(ctx, "projectileLaunch", { ownerId: l.owner, team: l.team, def: l.def, item: l.item, x: l.x, y: l.y, z: l.z, vx: l.vx, vy: l.vy, vz: l.vz, fuse: l.fuse ?? def.fuse });
    if (!p) return null;
    l = { ...l, vx: p.vx, vy: p.vy, vz: p.vz, fuse: p.fuse };
  }
  return spawnProjectile(ctx, l);
}

/** Raw factory for prepared launches; gameplay uses trySpawnProjectile. */
export function spawnProjectile(ctx: SimContext, l: ProjectileLaunch): ProjectileEntity {
  const def = PROJECTILES.get(l.def);
  const p = ctx.world.spawn(PROJECTILE, {
    x: l.x,
    y: l.y,
    z: l.z,
    vx: l.vx,
    vy: l.vy,
    vz: l.vz,
    angle: l.angle ?? 0,
    owner: l.owner,
    team: l.team,
    def: def.id,
    item: l.item,
    fuse: l.fuse ?? def.fuse,
    spinRate: l.spinRate ?? 0,
    resting: false,
    bounces: 0,
    travelled: 0,
    armed: armedBy(def, 0, 0),
    age: 0,
    dudAt: -1,
    strike: -1,
    mirrored: 0,
  });
  // One that announces itself: when it will strike (bodies aside).
  if (def.incoming !== undefined) p.strike = predictStrike(ctx, p, def)?.t ?? -1;
  // Armed from its launch, it holds its field from now.
  if (p.armed) openField(ctx, p, def);
  return p;
}

/** `p` holds its definition's field from now (if it has one): `field`. */
function openField(ctx: SimContext, p: ProjectileEntity, def: ProjectileDef): void {
  const f = def.field;
  if (f) ctx.emit("field", { sourceId: p.id, ownerId: p.owner, item: p.item, def: def.id, kind: f.kind, x: p.x, y: p.y, z: p.z, radius: f.radius, time: p.fuse });
}

/** `p` is about to be gone: the field it held (if it held one) is over — `fieldEnd`. */
function closeField(ctx: SimContext, p: ProjectileEntity, def: ProjectileDef): void {
  if (def.field && p.armed) ctx.emit("fieldEnd", { sourceId: p.id, ownerId: p.owner, item: p.item, x: p.x, y: p.y, z: p.z });
}

const strike: Strike = { struck: false, nx: 0, ny: 0, nz: 0, body: -1 };
/** Where the projectile being stepped was as its tick began (its trail's stretch: sim/projectiles/trail.ts). */
const from: TrailFrom = { x: 0, y: 0, travelled: 0 };
/** Who batted the projectile being stepped back this tick (sim/forces/forces.ts `pullLoose`). */
const bat: Bat = { by: -1 };

/**
 * `p`, flying into a push soldier `by` holds, was batted back (sim/forces/forces.ts: a push's `bat`): it is `by`'s
 * from now — what it does, it does for that side — unless it waits for its own thrower's press (a detonator's: a
 * satchel, a bound blade stay their thrower's). Where it will strike is foretold afresh; `bat` says so.
 */
function batted(ctx: SimContext, p: ProjectileEntity, def: ProjectileDef, by: number): void {
  const s = ctx.world.soldier(by);
  const taken = s !== undefined && def.trigger !== "command" && p.owner !== by;
  if (taken) {
    p.owner = by;
    p.team = s.team;
  }
  if (def.incoming !== undefined) p.strike = predictStrike(ctx, p, def)?.t ?? -1;
  ctx.emit("bat", { by, targetId: p.id, def: def.id, x: p.x, y: p.y, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz, taken });
}

/** One tick of a projectile: it ages, its fuse burns, it flies, it may announce itself, and it goes off when its trigger says. */
function stepProjectile(ctx: SimContext, p: ProjectileEntity): void {
  const def = PROJECTILES.get(p.def);
  if (devoured(ctx, p, forces)) {
    closeField(ctx, p, def);
    ctx.world.remove(p, "devoured");
    return;
  }
  p.age += TICK_DT;
  // Past its life it is gone, spent (what waited for a detonator waits no longer).
  if (def.life !== undefined && p.age > def.life) {
    closeField(ctx, p, def);
    ctx.world.remove(p, "lapsed");
    return;
  }
  if (p.fuse > 0) p.fuse = Math.max(0, p.fuse - TICK_DT);
  // The forces that hold now draw it (sim/forces/forces.ts): one at rest is taken up, one in flight bends.
  // (On the floor — lying, or rolling as a bounce body does — it is drawn along the floor; anything else flies.)
  followAttachment(ctx, p);
  if (!p.attachment && forces.length > 0 && pullLoose(ctx, p, p.resting || (p.vz === 0 && motionOf(p, def).id === "bounce"), p.resting, forces, bat)) {
    p.resting = false;
    if (bat.by >= 0) batted(ctx, p, def, bat.by);
  }
  strike.struck = false;
  // Where it was as it set off this tick: a trail of smoke (its definition's) is laid along the stretch it flies.
  if (def.trail && p.dudAt < 0) trailFrom(p, from);
  if (!p.resting) motionOf(p, def).fly(ctx, p, def, strike);
  if (devoured(ctx, p, forces)) {
    closeField(ctx, p, def);
    ctx.world.remove(p, "devoured");
    return;
  }
  if (def.trail && p.dudAt < 0) layTrail(ctx, p, def.trail, from);
  // One whose light sears (a spirit's orb: sim/areas/swallow.ts) burns its way through a darkness as it flies.
  if (def.sears && p.dudAt < 0) sear(ctx, { x: p.x, y: p.y, radius: def.sears.radius, power: def.sears.power, carve: searsNow(ctx, p.id, def.sears.every), item: p.item, owner: p.owner });
  // It arms once it has flown far and long enough (a dud's fuze never does) — and holds its field from then.
  if (!p.armed && p.dudAt < 0 && armedBy(def, p.travelled, p.age)) {
    p.armed = true;
    openField(ctx, p, def);
  }
  if (p.strike >= 0 && def.incoming !== undefined && p.age >= p.strike - def.incoming) announce(ctx, p, def);
  if (goesOff(ctx, p, def)) goOff(ctx, p, def, strike.struck ? strike : null);
  else if (p.dudAt >= 0 && p.resting && p.age - p.dudAt >= DUD_LINGER) {
    closeField(ctx, p, def);
    ctx.world.remove(p, "expired");
  }
}

/**
 * Its fuse has run out; a rest-or-fuse one (smoke) also once it rests; an
 * impact one when it struck something armed (the motion said); one with a
 * proximity fuze, armed, when a body is near. A dud only by its fuse.
 */
function goesOff(ctx: SimContext, p: ProjectileEntity, def: ProjectileDef): boolean {
  if (p.fuse === 0) return true;
  if (p.dudAt >= 0) return false;
  if (def.trigger === "rest-or-fuse" && p.resting) return true;
  if ((def.trigger === "impact" || def.trigger === "body") && strike.struck) return true;
  return def.proximity !== undefined && p.armed && bodyNear(ctx, p, def.proximity);
}

/**
 * `p` goes off: out of the world, then its payload where it is (`struck`: the surface it went off on, if it struck
 * one; `air`: shot out of the air — sim/projectiles/intercept.ts —, it goes off up there).
 */
export function goOff(ctx: SimContext, p: ProjectileEntity, def: ProjectileDef = PROJECTILES.get(p.def), struck: Readonly<Strike> | null = null, air = false): void {
  closeField(ctx, p, def);
  ctx.world.remove(p, "went-off");
  // Struck: the surface's normal, and the body when it was one (a taser's probes: whose body the current goes through).
  const body = struck && struck.body >= 0 ? { body: struck.body } : NO_BODY;
  const at = struck ? { id: p.id, owner: p.owner, team: p.team, item: p.item, def: p.def, x: p.x, y: p.y, z: p.z, nx: struck.nx, ny: struck.ny, nz: struck.nz, ...body } : air ? { id: p.id, owner: p.owner, team: p.team, item: p.item, def: p.def, x: p.x, y: p.y, z: p.z, air } : p;
  setOff(ctx, at, def.payload);
}

/** `p` is gone without going off, and why (`reason`: its `entityEnd`'s — "shot-down": knocked out of the air). */
export function endProjectile(ctx: SimContext, p: ProjectileEntity, reason: string, def: ProjectileDef = PROJECTILES.get(p.def)): void {
  closeField(ctx, p, def);
  ctx.world.remove(p, reason);
}

const NO_BODY = {} as const;

/** Where and when (its age) a projectile will strike, the map alone; null if its motion predicts none or it would not strike soon. */
export function predictStrike(ctx: SimRead, p: Readonly<Known<ProjectileEntity>>, def: ProjectileDef = PROJECTILES.get(p.def)): { t: number; x: number; y: number; z: number } | null {
  const flight = motionOf(p, def).predict?.(ctx.map, p, def, STRIKE_HORIZON);
  return flight?.struck ? { t: p.age + flight.t, x: flight.x, y: flight.y, z: flight.z } : null;
}

/** It is about to strike: `incoming` where and in how long (predicted again now), once. */
function announce(ctx: SimContext, p: ProjectileEntity, def: ProjectileDef): void {
  p.strike = -1;
  const at = predictStrike(ctx, p, def);
  if (!at) return;
  ctx.emit("incoming", { projectileId: p.id, def: def.id, item: p.item, ownerId: p.owner, x: at.x, y: at.y, z: at.z, eta: at.t - p.age });
}

const nearIds: number[] = [];

/** A body (a living soldier but its launcher, or a standing body entity) comes within `r` of it, within its height band. */
function bodyNear(ctx: SimContext, p: ProjectileEntity, r: number): boolean {
  for (const id of ctx.world.near(p.x, p.y, r, LAYER.Body, nearIds)) {
    if (id === p.owner) continue;
    const s = ctx.world.soldier(id);
    if (s) {
      if (s.alive && p.z >= -r && p.z <= bodyTop(s) + r) return true;
      continue;
    }
    const e = ctx.world.get(id);
    const shape = e ? kindOf(e).body?.(e) : null;
    if (shape && p.z >= shape.z0 - r && p.z <= shape.z1 + r) return true;
  }
  return false;
}
