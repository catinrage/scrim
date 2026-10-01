/**
 * Bound (Heist: a status look's `bound` body — cuffed; client/systems/
 * body-state.ts `boundOf`): caught. Down on both knees, sitting back on the
 * heels, the back bowed and the head hung, the shoulders drawn back by the
 * arms — both wrists held together behind the small of the back, the elbows
 * out. From above: a small, folded figure, its arms a V behind it.
 *
 * A layer over the rig's finished pose (rig.ts applies it while alive, after
 * a current's convulsion: a stunned thief's arms are drawn back as the cuffs
 * go on): every joint goes from where the pose had it to its bound place by
 * `amount`, and the limbs are solved again, so the lengths hold all the way.
 * Pure: a new pose from the old.
 *
 * Whoever puts the bonds on has the body turned first, its back to them
 * (rig-manner.ts `boundFacing`: the pose this layer gets already faces so):
 * the wrists come round to the hands that bind them, whichever side those
 * came from.
 */
import { clamp, smoothstep } from "../../core/math";
import { BODY, type RigPose } from "./body";
import { solveTwoBone } from "./ik";
import { add, dot, inFrame, mix3, norm, scale, sub, v3, type V3 } from "./vec";

export const BOUND_POSE = {
  /** The pelvis: this far back of where the body stands (m) and this high — sat back on the heels. */
  back: 0.1,
  height: 0.47,
  /** The boots behind (m back, apart, the ankle's height: the shins lie along the floor). */
  ankle: { back: 0.36, apart: 0.13, up: 0.11 },
  /** The back's bow from upright (rad), and the head's further bow (rad) on a neck this long (m). */
  bow: 0.55,
  nod: 0.35,
  neck: 0.2,
  /** The shoulders a little drawn in (m, half their width). */
  shoulders: 0.19,
  /** The wrists: behind the pelvis and above it (m), this far apart (half, m). */
  wrists: { back: 0.17, up: 0.14, apart: 0.035 },
} as const;

/** Where bound wrists are held, from a pose's own pelvis and facing (body space): the cuffs' place (client/renderers/cuffs.ts). */
export function wristsOf(pose: RigPose, out: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
  out.x = (pose.handL.x + pose.handR.x) / 2;
  out.y = (pose.handL.y + pose.handR.y) / 2;
  out.z = (pose.handL.z + pose.handR.z) / 2;
  return out;
}

/** The pose bound by `amount` (0 free .. 1 on its knees, wrists behind its back). */
export function boundLayer(pose: RigPose, amount: number): RigPose {
  const k = smoothstep(0, 1, clamp(amount, 0, 1));
  if (k <= 1e-3) return pose;
  const B = BOUND_POSE;
  const f = pose.aim;
  const base = v3(pose.x, pose.y, 0);
  const at = (forward: number, right: number, up: number): V3 => inFrame(base, f, forward, right, up);
  const to = (from: V3, forward: number, right: number, up: number): V3 => mix3(from, at(forward, right, up), k);
  const sb = Math.sin(B.bow);
  const cb = Math.cos(B.bow);
  const spine = BODY.chestRise;
  const top = BODY.shoulderHeight - BODY.pelvisHeight - BODY.chestRise;
  const pelvis = to(pose.pelvis, -B.back, 0, B.height);
  const hipL = to(pose.hipL, -B.back, -BODY.hipHalfWidth, B.height);
  const hipR = to(pose.hipR, -B.back, BODY.hipHalfWidth, B.height);
  const chestF = -B.back + sb * spine;
  const chestZ = B.height + cb * spine;
  const chest = to(pose.chest, chestF, 0, chestZ);
  const shF = chestF + sb * top;
  const shZ = chestZ + cb * top;
  const shoulderL = to(pose.shoulderL, shF, -B.shoulders, shZ);
  const shoulderR = to(pose.shoulderR, shF, B.shoulders, shZ);
  const head = to(pose.head, shF + Math.sin(B.bow + B.nod) * B.neck, 0, shZ + Math.cos(B.bow + B.nod) * B.neck);
  // Both shins along the floor behind the knees: the knees bend forward and down — each from the way it bent.
  const down = inFrame(v3(), f, 0.7, 0, -0.7);
  const legL = solveTwoBone(hipL, to(pose.ankleL, -B.ankle.back, -B.ankle.apart, B.ankle.up), BODY.thigh, BODY.shin, toward(bendOf(pose.hipL, pose.kneeL, pose.ankleL), down, k));
  const legR = solveTwoBone(hipR, to(pose.ankleR, -B.ankle.back, B.ankle.apart, B.ankle.up), BODY.thigh, BODY.shin, toward(bendOf(pose.hipR, pose.kneeR, pose.ankleR), down, k));
  // The wrists together behind the back, the elbows out.
  const w = B.wrists;
  const handL = to(pose.handL, -B.back - w.back, -w.apart, B.height + w.up);
  const handR = to(pose.handR, -B.back - w.back, w.apart, B.height + w.up);
  const armL = solveTwoBone(shoulderL, handL, BODY.upperArm, BODY.forearm, toward(bendOf(pose.shoulderL, pose.elbowL, pose.handL), inFrame(v3(), f, -0.3, -1, 0.2), k));
  const armR = solveTwoBone(shoulderR, handR, BODY.upperArm, BODY.forearm, toward(bendOf(pose.shoulderR, pose.elbowR, pose.handR), inFrame(v3(), f, -0.3, 1, 0.2), k));
  const forward = norm(mix3(pose.chestForward, inFrame(v3(), f, cb, 0, -sb), k));
  return {
    ...pose,
    pelvis,
    hipYaw: pose.hipYaw + angleTo(pose.hipYaw, f) * k,
    hipL,
    hipR,
    chest,
    chestForward: forward,
    shoulderRoll: pose.shoulderRoll * (1 - k),
    head,
    headYaw: pose.headYaw + angleTo(pose.headYaw, f) * k,
    bob: pose.bob * (1 - k),
    kneeL: legL.mid,
    ankleL: legL.end,
    kneeR: legR.mid,
    ankleR: legR.end,
    footYawL: pose.footYawL + angleTo(pose.footYawL, f) * k,
    footYawR: pose.footYawR + angleTo(pose.footYawR, f) * k,
    shoulderL,
    shoulderR,
    elbowL: armL.mid,
    handL: armL.end,
    elbowR: armR.mid,
    handR: armR.end,
    weapon: { ...pose.weapon, id: k > 0.5 ? null : pose.weapon.id, origin: armR.end },
    toes: mixNum(pose.toes ?? 0, 1, k),
  };
}

const mixNum = (a: number, b: number, k: number): number => a + (b - a) * k;

/** The way a limb bends: its middle joint's side of the line from its root to its end (a unit vector; any, for a straight limb). */
function bendOf(root: V3, mid: V3, end: V3): V3 {
  const along = norm(sub(end, root));
  const out = sub(mid, root);
  return norm(sub(out, scale(along, dot(out, along))), v3(0, 0, -1));
}

/** A pole from the way a limb bent (`from`) to the way it is to bend (`to`), by k: at 0 the limb is solved as it was. */
const toward = (from: V3, to: V3, k: number): V3 => norm(add(scale(from, 1 - k), scale(norm(to), k)), from);

/** The short way from angle `a` to `b` (rad). */
function angleTo(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** The rig's bound amount, eased: the arms are drawn back as the cuffs go on, and let go a little slower. */
export function easeBound(current: number, target: number, dt: number): number {
  const rate = target > current ? 9 : 4;
  return clamp(current + (target - current) * (1 - Math.exp(-rate * Math.max(0, dt))), 0, 1);
}
