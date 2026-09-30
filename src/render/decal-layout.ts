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
 *
 * Appended (wall faces): `BloodFoot` (floor map) — blood gathered at the foot
 * of a wall, a pool stretched along x, stamped on the face's plane so the
 * half inside the wall is dropped (a straight edge where it meets the wall).
 * `Face*` are face stamps (DecalStamp.face, render/face-decals.ts): a spatter
 * of blood, a drip running down, a bullet hole, a blast's soot. `BloodSmear`
 * (floor map): blood smeared along x by a body a blast shoved across the floor.
 */
export const DECAL_KIND = {
  Blood: 0,
  Scorch: 1,
  BulletHole: 2,
  Footprint: 3,
  BloodPool: 4,
  FadeLayer: 5,
  BloodFoot: 6,
  FaceSpatter: 7,
  FaceDrip: 8,
  FaceHole: 9,
  FaceScorch: 10,
  BloodSmear: 11,
  // appended (Phase 8: the vehicles) A tyre's track on soft ground (or rubber burnt onto a hard one in a skid): a strip
  // along x as long as twice its radius, its width a tyre's (radius is half its length; the stamps overlap along a
  // track), the lugs pressed into it.
  TyreMark: 12,
} as const;
