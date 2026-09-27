/**
 * Rig → renderer: the joint layout the soldier shader reads from uExtra
 * (render/glsl/entity-soldier.ts; body space, the shader scales its ray),
 * the capsules its shadow is cast from (entity-soldier-shadow.ts; world),
 * and the quad that covers a body as the camera sees it (world; higher
 * points project further from the view centre).
 */
import type { WeaponId } from "../../sim/types";
import type { RigPose } from "./body";
import { WEAPON_GEOMETRY, weaponPoint } from "./holds";
import { DRAW_SCALE, worldPoint } from "./space";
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

/** Floats in a uExtra array (16 vec4). */
export const EXTRA_FLOATS = 64;

/**
 * uExtra layout (vec4 each):
 *  0 pelvis, hip yaw        1 chest, shoulder roll    2 head, head yaw        3 chest forward, bob
 *  4 knee L, foot yaw L     5 knee R, foot yaw R      6 ankle L               7 ankle R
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
  put(7, p.ankleR);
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

export interface Capsule {
  a: V3;
  b: V3;
  r: number;
}

/** Up to 8 capsules (world, draw scale included) that cast a soldier's shadow: legs, torso, shoulders, head, arms, the gun. */
export function shadowCapsules(p: RigPose): Capsule[] {
  const up = (v: V3, dz: number): V3 => ({ x: v.x, y: v.y, z: v.z + dz });
  const out: Capsule[] = [
    { a: p.hipL, b: p.ankleL, r: 0.07 },
    { a: p.hipR, b: p.ankleR, r: 0.07 },
    { a: p.pelvis, b: up(p.chest, 0.12), r: 0.17 },
    { a: p.shoulderL, b: p.shoulderR, r: 0.08 },
    { a: up(p.head, -0.02), b: up(p.head, 0.03), r: 0.12 },
    { a: p.shoulderL, b: p.handL, r: 0.05 },
    { a: p.shoulderR, b: p.handR, r: 0.05 },
  ];
  const w = p.weapon;
  if (w.id && WEAPON_GEOMETRY[w.id].muzzle > 0.1) {
    const g = WEAPON_GEOMETRY[w.id];
    out.push({ a: weaponPoint(w.origin, w.yaw, w.pitch, { x: g.butt, y: 0, z: g.bore }), b: weaponPoint(w.origin, w.yaw, w.pitch, { x: g.muzzle, y: 0, z: g.bore }), r: 0.03 });
  }
  return out.map((c) => ({ a: worldPoint(c.a), b: worldPoint(c.b), r: c.r * DRAW_SCALE.xy }));
}

/** Capsules into a shadow uExtra array; returns how many. */
export function packCapsules(caps: readonly Capsule[], out: Float32Array): number {
  const n = Math.min(caps.length, 8);
  for (let i = 0; i < n; i++) {
    const c = caps[i]!;
    out.set([c.a.x, c.a.y, c.a.z, c.r, c.b.x, c.b.y, c.b.z, 0], i * 8);
  }
  return n;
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
 * The floor-plane rectangle, turned by `rot`, that covers every point (each
 * grown by `pad`) as seen from a camera at (camX, camY, camH).
 */
export function coverQuad(points: readonly V3[], pad: number, rot: number, camX: number, camY: number, camH: number): QuadBounds {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  let u0 = Infinity;
  let u1 = -Infinity;
  let v0 = Infinity;
  let v1 = -Infinity;
  for (const p of points) {
    const k = camH / Math.max(camH - p.z, 0.5);
    const x = camX + (p.x - camX) * k;
    const y = camY + (p.y - camY) * k;
    const u = c * x + s * y;
    const v = -s * x + c * y;
    const r = pad * k;
    u0 = Math.min(u0, u - r);
    u1 = Math.max(u1, u + r);
    v0 = Math.min(v0, v - r);
    v1 = Math.max(v1, v + r);
  }
  const mu = (u0 + u1) / 2;
  const mv = (v0 + v1) / 2;
  return { cx: c * mu - s * mv, cy: s * mu + c * mv, rot, hw: (u1 - u0) / 2, hh: (v1 - v0) / 2 };
}

/** The points (world) a body's quad must cover: every joint and both ends of the gun. */
export function poseExtent(p: RigPose): V3[] {
  const pts: V3[] = [p.pelvis, p.chest, p.head, p.kneeL, p.kneeR, p.ankleL, p.ankleR, p.shoulderL, p.shoulderR, p.elbowL, p.elbowR, p.handL, p.handR];
  const w = p.weapon;
  if (w.id) {
    const g = WEAPON_GEOMETRY[w.id];
    pts.push(weaponPoint(w.origin, w.yaw, w.pitch, { x: g.butt, y: 0, z: 0 }), weaponPoint(w.origin, w.yaw, w.pitch, { x: g.muzzle, y: 0, z: g.bore }));
  }
  return pts.map(worldPoint);
}
