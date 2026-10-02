/**
 * The channels the window's preload and the app speak on (desktop/preload.ts, desktop/bridge.ts). A file of its own:
 * the preload is bundled with this and the page's contract (src/client/desktop-api.ts) and nothing more.
 */
export const CHANNEL = {
  /** The preload is in the page (sent once, as it loads). */
  hello: "scrim:preload",
  quit: "scrim:quit",
  /** The window's mode now (invoke). */
  mode: "scrim:window-mode",
  /** Ask for another (invoke): answers the mode the window is in after. */
  setMode: "scrim:set-window-mode",
  /** The mode changed (the app to the page). */
  changed: "scrim:window-mode-changed",
  /** Host a game with this setup (invoke): answers once the server listens, or with why it does not (desktop/host.ts). */
  host: "scrim:host",
  /** Stop the game the page hosts. */
  stopHost: "scrim:stop-host",
} as const;

/** How the app tells the preload the origin of the game's own page (`webPreferences.additionalArguments`). */
export const ORIGIN_ARG = "--scrim-origin=";
