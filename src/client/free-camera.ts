/**
 * The dead's free camera (client/systems/spectate.ts; the match rule `freeCamera`): a spot over the map the player
 * moves — the move keys or the left stick, faster with the spectating's Fast key held — and zooms with the wheel,
 * within the match's limits: never more of the world than the match's screen while its fog of war is on (docs/plan
 * D26: client/view-box.ts `zoomLimit` — the 16:9 box at rest), never closer than a few metres. The camera's alone:
 * nothing of it is the match's, and nothing of what the player is sent depends on where it is.
 */
import type { SimRules } from "../sim/state";
import { zoomLimit } from "./view-box";

/** How fast it moves (view heights a second; Fast: this many times), how a notch of the wheel zooms, its nearest and farthest view (m). */
export const FREE = { speed: 0.9, fast: 2.6, zoomStep: 1.12, least: 8, most: 44 } as const;

export class FreeCamera {
  /** Where it looks. */
  readonly spot = { x: 0, y: 0 };
  /** The player's zoom over the settings' view (1: none). */
  private zoom = 1;

  /** Taken up where the camera looks now, at the settings' own zoom. */
  place(x: number, y: number): void {
    this.spot.x = x;
    this.spot.y = y;
    this.zoom = 1;
  }

  /**
   * One frame's move: `move` (the move vector, length ≤ 1), faster while `fast` is held, over `realSeconds`, for a view
   * `viewHeight` tall — held to the map (`w` × `h` m).
   */
  move(move: Readonly<{ x: number; y: number }>, fast: boolean, realSeconds: number, viewHeight: number, w: number, h: number): void {
    const reach = viewHeight * FREE.speed * (fast ? FREE.fast : 1) * Math.max(0, realSeconds);
    this.spot.x = Math.max(0, Math.min(w, this.spot.x + move.x * reach));
    this.spot.y = Math.max(0, Math.min(h, this.spot.y + move.y * reach));
  }

  /** The wheel: `notches` out (+) or in (−). */
  zoomBy(notches: number): void {
    if (notches !== 0) this.zoom *= FREE.zoomStep ** notches;
  }

  /** The view's height it asks for (m): the settings' `base` by its zoom, held within the match's limits — and the zoom held with it. */
  viewHeight(base: number, rules: Readonly<Pick<SimRules, "fogOfWar" | "botViewHalfWidth" | "botViewHalfHeight">>): number {
    const most = rules.fogOfWar ? Math.min(FREE.most, zoomLimit(rules)) : FREE.most;
    const least = Math.min(FREE.least, most);
    const v = Math.max(least, Math.min(most, base * this.zoom));
    this.zoom = base > 0 ? v / base : 1;
    return v;
  }
}
