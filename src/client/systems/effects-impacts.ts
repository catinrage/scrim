/**
 * What bullets and bodies leave behind (effects track, PLAN §3 "Impact on a
 * wall", "on the floor", "Hit on a body", "Death", "Footstep"): sparks, dust,
 * bouncing chips and a bullet hole on walls; sand spray or stone dust on the
 * floor; blood mist and droplets that land as decals on bodies (and the
 * spray on the wall behind them: effects-wall-blood.ts), straw on dummies;
 * dust puffs and fading footprints under running feet. The pool under the
 * dead is effects-pools.ts's.
 */
import { eyeHeight } from "../../sim/stance";
import type { SimEventMap } from "../../sim/events";
import type { Surface } from "../../sim/map-types";
import { DECAL_KIND } from "../../render/decals";
import { GLOW_KIND, LIT_KIND, type Landing } from "../particles";
import type { RGB } from "../../core/math";
import { firesPellets, strikeOf, strikesOnAndOn } from "../looks";
import { actorLookOf } from "../looks/actor-looks";
import { TIER, type FxEnv } from "./effects-core";
import { wallSplash } from "./effects-wall-blood";
import { holeStamps } from "./effects-wall-marks";
import { holeMark } from "../face-marks";
import { mudPrint, onMud } from "./mud-marks";
import {
  BLOOD,
  BLOOD_DECAL,
  CHIPS,
  CHIP_COUNT,
  DUST,
  FLOOR_BOUNCE,
  HOLE,
  PRINT_COLOR,
  PRINT_STRENGTH,
  SNOW_PRINT_COLOR,
  SNOW_PRINT_LIFE,
  SNOW_PRINT_STRENGTH,
  SPARK,
  SPARKS,
  STRAW,
  scale,
} from "./effects-palette";

/** A blow's damage type that sprays blood all round, not along the blow (sim/content/damage-types.ts). */
const EXPLOSIVE = "explosive";

/**
 * Bullet holes: on tile faces they go in the face decal layer and stay; on
 * trunks and poles they are particles, at most this many, each WALL_MARK_LIFE
 * s. `stats.wallMarks` counts the holes of the last WALL_MARK_LIFE s.
 */
export const MAX_WALL_MARKS = 160;
export const WALL_MARK_LIFE = 45;
/** Spawn times of the wall marks still alive (kept under MAX_WALL_MARKS). */
function wallMarksAlive(fx: FxEnv): number[] {
  const list = fx.markTimes;
  while (list.length > 0 && fx.time - list[0]! > WALL_MARK_LIFE) list.shift();
  return list;
}

/** A bullet (or a knife) struck a wall face or the floor: shown when its tracer gets there (FxEnv.whenTracerArrives). */
export function onImpact(fx: FxEnv, e: SimEventMap["impact"]): void {
  fx.count("impact");
  // A saw's teeth on a wall every pulse are a stream of sparks of their own (client/systems/melee-fx.ts).
  if (strikesOnAndOn(e.weapon)) return;
  fx.whenTracerArrives(e.soldierId, e.weapon, e.x, e.y, () => showImpact(fx, e));
}

function showImpact(fx: FxEnv, e: SimEventMap["impact"]): void {
  if (fx.hidden(fx.sideOf(e.soldierId), e.x + e.nx * 0.1, e.y + e.ny * 0.1, e.z)) return;
  // A shotgun's pellets (its look's fire style) strike with half the dust and chips and a smaller hole.
  const pellet = firesPellets(e.weapon);
  if (e.nz > 0.5) floorImpact(fx, e, pellet);
  else wallImpact(fx, e, pellet, strikeOf(e.weapon) === "blunt");
}

/** A club's blow on a wall (a baton, a shield's bash): a few sparks off a steel tip, a little dust and grit, no hole. */
const BLUNT = { sparks: 0.35, chips: 0.4 } as const;

function wallImpact(fx: FxEnv, e: SimEventMap["impact"], pellet: boolean, blunt = false): void {
  const { ctx, rng } = fx;
  const surf = e.surface;
  const x = e.x + e.nx * 0.02;
  const y = e.y + e.ny * 0.02;
  const k = pellet ? 0.5 : 1;
  // Sparks off stone and metal, flying out of the face.
  const sparks = fx.budget(ctx.glow, Math.round(SPARKS[surf] * k * (blunt ? BLUNT.sparks : 1)), TIER.Normal);
  for (let i = 0; i < sparks; i++) {
    const a = Math.atan2(e.ny, e.nx) + rng.range(-1.2, 1.2);
    const v = rng.range(1.5, 6.5);
    ctx.glow.spawn({ x, y, z: e.z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(-0.5, 2.5), life: rng.range(0.12, 0.38), size: rng.range(0.015, 0.028), color: scale(SPARK, rng.range(0.7, 1.3)), kind: GLOW_KIND.Spark, stretch: 0.045, drag: 2, gravity: 7, walls: true });
  }
  if (e.ricochet) {
    const a = Math.atan2(e.ny, e.nx) + rng.range(-1.3, 1.3);
    ctx.glow.spawn({ x, y, z: e.z, vx: Math.cos(a) * 16, vy: Math.sin(a) * 16, vz: rng.range(0, 2), life: 0.1, size: 0.03, color: scale(SPARK, 1.5), walls: true, kind: GLOW_KIND.Spark, stretch: 0.03 });
  }
  // A puff of dust off the face.
  const dust = DUST[surf];
  const puffs = fx.budget(ctx.lit, surf === "metal" || pellet || blunt ? 1 : 3, TIER.Cosmetic);
  for (let i = 0; i < puffs; i++) {
    const v = rng.range(0.4, 1.4);
    ctx.lit.spawn({ x, y, z: e.z + rng.range(-0.05, 0.05), vx: e.nx * v + rng.range(-0.3, 0.3), vy: e.ny * v + rng.range(-0.3, 0.3), vz: rng.range(-0.1, 0.3), life: rng.range(0.6, 1.3), size: rng.range(0.05, 0.09), sizeEnd: rng.range(0.28, 0.5), color: dust, alpha: rng.range(0.3, 0.5), drag: 3, gravity: 0.3, walls: true, kind: LIT_KIND.Puff, fadeIn: 0.03 });
  }
  // Chips that fall and bounce (splinters off crates, sand out of sandbags).
  chips(fx, x, y, e.z, e.nx, e.ny, surf, Math.round(CHIP_COUNT[surf] * k * (blunt ? BLUNT.chips : 1)));
  if (blunt) return;
  // The hole: in the face decal layer where it struck a tile's face (it stays, lit with the wall).
  const size = pellet ? 0.09 : 0.13;
  const marks = wallMarksAlive(fx);
  const hole = holeMark(ctx.sim.map, e.x, e.y, e.z, e.nx, e.ny, size);
  if (hole) {
    for (const s of holeStamps(hole, CHIPS[surf], rng.next())) fx.decals.add(s);
    marks.push(fx.time);
    fx.stats.wallMarks = marks.length;
    return;
  }
  // On a palm's trunk or a pole (no tile face): a hole particle standing on it, bounded.
  if (marks.length < MAX_WALL_MARKS && fx.budget(ctx.lit, 1, TIER.Normal) > 0) {
    marks.push(fx.time);
    fx.stats.wallMarks = marks.length;
    // Upright on the surface: its direction is the normal (an oriented particle that never moves).
    const top = ctx.sim.map.heightAt(Math.floor(e.x - e.nx * 0.05), Math.floor(e.y - e.ny * 0.05));
    ctx.lit.spawn({ x: e.x, y: e.y, z: Math.max(size, top > 0 ? Math.min(e.z, top - size) : e.z), life: WALL_MARK_LIFE, size, color: CHIPS[surf], kind: LIT_KIND.WallMark, angle: Math.atan2(e.ny, e.nx), spin: 0, fadeIn: 1e-4, fadeOut: 4 });
  }
}

function chips(fx: FxEnv, x: number, y: number, z: number, nx: number, ny: number, surf: Surface, n: number): void {
  const { ctx, rng } = fx;
  const count = fx.budget(ctx.lit, n, TIER.Normal);
  const wood = surf === "wood";
  const soft = surf === "cloth" || surf === "sand" || surf === "earth";
  const floor = FLOOR_BOUNCE[ctx.sim.map.floorSurface(Math.floor(x + nx * 0.5), Math.floor(y + ny * 0.5))];
  for (let i = 0; i < count; i++) {
    const a = Math.atan2(ny, nx) + rng.range(-0.9, 0.9);
    const v = rng.range(1.2, 3.5);
    ctx.lit.spawn({
      x,
      y,
      z,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v,
      vz: rng.range(0.2, 2.2),
      life: soft ? rng.range(0.6, 1.2) : rng.range(3, 7),
      size: soft ? rng.range(0.012, 0.02) : rng.range(0.014, 0.026),
      color: scale(CHIPS[surf], rng.range(0.85, 1.1)),
      gravity: 9.8,
      kind: soft ? LIT_KIND.Chunk : LIT_KIND.Slab,
      stretch: wood ? rng.range(1.5, 2.8) : rng.range(0, 0.5),
      walls: true,
      restitution: floor.restitution + 0.1,
      friction: 0.6,
      slide: floor.slide,
      angle: rng.range(0, Math.PI * 2),
      spin: rng.range(-18, 18),
      fadeIn: 1e-4,
      fadeOut: 0.6,
    });
  }
}

function floorImpact(fx: FxEnv, e: SimEventMap["impact"], pellet: boolean): void {
  const { ctx, rng } = fx;
  const surf = e.surface;
  const shooter = ctx.sim.soldier(e.soldierId);
  const dir = shooter ? Math.atan2(e.y - shooter.y, e.x - shooter.x) : rng.range(0, Math.PI * 2);
  const soft = surf === "sand" || surf === "earth";
  // The ground it landed on: the floor, or the top of a low block it ran out over (e.z, nz 1).
  const z0 = e.z;
  if (soft) {
    // A spray of sand thrown up and forward.
    const n = fx.budget(ctx.lit, pellet ? 4 : 10, TIER.Normal);
    for (let i = 0; i < n; i++) {
      const a = dir + rng.range(-0.9, 0.9);
      const v = rng.range(0.4, 1.6);
      ctx.lit.spawn({ x: e.x, y: e.y, z: z0 + 0.02, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(1.2, 3.4), life: rng.range(0.5, 0.9), size: rng.range(0.012, 0.022), color: scale(DUST[surf], rng.range(0.9, 1.1)), gravity: 9.8, kind: LIT_KIND.Chunk, walls: true, restitution: 0.1, friction: 0.3 });
    }
  } else {
    const n = fx.budget(ctx.glow, surf === "stone" ? 3 : 0, TIER.Normal);
    for (let i = 0; i < n; i++) {
      const a = dir + rng.range(-1, 1);
      const v = rng.range(1.5, 4);
      ctx.glow.spawn({ x: e.x, y: e.y, z: z0 + 0.02, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.5, 2), life: rng.range(0.1, 0.25), size: 0.018, color: SPARK, kind: GLOW_KIND.Spark, stretch: 0.04, gravity: 7, walls: true });
    }
    chips(fx, e.x, e.y, z0 + 0.02, Math.cos(dir), Math.sin(dir), surf, pellet ? 1 : 2);
  }
  const puffs = fx.budget(ctx.lit, pellet ? 1 : 2, TIER.Cosmetic);
  for (let i = 0; i < puffs; i++) {
    ctx.lit.spawn({ x: e.x, y: e.y, z: z0 + 0.05, vx: rng.range(-0.3, 0.3) + Math.cos(dir) * 0.3, vy: rng.range(-0.3, 0.3) + Math.sin(dir) * 0.3, vz: rng.range(0.2, 0.5), life: rng.range(0.7, 1.2), size: 0.06, sizeEnd: rng.range(0.3, 0.45), color: DUST[surf], alpha: soft ? 0.4 : 0.3, drag: 2.5, walls: true, kind: LIT_KIND.Puff, fadeIn: 0.03 });
  }
  fx.decals.add({ x: e.x, y: e.y, z: ctx.sim.map.groundAt(e.x, e.y), radius: soft ? 0.05 : 0.03, rot: dir, kind: DECAL_KIND.BulletHole, color: soft ? scale(DUST[surf], 0.45) : HOLE, alpha: soft ? 0.55 : 0.85, seed: rng.next() });
}

/**
 * A body took a blow: blood mist and droplets (soldiers), straw and dust
 * (dummies), and the spray on the wall behind a soldier (effects-wall-blood),
 * when the tracer gets there.
 */
export function onHit(fx: FxEnv, e: SimEventMap["hit"]): void {
  fx.count("hit");
  // A saw in a body every pulse is a spray of its own (client/systems/melee-fx.ts).
  if (strikesOnAndOn(e.source)) return;
  // A drone's airframe sparks and sheds chips, no blood (client/systems/effects-drone.ts).
  if (e.targetKind === "drone") return;
  // Where the body stood as the round went through it: the spray leaves its far side.
  const body = e.targetKind === "soldier" ? fx.ctx.sim.soldier(e.targetId) : null;
  const bx = body?.x;
  const by = body?.y;
  // A body that does not bleed (its actor's look: a skeleton's bones) sheds chips of what it is made of instead.
  const chips = body ? actorLookOf(body.actor)?.chips : undefined;
  // A club's blow (a baton, a shield's bash) bruises more than it bleeds: a little blood, none on the wall behind.
  const blunt = strikeOf(e.source) === "blunt";
  fx.whenTracerArrives(e.attackerId, e.source, e.x, e.y, () => {
    showHit(fx, e, chips, blunt);
    if (!chips && !blunt) wallSplash(fx, e, bx, by);
  });
}

/** How much of a wound's blood a club's blow draws. */
const BLUNT_BLOOD = 0.3;

function showHit(fx: FxEnv, e: SimEventMap["hit"], chips?: RGB, blunt = false): void {
  const { ctx, rng } = fx;
  const side = e.targetKind === "soldier" ? fx.sideOf(e.targetId) : null;
  const struck = e.targetKind === "soldier" ? ctx.sim.soldier(e.targetId) : undefined;
  const hidden = fx.hiddenSoldier(side, e.x, e.y, struck ? eyeHeight(struck) : undefined);
  // A blast sprays blood all round (its damage type); a pellet's wound is small (its gun's fire style), a club's too.
  const blast = e.damageType === EXPLOSIVE;
  const k = Math.min(1.6, 0.5 + e.damage / 40) * (firesPellets(e.source) ? 0.45 : 1) * (blunt && !chips && e.targetKind === "soldier" ? BLUNT_BLOOD : 1);
  if (hidden) return;
  if (e.targetKind === "dummy") {
    straw(fx, e.x, e.y, e.z * 0.9, e.angle, Math.round(8 * k));
    return;
  }
  if (chips) {
    shed(fx, e.x, e.y, e.z * 0.9, e.angle, Math.round(7 * k), chips);
    return;
  }
  // Mist: a quick red haze out of the far side.
  const mist = fx.budget(ctx.lit, Math.round(3 * k), TIER.Normal);
  for (let i = 0; i < mist; i++) {
    const a = e.angle + rng.range(-0.6, 0.6);
    const v = rng.range(0.6, 2.2);
    ctx.lit.spawn({ x: e.x, y: e.y, z: e.z * rng.range(0.75, 1), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(-0.1, 0.3), life: rng.range(0.3, 0.6), size: 0.06, sizeEnd: rng.range(0.25, 0.4), color: BLOOD, alpha: rng.range(0.35, 0.55), drag: 4, walls: true, kind: LIT_KIND.Puff, fadeIn: 0.02 });
  }
  // Droplets flung along the blow; they land as decals.
  const drops = fx.budget(ctx.lit, Math.round((blast ? 14 : 9) * k), TIER.Normal);
  for (let i = 0; i < drops; i++) {
    const a = e.angle + (blast ? rng.range(-Math.PI, Math.PI) : rng.range(-0.55, 0.55));
    const v = rng.range(1.2, 4.2);
    ctx.lit.spawn({ x: e.x, y: e.y, z: e.z * rng.range(0.7, 1), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(-0.5, 1.6), life: 3, size: rng.range(0.011, 0.022), color: BLOOD, gravity: 9.8, drag: 0.3, kind: LIT_KIND.Droplet, walls: true, stamp: true, fadeIn: 1e-4 });
  }
}

/** Chips of what a bloodless body is made of (its actor look's `chips`: bone) knocked out of its far side, and a puff of its dust. */
export function shed(fx: FxEnv, x: number, y: number, z: number, angle: number, n: number, color: RGB, spread = 0.9): void {
  const { ctx, rng } = fx;
  const count = fx.budget(ctx.lit, n, TIER.Normal);
  for (let i = 0; i < count; i++) {
    const a = angle + rng.range(-spread, spread);
    const v = rng.range(1, 3.6);
    ctx.lit.spawn({ x, y, z: z * rng.range(0.7, 1.05), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.2, 2.4), life: rng.range(2.5, 5), size: rng.range(0.012, 0.024), color: scale(color, rng.range(0.75, 1.1)), gravity: 9.8, drag: 0.6, kind: LIT_KIND.Slab, stretch: rng.range(1.2, 3.2), walls: true, restitution: 0.3, slide: 9, angle: rng.range(0, Math.PI * 2), spin: rng.range(-18, 18), fadeIn: 1e-4, fadeOut: 0.8 });
  }
  const puffs = fx.budget(ctx.lit, 2, TIER.Cosmetic);
  for (let i = 0; i < puffs; i++) {
    ctx.lit.spawn({ x, y, z, vx: Math.cos(angle) * 0.5 + rng.range(-0.3, 0.3), vy: Math.sin(angle) * 0.5 + rng.range(-0.3, 0.3), vz: rng.range(0, 0.3), life: rng.range(0.5, 0.9), size: 0.06, sizeEnd: 0.34, color: scale(color, 0.9), alpha: 0.26, drag: 3, walls: true, kind: LIT_KIND.Puff, fadeIn: 0.03 });
  }
}

function straw(fx: FxEnv, x: number, y: number, z: number, angle: number, n: number): void {
  const { ctx, rng } = fx;
  const count = fx.budget(ctx.lit, n, TIER.Normal);
  for (let i = 0; i < count; i++) {
    const a = angle + rng.range(-1.1, 1.1);
    const v = rng.range(0.8, 3);
    ctx.lit.spawn({ x, y, z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.3, 2.2), life: rng.range(2.5, 5), size: rng.range(0.014, 0.022), color: scale(STRAW, rng.range(0.8, 1.1)), gravity: 7, drag: 1.2, kind: LIT_KIND.Slab, stretch: rng.range(2.5, 4.5), walls: true, restitution: 0.15, slide: 12, angle: rng.range(0, Math.PI * 2), spin: rng.range(-12, 12), fadeIn: 1e-4, fadeOut: 0.8 });
  }
  const puffs = fx.budget(ctx.lit, 2, TIER.Cosmetic);
  for (let i = 0; i < puffs; i++) {
    ctx.lit.spawn({ x, y, z, vx: Math.cos(angle) * 0.6 + rng.range(-0.3, 0.3), vy: Math.sin(angle) * 0.6 + rng.range(-0.3, 0.3), vz: rng.range(0, 0.3), life: rng.range(0.6, 1), size: 0.07, sizeEnd: 0.4, color: [0.78, 0.68, 0.48], alpha: 0.3, drag: 3, walls: true, kind: LIT_KIND.Puff, fadeIn: 0.03 });
  }
}

/** Droplets that landed become small splats on the floor (or on a crate top). */
export function landDroplets(fx: FxEnv, landed: readonly Landing[]): void {
  for (const l of landed) {
    fx.decals.add({ x: l.x, y: l.y, z: l.z, radius: l.size * fx.rng.range(2.5, 4.5), rot: fx.rng.range(0, Math.PI * 2), kind: DECAL_KIND.Blood, color: BLOOD_DECAL, alpha: 0.85, seed: fx.rng.next() });
  }
}

/** A death: a burst of straw (dummies). A soldier's blood pool is effects-pools.ts's. */
export function onDeath(fx: FxEnv, e: SimEventMap["death"]): void {
  fx.count("death");
  if (e.victimKind !== "dummy") return;
  fx.whenTracerArrives(e.killerId, e.source, e.x, e.y, () => {
    if (!fx.hidden(null, e.x, e.y)) straw(fx, e.x, e.y, 0.9, e.angle, 22);
  });
}

/** A footstep: a footprint (sand, earth, faint on stone) and, when running on soft ground, a dust puff. */
export function onStep(fx: FxEnv, e: SimEventMap["step"]): void {
  fx.count("step");
  const { ctx, rng } = fx;
  const s = ctx.sim.soldier(e.soldierId);
  if (!s || fx.hidden(s, e.x, e.y, fx.ctx.sim.map.groundAt(e.x, e.y))) return;
  const speed = Math.hypot(s.vx, s.vy);
  const heading = speed > 0.2 ? Math.atan2(s.vy, s.vx) : s.aim;
  // Left foot to the left of the heading (y down: left is (sin, −cos)).
  const side = e.foot === 0 ? 1 : -1;
  const px = e.x + Math.sin(heading) * 0.1 * side;
  const py = e.y - Math.cos(heading) * 0.1 * side;
  // In lying snow (weather round) a boot presses a blue-grey hollow that lasts, whatever lies under it; falling snow fills it sooner.
  const snow = ctx.weather.ground.snowCover;
  const inSnow = snow > 0.25 && !ctx.sim.map.isCovered(Math.floor(px), Math.floor(py));
  const strength = inSnow ? Math.max(PRINT_STRENGTH[e.surface], SNOW_PRINT_STRENGTH * Math.min(1, (snow - 0.25) / 0.35)) : PRINT_STRENGTH[e.surface];
  const life = inSnow ? SNOW_PRINT_LIFE * (1 - 0.5 * ctx.weather.mix.snow) : 1;
  // Wet mud keeps a boot's print for good (mud-marks.ts): a mark that stays, not one that fades.
  const mud = !inSnow && onMud(ctx.sim.map, px, py);
  if (mud) fx.decals.add(mudPrint(px, py, heading, rng.next()));
  else if (strength > 0 && ctx.sim.map.groundAt(px, py) === 0) fx.decals.addPrint(px, py, heading, strength, inSnow ? SNOW_PRINT_COLOR : PRINT_COLOR, rng.next(), life);
  if (!e.loud || mud || (e.surface !== "sand" && e.surface !== "earth")) return;
  const n = fx.budget(ctx.lit, e.surface === "sand" ? 3 : 2, TIER.Cosmetic);
  for (let i = 0; i < n; i++) {
    const a = heading + Math.PI + rng.range(-1.2, 1.2);
    const v = rng.range(0.2, 0.7);
    ctx.lit.spawn({ x: px, y: py, z: 0.04, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.1, 0.35), life: rng.range(0.6, 1.1), size: 0.05, sizeEnd: rng.range(0.22, 0.34), color: DUST[e.surface], alpha: rng.range(0.22, 0.34), drag: 2.5, walls: true, kind: LIT_KIND.Puff, fadeIn: 0.04 });
  }
}
