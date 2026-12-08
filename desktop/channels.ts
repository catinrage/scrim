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
  /** The player's replays, files in the app's profile (desktop/replays.ts; each an invoke): the files kept; one's bytes; bytes kept as a new file; one removed; one shown in the file manager; one the player picks, brought in. */
  replays: "scrim:replays",
  replayRead: "scrim:replay-read",
  replaySave: "scrim:replay-save",
  replayRemove: "scrim:replay-remove",
  replayReveal: "scrim:replay-reveal",
  replayPick: "scrim:replay-pick",
  /** The datagram socket of the page's link to a server (desktop/lane.ts): open it (invoke: is there one?), a datagram out, let go of it; and a datagram in (the app to the page). */
  laneOpen: "scrim:lane-open",
  laneSend: "scrim:lane-send",
  laneClose: "scrim:lane-close",
  laneData: "scrim:lane-data",
  /** The profile's addons/ folder (desktop/addons.ts; each an invoke): scripts, packages, metadata, package data, scaffolder, reveal. */
  addons: "scrim:addons",
  addonRead: "scrim:addon-read",
  addonReadScripts: "scrim:addon-read-scripts",
  addonMeta: "scrim:addon-meta",
  addonPackageData: "scrim:addon-package-data",
  addonCreatePackage: "scrim:addon-create-package",
  addonWriteMap: "scrim:addon-write-map",
  addonReveal: "scrim:addon-reveal",
  /** UDP LAN server discovery (desktop/lan-discover.ts): start listening (invoke: current list), stop listening, live server list push. */
  lanStart: "scrim:lan-start",
  lanStop: "scrim:lan-stop",
  lanServers: "scrim:lan-servers",
  /** Scrim Tools studio project I/O and local test-game spawner (active only in `--tools` mode). */
  toolsReadProject: "scrim:tools-read-project",
  toolsWriteFile: "scrim:tools-write-file",
  toolsRevealProject: "scrim:tools-reveal-project",
  toolsLaunchTest: "scrim:tools-launch-test",
  toolsStopTest: "scrim:tools-stop-test",
  toolsTestStatus: "scrim:tools-test-status",
  /** Client install integrity verification against `resources/integrity.json` (`desktop/integrity.ts`). */
  verifyIntegrity: "scrim:verify-integrity",
  /** Local opt-in bug-report zip export (`desktop/bug-report.ts`). */
  exportBugReport: "scrim:export-bug-report",
  /** Click-to-update desktop auto-updater (`desktop/updater.ts`). */
  updateState: "scrim:update-state",
  updateDownload: "scrim:update-download",
  updateInstall: "scrim:update-install",
  updateProgress: "scrim:update-progress",
} as const;

/** How the app tells the preload the origin of the game's own page (`webPreferences.additionalArguments`). */
export const ORIGIN_ARG = "--scrim-origin=";
/** How the app tells the preload this window is running in Scrim Tools mode (`--tools`), so only Tools gets `scrimDesktop.tools`. */
export const TOOLS_ARG = "--scrim-tools";
