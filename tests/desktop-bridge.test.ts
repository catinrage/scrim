/**
 * The desktop app's bridge (docs/plan/milestones/shell.md SH.7), the app's side: the window's mode
 * (desktop/window-mode.ts) over a window that only keeps what it is asked, the preload's calls answered
 * (desktop/bridge.ts) over an IPC that only keeps who listens — and what of the mode the window's saved state keeps
 * (desktop/window-state.ts). The page's side is tests/desktop-page.test.ts.
 */
import { describe, expect, test } from "bun:test";
import type { WindowMode } from "../src/client/desktop-api";
import { CHANNEL, MODE_GAP_MS, originOf, senderOf, serveBridge, type BridgeIpc, type BridgeSender } from "../desktop/bridge";
import { ORIGIN_ARG } from "../desktop/channels";
import { STEP_ASIDE_AFTER, WindowModes, type FilledMode, type ModeWindow } from "../desktop/window-mode";
import { parseWindowState, restoreWindow, type Rect, type WindowState } from "../desktop/window-state";

type WindowEvent = "enter-full-screen" | "leave-full-screen" | "blur" | "focus";

/** A window that does what it is asked: at once (`lazy` false, as Windows does), or when `flush` says (elsewhere). */
class FakeWindow implements ModeWindow {
  full = false;
  minimized = false;
  destroyed = false;
  /** The window has the keyboard. */
  focused = true;
  /** A system that fills the screen a moment after it is asked. */
  lazy = false;
  readonly asked: boolean[] = [];
  private due: boolean | null = null;
  private readonly heard = new Map<WindowEvent, (() => void)[]>();

  isDestroyed(): boolean {
    return this.destroyed;
  }
  isFullScreen(): boolean {
    return this.full;
  }
  setFullScreen(on: boolean): void {
    this.asked.push(on);
    if (this.lazy) this.due = on;
    else this.fill(on);
  }
  isMinimized(): boolean {
    return this.minimized;
  }
  isFocused(): boolean {
    return this.focused;
  }
  minimize(): void {
    this.minimized = true;
  }
  /** Another window takes the keyboard. */
  lose(): void {
    this.focused = false;
    this.emit("blur");
  }
  /** The window has the keyboard again. */
  take(): void {
    this.focused = true;
    this.emit("focus");
  }
  on(event: WindowEvent, listener: () => void): void {
    this.heard.set(event, [...(this.heard.get(event) ?? []), listener]);
  }
  emit(event: WindowEvent): void {
    for (const f of this.heard.get(event) ?? []) f();
  }
  /** The system does what was asked of it. */
  flush(): void {
    if (this.due !== null) this.fill(this.due);
    this.due = null;
  }
  /** The screen filled or left (by whoever: `setFullScreen`, or the system itself). */
  fill(on: boolean): void {
    if (this.full === on) return;
    this.full = on;
    this.emit(on ? "enter-full-screen" : "leave-full-screen");
  }
}

/** What was asked to run later: the wait it was given, and whether it was called off. */
interface Waiting {
  readonly ms: number;
  readonly run: () => void;
  off: boolean;
}

function modes(o: { filled?: FilledMode; testRun?: boolean; full?: boolean } = {}): { win: FakeWindow; modes: WindowModes; said: WindowMode[]; waits: Waiting[]; wait(): void } {
  const win = new FakeWindow();
  win.full = o.full ?? false;
  const said: WindowMode[] = [];
  const waits: Waiting[] = [];
  const later = (run: () => void, ms: number): (() => void) => {
    const w: Waiting = { ms, run, off: false };
    waits.push(w);
    return () => void (w.off = true);
  };
  /** The waits asked for so far are over: each that was not called off runs, once. */
  const wait = (): void => {
    for (const w of [...waits]) {
      if (w.off) continue;
      w.off = true;
      w.run();
    }
  };
  return { win, said, waits, wait, modes: new WindowModes(win, { filled: o.filled ?? "borderless", testRun: o.testRun ?? false, changed: (m) => said.push(m), later }) };
}

describe("the window's mode (desktop/window-mode.ts)", () => {
  test("a window that is not filling the screen is windowed; one that is, is in the mode it last filled it in", () => {
    expect(modes().modes.mode).toBe("windowed");
    expect(modes({ full: true }).modes.mode).toBe("borderless");
    expect(modes({ full: true, filled: "fullscreen" }).modes.mode).toBe("fullscreen");
  });

  test("asked for borderless or fullscreen it fills the screen, asked for windowed it leaves it; each change is said once", () => {
    const m = modes();
    expect(m.modes.set("borderless")).toBe("borderless");
    expect(m.win.full).toBe(true);
    expect(m.modes.set("fullscreen")).toBe("fullscreen");
    // (Between the two the window is left as it is: only what it does on losing the focus differs.)
    expect(m.win.asked).toEqual([true]);
    expect(m.modes.set("fullscreen")).toBe("fullscreen");
    expect(m.modes.set("windowed")).toBe("windowed");
    expect(m.win.asked).toEqual([true, false]);
    expect(m.said).toEqual(["borderless", "fullscreen", "windowed"]);
  });

  test("F11 leaves the screen, and goes back to the mode it was last filled in", () => {
    const m = modes();
    expect(m.modes.toggle()).toBe("borderless");
    expect(m.modes.toggle()).toBe("windowed");
    m.modes.set("fullscreen");
    m.modes.toggle();
    expect(m.modes.filled).toBe("fullscreen");
    expect(m.modes.toggle()).toBe("fullscreen");
    expect(m.said).toEqual(["borderless", "windowed", "fullscreen", "windowed", "fullscreen"]);
  });

  test("the system filling the screen or leaving it is heard too", () => {
    const m = modes({ filled: "fullscreen" });
    m.win.fill(true);
    expect(m.modes.mode).toBe("fullscreen");
    m.win.fill(false);
    expect(m.said).toEqual(["fullscreen", "windowed"]);
  });

  test("where the system fills the screen a moment later, the answer is what was asked and it is said once", () => {
    const m = modes();
    m.win.lazy = true;
    expect(m.modes.set("borderless")).toBe("borderless");
    expect(m.win.full).toBe(false);
    m.win.flush();
    expect(m.modes.mode).toBe("borderless");
    expect(m.said).toEqual(["borderless"]);
  });

  test("the screen's own window steps aside a moment after it loses the focus; a borderless one stays, and so does a window", () => {
    const own = modes();
    own.modes.set("fullscreen");
    own.win.lose();
    // (Not at once: the system says "blur" for things that are not another window taking the screen.)
    expect(own.win.minimized).toBe(false);
    expect(own.waits.map((w) => w.ms)).toEqual([STEP_ASIDE_AFTER]);
    own.wait();
    expect(own.win.minimized).toBe(true);
    const borderless = modes();
    borderless.modes.set("borderless");
    borderless.win.lose();
    borderless.wait();
    expect(borderless.win.minimized).toBe(false);
    const framed = modes({ filled: "fullscreen" });
    framed.win.lose();
    framed.wait();
    expect(framed.win.minimized).toBe(false);
  });

  test("brought back with Alt+Tab it stays up: the blur the system says as it restores the window does not send it down again", () => {
    // Arrange: the screen's own window, stepped aside for another.
    const m = modes();
    m.modes.set("fullscreen");
    m.win.lose();
    m.wait();
    expect(m.win.minimized).toBe(true);

    // Act: the system restores it and gives it the keyboard — and says "blur" on the way (measured in the app:
    // enter-full-screen, blur with the window focused, then focus).
    m.win.minimized = false;
    m.win.focused = true;
    m.win.emit("enter-full-screen");
    m.win.emit("blur");
    m.wait();

    // Assert
    expect(m.win.minimized).toBe(false);
  });

  test("the focus back before the wait is over calls the step aside off", () => {
    const m = modes();
    m.modes.set("fullscreen");
    m.win.lose();
    m.win.take();
    expect(m.waits.every((w) => w.off)).toBe(true);
    m.wait();
    expect(m.win.minimized).toBe(false);
    // And it steps aside the next time, as ever.
    m.win.lose();
    m.wait();
    expect(m.win.minimized).toBe(true);
  });

  test("losing the focus twice waits once: the first wait is called off", () => {
    const m = modes();
    m.modes.set("fullscreen");
    m.win.lose();
    m.win.emit("blur");
    expect(m.waits.map((w) => w.off)).toEqual([true, false]);
  });

  test("a window that left the screen's own mode while it waited does not step aside", () => {
    const m = modes();
    m.modes.set("fullscreen");
    m.win.lose();
    m.modes.set("borderless");
    m.wait();
    expect(m.win.minimized).toBe(false);
  });

  test("a test run's window never steps aside", () => {
    const m = modes({ testRun: true, full: true, filled: "fullscreen" });
    m.win.lose();
    m.wait();
    expect(m.win.minimized).toBe(false);
  });

  test("a window that is gone is asked nothing", () => {
    const m = modes();
    m.modes.set("borderless");
    m.win.destroyed = true;
    expect(m.modes.mode).toBe("windowed");
    expect(m.modes.set("windowed")).toBe("borderless");
    m.win.lose();
    m.wait();
    expect(m.win.asked).toEqual([true]);
    expect(m.win.minimized).toBe(false);
  });

  test("a window gone while it waited is not minimized", () => {
    const m = modes();
    m.modes.set("fullscreen");
    m.win.lose();
    m.win.destroyed = true;
    m.wait();
    expect(m.win.minimized).toBe(false);
  });
});

/** An IPC that keeps who listens, and calls them as a page would. */
class FakeIpc implements BridgeIpc {
  readonly listeners = new Map<string, (sender: BridgeSender, ...args: unknown[]) => void>();
  readonly handlers = new Map<string, (sender: BridgeSender, ...args: unknown[]) => unknown>();
  on(channel: string, listener: (sender: BridgeSender, ...args: unknown[]) => void): void {
    this.listeners.set(channel, listener);
  }
  handle(channel: string, handler: (sender: BridgeSender, ...args: unknown[]) => unknown): void {
    this.handlers.set(channel, handler);
  }
  remove(channel: string): void {
    this.listeners.delete(channel);
    this.handlers.delete(channel);
  }
  send(channel: string, sender: BridgeSender, ...args: unknown[]): void {
    this.listeners.get(channel)?.(sender, ...args);
  }
  invoke(channel: string, sender: BridgeSender, ...args: unknown[]): unknown {
    const handler = this.handlers.get(channel);
    if (!handler) throw new Error(`no handler for ${channel}`);
    return handler(sender, ...args);
  }
}

const PAGE: BridgeSender = { url: "app://scrim/?menu=0", main: true };

function served(origin = "app://scrim/"): { ipc: FakeIpc; log: string[]; quits: number; mode: WindowMode; asked: WindowMode[]; clock: number; release(): void } {
  const ipc = new FakeIpc();
  const state = {
    ipc,
    log: [] as string[],
    quits: 0,
    mode: "windowed" as WindowMode,
    asked: [] as WindowMode[],
    /** The bridge's clock (ms): a test moves it. */
    clock: 0,
    release: (): void => {},
  };
  state.release = serveBridge(ipc, {
    origin,
    mode: () => state.mode,
    setMode: (mode) => {
      state.asked.push(mode);
      state.mode = mode;
      return mode;
    },
    quit: () => void state.quits++,
    log: (line) => void state.log.push(line),
    now: () => state.clock,
  });
  return state;
}

describe("the bridge, the app's side (desktop/bridge.ts)", () => {
  test("the preload saying it is in the game's page is logged, once for each address", () => {
    const s = served();
    s.ipc.send(CHANNEL.hello, PAGE);
    s.ipc.send(CHANNEL.hello, PAGE);
    expect(s.log).toEqual(["bridge: the preload is in the page (app://scrim/?menu=0)"]);
    // The page the settings are carried over on is the game's origin too: the game's own page is still said.
    const t = served();
    t.ipc.send(CHANNEL.hello, { url: "app://scrim/__settings", main: true });
    t.ipc.send(CHANNEL.hello, PAGE);
    expect(t.log).toEqual(["bridge: the preload is in the page (app://scrim/__settings)", "bridge: the preload is in the page (app://scrim/?menu=0)"]);
    // Another page's preload has nothing to say, and is not worth a line.
    t.ipc.send(CHANNEL.hello, { url: "data:text/html,No answer", main: true });
    expect(t.log).toHaveLength(2);
  });

  test("the window's mode is read; the first read is logged", () => {
    const s = served();
    s.mode = "borderless";
    expect(s.ipc.invoke(CHANNEL.mode, PAGE)).toBe("borderless");
    expect(s.ipc.invoke(CHANNEL.mode, PAGE)).toBe("borderless");
    expect(s.log).toEqual(["bridge: the page read the window's mode: borderless"]);
  });

  test("a mode asked for is set, and what the window is in after is the answer; the mode it is in already is no change", () => {
    const s = served();
    expect(s.ipc.invoke(CHANNEL.setMode, PAGE, "windowed")).toBe("windowed");
    expect(s.asked).toEqual([]);
    for (const mode of ["borderless", "fullscreen", "windowed"] as const) {
      s.clock += MODE_GAP_MS;
      expect(s.ipc.invoke(CHANNEL.setMode, PAGE, mode)).toBe(mode);
    }
    expect(s.asked).toEqual(["borderless", "fullscreen", "windowed"]);
    expect(s.log).toEqual([
      "bridge: the page asked for the window borderless: it is borderless",
      "bridge: the page asked for the window fullscreen: it is fullscreen",
      "bridge: the page asked for the window windowed: it is windowed",
    ]);
  });

  test("the mode changes at most every quarter second: a page that asks faster is answered the mode as it is", () => {
    const s = served();
    expect(s.ipc.invoke(CHANNEL.setMode, PAGE, "borderless")).toBe("borderless");
    s.clock += MODE_GAP_MS - 1;
    expect(s.ipc.invoke(CHANNEL.setMode, PAGE, "fullscreen")).toBe("borderless");
    for (let i = 0; i < 1000; i++) s.ipc.invoke(CHANNEL.setMode, PAGE, i % 2 ? "windowed" : "fullscreen");
    expect(s.asked).toEqual(["borderless"]);
    s.clock += 1;
    expect(s.ipc.invoke(CHANNEL.setMode, PAGE, "fullscreen")).toBe("fullscreen");
    expect(s.asked).toEqual(["borderless", "fullscreen"]);
  });

  test("a mode that is none is refused: the window stays as it is, and the page's own words never reach the log", () => {
    const s = served();
    const huge = "x".repeat(100_000);
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    for (const bad of ["kiosk", "", 3, null, undefined, { mode: "fullscreen" }, ["fullscreen"], huge, circular, 10n]) expect(s.ipc.invoke(CHANNEL.setMode, PAGE, bad)).toBe("windowed");
    expect(s.asked).toEqual([]);
    expect(s.log[0]).toBe("bridge: the page asked for a window mode that is none (a string)");
    expect(s.log.join("\n")).not.toContain("kiosk");
    expect(Math.max(...s.log.map((l) => l.length))).toBeLessThan(120);
    expect(s.log.map((l) => /\(an? (\w+)\)/.exec(l)?.[1])).toEqual(["string", "string", "number", "null", "undefined", "object", "object", "string", "object", "bigint"]);
  });

  test("a page that repeats itself fills no log: each kind of line a handful of times, and the last says so", () => {
    const s = served();
    for (let i = 0; i < 5000; i++) s.ipc.invoke(CHANNEL.setMode, PAGE, `mode-${i}`);
    for (let i = 0; i < 5000; i++) {
      s.clock += MODE_GAP_MS;
      s.ipc.invoke(CHANNEL.setMode, PAGE, i % 2 ? "windowed" : "borderless");
    }
    for (let i = 0; i < 200; i++) s.ipc.send(CHANNEL.quit, { url: `https://host-${i}.example/`, main: true });
    for (let i = 0; i < 200; i++) s.ipc.send(CHANNEL.hello, { url: `app://scrim/?n=${i}`, main: true });
    expect(s.asked).toHaveLength(5000);
    expect(s.log.length).toBeLessThan(70);
    expect(s.log.filter((l) => l.endsWith("(no more of these are logged)"))).toHaveLength(3);
    expect(s.quits).toBe(0);
  });

  test("quit quits, once", () => {
    const s = served();
    s.ipc.send(CHANNEL.quit, PAGE);
    s.ipc.send(CHANNEL.quit, PAGE);
    expect(s.quits).toBe(1);
    expect(s.log).toEqual(["bridge: the page asked to quit"]);
  });

  test("only the game's own page is answered: another origin, a frame inside the page, a page with no address are refused", () => {
    const s = served();
    const strangers: BridgeSender[] = [
      { url: "https://example.com/", main: true },
      { url: "app://scrim/", main: false },
      { url: "app://echo-strike/", main: true },
      { url: "", main: true },
      { url: "data:text/html,hello", main: true },
    ];
    for (const who of strangers) {
      s.ipc.send(CHANNEL.quit, who);
      s.ipc.send(CHANNEL.hello, who);
      expect(s.ipc.invoke(CHANNEL.mode, who)).toBeNull();
      expect(s.ipc.invoke(CHANNEL.setMode, who, "fullscreen")).toBeNull();
    }
    expect(s.quits).toBe(0);
    expect(s.asked).toEqual([]);
    expect(s.log.length).toBeGreaterThan(5);
    expect(s.log.every((l) => l.includes("refused"))).toBe(true);
    // (Said once for each channel and origin, however often it asks — and by its origin, not its whole address.)
    const lines = s.log.length;
    s.ipc.send(CHANNEL.quit, strangers[0]!);
    s.ipc.send(CHANNEL.quit, { url: "https://example.com/another/page?with=words", main: true });
    expect(s.log.length).toBe(lines);
    expect(s.log.join("\n")).not.toContain("hello");
  });

  test("the dev build's page is the dev server's", () => {
    const s = served("http://localhost:4433/?map=dust-yard");
    expect(s.ipc.invoke(CHANNEL.mode, { url: "http://localhost:4433/", main: true })).toBe("windowed");
    expect(s.ipc.invoke(CHANNEL.mode, { url: "http://localhost:3000/", main: true })).toBeNull();
    expect(s.ipc.invoke(CHANNEL.mode, PAGE)).toBeNull();
  });

  test("an origin that is none answers nobody", () => {
    const s = served("not a url");
    expect(s.ipc.invoke(CHANNEL.mode, { url: "not a url", main: true })).toBeNull();
    expect(originOf("not a url")).toBe("");
    expect(originOf("app://scrim/index.html?x=1")).toBe("app://scrim");
  });

  test("released (the window closing), nothing listens", () => {
    const s = served();
    s.release();
    expect(s.ipc.listeners.size).toBe(0);
    expect(s.ipc.handlers.size).toBe(0);
  });
});

describe("who sent a message (desktop/bridge.ts senderOf)", () => {
  const main = { url: "app://scrim/?menu=0" };
  const contents = { mainFrame: main };
  const win = (destroyed = false) => ({ isDestroyed: () => destroyed, webContents: contents });

  test("the main frame of the window's own page is the page", () => {
    expect(senderOf({ senderFrame: main, sender: contents }, win())).toEqual({ url: "app://scrim/?menu=0", main: true });
  });

  test("a frame inside the page, a frame that has gone, another page's frame and a window that is gone are not", () => {
    const inner = { url: "app://scrim/frame.html" };
    expect(senderOf({ senderFrame: inner, sender: contents }, win())).toEqual({ url: "app://scrim/frame.html", main: false });
    // The frame navigated away or was destroyed before the message was read: nobody.
    expect(senderOf({ senderFrame: null, sender: contents }, win())).toEqual({ url: "", main: false });
    // Another page's main frame (another window's contents), even at the game's address.
    const other = { mainFrame: { url: "app://scrim/?menu=0" } };
    expect(senderOf({ senderFrame: other.mainFrame, sender: other }, win()).main).toBe(false);
    expect(senderOf({ senderFrame: main, sender: other }, win()).main).toBe(false);
    expect(senderOf({ senderFrame: main, sender: contents }, win(true)).main).toBe(false);
  });

  test("the preload's source gives the bridge to the game's own page alone, and hands the page nothing of Electron's", async () => {
    const src = await Bun.file(new URL("../desktop/preload.ts", import.meta.url)).text();
    // Exposed, and said hello, only under the top-level window + page origin check against the one the app named.
    const gate = src.indexOf("if (window === window.top && gameOrigin !== \"\" && `${location.protocol}//${location.host}` === gameOrigin) {");
    expect(gate).toBeGreaterThan(0);
    expect(src.indexOf("contextBridge.exposeInMainWorld(BRIDGE_GLOBAL, bridge);")).toBeGreaterThan(gate);
    expect(src.indexOf("ipcRenderer.send(CHANNEL.hello);")).toBeGreaterThan(gate);
    // A mode that is none never crosses to the app; `send` and `removeListener` answer nothing to the page.
    expect(src).toContain("isWindowMode(mode) ? ipcRenderer.invoke(CHANNEL.setMode, mode) : ipcRenderer.invoke(CHANNEL.mode)");
    expect(src).not.toMatch(/=> ipcRenderer\.(send|removeListener|on)\(/);
    // Its only imports: Electron, the page's contract and the channels' names.
    expect([...src.matchAll(/from "([^"]+)"/g)].map((m) => m[1])).toEqual(["electron", "../src/client/desktop-api", "./channels"]);
    expect(ORIGIN_ARG).toBe("--scrim-origin=");
  });
});

describe("the mode in the window's saved state (desktop/window-state.ts)", () => {
  const AREA: Rect = { x: 0, y: 0, width: 1920, height: 1040 };
  const state = (s: Partial<WindowState> = {}): WindowState => ({ x: 100, y: 80, width: 1400, height: 800, maximized: false, fullScreen: false, ...s });

  test("the mode the screen was last filled in is kept when it is the screen's own, and read back", () => {
    const own = parseWindowState(JSON.stringify(state({ fullScreen: true, filled: "fullscreen" })));
    expect(own?.filled).toBe("fullscreen");
    expect(restoreWindow(own, [AREA], AREA).filled).toBe("fullscreen");
  });

  test("a state without it, or with anything else there, is the plain borderless one", () => {
    expect(parseWindowState(JSON.stringify(state({ fullScreen: true })))?.filled).toBeUndefined();
    expect(parseWindowState(JSON.stringify({ ...state(), filled: "kiosk" }))?.filled).toBeUndefined();
    expect("filled" in restoreWindow(state({ fullScreen: true }), [AREA], AREA)).toBe(false);
  });

  test("a window whose screen is gone opens at the default place, still knowing how it last filled a screen", () => {
    const r = restoreWindow(state({ x: 5000, fullScreen: true, filled: "fullscreen" }), [AREA], AREA);
    expect(r.fullScreen).toBe(false);
    expect(r.filled).toBe("fullscreen");
  });
});
