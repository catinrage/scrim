/**
 * Rig → renderer: the joint layout the soldier shader reads from uExtra
 * (render/glsl/entity-soldier.ts; body space, the shader scales its ray),
 * the capsules its shadow is cast from (entity-soldier-shadow.ts; world),
 * and the quad that covers a body as the camera sees it (world; higher
 * points project further from the view centre). Nothing here allocates:
 * it runs for every body every frame.
 */
import type { WeaponId } from "../../sim/types";
import type { RigPose } from "./body";
import { WEAPON_GEOMETRY } from "./holds";
import { DRAW_SCALE } from "./space";
import type { V3 } from "./vec";

/** Weapon kinds as the shaders number them (entity-weapon.ts). */
export const WEAPON_KIND: Readonly<Record<WeaponId, number>> = {
  carbine: 1,
  scattergun: 2,
  longshot: 3,
  sidearm: 4,
  knife: 5,
  he: 6,
  flash: 7,
  smoke: 8,
};

/** How steeply a kneeling boot stands on its toes (rad at `RigPose.toes` 1). */
export const TOES_PITCH = 0.95;

/** Floats in a uExtra array (16 vec4). */
export const EXTRA_FLOATS = 64;

/**
 * uExtra layout (vec4 each):
 *  0 pelvis, hip yaw        1 chest, shoulder roll    2 head, head yaw        3 chest forward, bob
 *  4 knee L, foot yaw L     5 knee R, foot yaw R      6 ankle L               7 ankle R, its boot's toes-down pitch
 *  8 shoulder L             9 shoulder R             10 elbow L              11 elbow R
 * 12 hand L                13 hand R                 14 weapon grip, yaw     15 kind, pitch, action, magazine
 */
export function packPose(p: RigPose, out: Float32Array): Float32Array {
  const put = (i: number, v: V3, w = 0) => {
    out[i * 4] = v.x;
    out[i * 4 + 1] = v.y;
    out[i * 4 + 2] = v.z;
    out[i * 4 + 3] = w;
  };
  put(0, p.pelvis, p.hipYaw);
  put(1, p.chest, p.shoulderRoll);
  put(2, p.head, p.headYaw);
  put(3, p.chestForward, p.bob);
  put(4, p.kneeL, p.footYawL);
  put(5, p.kneeR, p.footYawR);
  put(6, p.ankleL);
  // The rear boot up on its toes, kneeling (rad of pitch; 0 flat).
  put(7, p.ankleR, (p.toes ?? 0) * TOES_PITCH);
  put(8, p.shoulderL);
  put(9, p.shoulderR);
  put(10, p.elbowL);
  put(11, p.elbowR);
  put(12, p.handL);
  put(13, p.handR);
  put(14, p.weapon.origin, p.weapon.yaw);
  const w = p.weapon;
  out[60] = w.id ? WEAPON_KIND[w.id] : 0;
  out[61] = w.pitch;
  out[62] = w.action;
  out[63] = w.mag;
  return out;
}

/** Floats per capsule in a shadow's uExtra array: A.xyz, radius, B.xyz, 0. At most 8 capsules. */
const CAPSULE_FLOATS = 8;
export const MAX_CAPSULES = 8;

/** Write capsule i (world coordinates) into a shadow uExtra array. */
export function putCapsule(out: Float32Array, i: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number): void {
  const k = i * CAPSULE_FLOATS;
  out[k] = ax;
  out[k + 1] = ay;
  out[k + 2] = az;
  out[k + 3] = r;
  out[k + 4] = bx;
  out[k + 5] = by;
  out[k + 6] = bz;
  out[k + 7] = 0;
}

const SX = DRAW_SCALE.xy;
const SZ = DRAW_SCALE.z;

/** A capsule between two body-space points, taken to the world. */
function bodyCapsule(out: Float32Array, i: number, a: V3, adz: number, b: V3, bdz: number, r: number): void {
  putCapsule(out, i, a.x * SX, a.y * SX, (a.z + adz) * SZ, b.x * SX, b.y * SX, (b.z + bdz) * SZ, r * SX);
}

/** A point on the weapon in hand, in the world (no allocation: into `gun`). */
const gun = { x: 0, y: 0, z: 0 };
function gunPoint(p: RigPose, along: number, up: number): void {
  const w = p.weapon;
  const cp = Math.cos(w.pitch);
  const sp = Math.sin(w.pitch);
  const f = along * cp - up * sp;
  gun.x = (w.origin.x + Math.cos(w.yaw) * f) * SX;
  gun.y = (w.origin.y + Math.sin(w.yaw) * f) * SX;
  gun.z = (w.origin.z + along * sp + up * cp) * SZ;
}

/**
 * The capsules (world, draw scale included) that cast a soldier's shadow —
 * legs, torso, shoulders, head, arms, the gun — written into its shadow's
 * uExtra array; returns how many (≤ MAX_CAPSULES).
 */
export function packShadow(p: RigPose, out: Float32Array): number {
  bodyCapsule(out, 0, p.hipL, 0, p.ankleL, 0, 0.07);
  bodyCapsule(out, 1, p.hipR, 0, p.ankleR, 0, 0.07);
  bodyCapsule(out, 2, p.pelvis, 0, p.chest, 0.12, 0.17);
  bodyCapsule(out, 3, p.shoulderL, 0, p.shoulderR, 0, 0.08);
  bodyCapsule(out, 4, p.head, -0.02, p.head, 0.03, 0.12);
  bodyCapsule(out, 5, p.shoulderL, 0, p.handL, 0, 0.05);
  bodyCapsule(out, 6, p.shoulderR, 0, p.handR, 0, 0.05);
  const id = p.weapon.id;
  if (!id || WEAPON_GEOMETRY[id].muzzle <= 0.1) return 7;
  const g = WEAPON_GEOMETRY[id];
  gunPoint(p, g.butt, g.bore);
  const ax = gun.x;
  const ay = gun.y;
  const az = gun.z;
  gunPoint(p, g.muzzle, g.bore);
  putCapsule(out, 7, ax, ay, az, gun.x, gun.y, gun.z, 0.03 * SX);
  return 8;
}

export interface QuadBounds {
  /** Centre on the floor plane, rotation and half extents (for EntityList.add at z = 0). */
  cx: number;
  cy: number;
  rot: number;
  hw: number;
  hh: number;
}

/**
 * The floor-plane rectangle, turned by `rot`, that covers a set of points
 * (each grown by a pad) as a camera at (camX, camY, camH) sees them: higher
 * points project further from the view centre. Reusable, no allocation:
 * begin(), point() per point, end().
 */
export class QuadCover implements QuadBounds {
  cx = 0;
  cy = 0;
  rot = 0;
  hw = 0;
  hh = 0;
  private c = 1;
  private s = 0;
  private u0 = 0;
  private u1 = 0;
  private v0 = 0;
  private v1 = 0;
  private camX = 0;
  private camY = 0;
  private camH = 1;

  begin(rot: number, camX: number, camY: number, camH: number): this {
    this.rot = rot;
    this.c = Math.cos(rot);
    this.s = Math.sin(rot);
    this.camX = camX;
    this.camY = camY;
    this.camH = camH;
    this.u0 = this.v0 = Infinity;
    this.u1 = this.v1 = -Infinity;
    return this;
  }

  /** Cover the world point (x, y, z) grown by `pad`. */
  point(x: number, y: number, z: number, pad: number): this {
    const k = this.camH / Math.max(this.camH - z, 0.5);
    const px = this.camX + (x - this.camX) * k;
    const py = this.camY + (y - this.camY) * k;
    const u = this.c * px + this.s * py;
    const v = -this.s * px + this.c * py;
    const r = pad * k;
    this.u0 = Math.min(this.u0, u - r);
    this.u1 = Math.max(this.u1, u + r);
    this.v0 = Math.min(this.v0, v - r);
    this.v1 = Math.max(this.v1, v + r);
    return this;
  }

  /** Cover a body-space point taken to the world. */
  bodyPoint(v: V3, pad: number): this {
    return this.point(v.x * SX, v.y * SX, v.z * SZ, pad);
  }

  end(): this {
    const mu = (this.u0 + this.u1) / 2;
    const mv = (this.v0 + this.v1) / 2;
    this.cx = this.c * mu - this.s * mv;
    this.cy = this.s * mu + this.c * mv;
    this.hw = (this.u1 - this.u0) / 2;
    this.hh = (this.v1 - this.v0) / 2;
    return this;
  }
}

/** Cover every joint of a pose and both ends of its gun (world). */
export function coverPose(q: QuadCover, p: RigPose, pad: number): QuadCover {
  q.bodyPoint(p.pelvis, pad).bodyPoint(p.chest, pad).bodyPoint(p.head, pad);
  q.bodyPoint(p.kneeL, pad).bodyPoint(p.kneeR, pad).bodyPoint(p.ankleL, pad).bodyPoint(p.ankleR, pad);
  q.bodyPoint(p.shoulderL, pad).bodyPoint(p.shoulderR, pad).bodyPoint(p.elbowL, pad).bodyPoint(p.elbowR, pad);
  q.bodyPoint(p.handL, pad).bodyPoint(p.handR, pad);
  const id = p.weapon.id;
  if (id) {
    const g = WEAPON_GEOMETRY[id];
    gunPoint(p, g.butt, 0);
    q.point(gun.x, gun.y, gun.z, pad);
    gunPoint(p, g.muzzle, g.bore);
    q.point(gun.x, gun.y, gun.z, pad);
  }
  return q;
}
