/**
 * Orientations as unit quaternions (x, y, z, w), in the model atlas's turn
 * convention (client/looks/model-draw.ts, render/glsl/model.ts): a model is
 * turned by roll about its own x axis (its +y side up), then pitch (its +x
 * end up), then yaw about the world's z — M = Rz(yaw) · Ry(−pitch) · Rx(roll).
 * Quaternions blend (slerp) where yaw, pitch and roll cannot: a thrown
 * grenade that lands turns from tumbling end over end to lying on its side
 * by the shortest way. Pure; allocation-free (callers pass `out`).
 */

export type Quat = [number, number, number, number];

export const quat = (): Quat => [0, 0, 0, 1];

/** Yaw, pitch and roll (rad) as the model atlas takes them. */
export interface Turn {
  yaw: number;
  pitch: number;
  roll: number;
}

/** The quaternion of a model turned by `yaw`, `pitch` and `roll`. */
export function fromTurn(yaw: number, pitch: number, roll: number, out: Quat): Quat {
  // qz(yaw) ⊗ qy(−pitch) ⊗ qx(roll).
  const cy = Math.cos(yaw / 2);
  const sy = Math.sin(yaw / 2);
  const cp = Math.cos(-pitch / 2);
  const sp = Math.sin(-pitch / 2);
  const cr = Math.cos(roll / 2);
  const sr = Math.sin(roll / 2);
  out[0] = cy * cp * sr - sy * sp * cr;
  out[1] = cy * sp * cr + sy * cp * sr;
  out[2] = sy * cp * cr - cy * sp * sr;
  out[3] = cy * cp * cr + sy * sp * sr;
  return out;
}

/** The yaw, pitch and roll of `q` (pitch in [−π/2, π/2]; at ±π/2 the roll folds into the yaw). */
export function toTurn(q: Readonly<Quat>, out: Turn): Turn {
  const [x, y, z, w] = q;
  // The model's x axis (F) and the z components of its y (R) and z (U) axes.
  const fx = 1 - 2 * (y * y + z * z);
  const fy = 2 * (x * y + w * z);
  const fz = 2 * (x * z - w * y);
  const rz = 2 * (y * z + w * x);
  const uz = 1 - 2 * (x * x + y * y);
  out.pitch = Math.asin(Math.max(-1, Math.min(1, fz)));
  out.yaw = Math.atan2(fy, fx);
  out.roll = Math.atan2(rz, uz);
  return out;
}

/** The angle (rad) between two orientations. */
export function angleBetween(a: Readonly<Quat>, b: Readonly<Quat>): number {
  const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);
  return 2 * Math.acos(Math.min(1, d));
}

/** Blend from `a` (t 0) to `b` (t 1) the shortest way round; `out` may be `a` or `b`. */
export function slerp(a: Readonly<Quat>, b: Readonly<Quat>, t: number, out: Quat): Quat {
  let [bx, by, bz, bw] = b;
  let d = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
  if (d < 0) {
    d = -d;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }
  let ka: number;
  let kb: number;
  if (d > 0.9995) {
    ka = 1 - t;
    kb = t;
  } else {
    const th = Math.acos(d);
    const s = Math.sin(th);
    ka = Math.sin((1 - t) * th) / s;
    kb = Math.sin(t * th) / s;
  }
  const x = a[0] * ka + bx * kb;
  const y = a[1] * ka + by * kb;
  const z = a[2] * ka + bz * kb;
  const w = a[3] * ka + bw * kb;
  const n = Math.hypot(x, y, z, w) || 1;
  out[0] = x / n;
  out[1] = y / n;
  out[2] = z / n;
  out[3] = w / n;
  return out;
}

export function copyQuat(from: Readonly<Quat>, out: Quat): Quat {
  out[0] = from[0];
  out[1] = from[1];
  out[2] = from[2];
  out[3] = from[3];
  return out;
}

/** Turn a point of the model's frame (x, y, z) into the world by `q` (into `out`). */
export function rotate(q: Readonly<Quat>, x: number, y: number, z: number, out: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
  const [qx, qy, qz, qw] = q;
  // v + 2w (q × v) + 2 q × (q × v)
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  out.x = x + qw * tx + (qy * tz - qz * ty);
  out.y = y + qw * ty + (qz * tx - qx * tz);
  out.z = z + qw * tz + (qx * ty - qy * tx);
  return out;
}
