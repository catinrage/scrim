/**
 * The looks of the scripts' effect recipes (sim/content/script-media.ts SCRIPT_EFFECTS names them): each a few layers of
 * the particles every other look uses, and for the ability recipes a flash of light and a ring of warped air. A
 * script may colour a recipe (`MediaOptions.color`); `scale` stretches its every size, reach and speed. Drawn by
 * client/systems/effects-script.ts. Cosmetic only: no damage, collision, concealment or noise.
 *
 * APPEND-ONLY, as the registry of ids is.
 */
import { GLOW_KIND, LIT_KIND } from "../particles";
import { Registry } from "../../sim/registry";
import type { Rgb } from "../rig/skins";

/** One layer: `count` particles of one kind, laid out by `spread`. */
export interface EffectLayer {
  readonly layer: "glow" | "lit";
  readonly kind: number;
  readonly count: number;
  readonly life: number;
  readonly size: number;
  readonly sizeEnd: number;
  /** m/s outward (radial), upward drift (vz), and how it falls (gravity). */
  readonly speed: number;
  readonly vz: number;
  readonly gravity: number;
  readonly alpha: number;
  /**
   * Where its particles start: "point" (all at the centre, flung out round it), "disc" (scattered over a disc of
   * `reach` m, rising), "ring" (on a circle of `reach` m), "line" (along the line to `tx`, `ty`).
   */
  readonly spread: "point" | "disc" | "ring" | "line";
  readonly reach?: number;
  /** Its colour against the recipe's (× the recipe's colour: above 1 for a white-hot core); absent: 1. */
  readonly tint?: number;
  /** White mixed into its colour (0..1): a core hotter than its edge. */
  readonly white?: number;
  /** Height above the ground (m). */
  readonly z?: number;
  readonly stretch?: number;
  readonly drag?: number;
  readonly swirl?: number;
}

export interface EffectLook {
  readonly id: string;
  /** Its colour unless the script gives one (linear). */
  readonly color: Rgb;
  readonly layers: readonly EffectLayer[];
  /** A flash of light: its reach (m), brightness, life (s). */
  readonly light?: { readonly radius: number; readonly strength: number; readonly life: number };
  /** A ring of warped air racing out: its reach (m), strength, life (s). */
  readonly shock?: { readonly radius: number; readonly strength: number; readonly life: number };
}

const G = (kind: number, o: Partial<EffectLayer> & Pick<EffectLayer, "count" | "life" | "size">): EffectLayer => ({ layer: "glow", kind, sizeEnd: o.size, speed: 0, vz: 0, gravity: 0, alpha: 1, spread: "point", ...o });

export const SCRIPT_EFFECT_LOOKS = new Registry<EffectLook>("script effect look").add(
  { id: "ring", color: [1, 0.72, 0.2], layers: [G(GLOW_KIND.Ring, { count: 1, life: 0.6, size: 0.15, sizeEnd: 2 })] },
  { id: "smokePuff", color: [0.5, 0.48, 0.43], layers: [{ layer: "lit", kind: LIT_KIND.Smoke, count: 1, life: 1.4, size: 0.2, sizeEnd: 0.9, speed: 0, vz: 0.4, gravity: 0, alpha: 0.4, spread: "point" }] },
  { id: "sparks", color: [1, 0.65, 0.15], layers: [G(GLOW_KIND.Spark, { count: 12, life: 0.45, size: 0.025, speed: 2, vz: 1, gravity: 5 })] },
  // ------------------------------------------------------------------ the ability recipes (hero games)
  {
    id: "burst", color: [0.9, 0.55, 1.6],
    layers: [
      G(GLOW_KIND.Star, { count: 1, life: 0.22, size: 0.9, sizeEnd: 0.5, tint: 2.4, white: 0.4, z: 1 }),
      G(GLOW_KIND.Ring, { count: 1, life: 0.45, size: 0.2, sizeEnd: 1.7, tint: 1.3, z: 0.1 }),
      G(GLOW_KIND.Spark, { count: 16, life: 0.5, size: 0.03, speed: 3.6, vz: 1.4, gravity: 6, tint: 1.8, white: 0.3, z: 0.9 }),
      G(GLOW_KIND.Glow, { count: 1, life: 0.35, size: 0.7, sizeEnd: 1.4, tint: 0.8, z: 0.8 }),
    ],
    light: { radius: 6, strength: 3, life: 0.35 }, shock: { radius: 2.4, strength: 0.4, life: 0.35 },
  },
  {
    id: "blink", color: [0.75, 0.35, 1.5],
    layers: [
      G(GLOW_KIND.Streak, { count: 12, life: 0.28, size: 0.05, speed: 6, vz: 0, tint: 1.6, white: 0.35, z: 0.9, stretch: 0.5, drag: 7 }),
      G(GLOW_KIND.Glow, { count: 1, life: 0.3, size: 1.1, sizeEnd: 0.2, tint: 1.4, white: 0.2, z: 0.9 }),
      G(GLOW_KIND.Ring, { count: 1, life: 0.35, size: 1.4, sizeEnd: 0.15, tint: 1.6, z: 0.08 }),
      G(GLOW_KIND.Star, { count: 2, life: 0.4, size: 0.05, speed: 0.4, vz: 0.6, spread: "disc", reach: 0.5, tint: 2, white: 0.5, z: 1.1 }),
    ],
    light: { radius: 5, strength: 2.4, life: 0.3 },
  },
  {
    id: "shockwave", color: [1.2, 0.6, 0.25],
    layers: [
      G(GLOW_KIND.Front, { count: 1, life: 0.6, size: 0.3, sizeEnd: 5, tint: 1.4, z: 0.15, stretch: 0.09 }),
      G(GLOW_KIND.Ring, { count: 1, life: 0.4, size: 0.4, sizeEnd: 3.2, tint: 0.9, z: 0.08 }),
      G(GLOW_KIND.Spark, { count: 20, life: 0.55, size: 0.03, speed: 5, vz: 0.8, gravity: 4, tint: 1.6, z: 0.4 }),
    ],
    light: { radius: 9, strength: 2.6, life: 0.4 }, shock: { radius: 5, strength: 0.7, life: 0.45 },
  },
  {
    id: "motes", color: [0.35, 1.3, 0.55],
    layers: [
      G(GLOW_KIND.Glow, { count: 14, life: 1.1, size: 0.07, sizeEnd: 0.02, vz: 1.2, spread: "disc", reach: 0.8, tint: 1.6, white: 0.25, z: 0.3, drag: 1.5 }),
      G(GLOW_KIND.Star, { count: 3, life: 0.8, size: 0.09, sizeEnd: 0.03, vz: 0.9, spread: "disc", reach: 0.6, tint: 2, white: 0.4, z: 0.6 }),
      G(GLOW_KIND.Ring, { count: 1, life: 0.7, size: 0.3, sizeEnd: 1.1, tint: 0.8, z: 0.06 }),
    ],
    light: { radius: 3.5, strength: 1.2, life: 0.6 },
  },
  {
    id: "aura", color: [1.3, 1, 0.35],
    layers: [
      G(GLOW_KIND.Front, { count: 1, life: 0.9, size: 0.4, sizeEnd: 1.6, tint: 1.2, z: 0.1, stretch: 0.07 }),
      G(GLOW_KIND.Glow, { count: 8, life: 0.9, size: 0.05, sizeEnd: 0.02, vz: 1.6, spread: "ring", reach: 0.9, tint: 1.5, white: 0.2, z: 0.2, drag: 2 }),
    ],
    light: { radius: 3, strength: 1, life: 0.6 },
  },
  {
    id: "shield", color: [0.4, 0.8, 1.6],
    layers: [
      G(GLOW_KIND.Ring, { count: 1, life: 0.7, size: 1.15, sizeEnd: 1.3, tint: 1.5, z: 0.06 }),
      G(GLOW_KIND.Front, { count: 1, life: 0.5, size: 0.9, sizeEnd: 1.3, tint: 1, z: 0.6, stretch: 0.12 }),
      G(GLOW_KIND.Star, { count: 6, life: 0.6, size: 0.06, sizeEnd: 0.02, vz: 0.5, spread: "ring", reach: 0.75, tint: 2, white: 0.4, z: 1 }),
    ],
    light: { radius: 3.5, strength: 1.4, life: 0.45 },
  },
  {
    id: "embers", color: [1.6, 0.55, 0.12],
    layers: [
      G(GLOW_KIND.Flame, { count: 3, life: 0.45, size: 0.25, sizeEnd: 0.5, vz: 1, spread: "disc", reach: 0.4, tint: 1.2, z: 0.3 }),
      G(GLOW_KIND.Spark, { count: 14, life: 0.9, size: 0.025, speed: 1.2, vz: 2.2, gravity: -0.4, spread: "disc", reach: 0.6, tint: 1.8, z: 0.4, swirl: 3, drag: 1 }),
    ],
    light: { radius: 4, strength: 1.6, life: 0.5 },
  },
  {
    id: "trail", color: [0.4, 1.1, 1.7],
    layers: [
      G(GLOW_KIND.Glow, { count: 12, life: 0.5, size: 0.35, sizeEnd: 0.05, spread: "line", tint: 1, z: 0.8 }),
      G(GLOW_KIND.Spark, { count: 14, life: 0.45, size: 0.025, speed: 1.4, vz: 1, gravity: 3, spread: "line", tint: 1.8, white: 0.3, z: 0.7 }),
    ],
  },
  {
    id: "beam", color: [1.6, 1.3, 0.6],
    layers: [
      G(GLOW_KIND.Glow, { count: 18, life: 0.3, size: 0.18, sizeEnd: 0.06, spread: "line", tint: 1.8, white: 0.45, z: 1 }),
      G(GLOW_KIND.Star, { count: 2, life: 0.25, size: 0.4, sizeEnd: 0.2, tint: 2, white: 0.5, z: 1 }),
    ],
    light: { radius: 4, strength: 1.5, life: 0.25 },
  },
  {
    id: "telegraph", color: [1.6, 0.25, 0.12],
    layers: [
      G(GLOW_KIND.Ring, { count: 1, life: 0.6, size: 1, sizeEnd: 1, tint: 1.3, z: 0.05 }),
      G(GLOW_KIND.Front, { count: 1, life: 0.6, size: 1, sizeEnd: 0.15, tint: 0.7, z: 0.05, stretch: 0.06 }),
    ],
  },
  {
    id: "sigil", color: [0.5, 1.2, 0.5],
    layers: [
      G(GLOW_KIND.Ring, { count: 1, life: 1.1, size: 0.55, sizeEnd: 0.6, tint: 1.1, z: 0.04 }),
      G(GLOW_KIND.Star, { count: 1, life: 0.9, size: 0.22, sizeEnd: 0.12, tint: 1.6, white: 0.3, z: 0.1 }),
    ],
  },
);
