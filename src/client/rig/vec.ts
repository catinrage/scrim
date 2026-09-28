/**
 * Small 3D vector helpers for the soldier rig (world axes: x right, y down,
 * z up; angles follow atan2(dy, dx)). Values are plain objects; every helper
 * returns a new vector.
 */

export interface V3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export const v3 = (x = 0, y = 0, z = 0): V3 => ({ x, y, z });
export const add = (a: V3, b: V3): V3 => v3(a.x + b.x, a.y + b.y, a.z + b.z);
export const sub = (a: V3, b: V3): V3 => v3(a.x - b.x, a.y - b.y, a.z - b.z);
export const scale = (a: V3, k: number): V3 => v3(a.x * k, a.y * k, a.z * k);
export const addScaled = (a: V3, b: V3, k: number): V3 => v3(a.x + b.x * k, a.y + b.y * k, a.z + b.z * k);
export const dot = (a: V3, b: V3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a: V3, b: V3): V3 => v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
// sqrt, not Math.hypot: far faster in V8, and no overflow to guard against at a body's scale.
export const len = (a: V3): number => Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
export const dist3 = (a: V3, b: V3): number => {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
};
export const mix3 = (a: V3, b: V3, t: number): V3 => v3(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);

/** norm's fallback (a default parameter would build a new one on every call). */
const X_AXIS: V3 = Object.freeze(v3(1, 0, 0));

export function norm(a: V3, fallback: V3 = X_AXIS): V3 {
  const l = len(a);
  return l > 1e-9 ? scale(a, 1 / l) : fallback;
}

/** Rotate about the vertical axis by `angle` (radians). */
export function rotZ(a: V3, angle: number): V3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return v3(c * a.x - s * a.y, s * a.x + c * a.y, a.z);
}

/** Rotate `a` about the unit axis `k` by `angle` (Rodrigues). */
export function rotAxis(a: V3, k: V3, angle: number): V3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const kxa = cross(k, a);
  const kda = dot(k, a) * (1 - c);
  return v3(a.x * c + kxa.x * s + k.x * kda, a.y * c + kxa.y * s + k.y * kda, a.z * c + kxa.z * s + k.z * kda);
}

/**
 * A point given in a body frame placed at `origin`: forward along `yaw`,
 * right = forward turned +90° (with y down that is the body's right hand:
 * +y when facing +x), up = +z.
 */
export function inFrame(origin: V3, yaw: number, forward: number, right: number, up: number): V3 {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return v3(origin.x + c * forward - s * right, origin.y + s * forward + c * right, origin.z + up);
}

/** The inverse of inFrame: a world point's (forward, right, up) in the frame. */
export function toFrame(origin: V3, yaw: number, p: V3): V3 {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const dx = p.x - origin.x;
  const dy = p.y - origin.y;
  return v3(c * dx + s * dy, -s * dx + c * dy, p.z - origin.z);
}
