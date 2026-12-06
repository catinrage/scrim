/**
 * The shell's way into the page (src/main.ts): the main menu as the page's
 * session opens it (client/session `MenuPort`) — the options of the match
 * behind it, nobody playing, and the shell opened on that match's game, each
 * time the session comes to the menu. Every page has it: one opened without
 * game options opens on it (gate.ts), one whose address names a match comes
 * to it by "Main menu".
 */
import { menuClock, stageAt } from "../../client/backdrop/clock";
import { backdropOptions } from "../../client/backdrop/director";
import type { MenuPort } from "../../client/session/session";
import { canHost, canQuit, lanDiscovery, quitApp } from "../../client/desktop-bridge";
import { addonMetas, addonNames, canOpenAddonsFolder, openAddonsFolder, refreshAddons } from "../../client/addons";
import { MENU_STAGE, STAGES } from "../../client/looks/backdrops";
import { optionsFromQuery } from "../../client/url-options";
import { DEFAULT_SETTINGS, type SandboxSettings } from "../../client/settings";
import { SettingsHost } from "../../client/config/host";
import { browserStorage, SettingsStore } from "../../client/config/store";
import { cleanName, DEFAULT_NAME, NAME_SETTING, RecentServers } from "../../client/join/recent";
import type { ReplayStore } from "../../client/replays/store";
import type { EditorOpenTarget } from "../../editor/host";
import { menuRequested } from "./gate";
import type { ShellState } from "./model";
import { withoutSetup } from "./setup";
import { Shell } from "./shell";

/** The player's settings: the defaults under what the page's settings keep (client/config/store.ts). */
export function userSettings(profile: Pick<SettingsHost, "fields">): SandboxSettings {
  return { ...DEFAULT_SETTINGS, ...profile.fields() };
}

/** `params` without an hour (`?time=`). */
function withoutHour(params: URLSearchParams): URLSearchParams {
  const rest = new URLSearchParams(params);
  rest.delete("time");
  return rest;
}

/** The S logo the loading screen already shows (src/index.html): the page's own copy of the artwork, loaded once. */
const pageLogo = (): string | null => document.querySelector<HTMLImageElement>("#loading .loading-logo")?.src || null;

/**
 * `profile`: the page's settings, live (src/main.ts makes them); absent, one over the page's storage — none on the
 * shot harness's page (`?manual`), which remembers nothing. `servers`: what the page remembers of joining servers
 * (the menu's Join lists it); absent, the page's storage is asked. `replays`: the player's replays (the menu's
 * Replays lists them); absent, the menu has no such entry.
 */
export function prepareShell(params: URLSearchParams, profile?: SettingsHost, servers?: RecentServers, replays?: ReplayStore, openEditor?: (target?: EditorOpenTarget) => void): MenuPort {
  // The shot harness's page (`?manual`) remembers nothing and animates nothing, as its HUD does.
  const manual = params.has("manual");
  const host = profile ?? new SettingsHost(new SettingsStore(manual ? null : browserStorage()));
  const user = userSettings(host);
  // What of the page's own address a match started from the menu keeps: everything that is not a setup's to say.
  const page = optionsFromQuery(withoutSetup(params));
  const recent = servers ?? new RecentServers(manual ? null : browserStorage());
  // The menu's hour: the computer's, read as each stage is made and followed while it stays (client/backdrop/clock.ts).
  // (An hour the address names is the menu's only on a page that opens on it: a match's `?time=` is that match's.)
  const clock = menuClock(menuRequested(params) ? params : withoutHour(params));
  // A name remembered before it was a setting (client/join/recent.ts kept it itself) is carried over, once.
  if (host.isDefault(NAME_SETTING) && recent.name !== DEFAULT_NAME) host.set(NAME_SETTING, recent.name);
  // Where the menu was left, for the next time it opens (the player comes back from a match).
  let state: ShellState | undefined;
  // … and whether it was left to watch a tape of its Replays page: the menu that follows opens on that page.
  let onReplays = false;
  return {
    backdrop: (stage) => {
      // What the player changed in a match's settings page since (the volumes, the quality) is theirs here too.
      Object.assign(user, DEFAULT_SETTINGS, host.fields());
      // The menu's own stage — or, asked for by its map, the stage of a game whose scene is on another ground.
      return backdropOptions(stageAt(STAGES[stage ?? ""] ?? MENU_STAGE, clock), user);
    },
    open(game, play, restage) {
      // Inside the desktop app (its bridge is there: client/desktop-bridge.ts) the menu has Quit, the settings the window's row.
      // (The shell joins its stage's game itself — `Shell.stage` —, and each stage that follows it.)
      return new Shell(game, {
        stage: MENU_STAGE,
        clock,
        user,
        profile: host,
        desktop: canQuit(),
        quit: quitApp,
        still: manual,
        logo: pageLogo(),
        play,
        page,
        state,
        keep: (s, watched) => {
          state = s;
          onReplays = watched;
        },
        ...(replays ? { replays, onReplays } : {}),
        // (Read as the menu opens: a server joined since is on the list when the player comes back.)
        join: {
          recent: recent.list(),
          get name() {
            return cleanName(host.get(NAME_SETTING));
          },
        },
        named: (name) => host.set(NAME_SETTING, cleanName(name)),
        // (Where the desktop app starts the server for it: a browser's page hosts nothing.)
        hosting: canHost(),
        // (UDP LAN server discovery: desktop app only; absent in browser builds and manual shot harness.)
        ...(!manual && lanDiscovery() ? { lan: lanDiscovery()! } : {}),
        // (The addons the app's folder had as the page booted, or since: client/addons.ts.)
        scripts: addonNames(),
        addons: addonMetas(),
        ...(canOpenAddonsFolder()
          ? {
              canOpenAddons: true,
              openAddons: () => openAddonsFolder(),
              refreshAddons: async () => {
                await refreshAddons();
                return { scripts: addonNames(), addons: addonMetas() };
              },
            }
          : {}),
        ...(restage ? { restage } : {}),
        ...(openEditor ? { openEditor } : {}),
      });
    },
  };
}
