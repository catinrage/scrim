/**
 * The Sonic Sense camera (straight down, perspective), adapted for a shooter:
 * it follows the soldier and leans toward the cursor (about 30% of the way,
 * capped at ~5 tiles), with trauma-based shake and small recoil kicks.
 */
import { clamp, damp } from "../core/math";
import { gnoise1 } from "../core/noise";
import type { CameraView } from "../render/frame";
import type { ViewportMode } from "./settings";
import { BOX_ASPECT, containViewHeight, shownViewHeight } from "./view-box";

/** Camera height above the floor (m). Sonic Sense uses 17 over a 12.5-tile view (~40° vertical FOV). */
export const CAMERA_HEIGHT = 20.4;
/** Tiles visible vertically on the floor plane: the view box's height (16:9 — a window of another shape crops it: client/view-box.ts). */
export const BASE_VIEW_HEIGHT = 15;
export const LOOK_AHEAD = 0.3;
export const LOOK_AHEAD_MAX = 5;

export interface Point {
  x: number;
  y: number;
}

/** Debug: pinned camera fields (the camera keeps following underneath; clear to see it again). */
export interface CameraOverride {
  x?: number;
  y?: number;
  viewHeight?: number;
  height?: number;
}

/** Where the camera wants to be: the soldier, leaned toward the aim point, capped. */
export function lookAheadTarget(soldier: Point, aim: Point, fraction = LOOK_AHEAD, max = LOOK_AHEAD_MAX): Point {
  let dx = (aim.x - soldier.x) * fraction;
  let dy = (aim.y - soldier.y) * fraction;
  const len = Math.hypot(dx, dy);
  if (len > max) {
    dx *= max / len;
    dy *= max / len;
  }
  return { x: soldier.x + dx, y: soldier.y + dy };
}

export class Camera {
  x = 0;
  y = 0;
  viewHeight = BASE_VIEW_HEIGHT;
  /** Tunable in the sandbox. */
  height = CAMERA_HEIGHT;
  /** Where `height` eases to (a seat's view pulls the camera up: client/systems/seats.ts); the settings' height otherwise. */
  baseHeight = CAMERA_HEIGHT;
  baseViewHeight = BASE_VIEW_HEIGHT;
  lookAhead = LOOK_AHEAD;
  lookAheadMax = LOOK_AHEAD_MAX;
  /** 0 disables shake (settings). */
  shakeScale = 1;
  /** Follow stiffness (1/s). */
  stiffness = 7;
  /** Extra push along the scope's axis (sniper scope), tiles. */
  scopePush = 0;
  /** The scope's axis (rad): client/scope-aim.ts turns it smoothly toward the aim. */
  scopeAngle = 0;
  /** Debug: fields pinned in view() (shot harness, console). */
  override: CameraOverride | null = null;
  // appended (the drone: a remote seat's view, client/systems/drone-view.ts)
  /** What the camera follows instead of the local soldier (the drone the local player flies); null: the soldier. */
  follow: Point | null = null;
  /**
   * What it leans toward while it follows something else (appended: a player who is down watches a team mate —
   * client/systems/spectate.ts — and with no pointer on the screen its own aim point is its fallen body's); null:
   * the player's aim point, as in play.
   */
  followAim: Point | null = null;
  /** Where the local player's eye is instead of its soldier's (a drone's camera, `z` its height); null: its soldier's. */
  eye: { x: number; y: number; z: number } | null = null;
  /** 0..1: how much the view is a camera in the sky looking down (a drone's): roofs show solid, the focus cone goes. */
  sky = 0;
  /**
   * A lead ahead of the soldier (world m), eased toward each frame (appended, the vehicles: a driven vehicle's way
   * ahead — client/systems/vehicle-view.ts); 0 on foot.
   */
  leadX = 0;
  leadY = 0;
  /** Script-driven camera offset (world m; client/systems/script-graphics.ts). */
  scriptOffsetX = 0;
  scriptOffsetY = 0;
  /**
   * The window's shape (width / height; the game sets it each frame): during play (`clipPlayBox`), `view()` contains
   * the full 16:9 box without cropping either axis; backdrop/editor/spectator views cover the window (`shownViewHeight`).
   */
  aspect = BOX_ASPECT;
  /** Viewport framing mode (Settings › Video › Viewport): "fit" (matte bars) or "fill" (fog-masked outer terrain). */
  viewportMode: ViewportMode = "fill";
  /** True during played matches so the 16:9 arena is never cropped and non-16:9 outer margins are clipped/masked. */
  clipPlayBox = false;
  private ledX = 0;
  private ledY = 0;
  private trauma = 0;
  private t = 0;
  private offX = 0;
  private offY = 0;
  private kickX = 0;
  private kickY = 0;

  snap(x: number, y: number): void {
    this.x = x;
    this.y = y;
  }

  /** Add trauma (0..1): the shake is its square, so small hits stay small. */
  shake(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** A short positional kick (recoil) in world metres; springs back. */
  kick(dx: number, dy: number): void {
    this.kickX += dx;
    this.kickY += dy;
  }

  /** Follow the soldier (or what `follow` names instead), leaning toward the aim point. */
  update(dt: number, soldier: Point, aim: Point): void {
    const target = lookAheadTarget(this.follow ?? soldier, (this.follow && this.followAim) ?? aim, this.lookAhead, this.lookAheadMax);
    this.ledX = damp(this.ledX, this.leadX, 2.5, dt);
    this.ledY = damp(this.ledY, this.leadY, 2.5, dt);
    target.x += this.ledX;
    target.y += this.ledY;
    if (this.scopePush > 0) {
      target.x += Math.cos(this.scopeAngle) * this.scopePush;
      target.y += Math.sin(this.scopeAngle) * this.scopePush;
    }
    this.x = damp(this.x, target.x, this.stiffness, dt);
    this.y = damp(this.y, target.y, this.stiffness, dt);
    this.t += dt;
    this.trauma = Math.max(0, this.trauma - dt * 1.4);
    const s = this.trauma * this.trauma * 0.45 * this.shakeScale;
    this.offX = gnoise1(this.t * 22) * s;
    this.offY = gnoise1(this.t * 22 + 91.3) * s;
    this.kickX = damp(this.kickX, 0, 18, dt);
    this.kickY = damp(this.kickY, 0, 18, dt);
    this.viewHeight = damp(this.viewHeight, this.baseViewHeight, 3, dt);
    this.height = damp(this.height, this.baseHeight, 3, dt);
  }

  view(): CameraView {
    const k = this.shakeScale;
    const o = this.override;
    const rawH = o?.viewHeight ?? this.viewHeight;
    return {
      x: o?.x ?? this.x + this.scriptOffsetX + this.offX + this.kickX * k,
      y: o?.y ?? this.y + this.scriptOffsetY + this.offY + this.kickY * k,
      viewHeight: this.clipPlayBox && !o ? containViewHeight(rawH, this.aspect) : shownViewHeight(rawH, this.aspect),
      height: o?.height ?? this.height,
    };
  }

  /**
   * World point under normalised screen coordinates (0..1, y down) at height
   * z: aim at chest height so shots land where the crosshair is drawn.
   */
  screenToWorld(u: number, v: number, aspect: number, z = 0): Point {
    const view = this.view();
    const fx = view.x + (u - 0.5) * view.viewHeight * aspect;
    const fy = view.y + (v - 0.5) * view.viewHeight;
    const k = 1 - clamp(z, 0, view.height - 0.1) / view.height;
    return { x: view.x + (fx - view.x) * k, y: view.y + (fy - view.y) * k };
  }

  /** Normalised screen coordinates (0..1, y down) of a world point at height z. */
  worldToScreen(x: number, y: number, aspect: number, z = 0): Point {
    const view = this.view();
    const k = view.height / (view.height - clamp(z, 0, view.height - 0.1));
    const px = view.x + (x - view.x) * k;
    const py = view.y + (y - view.y) * k;
    return { x: 0.5 + (px - view.x) / (view.viewHeight * aspect), y: 0.5 + (py - view.y) / view.viewHeight };
  }
  // appended (base war's commander view: client/commander/system.ts; audio/director.ts)
  /**
   * Where the player hears from instead of its soldier — a commander's view over the map — and how its hearing
   * spreads as the view widens (audio/spatial.ts `Spread`); null: its soldier's ears (or, down, the camera's).
   */
  ear: { x: number; y: number; spread: number; lift: number } | null = null;
}
