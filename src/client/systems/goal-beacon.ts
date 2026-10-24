/**
 * Where a Tutorial lesson is done (its marker: sim/tutorial/types.ts `LessonDef.marker`), as a beacon in the world —
 * gold light on the floor that the eye cannot miss and that is fun to run to:
 *
 * - **On the floor**: a soft pool of light, a solid inner ring that breathes, a dashed outer ring that turns, and four
 *   chevrons round it that turn the other way and bob inward — "here".
 * - **Over it**: a small gem spinning and bobbing at chest height, its hot core and a shaft of light down to the pool.
 * - **Alive**: sparks rise from the ring in a slow spiral; every PULSE s a wave of light runs out across the floor,
 *   the gem flares and a fountain of sparks spirals up; a real light at its heart lights the floor round it, swelling
 *   with each wave.
 * - **Met**: once the lesson it marks is done, a burst where it stood — a wide wave, sparks thrown out — and it is gone.
 *   A new one grows in.
 *
 * All of it glow (additive, bloomed), its colours HDR so it reads on sunlit sand as in the dark. The per-frame parts are
 * emitted afresh each frame; only the sparks and the waves are pooled. Its clock is the frame's real time: it moves
 * on a paused match too. Cosmetic only — its dice are its own.
 */
import type { RGB } from "../../core/math";
import { Rng } from "../../core/rng";
import type { LightInput } from "../frame-builder";
import { GLOW_KIND, type FrameParticle, type Particles } from "../particles";
import { budgeted, TIER } from "./effects-core";

/** How the beacon looks and moves. */
export const GOAL_BEACON = {
  gold: [1.9, 1.1, 0.22] as RGB,
  hot: [2.4, 1.75, 0.75] as RGB,
  /** The floor's parts (m): the pool, the inner ring's rim, the dashed ring and its dashes, the chevrons. */
  pool: 1.5,
  inner: 0.62,
  outer: 1.08,
  dashes: 14,
  dashFill: 0.55,
  line: 0.045,
  chevron: { r: 1.5, bob: 0.16, depth: 0.26, half: 0.2 },
  /** Turns (rad/s): the dashed ring one way, the chevrons the other, the gem fast. */
  turn: 0.55,
  counter: -0.35,
  spin: 1.6,
  /** The gem: its height and bob (m), its half size, the shaft's blobs down to the floor. */
  gem: { z: 1.05, bob: 0.1, half: 0.16, shaft: 5 },
  /** Every PULSE s a wave: out to `reach` m over `life` s. */
  pulse: 2.2,
  wave: { reach: 3.4, life: 1.05, echo: 2.3, echoLife: 1.3 },
  /** Sparks: rising from the ring (a second), in each pulse's fountain, and in the burst once it is met. */
  motes: 5,
  fountain: 9,
  burst: 30,
  /** The light at its heart: height, reach, power at rest and at a wave's peak. */
  light: { z: 0.55, radius: 3, rest: 0.22, peak: 0.6 },
  /** Seconds it takes to grow in. */
  grow: 0.45,
} as const;

const TAU = Math.PI * 2;
/** Where a streak's line fades to nothing, as a share of its half length (as own-noise.ts JOIN): streaks this far apart join evenly. */
const JOIN = 1.6;

/** How a wave's flare falls off after it (0..1): sharp, then easing out. */
export const waveFlare = (since: number): number => (since < 0 ? 0 : Math.exp(-since * 4.5));

export class GoalBeacon {
  /** Where it stands now (null: nowhere), and the floor's height there. */
  private at: { x: number; y: number; z: number } | null = null;
  private clock = 0;
  /** Seconds since it appeared, and since its last wave. */
  private age = 0;
  private sinceWave = 0;
  private owed = 0;
  private readonly rng = new Rng(0x60a1);
  private readonly tint: [number, number, number] = [0, 0, 0];
  private readonly p: FrameParticle = { x: 0, y: 0, z: 0, size: 0, color: this.tint, alpha: 1, kind: GLOW_KIND.Glow, dirX: 1, dirY: 0, stretch: 0, seed: 0 };
  /** The pool this frame's parts go to (`draw`'s). */
  private out: Particles | null = null;
  readonly light: LightInput & { color: [number, number, number] } = { x: 0, y: 0, z: 0, color: [0, 0, 0], radius: GOAL_BEACON.light.radius, shadows: false, priority: 2 };

  /** Where it is (debug, tests). */
  get where(): { readonly x: number; readonly y: number } | null {
    return this.at;
  }

  /**
   * Point it at (x, y) on a floor `z` high, or nowhere (null). Moved off a place it stood, it bursts there if the
   * lesson was `met`.
   */
  set(glow: Particles, to: { x: number; y: number; z: number } | null, met: boolean): void {
    const was = this.at;
    if (was && to && was.x === to.x && was.y === to.y) return;
    if (was && met) this.burst(glow, was);
    this.at = to ? { x: to.x, y: to.y, z: to.z } : null;
    this.age = 0;
    this.sinceWave = GOAL_BEACON.pulse - GOAL_BEACON.grow;
  }

  /** Advance its clock by `dt` real seconds: its waves and its rising sparks (pooled into `glow`). */
  update(glow: Particles, dt: number): void {
    const d = Math.min(Math.max(dt, 0), 0.1);
    this.clock += d;
    if (!this.at) return;
    this.age += d;
    this.sinceWave += d;
    if (this.sinceWave >= GOAL_BEACON.pulse) {
      this.sinceWave -= GOAL_BEACON.pulse;
      this.wave(glow, this.at);
    }
    this.owed += d * GOAL_BEACON.motes * this.grown();
    const n = budgeted(glow, Math.floor(this.owed), TIER.Cosmetic);
    this.owed -= Math.floor(this.owed);
    for (let i = 0; i < n; i++) this.mote(glow, this.at, 0.9, 0.5);
  }

  /** This frame's parts into `glow`; true when there is a light to add (`light`). */
  draw(glow: Particles): boolean {
    const at = this.at;
    if (!at) return false;
    this.out = glow;
    const B = GOAL_BEACON;
    const g = this.grown();
    // (It grows in with a little overshoot: a pop, not a fade.)
    const s = g < 1 ? g * (1 + 0.25 * Math.sin(g * Math.PI)) : 1;
    const t = this.clock;
    const flare = waveFlare(this.sinceWave);
    const breath = 0.5 + 0.5 * Math.sin(t * 3.1);
    const z = at.z + 0.05;
    // The pool and the inner ring.
    this.glow(at.x, at.y, z, B.pool * s, B.gold, (0.08 + 0.05 * breath + 0.12 * flare) * g, GLOW_KIND.Glow);
    this.glow(at.x, at.y, z, (B.inner / 0.8) * s, B.gold, (0.45 + 0.2 * breath + 0.4 * flare) * g, GLOW_KIND.Ring);
    // The dashed ring, turning.
    const dash = (TAU / B.dashes) * B.dashFill;
    for (let i = 0; i < B.dashes; i++) {
      const a = t * B.turn + (i / B.dashes) * TAU;
      this.arc(at.x, at.y, z, B.outer * s, a, a + dash, B.gold, (0.75 + 0.5 * flare) * g);
    }
    // The chevrons, the other way, bobbing inward.
    const r = (B.chevron.r + B.chevron.bob * Math.sin(t * 4)) * s;
    for (let i = 0; i < 4; i++) {
      const a = t * B.counter + (i / 4) * TAU;
      const ux = Math.cos(a);
      const uy = Math.sin(a);
      const tipX = at.x + ux * r;
      const tipY = at.y + uy * r;
      const back = r + B.chevron.depth * s;
      for (const side of [-1, 1]) {
        const wx = at.x + ux * back - uy * B.chevron.half * s * side;
        const wy = at.y + uy * back + ux * B.chevron.half * s * side;
        this.line(tipX, tipY, wx, wy, z, B.hot, (0.8 + 0.4 * flare) * g);
      }
    }
    // The gem over it: a spinning diamond, its core, the shaft down to the pool.
    const gz = at.z + (B.gem.z + B.gem.bob * Math.sin(t * 2.2)) * s;
    const half = B.gem.half * s * (1 + 0.35 * flare);
    const spin = t * B.spin;
    for (let i = 0; i < 4; i++) {
      const a0 = spin + (i / 4) * TAU;
      const a1 = spin + ((i + 1) / 4) * TAU;
      this.line(at.x + Math.cos(a0) * half, at.y + Math.sin(a0) * half, at.x + Math.cos(a1) * half, at.y + Math.sin(a1) * half, gz, B.hot, 0.95 * g);
    }
    this.glow(at.x, at.y, gz, 0.2 * s, B.hot, (0.9 + 1.2 * flare) * g, GLOW_KIND.Spark);
    this.glow(at.x, at.y, gz, 0.45 * s, B.gold, (0.18 + 0.3 * flare) * g, GLOW_KIND.Glow);
    for (let i = 1; i <= B.gem.shaft; i++) {
      const k = i / (B.gem.shaft + 1);
      this.glow(at.x, at.y, at.z + (gz - at.z) * k, 0.22 * s, B.gold, 0.08 * (1 - k * 0.5) * g, GLOW_KIND.Glow);
    }
    // Its light, swelling with each wave.
    const l = this.light;
    const power = (B.light.rest + (B.light.peak - B.light.rest) * flare) * g;
    l.x = at.x;
    l.y = at.y;
    l.z = at.z + B.light.z;
    for (let i = 0; i < 3; i++) l.color[i] = (B.gold[i]! / B.gold[0]) * power;
    return true;
  }

  clear(): void {
    this.at = null;
  }

  private grown(): number {
    return Math.min(1, this.age / GOAL_BEACON.grow);
  }

  /** One frame's glow of kind `kind` at (x, y, z). */
  private glow(x: number, y: number, z: number, size: number, color: RGB, alpha: number, kind: number): void {
    if (alpha <= 0.004) return;
    const p = this.p;
    p.x = x;
    p.y = y;
    p.z = z;
    p.size = size;
    p.kind = kind;
    p.dirX = 1;
    p.dirY = 0;
    p.stretch = 0;
    this.tint[0] = color[0] * alpha;
    this.tint[1] = color[1] * alpha;
    this.tint[2] = color[2] * alpha;
    this.out?.emit(p);
  }

  /** A line of light from (ax, ay) to (bx, by), `z` high. */
  private line(ax: number, ay: number, bx: number, by: number, z: number, color: RGB, alpha: number): void {
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 1e-4 || alpha <= 0.004) return;
    const w = GOAL_BEACON.line;
    const half = len / JOIN;
    const p = this.p;
    p.x = (ax + bx) / 2;
    p.y = (ay + by) / 2;
    p.z = z;
    p.size = w;
    p.kind = GLOW_KIND.Streak;
    p.dirX = (bx - ax) / len;
    p.dirY = (by - ay) / len;
    p.stretch = Math.max(0, half / w - 1);
    const k = Math.min(1, half / w);
    this.tint[0] = color[0] * alpha * k;
    this.tint[1] = color[1] * alpha * k;
    this.tint[2] = color[2] * alpha * k;
    this.out?.emit(p);
  }

  /** An arc of radius `r` from angle `a0` to `a1`, in short straight pieces. */
  private arc(x: number, y: number, z: number, r: number, a0: number, a1: number, color: RGB, alpha: number): void {
    const n = 3;
    for (let i = 0; i < n; i++) {
      const u = a0 + ((a1 - a0) * i) / n;
      const v = a0 + ((a1 - a0) * (i + 1)) / n;
      this.line(x + Math.cos(u) * r, y + Math.sin(u) * r, x + Math.cos(v) * r, y + Math.sin(v) * r, z, color, alpha);
    }
  }

  /** A spark rising from the ring in a spiral (`up`: its climb, m/s; `spread`: how far out from the ring it starts). */
  private mote(glow: Particles, at: { x: number; y: number; z: number }, up: number, spread: number): void {
    const a = this.rng.range(0, TAU);
    const r = GOAL_BEACON.inner + this.rng.range(0, spread);
    const life = this.rng.range(0.9, 1.6);
    const hot = this.rng.range(0, 1) < 0.35;
    glow.spawn({
      x: at.x + Math.cos(a) * r,
      y: at.y + Math.sin(a) * r,
      z: at.z + 0.1,
      vx: -Math.sin(a) * 0.5,
      vy: Math.cos(a) * 0.5,
      vz: up * this.rng.range(0.7, 1.3),
      life,
      size: this.rng.range(0.035, 0.07),
      color: hot ? GOAL_BEACON.hot : GOAL_BEACON.gold,
      alpha: 0.9,
      drag: 0.6,
      swirl: this.rng.range(2, 3.5),
      kind: GLOW_KIND.Spark,
      fadeIn: 0.12,
      fadeOut: life * 0.6,
    });
  }

  /** A wave of light across the floor, and a fountain of sparks. */
  private wave(glow: Particles, at: { x: number; y: number; z: number }): void {
    const W = GOAL_BEACON.wave;
    const z = at.z + 0.06;
    glow.spawn({ x: at.x, y: at.y, z, life: W.life, size: 0.3, sizeEnd: W.reach, color: GOAL_BEACON.gold, alpha: 0.6, kind: GLOW_KIND.Front, stretch: 0.08, fadeIn: 0.02, fadeOut: W.life * 0.8 });
    glow.spawn({ x: at.x, y: at.y, z, life: W.echoLife, size: 0.2, sizeEnd: W.echo, color: GOAL_BEACON.hot, alpha: 0.22, kind: GLOW_KIND.Front, stretch: 0.05, fadeIn: 0.12, fadeOut: W.echoLife * 0.7 });
    const n = budgeted(glow, GOAL_BEACON.fountain, TIER.Cosmetic);
    for (let i = 0; i < n; i++) this.mote(glow, at, 2.2, 0.15);
  }

  /** The lesson met: a wide wave where it stood and sparks thrown out. */
  private burst(glow: Particles, at: { x: number; y: number; z: number }): void {
    const z = at.z + 0.06;
    glow.spawn({ x: at.x, y: at.y, z, life: 0.8, size: 0.4, sizeEnd: 5, color: GOAL_BEACON.hot, alpha: 0.45, kind: GLOW_KIND.Front, stretch: 0.07, fadeIn: 0.01, fadeOut: 0.6 });
    glow.spawn({ x: at.x, y: at.y, z: z + 0.5, life: 0.3, size: 0.4, sizeEnd: 1.4, color: GOAL_BEACON.hot, alpha: 0.3, kind: GLOW_KIND.Glow, fadeIn: 0.01, fadeOut: 0.25 });
    const n = budgeted(glow, GOAL_BEACON.burst, TIER.Cosmetic);
    for (let i = 0; i < n; i++) {
      const a = this.rng.range(0, TAU);
      const speed = this.rng.range(1.5, 4.2);
      const life = this.rng.range(0.6, 1.2);
      glow.spawn({ x: at.x, y: at.y, z: z + 0.3, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, vz: this.rng.range(1.5, 3.5), life, size: this.rng.range(0.04, 0.08), color: this.rng.range(0, 1) < 0.5 ? GOAL_BEACON.hot : GOAL_BEACON.gold, gravity: 6, drag: 1.4, bounce: true, kind: GLOW_KIND.Spark, fadeIn: 0.02, fadeOut: life * 0.5 });
    }
  }
}
