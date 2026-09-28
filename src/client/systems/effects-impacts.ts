/**
 * What bullets and bodies leave behind (effects track, PLAN §3 "Impact on a
 * wall", "on the floor", "Hit on a body", "Death", "Footstep"): sparks, dust,
 * bouncing chips and a bullet hole on walls; sand spray or stone dust on the
 * floor; blood mist and droplets that land as decals on bodies, straw on
 * dummies; a blood pool spreading under the dead; dust puffs and fading
 * footprints under running feet.
 */
import type { SimEventMap } from "../../sim/events";
import { TILES_ONLY, traceLine, type HeightQuery } from "../../sim/hitscan";
import type { Surface } from "../../sim/map-types";
import { DECAL_KIND } from "../../render/decals";
import { GLOW_KIND, LIT_KIND, type Landing } from "../particles";
import { FALLEN } from "../rig/death";
import { DRAW_SCALE } from "../rig/space";
import { TIER, type FxEnv } from "./effects-core";
import { wallSplash } from "./effects-wall-blood";
import {
  BLOOD,
  BLOOD_DECAL,
  BLOOD_POOL,
  CHIPS,
  CHIP_COUNT,
  DUST,
  FLOOR_BOUNCE,
  HOLE,
  PRINT_COLOR,
  PRINT_STRENGTH,
  SPARK,
  SPARKS,
  STRAW,
  scale,
} from "./effects-palette";

/** Bullet holes left on wall faces at once (each stays WALL_MARK_LIFE seconds). */
export const MAX_WALL_MARKS = 160;
export const WALL_MARK_LIFE = 45;
/**
 * A blood pool spreads from under a body over these seconds, to about this
 * radius (m; its lobed edge lies at ~0.82 of it): wider than the fallen body,
 * so it shows round the chest, the head and beyond them at play zoom.
 */
const POOL_STEPS = [0.1, 0.45, 0.9, 1.5, 2.3, 3.3, 4.6] as const;
export const POOL_RADIUS = 1.05;
/**
 * How far along the killing blow the pool gathers (m): under the upper body
 * as the rig lays it down (rig/death.ts FALLEN, between the chest and the
 * head, drawn DRAW_SCALE.xy across the floor).
 */
export const POOL_ALONG = DRAW_SCALE.xy * (FALLEN.chest + FALLEN.head) * 0.5;
/** A pool never gathers closer than this (m) to a solid standing along the blow: it spreads up to the wall's foot. */
export const POOL_WALL = 0.3;

/**
 * Where a body's pool gathers: POOL_ALONG along the killing blow from where
 * it stood, on the floor it stood on. A body shot against a wall or a crate
 * falls short of it, so the pool stops POOL_WALL before it (its far side is
 * cut off at the wall's foot), never inside the solid, where the mark would
 * take the solid's height and paint its top.
 */
export function poolCentre(map: HeightQuery, x: number, y: number, angle: number): { x: number; y: number; z: number } {
  const z = map.heightAt(Math.floor(x), Math.floor(y));
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const wall = traceLine(map, x, y, z + 0.02, dx, dy, 0, POOL_ALONG + POOL_WALL, TILES_ONLY);
  const along = wall ? Math.max(0, Math.min(POOL_ALONG, wall.t - POOL_WALL)) : POOL_ALONG;
  return { x: x + dx * along, y: y + dy * along, z };
}

/** Spawn times of the wall marks still alive (kept under MAX_WALL_MARKS). */
function wallMarksAlive(fx: FxEnv): number[] {
  const list = fx.markTimes;
  while (list.length > 0 && fx.time - list[0]! > WALL_MARK_LIFE) list.shift();
  return list;
}

/** A bullet (or a knife) struck a wall face or the floor: shown when its tracer gets there (FxEnv.whenTracerArrives). */
export function onImpact(fx: FxEnv, e: SimEventMap["impact"]): void {
  fx.count("impact");
  fx.whenTracerArrives(e.soldierId, e.weapon, e.x, e.y, () => showImpact(fx, e));
}

function showImpact(fx: FxEnv, e: SimEventMap["impact"]): void {
  const team = fx.teamOf(e.soldierId);
  if (fx.hidden(team, e.x + e.nx * 0.1, e.y + e.ny * 0.1, e.z)) return;
  const pellet = e.weapon === "scattergun";
  if (e.nz > 0.5) floorImpact(fx, e, pellet);
  else wallImpact(fx, e, pellet);
}

function wallImpact(fx: FxEnv, e: SimEventMap["impact"], pellet: boolean): void {
  const { ctx, rng } = fx;
  const surf = e.surface;
  const x = e.x + e.nx * 0.02;
  const y = e.y + e.ny * 0.02;
  const k = pellet ? 0.5 : 1;
  // Sparks off stone and metal, flying out of the face.
  const sparks = fx.budget(ctx.glow, Math.round(SPARKS[surf] * k), TIER.Normal);
  for (let i = 0; i < sparks; i++) {
    const a = Math.atan2(e.ny, e.nx) + rng.range(-1.2, 1.2);
    const v = rng.range(1.5, 6.5);
    ctx.glow.spawn({ x, y, z: e.z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(-0.5, 2.5), life: rng.range(0.12, 0.38), size: rng.range(0.015, 0.028), color: scale(SPARK, rng.range(0.7, 1.3)), kind: GLOW_KIND.Spark, stretch: 0.045, drag: 2, gravity: 7, walls: true });
  }
  if (e.ricochet) {
    const a = Math.atan2(e.ny, e.nx) + rng.range(-1.3, 1.3);
    ctx.glow.spawn({ x, y, z: e.z, vx: Math.cos(a) * 16, vy: Math.sin(a) * 16, vz: rng.range(0, 2), life: 0.1, size: 0.03, color: scale(SPARK, 1.5), walls: true, kind: GLOW_KIND.Spark, stretch: 0.03 });
  }
  // A puff of dust off the face.
  const dust = DUST[surf];
  const puffs = fx.budget(ctx.lit, surf === "metal" ? 1 : pellet ? 1 : 3, TIER.Cosmetic);
  for (let i = 0; i < puffs; i++) {
    const v = rng.range(0.4, 1.4);
    ctx.lit.spawn({ x, y, z: e.z + rng.range(-0.05, 0.05), vx: e.nx * v + rng.range(-0.3, 0.3), vy: e.ny * v + rng.range(-0.3, 0.3), vz: rng.range(-0.1, 0.3), life: rng.range(0.6, 1.3), size: rng.range(0.05, 0.09), sizeEnd: rng.range(0.28, 0.5), color: dust, alpha: rng.range(0.3, 0.5), drag: 3, gravity: 0.3, walls: true, kind: LIT_KIND.Puff, fadeIn: 0.03 });
  }
  // Chips that fall and bounce (splinters off crates, sand out of sandbags).
  chips(fx, x, y, e.z, e.nx, e.ny, surf, Math.round(CHIP_COUNT[surf] * k));
  // The hole.
  const marks = wallMarksAlive(fx);
  if (marks.length < MAX_WALL_MARKS && fx.budget(ctx.lit, 1, TIER.Normal) > 0) {
    marks.push(fx.time);
    fx.stats.wallMarks = marks.length;
    // Upright on the face: its direction is the face normal (an oriented particle that never moves).
    // Kept below the top of the wall it is in (a low wall's hits are just under its top).
    const size = pellet ? 0.09 : 0.13;
    const top = ctx.sim.map.heightAt(Math.floor(e.x - e.nx * 0.05), Math.floor(e.y - e.ny * 0.05));
    ctx.lit.spawn({ x: e.x, y: e.y, z: Math.max(size, Math.min(e.z, top - size)), life: WALL_MARK_LIFE, size, color: CHIPS[surf], kind: LIT_KIND.WallMark, angle: Math.atan2(e.ny, e.nx), spin: 0, fadeIn: 1e-4, fadeOut: 4 });
  }
}

function chips(fx: FxEnv, x: number, y: number, z: number, nx: number, ny: number, surf: Surface, n: number): void {
  const { ctx, rng } = fx;
  const count = fx.budget(ctx.lit, n, TIER.Normal);
  const wood = surf === "wood";
  const soft = surf === "cloth" || surf === "sand" || surf === "earth";
  const floor = FLOOR_BOUNCE[ctx.sim.map.floorSurface(Math.floor(x + nx * 0.5), Math.floor(y + ny * 0.5))];
  for (let i = 0; i < count; i++) {
    const a = Math.atan2(ny, nx) + rng.range(-0.9, 0.9);
    const v = rng.range(1.2, 3.5);
    ctx.lit.spawn({
      x,
      y,
      z,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v,
      vz: rng.range(0.2, 2.2),
      life: soft ? rng.range(0.6, 1.2) : rng.range(3, 7),
      size: soft ? rng.range(0.012, 0.02) : rng.range(0.014, 0.026),
      color: scale(CHIPS[surf], rng.range(0.85, 1.1)),
      gravity: 9.8,
      kind: soft ? LIT_KIND.Chunk : LIT_KIND.Slab,
      stretch: wood ? rng.range(1.5, 2.8) : rng.range(0, 0.5),
      walls: true,
      restitution: floor.restitution + 0.1,
      friction: 0.6,
      slide: floor.slide,
      angle: rng.range(0, Math.PI * 2),
      spin: rng.range(-18, 18),
      fadeIn: 1e-4,
      fadeOut: 0.6,
    });
  }
}

function floorImpact(fx: FxEnv, e: SimEventMap["impact"], pellet: boolean): void {
  const { ctx, rng } = fx;
  const surf = e.surface;
  const shooter = ctx.sim.soldier(e.soldierId);
  const dir = shooter ? Math.atan2(e.y - shooter.y, e.x - shooter.x) : rng.range(0, Math.PI * 2);
  const soft = surf === "sand" || surf === "earth";
  // The ground it landed on: the floor, or the top of a low block it ran out over (e.z, nz 1).
  const z0 = e.z;
  if (soft) {
    // A spray of sand thrown up and forward.
    const n = fx.budget(ctx.lit, pellet ? 4 : 10, TIER.Normal);
    for (let i = 0; i < n; i++) {
      const a = dir + rng.range(-0.9, 0.9);
      const v = rng.range(0.4, 1.6);
      ctx.lit.spawn({ x: e.x, y: e.y, z: z0 + 0.02, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(1.2, 3.4), life: rng.range(0.5, 0.9), size: rng.range(0.012, 0.022), color: scale(DUST[surf], rng.range(0.9, 1.1)), gravity: 9.8, kind: LIT_KIND.Chunk, walls: true, restitution: 0.1, friction: 0.3 });
    }
  } else {
    const n = fx.budget(ctx.glow, surf === "stone" ? 3 : 0, TIER.Normal);
    for (let i = 0; i < n; i++) {
      const a = dir + rng.range(-1, 1);
      const v = rng.range(1.5, 4);
      ctx.glow.spawn({ x: e.x, y: e.y, z: z0 + 0.02, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.5, 2), life: rng.range(0.1, 0.25), size: 0.018, color: SPARK, kind: GLOW_KIND.Spark, stretch: 0.04, gravity: 7, walls: true });
    }
    chips(fx, e.x, e.y, z0 + 0.02, Math.cos(dir), Math.sin(dir), surf, pellet ? 1 : 2);
  }
  const puffs = fx.budget(ctx.lit, pellet ? 1 : 2, TIER.Cosmetic);
  for (let i = 0; i < puffs; i++) {
    ctx.lit.spawn({ x: e.x, y: e.y, z: z0 + 0.05, vx: rng.range(-0.3, 0.3) + Math.cos(dir) * 0.3, vy: rng.range(-0.3, 0.3) + Math.sin(dir) * 0.3, vz: rng.range(0.2, 0.5), life: rng.range(0.7, 1.2), size: 0.06, sizeEnd: rng.range(0.3, 0.45), color: DUST[surf], alpha: soft ? 0.4 : 0.3, drag: 2.5, walls: true, kind: LIT_KIND.Puff, fadeIn: 0.03 });
  }
  fx.decals.add({ x: e.x, y: e.y, z: ctx.sim.map.groundAt(e.x, e.y), radius: soft ? 0.05 : 0.03, rot: dir, kind: DECAL_KIND.BulletHole, color: soft ? scale(DUST[surf], 0.45) : HOLE, alpha: soft ? 0.55 : 0.85, seed: rng.next() });
}

/**
 * A body took a blow: blood mist and droplets (soldiers), straw and dust
 * (dummies), and the spray on the wall behind a soldier (effects-wall-blood),
 * when the tracer gets there.
 */
export function onHit(fx: FxEnv, e: SimEventMap["hit"]): void {
  fx.count("hit");
  // Where the body stood as the round went through it: the spray leaves its far side.
  const body = e.targetKind === "soldier" ? fx.ctx.sim.soldier(e.targetId) : null;
  const bx = body?.x;
  const by = body?.y;
  fx.whenTracerArrives(e.attackerId, e.source, e.x, e.y, () => {
    showHit(fx, e);
    wallSplash(fx, e, bx, by);
  });
}

function showHit(fx: FxEnv, e: SimEventMap["hit"]): void {
  const { ctx, rng } = fx;
  const team = e.targetKind === "soldier" ? fx.teamOf(e.targetId) : null;
  const hidden = fx.hiddenSoldier(team, e.x, e.y);
  const blast = e.source === "he";
  const k = Math.min(1.6, 0.5 + e.damage / 40) * (e.source === "scattergun" ? 0.45 : 1);
  if (hidden) return;
  if (e.targetKind === "dummy") {
    straw(fx, e.x, e.y, e.z * 0.9, e.angle, Math.round(8 * k));
    return;
  }
  // Mist: a quick red haze out of the far side.
  const mist = fx.budget(ctx.lit, Math.round(3 * k), TIER.Normal);
  for (let i = 0; i < mist; i++) {
    const a = e.angle + rng.range(-0.6, 0.6);
    const v = rng.range(0.6, 2.2);
    ctx.lit.spawn({ x: e.x, y: e.y, z: e.z * rng.range(0.75, 1), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(-0.1, 0.3), life: rng.range(0.3, 0.6), size: 0.06, sizeEnd: rng.range(0.25, 0.4), color: BLOOD, alpha: rng.range(0.35, 0.55), drag: 4, walls: true, kind: LIT_KIND.Puff, fadeIn: 0.02 });
  }
  // Droplets flung along the blow; they land as decals.
  const drops = fx.budget(ctx.lit, Math.round((blast ? 14 : 9) * k), TIER.Normal);
  for (let i = 0; i < drops; i++) {
    const a = e.angle + (blast ? rng.range(-Math.PI, Math.PI) : rng.range(-0.55, 0.55));
    const v = rng.range(1.2, 4.2);
    ctx.lit.spawn({ x: e.x, y: e.y, z: e.z * rng.range(0.7, 1), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(-0.5, 1.6), life: 3, size: rng.range(0.011, 0.022), color: BLOOD, gravity: 9.8, drag: 0.3, kind: LIT_KIND.Droplet, walls: true, stamp: true, fadeIn: 1e-4 });
  }
}

function straw(fx: FxEnv, x: number, y: number, z: number, angle: number, n: number): void {
  const { ctx, rng } = fx;
  const count = fx.budget(ctx.lit, n, TIER.Normal);
  for (let i = 0; i < count; i++) {
    const a = angle + rng.range(-1.1, 1.1);
    const v = rng.range(0.8, 3);
    ctx.lit.spawn({ x, y, z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.3, 2.2), life: rng.range(2.5, 5), size: rng.range(0.014, 0.022), color: scale(STRAW, rng.range(0.8, 1.1)), gravity: 7, drag: 1.2, kind: LIT_KIND.Slab, stretch: rng.range(2.5, 4.5), walls: true, restitution: 0.15, slide: 12, angle: rng.range(0, Math.PI * 2), spin: rng.range(-12, 12), fadeIn: 1e-4, fadeOut: 0.8 });
  }
  const puffs = fx.budget(ctx.lit, 2, TIER.Cosmetic);
  for (let i = 0; i < puffs; i++) {
    ctx.lit.spawn({ x, y, z, vx: Math.cos(angle) * 0.6 + rng.range(-0.3, 0.3), vy: Math.sin(angle) * 0.6 + rng.range(-0.3, 0.3), vz: rng.range(0, 0.3), life: rng.range(0.6, 1), size: 0.07, sizeEnd: 0.4, color: [0.78, 0.68, 0.48], alpha: 0.3, drag: 3, walls: true, kind: LIT_KIND.Puff, fadeIn: 0.03 });
  }
}

/** Droplets that landed become small splats on the floor (or on a crate top). */
export function landDroplets(fx: FxEnv, landed: readonly Landing[]): void {
  for (const l of landed) {
    fx.decals.add({ x: l.x, y: l.y, z: l.z, radius: l.size * fx.rng.range(2.5, 4.5), rot: fx.rng.range(0, Math.PI * 2), kind: DECAL_KIND.Blood, color: BLOOD_DECAL, alpha: 0.85, seed: fx.rng.next() });
  }
}

/** A death: a pool of blood spreading under the body (soldiers); a burst of straw (dummies). */
export function onDeath(fx: FxEnv, e: SimEventMap["death"]): void {
  fx.count("death");
  const { rng } = fx;
  if (e.victimKind === "dummy") {
    fx.whenTracerArrives(e.killerId, e.source, e.x, e.y, () => {
      if (!fx.hidden(null, e.x, e.y)) straw(fx, e.x, e.y, 0.9, e.angle, 22);
    });
    return;
  }
  // The body falls along the killing blow: the pool gathers under the chest, on the floor the body lies on
  // (hidden where the eye cannot see that floor).
  const { x, y, z } = poolCentre(fx.ctx.sim.map, e.x, e.y, e.angle);
  const seed = rng.next();
  const hidden = fx.hidden(fx.teamOf(e.victimId), x, y, z);
  const size = rng.range(0.85, 1.15);
  const rot = rng.range(0, Math.PI * 2);
  const delay = fx.tracerDelay(e.killerId, e.source, e.x, e.y);
  POOL_STEPS.forEach((t, i) => {
    const r = POOL_RADIUS * size * Math.sqrt((i + 1) / POOL_STEPS.length);
    fx.after(delay + t, () => fx.decals.add({ x, y, z, radius: r, rot, kind: DECAL_KIND.BloodPool, color: BLOOD_POOL, alpha: 0.32, seed }, hidden));
  });
}

/** A footstep: a footprint (sand, earth, faint on stone) and, when running on soft ground, a dust puff. */
export function onStep(fx: FxEnv, e: SimEventMap["step"]): void {
  fx.count("step");
  const { ctx, rng } = fx;
  const s = ctx.sim.soldier(e.soldierId);
  if (!s || fx.hidden(s.team, e.x, e.y, fx.ctx.sim.map.groundAt(e.x, e.y))) return;
  const speed = Math.hypot(s.vx, s.vy);
  const heading = speed > 0.2 ? Math.atan2(s.vy, s.vx) : s.aim;
  // Left foot to the left of the heading (y down: left is (sin, −cos)).
  const side = e.foot === 0 ? 1 : -1;
  const px = e.x + Math.sin(heading) * 0.1 * side;
  const py = e.y - Math.cos(heading) * 0.1 * side;
  const strength = PRINT_STRENGTH[e.surface];
  if (strength > 0 && ctx.sim.map.groundAt(px, py) === 0) fx.decals.addPrint(px, py, heading, strength, PRINT_COLOR, rng.next());
  if (!e.loud || (e.surface !== "sand" && e.surface !== "earth")) return;
  const n = fx.budget(ctx.lit, e.surface === "sand" ? 3 : 2, TIER.Cosmetic);
  for (let i = 0; i < n; i++) {
    const a = heading + Math.PI + rng.range(-1.2, 1.2);
    const v = rng.range(0.2, 0.7);
    ctx.lit.spawn({ x: px, y: py, z: 0.04, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.1, 0.35), life: rng.range(0.6, 1.1), size: 0.05, sizeEnd: rng.range(0.22, 0.34), color: DUST[e.surface], alpha: rng.range(0.22, 0.34), drag: 2.5, walls: true, kind: LIT_KIND.Puff, fadeIn: 0.04 });
  }
}
