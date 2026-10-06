/**
 * The view box (owner, 2026-10-06: "a thin and wide window gives a bigger view box"): how much of the world the camera
 * shows is a box of the world — `viewHeight` tall by `viewHeight` × 16/9 wide (BOX_ASPECT: the match's screen,
 * sim/perception/screen.ts, is that shape) — whatever the shape or the size of the window. A window of another shape
 * shows the box scaled to cover it, the excess cropped: a wider one all of its width and less of its height, a taller
 * one all of its height and less of its width — never more world in either axis. The window's size changes only how
 * sharp the picture is.
 *
 * And the zoom (Settings › Camera › View) goes no further out than the match's screen while the fog of war hides
 * anything: the box at rest, leaned toward the cursor as far as the camera leans, then lies inside what the rule lets
 * its player see — what a server sends (sim/interest/) and what the fog leaves undimmed. With nothing hidden (the fog
 * off, a spectator) the zoom is the settings' own.
 */
import type { SimRules } from "../sim/state";

/** The view box's shape (width / height): the match's screen's (DEFAULT_RULES' botViewHalfWidth / botViewHalfHeight). */
export const BOX_ASPECT = 16 / 9;

/** How tall a view of the floor the camera shows in a window of `aspect` (width / height) for a box `viewHeight` tall (m). */
export function shownViewHeight(viewHeight: number, aspect: number): number {
  return aspect > BOX_ASPECT ? (viewHeight * BOX_ASPECT) / aspect : viewHeight;
}

/** What of the floor a window of `aspect` shows (m) for a box `viewHeight` tall: never wider than the box, never taller. */
export function shownBox(viewHeight: number, aspect: number): { readonly width: number; readonly height: number } {
  const height = shownViewHeight(viewHeight, aspect);
  return { width: height * aspect, height };
}

/** The tallest box the zoom may ask for under these rules while the fog hides anything (m): the match's screen at rest. */
export function zoomLimit(rules: Readonly<Pick<SimRules, "botViewHalfWidth" | "botViewHalfHeight">>): number {
  return 2 * Math.min(rules.botViewHalfHeight, rules.botViewHalfWidth / BOX_ASPECT);
}

/** The view height the settings' zoom (`asked`, m) gives on foot: `fog`, the rules the fog of war hides by (null: nothing hidden). */
export function zoomedViewHeight(asked: number, fog: Readonly<Pick<SimRules, "botViewHalfWidth" | "botViewHalfHeight">> | null): number {
  return fog ? Math.min(asked, zoomLimit(fog)) : asked;
}
