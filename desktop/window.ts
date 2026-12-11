/**
 * The game's window (desktop/main.ts): dark, no menu, its own title bar (window-frame.ts), where it was last time and
 * in the mode it was in (window-state.ts, window-mode.ts); F11 fills the screen and leaves it (screen-fill.ts), F5
 * reloads, F12 opens DevTools; links that leave the game open in the browser. A page that fails to load (the dev server not started yet) or stops says so in
 * the window; the dev build keeps trying until the server answers.
 *
 * The page is sandboxed, its context isolated, with no Node; its preload (preload.ts) gives it the bridge
 * (bridge.ts): quit, the window's mode, a game hosted, the player's replays, and the datagram socket of its link to a
 * server (lane.ts) — which goes to the server the page's own WebSocket went to: the window watches its requests for
 * that, so the page never says.
 */
import { mkdirSync } from "node:fs";
import { app, dialog, screen, shell, type BaseWindow, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from "electron";
import { APP_NAME } from "./args";
import { CHANNEL, originOf, safeExternalUrl, senderOf, serveBridge, type BridgeIpc, type BridgeSender, type ReplayKeeper } from "./bridge";
import type { LaneRelay } from "./lane";
import type { LanDiscover } from "./lan-discover";
import type { ReplayFolder } from "./replays";
import type { AddonFolder } from "./addons";
import type { ToolsLauncher } from "./tools-launch";
import type { DesktopUpdater } from "./updater";
import type { BugReportClientContext, BugReportResult, HostAnswer, HostSetup, IntegrityReport, LanServerInfo, TestGameStatus } from "../src/client/desktop-api";
import type { Log } from "./log";
import { urlForLog } from "./log-url";
import { WindowModes, type ModeWindow } from "./window-mode";
import type { ScreenFill } from "./screen-fill";
import { BACKGROUND, frame, modeWindowOf } from "./window-frame";
import { loadWindowState, restoreWindow, saveWindowState, type WindowState } from "./window-state";

export { BACKGROUND };
/** How often the dev build asks a dev server that did not answer again (ms). */
const RETRY_MS = 2000;
/** Where a window nobody is to see opens (px, each way): far off every screen. */
const OFFSCREEN = -32000;
/** Chromium's net::ERR_ABORTED: a load replaced by another (not a failure). */
const ERR_ABORTED = -3;

export interface GameWindowOptions {
  readonly title: string;
  /** The window's (and taskbar button's) icon file, when the app has one. */
  readonly icon: string | undefined;
  readonly url: string;
  /** The preload's file (preload.ts, bundled beside the main process). */
  readonly preload: string;
  readonly stateFile: string;
  readonly log: Log;
  /** Load the page again every RETRY_MS while it fails (the dev server). */
  readonly retry: boolean;
  /** Allow opening DevTools (F12): only in dev or check builds (`dev || DEBUG_API`), never in a release build. */
  readonly devTools?: boolean;
  /**
   * A test run's window (desktop/boot-report.ts): it keeps rendering whatever covers it, stays above the other windows
   * (a covered window is not presented, so its frame rate would say nothing) and never takes the keyboard (whoever is
   * at the machine keeps what they were doing; a game played beside it would pause). "offscreen": it opens off the
   * screen instead, where nobody sees it, until bringOnScreen (a hidden window would not do: its frames are
   * throttled, and a boot in one takes many times as long).
   */
  readonly testRun: boolean | "offscreen";
  /**
   * Something to do in the window before the game loads (main.ts: the settings carried over, once per profile).
   * Whatever becomes of it, the game loads next; a failure is logged.
   */
  readonly before?: (win: GameWindow) => Promise<void>;
  /**
   * How the page's game is hosted and stopped (main.ts: desktop/host.ts starts the server program). The game goes
   * with the page that asked for it: a page that is left — reloaded, gone, its window closed — hosts nothing more.
   */
  readonly host?: { start(setup: HostSetup): Promise<HostAnswer>; stop(): unknown };
  /** The player's replays: the folder in the profile (main.ts; desktop/replays.ts). Absent: this window keeps none. */
  readonly replays?: ReplayFolder;
  // appended (M10 SC3: scripts)
  /** The profile's addons/ folder (main.ts; desktop/addons.ts). Absent: this window lists none. */
  readonly addons?: AddonFolder;
  /**
   * The datagram socket of the page's link to a server (main.ts; desktop/lane.ts): the relay for this window, made
   * with the way to hand the page what it hears. Absent: this window has none, and its page's lanes stay on the
   * WebSocket.
   */
  readonly lane?: (deliver: (bytes: Uint8Array) => void) => LaneRelay;
  // appended (UDP LAN server discovery — desktop/lan-discover.ts)
  /** On-demand UDP LAN server listener for this window (inactive during test runs). */
  readonly lan?: (deliver: (servers: readonly LanServerInfo[]) => void) => LanDiscover;
  // appended (Scrim Tools desktop split — `--tools` mode only)
  /** True when this window runs in Scrim Tools mode (`--tools`), enabling `scrimDesktop.tools` in preload. */
  readonly toolsMode?: boolean;
  /** Local Custom Game test-session spawner for Scrim Tools (`--tools` mode only). */
  readonly toolsLauncher?: (deliver: (status: TestGameStatus) => void) => ToolsLauncher;
  /** Verify packaged install files against `resources/integrity.json`. */
  readonly verifyIntegrity?: () => Promise<IntegrityReport>;
  /** Export a local bug-report archive and return its path; `window.ts` reveals it unless running in a test run. */
  readonly exportBugReport?: (ctx: BugReportClientContext) => Promise<BugReportResult>;
  /** Desktop click-to-update auto-updater (`desktop/updater.ts`). */
  readonly updater?: DesktopUpdater;
}

/** The game's window: the window itself, and the game's page in it (its title bar is the window's own: title-bar.ts). */
export interface GameWindow {
  readonly window: BaseWindow;
  /** The game's page. */
  readonly webContents: WebContents;
  isDestroyed(): boolean;
  /** It fills its screen (screen-fill.ts): borderless, or as the screen's own. */
  isFilled(): boolean;
}

const ALLOWED_SITE_PROTOCOLS = new Set(["app:", "http:", "https:"]);
const ALLOWED_PERMISSIONS = new Set(["pointerLock", "fullscreen", "clipboard-sanitized-write"]);

const sameSite = (a: string, b: string): boolean => {
  try {
    const x = new URL(a);
    const y = new URL(b);
    return ALLOWED_SITE_PROTOCOLS.has(x.protocol) && x.host !== "" && x.protocol === y.protocol && x.host === y.host;
  } catch {
    return false;
  }
};

const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Load `url`; a failure is handled (logged, shown) by the did-fail-load listener, not by the caller. */
function load(win: GameWindow, url: string): void {
  if (!win.isDestroyed()) win.webContents.loadURL(url).catch(() => undefined);
}

/** A message in the window instead of the game (a page of its own; F5 goes back to the game). */
function showMessage(win: GameWindow, title: string, lines: readonly string[]): void {
  const html =
    `<!doctype html><meta charset="utf-8"><title>${APP_NAME}</title>` +
    `<body style="margin:0;height:100vh;display:grid;place-items:center;background:${BACKGROUND};color:#e9dcc6;font:16px/1.5 system-ui,sans-serif">` +
    `<main style="max-width:40em;padding:2em"><p style="color:#ffb35c;letter-spacing:.2em;text-transform:uppercase;font-size:12px">${APP_NAME}</p>` +
    `<h1 style="font-size:22px;font-weight:600">${escapeHtml(title)}</h1>${lines.map((l) => `<p>${escapeHtml(l)}</p>`).join("")}</main></body>`;
  load(win, `data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
}

function handleKeys(win: GameWindow, url: string, modes: WindowModes, allowDevTools: boolean): void {
  win.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown" || input.isAutoRepeat) return;
    if (input.key === "F11") {
      event.preventDefault();
      modes.toggle();
    } else if (input.key === "F5") {
      event.preventDefault();
      // From a message page, back to the game; else the page again (the dev build: the latest code).
      if (win.webContents.getURL().startsWith("data:")) load(win, url);
      else win.webContents.reload();
    } else if (input.key === "F12") {
      event.preventDefault();
      if (!allowDevTools) return;
      // (Apart from the window: its page is a view in it, which keeps no DevTools docked.)
      if (win.webContents.isDevToolsOpened()) win.webContents.closeDevTools();
      else win.webContents.openDevTools({ mode: "detach" });
    }
  });
}

/** The window stays on the game's site; validated http(s) links open in the default browser; unexpected permissions & webviews are denied. */
function keepOnSite(win: GameWindow, url: string): void {
  const openOutside = (target: string): void => {
    const safe = safeExternalUrl(target);
    if (safe) void shell.openExternal(safe);
  };
  win.webContents.setWindowOpenHandler(({ url: target }) => {
    openOutside(target);
    return { action: "deny" };
  });
  const stay = (event: { url: string; preventDefault(): void }): void => {
    if (sameSite(event.url, url)) return;
    event.preventDefault();
    openOutside(event.url);
  };
  win.webContents.on("will-navigate", stay);
  // (A redirect off the site is a navigation off it too.)
  win.webContents.on("will-redirect", stay);
  // Defense-in-depth alongside webPreferences.webviewTag = false.
  win.webContents.on("will-attach-webview", (event) => event.preventDefault());
  // Restrict Chromium permissions strictly to game-needed capabilities on the game's own origin.
  const sess = win.webContents.session;
  sess.setPermissionRequestHandler((wc, permission, callback) => {
    callback(wc === win.webContents && sameSite(wc.getURL(), url) && ALLOWED_PERMISSIONS.has(permission));
  });
  sess.setPermissionCheckHandler((wc, permission, requestingOrigin) => {
    return wc === win.webContents && sameSite(requestingOrigin, url) && ALLOWED_PERMISSIONS.has(permission);
  });
  // A page cannot keep the window from closing (the bridge's quit, the window's own close).
  win.webContents.on("will-prevent-unload", (event) => event.preventDefault());
}

function reportFailures(win: GameWindow, o: GameWindowOptions): void {
  let retry: ReturnType<typeof setTimeout> | null = null;
  win.webContents.on("did-fail-load", (_event, code, description, failedUrl, isMainFrame) => {
    if (!isMainFrame || code === ERR_ABORTED) return;
    o.log(`load failed: ${urlForLog(failedUrl)}: ${description} (${code})`);
    const port = new URL(o.url).port;
    showMessage(win, `No answer from ${failedUrl} (${description}).`, [
      o.retry ? `Start the dev server in WSL (PORT=${port} bun run dev): the game loads as soon as it answers.` : "Press F5 to try again.",
    ]);
    if (!o.retry) return;
    if (retry) clearTimeout(retry);
    retry = setTimeout(() => load(win, o.url), RETRY_MS);
  });
  win.webContents.on("render-process-gone", (_event, details) => {
    o.log(`page process gone: ${details.reason} (exit ${details.exitCode})`);
    if (details.reason !== "clean-exit") showMessage(win, `The game stopped (${details.reason}).`, ["Press F5 to start it again."]);
  });
  win.webContents.on("unresponsive", () => o.log("page unresponsive"));
  win.webContents.on("responsive", () => o.log("page responsive again"));
}

/**
 * The window's own IPC (its page's alone, gone with it) as the bridge reads it (bridge.ts): each event read down to
 * who sent it — the page's main frame, or a frame inside it.
 */
function bridgeIpc(win: GameWindow): BridgeIpc {
  const ipc = win.webContents.ipc;
  const sender = (e: IpcMainEvent | IpcMainInvokeEvent): BridgeSender => senderOf(e, win);
  const heard = new Set<string>();
  const handled = new Set<string>();
  return {
    on(channel, listener) {
      heard.add(channel);
      ipc.on(channel, (e, ...args: unknown[]) => listener(sender(e), ...args));
    },
    handle(channel, handler) {
      handled.add(channel);
      ipc.handle(channel, (e, ...args: unknown[]) => handler(sender(e), ...args));
    },
    remove(channel) {
      if (win.isDestroyed() || win.webContents.isDestroyed()) return;
      if (heard.delete(channel)) ipc.removeAllListeners(channel);
      if (handled.delete(channel)) ipc.removeHandler(channel);
    },
  };
}

/**
 * The folder of replays as the bridge asks it (bridge.ts `ReplayKeeper`), with what only the app can do: show a file
 * in the system's file manager, and open the dialog a player picks a replay file in — whose answer, a path, never
 * reaches the page: the file is copied into the folder under a name the app makes. A test run opens no dialog.
 */
function replayKeeper(win: GameWindow, folder: ReplayFolder, o: GameWindowOptions): ReplayKeeper {
  return {
    list: () => folder.list(),
    read: (name) => folder.read(name),
    save: (bytes) => folder.save(bytes),
    remove: (name) => folder.remove(name),
    reveal(name) {
      const path = folder.path(name);
      if (path === null || !folder.has(name)) return false;
      shell.showItemInFolder(path);
      return true;
    },
    async pick() {
      if (o.testRun !== false || win.isDestroyed()) return null;
      const picked = await dialog.showOpenDialog(win.window, { title: "Import a replay", buttonLabel: "Import", filters: [{ name: "Scrim replays", extensions: ["scrim-replay"] }], properties: ["openFile"] });
      const path = picked.canceled ? undefined : picked.filePaths[0];
      return path === undefined ? null : folder.take(path);
    },
  };
}

/**
 * The datagram socket of the page's link to a server (lane.ts), for this window: what it hears goes to the game's own
 * page alone; where it sends is where the page's newest WebSocket went, which the window sees go out; and it goes
 * with the page — left, reloaded, gone, its window closed.
 */
function laneRelay(win: GameWindow, o: GameWindowOptions): LaneRelay | null {
  if (!o.lane) return null;
  const contents = win.webContents;
  const relay = o.lane((bytes) => {
    if (win.isDestroyed() || contents.isDestroyed()) return;
    if (originOf(contents.mainFrame.url) === originOf(o.url)) contents.send(CHANNEL.laneData, bytes);
  });
  // (One listener a session: the window's own. Only a completed WebSocket upgrade — HTTP 101 — pins the relay.)
  contents.session.webRequest.onHeadersReceived({ urls: ["ws://*/*", "wss://*/*"] }, (details, callback) => {
    callback({});
    if (details.statusCode !== 101) return;
    if (win.isDestroyed() || contents.isDestroyed() || details.webContentsId !== contents.id) return;
    // The game's own page, its main frame: no other page's socket says where this window's datagrams go.
    if (details.frame !== undefined && details.frame !== null && details.frame !== contents.mainFrame) return;
    if (originOf(contents.mainFrame.url) === originOf(o.url)) relay.joined(details.url);
  });
  contents.on("did-start-navigation", (details) => {
    if (details.isMainFrame && !details.isSameDocument) relay.left();
  });
  contents.on("render-process-gone", () => relay.left());
  win.window.on("close", () => relay.left());
  return relay;
}

/** On-demand UDP LAN server discovery for this window (inactive during automated test runs). */
function lanListener(win: GameWindow, o: GameWindowOptions): LanDiscover | null {
  if (!o.lan || o.testRun !== false) return null;
  const contents = win.webContents;
  const discover = o.lan((servers) => {
    if (win.isDestroyed() || contents.isDestroyed()) return;
    if (originOf(contents.mainFrame.url) === originOf(o.url)) contents.send(CHANNEL.lanServers, servers);
  });
  contents.on("did-start-navigation", (details) => {
    if (details.isMainFrame && !details.isSameDocument) discover.stop();
  });
  contents.on("render-process-gone", () => discover.stop());
  win.window.on("close", () => discover.stop());
  return discover;
}

/** Scrim Tools local test-game spawner for this window (active only in `--tools` mode). */
function toolsSpawner(win: GameWindow, o: GameWindowOptions): ToolsLauncher | null {
  if (!o.toolsMode || !o.toolsLauncher) return null;
  const contents = win.webContents;
  const launcher = o.toolsLauncher((status) => {
    if (win.isDestroyed() || contents.isDestroyed()) return;
    if (originOf(contents.mainFrame.url) === originOf(o.url)) contents.send(CHANNEL.toolsTestStatus, status);
  });
  contents.on("did-start-navigation", (details) => {
    if (details.isMainFrame && !details.isSameDocument) void launcher.stop();
  });
  contents.on("render-process-gone", () => void launcher.stop());
  win.window.on("close", () => void launcher.stop());
  return launcher;
}

/** Desktop click-to-update state push relay for this window (inactive during automated test runs). */
function updaterRelay(win: GameWindow, o: GameWindowOptions): DesktopUpdater | null {
  if (!o.updater || o.testRun !== false) return null;
  const contents = win.webContents;
  const off = o.updater.subscribe((state) => {
    if (win.isDestroyed() || contents.isDestroyed()) return;
    if (originOf(contents.mainFrame.url) === originOf(o.url)) contents.send(CHANNEL.updateProgress, state);
  });
  win.window.on("close", off);
  return o.updater;
}

/** The window's mode and the page's bridge to it and to quitting (window-mode.ts, bridge.ts). */
function bridgeWindow(win: GameWindow, modeWindow: ModeWindow, o: GameWindowOptions, state: WindowState): WindowModes {
  const modes = new WindowModes(modeWindow, {
    filled: state.filled ?? "borderless",
    testRun: o.testRun !== false,
    changed: (mode) => {
      o.log(`window: ${mode}`);
      // (Told to the game's own page alone: another page shown meanwhile has no bridge to hear it.)
      if (win.isDestroyed() || win.webContents.isDestroyed()) return;
      if (originOf(win.webContents.mainFrame.url) === originOf(o.url)) win.webContents.send(CHANNEL.changed, mode);
    },
  });
  const host = o.host;
  const relay = laneRelay(win, o);
  const lan = lanListener(win, o);
  const launcher = toolsSpawner(win, o);
  const updater = updaterRelay(win, o);
  const release = serveBridge(bridgeIpc(win), {
    origin: o.url,
    mode: () => modes.mode,
    setMode: (mode) => modes.set(mode),
    quit: () => app.quit(),
    log: o.log,
    ...(host ? { host: (setup: HostSetup) => host.start(setup), stopHost: () => void host.stop() } : {}),
    ...(o.replays ? { replays: replayKeeper(win, o.replays, o) } : {}),
    ...(relay ? { lane: relay } : {}),
    ...(lan ? { lan } : {}),
    ...(o.addons
      ? {
          addons: {
            list: () => o.addons!.list(),
            read: (name: string) => o.addons!.read(name),
            readScripts: (name: string) => o.addons!.readScripts(name),
            meta: (name: string) => o.addons!.meta(name),
            packageData: (name: string) => o.addons!.packageData(name),
            createPackage: (req) => o.addons!.createPackage(req),
            writePackageMap: (name: string, json: string) => o.addons!.writePackageMap(name, json),
            async reveal() {
              if (o.testRun !== false) return false;
              mkdirSync(o.addons!.folder, { recursive: true });
              return (await shell.openPath(o.addons!.folder)) === "";
            },
          },
        }
      : {}),
    ...(o.toolsMode && o.addons && launcher
      ? {
          tools: {
            readProject: (name) => o.addons!.readProject(name),
            writeProjectFile: (name, relPath, content) => o.addons!.writeProjectFile(name, relPath, content),
            async revealProject(name) {
              if (o.testRun !== false) return false;
              const dir = o.addons!.projectDir(name);
              if (!dir) return false;
              return (await shell.openPath(dir)) === "";
            },
            launchTestGame: (req) => launcher.launch(req),
            stopTestGame: () => launcher.stop(),
          },
        }
      : {}),
    ...(o.verifyIntegrity ? { verifyIntegrity: o.verifyIntegrity } : {}),
    ...(o.exportBugReport
      ? {
          exportBugReport: async (ctx) => {
            const res = await o.exportBugReport!(ctx);
            if (res.ok && o.testRun === false) shell.showItemInFolder(res.path);
            return res;
          },
        }
      : {}),
    ...(updater ? { updater } : {}),
  });
  win.window.on("close", release);
  if (host) {
    // The page that hosted is no more — it loads again, it stopped, its window closes —: its game goes with it.
    win.webContents.on("did-start-navigation", (details) => {
      if (details.isMainFrame && !details.isSameDocument) void host.stop();
    });
    win.webContents.on("render-process-gone", () => void host.stop());
    win.window.on("close", () => void host.stop());
  }
  return modes;
}

/** The windows opened off the screen, and where each belongs on it. */
const offscreen = new WeakMap<GameWindow, { readonly state: WindowState; readonly fill: ScreenFill }>();

/** Bring a test run's window that opened off the screen to its place on it: above the other windows, not activated. */
export function bringOnScreen(win: GameWindow): void {
  const at = offscreen.get(win);
  if (!at || win.isDestroyed()) return;
  const { state, fill } = at;
  win.window.setAlwaysOnTop(true, "screen-saver");
  win.window.setPosition(state.x, state.y);
  if (state.fullScreen) fill.set(true, state.maximized);
  else if (state.maximized) win.window.maximize();
}

/** Open the window where it was last time and load the game. */
export function createGameWindow(o: GameWindowOptions): GameWindow {
  const areas = screen.getAllDisplays().map((d) => d.workArea);
  const state = restoreWindow(loadWindowState(o.stateFile), areas, screen.getPrimaryDisplay().workArea);
  const { window, game, fill } = frame(o, state);
  const win: GameWindow = { window, webContents: game.webContents, isDestroyed: () => window.isDestroyed(), isFilled: () => fill.filled };
  if (o.testRun === "offscreen") {
    offscreen.set(win, { state, fill });
    window.setPosition(OFFSCREEN, OFFSCREEN);
    window.showInactive();
  } else {
    if (o.testRun) {
      window.setAlwaysOnTop(true, "screen-saver");
      window.showInactive();
    }
    // Maximizing shows the window already maximized; one that fills the screen is shown filling it.
    if (state.fullScreen) fill.set(true, state.maximized);
    else if (state.maximized) window.maximize();
    if (!o.testRun && !window.isVisible()) window.show();
  }
  // What the system does to the window goes in the app's log: a report of a window that would not come back needs the
  // order of it (so the Alt+Tab fault was found: window-mode.ts).
  const say = (event: string): void =>
    o.log(`window event: ${event}${window.isDestroyed() ? "" : ` (minimized ${window.isMinimized()}, filled ${fill.filled}, focused ${window.isFocused()}, visible ${window.isVisible()})`}`);
  window.on("focus", () => say("focus"));
  window.on("blur", () => say("blur"));
  window.on("minimize", () => say("minimize"));
  window.on("restore", () => say("restore"));
  window.on("show", () => say("show"));
  window.on("hide", () => say("hide"));
  fill.onChange((filled) => say(filled ? "fill the screen" : "leave the screen"));
  // The title stays the app's ("Scrim (dev)" for the dev build), whatever the page calls itself.
  game.webContents.on("page-title-updated", (event) => event.preventDefault());
  // (After the window is in the state it starts in: the mode the page first reads is that one.)
  const modes = bridgeWindow(win, modeWindowOf(window, fill), o, state);
  window.on("close", () => {
    try {
      saveWindowState(o.stateFile, { ...fill.normalBounds, maximized: fill.maximized, fullScreen: fill.filled, ...(modes.filled === "fullscreen" ? { filled: modes.filled } : {}) });
    } catch (err) {
      o.log(`window state not saved: ${err instanceof Error ? err.message : String(err)}`);
    }
  });
  const allowDevTools = o.devTools === true;
  if (!allowDevTools) {
    game.webContents.on("devtools-opened", () => {
      if (!win.isDestroyed() && !game.webContents.isDestroyed()) game.webContents.closeDevTools();
    });
  }
  handleKeys(win, o.url, modes, allowDevTools);
  keepOnSite(win, o.url);
  reportFailures(win, o);
  if (o.before) {
    void o
      .before(win)
      .catch((err: unknown) => o.log(`before the game loads: ${err instanceof Error ? err.message : String(err)}`))
      .then(() => load(win, o.url));
  } else load(win, o.url);
  return win;
}
