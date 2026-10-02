/**
 * A flare burning on the ground as it is seen (the `flare` style,
 * client/looks/area-looks.ts): a hot red core — a white-pink heart, its rim
 * sputtering (lit kind Core: it keeps its red by day), in a red glow —
 * spitting sparks that arc and bounce, red smoke drifting off it on the wind
 * (area-plume.ts), and a bright red shadowed light that sputters with it;
 * dying down over its last seconds (the sim's extent: its density; its
 * strength). Never hidden by the fog of war (light never is).
 */
import { hash2 } from "../../core/rng";
import { areaExtent, type AreaEntity } from "../../sim/areas/area";
import type { SmokeExtent } from "../../sim/smoke";
import { windAt, type WindNow } from "../../sim/weather";
import type { DrawLists } from "../frame-builder";
import type { FlareLook } from "../looks/area-looks";
import { GLOW_KIND, LIT_KIND, type FrameParticle } from "../particles";
import type { AreaEnv } from "./area-env";
import { drawPlume, type PlumeExtras } from "./area-plume";
import { budgeted, TIER } from "./effects-core";
import type { Known } from "../../sim/known";

const TAU = Math.PI * 2;
const ext: SmokeExtent = { radius: 0, density: 0 };
const wind: WindNow = { x: 0, y: 0, speed: 0, gust: 0 };
const glow: FrameParticle & { color: [number, number, number] } = { x: 0, y: 0, z: 0, size: 0, color: [0, 0, 0], alpha: 1, kind: GLOW_KIND.Glow, seed: 0 };
const core: FrameParticle & { color: [number, number, number] } = { x: 0, y: 0, z: 0, size: 0, color: [0, 0, 0], alpha: 1, kind: LIT_KIND.Core, seed: 0 };
/** Its red smoke glows over it at night with its light (the plume's underside). */
const plume: PlumeExtras = { wet: 0, steam: [0.6, 0.55, 0.56], glow: [0, 0, 0], dark: 0 };

/** 0..1: a flare's sputter at time t — mostly bright, with quick dips (its own for every flare). */
export function flareSputter(t: number, id: number): number {
  const p = hash2(id, 3, 17) * TAU;
  const fast = Math.sin(t * 29.3 + p) * Math.sin(t * 11.7 + p * 2.1);
  const dip = Math.max(0, Math.sin(t * 3.1 + p * 0.7)) ** 12;
  return Math.max(0, Math.min(1, 0.82 + 0.18 * fast - 0.45 * dip));
}

/** Its core, glow, smoke and light this frame. How many particles it drew. */
export function drawFlare(env: AreaEnv, a: Known<AreaEntity>, L: FlareLook, out: DrawLists): number {
  const { ctx, time } = env;
  areaExtent(a, ext);
  const s = a.strength * ext.density;
  if (s <= 0.01) return 0;
  const ground = ctx.sim.map.groundAt(a.originX, a.originY);
  const sp = flareSputter(time, a.id);
  const k = s * (1 - L.flicker + L.flicker * sp);
  out.lights.add({ x: a.x, y: a.y, z: ground + L.lightZ, color: [L.light[0] * k, L.light[1] * k, L.light[2] * k], radius: L.lightRadius * (0.65 + 0.35 * s), shadows: true, priority: 3 });
  // A red halo for the bloom (strong at night).
  const night = 0.4 + 0.6 * env.dark;
  glow.x = a.x;
  glow.y = a.y;
  glow.z = ground + 0.12;
  glow.size = L.haloSize;
  glow.color[0] = L.halo[0] * k * night;
  glow.color[1] = L.halo[1] * k * night;
  glow.color[2] = L.halo[2] * k * night;
  glow.seed = 0.5;
  ctx.glow.emit(glow);
  // The core: its own red, sputtering at its rim, its heart white-hot (lit kind Core: it covers what is under it,
  // so it keeps its red on sunlit sand), jittering as it sputters.
  core.x = a.x + 0.02 * Math.sin(time * 41 + a.id);
  core.y = a.y + 0.02 * Math.cos(time * 37 + a.id);
  core.z = ground + 0.06;
  core.size = L.coreSize * (0.8 + 0.3 * sp) * (0.6 + 0.4 * s);
  core.color[0] = L.core[0] * k;
  core.color[1] = L.core[1] * k;
  core.color[2] = L.core[2] * k;
  core.alpha = L.heart * sp;
  core.seed = hash2(a.id, Math.floor(time * 20), 5);
  ctx.lit.emit(core);
  // Its red smoke drifting off it (drawn over its core, as smoke over a flare is), glowing red over it at night.
  windAt(ctx.sim.rules, time, wind);
  plume.dark = env.dark;
  plume.glow = L.halo;
  return 2 + drawPlume(env, a, L.smoke, 0.05, s, ground, wind, plume);
}

/** Its sparks this frame (pool particles). */
export function stepFlare(env: AreaEnv, a: Known<AreaEntity>, L: FlareLook, dt: number): void {
  const { ctx, rng } = env;
  areaExtent(a, ext);
  const s = a.strength * ext.density;
  if (s <= 0.01) return;
  const ground = ctx.sim.map.groundAt(a.originX, a.originY);
  const due = env.due(a.id);
  due[0] = (due[0] ?? 0) + L.sparks * s * dt;
  const sparks = budgeted(ctx.glow, Math.floor(due[0]), TIER.Cosmetic);
  due[0] -= Math.floor(due[0]);
  for (let i = 0; i < sparks; i++) {
    const ang = rng.range(0, TAU);
    const v = rng.range(0.6, 2.4);
    ctx.glow.spawn({
      x: a.x,
      y: a.y,
      z: ground + 0.08,
      vx: Math.cos(ang) * v,
      vy: Math.sin(ang) * v,
      vz: rng.range(1.2, 3.6),
      life: rng.range(0.35, 0.9),
      size: rng.range(0.022, 0.04),
      color: [L.sparkColor[0] * rng.range(0.7, 1.2), L.sparkColor[1] * rng.range(0.6, 1.1), L.sparkColor[2]],
      kind: GLOW_KIND.Spark,
      stretch: 0.03,
      gravity: 9.8,
      drag: 0.6,
      walls: true,
      bounce: true,
      restitution: 0.35,
    });
  }
}
