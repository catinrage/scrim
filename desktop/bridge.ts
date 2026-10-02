/**
 * The bridge between the app and its page, the app's side (docs/plan/milestones/shell.md SH.7): what the preload
 * (desktop/preload.ts) asks over IPC is answered here — quit, the window's mode read and set, a game hosted and
 * stopped (desktop/host.ts starts the server program) — and a change of the mode is sent to the page. Nothing else
 * crosses: the page stays sandboxed, its context isolated, with no Node.
 *
 * Only the game's own page is answered: a message from any other frame or page that found its way into the window is
 * dropped and logged. A mode that is not one is refused; so is a game to host that is no setup (each value held to
 * its shape and range once more here: src/client/desktop-api.ts `cleanHostSetup`) — the page names no program, no
 * path and no option of its own.
 *
 * No Electron in here: the IPC, an event's sender and the window are what this needs of them (`BridgeIpc`,
 * `SenderEvent`, `SenderWindow`), so it is tested without the app.
 */
import { cleanHostSetup, isWindowMode, type HostAnswer, type HostSetup, type WindowMode } from "../src/client/desktop-api";
import { CHANNEL } from "./channels";
import type { Log } from "./log";
import { urlForLog } from "./log-url";

export { CHANNEL };

/** Who sent a message: the frame's own address, and whether it is its page's main frame. */
export interface BridgeSender {
  readonly url: string;
  readonly main: boolean;
}

/** What says who sent an IPC event (Electron's own, as far as this reads it). */
export interface SenderEvent {
  /** The frame that sent it; null once it has navigated away or is gone. */
  readonly senderFrame: { readonly url: string } | null;
  readonly sender: unknown;
}

/** The window an event must come from: its page, and that page's main frame. */
export interface SenderWindow {
  isDestroyed(): boolean;
  readonly webContents: { readonly mainFrame: unknown };
}

/**
 * Who sent `event`, for the window `win`: its address, and whether it is the main frame of that window's own page —
 * not a frame inside it, not another page's, not a frame that has gone, not a window that is gone.
 */
export function senderOf(event: SenderEvent, win: SenderWindow): BridgeSender {
  const frame = event.senderFrame;
  const mine = !win.isDestroyed() && event.sender === win.webContents;
  return { url: frame?.url ?? "", main: mine && frame !== null && frame === win.webContents.mainFrame };
}

/** What the bridge needs of Electron's IPC, with each event already read down to its sender. */
export interface BridgeIpc {
  on(channel: string, listener: (sender: BridgeSender, ...args: unknown[]) => void): void;
  handle(channel: string, handler: (sender: BridgeSender, ...args: unknown[]) => unknown): void;
  /** Take a channel's listener and handler out again. */
  remove(channel: string): void;
}

export interface BridgeOptions {
  /** The origin of the game's page (`app://scrim`, or the dev server's): no other is answered. */
  readonly origin: string;
  /** The window's mode: read, asked for. */
  mode(): WindowMode;
  setMode(mode: WindowMode): WindowMode;
  quit(): void;
  readonly log: Log;
  /** The clock (ms) the changes of mode are spaced by (the process's by default). */
  now?(): number;
  /** Host a game with a setup that is one (desktop/host.ts), and stop the one that is up. Absent: this app hosts none. */
  host?(setup: HostSetup): Promise<HostAnswer>;
  stopHost?(): void;
}

/** The window's mode changes at most this often (ms): a page that asks faster is answered the mode as it is. */
export const MODE_GAP_MS = 250;
/** A game is asked for at most this often (ms): a page that asks faster is told to wait, and no server is started for it. */
export const HOST_GAP_MS = 1000;
/** Lines of the log one kind of message may write in a run: a page that repeats itself fills no disk. */
const LOG_CAP = 16;

/** The origin of an address ("" for one that is none). */
export function originOf(url: string): string {
  try {
    const u = new URL(url);
    // (A custom scheme's `origin` reads "null" in some runtimes: scheme and host say it everywhere.)
    return `${u.protocol}//${u.host}`;
  } catch {
    return "";
  }
}

/**
 * Answer the preload's calls. Returns the way to stop (the window closed).
 *
 * What a page can make the app do is bounded: quit once, change the mode at most every `MODE_GAP_MS`, have one game
 * hosted at a time — asked for at most every `HOST_GAP_MS`, from a setup whose every value is in its range —, and
 * write a handful of lines to the log — never its own words (a refused value is logged by its type alone).
 */
export function serveBridge(ipc: BridgeIpc, o: BridgeOptions): () => void {
  const origin = originOf(o.origin);
  const now = o.now ?? (() => Date.now());
  /** How many lines each kind of message has logged. */
  const logged = new Map<string, number>();
  const log = (kind: string, line: string): void => {
    const n = logged.get(kind) ?? 0;
    if (n >= LOG_CAP) return;
    logged.set(kind, n + 1);
    o.log(n + 1 === LOG_CAP ? `${line} (no more of these are logged)` : line);
  };
  const greeted = new Set<string>();
  let read = false;
  let quitting = false;
  let changedAt = Number.NEGATIVE_INFINITY;
  /** Is the sender the game's own page (its origin, its main frame)? */
  const ours = (sender: BridgeSender): boolean => sender.main && origin !== "" && originOf(sender.url) === origin;
  /** As `ours`; anything else is logged (once per channel and origin) and dropped. */
  const refused = new Set<string>();
  const trusted = (sender: BridgeSender, channel: string): boolean => {
    if (ours(sender)) return true;
    const key = `${channel} ${sender.main ? "" : "frame "}${originOf(sender.url)}`;
    if (!refused.has(key) && refused.size < LOG_CAP * 2) {
      refused.add(key);
      log("refused", `bridge: "${channel}" from ${sender.main ? "" : "a frame of "}${originOf(sender.url) || "an unknown page"} refused`);
    }
    return false;
  };
  // The preload says it is in a page: logged for the game's own (each address once) — another page's has nothing to say.
  ipc.on(CHANNEL.hello, (sender) => {
    if (!ours(sender) || greeted.has(sender.url) || greeted.size >= LOG_CAP) return;
    greeted.add(sender.url);
    o.log(`bridge: the preload is in the page (${urlForLog(sender.url)})`);
  });
  ipc.on(CHANNEL.quit, (sender) => {
    if (!trusted(sender, CHANNEL.quit) || quitting) return;
    quitting = true;
    o.log("bridge: the page asked to quit");
    o.quit();
  });
  ipc.handle(CHANNEL.mode, (sender) => {
    if (!trusted(sender, CHANNEL.mode)) return null;
    const mode = o.mode();
    if (!read) {
      read = true;
      o.log(`bridge: the page read the window's mode: ${mode}`);
    }
    return mode;
  });
  ipc.handle(CHANNEL.setMode, (sender, mode) => {
    if (!trusted(sender, CHANNEL.setMode)) return null;
    if (!isWindowMode(mode)) {
      log("bad mode", `bridge: the page asked for a window mode that is none (a ${mode === null ? "null" : typeof mode})`);
      return o.mode();
    }
    const before = o.mode();
    if (mode === before) return before;
    const at = now();
    if (at - changedAt < MODE_GAP_MS) return before;
    changedAt = at;
    const after = o.setMode(mode);
    log("mode", `bridge: the page asked for the window ${mode}: it is ${after}`);
    return after;
  });
  let hostedAt = Number.NEGATIVE_INFINITY;
  ipc.handle(CHANNEL.host, (sender, raw): HostAnswer | Promise<HostAnswer> | null => {
    if (!trusted(sender, CHANNEL.host)) return null;
    const setup = cleanHostSetup(raw);
    if (!setup) {
      log("bad host", `bridge: the page asked to host a game that is no setup (a ${raw === null ? "null" : typeof raw})`);
      return { ok: false, reason: "setup", message: "That is not a game the app can host." };
    }
    if (!o.host) return { ok: false, reason: "missing", message: "This app cannot host a game." };
    const at = now();
    if (at - hostedAt < HOST_GAP_MS) return { ok: false, reason: "busy", message: "A game was asked for a moment ago: wait a second." };
    hostedAt = at;
    log("host", `bridge: the page asked to host ${setup.mode} on ${setup.map}, port ${setup.port}`);
    return o.host(setup);
  });
  ipc.on(CHANNEL.stopHost, (sender) => {
    if (!trusted(sender, CHANNEL.stopHost)) return;
    o.stopHost?.();
  });
  return () => {
    for (const channel of [CHANNEL.hello, CHANNEL.quit, CHANNEL.mode, CHANNEL.setMode, CHANNEL.host, CHANNEL.stopHost]) ipc.remove(channel);
  };
}
