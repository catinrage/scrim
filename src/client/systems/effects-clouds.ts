/**
 * A smoke grenade's cloud as it is seen (effects track, PLAN §3 "Smoke"; the
 * smoke round's look, docs/tracks/smoke.md; out of effects-blasts.ts): a
 * thick lit cloud recomputed every frame from smokeExtent(), so it swells,
 * holds and thins exactly as the sim's line of sight and the fog of war do —
 * 28 seeded puffs turning slowly, drawn lowest first, shouldered out of the
 * holes bullets and blasts carved, and kept where the cloud floods (never
 * past a wall: a puff there is drawn back in, clear of the wall's soft cut,
 * so a cloud pressed against a wall stays dense at it); wisps curl off its
 * edge where it floods, the canister hisses at its heart for its first
 * seconds. A cloud a push carries along (sim/areas/push.ts: a gust of wind)
 * leans the way it goes: its top ahead of its foot, as far as it is fast.
 * A rocket's smoke (sim/projectiles/trail.ts) is the same cloud, small: as
 * many puffs as its area's look says (`cloud.puffs`), and no canister hissing.
 */
import { hash2 } from "../../core/rng";
import { floodsPoint, type Flood } from "../../sim/areas/flood";
import { smokeExtent, type SmokeExtent } from "../../sim/smoke";
import type { SmokeCloud } from "../../sim/state";
import { areaLookOf, cloudLookOf, GRENADE_CLOUD } from "../looks/area-looks";
import { LIT_KIND, type FrameParticle } from "../particles";
import { smokeDisc } from "../sight-carve";
import { floodSoft } from "../smoke-flood";
import { drift } from "./effects-blasts";
import { carveAside } from "./effects-carve";
import { TIER, type FxEnv } from "./effects-core";
import { SMOKE_GREY } from "./effects-palette";

/** Puffs drawn per smoke grenade's cloud each frame (a smaller cloud's look may say fewer: `cloud.puffs`). */
export const SMOKE_PUFFS = GRENADE_CLOUD.puffs;
/** Puff centres lie within this share of the cloud's radius; puff sizes are this share of it. */
const PUFF_REACH = 0.55;
const PUFF_SIZE = [0.4, 0.56] as const;
/** How far a smoke puff's billow shows, as a share of its size (glsl/particles.ts kind 7). */
export const PUFF_VISIBLE = 0.75;
/** A puff's opacity at full density (the shader thins the cloud's rim puffs, glsl/particles.ts). */
const PUFF_ALPHA = 1;
/** A cloud carried along leans the way it goes: its puffs lead by this many seconds of its speed per metre they stand over its middle (1 m). */
const CARRIED_LEAN = 0.4;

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
export function smokePuffs(id: number, age: number, e: SmokeExtent, out: SmokePuff[] = [], count = SMOKE_PUFFS): SmokePuff[] {
  const n = e.radius > 0 && e.density > 0 ? count : 0;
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

/** Is sight blocker `c` drawn as a cloud of smoke: its area's look is the `cloud` style (one made by hand, with no definition, is smoke). */
export function isSmoke(c: Readonly<SmokeCloud>): boolean {
  const def = (c as { readonly def?: string }).def;
  return def === undefined || areaLookOf(def).style === "cloud";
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
 * Every cloud this frame: its puffs (from smokeExtent; the canister at its
 * heart is the projectile renderer's: what a projectile leaves while its
 * area lives, client/renderers/projectile.ts). The puffs are the cloud's own
 * (CarvedSmoke: the shader cuts the holes bullets and blasts carved through
 * it), moved out of those holes and kept where the cloud floods, and drawn
 * lowest first (the camera looks down on the cloud's sunlit top).
 */
export function drawSmokes(fx: FxEnv): number {
  const { ctx } = fx;
  const map = ctx.sim.map;
  let drawn = 0;
  const q = puff;
  for (const c of ctx.sim.world.sightBlockers()) {
    // (What hides is not always smoke: a darkness is drawn as its own look says — render/dark.ts.)
    if (!isSmoke(c)) continue;
    smokeExtent(c, extent);
    // The cloud drifts downwind of its canister (sim/blast.ts smokeDrift, on the one wind), over the same ground.
    const ground = map.groundAt(c.x, c.y);
    if (extent.radius <= 0 || extent.density <= 0) continue;
    const carves = c.carves.length > 0 ? (smokeDisc(c)?.carves ?? []) : [];
    smokePuffs(c.id, c.age, extent, puffs, cloudLookOf(c).puffs);
    // What a push left it with (an area's velocity; none: a cloud made by hand, or one at rest).
    const lx = ((c as { vx?: number }).vx ?? 0) * CARRIED_LEAN;
    const ly = ((c as { vy?: number }).vy ?? 0) * CARRIED_LEAN;
    for (const k of lowestFirst(puffs, order)) {
      const p = puffs[k]!;
      carveAside(carves, c.x + p.dx + lx * (p.z - 1), c.y + p.dy + ly * (p.z - 1), p.size, q);
      // A puff where the cloud does not flood (past a wall) is drawn back in toward its heart: smoke presses on a wall.
      if (c.flood) intoFlood(c.flood, c.x, c.y, q);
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

/** A puff's heart sits where the cloud's look is at least this whole (client/smoke-flood.ts): clear of a wall's soft cut. */
const PUFF_IN_FLOOD = 0.9;

/**
 * Move `q` (a puff's centre) toward (cx, cy) until its heart is well inside
 * the tiles the flood fills — past a wall's soft cut, so a cloud pressed
 * against a wall stays dense there (the heart always is inside).
 */
function intoFlood(f: Readonly<Flood>, cx: number, cy: number, q: { x: number; y: number }): void {
  if (floodSoft(f, q.x, q.y) >= PUFF_IN_FLOOD) return;
  const dx = q.x - cx;
  const dy = q.y - cy;
  for (let t = 0.9; t > 0.05; t -= 0.1) {
    if (floodSoft(f, cx + dx * t, cy + dy * t) < PUFF_IN_FLOOD) continue;
    q.x = cx + dx * t;
    q.y = cy + dy * t;
    return;
  }
  q.x = cx;
  q.y = cy;
}

/** Smoke that is alive: the canister hissing out its first seconds, wisps curling off the edge. */
export function smokeWisps(fx: FxEnv, dt: number): void {
  const { ctx, rng } = fx;
  const map = ctx.sim.map;
  for (const c of ctx.sim.world.sightBlockers() as readonly SmokeCloud[]) {
    if (!isSmoke(c)) continue;
    smokeExtent(c, extent);
    const ground = map.groundAt(c.x, c.y);
    if (c.age < 4 && cloudLookOf(c).canister && rng.chance(dt * 14) && fx.budget(ctx.lit, 1, TIER.Cosmetic) > 0) {
      const a = rng.range(0, Math.PI * 2);
      ctx.lit.spawn({ x: c.originX ?? c.x, y: c.originY ?? c.y, z: ground + 0.1, vx: Math.cos(a) * rng.range(0.3, 0.9), vy: Math.sin(a) * rng.range(0.3, 0.9), vz: rng.range(0.6, 1.4), life: rng.range(1.2, 1.8), size: 0.12, sizeEnd: rng.range(0.7, 1.0), color: SMOKE_GREY, alpha: 0.5, drag: 1.2, kind: LIT_KIND.Smoke, fadeIn: 0.05 });
    }
    if (extent.density < 0.2 || extent.radius < 1 || !rng.chance(dt * 5) || fx.budget(ctx.lit, 1, TIER.Cosmetic) === 0) continue;
    const a = rng.range(0, Math.PI * 2);
    const r = extent.radius * rng.range(0.78, 1.0);
    // Off its edge where it floods: never out of a wall's face.
    if (!floodsPoint(c.flood, c.x + Math.cos(a) * r, c.y + Math.sin(a) * r)) continue;
    const v = rng.range(0.12, 0.3);
    const D = drift(ctx);
    ctx.lit.spawn({ x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r, z: ground + rng.range(0.3, 1.6), vx: Math.cos(a) * v + D.x, vy: Math.sin(a) * v + D.y, vz: rng.range(0, 0.12), life: rng.range(2, 3.5), size: rng.range(0.5, 0.7), sizeEnd: rng.range(0.9, 1.3), color: SMOKE_GREY, alpha: 0.2 * extent.density, drag: 0.6, kind: LIT_KIND.CarvedSmoke, fadeIn: 0.5, fadeOut: 1.4 });
  }
}
