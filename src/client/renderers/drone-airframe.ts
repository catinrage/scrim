/** Powered airframe light and field draws, plus immutable shadow data. Visibility is decided by the drone renderer. */
import type { DrawLists } from "../frame-builder";
import type { Pose } from "../interpolate";
import type { DroneLook } from "../looks/drone-looks";
import type { DroneAirframe } from "../looks/drone/airframes";

const P0 = [0, 0, 0, 0], P1 = [0, 0, 0, 0], P2 = [0, 0, 0, 0];
const shadows = new WeakMap<DroneAirframe, Float32Array>();

export function airframeShadow(frame: DroneAirframe): Float32Array {
  let packed = shadows.get(frame);
  if (!packed) {
    packed = new Float32Array(64);
    frame.shadow.forEach((s, i) => packed!.set(s, i * 4));
    shadows.set(frame, packed);
  }
  return packed;
}

/** An additive halo, or a segmented circular field (mode 2), at the same height as its source. */
export function droneGlow(out: DrawLists, x: number, y: number, z: number, color: readonly [number, number, number], r: number, strength: number, core: number, aloft: boolean, mode = 1, order = 6.5): void {
  P0[0] = x; P0[1] = y; P0[2] = z; P0[3] = 0;
  P1[0] = mode; P1[1] = 0; P1[2] = 0; P1[3] = strength;
  P2[0] = color[0]; P2[1] = color[1]; P2[2] = color[2]; P2[3] = core;
  out.entities.add("drone", x, y, z, 0, r, r, order, P0, P1, P2, undefined, undefined, true).aloft = aloft;
}

export function airframeLights(out: DrawLists, pose: Pose, look: DroneLook, power: number, time: number, pitch: number, roll: number, night: number, aloft: boolean): void {
  const c = Math.cos(pose.angle), s = Math.sin(pose.angle), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
  const sc = look.scale;
  const strength = power * (0.15 + night * 0.7) * (0.9 + 0.1 * Math.sin(time * 3.2));
  for (const lamp of look.airframe!.lamps) {
    const p = lamp.at, ry = cr * p.y - sr * p.z, rz = sr * p.y + cr * p.z;
    const rx = cp * p.x - sp * rz, z = sp * p.x + cp * rz;
    droneGlow(out, pose.x + (c * rx - s * ry) * sc, pose.y + (s * rx + c * ry) * sc, pose.z + z * sc + 0.008,
      lamp.color, lamp.radius * sc, strength, 1.3, aloft);
  }
  const aura = look.airframe!.aura;
  if (aura) droneGlow(out, pose.x + (c * aura.at.x - s * aura.at.y) * sc, pose.y + (s * aura.at.x + c * aura.at.y) * sc,
    pose.z + aura.at.z * sc, aura.color, aura.radius * sc, power * 0.25, aura.segments, aloft, 2, 6.38);
}
