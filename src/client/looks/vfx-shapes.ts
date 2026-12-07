/**
 * Visual particle shape looks for data-driven custom VFX recipes (Track 3).
 * Maps each `VfxParticleShape` to Scrim's native WebGL2 particle batch and kind without
 * hard-coding shape names in simulation or system code.
 */
import type { VfxParticleShape } from "../../sim/content/vfx-shapes";
import { GLOW_KIND, LIT_KIND } from "../particles";

export interface VfxShapeLook {
  readonly pool: "glow" | "lit" | "emissive";
  readonly glowKind?: number;
  readonly litKind?: number;
  readonly defaultEmissive: number;
  readonly alpha: number;
  readonly stretch?: number;
  readonly shard?: boolean;
}

export const VFX_SHAPE_LOOKS: Readonly<Record<VfxParticleShape, VfxShapeLook>> = {
  spark: { pool: "glow", glowKind: GLOW_KIND.Spark, defaultEmissive: 1.2, alpha: 1 },
  orb: { pool: "emissive", glowKind: GLOW_KIND.Glow, litKind: LIT_KIND.Puff, defaultEmissive: 1.2, alpha: 1 },
  smoke: { pool: "lit", litKind: LIT_KIND.Smoke, defaultEmissive: 0, alpha: 0.55 },
  ring: { pool: "glow", glowKind: GLOW_KIND.Ring, defaultEmissive: 1.2, alpha: 1 },
  shard: { pool: "lit", litKind: LIT_KIND.Slab, defaultEmissive: 0, alpha: 1, shard: true },
  streak: { pool: "glow", glowKind: GLOW_KIND.Streak, defaultEmissive: 1.2, alpha: 1, stretch: 0.45 },
};
