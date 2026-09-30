/**
 * A toxic cloud as it is seen (the `gas` style, client/looks/area-looks.ts):
 * a low, sickly yellow-green haze of wisps (lit kind Gas: a flat, wispy body
 * whose fine lumps flow on the wind and turn — glsl/particles.ts), swirling
 * slowly round the cloud's heart and swaying on the wind, the lowest drawn
 * first; lit by the sun, the sky and every lamp, flashlight and fire as smoke
 * is; tendrils peeling off its edge and carried downwind. It swells, rolls on
 * the wind and thins out with the sim's cloud (its extent), and it is only
 * where the cloud floods: a wisp past a wall is drawn back in, and every
 * wisp's quad is cut at a wall (glsl/wall-cut.ts).
 */
import { hash2 } from "../../core/rng";
import { areaExtent, type AreaEntity } from "../../sim/areas/area";
import type { SmokeExtent } from "../../sim/smoke";
import { windAt, type WindNow } from "../../sim/weather";
import type { GasLook } from "../looks/area-looks";
import { LIT_KIND, type FrameParticle } from "../particles";
import { floodSoft } from "../smoke-flood";
import type { AreaEnv } from "./area-env";
import { budgeted, TIER } from "./effects-core";

const TAU = Math.PI * 2;
const ext: SmokeExtent = { radius: 0, density: 0 };
const wind: WindNow = { x: 0, y: 0, speed: 0, gust: 0 };
/** A wisp's heart sits where the cloud's look is at least this whole (clear of a wall's soft cut). */
const IN_FLOOD = 0.85;

interface Wisp {
  x: number;
  y: number;
  z: number;
  size: number;
  alpha: number;
  shade: number;
  seed: number;
}

const wisps: Wisp[] = [];
const order: number[] = [];
const q: FrameParticle & { color: [number, number, number] } = { x: 0, y: 0, z: 0, size: 0, color: [0, 0, 0], alpha: 0, kind: LIT_KIND.Gas, seed: 0 };

const lerp = (r: readonly [number, number], t: number): number => r[0] + (r[1] - r[0]) * t;

/** Move a wisp at (x, y) toward the cloud's heart (cx, cy) until it is well inside the flood. */
function inside(a: AreaEntity, w: Wisp): void {
  if (floodSoft(a.flood, w.x, w.y) >= IN_FLOOD) return;
  const dx = w.x - a.x;
  const dy = w.y - a.y;
  for (let t = 0.9; t > 0.05; t -= 0.1) {
    if (floodSoft(a.flood, a.x + dx * t, a.y + dy * t) < IN_FLOOD) continue;
    w.x = a.x + dx * t;
    w.y = a.y + dy * t;
    return;
  }
  w.x = a.x;
  w.y = a.y;
}

/** Its wisps this frame, lowest first. How many it drew. */
export function drawGas(env: AreaEnv, a: AreaEntity, L: GasLook): number {
  const { ctx, time } = env;
  areaExtent(a, ext);
  if (ext.radius <= 0.05 || ext.density <= 0.01) return 0;
  const R = ext.radius;
  const ground = ctx.sim.map.groundAt(a.originX, a.originY);
  windAt(ctx.sim.rules, time, wind);
  wisps.length = L.wisps;
  for (let i = 0; i < L.wisps; i++) {
    const w = (wisps[i] ??= { x: 0, y: 0, z: 0, size: 0, alpha: 0, shade: 0, seed: 0 });
    // Round the heart, turning slowly (each its own way), breathing, swaying on the wind.
    const ang = hash2(a.id, i, 1) * TAU + (hash2(a.id, i, 2) - 0.5) * 2 * L.swirl * a.age;
    const f = 0.72 * Math.sqrt(hash2(a.id, i, 3)) * (1 + 0.06 * Math.sin(a.age * 0.7 + hash2(a.id, i, 4) * TAU));
    const sway = Math.sin(time * 0.45 + hash2(a.id, i, 5) * TAU) * 0.12;
    w.x = a.x + Math.cos(ang) * f * R + wind.x * sway;
    w.y = a.y + Math.sin(ang) * f * R + wind.y * sway;
    inside(a, w);
    w.z = ground + lerp(L.z, hash2(a.id, i, 6));
    w.size = lerp(L.size, hash2(a.id, i, 7)) * R;
    w.alpha = L.alpha * ext.density * (0.6 + 0.4 * hash2(a.id, i, 8));
    w.shade = 0.82 + 0.3 * hash2(a.id, i, 9);
    w.seed = hash2(a.id, i, 10);
  }
  // Lowest first: the camera above sees the cloud's top over its depths.
  order.length = wisps.length;
  for (let i = 0; i < wisps.length; i++) {
    let j = i;
    while (j > 0 && wisps[order[j - 1]!]!.z > wisps[i]!.z) {
      order[j] = order[j - 1]!;
      j--;
    }
    order[j] = i;
  }
  for (const k of order) {
    const w = wisps[k]!;
    q.x = w.x;
    q.y = w.y;
    q.z = w.z;
    q.size = w.size;
    q.color[0] = L.color[0] * w.shade;
    q.color[1] = L.color[1] * w.shade;
    q.color[2] = L.color[2] * w.shade;
    q.alpha = w.alpha;
    q.seed = w.seed;
    ctx.lit.emit(q);
  }
  return wisps.length;
}

/** Tendrils peeling off its edge where it floods, carried downwind (pool particles). */
export function stepGas(env: AreaEnv, a: AreaEntity, L: GasLook, dt: number): void {
  const { ctx, rng } = env;
  areaExtent(a, ext);
  if (ext.radius < 1 || ext.density <= 0.2) return;
  const due = env.due(a.id);
  due[0] = (due[0] ?? 0) + L.tendrils * ext.density * dt;
  const n = budgeted(ctx.lit, Math.floor(due[0]), TIER.Cosmetic);
  due[0] -= Math.floor(due[0]);
  if (n <= 0) return;
  windAt(ctx.sim.rules, env.time, wind);
  const ground = ctx.sim.map.groundAt(a.originX, a.originY);
  for (let i = 0; i < n; i++) {
    const ang = rng.range(0, TAU);
    const r = ext.radius * rng.range(0.7, 0.95);
    const x = a.x + Math.cos(ang) * r;
    const y = a.y + Math.sin(ang) * r;
    if (floodSoft(a.flood, x, y) < IN_FLOOD) continue;
    const life = rng.range(2.2, 3.6);
    const c = rng.range(0.85, 1.1);
    ctx.lit.spawn({
      x,
      y,
      z: ground + rng.range(0.2, 0.9),
      vx: wind.x * 0.35 + Math.cos(ang) * 0.15,
      vy: wind.y * 0.35 + Math.sin(ang) * 0.15,
      vz: rng.range(-0.02, 0.06),
      life,
      size: rng.range(0.5, 0.8),
      sizeEnd: rng.range(1.1, 1.6),
      color: [L.color[0] * c, L.color[1] * c, L.color[2] * c],
      alpha: L.alpha * 0.45 * ext.density,
      drag: 0.5,
      kind: LIT_KIND.Gas,
      walls: true,
      restitution: 0,
      fadeIn: 0.6,
      fadeOut: life * 0.6,
    });
  }
}
