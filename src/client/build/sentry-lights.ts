/**
 * What burns on a sentry's head (client/build/draw-sentry.ts draws the head itself; the looks are
 * client/looks/buildings/types.ts `HeadLook`): everything of light it adds to the frame once it stands whole.
 *
 *  - **Its status lamp**: what it is doing — green at rest, amber as it reacts or holds on a lost target, red on a
 *    target, a slow red blink when it has nothing left to fire —, flaring as it makes a target out.
 *  - **Its aim laser**: a thin red line from its emitter along the gun to the first wall or to its target — a
 *    tripwire's light (client/renderers/mine-beam.ts): faint by day, bright at night, caught by smoke and mist.
 *  - **Its spotlight** (the module): a shadowed cone along the gun — the one the dark rule reads — and its glare.
 *  - **Its pilot light** (a gun whose item look pours a stream: a flame sentry's nozzle): a small flame at the
 *    nozzle's mouth while it has fuel and is not pouring, a faint warm light by night — the stream itself is the
 *    stream system's (client/systems/stream-fx.ts), from the same nozzle.
 *  - **Its charge** (a gun whose magazine refills by itself: a coil's): a glow over its top that swells as the charge
 *    gathers, its light by night, and — nearly full — streamers spitting off its rim.
 *  - **Hurt**, sparks now and then out of the head.
 *
 * Cosmetic: its own dice, nothing of the sim's.
 */
import { Rng } from "../../core/rng";
import type { SentryState } from "../../sim/build/sentry-brain";
import { SENTRY, type SentryWork, type SpotDef } from "../../sim/build/sentry-types";
import { traceLine } from "../../sim/hitscan";
import type { MountState } from "../../sim/seats/types";
import type { DrawLists, LightInput } from "../frame-builder";
import { itemAnchors, lookOf } from "../looks";
import type { HeadLook } from "../looks/buildings/types";
import type { MountFrame } from "../mounts";
import { GLOW_KIND, LIT_KIND, type FrameParticle } from "../particles";
import { laserBeam } from "../renderers/mine-beam";
import { DRAW_SCALE } from "../rig/space";
import { darkness } from "../sky";
import { fireFlicker } from "../systems/area-fire";
import { budgeted, TIER } from "../systems/effects-core";
import { SPARK, scale } from "../systems/effects-palette";
import type { ClientContext, FrameInfo } from "../system";
import type { BuildingView } from "./view";

/** The status lamp: its colours (HDR) by what the sentry is doing, its size (m). */
const LAMP = {
  rest: [0.25, 2.2, 0.5],
  wary: [2.6, 1.4, 0.15],
  on: [3.4, 0.25, 0.12],
  size: 0.03,
  halo: 0.13,
} as const;
/** A lamp's blink when its gun is empty (1/s): its head's, and its control box's. */
export const LAMP_BLINK = 1.6;
/** The spotlight: its share of its power while the sun is up, its light's priority and falloff; its glare's core and halo. */
const SPOT = { day: 0.16, priority: 3, falloff: 0.006, core: 0.34, coreAlpha: 0.75, haloAlpha: 0.09 } as const;
/** A nozzle's pilot light shows once its last pulse is this old (s): while it pours, the stream is at its mouth. */
const PILOT_AFTER = 0.12;
/** Hurt: sparks a second at its end, and from what hurt. */
const HURT = { sparks: 2.6, from: 0.3 } as const;
/** A charge's corona: from this much charge streamers spit off the rim, up to `rate` a second at full; each lives `life` s; at most `most` at once. */
const CORONA = { from: 0.55, rate: 16, life: [0.05, 0.11], most: 5, width: 0.011, halo: 0.05 } as const;

type Rgb = [number, number, number];
type ConeLight = LightInput & { color: Rgb; cone: { x: number; y: number; inner: number; outer: number } };

/** A streamer off a charged rim: which way it leaves (rad), how it kinks, how long it is (m), how old (s) and how long it lives. */
interface Streamer {
  a: number;
  bend: number;
  len: number;
  age: number;
  life: number;
}

/** What is kept for one sentry: the sparks it is owed, its lights (made once), its charge's streamers. */
interface Lit {
  owed: number;
  spot: ConeLight | null;
  pilot: (LightInput & { color: Rgb }) | null;
  glow: (LightInput & { color: Rgb }) | null;
  spit: number;
  streamers: Streamer[];
}

export interface SentryLights {
  /**
   * What burns on the head of building `v` this frame: its gun `m` at `mf`, working (`live`) or dead, the spotlight
   * it carries (`spot`, null: none), how hard its lamp flares (`alert`, 0..1), how full its charge is (`charge`, 0..1).
   */
  draw(ctx: ClientContext, frame: FrameInfo, v: Readonly<BuildingView>, work: SentryWork, st: Readonly<SentryState>, look: HeadLook, m: Readonly<MountState>, mf: Readonly<MountFrame>, live: boolean, spot: SpotDef | null, alert: number, charge: number, out: DrawLists): void;
  forget(id: number): void;
  reset(): void;
}

const glow: FrameParticle = { x: 0, y: 0, z: 0, size: 1, color: [1, 1, 1], alpha: 1, kind: GLOW_KIND.Glow };
const tint: Rgb = [1, 1, 1];
const flameTint: Rgb = [1, 1, 1];
const flame: FrameParticle = { x: 0, y: 0, z: 0, size: 1, color: flameTint, alpha: 0.95, kind: LIT_KIND.Fire, seed: 0 };

/** A glow of `color` × `k` at (x, y, z). */
function light(ctx: ClientContext, x: number, y: number, z: number, size: number, color: readonly number[], k: number, alpha = 1): void {
  tint[0] = color[0]! * k;
  tint[1] = color[1]! * k;
  tint[2] = color[2]! * k;
  glow.color = tint;
  glow.x = x;
  glow.y = y;
  glow.z = z;
  glow.size = size;
  glow.alpha = alpha;
  ctx.glow.emit(glow);
}

const core: FrameParticle & { color: Rgb } = { x: 0, y: 0, z: 0, size: 0, color: [0, 0, 0], alpha: 1, kind: LIT_KIND.Beam, dirX: 1, dirY: 0, stretch: 1, seed: 0 };
const halo: FrameParticle & { color: Rgb } = { x: 0, y: 0, z: 0, size: 0, color: [0, 0, 0], alpha: 1, kind: GLOW_KIND.Beam, dirX: 1, dirY: 0, stretch: 1, seed: 0 };

/** A streak of a corona from (ax, ay) to (bx, by) at height `z`: white-hot at its heart, `color` round it, `k` bright. */
function streak(ctx: ClientContext, ax: number, ay: number, bx: number, by: number, z: number, color: readonly number[], k: number): void {
  const len = Math.hypot(bx - ax, by - ay);
  if (len < 1e-4) return;
  for (const p of [core, halo]) {
    p.x = bx;
    p.y = by;
    p.z = z;
    p.dirX = (bx - ax) / len;
    p.dirY = (by - ay) / len;
    p.stretch = len;
  }
  // Its heart whiter than its glow.
  const top = Math.max(color[0]!, color[1]!, color[2]!, 1e-6);
  core.color[0] = 0.6 * top + 0.4 * color[0]!;
  core.color[1] = 0.6 * top + 0.4 * color[1]!;
  core.color[2] = 0.6 * top + 0.4 * color[2]!;
  core.size = CORONA.width;
  core.alpha = Math.min(1, k * 1.4);
  ctx.lit.emit(core);
  halo.color[0] = color[0]! * 0.5;
  halo.color[1] = color[1]! * 0.5;
  halo.color[2] = color[2]! * 0.5;
  halo.size = CORONA.halo;
  halo.alpha = k;
  ctx.glow.emit(halo);
}

export function sentryLights(): SentryLights {
  const kept = new Map<number, Lit>();
  const rng = new Rng(0x5e17a9);
  const litOf = (id: number): Lit => {
    let s = kept.get(id);
    if (!s) kept.set(id, (s = { owed: 0, spot: null, pilot: null, glow: null, spit: 0, streamers: [] }));
    return s;
  };
  return {
    draw(ctx, frame, v, work, st, look, m, mf, live, spot, alert, charge, out) {
      const s = litOf(v.e.id);
      const c = Math.cos(mf.yaw);
      const n = Math.sin(mf.yaw);
      const dark = darkness(ctx.settings.timeOfDay);
      /** A point of the head's frame in the world. */
      const wx = (p: { x: number; y: number }): number => mf.x + c * p.x - n * p.y;
      const wy = (p: { x: number; y: number }): number => mf.y + n * p.x + c * p.y;
      // Its status lamp.
      if (live) {
        const on = st.mode === SENTRY.track;
        const colour = st.dry ? LAMP.on : on ? LAMP.on : st.mode === SENTRY.rest ? LAMP.rest : LAMP.wary;
        const blink = st.dry ? (Math.sin(frame.time * Math.PI * 2 * LAMP_BLINK) > 0 ? 1 : 0.08) : 1;
        const k = blink * (0.6 + 0.4 * dark) * (1 + 1.6 * alert);
        light(ctx, wx(look.lamp), wy(look.lamp), look.z + look.lamp.z, LAMP.size * (1 + alert), colour, k);
        light(ctx, wx(look.lamp), wy(look.lamp), look.z + look.lamp.z, LAMP.halo, colour, k * (0.08 + 0.22 * dark));
      }
      // Its aim laser, to the first wall — or as far as its target.
      if (live && look.laser) {
        const z = look.z + look.laser.at.z;
        const x0 = wx(look.laser.at);
        const y0 = wy(look.laser.at);
        const reach = work.sense.kind === "eye" ? work.sense.range : m.aimDist;
        const wall = traceLine(ctx.sim.map, x0, y0, z, c, n, 0, reach);
        let len = wall ? wall.t : reach;
        if (st.mode !== SENTRY.rest && st.mode !== SENTRY.lost) len = Math.min(len, Math.max(0.3, Math.hypot(st.tx - x0, st.ty - y0) - Math.max(0, st.tr)));
        if (len > 0.1) laserBeam(ctx, x0, y0, c, n, len, z, look.laser.beam, frame.time, v.e.id);
      }
      // Its spotlight: the cone the dark rule reads, and its glare.
      if (spot && look.spot) {
        const x = wx(look.spot.at);
        const y = wy(look.spot.at);
        const z = look.z + look.spot.at.z;
        const l = (s.spot ??= { x: 0, y: 0, z: 0, color: [0, 0, 0], radius: spot.radius, cone: { x: 1, y: 0, inner: Math.cos(spot.inner), outer: Math.cos(spot.outer) }, shadows: true, priority: SPOT.priority, falloff: SPOT.falloff });
        const k = spot.power * (SPOT.day + (1 - SPOT.day) * dark);
        l.x = x;
        l.y = y;
        l.z = z;
        l.color[0] = spot.color[0] * k;
        l.color[1] = spot.color[1] * k;
        l.color[2] = spot.color[2] * k;
        // Pitched as the sim's (its spot's `pitch`: sim/lamps/cone.ts).
        const level = Math.cos(spot.pitch ?? 0);
        l.cone.x = c * level;
        l.cone.y = n * level;
        out.lights.add(l);
        const night = 0.3 + 0.7 * dark;
        light(ctx, x, y, z, look.spot.glare * SPOT.core, spot.color, night * SPOT.coreAlpha);
        light(ctx, x, y, z, look.spot.glare, spot.color, night * SPOT.haloAlpha);
      }
      // Its pilot light, at its nozzle's mouth.
      const pilot = live ? lookOf(m.item.def)?.stream?.pilot : undefined;
      if (pilot && m.item.mag > 0 && m.sinceShot > PILOT_AFTER) {
        const reach = (itemAnchors(m.item.def)?.muzzle ?? 0) * DRAW_SCALE.xy;
        const x = mf.x + c * (reach - 0.02);
        const y = mf.y + n * (reach - 0.02);
        const fl = fireFlicker(frame.time * 2.2, v.e.id + 5);
        flame.x = x;
        flame.y = y;
        flame.z = mf.z + 0.012;
        flame.size = pilot.size * (0.85 + 0.3 * fl);
        flameTint[0] = pilot.color[0] * (0.85 + 0.3 * fl);
        flameTint[1] = pilot.color[1];
        flameTint[2] = pilot.color[2];
        flame.seed = (frame.time * 3.1) % 1;
        ctx.lit.emit(flame);
        light(ctx, x, y, mf.z + 0.02, pilot.size * 2.4, [0.9, 0.5, 0.35], 0.3 + 0.7 * dark);
        if (dark > 0.2) {
          const l = (s.pilot ??= { x: 0, y: 0, z: 0, color: [0, 0, 0], radius: pilot.reach, shadows: false, priority: 1 });
          const k = dark * (0.75 + 0.25 * fl);
          l.x = x;
          l.y = y;
          l.z = mf.z + 0.06;
          l.color[0] = pilot.light[0] * k;
          l.color[1] = pilot.light[1] * k;
          l.color[2] = pilot.light[2] * k;
          out.lights.add(l);
        }
      }
      // Its charge gathering: a glow over its top, its light by night, and — nearly full — streamers off its rim.
      const C = look.charge;
      if (C && live && charge > 0.02) {
        const x = wx(C.at);
        const y = wy(C.at);
        const z = look.z + C.at.z;
        const fl = 0.86 + 0.14 * Math.sin(frame.time * 53 + v.e.id) * Math.sin(frame.time * 31.7);
        const k = charge * charge * fl;
        light(ctx, x, y, z, C.size * (0.3 + 0.7 * charge), C.color, k * (0.3 + 0.7 * dark));
        light(ctx, x, y, z, C.size * 0.28, C.color, k * 1.5);
        if (dark > 0.15) {
          const l = (s.glow ??= { x: 0, y: 0, z: 0, color: [0, 0, 0], radius: C.reach, shadows: false, priority: 1 });
          l.x = x;
          l.y = y;
          l.z = z + 0.1;
          l.color[0] = C.color[0] * k * dark * 0.5;
          l.color[1] = C.color[1] * k * dark * 0.5;
          l.color[2] = C.color[2] * k * dark * 0.5;
          out.lights.add(l);
        }
        const dt = Math.min(frame.dt, 0.1);
        if (charge > CORONA.from) {
          s.spit += dt * CORONA.rate * ((charge - CORONA.from) / (1 - CORONA.from));
          for (; s.spit >= 1; s.spit--) {
            if (s.streamers.length >= CORONA.most) continue;
            s.streamers.push({ a: rng.range(0, Math.PI * 2), bend: rng.range(-0.9, 0.9), len: C.corona * rng.range(0.5, 1), age: 0, life: rng.range(CORONA.life[0], CORONA.life[1]) });
          }
        }
        for (let i = s.streamers.length - 1; i >= 0; i--) {
          const t = s.streamers[i]!;
          t.age += dt;
          if (t.age >= t.life) {
            s.streamers.splice(i, 1);
            continue;
          }
          // From the rim out, kinked once.
          const a0 = t.a + t.bend * 0.5;
          const a1 = t.a - t.bend;
          const x0 = mf.x + Math.cos(t.a) * C.rim;
          const y0 = mf.y + Math.sin(t.a) * C.rim;
          const x1 = x0 + Math.cos(a0) * t.len * 0.55;
          const y1 = y0 + Math.sin(a0) * t.len * 0.55;
          const fade = 1 - t.age / t.life;
          streak(ctx, x0, y0, x1, y1, look.z, C.color, fade);
          streak(ctx, x1, y1, x1 + Math.cos(a1) * t.len * 0.45, y1 + Math.sin(a1) * t.len * 0.45, look.z - 0.03, C.color, fade * 0.8);
        }
      } else if (s.streamers.length > 0) s.streamers.length = 0;
      // Hurt: sparks out of the head, now and then.
      if (live && v.hurt > HURT.from) {
        s.owed += Math.min(frame.dt, 0.1) * HURT.sparks * v.hurt;
        if (s.owed >= 1) {
          s.owed = 0;
          const k = budgeted(ctx.glow, 5 + Math.floor(rng.range(0, 6)), TIER.Cosmetic);
          const sx = mf.x + c * rng.range(-0.25, 0.15);
          const sy = mf.y + n * rng.range(-0.25, 0.15);
          for (let i = 0; i < k; i++) {
            const a = rng.range(0, Math.PI * 2);
            const sp = rng.range(1, 4.5);
            ctx.glow.spawn({ x: sx, y: sy, z: look.z + 0.2, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz: rng.range(0.5, 3), life: rng.range(0.15, 0.45), size: rng.range(0.012, 0.024), color: scale(SPARK, rng.range(0.7, 1.3)), kind: GLOW_KIND.Spark, stretch: 0.03, gravity: 9.8, drag: 1.2 });
          }
          light(ctx, sx, sy, look.z + 0.22, 0.3, SPARK, 0.5);
        }
      }
    },
    forget(id) {
      kept.delete(id);
    },
    reset() {
      kept.clear();
    },
  };
}
