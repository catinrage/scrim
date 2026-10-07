/**
 * How a `light` work is drawn (sim/build/work-light.ts: the Floodlight Tower's lamp): the picture of the cone the
 * dark rule reads.
 *
 *  - Its light: a shadowed cone from where the sim's lamp hangs, along the building's facing, as wide and as long
 *    as the work says — what stands in it throws its shadow down the beam. By day it is on and no match for the sun.
 *  - Its lenses (the model's `light` parts) and its glare: a hot core and a wide soft halo at the head, so a lamp
 *    seen from above — from behind its housings — still reads as burning.
 *  - Its shaft: the beam in the night air, from the head down to where it meets the ground, and dust drifting
 *    through it — lit particles, bright only where the light is.
 *  - Warming up, a discharge lamp: it strikes with a stutter, then swells to full; switched off or shot out it dies
 *    at once.
 */
import { Rng } from "../../core/rng";
import { LIT, type LightState } from "../../sim/build/work-light";
import { DARK_SIGHT } from "../../sim/dark-sight";
import type { LightWork } from "../../sim/build/types";
import type { LightInput } from "../frame-builder";
import { GLOW_KIND, LIT_KIND, type FrameParticle } from "../particles";
import { darkness } from "../sky";
import { budgeted, TIER } from "../systems/effects-core";
import { planLine } from "./ghost";
import type { WorkDrawer } from "./view";

/** Its share of its power while the sun is up, its place in the light budget, and how slowly it fades down the beam. */
const BEAM = { day: 0.14, priority: 3, falloff: 0.003 } as const;
/** The glare at the head: a hot core and a soft halo (their sizes as shares of the look's `glare`, their strengths at full night), and how much of them the day leaves. */
const GLARE = { core: 0.3, coreAlpha: 1.25, halo: 1.05, haloAlpha: 0.2, day: 0.22 } as const;
/** The stutter as it strikes: below this warmth it flickers, this many times a second. */
const STRIKE = { until: 0.4, rate: 26 } as const;
/**
 * The shaft: the beam in the air, from the head down to where its middle meets the ground — glows laid along it,
 * each `step` of its own size after the last so they join into one cone: their size at the head and per metre
 * down it, their strength at the head and the share of it left at the ground.
 */
const SHAFT = { size: 0.26, grow: 0.21, step: 0.42, alpha: 0.2, end: 0.3 } as const;
/** Dust in the beam: motes a second at full night, how far down the beam they drift (m), how long (s). */
const MOTES = { rate: 16, reach: 11, life: [3, 6] as const } as const;

/** A plan's cone: its edges bright this far (m), then faint to the end of the lit pool; their half width (m). */
const PLAN = { near: 5, width: 0.022 } as const;

/** How bright the lenses burn by day, as a share of the night's. */
const LENS_DAY = 0.3;

type Rgb = [number, number, number];
type ConeLight = LightInput & { color: Rgb; cone: { x: number; y: number; inner: number; outer: number } };

const hash = (n: number): number => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};

/** How bright the lamp burns now, 0..1: its warmth, stuttering as it strikes. */
export function lampGlow(st: Readonly<LightState>, time: number, id: number): number {
  if (st.hp <= 0 || st.warm <= 0) return 0;
  if (st.warm >= 1) return 1;
  const w = st.warm * st.warm;
  if (!st.on) return w;
  return st.warm < STRIKE.until && hash(Math.floor(time * STRIKE.rate) + id * 7.3) < 0.5 ? w * 0.15 : w;
}

export function lightDrawer(): WorkDrawer<LightWork> {
  const lights = new Map<number, ConeLight>();
  /** Seconds of dust owed to each lamp. */
  const owed = new Map<number, number>();
  const rng = new Rng(0xb1d1a4);
  const glare: FrameParticle = { x: 0, y: 0, z: 0, size: 1, color: [1, 1, 1], alpha: 1, kind: GLOW_KIND.Glow };
  const tint: Rgb = [1, 1, 1];
  return {
    kind: "light",
    pose(ctx, frame, v, _work, st, anim) {
      // Its lenses: at full by night, a pale glass by day.
      anim[1] = v.whole ? lampGlow(st as LightState, frame.time, v.e.id) * (LENS_DAY + (1 - LENS_DAY) * darkness(ctx.settings.timeOfDay)) : 0;
    },
    draw(ctx, frame, v, work, st, out) {
      const lamp = v.look.lamp;
      const glow = v.whole ? lampGlow(st as LightState, frame.time, v.e.id) : 0;
      if (!lamp || glow <= 0.004) return;
      const dark = darkness(ctx.settings.timeOfDay);
      const c = Math.cos(v.angle);
      const n = Math.sin(v.angle);
      // The cone, from where the sim's lamp hangs.
      let l = lights.get(v.e.id);
      if (!l) {
        l = { x: 0, y: 0, z: 0, color: [0, 0, 0], radius: work.radius, cone: { x: 1, y: 0, inner: Math.cos(work.inner), outer: Math.cos(work.outer) }, shadows: true, priority: BEAM.priority, falloff: BEAM.falloff };
        lights.set(v.e.id, l);
      }
      const k = glow * work.power * (BEAM.day + (1 - BEAM.day) * dark);
      l.x = v.x + c * LIT.out;
      l.y = v.y + n * LIT.out;
      l.z = work.z;
      l.color[0] = work.color[0] * k;
      l.color[1] = work.color[1] * k;
      l.color[2] = work.color[2] * k;
      // Pitched down as the sim's (its work's `pitch`: sim/lamps/cone.ts), its soft edge the renderer's own.
      const level = Math.cos(work.pitch ?? 0);
      l.cone.x = c * level;
      l.cone.y = n * level;
      out.lights.add(l);
      // The glare at the head: a hot core, a soft halo.
      const hx = v.x + c * lamp.at.x - n * lamp.at.y;
      const hy = v.y + n * lamp.at.x + c * lamp.at.y;
      const night = GLARE.day + (1 - GLARE.day) * dark;
      tint[0] = work.color[0];
      tint[1] = work.color[1];
      tint[2] = work.color[2];
      glare.color = tint;
      glare.x = hx;
      glare.y = hy;
      glare.z = lamp.at.z;
      glare.size = lamp.glare * GLARE.core;
      glare.alpha = glow * night * GLARE.coreAlpha;
      ctx.glow.emit(glare);
      glare.size = lamp.glare * GLARE.halo;
      glare.alpha = glow * night * GLARE.haloAlpha;
      ctx.glow.emit(glare);
      if (dark <= 0.05) return;
      // The shaft: down the beam to the ground, one glow after another, wider and fainter as it falls.
      const ct = Math.cos(lamp.tilt);
      const reach = lamp.at.z / Math.max(0.1, Math.sin(lamp.tilt));
      for (let t = 0.15; t < reach; ) {
        const size = SHAFT.size + SHAFT.grow * t;
        const k = t / reach;
        glare.x = hx + c * ct * t;
        glare.y = hy + n * ct * t;
        glare.z = Math.max(0.05, lamp.at.z * (1 - k));
        glare.size = size;
        glare.alpha = glow * dark * SHAFT.alpha * (1 - (1 - SHAFT.end) * k);
        ctx.glow.emit(glare);
        t += size * SHAFT.step;
      }
      // Dust drifting through it: lit where the light is.
      let due = (owed.get(v.e.id) ?? 0) + Math.min(frame.dt, 0.1) * MOTES.rate * dark * glow;
      const make = budgeted(ctx.lit, Math.floor(due), TIER.Cosmetic);
      due -= Math.floor(due);
      owed.set(v.e.id, due);
      const spread = Math.tan(work.inner);
      for (let i = 0; i < make; i++) {
        const t = rng.range(1, MOTES.reach);
        const side = rng.range(-1, 1) * spread * t;
        const life = rng.range(MOTES.life[0], MOTES.life[1]);
        ctx.lit.spawn({
          x: l.x + c * t - n * side,
          y: l.y + n * t + c * side,
          z: rng.range(0.25, Math.max(0.6, work.z * (1 - t / (MOTES.reach * 1.25)))),
          vx: rng.range(-0.1, 0.1),
          vy: rng.range(-0.1, 0.1),
          vz: rng.range(-0.04, 0.07),
          life,
          size: rng.range(0.014, 0.03),
          color: [0.92, 0.88, 0.78],
          alpha: 0.6,
          drag: 0.3,
          kind: LIT_KIND.Dust,
          fadeIn: life * 0.25,
          fadeOut: life * 0.35,
        });
      }
    },
    plan(ctx, spot, work, color) {
      // The cone's two edges from where the lamp would hang: bright as far as a body is lit in it, faint beyond.
      const x = spot.x + Math.cos(spot.angle) * LIT.out;
      const y = spot.y + Math.sin(spot.angle) * LIT.out;
      const lit = work.radius * DARK_SIGHT.lamp;
      for (const side of [-1, 1]) {
        const a = spot.angle + side * work.outer;
        const dx = Math.cos(a);
        const dy = Math.sin(a);
        planLine(ctx.glow, x, y, x + dx * PLAN.near, y + dy * PLAN.near, color, 0.5, PLAN.width);
        planLine(ctx.glow, x + dx * PLAN.near, y + dy * PLAN.near, x + dx * lit, y + dy * lit, color, 0.16, PLAN.width);
      }
    },
    forget(id) {
      lights.delete(id);
      owed.delete(id);
    },
    reset() {
      lights.clear();
      owed.clear();
    },
  };
}
