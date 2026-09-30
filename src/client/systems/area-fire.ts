/**
 * A burning pool as it is seen (the `fire` style, client/looks/area-looks.ts:
 * a Molotov's pool, a flamethrower's patches, burning debris):
 *
 *  - its fuel burning on the ground (lit kind Fuel) and its flames in slices
 *    over it at their heights (lit kind Flames: glsl/particle-fire.ts), each
 *    layer a few quads on a sunflower's spiral over the pool, drawn bottom
 *    up; their field is in world space, so a layer's quads make one sheet,
 *    and rises through the slices: a flame climbs from one to the next and,
 *    the slices drawn at their heights, drifts out of the camera's view as
 *    it climbs (as a wall's top does); the wind bends the higher slices;
 *  - its smoke rising off the flames and drifting downwind, drawn over them
 *    (area-plume.ts: never through a wall);
 *  - a soft glow over it for the bloom (strong at night); embers rising;
 *  - heat haze over it; one flickering shadowed light, its heart wobbling a
 *    little, so the shadows round it dance; a scorch left under it.
 *
 * Only where the pool floods (sim/areas/flood.ts: never past a wall or onto a
 * crate), as big and bright as it burns (the sim's strength: smothered by
 * smoke, damped by rain; its extent's density: dying down at its end).
 */
import { hash2 } from "../../core/rng";
import { DECAL_KIND } from "../../render/decals";
import { areaExtent, type AreaEntity } from "../../sim/areas/area";
import type { SmokeExtent } from "../../sim/smoke";
import { windAt, type WindNow } from "../../sim/weather";
import type { DrawLists } from "../frame-builder";
import type { FireLook } from "../looks/area-looks";
import { GLOW_KIND, LIT_KIND, type FrameParticle } from "../particles";
import { floodSoft } from "../smoke-flood";
import { budgeted, TIER } from "./effects-core";
import { SCORCH } from "./effects-palette";
import type { AreaEnv } from "./area-env";
import { drawPlume } from "./area-plume";

const TAU = Math.PI * 2;
/** The golden angle: a layer's quads lie on a sunflower's spiral, evenly over the pool. */
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
/** How much a layer's quads overlap (their total area over the pool's). */
const SHEET_COVER = 2;
/** Where a quad's flood must be at least this (a wall's soft cut) for it to be drawn. */
const ON_FLOOD = 0.3;

type Emitted = FrameParticle & { color: [number, number, number] };
const ext: SmokeExtent = { radius: 0, density: 0 };
const wind: WindNow = { x: 0, y: 0, speed: 0, gust: 0 };
const sheet: Emitted = { x: 0, y: 0, z: 0, size: 0, color: [0, 0, 0], alpha: 0, kind: LIT_KIND.Fuel, seed: 0 };
const glow: Emitted = { x: 0, y: 0, z: 0, size: 0, color: [0, 0, 0], alpha: 1, kind: GLOW_KIND.Glow, seed: 0 };

/** 0..1: a fire's flicker at time t — a fast shimmer over a slow breath, its own for every fire (id). */
export function fireFlicker(t: number, id: number): number {
  const p = hash2(id, 7, 11) * TAU;
  const v = 0.45 * Math.sin(t * 2.3 + p) + 0.3 * Math.sin(t * 7.9 + p * 1.7) + 0.25 * Math.sin(t * 17.3 + p * 2.9);
  return 0.5 + 0.5 * Math.max(-1, Math.min(1, v));
}

/** Where a pool point lies this frame: a point on the pool (radius r round the centre) picked by (a, b), or null off its flood. */
function onPool(a: AreaEntity, r: number, ha: number, hr: number, out: { x: number; y: number; w: number }): boolean {
  const ang = ha * TAU;
  const rr = r * 0.95 * Math.sqrt(hr);
  out.x = a.x + Math.cos(ang) * rr;
  out.y = a.y + Math.sin(ang) * rr;
  out.w = floodSoft(a.flood, out.x, out.y);
  return out.w > 0.35;
}

const spot = { x: 0, y: 0, w: 0 };

/** Its fuel, flames, glow, light and haze this frame. How many particles it drew. */
export function drawFire(env: AreaEnv, a: AreaEntity, L: FireLook, out: DrawLists): number {
  const { ctx, time } = env;
  areaExtent(a, ext);
  const s = a.strength * ext.density;
  if (ext.radius <= 0.05 || s <= 0.01) return 0;
  const ground = ctx.sim.map.groundAt(a.originX, a.originY);
  const r = ext.radius;
  const fl = fireFlicker(time, a.id);
  windAt(ctx.sim.rules, time, wind);
  // The light: its heart wobbles a little, so the shadows round the fire dance.
  const k = s * (1 - L.flicker + L.flicker * fl);
  out.lights.add({
    x: a.x + 0.12 * Math.sin(time * 5.1 + a.id),
    y: a.y + 0.12 * Math.cos(time * 4.3 + a.id * 1.3),
    z: ground + L.lightZ * (0.7 + 0.3 * s),
    color: [L.light[0] * k, L.light[1] * k, L.light[2] * k],
    radius: L.lightRadius * (0.55 + 0.45 * Math.sqrt(s)),
    shadows: true,
    priority: 3,
  });
  if (L.haze > 0) out.shocks.push(env.haze(a.id, a.x, a.y, r + 0.4, L.haze * s));
  const I = L.bright * (0.8 + 0.3 * fl) * (0.55 + 0.45 * s);
  const n = Math.min(L.maxSheets, Math.max(1, Math.round(L.sheets * Math.PI * r * r)));
  const lay: Layout = { n, size: Math.min(1.3, Math.max(0.3, r * Math.sqrt(SHEET_COVER / n))), turn: time * 0.05 + hash2(a.id, 3, 5) * TAU, lean: L.lean };
  // The fuel, then each slice of flames over it (each drawn over the one below), its smoke over them, the glow.
  let drawn = 0;
  const top = L.slices[L.slices.length - 1] ?? 1;
  for (let layer = 0; layer <= L.slices.length; layer++) {
    const fuel = layer === 0;
    sheet.kind = fuel ? LIT_KIND.Fuel : LIT_KIND.Flames;
    sheet.color[0] = fuel ? I * L.fuelBright : I;
    sheet.color[1] = fuel ? L.fuelHeat : L.heat;
    sheet.color[2] = fuel ? 0 : L.slices[layer - 1]! / top;
    sheet.alpha = Math.min(1, 0.35 + 0.65 * s);
    const z = fuel ? 0.02 : L.slices[layer - 1]! * (0.6 + 0.4 * s);
    for (let i = 0; i < n; i++) {
      if (!putSheet(a, r, i, lay, z, lay.size * (0.7 + 0.3 * s), ground, sheet)) continue;
      ctx.lit.emit(sheet);
      drawn++;
    }
  }
  drawn += drawPlume(env, a, L.smoke, r * 0.8, s, ground, wind);
  if (L.glow <= 0) return drawn;
  const g = L.glow * (0.35 + 0.65 * env.dark) * s * (0.8 + 0.4 * fl);
  glow.color[0] = 1 * g;
  glow.color[1] = 0.42 * g;
  glow.color[2] = 0.12 * g;
  for (let i = 0; i < n; i++) {
    if (!putSheet(a, r, i, lay, 0.5, lay.size * 1.25, ground, glow)) continue;
    ctx.glow.emit(glow);
    drawn++;
  }
  return drawn;
}

/** How a pool's layers lie: n quads of `size` m on a sunflower turned by `turn`, bent downwind by `lean` as they rise. */
interface Layout {
  n: number;
  size: number;
  turn: number;
  lean: number;
}

/** Place quad i of a layer at height z over the pool (bent downwind as it rises); false: off the pool's flood. */
function putSheet(a: AreaEntity, r: number, i: number, lay: Layout, z: number, size: number, ground: number, p: Emitted): boolean {
  const rr = r * 0.88 * Math.sqrt((i + 0.5) / lay.n);
  const ang = i * GOLDEN + lay.turn;
  const x = a.x + Math.cos(ang) * rr;
  const y = a.y + Math.sin(ang) * rr;
  const w = floodSoft(a.flood, x, y);
  if (w <= ON_FLOOD) return false;
  // Bent downwind as it rises, unless that would take it off its flood (toward a wall).
  const bx = x + wind.x * lay.lean * z;
  const by = y + wind.y * lay.lean * z;
  const bent = floodSoft(a.flood, bx, by) > ON_FLOOD;
  p.x = bent ? bx : x;
  p.y = bent ? by : y;
  p.z = ground + z;
  p.size = size * Math.min(1, w * 1.3);
  p.seed = hash2(a.id, i, 25);
  return true;
}

/** Its embers this frame (pool particles). */
export function stepFire(env: AreaEnv, a: AreaEntity, L: FireLook, dt: number): void {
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
    const v = rng.range(1.2, 2.9);
    ctx.glow.spawn({
      x: spot.x,
      y: spot.y,
      z: ground + rng.range(0.2, 0.7),
      vx: rng.range(-0.5, 0.5) + wind.x * 0.25,
      vy: rng.range(-0.5, 0.5) + wind.y * 0.25,
      vz: v,
      life: rng.range(0.7, 1.7),
      size: rng.range(0.016, 0.03),
      color: [3.6 * rng.range(0.6, 1.2), 1.15 * rng.range(0.6, 1.1), 0.28],
      kind: GLOW_KIND.Spark,
      stretch: 0.02,
      gravity: 1.6,
      drag: 1.2,
      walls: true,
      restitution: 0.2,
    });
  }
}

/**
 * The scorch it leaves, once, when it has spread (drawn into the floor at its level, cut at walls: glsl/decals.ts):
 * soot raying out, or (its look's `mark`) burnt fuel, a lobed oily splat that is never a circle.
 */
export function scorchFire(env: AreaEnv, a: AreaEntity, L: FireLook, out: DrawLists): void {
  if (L.scorch <= 0 || a.age < 0.9) return;
  areaExtent(a, ext);
  if (ext.radius <= 0.05 || !env.mark(a.id)) return;
  const ground = env.ctx.sim.map.groundAt(a.originX, a.originY);
  const rng = env.rng;
  if (L.mark === "fuel") {
    const p = [rng.range(1.05, 1.35), rng.range(0.2, 0.55)];
    out.decals.push({ x: a.x, y: a.y, z: ground, radius: ext.radius * 0.9, rot: rng.range(0, TAU), kind: DECAL_KIND.FuelSplash, color: SCORCH, alpha: L.scorch * 1.3, seed: rng.next(), p });
    return;
  }
  out.decals.push({ x: a.x, y: a.y, z: ground, radius: ext.radius * 0.92, rot: rng.range(0, TAU), kind: DECAL_KIND.Scorch, color: SCORCH, alpha: L.scorch, seed: rng.next() });
}
