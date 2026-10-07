/**
 * A mortar's effects (docs/tracks/emplacements.md), on the sim's events for a mounted launcher whose look says how its
 * launch looks (`MountLook.launch`: the mortar pit; a building's head's: a tube that fires by itself, client/mounts.ts
 * `launchLook`):
 *
 * - the launch: a hot flash out of the muzzle (and its light, which lights the pit at night), a thick puff of grey
 *   smoke blown up out of the tube and rolling off on the wind, a ring of dust racing out along the ground round the
 *   baseplate, and a kick of the camera for its crew;
 * - the shell coming down: once it is below STREAK.from m and falling fast, a faint streak of disturbed air behind it
 *   (its body and its shadow on the ground are the projectile renderer's); its whistle is the audio's (`incoming`);
 * - the impact: the blast is the projectile look's (a bigger HE's: effects-blasts, by its ProjectileLook.blast); a
 *   shell adds its crater — earth thrown up in a fountain, a column of dust over it, a second ring racing out, a wide
 *   scorch —; on a roof (sim/roofs.ts) no crater: the roof's grit thrown up and a puff of dust over it.
 *
 * An enemy's launch the local eye cannot see shows nothing (the fog of war). (What comes down with another sound —
 * a meteor — is drawn by its own look: client/systems/arcana/fall-fx.ts.)
 */
import type { SimEventMap } from "../../sim/events";
import { PROJECTILE } from "../../sim/projectiles/projectile";
import { friendly } from "../../sim/teams/teams";
import { onRoof } from "../../sim/roofs";
import { shownHeight } from "../altitude";
import { itemAnchors, projectileLookOf } from "../looks";
import type { LightInput } from "../frame-builder";
import { eventMount, handsOn, launchLook, mountFrame, mountNow, onGun } from "../mounts";
import { GLOW_KIND, LIT_KIND, type FrameParticle } from "../particles";
import type { Pose } from "../interpolate";
import type { ClientContext, ClientSystem } from "../system";
import { budgeted, TIER } from "./effects-core";
import { CHIPS, DUST, FLASH_LIGHT, FLASH_SPRITE, GUN_SMOKE, SCORCH, scale } from "./effects-palette";
import { DECAL_KIND } from "../../render/decal-layout";
import type { DecalStamp } from "../../render/frame";
import { ownSoldier } from "../../sim/view";

/** A tube's muzzle without an anchor (its frame, the mounts' units), and how far past its muzzle the flash and the smoke start. */
const MUZZLE = 1.28;
const PAST = 0.02;
/** The launch's flash: its life (s) and its light's reach (m). */
const FLASH = { life: 0.09, reach: 9, size: 0.55 } as const;
/** A shell's crater: its scorch's radius (m; a grenade's 1.5), the clods it throws, its dust column and ring. */
const CRATER = { scorch: 2.6, clods: 26, column: 14, ring: 40 } as const;
/** A falling shell's streak: below this height (m), falling faster than `speed` m/s. */
const STREAK = { from: 14, speed: 20 } as const;

/** An incoming shell's shadow: from this height (m) down, from `wide` to `tight` across (m), at most `alpha` dark. */
const SHADOW = { from: 40, wide: 2.4, tight: 0.5, alpha: 0.62 } as const;

const frame = mountFrame();
const at = { x: 0, y: 0, z: 0 };
const pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };
const shadow: FrameParticle = { x: 0, y: 0, z: 0, size: 1, color: [0.03, 0.025, 0.02], alpha: 0, kind: LIT_KIND.Shade };

interface Flash extends LightInput {
  age: number;
  life: number;
}

export function mortarEffectsSystem(): ClientSystem {
  const flashes: Flash[] = [];
  const offs: (() => void)[] = [];
  let rngState = 0x2545f491;
  const rand = (): number => {
    rngState ^= rngState << 13;
    rngState ^= rngState >>> 17;
    rngState ^= rngState << 5;
    return ((rngState >>> 0) % 100000) / 100000;
  };
  const range = (a: number, b: number): number => a + (b - a) * rand();

  function launch(ctx: ClientContext, e: SimEventMap["launch"]): void {
    const mount = eventMount(ctx.sim, e.mountId, e.item);
    const fx = mount ? launchLook(mount.e.def, mount.index) : undefined;
    if (!mount || !fx) return;
    const me = ownSoldier(ctx.sim, ctx.localId);
    const shooter = ctx.sim.soldier(e.soldierId);
    const own = me && shooter && friendly(ctx.sim.state, me, shooter);
    if (!own && ctx.visibility.enabled && !ctx.visibility.canSee(e.x, e.y, 1)) return;
    mountNow(mount.e, mount.index, frame);
    // Just past its muzzle, up the pitched bore (its model's muzzle anchor).
    onGun(frame, { x: (itemAnchors(e.item)?.muzzle ?? MUZZLE) + PAST, y: 0, z: 0 }, frame.pitch, at);
    const dx = Math.cos(frame.yaw) * Math.cos(frame.pitch);
    const dy = Math.sin(frame.yaw) * Math.cos(frame.pitch);
    const dz = Math.sin(frame.pitch);
    const dark = Math.max(0, Math.min(1, ctx.sim.rules.dark));
    // The flash out of the muzzle, and its light.
    ctx.lit.spawn({ x: at.x, y: at.y, z: at.z, life: FLASH.life, size: FLASH.size, color: scale(FLASH_SPRITE, 0.9 + 0.3 * dark), alpha: 0.9, kind: LIT_KIND.Flare, angle: frame.yaw, stretch: 0.4, fadeIn: 1e-4, fadeOut: FLASH.life * 0.6 });
    ctx.glow.spawn({ x: at.x, y: at.y, z: at.z, life: FLASH.life * 1.4, size: FLASH.size * 1.6, color: scale(FLASH_SPRITE, 0.15 + 0.25 * dark), kind: GLOW_KIND.Star, angle: frame.yaw, stretch: 0.3, fadeIn: 1e-4, fadeOut: FLASH.life });
    flashes.push({ x: at.x, y: at.y, z: at.z + 0.2, color: scale(FLASH_LIGHT, fx.light * (0.5 + 0.5 * dark)), radius: FLASH.reach * (1 + 0.6 * dark), shadows: true, priority: 3, age: 0, life: FLASH.life * 1.6 });
    // The smoke blown up out of the tube, rolling off.
    const puffs = budgeted(ctx.lit, fx.smoke, TIER.Normal);
    for (let i = 0; i < puffs; i++) {
      const v = range(2, 7.5);
      const spread = range(-0.35, 0.35);
      ctx.lit.spawn({
        x: at.x + range(-0.1, 0.1),
        y: at.y + range(-0.1, 0.1),
        z: at.z + range(0, 0.3),
        vx: dx * v + Math.cos(frame.yaw + Math.PI / 2) * spread * v,
        vy: dy * v + Math.sin(frame.yaw + Math.PI / 2) * spread * v,
        vz: dz * v * 0.8 + range(0.2, 0.8),
        life: range(2.2, 4.2),
        size: range(0.22, 0.4),
        sizeEnd: range(1.3, 2.2),
        color: scale(GUN_SMOKE, range(0.82, 1.05)),
        alpha: range(0.45, 0.7),
        drag: 1.8,
        kind: LIT_KIND.Smoke,
        fadeIn: 0.03,
        fadeOut: 2,
      });
    }
    // The dust ring round the baseplate.
    const surf = ctx.sim.map.floorSurface(Math.floor(frame.x), Math.floor(frame.y));
    const dust = budgeted(ctx.lit, fx.dust, TIER.Cosmetic);
    for (let i = 0; i < dust; i++) {
      const a = (i / Math.max(1, dust)) * Math.PI * 2 + range(-0.1, 0.1);
      const v = range(3, 6);
      ctx.lit.spawn({
        x: frame.x + Math.cos(a) * 0.45,
        y: frame.y + Math.sin(a) * 0.45,
        z: range(0.05, 0.2),
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        vz: range(0.1, 0.6),
        life: range(1.2, 2),
        size: range(0.2, 0.34),
        sizeEnd: range(0.8, 1.2),
        color: scale(DUST[surf], range(0.95, 1.12)),
        alpha: range(0.55, 0.75),
        drag: 3.2,
        kind: LIT_KIND.Puff,
        walls: true,
        restitution: 0,
        friction: 0.9,
        slide: 0.5,
        fadeIn: 0.02,
        fadeOut: 0.8,
      });
    }
    // The crew feels it (nobody does a tube that fires by itself: its owner may be anywhere).
    if (e.soldierId === ctx.localId && handsOn(ctx.sim, e.soldierId, e.mountId)) {
      ctx.camera.shake(0.22);
      ctx.camera.kick(-dx * 0.05, -dy * 0.05);
    }
  }

  const craters: DecalStamp[] = [];

  /** A shell's impact (its look whistles in: a mortar's): earth thrown up in a fountain, a wider dust ring, a crater. */
  function impact(ctx: ClientContext, e: SimEventMap["explode"]): void {
    if (projectileLookOf(e.def)?.incoming !== "whistle") return;
    const map = ctx.sim.map;
    // On a roof: no crater on the floor under it; what it throws up is the roof's (effects-blasts sifts the dust down).
    const roof = onRoof(map, e.x, e.y, e.z);
    const ground = roof ? e.z : map.groundAt(e.x, e.y);
    if (!roof) craters.push({ x: e.x, y: e.y, z: ground, radius: CRATER.scorch, rot: range(0, Math.PI * 2), kind: DECAL_KIND.Scorch, color: SCORCH, alpha: 0.95, seed: rand() });
    if (ctx.visibility.enabled && !ctx.visibility.canSee(e.x, e.y, 1)) return;
    const surf = roof ? "stone" : map.floorSurface(Math.floor(e.x), Math.floor(e.y));
    // The fountain: clods and grit thrown steeply up, raining back round the crater.
    const clods = budgeted(ctx.lit, CRATER.clods, TIER.Normal);
    for (let i = 0; i < clods; i++) {
      const a = range(0, Math.PI * 2);
      const v = range(1.5, 5);
      ctx.lit.spawn({ x: e.x, y: e.y, z: ground + 0.15, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: range(6, 13), life: range(2.5, 4), size: range(0.04, 0.09), color: scale(CHIPS[surf], range(0.5, 0.85)), gravity: 9.8, drag: 0.3, kind: LIT_KIND.Brick, walls: true, restitution: 0.2, friction: 0.5, slide: 9, angle: a, spin: range(-10, 10), fadeIn: 1e-4, fadeOut: 0.8 });
    }
    // A column of dust hanging over it, and a second, wider ring racing out.
    const column = budgeted(ctx.lit, CRATER.column, TIER.Cosmetic);
    for (let i = 0; i < column; i++) {
      const a = range(0, Math.PI * 2);
      const r = range(0, 1.2);
      ctx.lit.spawn({ x: e.x + Math.cos(a) * r, y: e.y + Math.sin(a) * r, z: ground + range(0.3, 2.5), vx: Math.cos(a) * range(0.3, 1.2), vy: Math.sin(a) * range(0.3, 1.2), vz: range(1.5, 4.5), life: range(3, 5.5), size: range(0.5, 0.9), sizeEnd: range(2, 3.2), color: scale(DUST[surf], range(0.7, 0.95)), alpha: range(0.5, 0.75), drag: 1.4, kind: LIT_KIND.Smoke, fadeIn: 0.08, fadeOut: 2.5 });
    }
    const ring = roof ? 0 : budgeted(ctx.lit, CRATER.ring, TIER.Cosmetic);
    for (let i = 0; i < ring; i++) {
      const a = (i / Math.max(1, ring)) * Math.PI * 2 + range(-0.06, 0.06);
      const v = range(13, 20);
      ctx.lit.spawn({ x: e.x + Math.cos(a) * 0.8, y: e.y + Math.sin(a) * 0.8, z: ground + range(0.05, 0.3), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: range(0, 0.4), life: range(1.3, 2.2), size: range(0.25, 0.4), sizeEnd: range(0.9, 1.4), color: scale(DUST[surf], range(1, 1.15)), alpha: range(0.5, 0.7), drag: 3.2, kind: LIT_KIND.Puff, walls: true, restitution: 0, friction: 0.9, slide: 0.5, fadeIn: 0.02, fadeOut: 1.1 });
    }
  }

  return {
    name: "mortar-effects",
    attach(ctx) {
      offs.push(
        ctx.sim.events.on("launch", (e) => launch(ctx, e)),
        ctx.sim.events.on("explode", (e) => impact(ctx, e)),
      );
    },
    update(ctx, f) {
      for (let i = flashes.length - 1; i >= 0; i--) {
        const l = flashes[i]!;
        l.age += f.dt;
        if (l.age >= l.life) flashes.splice(i, 1);
      }
      if (f.dt <= 0) return;
      // A shell coming down: a streak of disturbed air behind it for its last metres (on its body as drawn: under
      // the lens, client/altitude.ts).
      const camHeight = ctx.camera.view().height;
      for (const p of ctx.sim.world.all(PROJECTILE)) {
        if (p.z > STREAK.from || p.vz > -STREAK.speed || projectileLookOf(p.def)?.incoming !== "whistle") continue;
        if (ctx.visibility.enabled && !ctx.visibility.canSee(p.x, p.y, Math.min(p.z, 2))) continue;
        if (budgeted(ctx.glow, 1, TIER.Cosmetic) === 0) continue;
        ctx.glow.spawn({ x: p.x, y: p.y, z: shownHeight(p.z, camHeight) + 0.3, vx: p.vx * 0.25, vy: p.vy * 0.25, vz: p.vz * 0.25, life: 0.16, size: 0.05, stretch: 0.55, color: [1.1, 1.05, 0.98], kind: GLOW_KIND.Streak, fadeIn: 1e-4, fadeOut: 0.12 });
      }
    },
    draw(ctx, f, out) {
      // A shell coming down: its shadow gathering on the ground under it for its last seconds, darker and tighter.
      for (const p of ctx.sim.world.all(PROJECTILE)) {
        if (p.z > SHADOW.from || p.vz >= 0 || projectileLookOf(p.def)?.incoming !== "whistle") continue;
        const ground = ctx.sim.map.groundAt(p.x, p.y);
        const k = 1 - Math.max(0, Math.min(1, (p.z - ground) / SHADOW.from));
        f.interp.pose(p.id, p.x, p.y, p.z, p.angle, f.alpha, pose);
        shadow.x = pose.x;
        shadow.y = pose.y;
        shadow.z = ground + 0.02;
        shadow.size = SHADOW.wide - (SHADOW.wide - SHADOW.tight) * k;
        shadow.alpha = SHADOW.alpha * k * Math.sqrt(k);
        ctx.lit.emit(shadow);
      }
      // A shell's crater: a wide scorch and the earth it threw, stamped once.
      for (const d of craters) out.decals.push(d);
      craters.length = 0;
      for (const l of flashes) {
        const k = 1 - l.age / l.life;
        out.lights.add({ x: l.x, y: l.y, z: l.z, color: [l.color[0]! * k, l.color[1]! * k, l.color[2]! * k], radius: l.radius, shadows: l.shadows, priority: l.priority });
      }
    },
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      flashes.length = 0;
    },
  };
}
