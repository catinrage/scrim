/**
 * Two-bone inverse kinematics (legs: hip → knee → ankle; arms: shoulder →
 * elbow → hand), the Warden's leg solver from Sonic Sense lifted into 3D with
 * a pole direction that says which way the middle joint bends.
 */
import { v3, type V3 } from "./vec";

export interface TwoBone {
  /** The middle joint (knee, elbow). */
  mid: V3;
  /** Where the chain ends: the target, or as close as the bones reach. */
  end: V3;
  /** True when the target was within reach. */
  reached: boolean;
}

/** Keeps the chain from locking perfectly straight (the bend direction stays defined). */
const SLACK = 1e-3;

/**
 * Solve root → mid → end with bone lengths l1, l2 toward `target`. The middle
 * joint bends toward `pole` (a direction, not a point); a pole along the
 * chain falls back to any perpendicular.
 */
export function solveTwoBone(root: V3, target: V3, l1: number, l2: number, pole: V3): TwoBone {
  // In scalars (four chains per soldier per frame): only the two joints and the result are new objects.
  const dx = target.x - root.x;
  const dy = target.y - root.y;
  const dz = target.z - root.z;
  const raw = Math.sqrt(dx * dx + dy * dy + dz * dz);
  // The chain's direction (straight down when the target sits on the root).
  const ok = raw > 1e-9;
  const ux = ok ? dx / raw : 0;
  const uy = ok ? dy / raw : 0;
  const uz = ok ? dz / raw : -1;
  const maxReach = l1 + l2 - SLACK;
  const minReach = Math.abs(l1 - l2) + SLACK;
  const dist = Math.min(Math.max(raw, minReach), maxReach);
  const reached = raw <= maxReach + 1e-9 && raw >= minReach - 1e-9;
  // Law of cosines: the foot of the middle joint along the chain, and its height off it.
  const a = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  bendInto(ux, uy, uz, pole);
  const mid = v3(root.x + ux * a + bend.x * h, root.y + uy * a + bend.y * h, root.z + uz * a + bend.z * h);
  const end = v3(root.x + ux * dist, root.y + uy * dist, root.z + uz * dist);
  return { mid, end, reached };
}

/** bendDirection's result, in scalars (reused). */
const bend = { x: 0, y: 0, z: 0 };

/** The part of `pole` perpendicular to the unit (ux, uy, uz), normalised, into `bend`. */
function bendInto(ux: number, uy: number, uz: number, pole: V3): void {
  const k = pole.x * ux + pole.y * uy + pole.z * uz;
  let px = pole.x - ux * k;
  let py = pole.y - uy * k;
  let pz = pole.z - uz * k;
  let l = Math.sqrt(px * px + py * py + pz * pz);
  if (l <= 1e-6) {
    // Parallel: any perpendicular, stable (the chain × up, or × x when the chain is near vertical).
    const up = Math.abs(uz) < 0.9;
    px = up ? uy : 0;
    py = up ? -ux : uz;
    pz = up ? 0 : -uy;
    l = Math.sqrt(px * px + py * py + pz * pz);
    if (l <= 1e-9) {
      bend.x = 1;
      bend.y = 0;
      bend.z = 0;
      return;
    }
  }
  bend.x = px / l;
  bend.y = py / l;
  bend.z = pz / l;
}

/** The part of `pole` perpendicular to `dir`, normalised (a stable perpendicular when they are parallel). */
export function bendDirection(dir: V3, pole: V3): V3 {
  bendInto(dir.x, dir.y, dir.z, pole);
  return v3(bend.x, bend.y, bend.z);
}
