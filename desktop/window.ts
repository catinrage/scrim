/**
 * The game's window (desktop/main.ts): dark, no menu, where it was last time and in the mode it was in
 * (window-state.ts, window-mode.ts); F11 fills the screen and leaves it, F5 reloads, F12 opens DevTools; links that
 * leave the game open in the browser. A page that fails to load (the dev server not started yet) or stops says so in
 * the window; the dev build keeps trying until the server answers.
 *
 * The page is sandboxed, its context isolated, with no Node; its preload (preload.ts) gives it the bridge
 * (bridge.ts): quit, and the window's mode.
 */
import { app, BrowserWindow, ipcMain, screen, shell, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import { APP_NAME } from "./args";
import { CHANNEL, serveBridge, type BridgeIpc, type BridgeSender } from "./bridge";
import type { Log } from "./log";
import { WindowModes } from "./window-mode";
import { loadWindowState, MIN_HEIGHT, MIN_WIDTH, restoreWindow, saveWindowState, type WindowState } from "./window-state";

/** The page's own background (src/index.html's theme colour): no white flash before its first paint. */
export const BACKGROUND = "#120d08";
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
  readonly before?: (win: BrowserWindow) => Promise<void>;
}

const sameSite = (a: string, b: string): boolean => {
  try {
    const x = new URL(a);
    const y = new URL(b);
    return x.protocol === y.protocol && x.host === y.host;
  } catch {
    return false;
  }
};

const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Load `url`; a failure is handled (logged, shown) by the did-fail-load listener, not by the caller. */
function load(win: BrowserWindow, url: string): void {
  if (!win.isDestroyed()) win.loadURL(url).catch(() => undefined);
}

/** A message in the window instead of the game (a page of its own; F5 goes back to the game). */
function showMessage(win: BrowserWindow, title: string, lines: readonly string[]): void {
  const html =
    `<!doctype html><meta charset="utf-8"><title>${APP_NAME}</title>` +
    `<body style="margin:0;height:100vh;display:grid;place-items:center;background:${BACKGROUND};color:#e9dcc6;font:16px/1.5 system-ui,sans-serif">` +
    `<main style="max-width:40em;padding:2em"><p style="color:#ffb35c;letter-spacing:.2em;text-transform:uppercase;font-size:12px">${APP_NAME}</p>` +
    `<h1 style="font-size:22px;font-weight:600">${escapeHtml(title)}</h1>${lines.map((l) => `<p>${escapeHtml(l)}</p>`).join("")}</main></body>`;
  load(win, `data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
}

function handleKeys(win: BrowserWindow, url: string, modes: WindowModes): void {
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
      win.webContents.toggleDevTools();
    }
  });
}

/** The window stays on the game's site; http(s) links anywhere else open in the default browser. */
function keepOnSite(win: BrowserWindow, url: string): void {
  const openOutside = (target: string): void => {
    if (/^https?:\/\//i.test(target)) void shell.openExternal(target);
  };
  win.webContents.setWindowOpenHandler(({ url: target }) => {
    openOutside(target);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event) => {
    if (sameSite(event.url, url)) return;
    event.preventDefault();
    openOutside(event.url);
  });
}

function reportFailures(win: BrowserWindow, o: GameWindowOptions): void {
  let retry: ReturnType<typeof setTimeout> | null = null;
  win.webContents.on("did-fail-load", (_event, code, description, failedUrl, isMainFrame) => {
    if (!isMainFrame || code === ERR_ABORTED) return;
    o.log(`load failed: ${failedUrl}: ${description} (${code})`);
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

/** Electron's `ipcMain` as the bridge reads it (bridge.ts): each event read down to who sent it, in this window. */
function bridgeIpc(win: BrowserWindow): BridgeIpc {
  const sender = (e: IpcMainEvent | IpcMainInvokeEvent): BridgeSender => {
    const frame = e.senderFrame;
    const mine = !win.isDestroyed() && e.sender === win.webContents;
    return { url: frame?.url ?? "", main: mine && !!frame && frame === win.webContents.mainFrame };
  };
  const heard = new Set<string>();
  const handled = new Set<string>();
  return {
    on(channel, listener) {
      heard.add(channel);
      ipcMain.on(channel, (e, ...args: unknown[]) => listener(sender(e), ...args));
    },
    handle(channel, handler) {
      handled.add(channel);
      ipcMain.handle(channel, (e, ...args: unknown[]) => handler(sender(e), ...args));
    },
    remove(channel) {
      if (heard.delete(channel)) ipcMain.removeAllListeners(channel);
      if (handled.delete(channel)) ipcMain.removeHandler(channel);
    },
  };
}

/** The window's mode and the page's bridge to it and to quitting (window-mode.ts, bridge.ts). */
function bridgeWindow(win: BrowserWindow, o: GameWindowOptions, state: WindowState): WindowModes {
  const modes = new WindowModes(win, {
    filled: state.filled ?? "borderless",
    testRun: o.testRun !== false,
    changed: (mode) => {
      o.log(`window: ${mode}`);
      if (!win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(CHANNEL.changed, mode);
    },
  });
  const release = serveBridge(bridgeIpc(win), { origin: o.url, mode: () => modes.mode, setMode: (mode) => modes.set(mode), quit: () => app.quit(), log: o.log });
  win.on("closed", release);
  return modes;
}

/** The windows opened off the screen, and where each belongs on it. */
const offscreen = new WeakMap<BrowserWindow, WindowState>();

/** Bring a test run's window that opened off the screen to its place on it: above the other windows, not activated. */
export function bringOnScreen(win: BrowserWindow): void {
  const state = offscreen.get(win);
  if (!state || win.isDestroyed()) return;
  win.setAlwaysOnTop(true, "screen-saver");
  win.setPosition(state.x, state.y);
  if (state.maximized) win.maximize();
  if (state.fullScreen) win.setFullScreen(true);
}

/** Open the window where it was last time and load the game. */
export function createGameWindow(o: GameWindowOptions): BrowserWindow {
  const areas = screen.getAllDisplays().map((d) => d.workArea);
  const state = restoreWindow(loadWindowState(o.stateFile), areas, screen.getPrimaryDisplay().workArea);
  const win = new BrowserWindow({
    x: state.x,
    y: state.y,
    width: state.width,
    height: state.height,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    title: o.title,
    icon: o.icon,
    backgroundColor: BACKGROUND,
    show: false,
    focusable: o.testRun === false,
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: o.preload, spellcheck: false, backgroundThrottling: o.testRun === false },
  });
  if (o.testRun === "offscreen") {
    offscreen.set(win, state);
    win.setPosition(OFFSCREEN, OFFSCREEN);
    win.showInactive();
  } else {
    if (o.testRun) {
      win.setAlwaysOnTop(true, "screen-saver");
      win.showInactive();
    }
    // Maximizing shows the window already maximized; fullscreen comes once it is shown.
    if (state.maximized) win.maximize();
    else if (!o.testRun) win.show();
    if (state.fullScreen) win.setFullScreen(true);
  }
  // The title stays the app's ("Scrim (dev)" for the dev build), whatever the page calls itself.
  win.on("page-title-updated", (event) => event.preventDefault());
  // (After the window is in the state it starts in: the mode the page first reads is that one.)
  const modes = bridgeWindow(win, o, state);
  win.on("close", () => {
    try {
      saveWindowState(o.stateFile, { ...win.getNormalBounds(), maximized: win.isMaximized(), fullScreen: win.isFullScreen(), ...(modes.filled === "fullscreen" ? { filled: modes.filled } : {}) });
    } catch (err) {
      o.log(`window state not saved: ${err instanceof Error ? err.message : String(err)}`);
    }
  });
  handleKeys(win, o.url, modes);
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
