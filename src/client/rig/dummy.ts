/**
 * A training dummy's motion: it wobbles on its foot when hit, topples along
 * the blow when its hp runs out (the sim's `death`, victimKind "dummy") and
 * swings back up with a wobble when it resets (`dummyReset`). The shader
 * (render/glsl/entity-dummy.ts) tilts the whole dummy by (direction, angle).
 */
import { clamp, easeOutBack } from "../../core/math";
import { spring2, stepSpring2 } from "./torso";
import { putCapsule } from "./pack";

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

  /**
   * Shadow casters — the post, the sack, the arms, the head, tilted like the
   * shader tilts them — into a shadow's uExtra array (world; dummies are life
   * size); returns how many. No allocation.
   */
  packShadow(x: number, y: number, facing: number, out: Float32Array): number {
    const dx = Math.cos(this.tiltDir) * Math.sin(this.tilt);
    const dy = Math.sin(this.tiltDir) * Math.sin(this.tilt);
    const dz = Math.cos(this.tilt);
    postCapsule(out, 0, x, y, dx, dy, dz, 0, 1.25, 0, 0, 0.035);
    postCapsule(out, 1, x, y, dx, dy, dz, 0.82, 1.2, 0, 0, 0.19);
    postCapsule(out, 2, x, y, dx, dy, dz, 1.22, 1.22, -Math.sin(facing) * 0.36, Math.cos(facing) * 0.36, 0.045);
    postCapsule(out, 3, x, y, dx, dy, dz, 1.42, 1.52, 0, 0, 0.12);
    return 4;
  }
}

/** A capsule along the tilted post from height h0 to h1, its ends spread ±(sx, sy) across (the arms). */
function postCapsule(out: Float32Array, i: number, x: number, y: number, dx: number, dy: number, dz: number, h0: number, h1: number, sx: number, sy: number, r: number): void {
  putCapsule(out, i, x + dx * h0 - sx, y + dy * h0 - sy, 0.06 + dz * h0, x + dx * h1 + sx, y + dy * h1 + sy, 0.06 + dz * h1, r);
}
