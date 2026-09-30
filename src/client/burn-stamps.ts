/**
 * A burn stroke's segments as decal stamps (the burn paths round; client/burn-strokes.ts closes them, render/glsl/
 * burn-mark.ts draws them): on the floor or a block's top, one BurnLine stamp into the decal map; on a plane of wall
 * faces, a FaceBurnLine stamp on every face the segment and its haze cover (client/face-marks.ts spansOn). A spot the
 * beam was held on is a segment of no length. Also where a surface's key comes from: the floor at a height, or a
 * plane of faces. Pure: no GL.
 */
import type { RGB } from "../core/math";
import { BURN_SIZE, DECAL_KIND } from "../render/decal-layout";
import { alongOf, faceSide, facePlane } from "../render/face-layout";
import type { DecalStamp } from "../render/frame";
import type { GameMap } from "../sim/game-map";
import type { StrokeSegment } from "./burn-strokes";
import { spansOn } from "./face-marks";
import { faceStamp } from "./systems/effects-wall-blood";

/** Soot's colour (the burn look's own palette is the shader's; this is the stamp's nominal colour). */
const SOOT: RGB = [0.02, 0.018, 0.016];

/** How far past its axis (m) a segment of burn strength 1 can reach (its kerf, widened for a spot, and its haze). */
export function burnReach(size: readonly number[], spot: boolean): number {
  return (size[0]! * (spot ? 2.6 : 1) + size[2]! * (spot ? 1.3 : 1)) * 1.6;
}

/** Where a burn lies: the floor (or a block's top) at height z, or the plane of wall faces a face normal names. */
export type BurnSurface =
  | { readonly kind: "floor"; readonly key: string; readonly z: number; readonly u: number; readonly v: number }
  | { readonly kind: "face"; readonly key: string; readonly side: number; readonly plane: number; readonly u: number; readonly v: number };

/**
 * The surface a beam's end at (x, y, z) burns, its face pointing (nx, ny, nz), and where the end is on it (u, v: the
 * floor's x, y; a face's along its run and up it); null where no stroke is drawn (a body, a post, a slanted face).
 */
export function burnSurface(map: GameMap, x: number, y: number, z: number, nx: number, ny: number, nz: number): BurnSurface | null {
  if (nz > 0.5) {
    const ground = Math.max(0, map.heightAt(Math.floor(x), Math.floor(y)));
    return { kind: "floor", key: `f:${Math.round(ground * 20)}`, z: ground, u: x, v: y };
  }
  const side = faceSide(nx, ny);
  if (side < 0 || Math.abs(nz) > 0.1) return null;
  const tx = Math.floor(x - nx * 0.05);
  const ty = Math.floor(y - ny * 0.05);
  if (!(map.heightAt(tx, ty) > z)) return null;
  const plane = facePlane(side, tx, ty);
  return { kind: "face", key: `w:${side}:${plane}`, side, plane, u: alongOf(side, x, y), v: z };
}

/** A floor segment (u, v: x, y) as a BurnLine stamp at ground height z. */
export function floorBurnStamp(s: StrokeSegment, z: number): DecalStamp {
  const mx = (s.ax + s.bx) / 2;
  const my = (s.ay + s.by) / 2;
  const half = Math.hypot(s.bx - s.ax, s.by - s.ay) / 2;
  const rot = half > 1e-6 ? Math.atan2(s.by - s.ay, s.bx - s.ax) : 0;
  const c = Math.cos(rot);
  const sn = Math.sin(rot);
  // The previous segment's start in this one's frame (x along it from its middle).
  const px = s.px - mx;
  const py = s.py - my;
  const p = [half, px * c + py * sn, -px * sn + py * c, s.prev];
  return { x: mx, y: my, z, radius: half + burnReach(BURN_SIZE.floor, half < 1e-6), rot, kind: DECAL_KIND.BurnLine, color: SOOT, alpha: s.strength, seed: s.seed, p };
}

/** A face segment (u along the run, v up) on plane (side, plane) as FaceBurnLine stamps on the faces it covers. */
export function faceBurnStamps(map: GameMap, s: StrokeSegment, side: number, plane: number): DecalStamp[] {
  const spot = Math.hypot(s.bx - s.ax, s.by - s.ay) < 1e-6;
  const reach = burnReach(BURN_SIZE.face, spot);
  const u0 = Math.min(s.ax, s.bx) - reach;
  const u1 = Math.max(s.ax, s.bx) + reach;
  const z0 = Math.min(s.ay, s.by) - reach;
  const z1 = Math.max(s.ay, s.by) + reach;
  const spans = spansOn(map, side, plane, (u0 + u1) / 2, (u1 - u0) / 2, z0, z1);
  return spans.map((f) => {
    const surface = map.wallSurface(f.tx, f.ty);
    const mineral = surface === "stone" || surface === "metal" ? 1 : 0;
    const p = [s.ax - f.start, s.ay, s.bx - f.start, s.by, s.px - f.start, s.py, s.strength, s.prev, f.start, mineral, 0, 0];
    return faceStamp(DECAL_KIND.FaceBurnLine, f, [f.u0, f.u1, f.z0, f.z1], p, SOOT, s.seed, (s.ax + s.bx) / 2 - f.start, (s.ay + s.by) / 2);
  });
}
