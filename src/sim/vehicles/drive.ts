/**
 * Drive models (DRIVES, code; docs/tracks/vehicles.md "How they drive"): how a vehicle's hull moves under what its
 * driver asks (`throttle`, `steerIn`, `handbrake`: written by the "drive" seat control) — a 2D rigid body in plan:
 * its position, heading, velocity and turn rate. Deterministic: plain arithmetic on the state, one tick at a time.
 *
 * "wheeled" is a bicycle model:
 *  1. The front wheels turn toward the stick at `steerRate`, to a lock that narrows with speed (half at `steerFade`).
 *  2. Along the heading: the throttle pulls toward the top speed (the pull fading as it nears it); pressed against the
 *     way it rolls, the brakes stop it first, then it backs up (or goes forward) — slower in reverse; off the
 *     throttle it rolls to a stop; the handbrake locks the rear.
 *  3. The turn is the bicycle's: speed × tan(steer) / wheelbase, held to what the tyres grip (grip / speed), a little
 *     past it (`drift`) as a slide.
 *  4. The heading turns under the velocity; the tyres then take out as much of the sideways part as they grip (less
 *     under the handbrake): what is left slides — a drift, a skid (`slip`: the screech and the tyre marks).
 */
import * as smath from "../../core/smath";
import type { VehicleEntity, WheeledDrive } from "./types";

/** A drive: one tick of a hull's motion under its driver's input. */
export type Drive = (e: VehicleEntity, def: WheeledDrive, dt: number) => void;

/** Below this speed a hull is at rest (m/s): it stops dead. */
export const REST_SPEED = 0.05;
/** How fast the turn rate follows the bicycle's (1/s): a little lag, so a flick of the wheel is not a snap. */
const YAW_FOLLOW = 14;
/** How much of a sideways slide scrubs speed off along the heading (a share of the slide's loss). */
const SCRUB = 0.25;

/** The front wheels' lock at `speed` m/s: narrower the faster it goes. */
export const steerLock = (def: WheeledDrive, speed: number): number => def.steer / (1 + Math.abs(speed) / def.steerFade);

/** Move `v` toward `to` by at most `step` (step ≥ 0). */
const toward = (v: number, to: number, step: number): number => (v < to ? Math.min(to, v + step) : Math.max(to, v - step));

/** The pull left at speed `v` of a top speed `top`: all of it at rest, none at the top. */
function pull(v: number, top: number): number {
  const share = v / top;
  return Math.max(0, 1 - share * share);
}

/** The speed along the heading after a tick of throttle `t` (-1..1) and brakes. */
function along(fwd: number, t: number, handbrake: boolean, def: WheeledDrive, dt: number): number {
  let v = fwd;
  if (t > 0) {
    // Rolling back: the throttle brakes first.
    if (v < -0.3) v = toward(v, 0, def.brake * t * dt);
    else v = Math.min(def.top, v + def.accel * t * pull(v, def.top) * dt);
  } else if (t < 0) {
    if (v > 0.3) v = toward(v, 0, def.brake * -t * dt);
    else v = Math.max(-def.reverse, v - def.accel * 0.7 * -t * pull(v, def.reverse) * dt);
  } else {
    v = toward(v, 0, def.coast * dt);
  }
  if (handbrake) v = toward(v, 0, def.handbrake * dt);
  return v;
}

/** One tick of a wheeled hull (a bicycle model with grip and a little drift). */
export const wheeled: Drive = (e, def, dt) => {
  const c = smath.cos(e.angle);
  const s = smath.sin(e.angle);
  let fwd = e.vx * c + e.vy * s;
  // 1. The front wheels toward the stick, inside the lock at this speed.
  e.steer = toward(e.steer, e.steerIn * steerLock(def, fwd), def.steerRate * dt);
  // 2. Along the heading.
  fwd = along(fwd, e.throttle, e.handbrake, def, dt);
  // 3. The bicycle's turn, held to what the tyres grip, a slide past it.
  const want = (fwd * smath.tan(e.steer)) / def.wheelbase;
  const held = (def.grip * (1 + def.drift)) / Math.max(1, Math.abs(fwd));
  const turn = Math.max(-held, Math.min(held, want));
  e.spin += (turn - e.spin) * Math.min(1, YAW_FOLLOW * dt);
  // 4. The heading turns under the velocity; the tyres take out what they grip of the sideways part.
  const lat = -e.vx * s + e.vy * c;
  e.angle += e.spin * dt;
  const c2 = smath.cos(e.angle);
  const s2 = smath.sin(e.angle);
  // What was along the old heading, seen in the new frame, and the old sideways part.
  const vx = c * fwd - s * lat;
  const vy = s * fwd + c * lat;
  let f2 = vx * c2 + vy * s2;
  let l2 = -vx * s2 + vy * c2;
  const grip = def.grip * (e.handbrake ? def.handbrakeGrip : 1) * dt;
  const lost = Math.min(Math.abs(l2), grip);
  l2 -= Math.sign(l2) * lost;
  // A slide scrubs a little speed off along the heading too.
  if (Math.abs(l2) > 0) f2 = toward(f2, 0, lost * SCRUB);
  e.slip = Math.abs(l2);
  e.vx = c2 * f2 - s2 * l2;
  e.vy = s2 * f2 + c2 * l2;
  if (smath.hypot(e.vx, e.vy) < REST_SPEED && e.throttle === 0) {
    e.vx = 0;
    e.vy = 0;
    e.spin = 0;
  }
};

/** DRIVES: drive kind → how it moves (code registry). */
export const DRIVES: Readonly<Record<string, Drive>> = { wheeled };

/** The speed along a hull's heading (m/s, − backing up). */
export const forwardSpeed = (e: Readonly<Pick<VehicleEntity, "vx" | "vy" | "angle">>): number => e.vx * smath.cos(e.angle) + e.vy * smath.sin(e.angle);
