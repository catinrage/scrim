/**
 * Where a model's parts are (the model atlas, render/model-atlas.ts): a part's turn as a quaternion, what a part can
 * cover — its extent, its reach, the box it stays in with its animation — and a model's bounds. The atlas packs them
 * (its headers, its parts' cull boxes and spheres, its bins); the client lays models on the floor and sizes their
 * quads by them (client/looks/model-draw.ts).
 */
import type { ModelDef, PartDef } from "../client/looks/model-types";

/** A part's turn (yaw about z, pitch its +x end up, roll its +y side up) as a quaternion: Rz(yaw)·Ry(−pitch)·Rx(roll). */
export function turnQuat(yaw: number, pitch: number, roll: number): [number, number, number, number] {
  const cz = Math.cos(yaw / 2);
  const sz = Math.sin(yaw / 2);
  const cy = Math.cos(-pitch / 2);
  const sy = Math.sin(-pitch / 2);
  const cx = Math.cos(roll / 2);
  const sx = Math.sin(roll / 2);
  // qz * qy
  const ax = -sz * sy;
  const ay = cz * sy;
  const az = sz * cy;
  const aw = cz * cy;
  // (qz * qy) * qx
  return [aw * sx + ax * cx, ay * cx + az * sx, az * cx - ay * sx, aw * cx - ax * sx];
}

/** Rotate v by the unit quaternion q. */
export function quatRotate(q: readonly number[], v: readonly [number, number, number]): [number, number, number] {
  const [x, y, z, w] = q as [number, number, number, number];
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}

/** Half extents of a part in its own frame (what it can cover). */
export function partExtent(p: PartDef): [number, number, number] {
  const w = Math.max(p.w0, p.w1);
  const h = Math.max(p.h0, p.h1);
  switch (p.shape) {
    case "tube":
      // A flat tube still bulges up by its radius; round caps reach a radius past its ends.
      return [p.len + (p.round ? w : 0), w, Math.max(h, w)];
    case "ball":
      return [p.len, p.w0, p.h0 > 0 ? p.h0 : Math.min(p.len, p.w0)];
    case "disc":
      return [p.w0, p.w0, Math.max(p.h0, 1e-3)];
    case "ring":
      return [p.len + p.w0, p.len + p.w0, p.w0];
    case "cluster":
      return [p.len, (p.param ?? 0) + p.w0, (p.param ?? 0) + p.w0];
    default:
      return [p.len, w, Math.max(h, p.bevel ?? 0)];
  }
}

/** What a part can cover, from its centre: its half diagonal, an action's slide, a lid's swing about its hinge. */
export function partRadius(p: PartDef): number {
  const [x, y, z] = partExtent(p);
  const r = Math.hypot(x, y, z);
  if (p.anim === "lid") return r + Math.hypot(x, z) + z;
  return r + (p.anim === "action" ? Math.abs(p.travel ?? 0) : 0);
}

export type Box3 = { min: [number, number, number]; max: [number, number, number] };

/**
 * Where a part can be in its model's frame: its extent (turned parts: their bound sphere), an action's slide back
 * along x, and for a part that turns with a turret or a gun the whole circle it sweeps round the turret's pivot.
 */
export function partBox(p: PartDef, m: ModelDef): Box3 {
  const c = [p.at.x, p.at.y, p.at.z];
  let e: number[];
  if (p.anim === "turret" || p.anim === "barrel") {
    const pv = m.pivots?.turret ?? { x: 0, y: 0, z: 0 };
    const r = Math.hypot(p.at.x - pv.x, p.at.y - pv.y) + partRadius(p);
    return { min: [pv.x - r, pv.y - r, p.at.z - partRadius(p) - 1], max: [pv.x + r, pv.y + r, p.at.z + partRadius(p) + 1] };
  }
  if (p.anim === "crane") {
    // Swung out on its crane: anywhere on the circle round the hinge it sweeps (x unchanged: the hinge runs along x).
    const h = m.crane ?? { x: 0, y: 0, z: 0 };
    const ex = partExtent(p);
    const r = Math.hypot(p.at.y - h.y, p.at.z - h.z) + Math.hypot(ex[1], ex[2]);
    return { min: [c[0]! - ex[0], h.y - r, h.z - r], max: [c[0]! + ex[0], h.y + r, h.z + r] };
  }
  if (p.turn || p.anim === "lid") {
    const r = partRadius(p);
    e = [r, r, r];
  } else e = partExtent(p);
  const slide = p.anim === "action" ? Math.abs(p.travel ?? 0) : 0;
  return { min: [c[0]! - e[0]! - slide, c[1]! - e[1]!, c[2]! - e[2]!], max: [c[0]! + e[0]!, c[1]! + e[1]!, c[2]! + e[2]!] };
}

/** The model's bounds in its frame: every part's partBox. */
export function modelBounds(m: ModelDef): Box3 {
  if (m.parts.length === 0) return { min: [0, 0, 0], max: [0, 0, 0] };
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const p of m.parts) {
    const b = partBox(p, m);
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k]!, b.min[k]!);
      max[k] = Math.max(max[k]!, b.max[k]!);
    }
  }
  return { min, max };
}

/** How far the farthest corner of `b` is from the model's origin. */
export function originReach(b: Box3): number {
  const x = Math.max(Math.abs(b.min[0]), Math.abs(b.max[0]));
  const y = Math.max(Math.abs(b.min[1]), Math.abs(b.max[1]));
  const z = Math.max(Math.abs(b.min[2]), Math.abs(b.max[2]));
  return Math.hypot(x, y, z);
}
