/**
 * Where the local player aims, a frame at a time (out of client/game.ts): the
 * aim point in the world — under the cursor at the height the thing in hand
 * aims at (a gun: chest height; a grenade or a mortar: the floor,
 * client/aim.ts), along the right stick, or held where it was relative to the
 * soldier —, kept SCOPE_MIN_DIST along the scope's axis while scoped
 * (client/scope-aim.ts), and the drone overhead the cursor has taken, if any
 * (client/air-aim.ts: the command then aims up at it).
 *
 * It is the match's own state: a new match starts with a new one.
 */
import type { InputSource } from "../core/input";
import { ownSoldier, type SimView } from "../sim/view";
import { cursorAimHeight } from "./aim";
import { pickAirTarget, type AirAim } from "./air-aim";
import type { Camera, Point } from "./camera";
import type { Interpolator, Pose } from "./interpolate";
import { aimedItem } from "./mounts";
import { ScopeAim } from "./scope-aim";
import type { VisibilityQuery } from "./visibility";

/** How far ahead of its soldier the aim starts (m): along the way it faces. */
const START_REACH = 4;
/** Stick aim reaches this far from the soldier (m). */
const STICK_AIM_RANGE = 6;

/** What the aim reads of the game each frame. */
export interface AimHost {
  readonly sim: SimView;
  readonly camera: Camera;
  readonly visibility: VisibilityQuery;
  readonly input: InputSource;
  readonly interp: Interpolator;
  readonly localId: number;
  /** Menus and panels hold gameplay aim; absent: controls are live. */
  readonly controlsLive?: boolean;
  /** Debug: aim at this world point instead of the cursor. */
  readonly aimOverride: Point | null;
  aspect(): number;
}

export class LocalAim {
  /** The aim point this frame (world). */
  readonly point: Point = { x: 0, y: 0 };
  /** The drone overhead the aim has taken this frame; null: none. */
  air: AirAim | null = null;
  /** The aim point from the soldier, kept while neither the cursor nor the stick says otherwise. */
  private readonly offset: Point = { x: START_REACH, y: 0 };
  /** Scoped: the camera's push axis, and the aim kept away from the player. */
  private readonly scope = new ScopeAim();

  /** Start along `angle` from (x, y): a soldier joined, spawned in or was taken control of. */
  face(x: number, y: number, angle: number): void {
    this.offset.x = Math.cos(angle) * START_REACH;
    this.offset.y = Math.sin(angle) * START_REACH;
    this.point.x = x + this.offset.x;
    this.point.y = y + this.offset.y;
  }

  /** The aim point carried by (dx, dy): through a portal with its soldier, keeping the framing. */
  shift(dx: number, dy: number): void {
    this.point.x += dx;
    this.point.y += dy;
  }

  /**
   * One frame of `dt` real seconds: the aim from the cursor (unprojected at the height it aims at), the right stick,
   * or held relative to the soldier at `me` (its pose between ticks; `alpha`: how far between them); scoped, it stays
   * along the scope's axis (a debug override is honoured as given). Sets the camera's scope angle.
   */
  update(host: AimHost, dt: number, me: Pose, alpha: number): void {
    const { input, camera } = host;
    const soldier = ownSoldier(host.sim, host.localId);
    const forced = host.aimOverride;
    const live = host.controlsLive !== false;
    let fromCursor = false;
    this.air = null;
    if (forced) {
      this.point.x = forced.x;
      this.point.y = forced.y;
    } else if (live && input.mouseInside) {
      // A gun aims at chest height under the cursor, a grenade at the floor (it lands there): client/aim.ts.
      // What it aims with: the gun it mans (a mortar aims at the floor), else what it holds (client/mounts.ts).
      const height = cursorAimHeight(soldier ? aimedItem(host.sim, soldier) : null);
      const p = camera.screenToWorld(input.mouseX / input.viewWidth, input.mouseY / input.viewHeight, host.aspect(), height);
      // On a drone overhead the aim takes the drone itself: its spot, up at its height (client/air-aim.ts).
      const air = pickAirTarget(host.sim, camera, host.visibility, host.localId, input.mouseX, input.mouseY, input.viewWidth, input.viewHeight, host.interp, alpha);
      this.air = air;
      this.point.x = air ? air.x : p.x;
      this.point.y = air ? air.y : p.y;
      fromCursor = true;
    } else {
      const stick = live ? input.aimStick() : null;
      if (stick) {
        this.offset.x = stick.x * STICK_AIM_RANGE;
        this.offset.y = stick.y * STICK_AIM_RANGE;
      }
      this.point.x = me.x + this.offset.x;
      this.point.y = me.y + this.offset.y;
    }
    const level = soldier?.alive ? soldier.scope : 0;
    this.scope.update(dt, level, me, me.angle, this.point, !forced);
    camera.scopeAngle = this.scope.angle;
    if (fromCursor || forced) {
      this.offset.x = this.point.x - me.x;
      this.offset.y = this.point.y - me.y;
    }
  }
}
