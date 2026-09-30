/**
 * A gun's own blow (Phase 4: a taser's drive stun; its look's `thrust`): the gun jabbed forward in both hands and a
 * little down, held pressed in a moment — the current's contact —, then drawn back (rig/actions.ts plays it on the
 * sim's `melee` event). The hands follow the gun's grips, so both arms punch out with it.
 */
import { keyNum, type NumKeys } from "./keys";
import type { GunOffset } from "./reloads";

/** Seconds a thrust lasts. */
export const THRUST_TIME = 0.5;

const FORWARD: NumKeys = [
  [0, 0],
  [0.06, -0.05],
  [0.13, 0.21],
  [0.3, 0.19],
  [THRUST_TIME, 0],
];
const UP: NumKeys = [
  [0, 0],
  [0.13, -0.09],
  [0.3, -0.08],
  [THRUST_TIME, 0],
];
const PITCH: NumKeys = [
  [0, 0],
  [0.13, -0.18],
  [0.3, -0.16],
  [THRUST_TIME, 0],
];

/** The gun's offset `t` s into a thrust, into `out`; false once it is over (out untouched). */
export function thrustAt(t: number, out: GunOffset): boolean {
  if (t < 0 || t > THRUST_TIME) return false;
  out.forward = keyNum(t, FORWARD);
  out.right = 0;
  out.up = keyNum(t, UP);
  out.yaw = 0;
  out.pitch = keyNum(t, PITCH);
  return true;
}
