/**
 * The desktop app's bridge as the page reads it (src/client/desktop-bridge.ts, src/client/desktop-api.ts;
 * docs/plan/milestones/shell.md SH.7): found only when what the preload exposed has the shape the page reads, absent
 * in a browser — where nothing quits and the window's row does not show —, and the window's mode as the settings
 * hold it: asked for at the start, heard as it changes, asked of the app when the player sets it.
 */
import { describe, expect, test } from "bun:test";
import { SettingsHost } from "../src/client/config/host";
import { SettingsStore } from "../src/client/config/store";
import { BRIDGE_GLOBAL, isWindowMode, WINDOW_MODES, type DesktopBridge, type WindowMode } from "../src/client/desktop-api";
import { canQuit, desktopBridge, DesktopWindow, quitApp } from "../src/client/desktop-bridge";
import { rowsOf } from "../src/ui/settings/rows";

/** The bridge a preload would expose: it keeps what it was asked, and its window does as it is told. */
function fakeBridge(mode: WindowMode = "windowed"): { bridge: DesktopBridge; calls: string[]; change(mode: WindowMode): void; listeners(): number } {
  const calls: string[] = [];
  const heard = new Set<(mode: WindowMode) => void>();
  let now = mode;
  const say = (m: WindowMode): void => {
    now = m;
    for (const f of [...heard]) f(m);
  };
  return {
    calls,
    change: say,
    listeners: () => heard.size,
    bridge: {
      quit: () => void calls.push("quit"),
      windowMode: () => Promise.resolve(now),
      setWindowMode: (m) => {
        calls.push(`set ${m}`);
        say(m);
        return Promise.resolve(m);
      },
      onWindowMode: (f) => {
        heard.add(f);
        return () => void heard.delete(f);
      },
    },
  };
}

/** Let the promises a call started settle. */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe("the bridge, the page's side", () => {
  test("three modes, and a mode is one of them", () => {
    expect([...WINDOW_MODES]).toEqual(["windowed", "borderless", "fullscreen"]);
    expect(WINDOW_MODES.every(isWindowMode)).toBe(true);
    for (const bad of ["kiosk", "", 1, null, undefined, {}]) expect(isWindowMode(bad)).toBe(false);
  });

  test("in a browser there is none: nothing quits, and asking to does nothing", () => {
    expect(desktopBridge({})).toBeNull();
    expect(desktopBridge()).toBeNull();
    expect(canQuit(null)).toBe(false);
    expect(canQuit()).toBe(false);
    expect(() => quitApp(null)).not.toThrow();
  });

  test("it is found where the preload wrote it, with the shape the page reads", () => {
    const f = fakeBridge();
    expect(desktopBridge({ [BRIDGE_GLOBAL]: f.bridge })).toBe(f.bridge);
    expect(BRIDGE_GLOBAL).toBe("scrimDesktop");
    // Something else under the name — an older app's, a page's own — is not the bridge.
    for (const other of [null, 3, "bridge", {}, { quit: () => {} }, { ...f.bridge, onWindowMode: "no" }]) expect(desktopBridge({ [BRIDGE_GLOBAL]: other })).toBeNull();
  });

  test("with it the page can quit", () => {
    const f = fakeBridge();
    expect(canQuit(f.bridge)).toBe(true);
    quitApp(f.bridge);
    expect(f.calls).toEqual(["quit"]);
  });
});

describe("the window's mode, as the settings hold it (DesktopWindow)", () => {
  test("asked for once at the start, then heard as it changes — each change with what it was", async () => {
    const f = fakeBridge("borderless");
    const heard: [WindowMode, WindowMode | null][] = [];
    const win = new DesktopWindow(f.bridge, (mode, before) => heard.push([mode, before]));
    expect(win.mode).toBeNull();
    await settled();
    expect(win.mode).toBe("borderless");
    f.change("windowed");
    f.change("windowed");
    expect(win.mode).toBe("windowed");
    expect(heard).toEqual([
      ["borderless", null],
      ["windowed", "borderless"],
    ]);
  });

  test("a mode set is asked of the app, and what the app answers is the mode", async () => {
    const f = fakeBridge();
    const win = new DesktopWindow(f.bridge);
    await settled();
    win.setMode("fullscreen");
    await settled();
    expect(f.calls).toEqual(["set fullscreen"]);
    expect(win.mode).toBe("fullscreen");
    // What is not a mode is not asked for.
    win.setMode("kiosk");
    await settled();
    expect(f.calls).toEqual(["set fullscreen"]);
  });

  test("an app that answers nonsense, or not at all, leaves the mode as it was", async () => {
    const f = fakeBridge();
    const odd: DesktopBridge = { ...f.bridge, windowMode: () => Promise.resolve("kiosk" as WindowMode), setWindowMode: () => Promise.reject(new Error("gone")) };
    const win = new DesktopWindow(odd);
    await settled();
    expect(win.mode).toBeNull();
    win.setMode("borderless");
    await settled();
    expect(win.mode).toBeNull();
  });

  test("disposed, it hears no more", async () => {
    const f = fakeBridge();
    const win = new DesktopWindow(f.bridge);
    await settled();
    expect(f.listeners()).toBe(1);
    win.dispose();
    expect(f.listeners()).toBe(0);
    f.change("fullscreen");
    expect(win.mode).toBe("windowed");
  });

  test("the settings' window row reads the app's window and asks the app; it is never the store's to keep", async () => {
    const f = fakeBridge("borderless");
    const store = new SettingsStore(null);
    const changes: string[] = [];
    let host!: SettingsHost;
    const win = new DesktopWindow(f.bridge, (mode, before) => host.windowChanged(mode, before));
    host = new SettingsHost(store, { window: win });
    host.on((def) => changes.push(def.id));
    await settled();
    expect(host.get("video.window")).toBe("borderless");
    expect(changes).toEqual(["video.window"]);
    host.set("video.window", "fullscreen");
    await settled();
    expect(f.calls).toEqual(["set fullscreen"]);
    expect(host.get("video.window")).toBe("fullscreen");
    expect(store.changed("video.window")).toBe(false);
    // F11 in the app: the page's row shows it.
    f.change("windowed");
    expect(host.get("video.window")).toBe("windowed");
    expect(changes.filter((id) => id === "video.window").length).toBeGreaterThanOrEqual(3);
  });

  test("the window's row shows on the settings page only where the bridge is", () => {
    const ids = (desktop: boolean): string[] => rowsOf("video", { desktop }).flatMap((r) => (r.kind === "reset" ? [] : [r.def.id]));
    expect(ids(true)).toContain("video.window");
    expect(ids(false)).not.toContain("video.window");
  });
});
