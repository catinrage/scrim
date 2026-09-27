/**
 * Two-bone inverse kinematics (legs: hip → knee → ankle; arms: shoulder →
 * elbow → hand), the Warden's leg solver from Sonic Sense lifted into 3D with
 * a pole direction that says which way the middle joint bends.
 */
import { add, addScaled, cross, dot, len, norm, scale, sub, v3, type V3 } from "./vec";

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
  const d = sub(target, root);
  const raw = len(d);
  const dir = norm(d, v3(0, 0, -1));
  const maxReach = l1 + l2 - SLACK;
  const minReach = Math.abs(l1 - l2) + SLACK;
  const dist = Math.min(Math.max(raw, minReach), maxReach);
  const reached = raw <= maxReach + 1e-9 && raw >= minReach - 1e-9;
  // Law of cosines: the foot of the middle joint along the chain, and its height off it.
  const a = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const bend = bendDirection(dir, pole);
  const mid = add(addScaled(root, dir, a), scale(bend, h));
  const end = addScaled(root, dir, dist);
  return { mid, end, reached };
}

/** The part of `pole` perpendicular to `dir`, normalised (a stable perpendicular when they are parallel). */
export function bendDirection(dir: V3, pole: V3): V3 {
  const p = sub(pole, scale(dir, dot(pole, dir)));
  if (len(p) > 1e-6) return norm(p);
  const helper = Math.abs(dir.z) < 0.9 ? v3(0, 0, 1) : v3(1, 0, 0);
  return norm(cross(dir, helper));
}
