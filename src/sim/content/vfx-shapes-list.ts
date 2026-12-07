/** Runtime allowlists for data-driven custom VFX particle shapes and decal styles (Track 3). */
import type { VfxDecalStyle, VfxParticleShape } from "./vfx-shapes";

export const VFX_PARTICLE_SHAPES: readonly VfxParticleShape[] = ["spark", "orb", "smoke", "ring", "shard", "streak"] as const;
export const VFX_DECAL_STYLES: readonly VfxDecalStyle[] = ["scorch", "rune", "ring", "crack", "splat"] as const;
