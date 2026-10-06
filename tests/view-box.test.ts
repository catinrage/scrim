/**
 * The view box (client/view-box.ts; owner: "a thin and wide window gives a bigger view box"): whatever the window's
 * shape or size the camera shows at most the 16:9 box at its zoom in either axis — the box scaled to cover the window,
 * the excess cropped — and the zoom goes no further out than the match's screen while the fog of war hides anything.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { BASE_VIEW_HEIGHT, Camera, LOOK_AHEAD_MAX } from "../src/client/camera";
import { BOX_ASPECT, shownBox, zoomedViewHeight, zoomLimit } from "../src/client/view-box";
import { DUST_YARD } from "../src/maps/dust-yard";
import { DEFAULT_RULES } from "../src/sim/state";
import { SCREEN } from "../src/sim/perception/screen";
import { gamesToEnd } from "./game-fixtures";

const BOX_W = BASE_VIEW_HEIGHT * BOX_ASPECT;
const SHAPES = [
  { name: "16:9", w: 1920, h: 1080 },
  { name: "very wide (4:1)", w: 3840, h: 960 },
  { name: "tall and thin (9:16)", w: 900, h: 1600 },
  { name: "small and wide", w: 640, h: 200 },
] as const;

const games = gamesToEnd();
afterEach(() => games.end());

describe("the box a window shows", () => {
  test("16:9 shows the box exactly; a wider window all of its width, a taller one all of its height — never more", () => {
    expect(shownBox(BASE_VIEW_HEIGHT, 16 / 9)).toEqual({ width: BOX_W, height: BASE_VIEW_HEIGHT });
    const wide = shownBox(BASE_VIEW_HEIGHT, 4);
    expect(wide.width).toBeCloseTo(BOX_W, 9);
    expect(wide.height).toBeCloseTo(BOX_W / 4, 9);
    const tall = shownBox(BASE_VIEW_HEIGHT, 9 / 16);
    expect(tall.height).toBe(BASE_VIEW_HEIGHT);
    expect(tall.width).toBeCloseTo((BASE_VIEW_HEIGHT * 9) / 16, 9);
  });

  test("the camera's view and its screen corners: the box at every window shape", () => {
    const cam = new Camera();
    for (const s of SHAPES) {
      cam.aspect = s.w / s.h;
      const a = cam.screenToWorld(0, 0, cam.aspect);
      const b = cam.screenToWorld(1, 1, cam.aspect);
      expect(b.x - a.x).toBeLessThanOrEqual(BOX_W + 1e-9);
      expect(b.y - a.y).toBeLessThanOrEqual(BASE_VIEW_HEIGHT + 1e-9);
      // One axis is the box's whole: the box covers the window.
      expect(Math.max((b.x - a.x) / BOX_W, (b.y - a.y) / BASE_VIEW_HEIGHT)).toBeCloseTo(1, 9);
    }
  });

  test("in the game, the frame's camera holds the box whatever the window's shape and size", () => {
    for (const s of SHAPES) {
      const { game, renderer } = games.make({ map: DUST_YARD });
      renderer.width = s.w;
      renderer.height = s.h;
      game.advance(1 / 60, true);
      const cam = renderer.frames.at(-1)!.camera;
      const width = cam.viewHeight * (s.w / s.h);
      expect(width).toBeLessThanOrEqual(BOX_W + 1e-6);
      expect(cam.viewHeight).toBeLessThanOrEqual(BASE_VIEW_HEIGHT + 1e-6);
      expect(Math.max(width / BOX_W, cam.viewHeight / BASE_VIEW_HEIGHT)).toBeCloseTo(1, 6);
    }
  });
});

describe("the zoom and the match's screen agree", () => {
  test("zoomed out as far as the fog lets it, the box leaned as far as the camera leans lies inside the player's screen", () => {
    const most = zoomLimit(DEFAULT_RULES);
    expect(most).toBe(BASE_VIEW_HEIGHT);
    expect(zoomedViewHeight(26, DEFAULT_RULES)).toBe(most);
    expect(zoomedViewHeight(11, DEFAULT_RULES)).toBe(11);
    expect(zoomedViewHeight(26, null)).toBe(26);
    // The screen on foot (sim/perception/screen.ts): the rules' rectangle, the camera's lean and the margin round it.
    const half = { w: DEFAULT_RULES.botViewHalfWidth + LOOK_AHEAD_MAX + SCREEN.margin, h: DEFAULT_RULES.botViewHalfHeight + LOOK_AHEAD_MAX + SCREEN.margin };
    expect((most * BOX_ASPECT) / 2 + LOOK_AHEAD_MAX).toBeLessThanOrEqual(half.w);
    expect(most / 2 + LOOK_AHEAD_MAX).toBeLessThanOrEqual(half.h);
  });

  test("in the game, the settings' zoom-out is held to the match's screen while the fog is on, and is its own with the fog off", () => {
    const { game } = games.make({ map: DUST_YARD });
    game.settings.viewHeight = 26;
    game.applySettings();
    game.advance(1 / 60, false);
    expect(game.sim.rules.fogOfWar).toBe(true);
    expect(game.camera.baseViewHeight).toBe(zoomLimit(game.sim.rules));
    game.settings.viewHeight = 12;
    game.applySettings();
    game.advance(1 / 60, false);
    expect(game.camera.baseViewHeight).toBe(12);
    game.settings.fogOfWar = false;
    game.settings.viewHeight = 26;
    game.applySettings();
    for (let i = 0; i < 4; i++) game.advance(1 / 60, false);
    expect(game.sim.rules.fogOfWar).toBe(false);
    expect(game.camera.baseViewHeight).toBe(26);
  });
});
