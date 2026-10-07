/**
 * Launchers (effects track; Phase 5: the RPG-7, the M32 MGL), as each
 * launcher's look says (`ItemLook.launcher`):
 *
 *  - a round leaving (the sim's `launch`): the flash out of the muzzle — a
 *    star and a ball of fire, the RPG's a long tongue of flame — its warm
 *    light (shadowed; by day the sun drowns most of it), sparks, a puff of
 *    smoke rolling forward off the muzzle (the M32's thump), and for the
 *    local player a kick back along the shot and a shake;
 *  - a recoilless tube's backblast (the sim's `backblast`): a flash and flame
 *    out of the tube's end, a hot light behind the shooter, a cone of grey
 *    smoke and ground dust blown out behind that slows and billows, drifting
 *    on the wind, and a scorch on the ground. A wall inside its reach stops it
 *    (the particles meet the wall) and throws it back and to the sides —
 *    more the nearer the wall — and, thrown back at the shooter (`reflected`),
 *    engulfs him; a small warp ring where it leaves. When the cloud it leaves
 *    is smoke in the sim (its `BackblastDef.smoke`: drawn as a smoke grenade's
 *    cloud is, client/systems/effects-clouds.ts), its gas here is only the jet
 *    out of the tube — gone in well under a second —, so smoke is not drawn
 *    twice; the dust it raises stays.
 *
 * An enemy's launch or backblast the local eye cannot see shows only its
 * light (as a blast's light always shows); the particles are hidden.
 */
import type { RGB } from "../../core/math";
import type { SimEventMap } from "../../sim/events";
import { DECAL_KIND } from "../../render/decals";
import { ITEMS } from "../../sim/content";
import { lookOf } from "../looks";
import { GLOW_KIND, LIT_KIND } from "../particles";
import { muzzleAnchor } from "../rig/anchors";
import { keepLightOut } from "../rig/draw";
import { drift } from "./effects-blasts";
import { PRIORITY, TIER, type FxEnv } from "./effects-core";
import { DUST, FLASH_LIGHT, FLASH_SPRITE, SCORCH, SPARK, scale } from "./effects-palette";

/** How long the launch's flash and its fire last (s). */
const FLASH_LIFE = 0.07;
/** The backblast's flash light (HDR, × the look's power) and how long it lasts. */
const BLAST_LIGHT: RGB = [2.6, 1.5, 0.6];
/** The propellant smoke's albedo: a warm grey, dust mixed in. */
const PROPELLANT: RGB = [0.5, 0.47, 0.42];
/** A launcher's muzzle smoke: pale grey. */
const MUZZLE_SMOKE: RGB = [0.66, 0.65, 0.63];
/** The share of its lives a backblast's gas keeps when the cloud it leaves is the sim's (`BackblastDef.smoke`): the jet alone. */
const GAS_JET = 0.15;

/** How long a backblast's gas lingers (× its lives): only the jet when its cloud is smoke in the sim, else all of it. */
function gasLife(item: string): number {
  const fire = ITEMS.find(item)?.fire;
  return fire?.kind === "projectile" && fire.backblast?.smoke ? GAS_JET : 1;
}

/** A round left a launcher: its flash, light, sparks and smoke; the local shooter's kick and shake. */
export function onLaunch(fx: FxEnv, e: SimEventMap["launch"]): void {
  const look = lookOf(e.item)?.launcher;
  if (!look) return;
  fx.count("launch");
  const { ctx, rng } = fx;
  const s = ctx.sim.soldier(e.soldierId);
  const angle = Math.atan2(e.vy, e.vx);
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  if (s && s.id === ctx.localId) {
    ctx.camera.kick(-dx * look.kick, -dy * look.kick);
    ctx.camera.shake(look.shake);
  }
  // The flash at the drawn muzzle (the rig's), unless a wall pulled the sim's muzzle in closer.
  const m = s ? muzzleAnchor(s, e.item, angle) : null;
  const simReach = s ? Math.hypot(e.x - s.x, e.y - s.y) : 0;
  const mx = !m || simReach < 0.5 ? e.x : m.x;
  const my = !m || simReach < 0.5 ? e.y : m.y;
  const mz = m ? m.z : e.z;
  // The light: by day the sun drowns most of it, at night it lights the yard.
  const power = look.light * (0.22 + 0.78 * fx.dark);
  const at = { x: mx + dx * 0.15, y: my + dy * 0.15, z: mz };
  if (s) keepLightOut(ctx.sim.map, s.x, s.y, at);
  fx.lights.add({ ...at, color: scale(FLASH_LIGHT, power), radius: look.reach, shadows: true, priority: PRIORITY.muzzle + 1, life: FLASH_LIFE * 1.6, hold: 0.3 });
  if (fx.hidden(s ? fx.sideOf(s.id) : null, mx, my, e.z)) return;
  const glow = ctx.glow;
  const k = rng.range(0.9, 1.1);
  const hot = k * (0.75 + 0.25 * fx.dark);
  const reach = look.flash * (1 + look.stretch);
  ctx.lit.spawn({ x: mx + dx * reach * 0.1, y: my + dy * reach * 0.1, z: mz, life: FLASH_LIFE, size: look.flash * k, color: scale(FLASH_SPRITE, hot), alpha: 0.95, kind: LIT_KIND.Flare, angle, stretch: look.stretch, fadeIn: 1e-4, fadeOut: FLASH_LIFE * 0.6 });
  glow.spawn({ x: mx, y: my, z: mz, life: FLASH_LIFE, size: look.flash * 1.4 * k, color: scale(FLASH_SPRITE, 0.12 + 0.25 * fx.dark), kind: GLOW_KIND.Star, angle, stretch: look.stretch, fadeIn: 1e-4, fadeOut: FLASH_LIFE * 0.6 });
  // A ball of fire rolling out after the round, cooling as it slows.
  const balls = fx.budget(ctx.lit, Math.round(2 + look.flash * 6), TIER.Normal);
  for (let i = 0; i < balls; i++) {
    const v = rng.range(4, 12) * look.flash * 2;
    const a = angle + rng.range(-0.25, 0.25);
    const life = rng.range(0.08, 0.16);
    const I = rng.range(2.4, 3.2);
    ctx.lit.spawn({ x: mx, y: my, z: mz, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(-0.2, 0.4), life, size: look.flash * rng.range(0.35, 0.55), sizeEnd: look.flash * rng.range(0.7, 1.0), color: [I, I * 0.5, I * 0.18], alpha: 1, drag: 9, kind: LIT_KIND.Fire, walls: true, restitution: 0.2, fadeIn: 1e-3, fadeOut: life });
  }
  const sparks = fx.budget(glow, Math.round(4 + look.flash * 10), TIER.Cosmetic);
  for (let i = 0; i < sparks; i++) {
    const a = angle + rng.range(-0.4, 0.4);
    const v = rng.range(6, 14);
    glow.spawn({ x: mx, y: my, z: mz, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(-0.4, 1.2), life: rng.range(0.06, 0.16), size: 0.02, color: SPARK, walls: true, kind: GLOW_KIND.Spark, stretch: 0.03, drag: 5 });
  }
  // Smoke rolling forward off the muzzle and spreading, then drifting on the wind.
  const D = drift(ctx);
  const puffs = fx.budget(ctx.lit, look.smoke, TIER.Normal);
  for (let i = 0; i < puffs; i++) {
    const a = angle + rng.range(-0.7, 0.7);
    const v = rng.range(0.8, 3.2);
    const life = rng.range(1.4, 2.6);
    ctx.lit.spawn({ x: mx + dx * rng.range(0, 0.3), y: my + dy * rng.range(0, 0.3), z: mz + rng.range(-0.05, 0.08), vx: Math.cos(a) * v + D.x, vy: Math.sin(a) * v + D.y, vz: rng.range(0.1, 0.5), life, size: rng.range(0.1, 0.18), sizeEnd: rng.range(0.6, 1.0), color: scale(MUZZLE_SMOKE, rng.range(0.9, 1.08)), alpha: rng.range(0.3, 0.5), drag: 2.4, walls: true, restitution: 0, kind: LIT_KIND.Smoke, fadeIn: 0.03, fadeOut: life * 0.7 });
  }
}

/** A tube's backblast: flame, light, smoke and dust out of its back, off a wall behind it, and a scorch. */
export function onBackblast(fx: FxEnv, e: SimEventMap["backblast"]): void {
  const look = lookOf(e.item)?.launcher?.backblast;
  if (!look) return;
  fx.count("backblast");
  const { ctx, rng } = fx;
  const map = ctx.sim.map;
  const ux = Math.cos(e.angle);
  const uy = Math.sin(e.angle);
  const ground = map.groundAt(e.x, e.y);
  // The flash behind the shooter: never hidden, as a blast's light.
  const power = look.light * (0.3 + 0.7 * fx.dark);
  const lx = { x: e.x + ux * 0.5, y: e.y + uy * 0.5, z: e.z };
  keepLightOut(map, e.x, e.y, lx);
  fx.lights.add({ ...lx, color: scale(BLAST_LIGHT, power), radius: 8, shadows: true, priority: PRIORITY.muzzle + 1, life: 0.16, hold: 0.25 });
  fx.shocks.ring(e.x + ux * 0.6, e.y + uy * 0.6, 3.2, 0.22, 0.28);
  // How far it can blow before a wall: the gas meets it and comes back.
  const room = e.wall >= 0 ? Math.max(0.05, e.wall) : e.length;
  fx.decals.add({ x: e.x + ux * Math.min(1.2, room * 0.6), y: e.y + uy * Math.min(1.2, room * 0.6), z: ground, radius: 0.75, rot: e.angle, kind: DECAL_KIND.Scorch, color: SCORCH, alpha: 0.4, seed: rng.next() });
  if (fx.hidden(fx.sideOf(e.soldierId), e.x, e.y, e.z)) return;
  const D = drift(ctx);
  const gas = gasLife(e.item);
  const surf = map.floorSurface(Math.floor(e.x + ux * 0.8), Math.floor(e.y + uy * 0.8));
  const cone = (spread: number): number => e.angle + rng.range(-1, 1) * e.arc * spread;
  // Flame licking out of the tube's end.
  const flames = fx.budget(ctx.glow, look.flame, TIER.Normal);
  for (let i = 0; i < flames; i++) {
    const a = cone(0.8);
    const v = rng.range(8, 22);
    ctx.glow.spawn({ x: e.x, y: e.y, z: e.z + rng.range(-0.04, 0.04), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(-0.3, 0.6), life: rng.range(0.06, 0.14), size: rng.range(0.14, 0.26), sizeEnd: rng.range(0.35, 0.6), color: scale([1.6, 0.62, 0.16], 0.4 + 0.6 * fx.dark), kind: GLOW_KIND.Flame, drag: 10, walls: true, fadeIn: 1e-3 });
  }
  const fire = fx.budget(ctx.lit, Math.round(look.flame / 2), TIER.Normal);
  for (let i = 0; i < fire; i++) {
    const a = cone(0.6);
    const v = rng.range(5, 14);
    const life = rng.range(0.07, 0.14);
    const I = rng.range(2.2, 3);
    ctx.lit.spawn({ x: e.x, y: e.y, z: e.z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(-0.2, 0.3), life, size: rng.range(0.14, 0.22), sizeEnd: rng.range(0.3, 0.5), color: [I, I * 0.52, I * 0.2], alpha: 1, drag: 11, kind: LIT_KIND.Fire, walls: true, restitution: 0.1, fadeIn: 1e-3, fadeOut: life });
  }
  // The gas: grey smoke blown out along the cone, fast then billowing and slowing, then drifting on the wind.
  const smoke = fx.budget(ctx.lit, look.smoke, TIER.Vital);
  for (let i = 0; i < smoke; i++) {
    const a = cone(1);
    // Fastest along the axis: the cloud is a cone, not a disc.
    const along = 1 - (Math.abs(a - e.angle) / Math.max(1e-3, e.arc)) * 0.5;
    const v = rng.range(5, 18) * along;
    const life = rng.range(2.6, 4.8) * gas;
    // Born big (the gas expands at once), swelling slowly after.
    ctx.lit.spawn({ x: e.x, y: e.y, z: e.z + rng.range(-0.12, 0.12), vx: Math.cos(a) * v + D.x, vy: Math.sin(a) * v + D.y, vz: rng.range(-0.3, 0.5), life, size: rng.range(0.45, 0.8), sizeEnd: rng.range(1.5, 2.4), color: scale(PROPELLANT, rng.range(0.85, 1.1)), alpha: rng.range(0.6, 0.85), drag: 3.4, kind: LIT_KIND.Smoke, walls: true, restitution: 0, gravity: -0.3, fadeIn: 0.02, fadeOut: life * 0.75 });
  }
  // Dust kicked off the ground under the cone and blown out along it.
  const dust = fx.budget(ctx.lit, look.dust, TIER.Normal);
  for (let i = 0; i < dust; i++) {
    const a = cone(1.25);
    // Never inside the wall it meets (a puff born in a solid would pop out on its top).
    const d0 = rng.range(0, Math.max(0, Math.min(2.4, room - 0.2)));
    const v = rng.range(4, 12) * (1 - d0 / 3.2);
    const life = rng.range(1.6, 3);
    ctx.lit.spawn({ x: e.x + Math.cos(a) * d0, y: e.y + Math.sin(a) * d0, z: ground + rng.range(0.03, 0.35), vx: Math.cos(a) * v + D.x, vy: Math.sin(a) * v + D.y, vz: rng.range(0.3, 1.4), life, size: rng.range(0.35, 0.6), sizeEnd: rng.range(1.0, 1.6), color: scale(DUST[surf], rng.range(0.8, 1.0)), alpha: rng.range(0.6, 0.85), drag: 3.2, kind: LIT_KIND.Puff, walls: true, restitution: 0, friction: 0.9, slide: 0.5, fadeIn: 0.02, fadeOut: life * 0.8 });
  }
  if (e.wall >= 0) splash(fx, e, room, D, gas);
}

/**
 * The backblast meets a wall `room` m behind the tube's end: gas and dust splash off it to both sides and back
 * toward the shooter, the more the nearer the wall; thrown back at him (`reflected`), it engulfs him.
 */
function splash(fx: FxEnv, e: SimEventMap["backblast"], room: number, D: { x: number; y: number }, gas: number): void {
  const { ctx, rng } = fx;
  const ux = Math.cos(e.angle);
  const uy = Math.sin(e.angle);
  const hard = Math.max(0.15, 1 - room / e.length);
  // Just short of the wall, along the axis.
  const wx = e.x + ux * Math.max(0, room - 0.1);
  const wy = e.y + uy * Math.max(0, room - 0.1);
  const n = fx.budget(ctx.lit, Math.round(10 + 26 * hard), TIER.Normal);
  for (let i = 0; i < n; i++) {
    // Along the wall either way, and back off it.
    const side = rng.chance(0.5) ? 1 : -1;
    const back = rng.range(0.1, 0.9);
    const vx = -ux * back + -uy * side * (1 - back);
    const vy = -uy * back + ux * side * (1 - back);
    const len = Math.hypot(vx, vy) || 1;
    const v = rng.range(2, 9) * hard;
    const life = rng.range(1.6, 3.2) * gas;
    ctx.lit.spawn({ x: wx, y: wy, z: e.z + rng.range(-0.3, 0.3), vx: (vx / len) * v + D.x, vy: (vy / len) * v + D.y, vz: rng.range(-0.2, 0.8), life, size: rng.range(0.2, 0.35), sizeEnd: rng.range(1.0, 1.6), color: scale(PROPELLANT, rng.range(0.85, 1.05)), alpha: rng.range(0.35, 0.55), drag: 2.8, kind: LIT_KIND.Smoke, walls: true, restitution: 0, gravity: -0.3, fadeIn: 0.03, fadeOut: life * 0.7 });
  }
  if (e.reflected <= 0.15) return;
  // Thrown back at the shooter: the cloud rolls over him and on past.
  const s = ctx.sim.soldier(e.soldierId);
  if (!s) return;
  const m = fx.budget(ctx.lit, Math.round(16 * e.reflected), TIER.Normal);
  for (let i = 0; i < m; i++) {
    const a = e.angle + Math.PI + rng.range(-0.9, 0.9);
    const v = rng.range(1.5, 5) * e.reflected;
    const life = rng.range(1.4, 2.6) * gas;
    ctx.lit.spawn({ x: s.x + rng.range(-0.3, 0.3), y: s.y + rng.range(-0.3, 0.3), z: rng.range(0.4, 1.6), vx: Math.cos(a) * v + D.x, vy: Math.sin(a) * v + D.y, vz: rng.range(0, 0.6), life, size: rng.range(0.25, 0.4), sizeEnd: rng.range(1.0, 1.5), color: scale(PROPELLANT, rng.range(0.85, 1.05)), alpha: rng.range(0.3, 0.5), drag: 2.6, kind: LIT_KIND.Smoke, walls: true, restitution: 0, fadeIn: 0.04, fadeOut: life * 0.7 });
  }
}
