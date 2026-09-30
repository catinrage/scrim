/**
 * What the stock blast (effects-blasts.ts: an HE's fireball, smoke, ring,
 * debris and light, whatever went off) leaves out of the deployables' blasts,
 * read off the `explode` event alone (no item named: sim/projectiles/blast.ts
 * says which way a directional one faces and how far its fan reaches):
 *
 * - **a claymore's fan** (a tripwire): steel fragments fanning out of the box
 *   along its facing, as far as its reach, glancing off walls; dust jets
 *   kicked up along the fan; a scorch spread on the floor in front of it;
 * - **an air burst** (a bounding mine's, a metre up): a sphere of fragments
 *   raking the ground, and the dirt they kick up in a ring under it;
 * - **a big one** (radius from 6.5 m: an AT mine, a satchel): a column of
 *   smoke and dust thrown high, a wider ring of dust racing out, more and
 *   heavier debris, a wider scorch, a longer and stronger light and ring.
 * The light and the ring always show; the particles of an enemy's blast the
 * eye cannot see do not.
 */
import { DECAL_KIND } from "../../render/decals";
import type { SimEventMap } from "../../sim/events";
import { GLOW_KIND, LIT_KIND } from "../particles";
import { PRIORITY, TIER, type FxEnv } from "./effects-core";
import { CHIPS, DUST, SCORCH, scale } from "./effects-palette";

/** A blast this big (radius, m) or more is a big one. */
const BIG = 6.5;
/** Higher than this (m over its ground) it bursts in the air. */
const AIR = 0.5;

/** A blast of the deployables' sorts: its extra layers. True if it added any. */
export function deployableBlast(fx: FxEnv, e: SimEventMap["explode"]): boolean {
  const ground = fx.ctx.sim.map.groundAt(e.x, e.y);
  const fan = e.dirX !== undefined && e.dirY !== undefined;
  const air = e.z - ground > AIR;
  const big = e.radius >= BIG;
  if (!fan && !air && !big) return false;
  if (big) bigLight(fx, e, ground);
  const hidden = fx.hidden(fx.sideOf(e.ownerId), e.x, e.y, e.z);
  if (hidden) return true;
  if (fan) claymore(fx, e, ground);
  if (air) airBurst(fx, e, ground);
  if (big) column(fx, e, ground);
  return true;
}

/** The fan of fragments out of a claymore's face, the dust jets along it, the scorch in front of it. */
function claymore(fx: FxEnv, e: SimEventMap["explode"], ground: number): void {
  const { ctx, rng } = fx;
  const dx = e.dirX!;
  const dy = e.dirY!;
  const facing = Math.atan2(dy, dx);
  const half = e.spread ?? 0.9;
  const reach = e.reach ?? 8;
  const n = fx.budget(ctx.glow, 70, TIER.Vital);
  for (let i = 0; i < n; i++) {
    const a = facing + rng.range(-half, half);
    const v = rng.range(28, 55);
    const life = (reach / v) * rng.range(0.6, 1.1);
    ctx.glow.spawn({ x: e.x + dx * 0.05, y: e.y + dy * 0.05, z: e.z + rng.range(-0.05, 0.25), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(-1, 2.5), life, size: rng.range(0.012, 0.02), color: scale([5, 3.2, 1.5], rng.range(0.6, 1.2)), kind: GLOW_KIND.Spark, stretch: 0.06, walls: true, restitution: 0.4, fadeIn: 1e-4 });
  }
  // The flash out of its face, and flame licking along the fan for a moment.
  ctx.glow.spawn({ x: e.x + dx * 0.3, y: e.y + dy * 0.3, z: e.z + 0.1, life: 0.09, size: 0.6, sizeEnd: 1.4, color: [4.5, 2.8, 1.3], kind: GLOW_KIND.Glow, fadeIn: 1e-4 });
  const flames = fx.budget(ctx.glow, 8, TIER.Normal);
  for (let i = 0; i < flames; i++) {
    const a = facing + rng.range(-half * 0.6, half * 0.6);
    const v = rng.range(4, 9);
    ctx.glow.spawn({ x: e.x + dx * 0.2, y: e.y + dy * 0.2, z: e.z + 0.1, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.2, 1), life: rng.range(0.12, 0.25), size: rng.range(0.25, 0.4), sizeEnd: rng.range(0.6, 0.9), color: [1.1, 0.45, 0.12], kind: GLOW_KIND.Flame, drag: 6, fadeIn: 0.01 });
  }
  const surf = ctx.sim.map.floorSurface(Math.floor(e.x + dx), Math.floor(e.y + dy));
  const dust = fx.budget(ctx.lit, 18, TIER.Normal);
  for (let i = 0; i < dust; i++) {
    const a = facing + rng.range(-half, half);
    const d = rng.range(0.4, reach * 0.7);
    const v = rng.range(1.5, 4);
    ctx.lit.spawn({ x: e.x + Math.cos(a) * d, y: e.y + Math.sin(a) * d, z: ground + 0.05, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.4, 1.6), life: rng.range(1.2, 2.4), size: rng.range(0.15, 0.3), sizeEnd: rng.range(0.6, 1.1), color: scale(DUST[surf], rng.range(0.7, 0.95)), alpha: 0.5, drag: 2.2, kind: LIT_KIND.Dust, walls: true, fadeIn: 0.04, fadeOut: 1.2 });
  }
  fx.decals.add({ x: e.x + dx * 1.2, y: e.y + dy * 1.2, z: ground, radius: 1.3, rot: facing, kind: DECAL_KIND.Scorch, color: SCORCH, alpha: 0.7, seed: rng.next() });
}

/** Fragments of a burst in the air raking the ground round it, and the dirt they kick up under it. */
function airBurst(fx: FxEnv, e: SimEventMap["explode"], ground: number): void {
  const { ctx, rng } = fx;
  const n = fx.budget(ctx.glow, 60, TIER.Vital);
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, Math.PI * 2);
    const v = rng.range(18, 40);
    const down = rng.range(-0.8, 0.25);
    ctx.glow.spawn({ x: e.x, y: e.y, z: e.z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: down * v, life: rng.range(0.1, 0.28), size: rng.range(0.011, 0.018), color: scale([5, 3.3, 1.6], rng.range(0.6, 1.2)), kind: GLOW_KIND.Spark, stretch: 0.05, walls: true, restitution: 0.3, fadeIn: 1e-4 });
  }
  const surf = ctx.sim.map.floorSurface(Math.floor(e.x), Math.floor(e.y));
  const kicks = fx.budget(ctx.lit, 22, TIER.Normal);
  for (let i = 0; i < kicks; i++) {
    const a = rng.range(0, Math.PI * 2);
    const d = rng.range(0.6, 3.2);
    ctx.lit.spawn({ x: e.x + Math.cos(a) * d, y: e.y + Math.sin(a) * d, z: ground + 0.04, vx: Math.cos(a) * 1.2, vy: Math.sin(a) * 1.2, vz: rng.range(0.6, 1.8), life: rng.range(0.6, 1.2), size: rng.range(0.05, 0.1), sizeEnd: rng.range(0.2, 0.35), color: scale(DUST[surf], rng.range(0.7, 1)), alpha: 0.6, drag: 2.5, kind: LIT_KIND.Dust, fadeIn: 0.02, fadeOut: 0.7 });
  }
}

/** A big one's light: stronger, wider and longer than an HE's. */
function bigLight(fx: FxEnv, e: SimEventMap["explode"], ground: number): void {
  const z = Math.max(e.z, ground);
  fx.lights.add({ x: e.x, y: e.y, z: z + 2, color: [3.2, 1.3, 0.36], radius: 20, shadows: true, priority: PRIORITY.explosion, life: 0.7, hold: 0.08 });
  fx.shocks.ring(e.x, e.y, 18, 0.7, 0.8);
  fx.ctx.camera.shake(0.4);
}

/** A big one's column of smoke and dust, its wider dust ring, its heavier debris and wider scorch. */
function column(fx: FxEnv, e: SimEventMap["explode"], ground: number): void {
  const { ctx, rng } = fx;
  const surf = ctx.sim.map.floorSurface(Math.floor(e.x), Math.floor(e.y));
  const smoke = fx.budget(ctx.lit, 18, TIER.Vital);
  for (let i = 0; i < smoke; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(0, 0.8);
    ctx.lit.spawn({ x: e.x + Math.cos(a) * r, y: e.y + Math.sin(a) * r, z: ground + rng.range(0.3, 1.2), vx: Math.cos(a) * rng.range(0.2, 1), vy: Math.sin(a) * rng.range(0.2, 1), vz: rng.range(3, 7.5), life: rng.range(3.5, 6.5), size: rng.range(0.6, 0.95), sizeEnd: rng.range(2.2, 3.4), color: scale([0.11, 0.095, 0.08], rng.range(0.8, 1.3)), alpha: rng.range(0.7, 0.9), drag: 1.4, kind: LIT_KIND.Smoke, walls: true, restitution: 0, fadeIn: 0.1, fadeOut: 2.6 });
  }
  const ring = fx.budget(ctx.lit, 36, TIER.Normal);
  for (let i = 0; i < ring; i++) {
    const a = (i / Math.max(1, ring)) * Math.PI * 2 + rng.range(-0.08, 0.08);
    const v = rng.range(6, 12);
    ctx.lit.spawn({ x: e.x + Math.cos(a) * 0.8, y: e.y + Math.sin(a) * 0.8, z: ground + 0.1, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.1, 0.6), life: rng.range(1.2, 2.2), size: rng.range(0.3, 0.5), sizeEnd: rng.range(1.2, 1.8), color: scale(DUST[surf], rng.range(0.7, 0.95)), alpha: 0.55, drag: 2.6, kind: LIT_KIND.Dust, walls: true, fadeIn: 0.02, fadeOut: 1.4 });
  }
  const debris = fx.budget(ctx.lit, 26, TIER.Vital);
  for (let i = 0; i < debris; i++) {
    const a = rng.range(0, Math.PI * 2);
    const v = rng.range(4, 12);
    ctx.lit.spawn({ x: e.x, y: e.y, z: ground + 0.15, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(4, 11), life: rng.range(5, 9), size: rng.range(0.035, 0.08), color: scale(CHIPS[surf], rng.range(0.4, 0.75)), gravity: 9.8, drag: 0.15, kind: rng.chance(0.5) ? LIT_KIND.Slab : LIT_KIND.Brick, stretch: rng.range(0, 0.6), walls: true, restitution: 0.3, friction: 0.55, slide: 8, angle: a, spin: rng.range(-12, 12), fadeIn: 1e-4, fadeOut: 1 });
  }
  fx.decals.add({ x: e.x, y: e.y, z: ground, radius: 2.7, rot: rng.range(0, Math.PI * 2), kind: DECAL_KIND.Scorch, color: SCORCH, alpha: 0.85, seed: rng.next() });
}
