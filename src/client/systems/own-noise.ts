/**
 * The local player's own noise, drawn where it is heard (docs/plan M14: "the ring you make when you run, drop
 * something or work a lock, drawn in the world at its true reach … so the player learns how far a sound carries;
 * quiet movement draws none"). The noises come from UiEvents (ui/ui-events.ts `newOwn`: the local player's loud
 * steps and its `noise` events, in a mode whose HUD asks for it); each becomes a ring on the floor:
 *
 * - its shape is the hearing rule's own answer, each way (client/noise-reach.ts): a circle in the open, held back
 *   where a wall or a shut door cuts the sound — so a thief sees that the guard behind the wall will not hear him;
 * - it runs out from the noise at one speed all round, stops where the sound stops, rests there a moment — brightest
 *   as it arrives, so the eye keeps the reach — and fades.
 *
 * Drawn as a chain of thin glow streaks along its outline (GLOW_KIND.Streak: additive, on the floor), emitted afresh
 * every frame; nothing is kept in the particle pool.
 */
import type { RGB } from "../../core/math";
import type { HearingContext, Sound } from "../../sim/perception/hearing";
import { reachOutline } from "../noise-reach";
import { GLOW_KIND, type FrameParticle, type Particles } from "../particles";

/** How a ring is drawn. */
export const OWN_RING = {
  /** Directions its outline is asked in. */
  rays: 60,
  /** How fast its front runs out (m/s), and how long it rests at its reach and takes to fade (s). */
  speed: 30,
  rest: 0.14,
  fade: 0.4,
  /** Its line: half its width (m), its colour (HDR, additive) and how strongly it is drawn on the way out, as it arrives, and at rest. */
  width: 0.085,
  color: [0.5, 0.41, 0.23] as RGB,
  out: 0.3,
  arrive: 0.72,
  held: 0.42,
  /**
   * Where the reach steps by more than this between two neighbouring directions (m, or this share of the reach there
   * if that is more) the outline is left open: a wall's shadow has an edge, not a line back toward the noise.
   */
  step: 0.6,
  stepShare: 0.12,
  /** Height over the floor (m). */
  z: 0.06,
  /** The most rings drawn at once (the oldest goes first). */
  most: 6,
} as const;

/** Where a streak's line fades to nothing, as a share of its half length (render/glsl/particles.ts: 0.6 → 1): streaks this far apart join evenly. */
const JOIN = 1.6;

interface Ring {
  x: number;
  y: number;
  /** How far it is heard each way (m), and the farthest of them. */
  radii: Float32Array;
  reach: number;
  age: number;
}

/** A ring's life (s): out to its reach, the rest, the fade. */
export const ownRingLife = (reach: number): number => reach / OWN_RING.speed + OWN_RING.rest + OWN_RING.fade;

/**
 * How strongly a ring `age` s old with reach `reach` is drawn, 0..1: steady on the way out, a flash as it arrives,
 * then held and faded.
 */
export function ownRingAlpha(age: number, reach: number): number {
  const out = reach / OWN_RING.speed;
  if (age < 0) return 0;
  if (age < out) return OWN_RING.out * Math.min(1, age / 0.05);
  const since = age - out;
  if (since < OWN_RING.rest) return OWN_RING.held + (OWN_RING.arrive - OWN_RING.held) * (1 - since / OWN_RING.rest);
  const k = 1 - (since - OWN_RING.rest) / OWN_RING.fade;
  return k <= 0 ? 0 : OWN_RING.held * k * k;
}

export class OwnNoiseRings {
  private readonly rings: Ring[] = [];
  private readonly pool: Float32Array[] = [];
  /** The streak emitted over and over, and its colour (the ring's, at this frame's strength). */
  private readonly tint: [number, number, number] = [0, 0, 0];
  private readonly p: FrameParticle = { x: 0, y: 0, z: OWN_RING.z, size: OWN_RING.width, color: this.tint, alpha: 1, kind: GLOW_KIND.Streak, dirX: 1, dirY: 0, stretch: 0, seed: 0 };

  /** Rings alive now (the debug stats, tests). */
  get count(): number {
    return this.rings.length;
  }

  /** Take the noises raised since the last frame: each becomes a ring whose shape the hearing rule gives (`ctx`: the sim). */
  take(ctx: HearingContext, fresh: Sound[]): number {
    let n = 0;
    for (const sound of fresh) {
      const radii = this.pool.pop() ?? new Float32Array(OWN_RING.rays);
      const reach = reachOutline(ctx, sound, radii);
      if (reach <= 0) {
        this.pool.push(radii);
        continue;
      }
      this.rings.push({ x: sound.x, y: sound.y, radii, reach, age: 0 });
      if (this.rings.length > OWN_RING.most) this.pool.push(this.rings.shift()!.radii);
      n++;
    }
    fresh.length = 0;
    return n;
  }

  /** Age the rings by `dt` s; those that have faded are let go. */
  update(dt: number): void {
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]!;
      r.age += dt;
      if (r.age < ownRingLife(r.reach)) continue;
      this.pool.push(r.radii);
      this.rings.splice(i, 1);
    }
  }

  /** Emit this frame's streaks into `glow`: every ring's outline as far as its front has run. */
  draw(glow: Particles): void {
    const p = this.p;
    const n = OWN_RING.rays;
    for (const r of this.rings) {
      const alpha = ownRingAlpha(r.age, r.reach);
      if (alpha <= 0.004) continue;
      const front = Math.min(r.reach, r.age * OWN_RING.speed);
      // The first point, then round: each streak lies from one direction's point to the next's.
      let ad = Math.min(front, r.radii[0]!);
      let ax = r.x + ad;
      let ay = r.y;
      for (let i = 1; i <= n; i++) {
        const a = ((i % n) / n) * Math.PI * 2;
        const d = Math.min(front, r.radii[i % n]!);
        const bx = r.x + Math.cos(a) * d;
        const by = r.y + Math.sin(a) * d;
        const len = Math.hypot(bx - ax, by - ay);
        // A step in the reach (a wall's shadow begins here): no line across it.
        const open = Math.abs(d - ad) > Math.max(OWN_RING.step, OWN_RING.stepShare * Math.max(d, ad));
        ad = d;
        if (len > 1e-4 && !open) {
          // Streaks that would be shorter than they are wide (a ring just starting) are thinned instead of piling up.
          const half = len / JOIN;
          const k = Math.min(1, half / OWN_RING.width);
          p.x = (ax + bx) / 2;
          p.y = (ay + by) / 2;
          p.dirX = (bx - ax) / len;
          p.dirY = (by - ay) / len;
          p.stretch = Math.max(0, half / OWN_RING.width - 1);
          this.tint[0] = OWN_RING.color[0] * alpha * k;
          this.tint[1] = OWN_RING.color[1] * alpha * k;
          this.tint[2] = OWN_RING.color[2] * alpha * k;
          glow.emit(p);
        }
        ax = bx;
        ay = by;
      }
    }
  }

  clear(): void {
    for (const r of this.rings) this.pool.push(r.radii);
    this.rings.length = 0;
  }
}
