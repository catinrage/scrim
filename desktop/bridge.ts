/**
 * The bridge between the app and its page, the app's side (docs/plan/milestones/shell.md SH.7): what the preload
 * (desktop/preload.ts) asks over IPC is answered here — quit, the window's mode read and set — and a change of the
 * mode is sent to the page. Nothing else crosses: the page stays sandboxed, its context isolated, with no Node.
 *
 * Only the game's own page is answered: a message from any other frame or page that found its way into the window is
 * dropped and logged. A mode that is not one is refused.
 *
 * No Electron in here: the IPC and the page are what this needs of them (`BridgeIpc`, `BridgePage`), so it is tested
 * without the app.
 */
import { isWindowMode, type WindowMode } from "../src/client/desktop-api";
import { CHANNEL } from "./channels";
import type { Log } from "./log";

export { CHANNEL };

/** Who sent a message: the frame's own address, and whether it is its page's main frame. */
export interface BridgeSender {
  readonly url: string;
  readonly main: boolean;
}

/** What the bridge needs of Electron's `ipcMain`, with each event already read down to its sender. */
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
}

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
 */
export function serveBridge(ipc: BridgeIpc, o: BridgeOptions): () => void {
  const origin = originOf(o.origin);
  let greeted = false;
  let read = false;
  /** Is the sender the game's own page? Anything else is logged (once per channel and address) and dropped. */
  const refused = new Set<string>();
  const trusted = (sender: BridgeSender, channel: string): boolean => {
    if (sender.main && origin !== "" && originOf(sender.url) === origin) return true;
    const key = `${channel} ${sender.url}`;
    if (!refused.has(key)) {
      refused.add(key);
      o.log(`bridge: "${channel}" from ${sender.main ? "" : "a frame of "}${sender.url || "an unknown page"} refused`);
    }
    return false;
  };
  ipc.on(CHANNEL.hello, (sender) => {
    if (!trusted(sender, CHANNEL.hello) || greeted) return;
    greeted = true;
    o.log(`bridge: the preload is in the page (${sender.url})`);
  });
  ipc.on(CHANNEL.quit, (sender) => {
    if (!trusted(sender, CHANNEL.quit)) return;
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
      o.log(`bridge: the page asked for a window mode that is none: ${JSON.stringify(mode) ?? "undefined"}`);
      return o.mode();
    }
    const now = o.setMode(mode);
    o.log(`bridge: the page asked for the window ${mode}: it is ${now}`);
    return now;
  });
  return () => {
    for (const channel of [CHANNEL.hello, CHANNEL.quit, CHANNEL.mode, CHANNEL.setMode]) ipc.remove(channel);
  };
}
