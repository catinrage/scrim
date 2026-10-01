/**
 * Perf stress (M6 performance pass, PLAN §9 "a perf scenario reporting frame
 * times with 16 lights, 3,000 particles and six soldiers"): tops the frame up
 * to a light and particle count so a benchmark always measures the worst case
 * the budgets allow, whatever the fight happens to produce that frame.
 *
 * Off unless `__scrim.ext.perf.stress({ lights, particles })` turns it on (the
 * perf scenario does). Lights are shadowed flickering fires scattered round
 * the point the stress was started at, below every real light in priority
 * (the FrameBuilder keeps MAX_LIGHTS, real ones first). Particles are drawn
 * for one frame at a time (`emit`), so the effects' own pools and budgets are
 * untouched: dust motes, soft puffs and sparks, the mix a firefight leaves.
 */
import type { RGB } from "../../core/math";
import { LIT_KIND, GLOW_KIND, MAX_FRAME_PARTICLES } from "../particles";
import type { ClientSystem } from "../system";
import type { LightInput } from "../frame-builder";

export interface StressConfig {
  /** Extra shadowed lights (0: off). */
  lights: number;
  /** Total particles to reach, counting the pools' own (0: off). */
  particles: number;
  /** Centre of the scatter (world). */
  x: number;
  y: number;
  /** Half extents of the scatter (m). */
  spreadX: number;
  spreadY: number;
}

/** The live stress settings (`__scrim.ext.perf.stress`). */
export const STRESS: StressConfig = { lights: 0, particles: 0, x: 0, y: 0, spreadX: 12, spreadY: 7 };

/** Below every real light (lamps are 0, flashes 2+). */
const STRESS_PRIORITY = -1;
const FIRE: RGB = [2.2, 1.1, 0.4];
const DUST: RGB = [0.78, 0.66, 0.5];
const PUFF: RGB = [0.62, 0.58, 0.54];
const SPARK: RGB = [3.2, 1.6, 0.5];

/** A fixed pseudo-random in 0..1 per (index, salt): the scatter never moves between runs. */
function hash(i: number, salt: number): number {
  let x = (i * 374761393 + salt * 668265263) | 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

export function perfStressSystem(): ClientSystem {
  const lights: LightInput[] = [];
  const colors: [number, number, number][] = [];
  return {
    name: "perf-stress",
    draw(ctx, frame, out) {
      const s = STRESS;
      for (let i = 0; i < s.lights; i++) {
        let l = lights[i];
        if (!l) {
          const color: [number, number, number] = [0, 0, 0];
          colors.push(color);
          l = { x: 0, y: 0, z: 1.1, color, radius: 5.5, shadows: true, priority: STRESS_PRIORITY };
          lights.push(l);
        }
        l.x = s.x + (hash(i, 1) * 2 - 1) * s.spreadX * 0.8;
        l.y = s.y + (hash(i, 2) * 2 - 1) * s.spreadY * 0.8;
        const flicker = 0.8 + 0.2 * Math.sin(frame.time * (7 + hash(i, 3) * 5) + i);
        const c = colors[i]!;
        c[0] = FIRE[0] * flicker;
        c[1] = FIRE[1] * flicker;
        c[2] = FIRE[2] * flicker;
        out.lights.add(l);
      }
      if (s.particles <= 0) return;
      const want = Math.max(0, s.particles - ctx.glow.count - ctx.lit.count);
      const lit = Math.min(MAX_FRAME_PARTICLES, Math.ceil(want * 0.75));
      const glow = Math.min(MAX_FRAME_PARTICLES, want - lit);
      const t = frame.time;
      for (let i = 0; i < lit; i++) {
        const puff = hash(i, 4) < 0.3;
        ctx.lit.emit({
          x: s.x + (hash(i, 5) * 2 - 1) * s.spreadX + Math.sin(t * 0.3 + i) * 0.2,
          y: s.y + (hash(i, 6) * 2 - 1) * s.spreadY,
          z: 0.2 + hash(i, 7) * 1.6,
          size: puff ? 0.35 + hash(i, 8) * 0.5 : 0.03 + hash(i, 8) * 0.06,
          color: puff ? PUFF : DUST,
          alpha: puff ? 0.35 : 0.8,
          kind: puff ? LIT_KIND.Puff : LIT_KIND.Dust,
          seed: hash(i, 9),
        });
      }
      for (let i = 0; i < glow; i++) {
        ctx.glow.emit({
          x: s.x + (hash(i, 10) * 2 - 1) * s.spreadX,
          y: s.y + (hash(i, 11) * 2 - 1) * s.spreadY,
          z: 0.3 + hash(i, 12) * 1.5,
          size: 0.04 + hash(i, 13) * 0.05,
          color: SPARK,
          alpha: 0.9,
          kind: GLOW_KIND.Spark,
          dirX: Math.cos(i),
          dirY: Math.sin(i),
          stretch: 0.02,
          seed: hash(i, 14),
        });
      }
    },
  };
}
