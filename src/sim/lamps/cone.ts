/**
 * A lamp's cone as the dark rule weighs it — a floodlight's on its pole, a built floodlight's, a sentry's spot —:
 * its unit axis (level or pitched down) and the cosines of its core's and its edge's half-angles, read through the
 * soft cone of core/light-cone.ts, the same function the renderer lights the floor with. The client builds its lights
 * from the same numbers (client/systems/map-lights.ts, client/build/), so a body lit by the rule stands where the
 * floor is drawn lit.
 */
import { coneShare } from "../../core/light-cone";
import * as smath from "../../core/smath";

export interface LampCone {
  /** Its unit axis: x and y (their length the cosine of its pitch), z (≤ 0: level or down). */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** The cosines of its core's half-angle and of its soft edge's. */
  readonly ci: number;
  readonly co: number;
}

/** The cone of a lamp aimed at `yaw` (rad, world), pitched `pitch` down, with a core of `inner` and an edge of `outer` (half-angles, rad). */
export function lampCone(yaw: number, pitch: number, inner: number, outer: number): LampCone {
  const level = smath.cos(pitch);
  return { x: smath.cos(yaw) * level, y: smath.sin(yaw) * level, z: -smath.sin(pitch), ci: smath.cos(inner), co: smath.cos(outer) };
}

/** The share of a lamp's light sent toward (dx, dy, dz) from it: its cone's (coneShare), 1 for a lamp with none or a point at the lamp. */
export function coneToward(cone: LampCone | null, dx: number, dy: number, dz: number): number {
  if (!cone) return 1;
  const d2 = dx * dx + dy * dy + dz * dz;
  if (d2 < 1e-12) return 1;
  return coneShare((dx * cone.x + dy * cone.y + dz * cone.z) / Math.sqrt(d2), cone.ci, cone.co);
}
