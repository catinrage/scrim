/**
 * The main menu's gate (docs/plan D25: the main menu is the first screen): a
 * page opened without game options opens on the menu; an address that names
 * a match — a mode, a map, bots, any other game option (client/url-options.ts
 * `GAME_OPTIONS`) — opens that match directly, as it always did, and so does
 * the shot harness's (`?manual`). The address may say which itself:
 * `?menu=1` (or a bare `?menu`) is the menu whatever else it names, `?menu=0`
 * the match.
 *
 * Either way the page has a menu: a match opened by its address offers the
 * way back to it from its pause menu and its results (client/session).
 */
import { GAME_OPTIONS } from "../../client/url-options";

/** The option that says it outright. */
export const MENU_OPTION = "menu";

/** Does the page open on its main menu? Its address says so (`?menu=1`, `?menu`; not `?menu=0`, `off` or `false`), or names no match. */
export function menuRequested(params: URLSearchParams): boolean {
  const value = params.get(MENU_OPTION);
  if (value !== null) return value !== "0" && value !== "off" && value !== "false";
  return !GAME_OPTIONS.some((option) => params.has(option));
}
