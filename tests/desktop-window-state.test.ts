import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultBounds, loadWindowState, MIN_HEIGHT, MIN_WIDTH, parseWindowState, restoreWindow, saveWindowState, type Rect, type WindowState } from "../desktop/window-state";

const PRIMARY: Rect = { x: 0, y: 0, width: 1920, height: 1040 };
const SECOND: Rect = { x: 1920, y: 0, width: 1280, height: 680 };
const saved = (s: Partial<WindowState>): WindowState => ({ x: 100, y: 80, width: 1400, height: 800, maximized: false, fullScreen: false, ...s });

describe("the window's size, position and state between runs (desktop/window-state.ts)", () => {
  test("the first window: 16:9, centred on the work area, at most 1600 wide, never taller than the screen allows", () => {
    const b = defaultBounds(PRIMARY);
    expect(b.width).toBe(1536);
    expect(b.height).toBe(864);
    expect(b.x).toBe((1920 - 1536) / 2);
    expect(b.y).toBe((1040 - 864) / 2);
    expect(defaultBounds({ x: 0, y: 0, width: 3840, height: 2100 }).width).toBe(1600);
    const wide = defaultBounds({ x: -2560, y: 0, width: 2560, height: 700 });
    expect(wide.height).toBe(630);
    expect(wide.width).toBe(1120);
    expect(wide.x).toBe(-2560 + (2560 - 1120) / 2);
  });

  test("a saved state is read back; anything malformed is no state at all", () => {
    expect(parseWindowState(JSON.stringify(saved({ fullScreen: true })))).toEqual(saved({ fullScreen: true }));
    for (const bad of ["", "{", "null", "[]", '{"x":1}', JSON.stringify(saved({ width: -5 })), JSON.stringify({ ...saved({}), height: "800" })]) {
      expect(parseWindowState(bad)).toBeNull();
    }
    // Flags that are not booleans read as off.
    expect(parseWindowState(JSON.stringify({ ...saved({}), maximized: "yes" }))?.maximized).toBe(false);
  });

  test("the saved window comes back where it was, maximized or fullscreen as it was", () => {
    expect(restoreWindow(saved({ maximized: true }), [PRIMARY, SECOND], PRIMARY)).toEqual(saved({ maximized: true }));
    const onSecond = saved({ x: 2000, y: 40, width: 1000, height: 600, fullScreen: true });
    expect(restoreWindow(onSecond, [PRIMARY, SECOND], PRIMARY)).toEqual(onSecond);
  });

  test("a window left on a screen that is gone opens at the default place on the primary one", () => {
    const r = restoreWindow(saved({ x: 1990, fullScreen: true }), [PRIMARY], PRIMARY);
    expect(r).toEqual({ ...defaultBounds(PRIMARY), maximized: false, fullScreen: false });
    expect(restoreWindow(null, [PRIMARY], PRIMARY)).toEqual({ ...defaultBounds(PRIMARY), maximized: false, fullScreen: false });
  });

  test("a window bigger than its screen, or partly off it, is brought within it; never below the minimum size", () => {
    const big = restoreWindow(saved({ x: -50, y: -20, width: 2500, height: 1300 }), [PRIMARY], PRIMARY);
    expect(big).toMatchObject({ x: 0, y: 0, width: 1920, height: 1040 });
    const hanging = restoreWindow(saved({ x: 1700, y: 900 }), [PRIMARY], PRIMARY);
    expect(hanging.x + hanging.width).toBeLessThanOrEqual(1920);
    expect(hanging.y + hanging.height).toBeLessThanOrEqual(1040);
    const tiny = restoreWindow(saved({ width: 200, height: 100 }), [PRIMARY], PRIMARY);
    expect(tiny.width).toBe(MIN_WIDTH);
    expect(tiny.height).toBe(MIN_HEIGHT);
  });

  describe("on disk", () => {
    const dir = mkdtempSync(join(tmpdir(), "scrim-window-state-"));
    afterAll(() => rmSync(dir, { recursive: true, force: true }));

    test("saved as JSON (its folder made) and loaded back; a missing file is no state", () => {
      const file = join(dir, "profile", "window-state.json");
      expect(loadWindowState(file)).toBeNull();
      saveWindowState(file, saved({ maximized: true }));
      expect(loadWindowState(file)).toEqual(saved({ maximized: true }));
    });
  });
});
