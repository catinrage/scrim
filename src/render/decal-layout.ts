/**
 * The decal map's registry (effects track), apart from render/decals.ts so
 * the stamp shaders can read it without an import cycle. render/decals.ts
 * re-exports both.
 */

/** Texels per tile (metre) of the world decal map. */
export const DECAL_RES = 16;
/** Hard VRAM cap for one decal layer: max side and max texels (2×RGBA8 = 8 B/texel; 8M texels = 64 MiB). */
export const DECAL_MAX_SIDE = 4096;
export const DECAL_MAX_TEXELS = 8 * 1024 * 1024;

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
  // appended (the burn paths: render/glsl/burn-mark.ts, client/burn-strokes.ts)
  // BurnLine (floor map): one segment of a laser's burn stroke — x, y its middle, rot its direction, radius its half
  // length plus the burn's reach, alpha its strength; `p` = half length, the previous segment's start (x, y in this
  // one's frame), the previous segment's strength (0: the stroke's first). Drawn as the union with the one before:
  // the stroke joins into one line. A half length of 0 is a spot the beam was held on.
  // FuelSplash (floor map): where a flamethrower's burning fuel came down, a splat long along rot (the way it flew);
  // radius its size; `p` = how elongated (1 round), how far its leading edge is flung into fingers (0..1).
  // FaceBurnLine: a segment of a laser's burn stroke on a wall face (FaceMark.p, render/glsl/face-decals.ts).
  BurnLine: 13,
  FuelSplash: 14,
  FaceBurnLine: 15,
  // appended (what comes down out of the sky: a meteor's crater, client/systems/arcana/fall-fx.ts)
  // Crater (floor map): a bowl struck into the ground, seen from above — `radius` reaches the end of its rays, `p` =
  // the bowl's own radius (m). Its colour is the ground's own dust (the earth thrown out of it: its rim and its rays);
  // its soot is the shader's. A charred heart with cracks in it, the dark of the bowl's wall, a ragged rim of thrown
  // earth, rays of earth and soot out past it. Cut at walls, as a scorch is.
  Crater: 16,
  // appended (marks wet mud keeps: client/systems/mud-marks.ts)
  // MudPrint (floor map, permanent): a boot pressed into mud, toe along x — a dark wet hollow and the pale lip of mud
  // it squeezed out round its edge. Unlike a Footprint it never fades: it is a mark that stays, until the round ends.
  // MudRut (floor map, permanent): one straight segment of a wheel's rut in mud, along x — `p` = its half length, how
  // far along the wheel's path its middle is (the lugs run on from one segment to the next). Its ends are cut square
  // so the segments of one path abut; the trough dark and wet, lugs across its floor, pale ridges heaped either side.
  MudPrint: 17,
  MudRut: 18,
} as const;

/** The burn line's half widths (m) at full strength — kerf, charred band, soot haze — on the floor map and on a face. */
export const BURN_SIZE = { floor: [0.032, 0.075, 0.22], face: [0.014, 0.045, 0.15] } as const;
