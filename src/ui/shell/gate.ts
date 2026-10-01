/**
 * The main menu's gate (docs/plan/milestones/shell.md SH.2): until the owner
 * approves the look, the page opens the menu only when its address asks —
 * `?menu=1` (or a bare `?menu`). Every other address opens its match
 * directly, exactly as before the menu existed, the shot harness's too.
 */

/** The option that asks for the menu. */
export const MENU_OPTION = "menu";

/** The page's address asks for the main menu: `?menu=1`, `?menu` (not `?menu=0`, `off` or `false`). */
export function menuRequested(params: URLSearchParams): boolean {
  const value = params.get(MENU_OPTION);
  return value !== null && value !== "0" && value !== "off" && value !== "false";
}
