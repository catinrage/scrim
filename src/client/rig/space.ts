/**
 * Body space ↔ world (PLAN §10 "SDF soldiers are hard to read at small
 * size"): soldiers are drawn a little larger than life, broader more than
 * taller, so a body reads at play zoom (15 tiles tall, ~30 px a soldier at
 * life size) without towering over 2.2 m walls or 1.8 m lanterns.
 *
 * The rig works in body space, where a soldier has its true proportions
 * (BODY) and the world is shrunk by DRAW_SCALE about the world's origin, not
 * about the soldier: a boot planted in body space stays planted in the world
 * however far the body moves (no skating), and the rig's code knows nothing
 * of the scale. The soldier shader maps its camera ray into body space (its
 * parts keep their natural sizes); the CPU maps back to the world only what
 * the world sees: the shadow's capsules, the quad a body covers, the anchors
 * (muzzle, port) and the flashlight. The sim's circle stays 0.3 m.
 */
import type { V3 } from "./vec";

export const DRAW_SCALE = {
  /** Across the floor (the footprint the camera sees from above). */
  xy: 1.18,
  /** Height (how far a body leans away from the centre of the screen). */
  z: 1.06,
} as const;

/** A world floor coordinate in body space. */
export const toBody = (v: number): number => v / DRAW_SCALE.xy;

/** A body-space point in the world. */
export function worldPoint(p: V3): V3 {
  return { x: p.x * DRAW_SCALE.xy, y: p.y * DRAW_SCALE.xy, z: p.z * DRAW_SCALE.z };
}

/** A body-space direction in the world (unit). */
export function worldDir(x: number, y: number, z: number): [number, number, number] {
  const wx = x * DRAW_SCALE.xy;
  const wy = y * DRAW_SCALE.xy;
  const wz = z * DRAW_SCALE.z;
  const l = Math.hypot(wx, wy, wz) || 1;
  return [wx / l, wy / l, wz / l];
}
