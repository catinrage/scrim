/**
 * Grenades going off (effects track, PLAN §3 "HE grenade", "Flashbang",
 * "Smoke"):
 *  - HE: a white-hot core and licks of flame, lit smoke rising, a shockwave
 *    ring warping the screen, a ground dust ring racing out, debris that
 *    bounces, embers, a scorch mark, a big shadowed light, heat haze, and a
 *    heavy shake for the local player;
 *  - flashbang: a white light and a pop of sparks and smoke; the whiteout is
 *    effects-post's (it follows the sim's blindness), this freezes the
 *    afterimage;
 *  - smoke: a thick lit cloud recomputed every frame from smokeExtent(), so
 *    it swells, holds and thins exactly as the sim's line of sight and the fog
 *    of war do; wisps at its edge, the canister hissing at its heart.
 * Explosion light, the ring and the shake are never hidden; the particles of
 * an enemy's blast the eye cannot see are.
 */
import { hash2 } from "../../core/rng";
import type { SimEventMap } from "../../sim/events";
import { smokeExtent, type SmokeExtent } from "../../sim/smoke";
import type { SmokeCloud } from "../../sim/state";
import { DECAL_KIND } from "../../render/decals";
import type { DrawLists } from "../frame-builder";
import { GLOW_KIND, LIT_KIND } from "../particles";
import { PRIORITY, TIER, type FxEnv } from "./effects-core";
import { drawGrenade } from "./effects-grenades";
import { CHIPS, DUST, SCORCH, SMOKE_GREY, scale } from "./effects-palette";

/** Puffs drawn per smoke cloud each frame. */
export const SMOKE_PUFFS = 28;
/** Puff centres lie within this share of the cloud's radius; puff sizes are this share of it. */
const PUFF_REACH = 0.55;
const PUFF_SIZE = [0.4, 0.56] as const;
/** How far a smoke puff's billow shows, as a share of its size (glsl/particles.ts kind 7). */
export const PUFF_VISIBLE = 0.75;
/** A puff's opacity at full density. */
const PUFF_ALPHA = 0.72;
/** Light drift of wisps and blast smoke (m/s): the mean wind. */
const DRIFT = { x: 0.24, y: 0.1 } as const;

const HE_LIGHT = [10, 4.4, 1.2] as const;
const FLASH_LIGHT = [34, 34, 38] as const;

/** One puff of a cloud this frame: offset from the centre (m), height, size, opacity, shade. */
export interface SmokePuff {
  dx: number;
  dy: number;
  z: number;
  size: number;
  alpha: number;
  shade: number;
}

/**
 * The puffs of cloud `id` at `age` s with extent `e` (sim/smoke.ts): seeded
 * by the cloud, turning slowly, spread and sized by the current radius so the
 * cloud's edge is where the sim says it is.
 */
export function smokePuffs(id: number, age: number, e: SmokeExtent, out: SmokePuff[] = []): SmokePuff[] {
  out.length = 0;
  if (e.radius <= 0 || e.density <= 0) return out;
  const R = e.radius;
  for (let i = 0; i < SMOKE_PUFFS; i++) {
    const h = (k: number) => hash2(id, i, k);
    const a = h(0) * Math.PI * 2 + (h(4) - 0.5) * 0.16 * age;
    const f = PUFF_REACH * Math.sqrt(h(1)) * (1 + 0.04 * Math.sin(age * 0.7 + h(5) * 6.28));
    const size = (PUFF_SIZE[0] + (PUFF_SIZE[1] - PUFF_SIZE[0]) * h(3)) * R + 0.12 * Math.min(1, R);
    out.push({ dx: Math.cos(a) * f * R, dy: Math.sin(a) * f * R, z: 0.3 + 1.7 * h(2), size, alpha: PUFF_ALPHA * e.density, shade: 0.88 + 0.24 * h(6) });
  }
  return out;
}

/** How far from the centre the cloud's puffs visibly reach (m). */
export function smokeReach(puffs: readonly SmokePuff[]): number {
  let r = 0;
  for (const p of puffs) r = Math.max(r, Math.hypot(p.dx, p.dy) + p.size * PUFF_VISIBLE);
  return r;
}

/** An HE blast. */
export function onExplode(fx: FxEnv, e: SimEventMap["explode"]): void {
  fx.count("explode");
  const { ctx, rng } = fx;
  const z = e.z;
  // Never hidden: the light, the ring, the haze, the shake, the scorch.
  fx.lights.add({ x: e.x, y: e.y, z: z + 1.3, color: HE_LIGHT, radius: 14, shadows: true, priority: PRIORITY.explosion, life: 0.4, hold: 0.06 });
  fx.lights.add({ x: e.x, y: e.y, z: z + 0.8, color: [2.4, 0.95, 0.24], radius: 5.5, shadows: true, priority: PRIORITY.explosion - 1, life: 1.3, hold: 0.15 });
  fx.shocks.ring(e.x, e.y, 11, 0.55, 0.6);
  fx.shocks.haze(e.x, e.y, 2.6, 1, 3.4);
  fx.decals.add({ x: e.x, y: e.y, radius: 1.5, rot: rng.range(0, Math.PI * 2), kind: DECAL_KIND.Scorch, color: SCORCH, alpha: 0.92, seed: rng.next() });
  const me = ctx.sim.soldier(ctx.localId);
  const cam = ctx.camera;
  const d = me ? Math.hypot(me.x - e.x, me.y - e.y) : Math.hypot(cam.x - e.x, cam.y - e.y);
  const near = Math.max(0, 1 - d / 18);
  cam.shake(0.25 + 0.75 * near);
  if (me && d > 0.1) cam.kick(((me.x - e.x) / d) * 0.35 * near, ((me.y - e.y) / d) * 0.35 * near);
  if (near > 0) fx.screenFlashes.push({ color: [1, 0.72, 0.4], amount: 0.3 * near * near, age: 0, life: 0.18 });
  if (fx.hidden(ctx.sim.soldier(e.ownerId)?.team ?? null, e.x, e.y)) return;
  fireball(fx, e.x, e.y, z);
  groundRing(fx, e.x, e.y, z);
  // Debris: stones and clods thrown high, bouncing off walls; embers raining.
  const surf = ctx.sim.map.floorSurface(Math.floor(e.x), Math.floor(e.y));
  const debris = fx.budget(ctx.lit, 16, TIER.Vital);
  for (let i = 0; i < debris; i++) {
    const a = rng.range(0, Math.PI * 2);
    const v = rng.range(2.5, 9);
    ctx.lit.spawn({ x: e.x, y: e.y, z: z + 0.1, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(2.5, 8), life: rng.range(5, 9), size: rng.range(0.022, 0.05), color: scale(CHIPS[surf], rng.range(0.55, 0.9)), gravity: 9.8, drag: 0.2, kind: rng.chance(0.5) ? LIT_KIND.Slab : LIT_KIND.Brick, stretch: rng.range(0, 0.6), walls: true, restitution: 0.3, friction: 0.55, slide: 8, angle: a, spin: rng.range(-14, 14), fadeIn: 1e-4, fadeOut: 1 });
  }
  const embers = fx.budget(ctx.glow, 44, TIER.Vital);
  for (let i = 0; i < embers; i++) {
    const a = rng.range(0, Math.PI * 2);
    const v = rng.range(3, 13);
    ctx.glow.spawn({ x: e.x, y: e.y, z: z + 0.3, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(1, 7), life: rng.range(0.5, 1.6), size: rng.range(0.018, 0.035), color: scale([4.2, 1.7, 0.45], rng.range(0.6, 1.3)), kind: GLOW_KIND.Spark, stretch: 0.035, gravity: 9.8, drag: 0.9, walls: true, restitution: 0.3 });
  }
}

function fireball(fx: FxEnv, x: number, y: number, z: number): void {
  const { ctx, rng } = fx;
  const glow = ctx.glow;
  glow.spawn({ x, y, z: z + 0.6, life: 0.12, size: 0.9, sizeEnd: 1.9, color: [6, 4, 2.2], kind: GLOW_KIND.Glow, fadeIn: 1e-4, fadeOut: 0.1 });
  glow.spawn({ x, y, z: z + 0.05, life: 0.28, size: 0.6, sizeEnd: 5.5, color: [0.55, 0.32, 0.14], kind: GLOW_KIND.Ring, fadeIn: 1e-4 });
  const flames = fx.budget(glow, 9, TIER.Vital);
  for (let i = 0; i < flames; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(0.2, 0.9);
    const v = rng.range(0.6, 2.6);
    glow.spawn({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, z: z + rng.range(0.2, 0.9), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.8, 3), life: rng.range(0.3, 0.65), size: rng.range(0.45, 0.8), sizeEnd: rng.range(1.1, 1.8), color: scale([0.95, 0.36, 0.08], rng.range(0.7, 1.2)), kind: GLOW_KIND.Flame, drag: 3, fadeIn: 0.02 });
  }
  // Smoke boiling up out of the fire, lit by it at first, then by the sun.
  const smoke = fx.budget(ctx.lit, 20, TIER.Vital);
  for (let i = 0; i < smoke; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(0, 1.1);
    const v = rng.range(0.3, 1.8);
    ctx.lit.spawn({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, z: z + rng.range(0.4, 1.6), vx: Math.cos(a) * v + DRIFT.x, vy: Math.sin(a) * v + DRIFT.y, vz: rng.range(0.5, 1.7), life: rng.range(2.6, 4.6), size: rng.range(0.5, 0.8), sizeEnd: rng.range(1.6, 2.4), color: scale([0.075, 0.072, 0.07], rng.range(0.8, 1.25)), alpha: rng.range(0.6, 0.85), drag: 1.1, kind: LIT_KIND.Smoke, fadeIn: 0.12, fadeOut: 1.8 });
  }
}

/** Dust thrown out along the ground in a ring. */
function groundRing(fx: FxEnv, x: number, y: number, z: number): void {
  const { ctx, rng } = fx;
  const surf = ctx.sim.map.floorSurface(Math.floor(x), Math.floor(y));
  const n = fx.budget(ctx.lit, 30, TIER.Vital);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rng.range(-0.08, 0.08);
    const v = rng.range(7, 12);
    ctx.lit.spawn({ x: x + Math.cos(a) * 0.3, y: y + Math.sin(a) * 0.3, z: z + rng.range(0.1, 0.35), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0, 0.4), life: rng.range(1.3, 2.2), size: rng.range(0.3, 0.45), sizeEnd: rng.range(1.0, 1.5), color: scale(DUST[surf], rng.range(0.85, 1.05)), alpha: rng.range(0.4, 0.6), drag: 3.4, kind: LIT_KIND.Puff, fadeIn: 0.02, fadeOut: 1 });
  }
}

/** A flashbang pops: a white light, a burst of sparks and a puff of white smoke. */
export function onFlash(fx: FxEnv, e: SimEventMap["flash"]): void {
  fx.count("flash");
  const { ctx, rng } = fx;
  fx.lights.add({ x: e.x, y: e.y, z: e.z + 1, color: FLASH_LIGHT, radius: 14, shadows: true, priority: PRIORITY.flash, life: 0.32, hold: 0.25 });
  const me = ctx.sim.soldier(ctx.localId);
  const d = me ? Math.hypot(me.x - e.x, me.y - e.y) : 99;
  if (d < 14) fx.screenFlashes.push({ color: [1, 1, 1.05], amount: 0.25 * (1 - d / 14), age: 0, life: 0.12 });
  ctx.camera.shake(0.12 * Math.max(0, 1 - d / 14));
  if (fx.hidden(ctx.sim.soldier(e.ownerId)?.team ?? null, e.x, e.y)) return;
  ctx.glow.spawn({ x: e.x, y: e.y, z: e.z + 0.2, life: 0.14, size: 1.2, sizeEnd: 2.2, color: [10, 10, 11], kind: GLOW_KIND.Glow, fadeIn: 1e-4, fadeOut: 0.1 });
  const sparks = fx.budget(ctx.glow, 26, TIER.Normal);
  for (let i = 0; i < sparks; i++) {
    const a = rng.range(0, Math.PI * 2);
    const v = rng.range(2, 8);
    ctx.glow.spawn({ x: e.x, y: e.y, z: e.z + 0.1, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.5, 4), life: rng.range(0.2, 0.5), size: 0.02, color: [4, 4, 4.4], kind: GLOW_KIND.Spark, stretch: 0.04, gravity: 8, bounce: true });
  }
  const puffs = fx.budget(ctx.lit, 7, TIER.Normal);
  for (let i = 0; i < puffs; i++) {
    const a = rng.range(0, Math.PI * 2);
    ctx.lit.spawn({ x: e.x, y: e.y, z: e.z + 0.2, vx: Math.cos(a) * 0.7 + DRIFT.x, vy: Math.sin(a) * 0.7 + DRIFT.y, vz: rng.range(0.2, 0.7), life: rng.range(1.6, 2.6), size: 0.25, sizeEnd: rng.range(0.8, 1.2), color: [0.86, 0.86, 0.86], alpha: 0.4, drag: 1.4, kind: LIT_KIND.Smoke, fadeIn: 0.05 });
  }
}

/** The local player was flashed: freeze this frame as the afterimage the whiteout fades through. */
export function onBlind(fx: FxEnv, e: SimEventMap["blind"]): void {
  if (e.soldierId === fx.ctx.localId && e.amount > 0.1) fx.captureAfterimage = true;
}

/** A smoke grenade started its cloud: remember which way the canister lay. */
export function onSmoke(fx: FxEnv, e: SimEventMap["smoke"]): void {
  fx.count("smoke");
  fx.canisters.set(e.smokeId, fx.headings.get(e.grenadeId) ?? 0);
}

const extent: SmokeExtent = { radius: 0, density: 0 };
const puffs: SmokePuff[] = [];

/** Every cloud this frame: its puffs (from smokeExtent) and the canister at its heart. */
export function drawSmokes(fx: FxEnv, out: DrawLists): number {
  const { ctx } = fx;
  const map = ctx.sim.map;
  let drawn = 0;
  for (const c of ctx.sim.state.smokes) {
    smokeExtent(c, extent);
    const ground = map.groundAt(c.x, c.y);
    drawGrenade(out, "smoke", c.x, c.y, ground, fx.canisters.get(c.id) ?? 0, 0, 1, ground);
    for (const p of smokePuffs(c.id, c.age, extent, puffs)) {
      ctx.lit.emit({ x: c.x + p.dx, y: c.y + p.dy, z: ground + p.z, size: p.size, color: scale(SMOKE_GREY, p.shade), alpha: p.alpha, kind: LIT_KIND.Smoke, seed: (c.id * 7 + drawn) % 97 / 97 });
      drawn++;
    }
  }
  return drawn;
}

/** Smoke that is alive: the canister hissing out its first seconds, wisps curling off the edge. */
export function smokeWisps(fx: FxEnv, dt: number): void {
  const { ctx, rng } = fx;
  const map = ctx.sim.map;
  for (const c of ctx.sim.state.smokes as readonly SmokeCloud[]) {
    smokeExtent(c, extent);
    const ground = map.groundAt(c.x, c.y);
    if (c.age < 4 && rng.chance(dt * 14) && fx.budget(ctx.lit, 1, TIER.Cosmetic) > 0) {
      const a = rng.range(0, Math.PI * 2);
      ctx.lit.spawn({ x: c.x, y: c.y, z: ground + 0.1, vx: Math.cos(a) * rng.range(0.3, 0.9), vy: Math.sin(a) * rng.range(0.3, 0.9), vz: rng.range(0.6, 1.4), life: rng.range(1.2, 1.8), size: 0.12, sizeEnd: rng.range(0.7, 1.0), color: SMOKE_GREY, alpha: 0.5, drag: 1.2, kind: LIT_KIND.Smoke, fadeIn: 0.05 });
    }
    if (extent.density < 0.2 || extent.radius < 1 || !rng.chance(dt * 5) || fx.budget(ctx.lit, 1, TIER.Cosmetic) === 0) continue;
    const a = rng.range(0, Math.PI * 2);
    const r = extent.radius * rng.range(0.78, 1.0);
    const v = rng.range(0.12, 0.3);
    ctx.lit.spawn({ x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r, z: ground + rng.range(0.3, 1.6), vx: Math.cos(a) * v + DRIFT.x, vy: Math.sin(a) * v + DRIFT.y, vz: rng.range(0, 0.12), life: rng.range(2, 3.5), size: rng.range(0.5, 0.7), sizeEnd: rng.range(0.9, 1.3), color: SMOKE_GREY, alpha: 0.2 * extent.density, drag: 0.6, kind: LIT_KIND.Smoke, fadeIn: 0.5, fadeOut: 1.4 });
  }
}
