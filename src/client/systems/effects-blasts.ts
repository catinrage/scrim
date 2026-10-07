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
 *  - smoke: its cloud is effects-clouds.ts'.
 * Explosion light, the ring and the shake are never hidden; the particles of
 * an enemy's blast the eye cannot see are. What went off sizes its blast (its
 * projectile's look, `BlastLook`: an RPG's rocket a third bigger than an HE, a
 * 40 mm round three quarters of one): the fireball, smoke, dust ring, debris,
 * scorch, light, ring and shake scale with it. A blast's fire, smoke and dust
 * start on its side of a wall (sim/projectiles/blast-reach.ts: they never
 * start past one) and their quads are cut at it (glsl/wall-cut.ts); its
 * fireball never drifts past one either, even above the wall's top, where
 * its quads are cut too (only a thin lip of it shows over the top's edge).
 *
 * A blast on a roof (a shell come down on an arcade: sim/roofs.ts) leaves no
 * scorch on the floor under it; there dust sifts down from the roof, and the
 * local player standing under it feels only a small shake, by distance — no
 * kick, no flash (`blastShake`).
 */
import type { GameMap } from "../../sim/game-map";
import { COVERED_ROOF_HEIGHT } from "../../sim/map-types";
import { onRoof, roofBetween } from "../../sim/roofs";
import { eyeHeight } from "../../sim/stance";
import { blastReachAlong } from "../../sim/projectiles/blast-reach";
import type { SimEventMap } from "../../sim/events";
import { windAt, type WindNow } from "../../sim/weather";
import { DECAL_KIND } from "../../render/decals";
import type { ClientContext } from "../system";
import { lookOf, projectileLookOf, type BlastLook } from "../looks";
import { BOMB_LOOKS } from "../looks/strike/looks";
import { GLOW_KIND, LIT_KIND } from "../particles";
import { flashGain } from "../post";
import { PRIORITY, TIER, type FxEnv } from "./effects-core";
import { flashGlint } from "./effects-flashed";
import { pushParticles } from "./effects-push";
import { CHIPS, DUST, SCORCH, scale } from "./effects-palette";
import { sootStamps } from "./effects-wall-marks";
import { sootMarks } from "../face-marks";
import type { KnownSoldier } from "../../sim/known";
import { ownSoldier } from "../../sim/view";

/** Wisps and blast smoke drift at this share of the wind (sim/weather.ts windAt: 0.26 m/s in the default breeze). */
const DRIFT_SHARE = 0.13;
const gusting: WindNow = { x: 0, y: 0, speed: 0, gust: 0 };
const DRIFT = { x: 0, y: 0 };

/** The drift of wisps and blast smoke now (written into DRIFT): the one wind, as the sim's cloud drifts on it. */
export function drift(ctx: ClientContext): typeof DRIFT {
  windAt(ctx.sim.rules, ctx.sim.state.time, gusting);
  DRIFT.x = gusting.x * DRIFT_SHARE;
  DRIFT.y = gusting.y * DRIFT_SHARE;
  return DRIFT;
}

/** How far from a blast at (x, y) something at height z may start along angle a (up to r): short of a wall. */
const within = (map: GameMap, x: number, y: number, z: number, a: number, r: number): number => blastReachAlong(map, x, y, z, Math.cos(a), Math.sin(a), r);

/** The blast's flash light (HDR, × falloff) and the fire's lingering glow. */
const HE_LIGHT = [5.5, 1.9, 0.45] as const;
const FIRE_GLOW = [2.4, 0.75, 0.16] as const;
/** Burning debris (PLAN §3 lights): how many bits, how far they land (m), how long they burn (s), their light. */
const BURNING = { count: 3, reach: [1.4, 3.6], life: [2.6, 4.2], light: [1.5, 0.58, 0.15], radius: 3.2 } as const;
const FLASH_LIGHT = [34, 34, 38] as const;

/** A blast's pieces (counts before the budget thins them). */
const HE = { smoke: 22, ring: 48, debris: 18, embers: 44 } as const;
/** How long after a blast (s, × √size) its smoke starts rolling up: the fireball burns bright first (fireballs.ts). */
const SMOKE_AFTER = 0.32;
/** A blast this far (m) over what is under it went off in the air: it marks no ground and throws none of it. */
const AIRBURST = 1;
/** The flash at the fireball's heart (HDR, for the bloom; its ball of fire is a volume: fireballs.ts). */
const FIREBALL = { flash: [1.6, 0.85, 0.28] } as const;
/** An HE's own look: what a blast without a look of its own is drawn as. */
const HE_LOOK: BlastLook = { size: 1, light: 1, burning: BURNING.count };

/** How a blast looks: its projectile's look's (by what went off), a thrown item's own (its `grenade.blast`), the bomb's, a blast vest's (its armour look's `vest`), else an HE's. */
export const blastLookOf = (e: SimEventMap["explode"]): BlastLook =>
  projectileLookOf(e.def)?.blast ?? lookOf(e.item)?.grenade?.blast ?? (e.item ? BOMB_LOOKS[e.item]?.blast : undefined) ?? lookOf(e.item)?.armour?.vest?.blast ?? HE_LOOK;

/** `n` pieces of a blast of size `k`: more for a bigger one (as its volume goes, a little less). */
const pieces = (n: number, k: number): number => (k === 1 ? n : Math.round(n * k ** 1.5));

/** Under a roof a blast went off on: the shake's share (small), and the dust sifting down within `reach` × its size (m). */
const SHELTERED = { shake: 0.18 } as const;
const SIFT = { reach: 3.2, grit: 36, haze: 7 } as const;
/** How far above where it went off (m) a blast is judged from (the sim's payloads lift theirs about this much). */
const BLAST_LIFT = 0.3;

/** How a blast of size `k` shakes the local player's view (0..1), how far it kicks it (m, away) and how much it flashes. */
export interface BlastShake {
  shake: number;
  kick: number;
  flash: number;
  /** Under a roof the blast went off on (sim/roofs.ts): a small shake only. */
  sheltered: boolean;
}

/**
 * The local player's shake from a blast (`me`: where it stands; absent, the camera's centre `from`): in the open,
 * every blast shakes a little and a near one hard, with a kick away from it and a flash; one on a roof the player
 * stands under only a little, by distance.
 */
export function blastShake(map: GameMap, e: SimEventMap["explode"], me: Readonly<KnownSoldier> | undefined, from: { x: number; y: number }, k: number): BlastShake {
  const at = me ?? from;
  const d = Math.hypot(at.x - e.x, at.y - e.y);
  const near = Math.max(0, 1 - d / (18 * k));
  const sheltered = me !== undefined && roofBetween(map, e.x, e.y, e.z + BLAST_LIFT, me.x, me.y, eyeHeight(me));
  if (sheltered) return { shake: Math.min(1, SHELTERED.shake * (0.3 + 0.7 * near) * k), kick: 0, flash: 0, sheltered };
  return { shake: Math.min(1, (0.25 + 0.75 * near) * k), kick: me && d > 0.1 ? 0.35 * near * k : 0, flash: near > 0 ? Math.min(0.5, 0.3 * near * near * k) : 0, sheltered };
}

/** A blast: an HE's, or any explosive's by its look. */
export function onExplode(fx: FxEnv, e: SimEventMap["explode"]): void {
  fx.count("explode");
  // Brass, magazines, chips, dust and smoke already lying or drifting round it are blown away first.
  pushParticles(fx, e);
  const { ctx, rng } = fx;
  const map = ctx.sim.map;
  const ground = map.groundAt(e.x, e.y);
  const z = Math.max(e.z, ground);
  const look = blastLookOf(e);
  const k = look.size;
  const lk = look.light;
  // One that is no fire (its look's `fire` false: a void's pop) has the shock, the dust and the debris alone.
  const fire = look.fire !== false;
  // Never hidden: the light, the ring, the haze, the shake, the scorch.
  if (fire) {
    fx.lights.add({ x: e.x, y: e.y, z: z + 1.3 * k, color: lk === 1 ? HE_LIGHT : scale(HE_LIGHT, lk), radius: 14 * lk, shadows: true, priority: PRIORITY.explosion, life: 0.4 * Math.sqrt(k), hold: 0.06 });
    fx.lights.add({ x: e.x, y: e.y, z: z + 0.8 * k, color: lk === 1 ? FIRE_GLOW : scale(FIRE_GLOW, lk), radius: 6 * lk, shadows: true, priority: PRIORITY.explosion - 1, life: 1.4 * k, hold: 0.2 });
  }
  fx.shocks.ring(e.x, e.y, 11 * k, 0.55 * Math.min(1.3, k), 0.6 * Math.sqrt(k));
  if (fire) fx.shocks.haze(e.x, e.y, 2.6 * k, 1, 3.4 * k);
  // On a roof, nothing marks the floor under it: dust sifts down from the roof instead. Nor does one that went off
  // up in the air (shot out of it, or its fuse run out in flight): no scorch, no ring of dust, no stones thrown.
  const roof = onRoof(map, e.x, e.y, e.z);
  const aloft = z - ground > AIRBURST;
  if (!roof && !aloft && fire) fx.decals.add({ x: e.x, y: e.y, z: ground, radius: 1.5 * k, rot: rng.range(0, Math.PI * 2), kind: DECAL_KIND.Scorch, color: SCORCH, alpha: 0.92, seed: rng.next() });
  // And on the wall faces round it that it reaches: soot climbing them.
  if (fire) for (const s of sootStamps(sootMarks(map, e.x, e.y, z), rng.next())) fx.decals.add(s);
  const me = ownSoldier(ctx.sim, ctx.localId);
  const cam = ctx.camera;
  const shake = blastShake(map, e, me, cam, k);
  cam.shake(shake.shake);
  if (me && shake.kick > 0) {
    const d = Math.max(0.1, Math.hypot(me.x - e.x, me.y - e.y));
    cam.kick(((me.x - e.x) / d) * shake.kick, ((me.y - e.y) / d) * shake.kick);
  }
  if (shake.flash > 0 && fire) fx.screenFlashes.push({ color: [1, 0.72, 0.4], amount: shake.flash, age: 0, life: 0.18 });
  if (roof) siftDust(fx, e.x, e.y, k);
  if (fx.hidden(fx.sideOf(e.ownerId), e.x, e.y, e.z)) return;
  if (fire) {
    fireball(fx, e.x, e.y, z, k);
    // Its smoke rolls up as the ball of fire cools into it (it would hide the fireball's bright moment).
    fx.after(SMOKE_AFTER * Math.sqrt(k), () => blastSmoke(fx, e.x, e.y, z, k, look.smoke ?? 1));
  }
  if (!aloft) groundRing(fx, e.x, e.y, z, k);
  if (fire) burningDebris(fx, e.x, e.y, z, k, look.burning);
  // Debris: stones and clods thrown high, bouncing off walls; embers raining. (None of the ground's from a burst in the air.)
  const surf = map.floorSurface(Math.floor(e.x), Math.floor(e.y));
  const debris = aloft ? 0 : fx.budget(ctx.lit, pieces(HE.debris, k), TIER.Vital);
  for (let i = 0; i < debris; i++) {
    const a = rng.range(0, Math.PI * 2);
    const v = rng.range(2.5, 9) * Math.sqrt(k);
    ctx.lit.spawn({ x: e.x, y: e.y, z: z + 0.1, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(2.5, 8), life: rng.range(5, 9), size: rng.range(0.028, 0.06), color: scale(CHIPS[surf], rng.range(0.45, 0.8)), gravity: 9.8, drag: 0.2, kind: rng.chance(0.5) ? LIT_KIND.Slab : LIT_KIND.Brick, stretch: rng.range(0, 0.6), walls: true, restitution: 0.3, friction: 0.55, slide: 8, angle: a, spin: rng.range(-14, 14), fadeIn: 1e-4, fadeOut: 1 });
  }
  const embers = fire ? fx.budget(ctx.glow, pieces(HE.embers, k), TIER.Vital) : 0;
  for (let i = 0; i < embers; i++) {
    const a = rng.range(0, Math.PI * 2);
    const v = rng.range(3, 13) * Math.sqrt(k);
    ctx.glow.spawn({ x: e.x, y: e.y, z: z + 0.3, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(1, 7), life: rng.range(0.5, 1.6), size: rng.range(0.02, 0.038), color: scale([4.2, 1.7, 0.45], rng.range(0.6, 1.3)), kind: GLOW_KIND.Spark, stretch: 0.035, gravity: 9.8, drag: 0.9, walls: true, restitution: 0.3 });
  }
}

/** Dust shaken off a roof a blast went off on, sifting down over its covered floor near the burst: grit and a haze. */
function siftDust(fx: FxEnv, x: number, y: number, k: number): void {
  const { ctx, rng } = fx;
  const map = ctx.sim.map;
  const reach = SIFT.reach * k;
  const spot = (): { x: number; y: number } | null => {
    const a = rng.range(0, Math.PI * 2);
    const r = reach * Math.sqrt(rng.next());
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    const tx = Math.floor(px);
    const ty = Math.floor(py);
    return map.isCovered(tx, ty) && !map.isSolid(tx, ty) ? { x: px, y: py } : null;
  };
  const grit = fx.budget(ctx.lit, pieces(SIFT.grit, k), TIER.Cosmetic);
  for (let i = 0; i < grit; i++) {
    const p = spot();
    if (!p) continue;
    const surf = map.floorSurface(Math.floor(p.x), Math.floor(p.y));
    ctx.lit.spawn({ x: p.x, y: p.y, z: COVERED_ROOF_HEIGHT - 0.06, vx: rng.range(-0.08, 0.08), vy: rng.range(-0.08, 0.08), vz: rng.range(-0.6, -0.1), life: rng.range(1.1, 2.2), size: rng.range(0.012, 0.03), color: scale(DUST[surf], rng.range(0.75, 1)), alpha: 0.9, gravity: 3, drag: 1.2, kind: LIT_KIND.Dust, fadeIn: 0.02 + rng.range(0, 0.25), fadeOut: 0.5 });
  }
  const haze = fx.budget(ctx.lit, pieces(SIFT.haze, k), TIER.Cosmetic);
  for (let i = 0; i < haze; i++) {
    const p = spot();
    if (!p) continue;
    const surf = map.floorSurface(Math.floor(p.x), Math.floor(p.y));
    ctx.lit.spawn({ x: p.x, y: p.y, z: rng.range(1.5, 2.05), vx: rng.range(-0.15, 0.15), vy: rng.range(-0.15, 0.15), vz: rng.range(-0.25, -0.05), life: rng.range(2, 3.4), size: rng.range(0.25, 0.4), sizeEnd: rng.range(0.9, 1.4), color: scale(DUST[surf], rng.range(0.85, 1.05)), alpha: rng.range(0.18, 0.3), drag: 1.5, kind: LIT_KIND.Puff, fadeIn: 0.15, fadeOut: 1.6 });
  }
}

/**
 * The fireball: a short white-hot core swelling and climbing, its surface boiling out in orange tongues, cooling and
 * rolling up into a dark cloud as the blast's smoke takes over — one volume (fireballs.ts), cut at a wall's line at
 * any height —, a flash at its heart and its ring on the floor for the bloom (stronger at night; the ring cut at
 * walls too).
 */
function fireball(fx: FxEnv, x: number, y: number, z: number, k = 1): void {
  const { ctx, rng } = fx;
  const glow = ctx.glow;
  // The glow parts bloom at night; by day the fire carries the colour and the glow would wash it out.
  const night = 0.3 + 0.7 * fx.dark;
  glow.spawn({ x, y, z: z + 0.6 * k, life: 0.08, size: 0.5 * k, sizeEnd: 1.1 * k, color: scale(FIREBALL.flash, night), kind: GLOW_KIND.Flame, fadeIn: 1e-4, fadeOut: 0.07 });
  glow.spawn({ x, y, z: z + 0.05, life: 0.22, size: 0.6 * k, sizeEnd: 6 * k, color: scale([0.32, 0.19, 0.08], night), kind: GLOW_KIND.Ring, fadeIn: 1e-4 });
  const ground = ctx.sim.map.groundAt(x, y);
  fx.fireballs.add(ctx.sim.map, x, y, z - ground, ground, k, fx.time, rng.next());
}

/** Smoke boiling up out of the fire as it dies: lit by it at first (the lingering glow), then by the sun. */
/**
 * A few burning bits land round the blast (short of any wall) a moment after
 * it and burn a while: a small cooling flame, a shadowed light and sparks
 * rising off it.
 */
function burningDebris(fx: FxEnv, x: number, y: number, z: number, k = 1, count: number = BURNING.count): void {
  const { ctx, rng } = fx;
  const map = ctx.sim.map;
  for (let i = 0; i < count; i++) {
    const a = rng.range(0, Math.PI * 2);
    let d = rng.range(BURNING.reach[0], BURNING.reach[1]) * k;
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
      // Its light, if the lingering lights' share has room for it (effects-core.ts TimedLights: a big blast's last
      // bits burn without one); it ranks under a muzzle flash in the frame's light budget (PRIORITY.embers).
      fx.lights.add({ x: bx, y: by, z: gz + 0.3, color: BURNING.light, radius: BURNING.radius, shadows: true, priority: PRIORITY.embers, life, hold: 0.45 });
      ctx.lit.spawn({ x: bx, y: by, z: gz + 0.06, life, size: rng.range(0.1, 0.15), color: [1.5, 0.45, 0.1], kind: LIT_KIND.Fire, fadeIn: 0.05, fadeOut: life * 0.5 });
      const sparks = fx.budget(ctx.glow, 5, TIER.Cosmetic);
      for (let k = 0; k < sparks; k++) {
        ctx.glow.spawn({ x: bx, y: by, z: gz + 0.1, vx: rng.range(-0.3, 0.3), vy: rng.range(-0.3, 0.3), vz: rng.range(0.6, 1.6), life: rng.range(0.6, life * 0.6), size: 0.018, color: [3.2, 1.2, 0.3], kind: GLOW_KIND.Spark, stretch: 0.02, drag: 1.2, walls: true, restitution: 0.2 });
      }
    });
  }
}

function blastSmoke(fx: FxEnv, x: number, y: number, z: number, k = 1, share = 1): void {
  const { ctx, rng } = fx;
  // A bigger cloud, not a heavier one: as many more puffs as it is wider, lasting a little longer (its look's share of them).
  const n = fx.budget(ctx.lit, k === 1 && share === 1 ? HE.smoke : Math.round(HE.smoke * k * share), TIER.Vital);
  const lasts = Math.sqrt(k);
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, Math.PI * 2);
    const zs = z + rng.range(0.4, 1.6) * k;
    const r = within(ctx.sim.map, x, y, zs, a, rng.range(0, 1.1) * k);
    const v = rng.range(0.3, 1.8) * k;
    const D = drift(ctx);
    ctx.lit.spawn({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, z: zs, vx: Math.cos(a) * v + D.x, vy: Math.sin(a) * v + D.y, vz: rng.range(0.5, 1.7) * k, life: rng.range(2.6, 4.6) * lasts, size: rng.range(0.45, 0.75) * k, sizeEnd: rng.range(1.6, 2.4) * k, color: scale([0.075, 0.072, 0.07], rng.range(0.8, 1.25)), alpha: rng.range(0.6, 0.85), drag: 1.1, kind: LIT_KIND.Smoke, walls: true, restitution: 0, fadeIn: rng.range(0.15, 0.4), fadeOut: 1.8 * lasts });
  }
}

/** Dust thrown out along the ground in a ring, racing out and slowing (it stops at walls). */
function groundRing(fx: FxEnv, x: number, y: number, z: number, k = 1): void {
  const { ctx, rng } = fx;
  const surf = ctx.sim.map.floorSurface(Math.floor(x), Math.floor(y));
  const n = fx.budget(ctx.lit, pieces(HE.ring, k), TIER.Vital);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rng.range(-0.08, 0.08);
    const v = rng.range(10, 16) * k;
    const zs = z + rng.range(0.05, 0.25);
    const r = within(ctx.sim.map, x, y, zs, a, 0.4 * k);
    ctx.lit.spawn({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, z: zs, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0, 0.3), life: rng.range(1.1, 1.8) * Math.sqrt(k), size: rng.range(0.18, 0.3) * k, sizeEnd: rng.range(0.6, 0.9) * k, color: scale(DUST[surf], rng.range(1.0, 1.15)), alpha: rng.range(0.55, 0.75), drag: 3.6, kind: LIT_KIND.Puff, walls: true, restitution: 0, friction: 0.9, slide: 0.5, fadeIn: 0.02, fadeOut: 1 });
  }
}

/** A flashbang pops: a white light, a burst of sparks and a puff of white smoke. */
export function onFlash(fx: FxEnv, e: SimEventMap["flash"]): void {
  fx.count("flash");
  const { ctx, rng } = fx;
  // (With the player's weaker flashes the pop is a dimmer light: the same reach, without the glare.)
  const gain = flashGain(ctx.settings);
  fx.lights.add({ x: e.x, y: e.y, z: e.z + 1, color: gain < 1 ? scale(FLASH_LIGHT, gain) : FLASH_LIGHT, radius: 14, shadows: true, priority: PRIORITY.flash, life: 0.32, hold: 0.25 });
  const me = ownSoldier(ctx.sim, ctx.localId);
  const d = me ? Math.hypot(me.x - e.x, me.y - e.y) : 99;
  if (d < 14) fx.screenFlashes.push({ color: [1, 1, 1.05], amount: 0.25 * (1 - d / 14), age: 0, life: 0.12 });
  ctx.camera.shake(0.12 * Math.max(0, 1 - d / 14));
  if (fx.hidden(fx.sideOf(e.ownerId), e.x, e.y, e.z)) return;
  ctx.glow.spawn({ x: e.x, y: e.y, z: e.z + 0.2, life: 0.14, size: 1.2, sizeEnd: 2.2, color: [10 * gain, 10 * gain, 11 * gain], kind: GLOW_KIND.Glow, fadeIn: 1e-4, fadeOut: 0.1 });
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

/** A smoke grenade started its cloud (its puffs are effects-clouds.ts'; its canister the projectile renderer's). */
export function onSmoke(fx: FxEnv): void {
  fx.count("smoke");
}
