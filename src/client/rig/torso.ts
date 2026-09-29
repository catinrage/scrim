/**
 * Hips, spine and the springs that give the body weight (PLAN §5 "Twist and
 * sway"): hips turn toward the movement (or away from it when backpedalling),
 * shoulders toward the aim, and the spine twists between them within limits;
 * the torso leans into acceleration and flinches from hits on damped springs.
 */
import { angleDiff, clamp } from "../../core/math";

export const TWIST = {
  /** Most the hips turn away from the shoulders (rad): beyond it they are dragged along. */
  maxSpine: 1.15,
  /** Moving more than this far (rad) from the aim counts as backpedalling (hips face the aim). */
  backpedal: Math.PI / 2,
  /** Hysteresis round the backpedal line, so a pure strafe does not flicker between the two. */
  hysteresis: 0.3,
  /** Below this speed the hips settle toward the stance instead of the movement. */
  moveSpeed: 0.6,
} as const;

export interface HipChoice {
  /** Where the hips want to point (rad). */
  yaw: number;
  /** True while backpedalling: the hips face the aim and the legs step backwards. */
  backward: boolean;
}

/**
 * Where the hips should point. Standing: the stance (aim + stanceYaw).
 * Moving: along the movement, or against it when it runs more than 90° from
 * the aim; then the spine limit keeps the hips within `maxSpine` of the
 * shoulders (`shoulderYaw`).
 */
export function hipTarget(
  shoulderYaw: number,
  stanceYaw: number,
  moveAngle: number,
  speed: number,
  wasBackward: boolean,
  out: HipChoice = { yaw: 0, backward: false },
): HipChoice {
  if (speed < TWIST.moveSpeed) {
    out.yaw = shoulderYaw + stanceYaw;
    out.backward = false;
    return out;
  }
  const rel = Math.abs(angleDiff(shoulderYaw, moveAngle));
  const line = TWIST.backpedal + (wasBackward ? -TWIST.hysteresis : TWIST.hysteresis);
  const backward = rel > line;
  const want = backward ? moveAngle + Math.PI : moveAngle;
  out.yaw = limitTwist(shoulderYaw, want);
  out.backward = backward;
  return out;
}

/** Keep `hipYaw` within the spine's reach of `shoulderYaw`. */
export function limitTwist(shoulderYaw: number, hipYaw: number, max: number = TWIST.maxSpine): number {
  const d = angleDiff(shoulderYaw, hipYaw);
  return shoulderYaw + clamp(d, -max, max);
}

/** A damped 2D spring (lean, flinch): position, velocity, pulled toward a target. */
export interface Spring2 {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export const spring2 = (): Spring2 => ({ x: 0, y: 0, vx: 0, vy: 0 });

/** Longest integration step (s): springs stay stable at any frame rate. */
const SUB_STEP = 1 / 240;

/**
 * Advance a spring toward (tx, ty): stiffness k (1/s²), damping c (1/s).
 * Semi-implicit Euler in small sub-steps, so a long frame never explodes it.
 */
export function stepSpring2(s: Spring2, tx: number, ty: number, k: number, c: number, dt: number): void {
  let left = Math.max(0, dt);
  while (left > 1e-7) {
    const h = Math.min(SUB_STEP, left);
    s.vx += (k * (tx - s.x) - c * s.vx) * h;
    s.vy += (k * (ty - s.y) - c * s.vy) * h;
    s.x += s.vx * h;
    s.y += s.vy * h;
    left -= h;
  }
}

/** A 1D damped spring (recoil kick): value, velocity. */
export interface Spring1 {
  v: number;
  dv: number;
}

export const spring1 = (): Spring1 => ({ v: 0, dv: 0 });

export function stepSpring1(s: Spring1, target: number, k: number, c: number, dt: number): void {
  let left = Math.max(0, dt);
  while (left > 1e-7) {
    const h = Math.min(SUB_STEP, left);
    s.dv += (k * (target - s.v) - c * s.dv) * h;
    s.v += s.dv * h;
    left -= h;
  }
}
