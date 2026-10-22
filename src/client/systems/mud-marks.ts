/**
 * The marks wet mud keeps (floor FLOOR.mud): a boot's print and a wheel's rut. Unlike a footprint on sand, which
 * fades (effects-decals.ts), these are marks that stay: they go into the decal map's permanent layer like blood and
 * scorch, so they cost nothing once made — no list is kept and nothing is redrawn — and the round's world reset wipes
 * them with the rest (client/round-clean.ts). The decal map is the budget: trodden mud darkens toward the hollow's
 * colour and stays there, it never piles up.
 *
 * Their shapes are render/glsl/decals.ts's (MudPrint, MudRut); the scene shapes them in light too (glsl/materials.ts
 * pressMud: a hollow's walls catch the light, its floor shines wet).
 */
import { FLOOR } from "../../sim/map-types";
import { DECAL_KIND } from "../../render/decal-layout";
import type { DecalStamp } from "../../render/frame";
import type { RGB } from "../../core/math";

/** A print's hollow and a rut's trough: wet, darker than the darkest mud. */
export const MUD_PRINT_COLOR: RGB = [0.072, 0.05, 0.03];
export const MUD_RUT_COLOR: RGB = [0.06, 0.042, 0.026];
/** How deep a print reads (its stamp's alpha), and a rut (a skid churns it deeper). */
export const MUD_PRINT_STRENGTH = 0.92;
export const MUD_RUT_STRENGTH = 0.85;
/** A rut is stamped a segment at a time, at least this long (m); a wheel that jumps further than RUT_JUMP leaves none. */
export const RUT_STEP = 0.24;
const RUT_JUMP = 2;
/** The drawn reach of a rut's ridge past its trough (m; glsl/decals.ts K_RUT). */
const RIDGE = 0.13;

/** Is the floor at (x, y) mud — and floor, not a solid's top? */
export function onMud(map: { floorAt(tx: number, ty: number): number; groundAt(x: number, y: number): number }, x: number, y: number): boolean {
  return map.floorAt(Math.floor(x), Math.floor(y)) === FLOOR.mud && map.groundAt(x, y) === 0;
}

/** A boot's print in mud at (x, y), toe along `rot`. */
export function mudPrint(x: number, y: number, rot: number, seed: number): DecalStamp {
  return { x, y, z: 0, radius: 0.24, rot, kind: DECAL_KIND.MudPrint, color: MUD_PRINT_COLOR, alpha: MUD_PRINT_STRENGTH, seed };
}

/** One wheel's rut as it goes: where its last segment ended (NaN: none yet) and how far along its path that was. */
export interface Rut {
  x: number;
  y: number;
  along: number;
}

export const newRut = (): Rut => ({ x: NaN, y: NaN, along: 0 });

/**
 * The wheel is at (x, y): the rut's next segment into `out` once it has come RUT_STEP from the last one's end. Off mud
 * (or unseen, or after a jump) the rut is broken: `onMud` false ends it, and it starts again where the wheel next
 * touches mud. `width` is the stamp's seed (0..1: the tyre's width); a skid ploughs it deeper.
 */
export function extendRut(rut: Rut, x: number, y: number, onMud: boolean, width: number, skid: boolean, out: DecalStamp[]): void {
  if (!onMud) {
    rut.x = NaN;
    return;
  }
  if (Number.isNaN(rut.x)) {
    rut.x = x;
    rut.y = y;
    return;
  }
  const dx = x - rut.x;
  const dy = y - rut.y;
  const len = Math.hypot(dx, dy);
  if (len > RUT_JUMP) {
    rut.x = x;
    rut.y = y;
    return;
  }
  if (len < RUT_STEP) return;
  const half = len / 2;
  const middle = rut.along + half;
  const w = 0.11 + 0.1 * width;
  out.push({
    x: rut.x + dx / 2,
    y: rut.y + dy / 2,
    z: 0,
    radius: Math.max(half, w * 1.1 + RIDGE),
    rot: Math.atan2(dy, dx),
    kind: DECAL_KIND.MudRut,
    color: MUD_RUT_COLOR,
    alpha: Math.min(1, MUD_RUT_STRENGTH + (skid ? 0.1 : 0)),
    seed: width,
    // The lugs' phase wraps every 2π/37 m (glsl/decals.ts): kept small so a long drive keeps its float precision.
    p: [half, middle % ((Math.PI * 2) / 37), 0, 0],
  });
  rut.x = x;
  rut.y = y;
  rut.along = middle + half;
}
