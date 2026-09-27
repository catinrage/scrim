/**
 * A training dummy's motion: it wobbles on its foot when hit, topples along
 * the blow when its hp runs out (the sim's `death`, victimKind "dummy") and
 * swings back up with a wobble when it resets (`dummyReset`). The shader
 * (render/glsl/entity-dummy.ts) tilts the whole dummy by (direction, angle).
 */
import { clamp, easeOutBack } from "../../core/math";
import { spring2, stepSpring2 } from "./torso";
import type { Capsule } from "./pack";
import { v3 } from "./vec";

export const DUMMY_FALL = 0.5;
export const DUMMY_RISE = 0.6;
const FLAT = Math.PI / 2 - 0.06;

export class DummyRig {
  private readonly wobble = spring2();
  private down: { at: number; angle: number } | null = null;
  private up: { at: number; angle: number } | null = null;
  tiltDir = 0;
  tilt = 0;

  onHit(angle: number, damage: number): void {
    const k = Math.min(3, 0.6 + damage * 0.03);
    this.wobble.vx += Math.cos(angle) * k;
    this.wobble.vy += Math.sin(angle) * k;
  }

  onDeath(at: number, angle: number): void {
    this.down = { at, angle };
    this.up = null;
  }

  onReset(at: number): void {
    this.up = { at, angle: this.down?.angle ?? 0 };
    this.down = null;
  }

  /** standing: the sim says it is up (resetTimer 0); a dummy the rig never saw fall lies flat at once. */
  update(time: number, dt: number, standing: boolean): void {
    if (!standing && !this.down) this.down = { at: time - DUMMY_FALL, angle: 0 };
    if (standing && this.down) this.onReset(time - DUMMY_RISE);
    stepSpring2(this.wobble, 0, 0, 55, 3.2, dt);
    let fx = 0;
    let fy = 0;
    if (this.down) {
      const t = clamp((time - this.down.at) / DUMMY_FALL, 0, 1);
      const bounce = t >= 1 ? 0 : Math.sin(clamp((t - 0.8) / 0.2, 0, 1) * Math.PI) * 0.1;
      const a = FLAT * t * t - bounce;
      fx = Math.cos(this.down.angle) * a;
      fy = Math.sin(this.down.angle) * a;
      this.wobble.x = this.wobble.y = this.wobble.vx = this.wobble.vy = 0;
    } else if (this.up) {
      const t = clamp((time - this.up.at) / DUMMY_RISE, 0, 1);
      const a = FLAT * (1 - easeOutBack(t));
      fx = Math.cos(this.up.angle) * a;
      fy = Math.sin(this.up.angle) * a;
      if (t >= 1) this.up = null;
    }
    const x = fx + this.wobble.x;
    const y = fy + this.wobble.y;
    this.tilt = Math.min(FLAT, Math.hypot(x, y));
    this.tiltDir = Math.atan2(y, x);
  }

  /** Shadow casters: the post, the sack, the arms, the head (tilted like the shader tilts them). */
  capsules(x: number, y: number, facing: number): Capsule[] {
    const d = v3(Math.cos(this.tiltDir), Math.sin(this.tiltDir), 0);
    const up = (h: number) => v3(x + d.x * Math.sin(this.tilt) * h, y + d.y * Math.sin(this.tilt) * h, 0.06 + Math.cos(this.tilt) * h);
    const side = v3(-Math.sin(facing), Math.cos(facing), 0);
    const arms = up(1.22);
    return [
      { a: up(0), b: up(1.25), r: 0.035 },
      { a: up(0.82), b: up(1.2), r: 0.19 },
      { a: v3(arms.x - side.x * 0.36, arms.y - side.y * 0.36, arms.z), b: v3(arms.x + side.x * 0.36, arms.y + side.y * 0.36, arms.z), r: 0.045 },
      { a: up(1.42), b: up(1.52), r: 0.12 },
    ];
  }
}
