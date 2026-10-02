/**
 * The shell's way into the page (src/main.ts): the main menu as the page's
 * session opens it (client/session `MenuPort`) — the options of the match
 * behind it, nobody playing, and the shell opened on that match's game, each
 * time the session comes to the menu. Every page has it: one opened without
 * game options opens on it (gate.ts), one whose address names a match comes
 * to it by "Main menu".
 */
import { backdropOptions } from "../../client/backdrop/director";
import type { MenuPort } from "../../client/session/session";
import { MENU_STAGE } from "../../client/looks/backdrops";
import { optionsFromQuery } from "../../client/url-options";
import { DEFAULT_SETTINGS, type SandboxSettings } from "../../client/settings";
import { SettingsHost } from "../../client/config/host";
import { browserStorage, SettingsStore } from "../../client/config/store";
import type { ShellState } from "./model";
import { withoutSetup } from "./setup";
import { Shell } from "./shell";

/** The player's settings: the defaults under what the page's settings keep (client/config/store.ts). */
export function userSettings(profile: Pick<SettingsHost, "fields">): SandboxSettings {
  return { ...DEFAULT_SETTINGS, ...profile.fields() };
}

/** Inside the desktop app (Electron names itself in the user agent): a page there can close its window. */
export const isDesktopApp = (userAgent: string = typeof navigator === "undefined" ? "" : navigator.userAgent): boolean => /\bElectron\/\d/.test(userAgent);

/** The S logo the loading screen already shows (src/index.html): the page's own copy of the artwork, loaded once. */
const pageLogo = (): string | null => document.querySelector<HTMLImageElement>("#loading .loading-logo")?.src || null;

/**
 * `profile`: the page's settings, live (src/main.ts makes them); absent, one over the page's storage — none on the
 * shot harness's page (`?manual`), which remembers nothing.
 */
export function prepareShell(params: URLSearchParams, profile?: SettingsHost): MenuPort {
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
