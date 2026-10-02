/**
 * The shell's way into the page (src/main.ts): when the address asks for the
 * main menu (gate.ts: `?menu=1`, until the owner approves the look), the page
 * gets the menu as its session opens it (client/session `MenuPort`): the
 * options of the match behind it — nobody playing —, and the shell opened on
 * that match's game, each time the session comes back to the menu. Any other
 * address gets null, and the page opens its match exactly as it did before
 * the menu existed.
 */
import { backdropOptions } from "../../client/backdrop/director";
import type { MenuPort } from "../../client/session/session";
import { MENU_STAGE } from "../../client/looks/backdrops";
import { optionsFromQuery } from "../../client/url-options";
import { DEFAULT_SETTINGS } from "../../client/settings";
import { SettingsHost } from "../../client/config/host";
import { browserStorage, SettingsStore } from "../../client/config/store";
import { menuRequested } from "./gate";
import type { ShellState } from "./model";
import { userSettings } from "./settings-page";
import { withoutSetup } from "./setup";
import { Shell } from "./shell";

/** Inside the desktop app (Electron names itself in the user agent): a page there can close its window. */
export const isDesktopApp = (userAgent: string = typeof navigator === "undefined" ? "" : navigator.userAgent): boolean => /\bElectron\/\d/.test(userAgent);

/** The S logo the loading screen already shows (src/index.html): the page's own copy of the artwork, loaded once. */
const pageLogo = (): string | null => document.querySelector<HTMLImageElement>("#loading .loading-logo")?.src || null;

/**
 * `profile`: the page's settings, live (src/main.ts makes them); absent, one over the page's storage — none on the
 * shot harness's page (`?manual`), which remembers nothing.
 */
export function prepareShell(params: URLSearchParams, profile?: SettingsHost): MenuPort | null {
  if (!menuRequested(params)) return null;
  // The shot harness's page (`?manual`) remembers nothing and animates nothing, as its HUD does.
  const manual = params.has("manual");
  const host = profile ?? new SettingsHost(new SettingsStore(manual ? null : browserStorage()));
  const user = userSettings(host);
  // What of the page's own address a match started from the menu keeps: everything that is not a setup's to say.
  const page = optionsFromQuery(withoutSetup(params));
  // Where the menu was left, for the next time it opens (the player comes back from a match).
  let state: ShellState | undefined;
  return {
    backdrop: () => {
      // What the player changed in a match's settings page since (the volumes, the quality) is theirs here too.
      Object.assign(user, DEFAULT_SETTINGS, host.fields());
      return backdropOptions(MENU_STAGE, user);
    },
    open(game, play) {
      const shell = new Shell(game, { stage: MENU_STAGE, user, profile: host, desktop: isDesktopApp(), still: manual, logo: pageLogo(), play, page, state, keep: (s) => (state = s) });
      game.addSystem(shell);
      return shell;
    },
  };
}
