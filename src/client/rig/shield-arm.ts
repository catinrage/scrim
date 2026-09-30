/**
 * The rig's side of Phase 4's melee (rig/rig.ts, rig-arms.ts): a riot shield
 * on the off arm, and a running chainsaw's shake.
 *
 * - **The shield up**: the off hand on its grip, in the aim frame — out in
 *   front of the body and a little left of centre, at the height its plate
 *   covers the body from the shins to the head (lower crouched, with the
 *   hands) — so the plate (drawn at the hand by client/systems/shields.ts)
 *   stands square to the aim. What is in hand is held one-handed past its
 *   right edge: a pistol's grip moves out to the right and the off hand
 *   leaves it. A bash thrusts the plate out and back (`thrustAt`).
 * - **Up or slung**: the rig eases between the shield up (1) and slung on
 *   the back (0) over RAISE_TIME, so a switch to a rifle or back swings it
 *   round; the shields system draws it between the two.
 * - **A chainsaw's shake**: a buzz of small offsets on the hands' frame (and
 *   so on the saw, the arms and the shoulders), its size the look's at the
 *   engine's revs.
 */
import { clamp, damp } from "../../core/math";
import type { MutV3 } from "./vec";

/** Where the off hand holds a raised shield's grip (aim frame, body space: forward, right, up). */
export const SHIELD_GRIP = { forward: 0.3, right: -0.03, up: 1.06 } as const;
/** How far out to the right a gun held past a raised shield goes (body m), one-handed. */
export const PAST_EDGE = 0.1;
/** Seconds to swing a shield from the back up in front, or back. */
export const RAISE_TIME = 0.3;

/** A bash's thrust (m) `t` s after it began: the plate driven out over 0.1 s, held, and brought back by 0.4 s. */
export function thrustAt(t: number): number {
  if (t < 0 || t > 0.42) return 0;
  if (t < 0.1) return 0.28 * Math.sin((t / 0.1) * (Math.PI / 2));
  if (t < 0.18) return 0.28;
  return 0.28 * (1 - (t - 0.18) / 0.24);
}

/** The shield's raise eased toward `target` (1 up, 0 slung; absent: no shield, -1). */
export function easeShield(now: number, target: number | undefined, dt: number): number {
  if (target === undefined) return -1;
  if (now < 0) return target;
  const k = dt / RAISE_TIME;
  return target > now ? Math.min(target, now + k) : Math.max(target, now - k);
}

/** How far a shield swung aside hangs lower than one up in front (m, at a quarter turn). */
export const ASIDE_DROP = 0.14;

/**
 * The off hand's target on the grip of a shield in hand (aim frame into `out`, world via the rig's frame): up in
 * front, `thrust` out; turned `turn` off the aim (rad, + right) round the body — aside, at the left flank, a little
 * lower.
 */
export function shieldGripSpot(thrust: number, turn: number, out: MutV3): MutV3 {
  const f = SHIELD_GRIP.forward + thrust;
  const r = SHIELD_GRIP.right;
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  out.x = f * c - r * s;
  out.y = f * s + r * c;
  out.z = SHIELD_GRIP.up - ASIDE_DROP * Math.abs(s);
  return out;
}

/** A buzz of offsets (m, into `out`) for a shake of size `amp` at time `t` (s), out of step by `seed`. */
export function shakeAt(amp: number, t: number, seed: number, out: MutV3): MutV3 {
  if (amp <= 0) {
    out.x = out.y = out.z = 0;
    return out;
  }
  const p = seed * 17.3;
  out.x = amp * (0.62 * Math.sin(t * 71.3 + p) + 0.38 * Math.sin(t * 113.9 + p * 2.1));
  out.y = amp * (0.55 * Math.sin(t * 83.1 + p * 1.7) + 0.45 * Math.sin(t * 131.7 + p * 0.6));
  out.z = amp * 0.7 * Math.sin(t * 97.9 + p * 2.9);
  return out;
}

/** A shake eased toward its target (it builds and dies with the engine, not at once). */
export const easeShake = (now: number, target: number, dt: number): number => damp(now, clamp(target, 0, 0.05), 18, dt);
