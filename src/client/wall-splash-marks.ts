/**
 * What runs from a spatter on a wall (effects track; pure, but for the random
 * source): drips down the face from the pattern's thickest part, and the
 * blood gathered on the floor at the wall's foot. client/wall-splash.ts plans
 * the pattern; client/systems/effects-wall-blood.ts stamps both.
 */
import { runsAlongY, sideNormal } from "../render/face-layout";
import type { FaceSpan, SplashLook, SplashPattern } from "./wall-splash";

/** A drip down a face: where it starts (u across the face, z), how far it runs, its half width; it stops at `bottom`. */
export interface Drip {
  face: FaceSpan;
  u: number;
  top: number;
  length: number;
  width: number;
  bottom: number;
}

/**
 * The drips running from a pattern's thickest part (`rand` gives 0..1): on
 * the faces it covers, above where anything shadows it, clear of the face's
 * top and bottom edges.
 */
export function planDrips(pattern: SplashPattern, look: SplashLook, strength: number, rand: () => number): Drip[] {
  const out: Drip[] = [];
  const n = Math.round((look.drips[0] + (look.drips[1] - look.drips[0]) * rand()) * strength);
  for (let k = 0; k < n * 3 && out.length < n; k++) {
    const along = pattern.cu + (rand() - 0.5) * pattern.radius * 1.2;
    const z = pattern.cz + (rand() - 0.65) * pattern.radius * 0.8;
    const face = pattern.faces.find((f) => along >= f.start && along < f.start + 1);
    if (!face || z < face.bottom + 0.06 || z > face.top - 0.03 || z < pattern.zMin) continue;
    const length = (look.dripLength[0] + (look.dripLength[1] - look.dripLength[0]) * rand()) * (0.55 + 0.45 * strength);
    out.push({ face, u: along - face.start, top: z, length, width: look.dripWidth * (0.7 + 0.6 * rand()), bottom: face.bottom });
  }
  return out;
}

/**
 * Blood gathered on the floor at the foot of a pattern's wall: centred a hair
 * in front of the face, so the half of the mark inside the wall (another
 * height) is dropped and it meets the wall along a straight edge.
 */
export interface FootMark {
  x: number;
  y: number;
  /** The ground in front of the face. */
  z: number;
  /** Along the wall. */
  rot: number;
  face: FaceSpan;
}

/** Where the blood that runs down a pattern's wall gathers (under its centre, on a face it covers), or null. */
export function footOf(pattern: SplashPattern): FootMark | null {
  let face: FaceSpan | null = null;
  let best = Infinity;
  for (const f of pattern.faces) {
    const d = Math.abs(Math.min(Math.max(pattern.cu, f.start + 0.1), f.start + 0.9) - pattern.cu);
    if (d < best) {
      best = d;
      face = f;
    }
  }
  if (!face) return null;
  const along = Math.min(Math.max(pattern.cu, face.start + 0.1), face.start + 0.9);
  const alongY = runsAlongY(pattern.side);
  const [nx, ny] = sideNormal(pattern.side);
  const x = (alongY ? pattern.plane : along) + nx * 0.01;
  const y = (alongY ? along : pattern.plane) + ny * 0.01;
  return { x, y, z: face.bottom, rot: alongY ? Math.PI / 2 : 0, face };
}
