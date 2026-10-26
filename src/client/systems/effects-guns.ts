/**
 * Gunfire (effects track, PLAN §3 "Shot", "Casing", "Near miss", "Reload"):
 * the star-shaped muzzle flash, its shadow-casting warm light (~60 ms), a
 * smoke wisp, the camera kick; a tracer on every bullet (300 m/s, the bright
 * round brighter, a round that whizzes past the local player bright too); brass
 * thrown to the right that bounces on the floor and off walls, and a belt's
 * links with it; the flinch of a near miss; the magazine dropped on a reload.
 * A stream of rounds (the minigun's fire style, `every`) lights, throws brass
 * and puffs smoke only with every so many of its rounds.
 */
import type { EventStamp } from "../../core/events";
import type { SimEventMap } from "../../sim/events";
import type { GameMap } from "../../sim/game-map";
import { eyeHeight } from "../../sim/stance";
import type { ItemId } from "../../sim/items/types";
import { GLOW_KIND, LIT_KIND } from "../particles";
import { TRACER_SPEED } from "../tracer";
import { ejectAnchor, magAnchor, muzzleAnchor, type Anchor } from "../rig/anchors";
import { handsOn } from "../mounts";
import { ejectFromMount, mountMuzzle } from "./effects-mounts";
import { keepLightOut } from "../rig/draw";
import { PRIORITY, TIER, type FxEnv } from "./effects-core";
import { casingDelay, FIRE_STYLES, firesPellets, lookOf, type GunLook } from "../looks";
import { FLASH_LIGHT, FLASH_SPRITE, FLOOR_BOUNCE, GUN_SMOKE, SPARK, TRACER_BLUR, TRACER_HALO_DAY, TRACER_LOOK, scale } from "./effects-palette";
import type { KnownSoldier } from "../../sim/known";
import { ownSoldier, type SimView } from "../../sim/view";
import { UNIT_KIND } from "../../sim/units/types";

/** How far behind a unit's muzzle its brass comes out (m). */
const UNIT_PORT_BACK = 0.35;

/** Tracers fly this fast (m/s): client/tracer.ts, shared with the audio (impacts sound when their tracer arrives). */
export { TRACER_SPEED };
/** Seconds a muzzle flash (sprite and light) lasts. */
export const FLASH_LIFE = 0.06;
/** Share of the flash light's power by full day (all of it at night). */
export const DAY_LIGHT = 0.5;
/**
 * At night the flash lights a pool round the shooter — the shooter, the floor
 * and the walls a few metres off — not the whole screen (the playtest round:
 * at the eye's night exposure a flash reaching 1.8 × the gun's reach washed
 * most of the frame white for its frame): its reach is this share less than
 * the gun's (0.65 of it: a rifle's 4 m, a shotgun's 5 m), and it falls off
 * steeply (NIGHT_FALLOFF), bright at the muzzle and gone by the pool's edge.
 */
export const NIGHT_REACH = -0.35;
export const NIGHT_FALLOFF = 0.6;
/**
 * By day the flash light falls off slowly and reaches a little further (× the
 * gun's reach): against the sun only a broad, even wash reads, and it is what
 * shows the palm's shadow thrown across the sand (PLAN §8.1).
 */
export const DAY_FALLOFF = 0;
export const DAY_REACH = 0.8;
/** The flash's flame (× its colour) by full day: its HDR core blooms into a white haze on sunlit sand. */
const FLASH_DAY = 0.72;
/** The flash's glow star (× its colour) by full day: faint, or it washes the flame out to white; 0.3 at night. */
const FLASH_BLOOM_DAY = 0.12;
/** A dropped magazine's albedo when its look names none: dark steel. */
const MAG_COLOR: readonly [number, number, number] = [0.09, 0.09, 0.1];
/** Casings and magazines lie this long (s) before they fade. */
const CASING_LIFE = [14, 20] as const;
const MAG_LIFE = 28;
/** Steps along a hidden shooter's tracer to find where it comes into sight (m). */
const SIGHT_STEP = 0.5;
/** A bullet starts at the shot's drawn muzzle when the sim's muzzle is within this of it (m). */
const MUZZLE_MATCH = 1.2;

/** A mounted gun's muzzle this shot (reused). */
const mountAt: Anchor = { x: 0, y: 0, z: 0, dirX: 0, dirY: 0, dirZ: 0 };

/** A gun's shots, by its look in the mode it fired in (none: an item that does not shoot, or has no look). */
const gunLook = (item: ItemId, mode?: number): GunLook | undefined => lookOf(item, mode)?.gun;

/**
 * A shot: flash, light, smoke, casing, kick — as the gun's look (client/looks) says, in the mode it fired in. `at`:
 * the event's stamp — the tracer clock is told who said it (client/tracer.ts `HeardShots`).
 */
export function onShot(fx: FxEnv, e: SimEventMap["shot"], at?: EventStamp): void {
  fx.count("shot");
  // A new round flies from the muzzle again (not from where the last one came out of a portal).
  fx.legs.forget(e.soldierId);
  fx.heard.onShot(e.soldierId, at);
  const { ctx, rng } = fx;
  const s = ctx.sim.soldier(e.soldierId);
  const item = lookOf(e.weapon, e.mode);
  const look = item?.gun;
  if (!s || !item || !look) return;
  // The shooter's own hands on it: the local player's kick. A gun that fires by itself (a sentry: its rounds are its
  // owner's, who may be anywhere) kicks nobody's camera.
  const local = s.id === ctx.localId && handsOn(ctx.sim, s.id, e.mountId);
  // A base-war unit's round names the player whose building sent it, and the unit as its mount: it comes out of the
  // unit's own gun (the sim's muzzle), never out of the player's hands wherever the player is.
  const unit = unitOf(ctx.sim, e.mountId);
  const body = unit ?? s;
  const dx = Math.cos(e.angle);
  const dy = Math.sin(e.angle);
  // A stream (the minigun) does its light, brass and smoke with every so many rounds of its burst.
  const every = FIRE_STYLES[item.fire].every;
  const nth = (n: number | undefined): boolean => n === undefined || n <= 1 || e.burst % n === 0;
  if (local) {
    ctx.camera.kick(-dx * look.kick + rng.range(-0.02, 0.02), -dy * look.kick + rng.range(-0.02, 0.02));
    ctx.camera.shake(look.shake);
  }
  // The muzzle: a mounted gun's own (effects-mounts.ts), else the rig's (fallback: aim × barrel), unless a wall pulled
  // the sim's muzzle in closer.
  const mounted = unit ? null : mountMuzzle(fx, e, mountAt);
  const m = mounted ?? (unit ? unitMuzzle(e, dx, dy) : muzzleAnchor(s, e.weapon, e.angle));
  const simReach = Math.hypot(e.x - s.x, e.y - s.y);
  const mx = unit || (!mounted && simReach < 0.5) ? e.x : m.x;
  const my = unit || (!mounted && simReach < 0.5) ? e.y : m.y;
  // The shot's bullets draw their tracers from here (they follow this event in the same tick).
  let muzzle = fx.muzzles.get(s.id);
  if (!muzzle) fx.muzzles.set(s.id, (muzzle = { x: 0, y: 0, z: 0 }));
  muzzle.x = mx;
  muzzle.y = my;
  muzzle.z = m.z;
  // At the muzzle's height as the sim fired it (the shooter's chest: lower crouched).
  if (fx.hidden(s, mx, my, e.z)) return;
  const glow = ctx.glow;
  const k = rng.range(0.85, 1.15);
  // Star: flame tongues fanning out of the muzzle, the long one forward. An emissive flare that holds its
  // colour on sunlit sand, and a glow star over it for the bloom.
  const reach = look.flash * (1 + look.stretch);
  const sx = mx + dx * reach * 0.05;
  const sy = my + dy * reach * 0.05;
  const hot = k * (FLASH_DAY + (1 - FLASH_DAY) * fx.dark);
  ctx.lit.spawn({ x: sx, y: sy, z: m.z, life: FLASH_LIFE, size: look.flash * k, color: scale(FLASH_SPRITE, hot), alpha: 0.9, kind: LIT_KIND.Flare, angle: e.angle, stretch: look.stretch, fadeIn: 1e-4, fadeOut: FLASH_LIFE * 0.6 });
  const bloom = (FLASH_BLOOM_DAY + (0.3 - FLASH_BLOOM_DAY) * fx.dark) * k;
  glow.spawn({ x: sx, y: sy, z: m.z, life: FLASH_LIFE, size: look.flash * k, color: scale(FLASH_SPRITE, bloom), kind: GLOW_KIND.Star, angle: e.angle, stretch: look.stretch, fadeIn: 1e-4, fadeOut: FLASH_LIFE * 0.6 });
  if (look.burst) wideBurst(fx, look, look.burst, sx, sy, m.z, e.angle, hot, k);
  const sparks = fx.budget(glow, FIRE_STYLES[item.fire].muzzleSparks, TIER.Cosmetic);
  for (let i = 0; i < sparks; i++) {
    const a = e.angle + rng.range(-0.35, 0.35);
    const v = rng.range(5, 11);
    glow.spawn({ x: mx, y: my, z: m.z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(-0.5, 1), life: rng.range(0.05, 0.12), size: 0.02, color: SPARK, walls: true, kind: GLOW_KIND.Spark, stretch: 0.02, drag: 6 });
  }
  // The flash light: by day the sun drowns most of it, at night it lights a pool round the shooter (a suppressed shot has none).
  if (look.light > 0 && nth(every?.light)) {
    const power = look.light * k * (DAY_LIGHT + (1 - DAY_LIGHT) * fx.dark);
    const lightReach = look.reach * (1 + DAY_REACH * (1 - fx.dark) + NIGHT_REACH * fx.dark);
    const falloff = DAY_FALLOFF + (NIGHT_FALLOFF - DAY_FALLOFF) * fx.dark;
    const at = { x: mx + dx * 0.1, y: my + dy * 0.1, z: m.z };
    keepLightOut(ctx.sim.map, body.x, body.y, at);
    fx.lights.add({ ...at, color: scale(FLASH_LIGHT, power), radius: lightReach, falloff, shadows: true, priority: PRIORITY.muzzle, life: FLASH_LIFE, hold: 0.35 });
  }
  // A wisp of smoke drifting off the muzzle.
  const puffs = nth(every?.puff) ? fx.budget(ctx.lit, look.smoke, TIER.Cosmetic) : 0;
  for (let i = 0; i < puffs; i++) {
    const v = rng.range(0.4, 1.4);
    ctx.lit.spawn({ x: mx + dx * rng.range(0, 0.15), y: my + dy * rng.range(0, 0.15), z: m.z + rng.range(-0.03, 0.05), vx: dx * v + body.vx * 0.5 + rng.range(-0.15, 0.15), vy: dy * v + body.vy * 0.5 + rng.range(-0.15, 0.15), vz: rng.range(0.1, 0.35), life: rng.range(0.8, 1.5), size: rng.range(0.05, 0.08), sizeEnd: rng.range(0.3, 0.5), color: GUN_SMOKE, alpha: rng.range(0.12, 0.22), drag: 2.2, walls: true, kind: LIT_KIND.Puff, fadeIn: 0.05 });
  }
  if (look.casing && unit) {
    if (nth(every?.casing)) casingFrom(fx, unitPort(e, dx, dy), unit.vx, unit.vy, e.angle, look);
    return;
  }
  if (look.links && !mounted && e.burst % Math.max(1, look.links.every) === 0) ejectLink(fx, s, e.weapon, look.links);
  if (look.casing && mounted) ejectFromMount(fx, e, look);
  else if (look.casing && nth(every?.casing)) {
    // Thrown at once, or as the action is worked (as slow or as quick as the gun cycles: client/looks/cycle.ts).
    const delay = casingDelay(item);
    if (delay <= 0) ejectCasing(fx, s, e.weapon, look);
    else fx.after(delay, () => {
      const now = ctx.sim.soldier(e.soldierId);
      if (now?.alive) ejectCasing(fx, now, e.weapon, look);
    });
  }
}

/**
 * A wide burst (a shotgun's blast, GunLook.burst): more tongues of flame fanned evenly either side of the shot, each
 * a smaller star reaching out along its own line, so the flash reads as a cone of fire rather than one spike.
 */
function wideBurst(fx: FxEnv, look: GunLook, burst: NonNullable<GunLook["burst"]>, x: number, y: number, z: number, angle: number, hot: number, k: number): void {
  const { ctx, rng } = fx;
  const n = fx.budget(ctx.lit, burst.tongues, TIER.Cosmetic);
  for (let i = 0; i < n; i++) {
    // Evenly across the fan (both sides), each nudged a little.
    const side = n === 1 ? 0 : (i / (n - 1)) * 2 - 1;
    const a = angle + burst.spread * side + rng.range(-0.06, 0.06);
    const size = look.flash * burst.size * k * rng.range(0.85, 1.1);
    const reach = size * (1 + look.stretch) * 0.35;
    ctx.lit.spawn({ x: x + Math.cos(a) * reach, y: y + Math.sin(a) * reach, z, life: FLASH_LIFE * 0.85, size, color: scale(FLASH_SPRITE, hot * 0.85), alpha: 0.8, kind: LIT_KIND.Flare, angle: a, stretch: look.stretch * 1.15, fadeIn: 1e-4, fadeOut: FLASH_LIFE * 0.5 });
  }
}

/** Brass (or a shotgun hull) out of the port, to the right, tumbling. */
export function ejectCasing(fx: FxEnv, s: KnownSoldier, weapon: ItemId, look: GunLook): void {
  if (!look.casing || fx.budget(fx.ctx.lit, 1, TIER.Normal) === 0) return;
  casingFrom(fx, ejectAnchor(s, weapon), s.vx, s.vy, s.aim, look, false);
}

/** A case out of port `p` of a gun moving at (vx, vy), aimed along `aim` (`budget`: ask the particles' budget first). */
function casingFrom(fx: FxEnv, p: Anchor, vx: number, vy: number, aim: number, look: GunLook, budget = true): void {
  const c = look.casing;
  const { ctx, rng } = fx;
  if (!c || (budget && fx.budget(ctx.lit, 1, TIER.Normal) === 0)) return;
  const v = rng.range(1.3, 2.2);
  const floor = FLOOR_BOUNCE[ctx.sim.map.floorSurface(Math.floor(p.x), Math.floor(p.y))];
  ctx.lit.spawn({
    x: p.x,
    y: p.y,
    z: p.z,
    vx: p.dirX * v + vx + rng.range(-0.3, 0.3),
    vy: p.dirY * v + vy + rng.range(-0.3, 0.3),
    vz: p.dirZ * v + rng.range(0.6, 1.4),
    life: rng.range(CASING_LIFE[0], CASING_LIFE[1]),
    size: c.width,
    color: c.color,
    gravity: 9.8,
    kind: LIT_KIND.Casing,
    stretch: c.stretch,
    walls: true,
    restitution: floor.restitution + 0.08,
    friction: 0.72,
    slide: floor.slide,
    angle: aim + Math.PI / 2 + rng.range(-0.6, 0.6),
    spin: rng.range(14, 28) * (rng.chance(0.5) ? 1 : -1),
    fadeIn: 1e-4,
    fadeOut: 2,
  });
}

/** A belt's link, out of the gun's side with its brass: thrown out lower and slower, it drops, rattles and lies. */
function ejectLink(fx: FxEnv, s: KnownSoldier, weapon: ItemId, link: NonNullable<GunLook["links"]>): void {
  const { ctx, rng } = fx;
  if (fx.budget(ctx.lit, 1, TIER.Cosmetic) === 0) return;
  const p = ejectAnchor(s, weapon);
  const v = rng.range(0.5, 1.1);
  const floor = FLOOR_BOUNCE[ctx.sim.map.floorSurface(Math.floor(p.x), Math.floor(p.y))];
  ctx.lit.spawn({
    x: p.x,
    y: p.y,
    z: p.z - 0.02,
    vx: p.dirX * v + s.vx + rng.range(-0.25, 0.25),
    vy: p.dirY * v + s.vy + rng.range(-0.25, 0.25),
    vz: rng.range(-0.4, 0.4),
    life: rng.range(CASING_LIFE[0], CASING_LIFE[1]),
    size: link.width,
    color: link.color,
    gravity: 9.8,
    kind: LIT_KIND.Casing,
    stretch: link.stretch,
    walls: true,
    restitution: floor.restitution * 0.5,
    friction: 0.8,
    slide: floor.slide * 0.6,
    angle: s.aim + rng.range(-0.8, 0.8),
    spin: rng.range(6, 16) * (rng.chance(0.5) ? 1 : -1),
    fadeIn: 1e-4,
    fadeOut: 2,
  });
}

/**
 * The height a bullet stopped at: a wall face as the sim strikes it, a body at its chest (rounds go chest to chest:
 * `z1`, lower on a crouched one), the floor.
 */
function endHeight(map: GameMap, e: SimEventMap["bullet"], ux: number, uy: number): number {
  if (e.end === "floor") return 0;
  const z1 = e.z1 ?? e.z;
  if (e.end !== "wall") return z1;
  const top = map.heightAt(Math.floor(e.x1 + ux * 0.02), Math.floor(e.y1 + uy * 0.02));
  return Math.min(z1, Math.max(0.1, top - 0.1));
}

/**
 * A bullet's tracer, from the drawn muzzle (the flash) to where the bullet
 * stopped, at the height it struck: an emissive core that reads on sunlit sand
 * and a glow halo that blooms at night. A leg of a round out of a portal (the
 * portal gun: `after` m flown before it) flies on from the portal once the
 * tracer before it gets there (`followed`: it has).
 */
export function onBullet(fx: FxEnv, e: SimEventMap["bullet"], followed = false): void {
  if (!followed) fx.legs.onBullet(e);
  // A round's leg out of a portal (the portal gun): its tracer flies on once the leg before it has reached the portal.
  if (!followed && e.after !== undefined && e.after > 0) {
    fx.afterFlight(e.after / TRACER_SPEED, () => onBullet(fx, e, true));
    return;
  }
  fx.count("bullet");
  const { ctx, rng } = fx;
  const item = lookOf(e.weapon, e.mode);
  const look = item?.gun;
  const pathLen = Math.hypot(e.x1 - e.x0, e.y1 - e.y0);
  if (pathLen < 0.05) return;
  const m = fx.muzzles.get(e.soldierId);
  const fromMuzzle = m !== undefined && Math.hypot(m.x - e.x0, m.y - e.y0) < MUZZLE_MATCH;
  let x0 = fromMuzzle ? m.x : e.x0;
  let y0 = fromMuzzle ? m.y : e.y0;
  let z0 = fromMuzzle ? m.z : e.z;
  let len = Math.hypot(e.x1 - x0, e.y1 - y0);
  // A target closer than the drawn muzzle: the flash covers it, there is no path to draw.
  if (len < 0.1 || (e.x1 - x0) * (e.x1 - e.x0) + (e.y1 - y0) * (e.y1 - e.y0) <= 0) return;
  const ux = (e.x1 - x0) / len;
  const uy = (e.y1 - y0) / len;
  const z1 = endHeight(ctx.sim.map, e, ux, uy);
  // A hidden enemy's tracer comes out of the fog where the eye first sees its path.
  // Judged at the round's own height along its line (level between standing soldiers: AIM_HEIGHT).
  const z1Sim = e.z1 ?? e.z;
  const simLen = Math.max(1e-6, Math.hypot(e.x1 - e.x0, e.y1 - e.y0));
  const lineZ = (x: number, y: number): number => e.z + ((z1Sim - e.z) * Math.min(1, Math.hypot(x - e.x0, y - e.y0) / simLen));
  if (fx.hidden(fx.sideOf(e.soldierId), x0, y0, lineZ(x0, y0))) {
    let t = SIGHT_STEP;
    while (t < len && !ctx.visibility.canSee(x0 + ux * t, y0 + uy * t, lineZ(x0 + ux * t, y0 + uy * t))) t += SIGHT_STEP;
    if (t >= len) return;
    x0 += ux * t;
    y0 += uy * t;
    z0 += ((z1 - z0) * t) / len;
    len -= t;
  }
  const passed = fx.nearMiss.delete(e.soldierId);
  const bright = e.tracer || passed;
  // A stream (the minigun) streaks only its tracer rounds: the rest would run into one beam.
  if (!bright && item && FIRE_STYLES[item.fire].every) return;
  // Pellets keep their short, thin look even on a tracer shot (a fan of twelve bright rounds is a laser show).
  const pellet = firesPellets(e.weapon);
  const style = pellet ? TRACER_LOOK.pellet : bright ? TRACER_LOOK.bright : TRACER_LOOK.plain;
  const w = look?.tracer ?? 1;
  // A suppressed round's tracer barely glows (its fire style's).
  const k = rng.range(0.9, 1.1) * (pellet && bright ? 1.25 : 1) * (item ? (FIRE_STYLES[item.fire].tracerGlow ?? 1) : 1);
  const tier = bright ? TIER.Vital : TIER.Normal;
  if (fx.budget(ctx.lit, 1, tier) === 0) return;
  // The streak: the bolt plus a real frame's flight (slow motion: game time runs slower, the streak shortens).
  const tail = style.tail + TRACER_SPEED * TRACER_BLUR * ctx.settings.slowMotion;
  const path = { x0, y0, z0, x1: e.x1, y1: e.y1, z1, speed: TRACER_SPEED, tail };
  ctx.lit.spawnTracer({ ...path, width: style.core * w, color: scale(style.color, k), kind: LIT_KIND.Tracer });
  if (fx.budget(ctx.glow, 1, tier) === 0) return;
  const halo = k * (TRACER_HALO_DAY + (1 - TRACER_HALO_DAY) * fx.dark);
  ctx.glow.spawnTracer({ ...path, width: style.halo * w, color: scale(style.glow, halo), kind: GLOW_KIND.Tracer });
}

/** A round whizzed past someone: that round's tracer is drawn bright, and the local player flinches as it streaks by. */
export function onWhizz(fx: FxEnv, e: SimEventMap["whizz"]): void {
  fx.count("whizz");
  if (e.soldierId !== fx.ctx.localId) return;
  fx.nearMiss.add(e.shooterId);
  fx.afterFlight(fx.flight(e.shooterId, e.x, e.y), () => flinch(fx, e));
}

function flinch(fx: FxEnv, e: SimEventMap["whizz"]): void {
  const { ctx, rng } = fx;
  const me = ownSoldier(ctx.sim, ctx.localId);
  if (!me) return;
  // Flinch away from where it passed, and a touch of shake.
  const ax = me.x - e.x;
  const ay = me.y - e.y;
  const d = Math.hypot(ax, ay) || 1;
  const k = 0.09 * (1 - Math.min(1, e.distance));
  ctx.camera.kick((ax / d) * k + rng.range(-0.015, 0.015), (ay / d) * k + rng.range(-0.015, 0.015));
  ctx.camera.shake(0.05 + 0.05 * (1 - Math.min(1, e.distance)));
}

/**
 * A reload keyframe: at `magOut` the magazine falls from the gun and stays on the floor a while — or a revolver's
 * empties fall out of its cylinder all at once (its look's `dump`).
 */
export function onReload(fx: FxEnv, e: SimEventMap["reload"]): void {
  if (e.stage !== "magOut") return;
  fx.count("magOut");
  const { ctx, rng } = fx;
  const s = ctx.sim.soldier(e.soldierId);
  const look = gunLook(e.weapon);
  if (!s || fx.hiddenSoldier(s, s.x, s.y, eyeHeight(s))) return;
  if (look?.dump) dumpEmpties(fx, s, e.weapon, look.dump);
  const mag = look?.mag;
  if (!mag) return;
  const c = Math.cos(s.aim);
  const sn = Math.sin(s.aim);
  // Out of the magazine well of the gun as drawn (its model's anchors: under a receiver, or up in a grip that holds the magazine).
  const well = magAnchor(s, e.weapon);
  const x = well.x;
  const y = well.y;
  const floor = FLOOR_BOUNCE[ctx.sim.map.floorSurface(Math.floor(x), Math.floor(y))];
  ctx.lit.spawn({
    x,
    y,
    z: Math.max(0.2, well.z),
    vx: s.vx * 0.8 - sn * rng.range(-0.3, 0.5),
    vy: s.vy * 0.8 + c * rng.range(-0.3, 0.5),
    vz: rng.range(-0.4, 0.2),
    life: MAG_LIFE,
    size: mag.width,
    color: mag.color ?? MAG_COLOR,
    gravity: 9.8,
    kind: LIT_KIND.Brick,
    stretch: mag.stretch,
    walls: true,
    restitution: floor.restitution * 0.6,
    friction: 0.5,
    slide: floor.slide * 1.5,
    angle: s.aim + rng.range(-0.5, 0.5),
    spin: rng.range(-4, 4),
    fadeIn: 1e-4,
    fadeOut: 3,
  });
}

/** A revolver's empties, out of its swung cylinder (the model's port anchor) all at once: a spill of brass tumbling down. */
function dumpEmpties(fx: FxEnv, s: KnownSoldier, weapon: ItemId, dump: NonNullable<GunLook["dump"]>): void {
  const { ctx, rng } = fx;
  const n = fx.budget(ctx.lit, dump.count, TIER.Normal);
  const p = ejectAnchor(s, weapon);
  const floor = FLOOR_BOUNCE[ctx.sim.map.floorSurface(Math.floor(p.x), Math.floor(p.y))];
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, Math.PI * 2);
    const v = rng.range(0.15, 0.7);
    ctx.lit.spawn({
      x: p.x + Math.cos(a) * 0.012,
      y: p.y + Math.sin(a) * 0.012,
      z: p.z + rng.range(-0.01, 0.02),
      vx: Math.cos(a) * v + s.vx * 0.8,
      vy: Math.sin(a) * v + s.vy * 0.8,
      vz: rng.range(-0.8, 0.3),
      life: rng.range(CASING_LIFE[0], CASING_LIFE[1]),
      size: dump.width,
      color: dump.color,
      gravity: 9.8,
      kind: LIT_KIND.Casing,
      stretch: dump.stretch,
      walls: true,
      restitution: floor.restitution + 0.08,
      friction: 0.72,
      slide: floor.slide,
      angle: rng.range(0, Math.PI * 2),
      spin: rng.range(8, 20) * (rng.chance(0.5) ? 1 : -1),
      fadeIn: 1e-4,
      fadeOut: 2,
    });
  }
}

/** The base-war unit a shot's `mountId` names (its gun its own: no seat, no crew), or null. */
function unitOf(sim: SimView, mountId: number | undefined): { readonly x: number; readonly y: number; readonly vx: number; readonly vy: number } | null {
  const e = mountId === undefined ? undefined : sim.world.get(mountId);
  return e && e.kind === UNIT_KIND ? e : null;
}

/** A unit's muzzle: where the sim fired from, along the shot. */
function unitMuzzle(e: SimEventMap["shot"], dx: number, dy: number): Anchor {
  return { x: e.x, y: e.y, z: e.z, dirX: dx, dirY: dy, dirZ: 0 };
}

/** A unit's ejection port: a little behind its muzzle, throwing to the right of the shot. */
function unitPort(e: SimEventMap["shot"], dx: number, dy: number): Anchor {
  return { x: e.x - dx * UNIT_PORT_BACK, y: e.y - dy * UNIT_PORT_BACK, z: e.z, dirX: -dy, dirY: dx, dirZ: 0.3 };
}
