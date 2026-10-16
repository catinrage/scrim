/**
 * Hands up (the sim's `Soldier.handsUp`: sim/hands-up.ts): the police's "hands up" — both empty hands raised high
 * either side of the head, the upper arms out and up, the elbows bent and out, the palms forward. From above: a body
 * with its arms opened wide like a goal post, its hands past its head. Standing, walking or crouched: only the arms
 * move (the legs walk on underneath, the chest stays where the pose had it), and the hands tremble a little.
 *
 * A layer over the rig's finished pose (rig.ts, before a bound body's: cuffs take the hands down): the hands go from
 * where the pose had them to above the shoulders by `amount`, and the arms are solved again, so their lengths hold all
 * the way. Pure: a new pose from the old.
 */
import { clamp, smoothstep } from "../../core/math";
import { BODY, type RigPose } from "./body";
import { solveTwoBone } from "./ik";
import { add, inFrame, mix3, norm, scale, v3, type V3 } from "./vec";

export const HANDS_UP_POSE = {
  /** Each hand from its shoulder (m): a little ahead, out to the side, and well above it — beside the head. */
  hand: { forward: 0.06, out: 0.13, up: 0.44 },
  /** The elbow bends out to the side and a little down and back: the goal post's corners. */
  elbow: { forward: -0.15, out: 1, up: -0.35 },
  /** The shoulders lift a touch with the arms (m). */
  shrug: 0.025,
  /** How far (m) and how fast (rad/s) the raised hands tremble. */
  tremble: 0.008,
  rate: 7.3,
} as const;

/** The pose with its hands up by `amount` (0 down .. 1 up high); `time` (s) and `seed` move the tremble. */
export function handsUpLayer(pose: RigPose, amount: number, time = 0, seed = 0): RigPose {
  const k = smoothstep(0, 1, clamp(amount, 0, 1));
  if (k <= 1e-3) return pose;
  const H = HANDS_UP_POSE;
  const f = Math.atan2(pose.chestForward.y, pose.chestForward.x);
  const lift = v3(0, 0, H.shrug * k);
  const shoulderL = add(pose.shoulderL, lift);
  const shoulderR = add(pose.shoulderR, lift);
  const shake = H.tremble * k;
  const t = time * H.rate + seed * 5.1;
  const handAt = (shoulder: V3, side: number, phase: number): V3 =>
    inFrame(shoulder, f, H.hand.forward + Math.sin(t + phase) * shake, side * H.hand.out, H.hand.up + Math.sin(t * 1.37 + phase) * shake);
  const handL = mix3(pose.handL, handAt(shoulderL, -1, 0), k);
  const handR = mix3(pose.handR, handAt(shoulderR, 1, 1.9), k);
  const armL = solveTwoBone(shoulderL, handL, BODY.upperArm, BODY.forearm, pole(pose.shoulderL, pose.elbowL, inFrame(v3(), f, H.elbow.forward, -H.elbow.out, H.elbow.up), k));
  const armR = solveTwoBone(shoulderR, handR, BODY.upperArm, BODY.forearm, pole(pose.shoulderR, pose.elbowR, inFrame(v3(), f, H.elbow.forward, H.elbow.out, H.elbow.up), k));
  return {
    ...pose,
    shoulderL,
    shoulderR,
    elbowL: armL.mid,
    handL: armL.end,
    elbowR: armR.mid,
    handR: armR.end,
    shoulderRoll: pose.shoulderRoll * (1 - k),
    // (Nothing is in hand to raise them: sim/hands-up.ts. Whatever a frame's pose still shows goes with the hand.)
    weapon: { ...pose.weapon, id: k > 0.5 ? null : pose.weapon.id, origin: armR.end },
  };
}

/** The pole an arm is solved toward: from the way its elbow pointed (off its shoulder) to `to`, by k. */
function pole(shoulder: V3, elbow: V3, to: V3, k: number): V3 {
  const was = norm(v3(elbow.x - shoulder.x, elbow.y - shoulder.y, elbow.z - shoulder.z), v3(0, 0, -1));
  return norm(add(scale(was, 1 - k), scale(norm(to), k)), was);
}

/** The rig's hands-up amount, eased: up in about a fifth of a second, down a little slower. */
export function easeHandsUp(current: number, target: number, dt: number): number {
  const rate = target > current ? 11 : 7;
  return clamp(current + (target - current) * (1 - Math.exp(-rate * Math.max(0, dt))), 0, 1);
}
