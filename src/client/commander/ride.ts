/**
 * Possession's camera (base war: the design's "camera swoops into the unit"): the commander's view diving into a unit
 * of the player's side as the match is asked for it (the order `possess`), stepping aside once the match says it is
 * ridden and the dive has landed — the player is that soldier then, the game's own keys and camera —, and coming back
 * when the ride ends (B: `release`, or a death in it), where the camera was, rising to the height it left. The
 * client's alone: what is ridden is the match's (the port's `riding`).
 */
import type { Point } from "../camera";
import type { CmdState, CmdUnit } from "./port";
import type { CommanderZoom } from "./zoom";

/**
 * The dive hands over once the view is within `land` × the nearest; a unit asked for that the match has not given
 * within `wait` s is let go.
 */
export const RIDE = { land: 1.06, wait: 3 } as const;

/** What a frame of the ride makes of the view: shown (the commander's), or stepped aside (the soldier's). */
export type RideFrame = "command" | "ride";

export class CommanderRide {
  /** The unit asked for (the dive), since when (the view's clock). */
  swoop: { unit: number; since: number } | null = null;
  /** Riding now: the view is aside. */
  riding = false;
  /** The view's height to rise back to, and the camera as the ride left it. */
  private back = 0;
  private readonly left = { x: 0, y: 0, view: 0 };

  /** Unit `u` asked for: the dive begins (the height now kept to rise back to — `fallback` when it is already low). */
  start(u: CmdUnit, zoom: CommanderZoom, clock: number, fallback: number): void {
    this.back = zoom.target > zoom.least * 1.5 ? zoom.target : fallback;
    this.swoop = { unit: u.id, since: clock };
    zoom.dive(u.x, u.y);
  }

  /** The match refused it: no dive. */
  refused(): void {
    this.swoop = null;
  }

  /**
   * One frame: the dive kept on its unit (or the body standing where it stood), the hand-over once it lands, the way
   * back. `show` steps the view aside (false) or brings it back (true); `camera` is where the camera is now, `me` the
   * player's body.
   */
  frame(st: CmdState, zoom: CommanderZoom, clock: number, camera: Readonly<Point> & { readonly viewHeight: number }, me: Readonly<Point> | null, show: (shown: boolean) => void): RideFrame {
    if (st.riding) {
      if (!this.riding && (this.swoop === null || zoom.view <= zoom.least * RIDE.land)) {
        this.riding = true;
        this.swoop = null;
        show(false);
      }
      if (this.riding) {
        this.left.x = camera.x;
        this.left.y = camera.y;
        this.left.view = camera.viewHeight;
        return "ride";
      }
      // (Still diving: onto the body, which stands where the unit stood.)
      if (me) zoom.dive(me.x, me.y);
    } else if (this.riding) {
      this.riding = false;
      show(true);
      zoom.place(this.left.x, this.left.y, this.left.view);
      zoom.target = Math.max(zoom.least, Math.min(zoom.most, this.back || zoom.most));
    } else if (this.swoop) {
      // Diving to a unit the match has not given yet: after it as it walks, else let go.
      const u = st.units.find((x) => x.id === this.swoop!.unit);
      if (u) zoom.dive(u.x, u.y);
      if (!u || clock - this.swoop.since > RIDE.wait) this.swoop = null;
    }
    return "command";
  }

  reset(): void {
    this.swoop = null;
    this.riding = false;
  }
}
