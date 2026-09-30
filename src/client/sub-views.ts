/**
 * Views a frame renders besides the camera's (the portal gun: a portal's
 * window shows the live world round the other end of its pair —
 * render/portal-views.ts). Each is asked for once a frame in `update`, before
 * any system draws (client/systems/portals.ts): what the FrameBuilder turns
 * into a WindowView with a FrameView of its own (render/frame.ts), and the
 * floor rect it shows, so the systems that cull to the camera's view (props,
 * lamps) keep what stands in it too (`near`).
 */
import type { RGB } from "../core/math";
import type { ViewRect } from "./world-props";

/** At most this many live windows a frame (each is a small render of its own): the nearest the camera. */
export const MAX_WINDOWS = 2;

/** A window asked for: where it lies, what it shows, and the view that renders it. */
export interface WindowRequest {
  /** This end (the window lies on the floor in front of it) and the other end: centres on their faces, outward normals. */
  x: number;
  y: number;
  nx: number;
  ny: number;
  fromX: number;
  fromY: number;
  fromNx: number;
  fromNy: number;
  reach: number;
  wide: number;
  rim: RGB;
  core: RGB;
  open: number;
  shows: number;
  seed: number;
  /** It shows the live view round the other end (else it only swirls: a lone portal, or past the budget). */
  live: boolean;
  /** The view round the other end: its camera's centre and view height (m), its fog's eye and the way it looks. */
  camX: number;
  camY: number;
  viewHeight: number;
  eyeX: number;
  eyeY: number;
  eyeZ: number;
  aim: number;
  /** The other end's entity: its view does not show it (it looks out of it). */
  hide: number;
}

export class SubViews {
  /** This frame's windows (reused records: never keep one). */
  readonly windows: WindowRequest[] = [];
  /** The floor each shows (its camera's view), grown by a margin. */
  readonly rects: ViewRect[] = [];
  private readonly pool: WindowRequest[] = [];

  clear(): void {
    this.windows.length = 0;
    this.rects.length = 0;
  }

  /** A fresh window record (filled by the caller), and — a live one — its view's floor rect grown by `margin` m. */
  add(fill: (w: WindowRequest) => void, margin: number): WindowRequest {
    let w = this.pool[this.windows.length];
    if (!w) {
      w = { x: 0, y: 0, nx: 0, ny: 0, fromX: 0, fromY: 0, fromNx: 0, fromNy: 0, reach: 0, wide: 0, rim: [0, 0, 0], core: [0, 0, 0], open: 0, shows: 0, seed: 0, live: false, camX: 0, camY: 0, viewHeight: 1, eyeX: 0, eyeY: 0, eyeZ: 0, aim: 0, hide: -1 };
      this.pool.push(w);
    }
    fill(w);
    this.windows.push(w);
    if (!w.live) return w;
    const h = w.viewHeight / 2 + margin;
    this.rects.push({ x0: w.camX - h, y0: w.camY - h, x1: w.camX + h, y1: w.camY + h });
    return w;
  }

  /** Does a thing at (x, y) reaching `r` m stand in one of the windows' views? */
  near(x: number, y: number, r: number): boolean {
    for (const b of this.rects) if (x + r >= b.x0 && x - r <= b.x1 && y + r >= b.y0 && y - r <= b.y1) return true;
    return false;
  }
}
