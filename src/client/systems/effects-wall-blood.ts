/**
 * Blood on the wall behind a body (effects track; the user's request: "blood
 * splash on walls too if body is close to wall and direction of shoot hits
 * the wall"). When a bullet's hit on a soldier shows (its tracer arrived), the
 * spray out of the exit wound (client/wall-splash.ts) marks what stands
 * within ~1.9 m behind the body: a spatter on the wall's face shaped by the
 * incidence (render/face-decals.ts), drips running down it, the blood that
 * ran down gathering at its foot, drops on a low block's top. Fresh blood
 * darkens as it dries. Marks the local eye cannot see wait in the decal queue
 * until it does, already dry.
 */
import { smoothstep, type RGB } from "../../core/math";
import { DECAL_KIND } from "../../render/decals";
import { facePlane, runsAlongY, sideNormal } from "../../render/face-layout";
import type { DecalStamp } from "../../render/frame";
import type { SimEventMap } from "../../sim/events";
import type { HeightQuery } from "../../sim/hitscan";
import { ITEMS } from "../../sim/content";
import type { ItemId } from "../../sim/items/types";
import { SOLDIER_RADIUS } from "../../sim/types";
import { lookOf } from "../looks";
import { SPLASH, arriving, planSplash, type FaceSpan, type SplashHit, type SplashLook, type SplashPattern, type TopDrop } from "../wall-splash";
import { footOf, planDrips } from "../wall-splash-marks";
import type { FxEnv } from "./effects-core";
import { BLOOD_DECAL, BLOOD_POOL } from "./effects-palette";

/** Fresh blood on a wall (albedo): a film over the stone, darker than the drops in flight. */
export const WALL_BLOOD: RGB = [0.34, 0.022, 0.018];
/** Drying: seconds after the splash, and the multiply that darkens it then (to about half its red, browner). */
export const DRY_STEPS: readonly { at: number; by: RGB }[] = [
  { at: 2.5, by: [0.86, 0.93, 0.93] },
  { at: 8, by: [0.8, 0.9, 0.9] },
  { at: 20, by: [0.75, 0.88, 0.88] },
];
/** The colour once dry: what marks made out of sight show once they are seen. */
export const DRIED: RGB = DRY_STEPS.reduce<RGB>((c, s) => [c[0] * s.by[0], c[1] * s.by[1], c[2] * s.by[2]], WALL_BLOOD);
/** A drip runs down: seconds after the splash, share of its length. */
const RUN: readonly (readonly [number, number])[] = [
  [0.06, 0.18],
  [0.2, 0.4],
  [0.42, 0.62],
  [0.75, 0.82],
  [1.2, 1],
];
/** The blood gathers at the wall's foot: seconds after the splash, share of the pool's radius. */
const GATHER: readonly (readonly [number, number])[] = [
  [0.3, 0.5],
  [0.8, 0.78],
  [1.5, 1],
];
/** How far in front of a face its marks are judged by the fog of war (m). */
const FOG_OUT = 0.08;

/** How the round of the gun that dealt a blow sprays out of the exit wound (its look's; none for a blade, a blast or the world). */
export const splashOf = (source: string): SplashLook | undefined => lookOf(source)?.gun?.splash;

export const isSplashGun = (source: string): boolean => splashOf(source) !== undefined;

/** What one round of the gun deals at the muzzle (its Fire's, per bullet or pellet). */
function roundDamage(gun: ItemId): number {
  const fire = ITEMS.find(gun)?.fire;
  return fire?.kind === "hitscan" ? fire.damage : 0;
}

/** How hard the blow was for its gun: falloff at range lessens it; god mode's 0 counts as full. */
export function blowScale(gun: ItemId, damage: number, armourDamage: number): number {
  const blow = damage + armourDamage;
  const full = roundDamage(gun);
  return blow > 0 && full > 0 ? Math.min(1.25, Math.max(0.45, blow / full)) : 1;
}

/** What a splash stamps: the marks at once, the drips (at full length) and the foot pool (at full size). */
export interface SplashStamps {
  now: DecalStamp[];
  drips: DecalStamp[];
  foot: DecalStamp | null;
}

/** A face stamp on `span`, judged by the fog of war just in front of (u across, z) on it. */
export function faceStamp(kind: number, span: FaceSpan, quad: readonly [number, number, number, number], p: number[], color: RGB, seed: number, u: number, z: number): DecalStamp {
  const [nx, ny] = sideNormal(span.side);
  const plane = facePlane(span.side, span.tx, span.ty);
  const along = span.start + Math.min(1, Math.max(0, u));
  const x = (runsAlongY(span.side) ? plane : along) + nx * FOG_OUT;
  const y = (runsAlongY(span.side) ? along : plane) + ny * FOG_OUT;
  const [u0, u1, z0, z1] = quad;
  return { x, y, z: Math.max(0, z), radius: 1, rot: 0, kind, color, alpha: 1, seed, face: { tx: span.tx, ty: span.ty, side: span.side, u0, z0, u1, z1, p } };
}

/** The spatter of one pattern on each face it covers (none when too little of the spray arrives). */
function spatterStamps(pattern: SplashPattern, look: SplashLook, blow: number, color: RGB, seed: number): DecalStamp[] {
  const k = arriving(pattern.behind);
  const count = Math.round(look.count * k * blow);
  const mist = look.mist * blow * (1 - smoothstep(0.3, 1.3, pattern.behind));
  const core = look.core * blow * (1 - smoothstep(0.05, 0.75, pattern.behind));
  if (count < 1 && mist < 0.02 && core < 0.02) return [];
  const size = look.size * (1 + 0.3 * smoothstep(0.5, 1.5, pattern.behind));
  return pattern.faces.map((f) => {
    const p = [pattern.cu - f.start, pattern.cz, pattern.fu - f.start, pattern.fz, pattern.dist, pattern.radius, count, size, mist, core, pattern.zMin, SPLASH.gravity];
    return faceStamp(DECAL_KIND.FaceSpatter, f, [f.u0, f.u1, f.z0, f.z1], p, color, seed, pattern.cu - f.start, pattern.cz);
  });
}

/**
 * The stamps a blow's spray leaves behind the body (pure but for `rand`),
 * or null when it reaches nothing. `color`: the blood's (fresh, or dry for
 * marks made out of sight).
 */
export function splashStamps(map: HeightQuery, hit: SplashHit, gun: ItemId, blow: number, rand: () => number, color: RGB): SplashStamps | null {
  const look = splashOf(gun);
  if (!look) return null;
  const plan = planSplash(map, hit, look);
  if (!plan) return null;
  const now: DecalStamp[] = [];
  for (const pattern of plan.patterns) now.push(...spatterStamps(pattern, look, blow, color, rand()));
  now.push(...topStamps(plan.tops, hit.angle, blow, rand));
  const main = plan.patterns[0];
  if (now.length === 0) return null;
  if (!main || main.share < 0.15) return { now, drips: [], foot: null };
  const strength = arriving(main.behind) * blow;
  const drips = planDrips(main, look, strength, rand).map((d) => {
    const wander = 0.012 + 0.02 * rand();
    const quad = [d.u - d.width * 2 - wander, d.u + d.width * 2 + wander, Math.max(d.bottom, d.top - d.length - d.width * 3), d.top + d.width * 2] as const;
    return faceStamp(DECAL_KIND.FaceDrip, d.face, quad, [d.u, d.top, d.length, d.width, d.bottom, wander], color, rand(), d.u, d.top);
  });
  const foot = footOf(main);
  const runsDown = drips.some((d) => d.face!.p[1]! - d.face!.p[2]! <= d.face!.p[4]! + 0.02);
  const footStamp =
    foot && rand() < look.footChance
      ? { x: foot.x, y: foot.y, z: foot.z, radius: Math.max(look.foot, main.radius * 0.8) * (0.55 + 0.45 * strength) * (runsDown ? 1.3 : 1), rot: foot.rot, kind: DECAL_KIND.BloodFoot, color: BLOOD_POOL, alpha: 0.85, seed: rand() }
      : null;
  return { now, drips, foot: footStamp };
}

/**
 * What came down on low blocks' tops (the floor map, already dark: it holds
 * no drying): per top, a splat the size of the share of the spray it caught,
 * at the drops' middle, flung on along the blow, and a few drops round it.
 */
function topStamps(tops: readonly TopDrop[], angle: number, blow: number, rand: () => number): DecalStamp[] {
  const out: DecalStamp[] = [];
  const byTile = new Map<string, TopDrop[]>();
  for (const t of tops) {
    const key = `${Math.floor(t.x)},${Math.floor(t.y)}`;
    byTile.set(key, [...(byTile.get(key) ?? []), t]);
  }
  for (const drops of byTile.values()) {
    const share = drops.reduce((n, t) => n + t.share, 0);
    if (share < 0.01) continue;
    const x = drops.reduce((n, t) => n + t.x * t.share, 0) / share;
    const y = drops.reduce((n, t) => n + t.y * t.share, 0) / share;
    const z = drops[0]!.z;
    out.push({ x, y, z, radius: 0.7 * Math.sqrt(share) * blow, rot: angle, kind: DECAL_KIND.Blood, color: BLOOD_DECAL, alpha: 1, seed: rand() });
    // Scattered a little, but on that top.
    const on = (v: number, jitter: number) => Math.min(Math.floor(v) + 0.98, Math.max(Math.floor(v) + 0.02, v + jitter));
    for (const t of drops.slice(0, 6)) {
      out.push({ x: on(t.x, (rand() - 0.5) * 0.12), y: on(t.y, (rand() - 0.5) * 0.12), z, radius: 0.035 + 0.035 * rand(), rot: angle, kind: DECAL_KIND.Blood, color: BLOOD_DECAL, alpha: 0.95, seed: rand() });
    }
  }
  return out;
}

/** The same face stamp drying: a multiply by `by` over its shape. */
const dryOf = (s: DecalStamp, by: RGB): DecalStamp => ({ ...s, color: by, alpha: 1, face: { ...s.face!, dry: true } });

/** A drip `share` of the way down. */
function grown(s: DecalStamp, share: number): DecalStamp {
  const f = s.face!;
  const p = [...f.p];
  p[2] = p[2]! * share;
  return { ...s, face: { ...f, p, z0: Math.max(f.z0, p[1]! - p[2]! - p[3]! * 3) } };
}

/**
 * The spray of a bullet's hit on a soldier, when its tracer arrives. `bodyX`,
 * `bodyY`: where the body stood when the round passed through it.
 */
export function wallSplash(fx: FxEnv, e: SimEventMap["hit"], bodyX?: number, bodyY?: number): void {
  if (e.targetKind !== "soldier" || !isSplashGun(e.source)) return;
  const gun = e.source;
  const blow = blowScale(gun, e.damage, e.armourDamage);
  const hit: SplashHit = { x: e.x, y: e.y, z: e.z, angle: e.angle, bodyX, bodyY, bodyR: SOLDIER_RADIUS };
  const rand = () => fx.rng.next();
  const probe = splashStamps(fx.ctx.sim.map, hit, gun, blow, rand, WALL_BLOOD);
  if (!probe) return;
  fx.stats.wallSplashes++;
  const lead = probe.now[0]!;
  // Where the local eye cannot see the wall: the marks wait until it does, dry by then, drips run, pool gathered.
  if (fx.hidden(fx.sideOf(e.targetId), lead.x, lead.y, lead.z ?? 0)) {
    const dry = (s: DecalStamp): DecalStamp => (s.face ? { ...s, color: DRIED } : s);
    for (const s of [...probe.now, ...probe.drips]) fx.decals.add(dry(s), true);
    if (probe.foot) fx.decals.add(probe.foot, true);
    return;
  }
  for (const s of probe.now) fx.decals.add(s);
  for (const [t, share] of RUN) fx.after(t, () => probe.drips.forEach((d) => fx.decals.add(grown(d, share))));
  const foot = probe.foot;
  if (foot) for (const [t, share] of GATHER) fx.after(t, () => fx.decals.add({ ...foot, radius: foot.radius * share }));
  const wet = [...probe.now.filter((s) => s.face), ...probe.drips];
  for (const step of DRY_STEPS) fx.after(step.at, () => wet.forEach((s) => fx.decals.add(dryOf(s, step.by))));
}
