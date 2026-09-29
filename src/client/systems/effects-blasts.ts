/**
 * Grenades going off (effects track, PLAN §3 "HE grenade", "Flashbang",
 * "Smoke"):
 *  - HE: a white-hot core and licks of flame, lit smoke rising, a shockwave
 *    ring warping the screen, a ground dust ring racing out, debris that
 *    bounces, embers, a scorch mark, a big shadowed light, heat haze, a few
 *    burning bits that land round it and burn a while (each a small shadowed
 *    light), and a heavy shake for the local player;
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
import { windAt, type WindNow } from "../../sim/weather";
import { DECAL_KIND } from "../../render/decals";
import type { DrawLists } from "../frame-builder";
import type { ClientContext } from "../system";
import { GLOW_KIND, LIT_KIND, type FrameParticle } from "../particles";
import { PRIORITY, TIER, type FxEnv } from "./effects-core";
import { smokeDisc } from "../sight-carve";
import { carveAside } from "./effects-carve";
import { flashGlint } from "./effects-flashed";
import { pushParticles } from "./effects-push";
import { drawGrenade } from "./effects-grenades";
import { CLOUD_CANISTER } from "../looks";
import { CHIPS, DUST, SCORCH, SMOKE_GREY, scale } from "./effects-palette";
import { sootStamps } from "./effects-wall-marks";
import { sootMarks } from "../face-marks";

/** Puffs drawn per smoke cloud each frame. */
export const SMOKE_PUFFS = 28;
/** Puff centres lie within this share of the cloud's radius; puff sizes are this share of it. */
const PUFF_REACH = 0.55;
const PUFF_SIZE = [0.4, 0.56] as const;
/** How far a smoke puff's billow shows, as a share of its size (glsl/particles.ts kind 7). */
export const PUFF_VISIBLE = 0.75;
/** A puff's opacity at full density (the shader thins the cloud's rim puffs, glsl/particles.ts). */
const PUFF_ALPHA = 1;
/** Wisps and blast smoke drift at this share of the wind (sim/weather.ts windAt: 0.26 m/s in the default breeze). */
const DRIFT_SHARE = 0.13;
const gusting: WindNow = { x: 0, y: 0, speed: 0, gust: 0 };
const DRIFT = { x: 0, y: 0 };

/** The drift of wisps and blast smoke now (written into DRIFT): the one wind, as the sim's cloud drifts on it. */
function drift(ctx: ClientContext): typeof DRIFT {
  windAt(ctx.sim.rules, ctx.sim.state.time, gusting);
  DRIFT.x = gusting.x * DRIFT_SHARE;
  DRIFT.y = gusting.y * DRIFT_SHARE;
  return DRIFT;
}

/** The blast's flash light (HDR, × falloff) and the fire's lingering glow. */
const HE_LIGHT = [5.5, 1.9, 0.45] as const;
const FIRE_GLOW = [2.4, 0.75, 0.16] as const;
/** Burning debris (PLAN §3 lights): how many bits, how far they land (m), how long they burn (s), their light. */
const BURNING = { count: 3, reach: [1.4, 3.6], life: [2.6, 4.2], light: [1.5, 0.58, 0.15], radius: 3.2 } as const;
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
  const n = e.radius > 0 && e.density > 0 ? SMOKE_PUFFS : 0;
  const R = e.radius;
  // Reuses the puffs already in `out` (drawn every frame: no garbage).
  for (let i = 0; i < n; i++) {
    const a = hash2(id, i, 0) * Math.PI * 2 + (hash2(id, i, 4) - 0.5) * 0.16 * age;
    const f = PUFF_REACH * Math.sqrt(hash2(id, i, 1)) * (1 + 0.04 * Math.sin(age * 0.7 + hash2(id, i, 5) * 6.28));
    const p = out[i] ?? { dx: 0, dy: 0, z: 0, size: 0, alpha: 0, shade: 0 };
    p.dx = Math.cos(a) * f * R;
    p.dy = Math.sin(a) * f * R;
    p.z = 0.3 + 1.7 * hash2(id, i, 2);
    p.size = (PUFF_SIZE[0] + (PUFF_SIZE[1] - PUFF_SIZE[0]) * hash2(id, i, 3)) * R + 0.12 * Math.min(1, R);
    p.alpha = PUFF_ALPHA * e.density;
    p.shade = 0.88 + 0.24 * hash2(id, i, 6);
    out[i] = p;
  }
  out.length = n;
  return out;
}

/** How far from the centre the cloud's puffs visibly reach (m). */
export function smokeReach(puffs: readonly SmokePuff[]): number {
  let r = 0;
  for (const p of puffs) r = Math.max(r, Math.hypot(p.dx, p.dy) + p.size * PUFF_VISIBLE);
  return r;
}

/** A blast's pieces (counts before the budget thins them). */
const HE = { fire: 14, flames: 7, smoke: 22, ring: 48, debris: 18, embers: 44 } as const;

/** An HE blast. */
export function onExplode(fx: FxEnv, e: SimEventMap["explode"]): void {
  fx.count("explode");
  // Brass, magazines, chips, dust and smoke already lying or drifting round it are blown away first.
  pushParticles(fx, e);
  const { ctx, rng } = fx;
  const map = ctx.sim.map;
  const ground = map.groundAt(e.x, e.y);
  const z = Math.max(e.z, ground);
  // Never hidden: the light, the ring, the haze, the shake, the scorch.
  fx.lights.add({ x: e.x, y: e.y, z: z + 1.3, color: HE_LIGHT, radius: 14, shadows: true, priority: PRIORITY.explosion, life: 0.4, hold: 0.06 });
  fx.lights.add({ x: e.x, y: e.y, z: z + 0.8, color: FIRE_GLOW, radius: 6, shadows: true, priority: PRIORITY.explosion - 1, life: 1.4, hold: 0.2 });
  fx.shocks.ring(e.x, e.y, 11, 0.55, 0.6);
  fx.shocks.haze(e.x, e.y, 2.6, 1, 3.4);
  fx.decals.add({ x: e.x, y: e.y, z: ground, radius: 1.5, rot: rng.range(0, Math.PI * 2), kind: DECAL_KIND.Scorch, color: SCORCH, alpha: 0.92, seed: rng.next() });
  // And on the wall faces round it that it reaches: soot climbing them.
  for (const s of sootStamps(sootMarks(map, e.x, e.y, z), rng.next())) fx.decals.add(s);
  const me = ctx.sim.soldier(ctx.localId);
  const cam = ctx.camera;
  const d = me ? Math.hypot(me.x - e.x, me.y - e.y) : Math.hypot(cam.x - e.x, cam.y - e.y);
  const near = Math.max(0, 1 - d / 18);
  cam.shake(0.25 + 0.75 * near);
  if (me && d > 0.1) cam.kick(((me.x - e.x) / d) * 0.35 * near, ((me.y - e.y) / d) * 0.35 * near);
  if (near > 0) fx.screenFlashes.push({ color: [1, 0.72, 0.4], amount: 0.3 * near * near, age: 0, life: 0.18 });
  if (fx.hidden(ctx.sim.soldier(e.ownerId)?.team ?? null, e.x, e.y, e.z)) return;
  fireball(fx, e.x, e.y, z);
  blastSmoke(fx, e.x, e.y, z);
  groundRing(fx, e.x, e.y, z);
  burningDebris(fx, e.x, e.y, z);
  // Debris: stones and clods thrown high, bouncing off walls; embers raining.
  const surf = map.floorSurface(Math.floor(e.x), Math.floor(e.y));
  const debris = fx.budget(ctx.lit, HE.debris, TIER.Vital);
  for (let i = 0; i < debris; i++) {
    const a = rng.range(0, Math.PI * 2);
    const v = rng.range(2.5, 9);
    ctx.lit.spawn({ x: e.x, y: e.y, z: z + 0.1, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(2.5, 8), life: rng.range(5, 9), size: rng.range(0.028, 0.06), color: scale(CHIPS[surf], rng.range(0.45, 0.8)), gravity: 9.8, drag: 0.2, kind: rng.chance(0.5) ? LIT_KIND.Slab : LIT_KIND.Brick, stretch: rng.range(0, 0.6), walls: true, restitution: 0.3, friction: 0.55, slide: 8, angle: a, spin: rng.range(-14, 14), fadeIn: 1e-4, fadeOut: 1 });
  }
  const embers = fx.budget(ctx.glow, HE.embers, TIER.Vital);
  for (let i = 0; i < embers; i++) {
    const a = rng.range(0, Math.PI * 2);
    const v = rng.range(3, 13);
    ctx.glow.spawn({ x: e.x, y: e.y, z: z + 0.3, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(1, 7), life: rng.range(0.5, 1.6), size: rng.range(0.02, 0.038), color: scale([4.2, 1.7, 0.45], rng.range(0.6, 1.3)), kind: GLOW_KIND.Spark, stretch: 0.035, gravity: 9.8, drag: 0.9, walls: true, restitution: 0.3 });
  }
}

/**
 * The fireball: a white-hot flash at the heart, balls of flame drawn over the
 * scene that boil outward and up and cool from white through orange to a
 * sooty red as they die (lit kind Fire, so they hold their colour by day),
 * and glowing licks over them for the bloom (stronger at night).
 */
function fireball(fx: FxEnv, x: number, y: number, z: number): void {
  const { ctx, rng } = fx;
  const glow = ctx.glow;
  // The glow parts bloom at night; by day the lit fire carries the colour and the glow would wash it out.
  const night = 0.3 + 0.7 * fx.dark;
  glow.spawn({ x, y, z: z + 0.6, life: 0.08, size: 0.5, sizeEnd: 1.1, color: scale([3.5, 2.4, 1.2], night), kind: GLOW_KIND.Glow, fadeIn: 1e-4, fadeOut: 0.07 });
  glow.spawn({ x, y, z: z + 0.05, life: 0.22, size: 0.6, sizeEnd: 6, color: scale([0.32, 0.19, 0.08], night), kind: GLOW_KIND.Ring, fadeIn: 1e-4 });
  const fire = fx.budget(ctx.lit, HE.fire, TIER.Vital);
  for (let i = 0; i < fire; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(0, 0.45);
    const v = rng.range(1.5, 5.5);
    const life = rng.range(0.4, 0.85);
    const I = rng.range(2.3, 3.2);
    ctx.lit.spawn({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, z: z + rng.range(0.25, 0.9), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.6, 2.6), life, size: rng.range(0.35, 0.55), sizeEnd: rng.range(0.95, 1.45), color: [I, I * 0.5, I * 0.2], alpha: 1, drag: 4.5, kind: LIT_KIND.Fire, walls: true, restitution: 0.2, fadeIn: 0.012, fadeOut: life });
  }
  const flames = fx.budget(glow, HE.flames, TIER.Vital);
  for (let i = 0; i < flames; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(0.2, 0.8);
    const v = rng.range(0.6, 2.4);
    glow.spawn({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, z: z + rng.range(0.3, 1), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.8, 3), life: rng.range(0.3, 0.6), size: rng.range(0.45, 0.75), sizeEnd: rng.range(1.0, 1.6), color: scale([0.95, 0.36, 0.08], rng.range(0.7, 1.1) * night), kind: GLOW_KIND.Flame, drag: 3, fadeIn: 0.02 });
  }
}

/** Smoke boiling up out of the fire as it dies: lit by it at first (the lingering glow), then by the sun. */
/**
 * A few burning bits land round the blast (short of any wall) a moment after
 * it and burn a while: a small cooling flame, a shadowed light and sparks
 * rising off it.
 */
function burningDebris(fx: FxEnv, x: number, y: number, z: number): void {
  const { ctx, rng } = fx;
  const map = ctx.sim.map;
  for (let i = 0; i < BURNING.count; i++) {
    const a = rng.range(0, Math.PI * 2);
    let d = rng.range(BURNING.reach[0], BURNING.reach[1]);
    for (let s = 0.25; s <= d; s += 0.25) {
      if (map.isSolid(Math.floor(x + Math.cos(a) * s), Math.floor(y + Math.sin(a) * s))) {
        d = s - 0.35;
        break;
      }
    }
    if (d < 0.6) continue;
    const bx = x + Math.cos(a) * d;
    const by = y + Math.sin(a) * d;
    const life = rng.range(BURNING.life[0], BURNING.life[1]);
    fx.after(0.3 + d * 0.08, () => {
      const gz = Math.max(map.groundAt(bx, by), z - 0.5);
      fx.lights.add({ x: bx, y: by, z: gz + 0.3, color: BURNING.light, radius: BURNING.radius, shadows: true, priority: PRIORITY.explosion - 2, life, hold: 0.45 });
      ctx.lit.spawn({ x: bx, y: by, z: gz + 0.06, life, size: rng.range(0.1, 0.15), color: [1.5, 0.45, 0.1], kind: LIT_KIND.Fire, fadeIn: 0.05, fadeOut: life * 0.5 });
      const sparks = fx.budget(ctx.glow, 5, TIER.Cosmetic);
      for (let k = 0; k < sparks; k++) {
        ctx.glow.spawn({ x: bx, y: by, z: gz + 0.1, vx: rng.range(-0.3, 0.3), vy: rng.range(-0.3, 0.3), vz: rng.range(0.6, 1.6), life: rng.range(0.6, life * 0.6), size: 0.018, color: [3.2, 1.2, 0.3], kind: GLOW_KIND.Spark, stretch: 0.02, drag: 1.2 });
      }
    });
  }
}

function blastSmoke(fx: FxEnv, x: number, y: number, z: number): void {
  const { ctx, rng } = fx;
  const n = fx.budget(ctx.lit, HE.smoke, TIER.Vital);
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(0, 1.1);
    const v = rng.range(0.3, 1.8);
    const D = drift(ctx);
    ctx.lit.spawn({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, z: z + rng.range(0.4, 1.6), vx: Math.cos(a) * v + D.x, vy: Math.sin(a) * v + D.y, vz: rng.range(0.5, 1.7), life: rng.range(2.6, 4.6), size: rng.range(0.45, 0.75), sizeEnd: rng.range(1.6, 2.4), color: scale([0.075, 0.072, 0.07], rng.range(0.8, 1.25)), alpha: rng.range(0.6, 0.85), drag: 1.1, kind: LIT_KIND.Smoke, walls: true, restitution: 0, fadeIn: rng.range(0.15, 0.4), fadeOut: 1.8 });
  }
}

/** Dust thrown out along the ground in a ring, racing out and slowing (it stops at walls). */
function groundRing(fx: FxEnv, x: number, y: number, z: number): void {
  const { ctx, rng } = fx;
  const surf = ctx.sim.map.floorSurface(Math.floor(x), Math.floor(y));
  const n = fx.budget(ctx.lit, HE.ring, TIER.Vital);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rng.range(-0.08, 0.08);
    const v = rng.range(10, 16);
    ctx.lit.spawn({ x: x + Math.cos(a) * 0.4, y: y + Math.sin(a) * 0.4, z: z + rng.range(0.05, 0.25), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0, 0.3), life: rng.range(1.1, 1.8), size: rng.range(0.18, 0.3), sizeEnd: rng.range(0.6, 0.9), color: scale(DUST[surf], rng.range(1.0, 1.15)), alpha: rng.range(0.55, 0.75), drag: 3.6, kind: LIT_KIND.Puff, walls: true, restitution: 0, friction: 0.9, slide: 0.5, fadeIn: 0.02, fadeOut: 1 });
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
  if (fx.hidden(ctx.sim.soldier(e.ownerId)?.team ?? null, e.x, e.y, e.z)) return;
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
    const D = drift(ctx);
    ctx.lit.spawn({ x: e.x, y: e.y, z: e.z + 0.2, vx: Math.cos(a) * 0.7 + D.x, vy: Math.sin(a) * 0.7 + D.y, vz: rng.range(0.2, 0.7), life: rng.range(1.6, 2.6), size: 0.25, sizeEnd: rng.range(0.8, 1.2), color: [0.86, 0.86, 0.86], alpha: 0.4, drag: 1.4, kind: LIT_KIND.Smoke, walls: true, restitution: 0, fadeIn: 0.05 });
  }
}

/**
 * Someone was flashed. The local player: freeze this frame as the afterimage
 * the whiteout fades through. Anyone else: a glint at their eyes (effects-flashed).
 */
export function onBlind(fx: FxEnv, e: SimEventMap["blind"]): void {
  if (e.soldierId === fx.ctx.localId && e.amount > 0.1) fx.captureAfterimage = true;
  flashGlint(fx, e);
}

/** A smoke grenade started its cloud: remember which way the canister lay, and what it was. */
export function onSmoke(fx: FxEnv, e: SimEventMap["smoke"]): void {
  fx.count("smoke");
  fx.canisters.set(e.smokeId, { heading: fx.headings.get(e.grenadeId) ?? 0, item: e.item ?? CLOUD_CANISTER });
}

const extent: SmokeExtent = { radius: 0, density: 0 };
const puffs: SmokePuff[] = [];
/** The puffs' drawing order: lowest first, so the camera above sees the cloud's top over its depths. */
const order: number[] = [];

/** Fill `out` with the indices of `list`, lowest puff first (insertion sort: a few dozen, reused, no garbage). */
export function lowestFirst(list: readonly SmokePuff[], out: number[]): number[] {
  out.length = list.length;
  for (let i = 0; i < list.length; i++) {
    const z = list[i]!.z;
    let j = i;
    while (j > 0 && list[out[j - 1]!]!.z > z) {
      out[j] = out[j - 1]!;
      j--;
    }
    out[j] = i;
  }
  return out;
}
/** The per-frame particle a smoke puff is handed over in (emit copies it). */
const puff: FrameParticle & { color: [number, number, number] } = { x: 0, y: 0, z: 0, size: 0, color: [0, 0, 0], alpha: 0, kind: LIT_KIND.CarvedSmoke, seed: 0 };

/**
 * Every cloud this frame: its puffs (from smokeExtent) and the canister at
 * its heart. The puffs are the cloud's own (CarvedSmoke: the shader cuts the
 * holes bullets and blasts carved through it), moved out of those holes, and
 * drawn lowest first (the camera looks down on the cloud's sunlit top).
 */
export function drawSmokes(fx: FxEnv, out: DrawLists): number {
  const { ctx } = fx;
  const map = ctx.sim.map;
  let drawn = 0;
  const q = puff;
  for (const c of ctx.sim.state.smokes) {
    smokeExtent(c, extent);
    // The canister stays where it came to rest; the cloud drifts downwind of it (sim/blast.ts smokeDrift, on the one wind), over the same ground.
    const ground = map.groundAt(c.x, c.y);
    const can = fx.canisters.get(c.id);
    drawGrenade(out, can?.item ?? CLOUD_CANISTER, c.originX ?? c.x, c.originY ?? c.y, ground, can?.heading ?? 0, 0, 1, ground);
    if (extent.radius <= 0 || extent.density <= 0) continue;
    const carves = c.carves.length > 0 ? (smokeDisc(c)?.carves ?? []) : [];
    smokePuffs(c.id, c.age, extent, puffs);
    for (const k of lowestFirst(puffs, order)) {
      const p = puffs[k]!;
      carveAside(carves, c.x + p.dx, c.y + p.dy, p.size, q);
      q.z = ground + p.z;
      q.size = p.size;
      q.color[0] = SMOKE_GREY[0] * p.shade;
      q.color[1] = SMOKE_GREY[1] * p.shade;
      q.color[2] = SMOKE_GREY[2] * p.shade;
      q.alpha = p.alpha;
      q.seed = ((c.id * 7 + drawn) % 97) / 97;
      ctx.lit.emit(q);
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
      ctx.lit.spawn({ x: c.originX ?? c.x, y: c.originY ?? c.y, z: ground + 0.1, vx: Math.cos(a) * rng.range(0.3, 0.9), vy: Math.sin(a) * rng.range(0.3, 0.9), vz: rng.range(0.6, 1.4), life: rng.range(1.2, 1.8), size: 0.12, sizeEnd: rng.range(0.7, 1.0), color: SMOKE_GREY, alpha: 0.5, drag: 1.2, kind: LIT_KIND.Smoke, fadeIn: 0.05 });
    }
    if (extent.density < 0.2 || extent.radius < 1 || !rng.chance(dt * 5) || fx.budget(ctx.lit, 1, TIER.Cosmetic) === 0) continue;
    const a = rng.range(0, Math.PI * 2);
    const r = extent.radius * rng.range(0.78, 1.0);
    const v = rng.range(0.12, 0.3);
    const D = drift(ctx);
    ctx.lit.spawn({ x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r, z: ground + rng.range(0.3, 1.6), vx: Math.cos(a) * v + D.x, vy: Math.sin(a) * v + D.y, vz: rng.range(0, 0.12), life: rng.range(2, 3.5), size: rng.range(0.5, 0.7), sizeEnd: rng.range(0.9, 1.3), color: SMOKE_GREY, alpha: 0.2 * extent.density, drag: 0.6, kind: LIT_KIND.CarvedSmoke, fadeIn: 0.5, fadeOut: 1.4 });
  }
}
