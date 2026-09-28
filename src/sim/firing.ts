/**
 * One trigger pull of a gun: the `shot` (muzzle flash, sound, casing, kick),
 * then for each bullet or pellet a hitscan ray, the `whizz` of soldiers it
 * passed close to, its `bullet` (tracer), and what it did at the end — an
 * `impact` on a wall or the floor, or a `hit` on a body. A bullet through a
 * smoke cloud carves a tunnel along its line (`smokeCarve`, sim/smoke-carve.ts).
 *
 * Bullets fly level at chest height (AIM_HEIGHT) under the one line rule
 * (sim/hitscan.ts `traceLine`): over crates, sandbags and low walls, into
 * walls, tall blocks and thin posts (palm trunks, the floodlight's pole). One
 * that runs out of range over a low block comes down on its top.
 */
import type { SimContext } from "./context";
import { damageTarget, falloffDamage } from "./damage";
import { DUMMY, type DummyEntity } from "./dummies";
import { nearMisses, traceLine, traceRay, type RayResult, type Target } from "./hitscan";
import { carveBullet } from "./smoke-carve";
import { LAYER } from "./world/entity";
import { afterShot, shotDirections, spreadCone } from "./spread";
import type { Soldier, WeaponItem } from "./state";
import { AIM_HEIGHT } from "./types";
import type { WeaponDef } from "./weapons-data";

/** Muzzle distance from the soldier's centre (m); the shot starts closer when a wall is nearer. */
export const MUZZLE_DISTANCE = 0.55;
/** A bullet passing within this distance of a soldier's centre whizzes by them (m). */
export const WHIZZ_RADIUS = 1.0;
/** Hits this close to parallel with a wall face (|cos| of the incidence) may ricochet. */
export const RICOCHET_COS = 0.35;

/**
 * Bodies a soldier's bullet or blade can hit: other living soldiers (not
 * teammates unless friendly fire is on) and standing dummies — soldiers in
 * roster order, then dummies. Only among `near` (ids ascending, a query of
 * the world's hash under LAYER.Body) when given: the same list less what the
 * round or the blade cannot reach.
 */
export function targetsFor(ctx: SimContext, shooter: Soldier, near?: readonly number[]): Target[] {
  const ff = ctx.state.rules.friendlyFire;
  const out: Target[] = [];
  const soldier = (o: Soldier): void => {
    if (!o.alive || o.id === shooter.id || (!ff && o.team === shooter.team)) return;
    out.push({ kind: "soldier", id: o.id, x: o.x, y: o.y, r: o.radius });
  };
  const dummy = (d: DummyEntity): void => {
    if (d.resetTimer <= 0) out.push({ kind: "dummy", id: d.id, x: d.x, y: d.y, r: d.radius });
  };
  if (!near) {
    for (const o of ctx.state.soldiers) soldier(o);
    for (const d of ctx.world.all(DUMMY)) dummy(d);
    return out;
  }
  for (const id of near) {
    const o = ctx.world.soldier(id);
    if (o) soldier(o);
  }
  for (const id of near) {
    const d = ctx.world.get(id);
    if (d?.kind === DUMMY.id) dummy(d as DummyEntity);
  }
  return out;
}

const found: number[] = [];

/**
 * The bodies a shot from `s` along `center` can meet within `range`, its rays
 * fanning `spread` rad either side at most: those whose reach comes within
 * range × sin(spread) of the centre line (a scan of everyone less the rest).
 */
function shotTargets(ctx: SimContext, s: Soldier, center: number, spread: number, range: number): Target[] {
  if (spread >= Math.PI / 2) return targetsFor(ctx, s, ctx.world.near(s.x, s.y, range, LAYER.Body, found));
  const pad = range * Math.sin(spread);
  return targetsFor(ctx, s, ctx.world.along(s.x, s.y, s.x + Math.cos(center) * range, s.y + Math.sin(center) * range, pad, LAYER.Body, found));
}

/** Living soldiers other than the shooter: who can hear a bullet whizz by. */
function listeners(ctx: SimContext, shooter: Soldier): Target[] {
  const out: Target[] = [];
  for (const o of ctx.state.soldiers) if (o.alive && o.id !== shooter.id) out.push({ kind: "soldier", id: o.id, x: o.x, y: o.y, r: o.radius });
  return out;
}

function standing(ctx: SimContext, t: Target): boolean {
  if (t.kind === "soldier") return ctx.state.soldiers.some((o) => o.id === t.id && o.alive);
  const d = ctx.world.get(t.id) as DummyEntity | undefined;
  return d !== undefined && d.resetTimer <= 0;
}

/** Fire one round from `item` (the caller checked the trigger, timers and magazine). */
export function fireGun(ctx: SimContext, s: Soldier, def: WeaponDef, item: WeaponItem): void {
  const shotIndex = s.shotCount++;
  const cone = spreadCone(s);
  const { center, rays } = shotDirections(s, def, s.aim, shotIndex, cone);
  item.mag--;
  const tracer = def.tracerEvery > 0 && shotIndex % def.tracerEvery === 0;
  const cx = Math.cos(center);
  const cy = Math.sin(center);
  const wall = traceLine(ctx.map, s.x, s.y, AIM_HEIGHT, cx, cy, 0, MUZZLE_DISTANCE);
  const muzzle = wall ? Math.max(0, wall.t - 0.02) : MUZZLE_DISTANCE;
  const mx = s.x + cx * muzzle;
  const my = s.y + cy * muzzle;
  ctx.emit("shot", { soldierId: s.id, weapon: def.id, x: mx, y: my, z: AIM_HEIGHT, angle: center, burst: s.burst, mag: item.mag, tracer, spread: cone });

  let spread = 0;
  for (const a of rays) spread = Math.max(spread, Math.abs(a - center));
  let targets = shotTargets(ctx, s, center, spread, def.range);
  let ears = listeners(ctx, s);
  const heard = new Set<number>();
  for (const angle of rays) {
    const r = traceRay(ctx.map, targets, s.x, s.y, angle, def.range, AIM_HEIGHT);
    for (const m of nearMisses(ears, s.x, s.y, angle, r.t, WHIZZ_RADIUS)) {
      if (heard.has(m.id) || (r.target?.kind === "soldier" && r.target.id === m.id)) continue;
      heard.add(m.id);
      ctx.emit("whizz", { soldierId: m.id, shooterId: s.id, x: m.x, y: m.y, distance: m.distance });
    }
    // The tracer starts at the muzzle distance along its own ray, so it draws exactly the path that was traced.
    const start = Math.min(muzzle, r.t);
    const x0 = s.x + Math.cos(angle) * start;
    const y0 = s.y + Math.sin(angle) * start;
    ctx.emit("bullet", { soldierId: s.id, weapon: def.id, x0, y0, x1: r.x, y1: r.y, z: AIM_HEIGHT, tracer, end: r.end });
    // Through smoke it carves a tunnel for a moment (CS2); the damage ignores smoke.
    if (ctx.state.smokes.length > 0) carveBullet(ctx, s.x, s.y, r.x, r.y);
    if (r.target) {
      const target = r.target;
      damageTarget(ctx, target, {
        attackerId: s.id,
        source: def.id,
        damage: falloffDamage(def, r.t),
        angle,
        x: r.x,
        y: r.y,
        z: AIM_HEIGHT,
        distance: r.t,
      });
      // A body that just fell no longer stops (or hears) the next pellet.
      if (!standing(ctx, target)) {
        targets = targets.filter((t) => t !== target);
        if (target.kind === "soldier") ears = ears.filter((t) => t.id !== target.id);
      }
    } else {
      emitImpact(ctx, s.id, def, r, angle);
    }
  }
  afterShot(s, def);
}

/**
 * A bullet that ended on a solid (its face, where it met it — or its top, had
 * it come down into one) or, at the end of its range, on the ground under it:
 * the floor, or the top of a low block it was passing over.
 */
function emitImpact(ctx: SimContext, soldierId: number, def: WeaponDef, r: RayResult, angle: number): void {
  const map = ctx.map;
  const w = r.wall;
  if (r.end === "wall" && w) {
    const incidence = Math.abs(Math.cos(angle) * w.nx + Math.sin(angle) * w.ny);
    ctx.emit("impact", {
      soldierId,
      weapon: def.id,
      x: r.x,
      y: r.y,
      z: w.z,
      nx: w.nx,
      ny: w.ny,
      nz: w.nz,
      surface: w.post?.surface ?? map.wallSurface(w.tx, w.ty),
      ricochet: w.nz === 0 && incidence < RICOCHET_COS,
    });
    return;
  }
  const tx = Math.floor(r.x);
  const ty = Math.floor(r.y);
  const ground = map.heightAt(tx, ty);
  ctx.emit("impact", {
    soldierId,
    weapon: def.id,
    x: r.x,
    y: r.y,
    z: ground,
    nx: 0,
    ny: 0,
    nz: 1,
    surface: ground > 0 ? map.wallSurface(tx, ty) : map.floorSurface(tx, ty),
    ricochet: false,
  });
}
