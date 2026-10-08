/**
 * A rider astride a saddle (a quad's rider and pillion: client/rides.ts makes the input, rig/rig.ts poses the rest):
 * no gait — its boots rest where the vehicle's look puts them (the footboards, the pegs), its pelvis sits on the
 * saddle, its hips face along the hull, swivelling toward its aim as far as the seat lets them, and its knees bend
 * forward, up and a little out over its boots. Its chest leans forward over the bars (`hunch`) and sideways into a
 * turn (`side`), which the rig lays over its torso. Written into the rig's live pose with this module's scratch:
 * nothing allocated (never re-entered).
 */
import { angleDiff, clamp } from "../../core/math";
import { BODY, type LivePose, type RideInput } from "./body";
import { solveTwoBoneTo } from "./ik";
import { inFrameTo, normTo, set3, type MutV3, type V3 } from "./vec";

const POLE: MutV3 = { x: 0, y: 0, z: 0 };
/** How far out a knee is pushed (a share of forward) and how far up (the rider's knees grip the tank, high). */
const KNEE = { out: 0.22, up: 0.25 } as const;

/** The hips' yaw on the saddle: along the hull, turned toward `toward` (the shoulders' aim) as far as the seat's swivel. */
export const rideHips = (ride: RideInput, toward: number): number => ride.heading + clamp(angleDiff(ride.heading, toward), -ride.swivel, ride.swivel);

/**
 * Pose `p`'s pelvis, hips and legs for a rider at `base` (the seat's point on the floor, body space) whose hips turn
 * `hipYaw`: the pelvis at the saddle's height (eased off the `lean` as a standing body's is), its legs two bones down
 * to the boots' rests.
 */
export function poseRideLegs(p: LivePose, hipYaw: number, base: V3, lean: V3, ride: RideInput): void {
  const pelvis = set3(p.pelvis, base.x - lean.x * 0.15, base.y - lean.y * 0.15, ride.pelvis);
  inFrameTo(p.hipL, pelvis, hipYaw, 0, -BODY.hipHalfWidth, 0);
  inFrameTo(p.hipR, pelvis, hipYaw, 0, BODY.hipHalfWidth, 0);
  solveTwoBoneTo(p.hipL, ride.footL, BODY.thigh, BODY.shin, kneePole(ride.heading, -1), p.kneeL, p.ankleL);
  solveTwoBoneTo(p.hipR, ride.footR, BODY.thigh, BODY.shin, kneePole(ride.heading, 1), p.kneeR, p.ankleR);
  p.footYawL = ride.heading;
  p.footYawR = ride.heading;
  p.toes = 0;
}

/** A knee's bend on side `side` (−1 left): forward along the hull, up, and out. */
function kneePole(heading: number, side: number): V3 {
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  return normTo(POLE, c - s * side * KNEE.out, s + c * side * KNEE.out, KNEE.up);
}
