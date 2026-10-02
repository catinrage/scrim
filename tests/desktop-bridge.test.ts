/**
 * The desktop app's bridge (docs/plan/milestones/shell.md SH.7), the app's side: the window's mode
 * (desktop/window-mode.ts) over a window that only keeps what it is asked, the preload's calls answered
 * (desktop/bridge.ts) over an IPC that only keeps who listens — and what of the mode the window's saved state keeps
 * (desktop/window-state.ts). The page's side is tests/desktop-page.test.ts.
 */
import { describe, expect, test } from "bun:test";
import { WINDOW_MODES, type WindowMode } from "../src/client/desktop-api";
import { CHANNEL, originOf, serveBridge, type BridgeIpc, type BridgeSender } from "../desktop/bridge";
import { WindowModes, type FilledMode, type ModeWindow } from "../desktop/window-mode";
import { parseWindowState, restoreWindow, type Rect, type WindowState } from "../desktop/window-state";

type WindowEvent = "enter-full-screen" | "leave-full-screen" | "blur";

/** A window that does what it is asked: at once (`lazy` false, as Windows does), or when `flush` says (elsewhere). */
class FakeWindow implements ModeWindow {
  full = false;
  minimized = false;
  destroyed = false;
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
  minimize(): void {
    this.minimized = true;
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

function modes(o: { filled?: FilledMode; testRun?: boolean; full?: boolean } = {}): { win: FakeWindow; modes: WindowModes; said: WindowMode[] } {
  const win = new FakeWindow();
  win.full = o.full ?? false;
  const said: WindowMode[] = [];
  return { win, said, modes: new WindowModes(win, { filled: o.filled ?? "borderless", testRun: o.testRun ?? false, changed: (m) => said.push(m) }) };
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

  test("the screen's own window steps aside when it loses the focus; a borderless one stays, and so does a window", () => {
    const own = modes();
    own.modes.set("fullscreen");
    own.win.emit("blur");
    expect(own.win.minimized).toBe(true);
    const borderless = modes();
    borderless.modes.set("borderless");
    borderless.win.emit("blur");
    expect(borderless.win.minimized).toBe(false);
    const framed = modes({ filled: "fullscreen" });
    framed.win.emit("blur");
    expect(framed.win.minimized).toBe(false);
  });

  test("a test run's window never steps aside", () => {
    const m = modes({ testRun: true, full: true, filled: "fullscreen" });
    m.win.emit("blur");
    expect(m.win.minimized).toBe(false);
  });

  test("a window that is gone is asked nothing", () => {
    const m = modes();
    m.modes.set("borderless");
    m.win.destroyed = true;
    expect(m.modes.mode).toBe("windowed");
    expect(m.modes.set("windowed")).toBe("borderless");
    m.win.emit("blur");
    expect(m.win.asked).toEqual([true]);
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

function served(origin = "app://scrim/"): { ipc: FakeIpc; log: string[]; quits: number; mode: WindowMode; asked: WindowMode[]; release(): void } {
  const ipc = new FakeIpc();
  const state = {
    ipc,
    log: [] as string[],
    quits: 0,
    mode: "windowed" as WindowMode,
    asked: [] as WindowMode[],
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
  });
  return state;
}

describe("the bridge, the app's side (desktop/bridge.ts)", () => {
  test("the preload saying it is in the page is logged, once", () => {
    const s = served();
    s.ipc.send(CHANNEL.hello, PAGE);
    s.ipc.send(CHANNEL.hello, PAGE);
    expect(s.log).toEqual(["bridge: the preload is in the page (app://scrim/?menu=0)"]);
  });

  test("the window's mode is read; the first read is logged", () => {
    const s = served();
    s.mode = "borderless";
    expect(s.ipc.invoke(CHANNEL.mode, PAGE)).toBe("borderless");
    expect(s.ipc.invoke(CHANNEL.mode, PAGE)).toBe("borderless");
    expect(s.log).toEqual(["bridge: the page read the window's mode: borderless"]);
  });

  test("a mode asked for is set, and what the window is in after is the answer", () => {
    const s = served();
    for (const mode of WINDOW_MODES) expect(s.ipc.invoke(CHANNEL.setMode, PAGE, mode)).toBe(mode);
    expect(s.asked).toEqual([...WINDOW_MODES]);
    expect(s.log.at(-1)).toBe("bridge: the page asked for the window fullscreen: it is fullscreen");
  });

  test("a mode that is none is refused: the window stays as it is", () => {
    const s = served();
    for (const bad of ["kiosk", "", 3, null, undefined, { mode: "fullscreen" }, ["fullscreen"]]) expect(s.ipc.invoke(CHANNEL.setMode, PAGE, bad)).toBe("windowed");
    expect(s.asked).toEqual([]);
    expect(s.log.length).toBe(7);
    expect(s.log[0]).toBe('bridge: the page asked for a window mode that is none: "kiosk"');
  });

  test("quit quits", () => {
    const s = served();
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
    expect(s.log.every((l) => l.endsWith("refused"))).toBe(true);
    // (Said once for each channel and page, however often it asks.)
    const lines = s.log.length;
    s.ipc.send(CHANNEL.quit, strangers[0]!);
    expect(s.log.length).toBe(lines);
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

  test("released (the window closed), nothing listens", () => {
    const s = served();
    s.release();
    expect(s.ipc.listeners.size).toBe(0);
    expect(s.ipc.handlers.size).toBe(0);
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
