/**
 * Fair 16:9 viewport framing and zoom limits: every player sees the exact same 16:9 combat arena (`viewHeight` tall
 * by `viewHeight × 16/9` wide) regardless of monitor aspect ratio or window shape:
 *
 * - **`fit` (default, Strict Fit 16:9)**: CSS frames `#view` and `#ui` to 16:9 centered on matte bars (and the
 *   renderer falls back to matte bars outside the 16:9 play box if the framebuffer is ever non-16:9).
 * - **`fill` (opt-in, Fog-Masked Fill)**: `containViewHeight` fits the entire 16:9 arena inside any screen without
 *   cropping either axis; static terrain fills extra edges under a dark fog mask while hardware scissor + HUD clipping
 *   hide every dynamic entity, projectile, particle, and tag outside the 16:9 play box.
 * - **Cover (`shownViewHeight`)**: kept for the Map Editor and menu backdrop where full-window fill with no bars is
 *   desired.
 * - **Zoom cap (`footViewHeight`)**: `game.view` zoom-out is capped to `zoomLimit(rules)` in all non-Sandbox matches
 *   (even when fog of war is off) and in Sandbox whenever fog of war is on.
 */
import type { SimRules } from "../sim/state";
import { DEFAULT_MODE } from "../sim/teams/modes";

/** The view box's shape (width / height): the match's screen's (DEFAULT_RULES' botViewHalfWidth / botViewHalfHeight). */
export const BOX_ASPECT = 16 / 9;

/** Tolerance below which a viewport's aspect ratio is treated as exact 16:9 (no play-box clipping needed). */
const ASPECT_EPS = 1e-4;

/** Cover-crop view height (m): keeps width <= viewHeight * 16/9 and height <= viewHeight (used by Map Editor & backdrop). */
export function shownViewHeight(viewHeight: number, aspect: number): number {
  return aspect > BOX_ASPECT ? (viewHeight * BOX_ASPECT) / aspect : viewHeight;
}

/** Contain view height (m): fits the entire 16:9 arena (`viewHeight * 16/9` × `viewHeight`) inside `aspect` with zero cropping. */
export function containViewHeight(viewHeight: number, aspect: number): number {
  return aspect > 0 && aspect < BOX_ASPECT ? (viewHeight * BOX_ASPECT) / aspect : viewHeight;
}

/** What of the floor a cover-cropped window of `aspect` shows (m) for a box `viewHeight` tall. */
export function shownBox(viewHeight: number, aspect: number): { readonly width: number; readonly height: number } {
  const height = shownViewHeight(viewHeight, aspect);
  return { width: height * aspect, height };
}

/** What of the floor a contain-fitted window of `aspect` shows (m) for a 16:9 box `viewHeight` tall. */
export function containedBox(viewHeight: number, aspect: number): { readonly width: number; readonly height: number } {
  const height = containViewHeight(viewHeight, aspect);
  return { width: height * aspect, height };
}

/** True when `aspect` differs materially from 16:9 and requires matte bars or fog-masked play-box clipping. */
export function isNonStandardAspect(aspect: number): boolean {
  return aspect > 0 && Math.abs(aspect - BOX_ASPECT) > ASPECT_EPS;
}

/** Half-size (0..0.5) of the centered 16:9 playable arena in normalised screen UVs for a canvas of `aspect`. */
export function playBoxUv(aspect: number): { readonly halfU: number; readonly halfV: number } {
  if (!isNonStandardAspect(aspect)) return { halfU: 0.5, halfV: 0.5 };
  return aspect > BOX_ASPECT
    ? { halfU: (0.5 * BOX_ASPECT) / aspect, halfV: 0.5 }
    : { halfU: 0.5, halfV: (0.5 * aspect) / BOX_ASPECT };
}

/** True when normalised screen coordinates `(u, v)` lie inside the centered 16:9 playable box for `aspect`. */
export function inPlayBoxUv(u: number, v: number, aspect: number, padU = 0, padV = 0): boolean {
  const box = playBoxUv(aspect);
  return Math.abs(u - 0.5) <= box.halfU + padU && Math.abs(v - 0.5) <= box.halfV + padV;
}

/** Pixel scissor rectangle `[x, y, w, h]` for the centered 16:9 playable box inside a `width × height` target, or null when full-frame. */
export function playBoxScissor(width: number, height: number, halfU: number, halfV: number): readonly [number, number, number, number] | null {
  if (halfU >= 0.4999 && halfV >= 0.4999) return null;
  const w = Math.max(1, Math.min(width, Math.round(width * halfU * 2)));
  const h = Math.max(1, Math.min(height, Math.round(height * halfV * 2)));
  if (w >= width && h >= height) return null;
  const x = Math.max(0, Math.floor((width - w) / 2));
  const y = Math.max(0, Math.floor((height - h) / 2));
  return [x, y, w, h];
}

/** The tallest box the zoom may ask for under these rules (m): the match's screen at rest. */
export function zoomLimit(rules: Readonly<Pick<SimRules, "botViewHalfWidth" | "botViewHalfHeight">>): number {
  return 2 * Math.min(rules.botViewHalfHeight, rules.botViewHalfWidth / BOX_ASPECT);
}

/** The view height the settings' zoom (`asked`, m) gives on foot: `limit`, the rules to cap by (null: uncapped). */
export function zoomedViewHeight(asked: number, limit: Readonly<Pick<SimRules, "botViewHalfWidth" | "botViewHalfHeight">> | null): number {
  return limit ? Math.min(asked, zoomLimit(limit)) : asked;
}

type ZoomState = {
  readonly mode: { readonly id: string };
  readonly rules: Readonly<Pick<SimRules, "botViewHalfWidth" | "botViewHalfHeight" | "tools">>;
};

/** True only in a Sandbox match with sandbox tools enabled (never in TDM, DM, Strike, CTF, BR, etc.). */
export function isSandboxFreeZoom(state: ZoomState): boolean {
  return state.mode.id === DEFAULT_MODE && state.rules.tools;
}

/**
 * Allowed foot-camera view height (m): capped to `zoomLimit(rules)` in every non-Sandbox match (even with fog of war
 * off) and in Sandbox whenever fog of war is enabled. Players may still zoom in closer than the limit.
 */
export function footViewHeight(asked: number, state: ZoomState, fogEnabled: boolean): number {
  return zoomedViewHeight(asked, !fogEnabled && isSandboxFreeZoom(state) ? null : state.rules);
}
