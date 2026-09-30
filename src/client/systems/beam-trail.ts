/**
 * The hot line a laser's end leaves as it sweeps (the burn paths round; beam-burns.ts feeds it): where it has just
 * been glows — orange where it swept slowly, a duller red where it was flicked across (the spot where it is held is
 * beam-burns.ts's, white-hot) — and cools over its look's `cool` s, the charred stroke (client/burn-strokes.ts)
 * showing black through it as it fades. Drawn as additive streaks between its points (glow Streak: each spans its
 * segment and fades out over its ends, so the chain reads as one unbroken line), a hair off the floor or the face,
 * with a faint halo over the hottest stretch for the bloom; a wisp of smoke curls off it now and then while it is hot.
 * Bounded: TRAIL.points a beam, dropped oldest first.
 *
 * Cosmetic: its own RNG and the particle budget's tiers.
 */
import type { RGB } from "../../core/math";
import { Rng } from "../../core/rng";
import type { BeamLook } from "../looks";
import { GLOW_KIND, LIT_KIND, type FrameParticle, type Particles } from "../particles";
import { heatColor } from "./beam-heat";
import { budgeted, TIER } from "./effects-core";

export const TRAIL = {
  /** A new point once the end has moved this far (m). */
  step: 0.04,
  /** A move longer than this (m) between points breaks the line (the end jumped). */
  jump: 1,
  /** Points kept a beam. */
  points: 120,
  /** A fresh point's heat: `base` + `slow` × STROKE-like slowness (1 held .. 0 flicked); sweep speed (m/s) of half. */
  base: 0.35,
  slow: 0.45,
  speed: 1.5,
  /** The glowing line's size (m: its quad's half width; the bright core is about a third of it), floor and face. */
  size: 0.06,
  faceSize: 0.045,
  /** Wisps of smoke a second off a hot line. */
  wisps: 4,
} as const;

interface TrailPoint {
  x: number;
  y: number;
  z: number;
  heat: number;
  /** Joined to the point before it. */
  link: boolean;
}

interface Line {
  look: BeamLook;
  key: string | null;
  /** The face it is on (its normal: a hair off it), or 0, 0 on the floor. */
  nx: number;
  ny: number;
  points: TrailPoint[];
  wisps: number;
}

const SMOKE: RGB = [0.4, 0.39, 0.38];

export class BeamTrail {
  private readonly lines = new Map<number, Line>();
  private readonly rng = new Rng(0x7a11);
  private readonly color: [number, number, number] = [0, 0, 0];
  private readonly glow: FrameParticle & { color: [number, number, number] } = { x: 0, y: 0, z: 0, size: 0, color: [0, 0, 0], alpha: 1, kind: GLOW_KIND.Streak, seed: 0 };

  /**
   * `soldierId`'s beam end is at (x, y, z) on surface `key` (null: nowhere a line is drawn, a body), its face pointing
   * (nx, ny), moving at `speed` m/s.
   */
  add(soldierId: number, look: BeamLook, key: string | null, x: number, y: number, z: number, nx: number, ny: number, speed: number): void {
    let line = this.lines.get(soldierId);
    if (!line) this.lines.set(soldierId, (line = { look, key: null, nx: 0, ny: 0, points: [], wisps: 0 }));
    line.look = look;
    if (key === null) {
      line.key = null;
      return;
    }
    const pts = line.points;
    const last = pts[pts.length - 1];
    const joined = line.key === key && last !== undefined && Math.hypot(x - last.x, y - last.y, z - last.z) <= TRAIL.jump;
    if (joined && Math.hypot(x - last.x, y - last.y, z - last.z) < TRAIL.step) return;
    line.key = key;
    line.nx = nx;
    line.ny = ny;
    const heat = TRAIL.base + TRAIL.slow * (TRAIL.speed / (TRAIL.speed + Math.max(0, speed)));
    if (pts.length >= TRAIL.points) pts.shift();
    pts.push({ x, y, z, heat, link: joined });
  }

  /** `dt` s: the line cools; the cold points at its old end go; wisps off the hot stretch. */
  update(lit: Particles, dt: number): void {
    for (const [id, line] of this.lines) {
      const pts = line.points;
      const cool = dt / Math.max(0.1, line.look.cool);
      let hot = 0;
      for (const p of pts) {
        p.heat -= cool;
        if (p.heat > 0.45) hot++;
      }
      while (pts.length > 0 && pts[0]!.heat <= 0 && (pts.length === 1 || pts[1]!.heat <= 0 || !pts[1]!.link)) pts.shift();
      if (pts.length === 0 && line.key === null) {
        this.lines.delete(id);
        continue;
      }
      if (hot === 0 || dt <= 0) continue;
      line.wisps += TRAIL.wisps * Math.min(1, hot / 12) * dt;
      const n = budgeted(lit, Math.floor(line.wisps), TIER.Cosmetic);
      line.wisps -= Math.floor(line.wisps);
      for (let i = 0; i < n; i++) this.wisp(lit, line, pts[Math.floor(this.rng.next() * pts.length)]!);
    }
  }

  /** Draw the lines (glow streaks); `seen(x, y, z)`: the fog of war lets the eye see there. How many it drew. */
  draw(glow: Particles, seen: (x: number, y: number, z: number) => boolean): number {
    let n = 0;
    const g = this.glow;
    for (const line of this.lines.values()) {
      const pts = line.points;
      const face = line.nx !== 0 || line.ny !== 0;
      const size = face ? TRAIL.faceSize : TRAIL.size;
      for (let i = 1; i < pts.length; i++) {
        const b = pts[i]!;
        if (!b.link) continue;
        const a = pts[i - 1]!;
        const h = Math.min(a.heat, b.heat);
        if (h <= 0.02) continue;
        const mx = (a.x + b.x) / 2 + line.nx * 0.012;
        const my = (a.y + b.y) / 2 + line.ny * 0.012;
        const mz = (a.z + b.z) / 2 + (face ? 0 : 0.012);
        if (!seen(mx, my, mz)) continue;
        heatColor(h, this.color, line.look.molten);
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const flat = Math.hypot(dx, dy);
        const alpha = Math.min(1, h * 2.5);
        g.x = mx;
        g.y = my;
        g.z = mz;
        g.color[0] = this.color[0];
        g.color[1] = this.color[1];
        g.color[2] = this.color[2];
        g.seed = (i * 0.137) % 1;
        if (flat < 0.01) {
          // Up or down a face: a round glow.
          g.kind = GLOW_KIND.Glow;
          g.size = size * 0.5;
          g.alpha = alpha * 0.8;
          g.dirX = 1;
          g.dirY = 0;
          g.stretch = 0;
        } else {
          // Spanning its segment, fading out over its ends into its neighbours' (the Streak is flat over 60 % of its
          // half length: at 1.6 half lengths apart two sum to one).
          const half = flat / 1.6;
          g.kind = GLOW_KIND.Streak;
          g.size = size;
          g.alpha = alpha;
          g.dirX = dx / flat;
          g.dirY = dy / flat;
          g.stretch = Math.max(-0.8, half / size - 1);
        }
        glow.emit(g);
        n++;
        // A faint halo over the hottest stretch, every other segment, for the bloom.
        if (h > 0.5 && i % 2 === 0) {
          g.kind = GLOW_KIND.Glow;
          g.size = size * 2.2;
          g.alpha = (h - 0.5) * 0.5;
          g.dirX = 1;
          g.dirY = 0;
          g.stretch = 0;
          glow.emit(g);
          n++;
        }
      }
    }
    return n;
  }

  forget(soldierId: number): void {
    const line = this.lines.get(soldierId);
    if (line) line.key = null;
  }

  clear(): void {
    this.lines.clear();
  }

  /** Points kept over every beam (debug). */
  get count(): number {
    let n = 0;
    for (const line of this.lines.values()) n += line.points.length;
    return n;
  }

  /** A wisp of smoke curling up off point p. */
  private wisp(lit: Particles, line: Line, p: TrailPoint): void {
    if (p.heat <= 0.3) return;
    const rng = this.rng;
    lit.spawn({
      x: p.x + line.nx * 0.04 + rng.range(-0.02, 0.02),
      y: p.y + line.ny * 0.04 + rng.range(-0.02, 0.02),
      z: p.z + 0.02,
      vx: line.nx * rng.range(0.05, 0.2) + rng.range(-0.05, 0.05),
      vy: line.ny * rng.range(0.05, 0.2) + rng.range(-0.05, 0.05),
      vz: rng.range(0.25, 0.55),
      life: rng.range(1.2, 2.2),
      size: rng.range(0.025, 0.04),
      sizeEnd: rng.range(0.14, 0.24),
      color: SMOKE,
      alpha: rng.range(0.08, 0.15) * Math.min(1, p.heat * 1.5),
      drag: 1.5,
      walls: true,
      kind: LIT_KIND.Puff,
      fadeIn: 0.15,
    });
  }
}
