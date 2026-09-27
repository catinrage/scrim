/**
 * Render interpolation: remember where things were at the previous tick so
 * frames between ticks are drawn smoothly (alpha from FixedStep).
 * Captures positions (and angles) by entity id — soldiers, grenades, drops.
 */
import { angleDiff, lerp } from "../core/math";
import type { SimState } from "../sim/state";

export interface Pose {
  x: number;
  y: number;
  z: number;
  angle: number;
}

/** Interpolate an angle along the shortest arc. */
export const lerpAngle = (a: number, b: number, t: number): number => a + angleDiff(a, b) * t;

export class Interpolator {
  private prev = new Map<number, Pose>();
  private spare = new Map<number, Pose>();

  /** Record the state as "previous" — call right before each sim step. */
  capture(state: SimState): void {
    const next = this.spare;
    next.clear();
    const put = (id: number, x: number, y: number, z: number, angle: number) => {
      const p = this.prev.get(id) ?? { x, y, z, angle };
      p.x = x;
      p.y = y;
      p.z = z;
      p.angle = angle;
      next.set(id, p);
    };
    for (const s of state.soldiers) put(s.id, s.x, s.y, 0, s.aim);
    for (const g of state.grenades) put(g.id, g.x, g.y, g.z, g.spin);
    for (const d of state.drops) put(d.id, d.x, d.y, d.z, d.rot);
    this.spare = this.prev;
    this.prev = next;
  }

  /** Forget history (teleports, map loads): the next frame draws the current state as is. */
  reset(): void {
    this.prev.clear();
  }

  /** Blend an entity's previous pose toward its current one. */
  pose(id: number, x: number, y: number, z: number, angle: number, alpha: number, out: Pose): Pose {
    const p = this.prev.get(id);
    if (!p) {
      out.x = x;
      out.y = y;
      out.z = z;
      out.angle = angle;
      return out;
    }
    out.x = lerp(p.x, x, alpha);
    out.y = lerp(p.y, y, alpha);
    out.z = lerp(p.z, z, alpha);
    out.angle = lerpAngle(p.angle, angle, alpha);
    return out;
  }
}
