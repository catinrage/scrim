/**
 * What the stealth marks need of a frame to stand in the world (ui/watch-marks.ts `WatchFrame`), from the game's:
 * the camera's projection, each soldier's drawn pose, where a name tag stands, a metre and a rem in pixels. Kept
 * apart from the overlay (ui/game-ui.ts), which only asks for one a frame.
 */
import type { Point } from "../client/camera";
import type { Pose } from "../client/interpolate";
import type { ClientContext, FrameInfo } from "../client/system";
import { tagAnchor, type Projector } from "./floaters";
import type { WatchFrame } from "./watch-marks";
import type { KnownSoldier } from "../sim/known";

/** A frame with nothing to mark. */
export const IDLE_WATCH: WatchFrame = { project: () => ({ x: 0, y: 0 }), pose: (_id, x, y) => ({ x, y }), tag: () => null, me: null, w: 0, h: 0, metre: 1, rem: 16, fade: 1 };

export class WatchFrames {
  private readonly body: Pose = { x: 0, y: 0, z: 0, angle: 0 };
  private readonly other: Pose = { x: 0, y: 0, z: 0, angle: 0 };
  private readonly mine: Point = { x: 0, y: 0 };
  private remFor = "";
  private remPx = 16;

  /**
   * This frame's: `me` the local soldier (none: the marks have nobody to point at), `proj` the overlay's projector
   * (name tags), a w × h view, `fade` how much of what is pinned to the world shows (a whiteout fades it).
   */
  of(ctx: ClientContext, frame: FrameInfo, me: Readonly<KnownSoldier> | undefined, proj: Projector, w: number, h: number, fade: number): WatchFrame {
    const aspect = ctx.aspect();
    const body = me ? frame.interp.pose(me.id, me.x, me.y, 0, me.aim, frame.alpha, this.body) : null;
    if (body) {
      this.mine.x = body.x;
      this.mine.y = body.y;
    }
    return {
      project: (x, y, z) => {
        const p = ctx.camera.worldToScreen(x, y, aspect, z);
        return { x: p.x * w, y: p.y * h };
      },
      pose: (id, x, y) => frame.interp.pose(id, x, y, 0, 0, frame.alpha, this.other),
      tag: (x, y) => tagAnchor(proj, x, y),
      me: body ? this.mine : null,
      w,
      h,
      metre: h / ctx.camera.view().viewHeight,
      rem: this.rem(w, h),
      fade,
    };
  }

  /** The page's rem in CSS px (the overlay scales with the window: styles.css), read again only when the view's size changes. */
  private rem(w: number, h: number): number {
    const key = `${w}x${h}`;
    if (key !== this.remFor) {
      this.remFor = key;
      this.remPx = typeof getComputedStyle === "undefined" ? 16 : Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    }
    return this.remPx;
  }
}
