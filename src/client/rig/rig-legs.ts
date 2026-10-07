/**
 * The soldier rig's pelvis and legs (rig/rig.ts): the pelvis swaying across
 * the hips over the standing foot, eased back off the lean and held within
 * the legs' reach of the planted boots (gait.ts), the hips either side of it,
 * and two-bone legs down to the ankles — the knees forward over the boots,
 * the rear one down to the ground in a kneel (crouch.ts). Written into the
 * rig's live pose with this module's scratch: nothing allocated (never
 * re-entered).
 */
import { BODY, type LivePose } from "./body";
import { CROUCH_POSE, kneelPole } from "./crouch";
import type { Foot } from "./gait";
import { solveTwoBoneTo } from "./ik";
import { inFrameTo, normTo, set3, type MutV3, type V3 } from "./vec";

// Scratch (never re-entered): the ankles' targets, a hip, a knee's pole.
const ANKLE_L: MutV3 = { x: 0, y: 0, z: 0 };
const ANKLE_R: MutV3 = { x: 0, y: 0, z: 0 };
const HIP: MutV3 = { x: 0, y: 0, z: 0 };
const POLE: MutV3 = { x: 0, y: 0, z: 0 };

/**
 * Pose `p`'s pelvis, hips and legs for a body standing at `base` with its
 * hips turned `hipYaw`, its boots `feet`: the pelvis `side` across the hips
 * and `height` up, back off the `lean`, no higher than both legs reach — and
 * `drop` lower still (a heavy footfall's jolt); `kneel` (0..1) of a kneel on
 * the rear knee.
 */
export function poseLegs(p: LivePose, feet: readonly [Foot, Foot], hipYaw: number, base: V3, lean: V3, side: number, height: number, kneel: number, drop = 0): void {
  const pelvis = inFrameTo(p.pelvis, base, hipYaw, 0, side, height);
  set3(pelvis, pelvis.x + -lean.x * 0.15, pelvis.y + -lean.y * 0.15, pelvis.z + 0);
  const fl = feet[0];
  const fr = feet[1];
  const ankleL = set3(ANKLE_L, fl.x, fl.y, BODY.ankleHeight + fl.lift);
  const ankleR = set3(ANKLE_R, fr.x, fr.y, BODY.ankleHeight + fr.lift + CROUCH_POSE.toesUp * kneel);
  // (A heavy footfall's jolt, `drop`, comes on top: the body sinks into its knees even where the legs' reach holds it.)
  pelvis.z = Math.min(pelvis.z, reachHeight(hipAt(HIP, hipYaw, -1, pelvis), ankleL), reachHeight(hipAt(HIP, hipYaw, 1, pelvis), ankleR)) - drop;
  hipAt(p.hipL, hipYaw, -1, pelvis);
  hipAt(p.hipR, hipYaw, 1, pelvis);
  solveTwoBoneTo(p.hipL, ankleL, BODY.thigh, BODY.shin, kneePole(POLE, fl.yaw), p.kneeL, p.ankleL);
  solveTwoBoneTo(p.hipR, ankleR, BODY.thigh, BODY.shin, kneelPole(kneePole(POLE, fr.yaw), fr.yaw, kneel, POLE), p.kneeR, p.ankleR);
}

/** A hip joint into `out`: `side` (−1 left, 1 right) of the pelvis at `pelvis`, across hips turned `hipYaw`. */
const hipAt = (out: MutV3, hipYaw: number, side: number, pelvis: V3): MutV3 => inFrameTo(out, pelvis, hipYaw, 0, side * BODY.hipHalfWidth, 0);

/** Knees bend forward over the boot, a little up (into `out`). */
const kneePole = (out: MutV3, footYaw: number): MutV3 => normTo(out, Math.cos(footYaw), Math.sin(footYaw), 0.15);

/** Highest the hip may be and still reach the ankle with the knee a touch bent. */
function reachHeight(hip: V3, ankle: V3): number {
  const legs = (BODY.thigh + BODY.shin) * 0.985;
  const h = Math.hypot(hip.x - ankle.x, hip.y - ankle.y);
  return ankle.z + Math.sqrt(Math.max(0.04, legs * legs - h * h));
}
