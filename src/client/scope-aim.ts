/**
 * The sniper scope's aim (user feedback: "the zoom is too wiggly when it is
 * close to the player; the player should not be able to point the scope too
 * close to itself").
 *
 * Scoped, the camera is pushed far along an axis (effects-post SCOPE_PUSH),
 * and the aim is read from the cursor through that pushed camera. When the
 * axis was simply the aim's direction, the two chased each other: with the
 * aim near the player a pixel of mouse or a recoil kick swung the whole view,
 * and bringing the cursor back toward the player flipped the view to the other
 * side. Now the aim cannot come closer to the player than SCOPE_MIN_DIST along
 * the axis (the scope stops there instead of flipping), and the axis holds
 * still while the aim stays within SCOPE_HOLD of it — small mouse moves and
 * recoil kicks don't turn the view — and past that turns smoothly
 * (SCOPE_TURN) until the aim is back within SCOPE_HOLD: to look elsewhere,
 * move the cursor toward that side of the screen.
 */
import type { Point } from "./camera";

/** Nearest the aim may come along the scope's axis (m), per scope level (0: unscoped). */
export const SCOPE_MIN_DIST = [0, 6, 9] as const;
/** The axis holds still while the aim is within this angle of it (rad, 10°). */
export const SCOPE_HOLD = (10 * Math.PI) / 180;
/** How fast the axis turns toward the aim once it is past SCOPE_HOLD (1/s). */
export const SCOPE_TURN = 6;
/** Closer than this (m) the aim gives no direction worth following: start from the facing instead. */
const AIM_DIRECTION_MIN = 1;

export class ScopeAim {
  /** The scope's axis (rad), where the camera is pushed; kept after unscoping so the view returns along it. */
  angle = 0;
  private scoped = false;

  /**
   * Advance the axis by `dt` (s) and, when `clamp`, move `aim` so it lies at
   * least SCOPE_MIN_DIST[level] along the axis from `soldier`. `facing` (rad)
   * seeds the axis when scoping in with the cursor on the player.
   */
  update(dt: number, level: number, soldier: Point, facing: number, aim: Point, clamp = true): void {
    const tier = Math.max(0, Math.min(SCOPE_MIN_DIST.length - 1, Math.floor(level)));
    if (tier === 0) {
      this.scoped = false;
      return;
    }
    let dx = aim.x - soldier.x;
    let dy = aim.y - soldier.y;
    if (!this.scoped) {
      this.scoped = true;
      this.angle = Math.hypot(dx, dy) >= AIM_DIRECTION_MIN ? Math.atan2(dy, dx) : facing;
    }
    const ax = Math.cos(this.angle);
    const ay = Math.sin(this.angle);
    const along = dx * ax + dy * ay;
    const min = SCOPE_MIN_DIST[tier] ?? 0;
    if (clamp && along < min) {
      // Keep the sideways part, push the aim out to the nearest allowed distance.
      dx += (min - along) * ax;
      dy += (min - along) * ay;
      aim.x = soldier.x + dx;
      aim.y = soldier.y + dy;
    }
    if (Math.hypot(dx, dy) < AIM_DIRECTION_MIN) return;
    const target = Math.atan2(dy, dx);
    const off = Math.atan2(Math.sin(target - this.angle), Math.cos(target - this.angle));
    const excess = Math.abs(off) - SCOPE_HOLD;
    if (excess <= 0) return;
    this.angle += Math.sign(off) * excess * (1 - Math.exp(-SCOPE_TURN * Math.max(0, dt)));
  }
}
