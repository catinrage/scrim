/**
 * Marks on wall faces other than blood (effects track; pure, no GL): a bullet
 * hole where a round struck a tile's face, and the soot an HE blast leaves on
 * the faces round it (render/face-decals.ts draws both; client/systems/
 * effects-impacts.ts and effects-blasts.ts send them). A mark near a tile's
 * edge is stamped on each face of that plane it covers, so it runs on across
 * the join; only faces that show (the tile in front is lower) take one.
 */
import { clearLine } from "../sim/los";
import type { GameMap } from "../sim/game-map";
import { alongOf, faceSide, facePlane, faceTile, runsAlongY, sideNormal } from "../render/face-layout";
import type { FaceSpan } from "./wall-splash";

/** The faces of plane (side, plane) a mark covers: along ± half (world m along the run), z0..z1, where they show. */
export function spansOn(map: GameMap, side: number, plane: number, along: number, half: number, z0: number, z1: number): FaceSpan[] {
  const [nx, ny] = sideNormal(side);
  const out: FaceSpan[] = [];
  for (let i = Math.floor(along - half); i <= Math.floor(along + half); i++) {
    const [tx, ty] = faceTile(side, plane, i);
    if (!map.inBounds(tx, ty) || !map.inBounds(tx + nx, ty + ny)) continue;
    const top = map.heightAt(tx, ty);
    const bottom = map.heightAt(tx + nx, ty + ny);
    if (top <= 0 || bottom >= top - 1e-3) continue;
    const u0 = Math.max(0, along - half - i);
    const u1 = Math.min(1, along + half - i);
    const lo = Math.max(bottom, z0);
    const hi = Math.min(top, z1);
    if (u1 > u0 && hi > lo) out.push({ tx, ty, side, start: i, u0, u1, z0: lo, z1: hi, bottom, top });
  }
  return out;
}

/** A bullet hole: the faces it covers, where on the plane (along, z) and its size. */
export interface HoleMark {
  side: number;
  along: number;
  z: number;
  size: number;
  spans: FaceSpan[];
}

/**
 * Where a round that struck (x, y, z) with face normal (nx, ny) leaves its
 * hole, or null when it did not strike a tile's face (a palm's trunk, a
 * pole, a corner, a top).
 */
export function holeMark(map: GameMap, x: number, y: number, z: number, nx: number, ny: number, size: number): HoleMark | null {
  const side = faceSide(nx, ny);
  if (side < 0) return null;
  const tx = Math.floor(x - nx * 0.05);
  const ty = Math.floor(y - ny * 0.05);
  if (!(map.heightAt(tx, ty) > z)) return null;
  const along = alongOf(side, x, y);
  const spans = spansOn(map, side, facePlane(side, tx, ty), along, size, z - size, z + size);
  return spans.length > 0 ? { side, along, z, size, spans } : null;
}

/** Soot on one plane of faces round a blast. */
export interface SootMark {
  side: number;
  /** Centre (along the run, world m; height), radius (m) and strength (0..1). */
  along: number;
  z: number;
  radius: number;
  strength: number;
  spans: FaceSpan[];
}

/** How far from a face (m) a blast still blackens it, and how big its soot is right against it. */
export const SOOT = { reach: 1.9, radius: 1.5, least: 0.35 } as const;

/**
 * The soot a blast at (x, y, height z) leaves on the faces round it: on each
 * plane of faces within SOOT.reach in front of it that the blast reaches (the
 * line rule, from just over the blast to the face), centred on the blast,
 * bigger and darker the closer it is.
 */
export function sootMarks(map: GameMap, x: number, y: number, z: number): SootMark[] {
  const seen = new Set<string>();
  const out: SootMark[] = [];
  const r = Math.ceil(SOOT.reach) + 1;
  for (let ty = Math.floor(y) - r; ty <= Math.floor(y) + r; ty++) {
    for (let tx = Math.floor(x) - r; tx <= Math.floor(x) + r; tx++) {
      if (!map.inBounds(tx, ty) || map.heightAt(tx, ty) <= 0) continue;
      for (let side = 0; side < 4; side++) {
        const plane = facePlane(side, tx, ty);
        const key = `${side}:${plane}`;
        if (seen.has(key)) continue;
        const [nx, ny] = sideNormal(side);
        // In front of the face: the blast stands on its open side.
        const front = runsAlongY(side) ? (x - plane) * nx : (y - plane) * ny;
        if (front < 0.02 || front > SOOT.reach) continue;
        seen.add(key);
        const along = alongOf(side, x, y);
        const k = 1 - front / SOOT.reach;
        const radius = SOOT.least + SOOT.radius * k;
        const cz = z + 0.45;
        const spans = spansOn(map, side, plane, along, radius, cz - radius * 0.6, cz + radius * 1.7).filter((s) => {
          // The blast must reach the face: the line from over it to the face's nearest point in front of it.
          const u = Math.min(s.start + 1, Math.max(s.start, along));
          const zc = Math.min(s.top - 0.05, Math.max(s.bottom + 0.05, cz));
          const px = (runsAlongY(side) ? plane : u) + nx * 0.05;
          const py = (runsAlongY(side) ? u : plane) + ny * 0.05;
          return clearLine(map, x, y, z + 0.2, px, py, zc);
        });
        if (spans.length > 0) out.push({ side, along, z: cz, radius, strength: Math.pow(k, 0.8), spans });
      }
    }
  }
  return out;
}
