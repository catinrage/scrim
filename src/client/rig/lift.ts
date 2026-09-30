/**
 * A body lifted off the floor (the vehicles: a gunner standing up through a Humvee's roof — `Soldier.lift`): the
 * rig poses it as if on the floor (its hands' targets lowered as much), and the pose drawn is that one raised — every
 * joint, its gun and so its shadow's capsules. Allocates nothing per frame: the raised pose is kept per body.
 */
import { clonePose, type LivePose, type RigPose } from "./body";
import type { MutV3, V3 } from "./vec";

const JOINTS = ["pelvis", "chest", "head", "hipL", "hipR", "kneeL", "kneeR", "ankleL", "ankleR", "shoulderL", "shoulderR", "elbowL", "elbowR", "handL", "handR"] as const;

function put(out: MutV3, v: V3, dz: number): void {
  out.x = v.x;
  out.y = v.y;
  out.z = v.z + dz;
}

/** `src` raised by `dz` (body units) into `out` (made from `src` the first time: pass null), returned. */
export function liftPose(src: RigPose, dz: number, out: LivePose | null): LivePose {
  const p = out ?? clonePose(src);
  p.x = src.x;
  p.y = src.y;
  p.aim = src.aim;
  p.hipYaw = src.hipYaw;
  p.shoulderRoll = src.shoulderRoll;
  p.headYaw = src.headYaw;
  p.bob = src.bob;
  p.footYawL = src.footYawL;
  p.footYawR = src.footYawR;
  p.fallen = src.fallen;
  p.toes = src.toes;
  for (const k of JOINTS) put(p[k], src[k], dz);
  put(p.chestForward, src.chestForward, 0);
  const w = p.weapon;
  const from = src.weapon;
  w.id = from.id;
  w.yaw = from.yaw;
  w.pitch = from.pitch;
  w.action = from.action;
  w.mag = from.mag;
  w.mode = from.mode;
  put(w.origin, from.origin, dz);
  return p;
}
