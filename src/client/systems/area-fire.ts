/**
 * A burning pool as it is seen (the `fire` style, client/looks/area-looks.ts:
 * a Molotov's pool, a flamethrower's patches, burning debris):
 *
 *  - its flames as one volume over its flood (client/fire-volume.ts, render/glsl/entity-fire.ts): turbulent
 *    tongues climbing off the fuel — yellow-white at their roots, orange, a deep red at their tips under a dark
 *    crown of soot — leaning downwind, breathing and flickering with its light, taller where they lick up a wall,
 *    never past one; lower as it burns down (the sim's strength: smothered by smoke, damped by rain);
 *  - its smoke rising off the flames and drifting downwind, drawn over them (area-plume.ts: never through a wall),
 *    steam in it where rain falls on it, its underside lit by the flames at night;
 *  - embers spiralling up and drifting on the wind; a soft glow for the bloom at night;
 *  - heat haze over it; one flickering shadowed light, its heart wobbling a little, so the shadows round it dance;
 *    a scorch left under it, and soot up the walls its flames lick.
 *
 * Only where the pool floods (sim/areas/flood.ts: never past a wall or onto a crate), as big and bright as it burns
 * (the sim's strength; its extent's density: dying down at its end).
 */
import { hash2 } from "../../core/rng";
import { DECAL_KIND } from "../../render/decals";
import { areaExtent, type AreaEntity } from "../../sim/areas/area";
import { wetness } from "../../sim/areas/apply";
import type { SmokeExtent } from "../../sim/smoke";
import { windAt, type WindNow } from "../../sim/weather";
import { sootMarks } from "../face-marks";
import { FIRE_MODE, fireVolume, solidsNear } from "../fire-volume";
import type { DrawLists } from "../frame-builder";
import type { FireLook } from "../looks/area-looks";
import { GLOW_KIND, type FrameParticle } from "../particles";
import { floodSoft } from "../smoke-flood";
import { budgeted, TIER } from "./effects-core";
import { SCORCH } from "./effects-palette";
import { sootStamps } from "./effects-wall-marks";
import type { AreaEnv } from "./area-env";
import { drawPlume, type PlumeExtras } from "./area-plume";
import { spawnEmber } from "./fire-embers";
import type { Known } from "../../sim/known";

const TAU = Math.PI * 2;
/** How far the flames lean at most (m per m of height), however hard the wind. */
const MAX_LEAN = 0.85;
/** A pool a push carries along leans as on a wind this many times its own speed. */
const FANNED = 8;
/** The volume's march reaches this many times the flames' height (their tallest tongues, licking up a wall; the crown). */
const VOLUME_TOP = 2.6;
/**
 * How bright fire burns as the eye sees it, by how dark it is (0 day .. 1 night): brighter by day, against sunlit
 * ground (so it still reads a saturated orange, not a dull red), dimmer by night, where the eye has opened up
 * (client/sky.ts exposure) and its colours would burn out white.
 */
export const fireSeen = (dark: number): number => 1.45 - 0.7 * dark;
/** Steam's colour: what a fire's smoke turns toward where rain falls on it. */
const STEAM: readonly [number, number, number] = [0.55, 0.55, 0.56];

type Emitted = FrameParticle & { color: [number, number, number] };
const ext: SmokeExtent = { radius: 0, density: 0 };
const wind: WindNow = { x: 0, y: 0, speed: 0, gust: 0 };
const glow: Emitted = { x: 0, y: 0, z: 0, size: 0, color: [0, 0, 0], alpha: 1, kind: GLOW_KIND.Glow, seed: 0 };
const vol = fireVolume(FIRE_MODE.Pool);
const plume: PlumeExtras = { wet: 0, steam: STEAM, glow: [0, 0, 0], dark: 0 };
/** Soot up a wall the flames lick: its share of a blast's (face-marks.ts sootMarks). */
const WALL_SOOT = 0.55;

/**
 * 0..1: a fire's flicker at time t — a slow breath under a fast shimmer, and now and then a sharp gutter or flare;
 * its own for every fire (id). Its flames' height and brightness and its light all follow it, so they flicker as one.
 */
export function fireFlicker(t: number, id: number): number {
  const p = hash2(id, 7, 11) * TAU;
  const v = 0.45 * Math.sin(t * 2.3 + p) + 0.3 * Math.sin(t * 7.9 + p * 1.7) + 0.25 * Math.sin(t * 17.3 + p * 2.9);
  const sharp = Math.pow(Math.max(0, Math.sin(t * 3.7 + p * 0.6)), 24) - Math.pow(Math.max(0, Math.sin(t * 2.9 + p * 1.9)), 20) * 0.8;
  return 0.5 + 0.5 * Math.max(-1, Math.min(1, v + sharp));
}

/** Where a pool point lies this frame: a point on the pool (radius r round the centre) picked by (a, b), or null off its flood. */
function onPool(a: Known<AreaEntity>, r: number, ha: number, hr: number, out: { x: number; y: number; w: number }): boolean {
  const ang = ha * TAU;
  const rr = r * 0.95 * Math.sqrt(hr);
  out.x = a.x + Math.cos(ang) * rr;
  out.y = a.y + Math.sin(ang) * rr;
  out.w = floodSoft(a.flood, out.x, out.y);
  return out.w > 0.35;
}

const spot = { x: 0, y: 0, w: 0 };

/** Its flames, smoke, glow, light and haze this frame. How many particles and volumes it drew. */
export function drawFire(env: AreaEnv, a: Known<AreaEntity>, L: FireLook, out: DrawLists): number {
  const { ctx, time } = env;
  areaExtent(a, ext);
  const s = a.strength * ext.density;
  if (ext.radius <= 0.05 || s <= 0.01) return 0;
  const ground = ctx.sim.map.groundAt(a.originX, a.originY);
  const r = ext.radius;
  const fl = fireFlicker(time, a.id);
  windAt(ctx.sim.rules, time, wind);
  // The light: as bright as the flames this moment, its heart wobbling a little, so the shadows round the fire dance.
  const k = s * (1 - L.flicker + L.flicker * fl);
  out.lights.add({
    x: a.x + 0.12 * Math.sin(time * 5.1 + a.id),
    y: a.y + 0.12 * Math.cos(time * 4.3 + a.id * 1.3),
    z: ground + L.lightZ * (0.7 + 0.3 * s),
    // (Warmer as it gutters, whiter as it flares: a flame's colour follows its heat.)
    color: [L.light[0] * k, L.light[1] * k * (0.82 + 0.18 * fl), L.light[2] * k * (0.6 + 0.4 * fl)],
    radius: L.lightRadius * (0.55 + 0.45 * Math.sqrt(s)),
    shadows: true,
    priority: 3,
  });
  if (L.haze > 0) out.shocks.push(env.haze(a.id, a.x, a.y, r + 0.4, L.haze * s));
  // The flames: one volume over the pool's flood, as tall and bright as it burns this moment, leaning downwind.
  const H = L.height * (0.5 + 0.5 * s) * (0.8 + 0.4 * fl);
  vol.x = a.x;
  vol.y = a.y;
  vol.ground = ground;
  vol.seed = hash2(a.id, 3, 5);
  vol.height = H;
  vol.a = r;
  vol.b = r;
  vol.bright = L.bright * (0.82 + 0.3 * fl) * (0.6 + 0.4 * s) * fireSeen(env.dark);
  vol.heat = L.heat * (0.85 + 0.15 * s);
  vol.soot = L.soot;
  // (A fanned pool — what a push left it with, sim/areas/push.ts — leans the way it is carried, as on a wind FANNED
  // times as fast.)
  const wx = a.vx !== 0 || a.vy !== 0 ? wind.x + a.vx * FANNED : wind.x;
  const wy = a.vx !== 0 || a.vy !== 0 ? wind.y + a.vy * FANNED : wind.y;
  const blowing = a.vx !== 0 || a.vy !== 0 ? Math.hypot(wx, wy) : wind.speed;
  const lean = Math.min(MAX_LEAN, L.lean * blowing) / Math.max(blowing, 1e-6);
  vol.leanX = wx * lean;
  vol.leanY = wy * lean;
  vol.grain = L.grain;
  vol.top = H * VOLUME_TOP;
  vol.bottom = 0;
  vol.reach = r * 1.25 + 0.05 + 0.15 * vol.top;
  vol.steps = L.steps;
  vol.flood = a.flood;
  vol.walls = solidsNear(ctx.sim.map, a.x, a.y, vol.reach + Math.hypot(vol.leanX, vol.leanY) * vol.top, ground);
  env.fires.draw(out.entities, env.cam, vol);
  // Its smoke over the flames, turning to steam where rain falls on it, lit from below by them at night.
  plume.wet = wetness(ctx.sim, a);
  plume.dark = env.dark;
  plume.glow = L.smokeGlow;
  let drawn = 1 + drawPlume(env, a, L.smoke, r * 0.8, s, ground, wind, plume);
  // A soft glow round it for the bloom at night (the flames' own light blooms too).
  if (L.glow > 0 && env.dark > 0.05) {
    const g = L.glow * env.dark * s * (0.8 + 0.4 * fl);
    glow.x = a.x + wind.x * lean * H * 0.5;
    glow.y = a.y + wind.y * lean * H * 0.5;
    glow.z = ground + H * 0.6;
    glow.size = r * 1.6 + 0.4;
    glow.color[0] = 1 * g;
    glow.color[1] = 0.4 * g;
    glow.color[2] = 0.1 * g;
    glow.seed = 0.5;
    ctx.glow.emit(glow);
    drawn++;
  }
  return drawn;
}

/** Its embers this frame (pool particles): spiralling up off the flames and drifting downwind. */
export function stepFire(env: AreaEnv, a: Known<AreaEntity>, L: FireLook, dt: number): void {
  const { ctx, rng } = env;
  areaExtent(a, ext);
  const s = a.strength * ext.density;
  if (ext.radius <= 0.05 || s <= 0.01) return;
  const map = ctx.sim.map;
  const ground = map.groundAt(a.originX, a.originY);
  const r = ext.radius;
  const due = env.due(a.id);
  windAt(ctx.sim.rules, env.time, wind);
  due[0] = (due[0] ?? 0) + L.embers * Math.PI * r * r * s * dt;
  const embers = budgeted(ctx.glow, Math.floor(due[0]), TIER.Cosmetic);
  due[0] -= Math.floor(due[0]);
  for (let i = 0; i < embers; i++) {
    if (!onPool(a, r, rng.next(), rng.next(), spot)) continue;
    spawnEmber(ctx.glow, env.range, spot.x, spot.y, ground + rng.range(0.2, 0.6) * L.height, wind.x, wind.y, 2.2 * Math.sqrt(L.height));
  }
}

/**
 * The scorch it leaves, once, when it has spread (drawn into the floor at its level, cut at walls: glsl/decals.ts):
 * soot raying out, or (its look's `mark`) burnt fuel, a lobed oily splat that is never a circle.
 */
export function scorchFire(env: AreaEnv, a: Known<AreaEntity>, L: FireLook, out: DrawLists): void {
  if (L.scorch <= 0 || a.age < 0.9) return;
  areaExtent(a, ext);
  if (ext.radius <= 0.05 || !env.mark(a.id)) return;
  const map = env.ctx.sim.map;
  const ground = map.groundAt(a.originX, a.originY);
  const rng = env.rng;
  // Soot up the walls its flames lick (within reach of its middle, on its side of them).
  for (const m of sootMarks(map, a.x, a.y, ground)) {
    m.strength *= WALL_SOOT * Math.min(1, ext.radius / 1.2);
    m.radius *= 0.8;
    for (const d of sootStamps([m], rng.next())) out.decals.push(d);
  }
  if (L.mark === "fuel") {
    const p = [rng.range(1.05, 1.35), rng.range(0.2, 0.55)];
    out.decals.push({ x: a.x, y: a.y, z: ground, radius: ext.radius * 0.9, rot: rng.range(0, TAU), kind: DECAL_KIND.FuelSplash, color: SCORCH, alpha: L.scorch * 1.3, seed: rng.next(), p });
    return;
  }
  out.decals.push({ x: a.x, y: a.y, z: ground, radius: ext.radius * 0.92, rot: rng.range(0, TAU), kind: DECAL_KIND.Scorch, color: SCORCH, alpha: L.scorch, seed: rng.next() });
}
