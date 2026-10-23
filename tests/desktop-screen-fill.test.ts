import { describe, expect, test } from "bun:test";
import { ScreenFill, type FillWindow } from "../desktop/screen-fill";
import { TITLE_STATE, titleAction, titleBarHtml } from "../desktop/title-bar-page";
import type { Rect } from "../desktop/window-state";

const DISPLAY: Rect = { x: 0, y: 0, width: 2560, height: 1440 };
const RIGHT: Rect = { x: 2560, y: 0, width: 1920, height: 1080 };

interface FakeWindow extends FillWindow {
  bounds: Rect;
  normal: Rect;
  maximized: boolean;
  resizable: boolean;
  maximizable: boolean;
  readonly calls: string[];
}

/** A window as filling the screen sees one: its bounds, maximized or not, resizable or not. */
function fakeWindow(bounds: Rect): FakeWindow {
  const w: FakeWindow = {
    bounds,
    normal: bounds,
    maximized: false,
    resizable: true,
    maximizable: true,
    calls: [],
    isDestroyed: () => false,
    getBounds: () => w.bounds,
    setBounds(b: Rect) {
      w.calls.push("setBounds");
      w.bounds = b;
      if (!w.maximized) w.normal = b;
    },
    getNormalBounds: () => w.normal,
    isMaximized: () => w.maximized,
    maximize() {
      w.calls.push("maximize");
      w.maximized = true;
      w.bounds = { x: 0, y: 0, width: 2560, height: 1392 };
    },
    unmaximize() {
      w.calls.push("unmaximize");
      w.maximized = false;
      w.bounds = w.normal;
    },
    setResizable(on: boolean) {
      w.resizable = on;
    },
    setMaximizable(on: boolean) {
      w.maximizable = on;
    },
  };
  return w;
}

const displayOf = (b: Rect): Rect => (b.x >= RIGHT.x ? RIGHT : DISPLAY);

describe("the window fills its screen by its own bounds, never Windows' fullscreen (desktop/screen-fill.ts)", () => {
  test("it covers the display it is on, neither resizable nor maximizable, and goes back where it was", () => {
    const win = fakeWindow({ x: 100, y: 80, width: 1280, height: 720 });
    const fill = new ScreenFill(win, displayOf);
    const heard: boolean[] = [];
    fill.onChange((f) => heard.push(f));
    fill.set(true);
    expect([fill.filled, win.bounds, win.resizable, win.maximizable]).toEqual([true, DISPLAY, false, false]);
    expect(fill.normalBounds).toEqual({ x: 100, y: 80, width: 1280, height: 720 });
    fill.set(true);
    fill.set(false);
    expect([fill.filled, win.bounds, win.resizable, win.maximizable]).toEqual([false, { x: 100, y: 80, width: 1280, height: 720 }, true, true]);
    expect(heard).toEqual([true, false]);
  });

  test("a maximized window fills the screen from its maximized place and is maximized again after", () => {
    const win = fakeWindow({ x: 2700, y: 100, width: 1280, height: 720 });
    win.maximize();
    win.bounds = { x: 2560, y: 0, width: 1920, height: 1032 };
    const fill = new ScreenFill(win, displayOf);
    fill.set(true);
    expect([win.maximized, win.bounds, fill.maximized]).toEqual([false, RIGHT, true]);
    expect(fill.normalBounds).toEqual({ x: 2700, y: 100, width: 1280, height: 720 });
    fill.set(false);
    expect(win.maximized).toBe(true);
    expect(win.normal).toEqual({ x: 2700, y: 100, width: 1280, height: 720 });
  });

  test("a window that opens filling the screen keeps the maximized it was saved with", () => {
    const win = fakeWindow({ x: 100, y: 80, width: 1280, height: 720 });
    const fill = new ScreenFill(win, displayOf);
    fill.set(true, true);
    expect([fill.maximized, win.calls]).toEqual([true, ["setBounds"]]);
    fill.set(false);
    expect(win.maximized).toBe(true);
  });

  test("a display that changed is filled again; a window in a window is left alone", () => {
    const win = fakeWindow({ x: 100, y: 80, width: 1280, height: 720 });
    let display = DISPLAY;
    const fill = new ScreenFill(win, () => display);
    fill.refit();
    expect(win.calls).toEqual([]);
    fill.set(true);
    display = { x: 0, y: 0, width: 1920, height: 1080 };
    fill.refit();
    expect(win.bounds).toEqual(display);
    const before = win.calls.length;
    fill.refit();
    expect(win.calls.length).toBe(before);
  });
});

describe("the window's own title bar (desktop/title-bar-page.ts)", () => {
  test("what a button says on the console is its action; anything else is none", () => {
    expect(titleAction("scrim-title:minimize")).toBe("minimize");
    expect(titleAction("scrim-title:maximize")).toBe("maximize");
    expect(titleAction("scrim-title:close")).toBe("close");
    for (const line of ["", "close", "scrim-title:", "scrim-title:quit", "scrim-title:closer", "x scrim-title:close"]) expect(titleAction(line)).toBeNull();
  });

  test("the page carries the title escaped, its three buttons, and a policy that loads nothing", () => {
    const html = titleBarHtml(`Scrim <dev>`, "#120d08");
    expect(html).toContain("Scrim &#60;dev&#62;");
    expect(html).not.toContain("<dev>");
    for (const act of ["minimize", "maximize", "close"]) expect(html).toContain(`data-act="${act}"`);
    expect(html).toContain("default-src 'none'");
    expect(html).toContain("-webkit-app-region:drag");
  });

  test("the state script says maximized and focused as data attributes", () => {
    expect(TITLE_STATE(true, false)).toBe(`document.body.dataset.max = "1"; document.body.dataset.focus = "0";`);
  });
});
