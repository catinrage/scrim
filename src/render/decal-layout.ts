/**
 * The decal map's registry (effects track), apart from render/decals.ts so
 * the stamp shaders can read it without an import cycle. render/decals.ts
 * re-exports both.
 */

/** Texels per tile (metre) of the world decal map. */
export const DECAL_RES = 16;

/**
 * Decal shapes. APPEND-ONLY. `FadeLayer` is not a shape but a control stamp:
 * "rebuild the fading layer" — the map is copied back from the permanent
 * marks, then this frame's footprints (the whole live set, at their current
 * strength) are drawn over it. Footprints never go into the permanent layer.
 */
export const DECAL_KIND = { Blood: 0, Scorch: 1, BulletHole: 2, Footprint: 3, BloodPool: 4, FadeLayer: 5 } as const;
