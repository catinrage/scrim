/**
 * Where an armour's pieces ride on a body (client/looks/armour/types.ts ArmourJoint): each joint's frame on a rig's
 * pose — a point and three axes, forward, right, up (body space: rig/space.ts), right-handed as a model's are (right
 * = up × forward) —, and a piece's place in the world from it, turned as the model shader turns a model (yaw, then
 * pitch, then roll: client/looks/model-draw.ts `axes`).
 *
 * The torso's frame is the soldier shader's own (render/glsl/entity-soldier.ts: up the spine from the pelvis, out of
 * the chest), so a vest sits on the torso the shader draws whatever the body does — leaning, crouched, lying dead. A
 * limb's runs along its bone from its upper joint, its up the bone's outer face: an arm's out from the body and up, a
 * leg's forward (the knee's front, the shin's). A shoulder's cap is the chest's frame at the shoulder, tipped part of
 * the way with the upper arm, as a pauldron strapped there is. The left side's pieces are the right's mirrored
 * (client/looks/armour/mirror.ts): their frames are the same rules on the other side.
 *
 * Nothing here allocates: it runs for every piece of every armoured body every frame.
 */
import type { ArmourJoint } from "../looks/armour/types";
import type { Point3, Turn } from "../looks/model-types";
import type { RigPose } from "./body";
import { DRAW_SCALE } from "./space";
import type { MutV3, V3 } from "./vec";

/** A joint's frame: its point and its axes (unit, body space). */
export interface JointFrame {
  readonly o: MutV3;
  readonly f: MutV3;
  readonly r: MutV3;
  readonly u: MutV3;
}

export const jointFrame = (): JointFrame => ({ o: { x: 0, y: 0, z: 0 }, f: { x: 1, y: 0, z: 0 }, r: { x: 0, y: 1, z: 0 }, u: { x: 0, y: 0, z: 1 } });

/** How far a shoulder's cap tips with the upper arm (0: square to the chest .. 1: along the arm). */
export const CAP_FOLLOW = 0.4;
/** How far out from the spine a shoulder's cap leans (its up: the chest's up, and this much of out). */
const CAP_OUT = 0.35;

const set = (v: MutV3, x: number, y: number, z: number): MutV3 => {
  v.x = x;
  v.y = y;
  v.z = z;
  return v;
};

function normalize(v: MutV3, fx: number, fy: number, fz: number): MutV3 {
  const l = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
  return l > 1e-9 ? set(v, v.x / l, v.y / l, v.z / l) : set(v, fx, fy, fz);
}

/**
 * The frame's axes from its forward (the given direction, normalised) and a hint of its up (made square to it; a
 * second hint when the first lies along the forward): right = up × forward.
 */
function axesFrom(out: JointFrame, fx: number, fy: number, fz: number, ux: number, uy: number, uz: number, hx: number, hy: number, hz: number): JointFrame {
  const f = normalize(set(out.f, fx, fy, fz), 1, 0, 0);
  let d = ux * f.x + uy * f.y + uz * f.z;
  let ax = ux - f.x * d;
  let ay = uy - f.y * d;
  let az = uz - f.z * d;
  if (ax * ax + ay * ay + az * az < 1e-6) {
    d = hx * f.x + hy * f.y + hz * f.z;
    ax = hx - f.x * d;
    ay = hy - f.y * d;
    az = hz - f.z * d;
  }
  const u = normalize(set(out.u, ax, ay, az), 0, 0, 1);
  set(out.r, u.y * f.z - u.z * f.y, u.z * f.x - u.x * f.z, u.x * f.y - u.y * f.x);
  return out;
}

/** Scratch: the chest's frame, which the limbs' and the shoulders' are judged against. */
const CHEST = jointFrame();

/** The torso's frame (the soldier shader's: up the spine, out of the chest), at the chest. */
function chestFrame(p: RigPose, out: JointFrame): JointFrame {
  const ux = p.chest.x - p.pelvis.x;
  const uy = p.chest.y - p.pelvis.y;
  const uz = p.chest.z - p.pelvis.z + 1e-4;
  // Built about its up: forward is the chest's, made square to the spine.
  axesFrom(out, ux, uy, uz, p.chestForward.x, p.chestForward.y, p.chestForward.z, 1, 0, 0);
  // (axesFrom made "forward" the spine: swap it round — up the spine, forward out of the chest.)
  const sx = out.f.x;
  const sy = out.f.y;
  const sz = out.f.z;
  set(out.f, out.u.x, out.u.y, out.u.z);
  set(out.u, sx, sy, sz);
  const u = out.u;
  const f = out.f;
  set(out.r, u.y * f.z - u.z * f.y, u.z * f.x - u.x * f.z, u.x * f.y - u.y * f.x);
  set(out.o, p.chest.x, p.chest.y, p.chest.z);
  return out;
}

/** A limb's frame: from `a` along the bone to `b`, its up the hint (u), made square to the bone (the chest's forward if it lies along it). */
function boneFrame(out: JointFrame, a: V3, b: V3, ux: number, uy: number, uz: number): JointFrame {
  axesFrom(out, b.x - a.x, b.y - a.y, b.z - a.z, ux, uy, uz, CHEST.f.x, CHEST.f.y, CHEST.f.z);
  set(out.o, a.x, a.y, a.z);
  return out;
}

/** Joint `joint`'s frame on pose `p` (body space), into `out`. */
export function frameOf(p: RigPose, joint: ArmourJoint, out: JointFrame): JointFrame {
  chestFrame(p, CHEST);
  const c = CHEST;
  if (joint === "chest") {
    set(out.o, c.o.x, c.o.y, c.o.z);
    set(out.f, c.f.x, c.f.y, c.f.z);
    set(out.r, c.r.x, c.r.y, c.r.z);
    set(out.u, c.u.x, c.u.y, c.u.z);
    return out;
  }
  if (joint === "head" || joint === "pelvis") {
    // Turned with the head (or the hips) about the spine; lying, the chest's way (as the shader's head frame is).
    const yaw = joint === "head" ? p.headYaw : p.hipYaw;
    const k = Math.min(1, Math.max(0, p.fallen));
    axesFrom(out, Math.cos(yaw) * (1 - k) + c.f.x * k, Math.sin(yaw) * (1 - k) + c.f.y * k, c.f.z * k, c.u.x, c.u.y, c.u.z, c.f.x, c.f.y, c.f.z);
    // (Square to the spine: its up is the spine, its forward the turn made square to it.)
    const f = out.f;
    const d = f.x * c.u.x + f.y * c.u.y + f.z * c.u.z;
    normalize(set(f, f.x - c.u.x * d, f.y - c.u.y * d, f.z - c.u.z * d), c.f.x, c.f.y, c.f.z);
    set(out.u, c.u.x, c.u.y, c.u.z);
    set(out.r, c.u.y * f.z - c.u.z * f.y, c.u.z * f.x - c.u.x * f.z, c.u.x * f.y - c.u.y * f.x);
    const o = joint === "head" ? p.head : p.pelvis;
    set(out.o, o.x, o.y, o.z);
    return out;
  }
  const left = joint.endsWith("L");
  const side = left ? -1 : 1;
  switch (joint) {
    case "shoulderL":
    case "shoulderR": {
      const sh = left ? p.shoulderL : p.shoulderR;
      const el = left ? p.elbowL : p.elbowR;
      let ax = el.x - sh.x;
      let ay = el.y - sh.y;
      let az = el.z - sh.z;
      const l = Math.sqrt(ax * ax + ay * ay + az * az) || 1;
      ax /= l;
      ay /= l;
      az /= l;
      // The cap's up: the chest's up leaning out over the shoulder, tipped toward the way the arm leaves it.
      const cx = c.u.x + c.r.x * CAP_OUT * side;
      const cy = c.u.y + c.r.y * CAP_OUT * side;
      const cz = c.u.z + c.r.z * CAP_OUT * side;
      const ux = cx * (1 - CAP_FOLLOW) - ax * CAP_FOLLOW;
      const uy = cy * (1 - CAP_FOLLOW) - ay * CAP_FOLLOW;
      const uz = cz * (1 - CAP_FOLLOW) - az * CAP_FOLLOW;
      // Built about its up (forward: the chest's, made square to it).
      axesFrom(out, ux, uy, uz, c.f.x, c.f.y, c.f.z, -c.u.x, -c.u.y, -c.u.z);
      const sx = out.f.x;
      const sy = out.f.y;
      const sz = out.f.z;
      set(out.f, out.u.x, out.u.y, out.u.z);
      set(out.u, sx, sy, sz);
      const u = out.u;
      const f = out.f;
      set(out.r, u.y * f.z - u.z * f.y, u.z * f.x - u.x * f.z, u.x * f.y - u.y * f.x);
      set(out.o, sh.x, sh.y, sh.z);
      return out;
    }
    case "upperArmL":
    case "upperArmR":
      return boneFrame(out, left ? p.shoulderL : p.shoulderR, left ? p.elbowL : p.elbowR, c.r.x * side * 0.8 + c.u.x * 0.6, c.r.y * side * 0.8 + c.u.y * 0.6, c.r.z * side * 0.8 + c.u.z * 0.6);
    case "forearmL":
    case "forearmR":
      return boneFrame(out, left ? p.elbowL : p.elbowR, left ? p.handL : p.handR, c.r.x * side * 0.5 + c.u.x, c.r.y * side * 0.5 + c.u.y, c.r.z * side * 0.5 + c.u.z);
    case "handL":
    case "handR": {
      const el = left ? p.elbowL : p.elbowR;
      const ha = left ? p.handL : p.handR;
      axesFrom(out, ha.x - el.x, ha.y - el.y, ha.z - el.z, c.u.x, c.u.y, c.u.z, c.f.x, c.f.y, c.f.z);
      set(out.o, ha.x, ha.y, ha.z);
      return out;
    }
    case "thighL":
    case "thighR": {
      const yaw = left ? p.footYawL : p.footYawR;
      return boneFrame(out, left ? p.hipL : p.hipR, left ? p.kneeL : p.kneeR, Math.cos(yaw) * (1 - p.fallen) + c.f.x * p.fallen, Math.sin(yaw) * (1 - p.fallen) + c.f.y * p.fallen, c.f.z * p.fallen);
    }
    default: {
      const yaw = left ? p.footYawL : p.footYawR;
      return boneFrame(out, left ? p.kneeL : p.kneeR, left ? p.ankleL : p.ankleR, Math.cos(yaw) * (1 - p.fallen) + c.f.x * p.fallen, Math.sin(yaw) * (1 - p.fallen) + c.f.y * p.fallen, c.f.z * p.fallen);
    }
  }
}

/** A piece's place in the world: its origin (world m) and its turn as the model shader reads one (rad). */
export interface PiecePlace {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
}

/** The model frame's axes for a yaw, pitch and roll (model-draw.ts `axes`'s rule): forward, right, up into `out` (9). */
export function turnAxes(yaw: number, pitch: number, roll: number, out: number[]): number[] {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  out[0] = cy * cp;
  out[1] = sy * cp;
  out[2] = sp;
  out[3] = -sy * cr - cy * sp * sr;
  out[4] = cy * cr - sy * sp * sr;
  out[5] = cp * sr;
  out[6] = -cy * sp * cr + sy * sr;
  out[7] = -sy * sp * cr - cy * sr;
  out[8] = cp * cr;
  return out;
}

const L = new Array<number>(9).fill(0);
const W = new Array<number>(9).fill(0);

/**
 * The yaw, pitch and roll that turn a model's frame onto the axes `w` (forward, right, up: 9 numbers), into `out`:
 * the inverse of `turnAxes`.
 */
export function turnOf(w: readonly number[], out: { yaw: number; pitch: number; roll: number }): void {
  const fx = w[0]!;
  const fy = w[1]!;
  const fz = Math.max(-1, Math.min(1, w[2]!));
  const yaw = Math.abs(fx) + Math.abs(fy) > 1e-7 ? Math.atan2(fy, fx) : 0;
  const pitch = Math.asin(fz);
  const sy = Math.sin(yaw);
  const cy = Math.cos(yaw);
  // R0 = (−sy, cy, 0); U0 = F × R0.
  const u0x = -fz * cy;
  const u0y = -fz * sy;
  const u0z = fx * cy + fy * sy;
  const cr = -sy * w[3]! + cy * w[4]!;
  const sr = u0x * w[3]! + u0y * w[4]! + u0z * w[5]!;
  out.yaw = yaw;
  out.pitch = pitch;
  out.roll = Math.atan2(sr, cr);
}

/**
 * A piece at `at` on frame `fr`, turned there by `turn` (and by `extraPitch`, `extraRoll`: a loose piece's sway), into
 * `out`: its origin in the world (the draw scale applied) and its turn.
 */
export function placeOn(fr: JointFrame, at: Point3 | undefined, turn: Partial<Turn> | undefined, out: PiecePlace, extraPitch = 0, extraRoll = 0): PiecePlace {
  const ax = at?.x ?? 0;
  const ay = at?.y ?? 0;
  const az = at?.z ?? 0;
  const { o, f, r, u } = fr;
  out.x = (o.x + f.x * ax + r.x * ay + u.x * az) * DRAW_SCALE.xy;
  out.y = (o.y + f.y * ax + r.y * ay + u.y * az) * DRAW_SCALE.xy;
  out.z = (o.z + f.z * ax + r.z * ay + u.z * az) * DRAW_SCALE.z;
  turnAxes(turn?.yaw ?? 0, (turn?.pitch ?? 0) + extraPitch, (turn?.roll ?? 0) + extraRoll, L);
  // Each local axis in the joint's frame, into the body's.
  for (let k = 0; k < 3; k++) {
    const a = L[k * 3]!;
    const b = L[k * 3 + 1]!;
    const c = L[k * 3 + 2]!;
    W[k * 3] = f.x * a + r.x * b + u.x * c;
    W[k * 3 + 1] = f.y * a + r.y * b + u.y * c;
    W[k * 3 + 2] = f.z * a + r.z * b + u.z * c;
  }
  turnOf(W, out);
  return out;
}
