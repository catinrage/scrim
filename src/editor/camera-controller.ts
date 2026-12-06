/**
 * Live WebGL2 camera controller and 1:1 overlay-to-world projector for Scrim
 * Hammer. Drives `game.camera.override` with smooth wheel zoom (8 m street
 * detail up to whole-map overview) and smooth pan, while aligning the
 * transparent `.ed-viewport` overlay canvas pixel-for-pixel with `#view`.
 */
import { BASE_VIEW_HEIGHT, CAMERA_HEIGHT, Camera, type CameraOverride, type Point } from "../client/camera";
import { BOX_ASPECT, shownViewHeight } from "../client/view-box";
import { clamp } from "../core/math";

export const MIN_VIEW_HEIGHT = 8;
export const MAX_VIEW_HEIGHT = 75;
const ZOOM_RATE = 12;
const PAN_RATE = 18;
const ZOOM_STEP = 1.16;

export interface RectBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface CameraSnapshot {
  readonly x: number;
  readonly y: number;
  readonly viewHeight: number;
}

/** Lens-matched camera height for a given floor `viewHeight` (keeps Scrim's 2.5D perspective authentic at any zoom). */
export function editorCameraHeight(viewHeight: number): number {
  return Math.max(10, viewHeight * (CAMERA_HEIGHT / BASE_VIEW_HEIGHT));
}

/** Maximum `viewHeight` allowed for a map of size `w` × `h` m. */
export function maxViewHeightFor(w: number, h: number): number {
  return Math.max(MAX_VIEW_HEIGHT, Math.max(h, w / BOX_ASPECT) * 1.15);
}

/** Project world `(wx, wy, z)` into overlay-local CSS pixels, aligned 1:1 with the `#view` WebGL2 canvas. */
export function projectToOverlay(
  cam: Pick<Camera, "worldToScreen">,
  viewRect: RectBox,
  overlayRect: RectBox,
  wx: number,
  wy: number,
  z = 0,
): Point {
  const vw = Math.max(1, viewRect.width);
  const vh = Math.max(1, viewRect.height);
  const uv = cam.worldToScreen(wx, wy, vw / vh, z);
  return {
    x: viewRect.left + uv.x * vw - overlayRect.left,
    y: viewRect.top + uv.y * vh - overlayRect.top,
  };
}

/** Unproject overlay-local CSS pixels `(ox, oy)` onto the world plane at height `z`. */
export function overlayToWorld(
  cam: Pick<Camera, "screenToWorld">,
  viewRect: RectBox,
  overlayRect: RectBox,
  ox: number,
  oy: number,
  z = 0,
): Point {
  const vw = Math.max(1, viewRect.width);
  const vh = Math.max(1, viewRect.height);
  const u = (overlayRect.left + ox - viewRect.left) / vw;
  const v = (overlayRect.top + oy - viewRect.top) / vh;
  return cam.screenToWorld(u, v, vw / vh, z);
}

export class EditorCamera {
  /** Current smoothed camera position and viewHeight (m). */
  x = 16;
  y = 12;
  viewHeight = 26;
  /** Target position and viewHeight (eased toward each frame). */
  targetX = 16;
  targetY = 12;
  targetViewHeight = 26;

  private mapW = 32;
  private mapH = 24;
  private readonly fallback = new Camera();
  private readonly pin: CameraOverride = { x: 16, y: 12, viewHeight: 26, height: editorCameraHeight(26) };
  private viewRect: RectBox = { left: 0, top: 0, width: 1280, height: 720 };
  private overlayRect: RectBox = { left: 0, top: 0, width: 1280, height: 720 };

  get maxView(): number {
    return maxViewHeightFor(this.mapW, this.mapH);
  }

  setMapBounds(w: number, h: number): void {
    this.mapW = Math.max(1, w);
    this.mapH = Math.max(1, h);
    this.targetViewHeight = clamp(this.targetViewHeight, MIN_VIEW_HEIGHT, this.maxView);
    this.viewHeight = clamp(this.viewHeight, MIN_VIEW_HEIGHT, this.maxView);
  }

  /** Capture current camera rects from `#view` and `.ed-viewport`. */
  measure(overlayEl: HTMLElement, viewEl?: HTMLElement | null): void {
    const ov = overlayEl.getBoundingClientRect();
    const vw = viewEl ? viewEl.getBoundingClientRect() : null;
    this.overlayRect = {
      left: ov.left,
      top: ov.top,
      width: Math.max(1, ov.width),
      height: Math.max(1, ov.height),
    };
    this.viewRect = vw && vw.width > 0 && vw.height > 0
      ? { left: vw.left, top: vw.top, width: vw.width, height: vw.height }
      : { left: 0, top: 0, width: Math.max(1, window.innerWidth), height: Math.max(1, window.innerHeight) };
  }

  snapshot(): CameraSnapshot {
    return { x: this.targetX, y: this.targetY, viewHeight: this.targetViewHeight };
  }

  restore(snap: CameraSnapshot): void {
    this.x = this.targetX = snap.x;
    this.y = this.targetY = snap.y;
    this.viewHeight = this.targetViewHeight = clamp(snap.viewHeight, MIN_VIEW_HEIGHT, this.maxView);
    this.syncFallback();
  }

  /** Fit the entire map centered inside the visible `.ed-viewport` opening. */
  fitMap(w: number, h: number): void {
    this.setMapBounds(w, h);
    const fullAspect = this.viewRect.width / Math.max(1, this.viewRect.height);
    const pad = 56;
    const availW = Math.max(120, this.overlayRect.width - pad * 2);
    const availH = Math.max(120, this.overlayRect.height - pad * 2);
    const pxPerM = Math.min(availW / Math.max(1, w), availH / Math.max(1, h));
    const wantedShownH = this.viewRect.height / Math.max(1, pxPerM);
    const rawViewH = fullAspect > BOX_ASPECT ? (wantedShownH * fullAspect) / BOX_ASPECT : wantedShownH;
    const vh = clamp(rawViewH, MIN_VIEW_HEIGHT, this.maxView);
    const actualShownH = shownViewHeight(vh, fullAspect);

    const uCenter = (this.overlayRect.left + this.overlayRect.width / 2 - this.viewRect.left) / Math.max(1, this.viewRect.width);
    const vCenter = (this.overlayRect.top + this.overlayRect.height / 2 - this.viewRect.top) / Math.max(1, this.viewRect.height);
    const cx = w / 2 - (uCenter - 0.5) * actualShownH * fullAspect;
    const cy = h / 2 - (vCenter - 0.5) * actualShownH;

    this.x = this.targetX = cx;
    this.y = this.targetY = cy;
    this.viewHeight = this.targetViewHeight = vh;
    this.syncFallback();
  }

  centerOn(wx: number, wy: number, maxViewH = 22): void {
    const fullAspect = this.viewRect.width / Math.max(1, this.viewRect.height);
    const vh = Math.min(this.targetViewHeight, maxViewH);
    const actualShownH = shownViewHeight(vh, fullAspect);
    const uCenter = (this.overlayRect.left + this.overlayRect.width / 2 - this.viewRect.left) / Math.max(1, this.viewRect.width);
    const vCenter = (this.overlayRect.top + this.overlayRect.height / 2 - this.viewRect.top) / Math.max(1, this.viewRect.height);
    this.targetViewHeight = clamp(vh, MIN_VIEW_HEIGHT, this.maxView);
    this.targetX = wx - (uCenter - 0.5) * actualShownH * fullAspect;
    this.targetY = wy - (vCenter - 0.5) * actualShownH;
  }

  /** Zoom smoothly around overlay pixel `(ox, oy)` by `notches` (>0 zooms out, <0 zooms in). */
  zoomBy(notches: number, ox: number, oy: number): void {
    if (notches === 0) return;
    const before = this.overlayToWorld(ox, oy, 0);
    const prev = this.targetViewHeight;
    const next = clamp(prev * ZOOM_STEP ** notches, MIN_VIEW_HEIGHT, this.maxView);
    if (next === prev) return;
    const k = next / prev;
    this.targetViewHeight = next;
    this.targetX = before.x + (this.targetX - before.x) * k;
    this.targetY = before.y + (this.targetY - before.y) * k;
  }

  /** Step zoom from toolbar buttons around the center of the visible viewport. */
  zoomStep(notches: number): void {
    this.zoomBy(notches, this.overlayRect.width / 2, this.overlayRect.height / 2);
  }

  /** Direct drag pan in screen CSS pixels (instantaneous for crisp mouse drag). */
  dragByPixels(dxPx: number, dyPx: number): void {
    const ppm = this.pixelsPerMetre();
    const dxW = dxPx / ppm;
    const dyW = dyPx / ppm;
    this.x -= dxW;
    this.y -= dyW;
    this.targetX = this.x;
    this.targetY = this.y;
    this.syncFallback();
  }

  /** Smooth WASD / arrow key pan in normalized direction `(vx, vy)`. */
  panByKeys(vx: number, vy: number, dt: number, fast = false): boolean {
    if (vx === 0 && vy === 0) return false;
    const len = Math.hypot(vx, vy) || 1;
    const speed = this.viewHeight * (fast ? 1.55 : 0.85);
    this.targetX += (vx / len) * speed * dt;
    this.targetY += (vy / len) * speed * dt;
    return true;
  }

  /** Advance smooth zoom/pan interpolation; returns true if the camera moved. */
  update(dt: number): boolean {
    const prevX = this.x;
    const prevY = this.y;
    const prevV = this.viewHeight;
    const kz = 1 - Math.exp(-ZOOM_RATE * Math.max(0, dt));
    const kp = 1 - Math.exp(-PAN_RATE * Math.max(0, dt));

    this.viewHeight = Math.exp(Math.log(this.viewHeight) + (Math.log(this.targetViewHeight) - Math.log(this.viewHeight)) * kz);
    if (Math.abs(this.viewHeight - this.targetViewHeight) < 1e-3) this.viewHeight = this.targetViewHeight;

    this.x += (this.targetX - this.x) * kp;
    this.y += (this.targetY - this.y) * kp;
    if (Math.abs(this.x - this.targetX) < 1e-4) this.x = this.targetX;
    if (Math.abs(this.y - this.targetY) < 1e-4) this.y = this.targetY;

    this.syncFallback();
    return Math.abs(this.x - prevX) > 1e-5 || Math.abs(this.y - prevY) > 1e-5 || Math.abs(this.viewHeight - prevV) > 1e-5;
  }

  /** Push the live camera override onto the WebGL2 `Game.camera`. */
  applyTo(cam: Camera): void {
    this.pin.x = this.x;
    this.pin.y = this.y;
    this.pin.viewHeight = this.viewHeight;
    this.pin.height = editorCameraHeight(this.viewHeight);
    cam.snap(this.x, this.y);
    cam.override = this.pin;
  }

  /** Screen CSS pixels per world metre on the floor plane (`z = 0`). */
  pixelsPerMetre(): number {
    const fullAspect = this.viewRect.width / Math.max(1, this.viewRect.height);
    const shownH = shownViewHeight(this.viewHeight, fullAspect);
    return this.viewRect.height / Math.max(0.1, shownH);
  }

  worldToOverlay(wx: number, wy: number, z = 0, liveCam?: Camera): Point {
    const cam = liveCam ?? this.fallback;
    if (!liveCam) this.syncFallback();
    return projectToOverlay(cam, this.viewRect, this.overlayRect, wx, wy, z);
  }

  overlayToWorld(ox: number, oy: number, z = 0, liveCam?: Camera): Point {
    const cam = liveCam ?? this.fallback;
    if (!liveCam) this.syncFallback();
    return overlayToWorld(cam, this.viewRect, this.overlayRect, ox, oy, z);
  }

  private syncFallback(): void {
    this.fallback.aspect = this.viewRect.width / Math.max(1, this.viewRect.height);
    this.pin.x = this.x;
    this.pin.y = this.y;
    this.pin.viewHeight = this.viewHeight;
    this.pin.height = editorCameraHeight(this.viewHeight);
    this.fallback.override = this.pin;
  }
}
