/**
 * The shell's way into the page (src/main.ts): when the address asks for the
 * main menu (gate.ts: `?menu=1`, until the owner approves the look), the page
 * builds its game as the menu's backdrop instead of a match — `options` — and
 * opens the shell on it — `open`. Any other address gets null, and the page
 * goes on exactly as it did before the menu existed.
 */
import { backdropOptions } from "../../client/backdrop/director";
import type { Game, GameOptions } from "../../client/game";
import { MENU_STAGE } from "../../client/looks/backdrops";
import { browserStore } from "../prefs";
import { menuRequested } from "./gate";
import { userSettings } from "./settings-page";
import { Shell } from "./shell";

export interface PreparedShell {
  /** The options of the game to build: the match behind the menu, nobody playing. */
  readonly options: GameOptions;
  /** Open the shell on that game, once it is built. Its `enter` brings the menu in (after the loading screen). */
  open(game: Game): Shell;
}

/** Inside the desktop app (Electron names itself in the user agent): a page there can close its window. */
export const isDesktopApp = (userAgent: string = typeof navigator === "undefined" ? "" : navigator.userAgent): boolean => /\bElectron\/\d/.test(userAgent);

/** The S logo the loading screen already shows (src/index.html): the page's own copy of the artwork, loaded once. */
const pageLogo = (): string | null => document.querySelector<HTMLImageElement>("#loading .loading-logo")?.src || null;

export function prepareShell(params: URLSearchParams): PreparedShell | null {
  if (!menuRequested(params)) return null;
  // The shot harness's page (`?manual`) remembers nothing and animates nothing, as its HUD does.
  const manual = params.has("manual");
  const store = browserStore();
  const user = userSettings(store, !manual);
  return {
    options: backdropOptions(MENU_STAGE, user),
    open(game) {
      const shell = new Shell(game, { stage: MENU_STAGE, user, store, desktop: isDesktopApp(), still: manual, logo: pageLogo() });
      game.addSystem(shell);
      return shell;
    },
  };
}
