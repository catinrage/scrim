/**
 * Fair 16:9 viewport framing and zoom limits (client/view-box.ts):
 * - Every display aspect ratio sees the exact same 16:9 combat arena (`26.67 × 15.0 m` at rest) with zero cropping on
 *   either axis: `fill` (default, Fog-Masked Fill) softly feathers darkened static terrain into extra edges while
 *   hardware-clipping dynamic entities/particles and hiding HUD tags outside the 16:9 play box; `fit` (Strict Fit 16:9)
 *   frames the view with matte bars.
 * - `game.view` zoom-out is capped to `zoomLimit(rules)` in all non-Sandbox matches even when Fog of War is off, and
 *   exiting a vehicle/seat/drone preserves that clamp.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { BASE_VIEW_HEIGHT, Camera, LOOK_AHEAD_MAX } from "../src/client/camera";
import {
  BOX_ASPECT,
  containedBox,
  footViewHeight,
  inPlayBoxUv,
  playBoxScissor,
  playBoxUv,
  shownBox,
  zoomedViewHeight,
  zoomLimit,
} from "../src/client/view-box";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import { packFrame, UBO_FLOATS, UBO_OFFSET } from "../src/render/frame-uniforms";
import { worldProjector } from "../src/ui/hud-world";
import { DUST_YARD } from "../src/maps/dust-yard";
import { leaveSeat, takeSeat } from "../src/sim/seats/seats";
import { DEFAULT_RULES } from "../src/sim/state";
import { SCREEN } from "../src/sim/perception/screen";
import { gamesToEnd } from "./game-fixtures";

const BOX_W = BASE_VIEW_HEIGHT * BOX_ASPECT;
const SHAPES = [
  { name: "16:9", w: 1920, h: 1080 },
  { name: "16:10", w: 2560, h: 1600 },
  { name: "4:3", w: 1280, h: 960 },
  { name: "21:9", w: 3440, h: 1440 },
  { name: "32:9", w: 5120, h: 1440 },
  { name: "very wide (4:1)", w: 3840, h: 960 },
  { name: "tall and thin (9:16)", w: 900, h: 1600 },
] as const;

const games = gamesToEnd();
afterEach(() => games.end());

describe("the box a window shows", () => {
  test("cover helper preserves Map Editor / backdrop semantics; contain helper fits the whole 16:9 arena without cropping", () => {
    expect(shownBox(BASE_VIEW_HEIGHT, 16 / 9)).toEqual({ width: BOX_W, height: BASE_VIEW_HEIGHT });
    const coverWide = shownBox(BASE_VIEW_HEIGHT, 4);
    expect(coverWide.width).toBeCloseTo(BOX_W, 9);
    expect(coverWide.height).toBeCloseTo(BOX_W / 4, 9);

    for (const s of SHAPES) {
      const aspect = s.w / s.h;
      const box = containedBox(BASE_VIEW_HEIGHT, aspect);
      const uv = playBoxUv(aspect);
      // Full rendered area is at least 16:9 on both axes (zero cropping)...
      expect(box.width).toBeGreaterThanOrEqual(BOX_W - 1e-9);
      expect(box.height).toBeGreaterThanOrEqual(BASE_VIEW_HEIGHT - 1e-9);
      // ...and the centered playable 16:9 box inside it is ALWAYS exact BOX_W × BASE_VIEW_HEIGHT.
      expect(box.width * 2 * uv.halfU).toBeCloseTo(BOX_W, 9);
      expect(box.height * 2 * uv.halfV).toBeCloseTo(BASE_VIEW_HEIGHT, 9);
    }
  });

  test("playBoxScissor computes exact pixel clipping rects for ultrawide, 16:10, 4:3, and null for 16:9", () => {
    expect(playBoxScissor(1920, 1080, 0.5, 0.5)).toBeNull();
    const uw = playBoxUv(3440 / 1440);
    expect(playBoxScissor(3440, 1440, uw.halfU, uw.halfV)).toEqual([440, 0, 2560, 1440]);
    const w1610 = playBoxUv(2560 / 1600);
    expect(playBoxScissor(2560, 1600, w1610.halfU, w1610.halfV)).toEqual([0, 80, 2560, 1440]);
    const w43 = playBoxUv(1280 / 960);
    expect(playBoxScissor(1280, 960, w43.halfU, w43.halfV)).toEqual([0, 120, 1280, 720]);
  });

  test("in a played match, every monitor aspect ratio yields the exact same 16:9 playable arena in both fit and fill modes", () => {
    for (const viewportMode of ["fit", "fill"] as const) {
      for (const s of SHAPES) {
        const { game, renderer } = games.make({ map: DUST_YARD });
        game.settings.viewportMode = viewportMode;
        game.applySettings();
        renderer.width = s.w;
        renderer.height = s.h;
        game.advance(1 / 60, true);
        const frame = renderer.frames.at(-1)!;
        const cam = frame.camera;
        const aspect = s.w / s.h;
        const fullW = cam.viewHeight * aspect;
        const fullH = cam.viewHeight;
        if (s.name === "16:9") {
          expect(frame.post.playBox).toBeUndefined();
          expect(fullW).toBeCloseTo(BOX_W, 5);
          expect(fullH).toBeCloseTo(BASE_VIEW_HEIGHT, 5);
        } else {
          expect(frame.post.playBox).toBeDefined();
          expect(frame.post.playBox!.mode).toBe(viewportMode);
          expect(fullW * 2 * frame.post.playBox!.halfU).toBeCloseTo(BOX_W, 5);
          expect(fullH * 2 * frame.post.playBox!.halfV).toBeCloseTo(BASE_VIEW_HEIGHT, 5);
        }
      }
    }
  });

  test("in Fog-Masked Fill, worldProjector hides HUD tags outside the 16:9 play box on ultrawide and 4:3 screens", () => {
    const { game, renderer } = games.make({ map: DUST_YARD });
    game.settings.viewportMode = "fill";
    game.applySettings();
    renderer.width = 3440;
    renderer.height = 1440;
    game.advance(1 / 60, true);
    const cam = game.camera.view();
    const proj = worldProjector(game, 3440, 1440);
    // Center of arena is visible.
    expect(proj.toScreen(cam.x, cam.y, 0)).not.toBeNull();
    // Just inside the 16:9 half-width (13.33 m) is visible.
    expect(proj.toScreen(cam.x + 12.5, cam.y, 0)).not.toBeNull();
    // In the dimmed ultrawide outer margin (15.5 m from center — visible on 3440px, outside 16:9) is hidden.
    expect(proj.toScreen(cam.x + 15.5, cam.y, 0)).toBeNull();
    expect(inPlayBoxUv(0.05, 0.5, 3440 / 1440)).toBe(false);
    expect(inPlayBoxUv(0.5, 0.5, 3440 / 1440)).toBe(true);
  });

  test("defaults to Fog-masked fill and packs uPlayBox + scenery light bitmask into the Frame UBO", () => {
    expect(DEFAULT_SETTINGS.viewportMode).toBe("fill");
    const { game, renderer } = games.make({ map: DUST_YARD });
    renderer.width = 3440;
    renderer.height = 1440;
    game.advance(1 / 60, true);
    const frame = renderer.frames.at(-1)!;
    expect(frame.post.playBox?.mode).toBe("fill");
    const d = new Float32Array(UBO_FLOATS);
    const viewWithLights = {
      ...frame,
      lights: [
        { x: 10, y: 10, z: 3, color: [1, 1, 1] as const, radius: 6, coneX: 1, coneY: 0, coneInner: -2, coneOuter: -2, shadowRow: -1, scenery: true },
        { x: 12, y: 10, z: 1, color: [3, 1, 0.2] as const, radius: 8, coneX: 1, coneY: 0, coneInner: -2, coneOuter: -2, shadowRow: -1 },
        { x: 14, y: 10, z: 3, color: [1, 1, 1] as const, radius: 6, coneX: 1, coneY: 0, coneInner: -2, coneOuter: -2, shadowRow: -1, scenery: true },
      ],
    };
    packFrame(viewWithLights, d, { width: 3440, height: 1440, mapW: 64, mapH: 64 });
    // Bit 1 set (dynamic gameplay flash); bits 0 and 2 clear (static map scenery lamps).
    expect(d[UBO_OFFSET.uSmokeLit + 2]).toBe(2);
    expect(d[UBO_OFFSET.uPlayBox + 2]).toBe(1);
    expect(d[UBO_OFFSET.uPlayBox]!).toBeCloseTo(frame.post.playBox!.halfU, 5);
    expect(d[UBO_OFFSET.uPlayBox + 1]!).toBe(2);
  });

  test("unclipped standalone Camera (editor/backdrop) keeps cover-crop framing", () => {
    const cam = new Camera();
    expect(cam.clipPlayBox).toBe(false);
    for (const s of SHAPES) {
      cam.aspect = s.w / s.h;
      const a = cam.screenToWorld(0, 0, cam.aspect);
      const b = cam.screenToWorld(1, 1, cam.aspect);
      expect(b.x - a.x).toBeLessThanOrEqual(BOX_W + 1e-9);
      expect(b.y - a.y).toBeLessThanOrEqual(BASE_VIEW_HEIGHT + 1e-9);
    }
  });
});

describe("the zoom and the match's screen agree", () => {
  test("footViewHeight caps zoom-out outside Sandbox even when fog of war is off", () => {
    const most = zoomLimit(DEFAULT_RULES);
    expect(most).toBe(BASE_VIEW_HEIGHT);
    expect(zoomedViewHeight(26, DEFAULT_RULES)).toBe(most);
    expect(zoomedViewHeight(11, DEFAULT_RULES)).toBe(11);
    expect(zoomedViewHeight(26, null)).toBe(26);
    // Sandbox + fog off: uncapped; Sandbox + fog on: capped; Competitive (TDM/DM/Strike) + fog off: STILL capped.
    const sandbox = { mode: { id: "sandbox", data: {} }, rules: DEFAULT_RULES };
    const tdm = { mode: { id: "tdm", data: {} }, rules: DEFAULT_RULES };
    const noTools = { mode: { id: "sandbox", data: {} }, rules: { ...DEFAULT_RULES, tools: false } };
    expect(footViewHeight(26, sandbox, false)).toBe(26);
    expect(footViewHeight(26, sandbox, true)).toBe(most);
    expect(footViewHeight(26, tdm, false)).toBe(most);
    expect(footViewHeight(26, noTools, false)).toBe(most);
    expect(footViewHeight(11, tdm, false)).toBe(11);
    // The screen on foot (sim/perception/screen.ts): the rules' rectangle, the camera's lean and the margin round it.
    const half = { w: DEFAULT_RULES.botViewHalfWidth + LOOK_AHEAD_MAX + SCREEN.margin, h: DEFAULT_RULES.botViewHalfHeight + LOOK_AHEAD_MAX + SCREEN.margin };
    expect((most * BOX_ASPECT) / 2 + LOOK_AHEAD_MAX).toBeLessThanOrEqual(half.w);
    expect(most / 2 + LOOK_AHEAD_MAX).toBeLessThanOrEqual(half.h);
  });

  test("in Sandbox, zoom-out is capped with fog on and free with fog off", () => {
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

  test("in a non-Sandbox match (TDM), zoom-out stays capped to zoomLimit even when fog of war is off", () => {
    const { game } = games.make({ map: DUST_YARD, mode: "tdm", rules: { fogOfWar: false } });
    game.settings.fogOfWar = false;
    game.settings.viewHeight = 26;
    game.applySettings();
    for (let i = 0; i < 4; i++) game.advance(1 / 60, false);
    expect(game.sim.rules.fogOfWar).toBe(false);
    expect(game.camera.baseViewHeight).toBe(zoomLimit(game.sim.rules));
    // Zooming IN closer than the match limit still works.
    game.settings.viewHeight = 12;
    game.applySettings();
    game.advance(1 / 60, false);
    expect(game.camera.baseViewHeight).toBe(12);
  });

  test("exiting a vehicle never bypasses the zoom cap", () => {
    const { game } = games.make({ map: DUST_YARD, mode: "tdm", rules: { fogOfWar: false } });
    game.settings.viewHeight = 26;
    game.applySettings();
    const me = game.authority.soldier(game.localId)!;
    const car = game.authority.spawnVehicle("pickup", 30.5, 20.5, 0, true)!;
    expect(car).not.toBeNull();
    me.x = 30.5;
    me.y = 20.5;
    expect(takeSeat(game.authority, me, car, 0, true)).toBe(true);
    game.sync();
    game.advance(1 / 60, false);
    expect(game.camera.baseViewHeight).toBeGreaterThan(zoomLimit(game.sim.rules));
    expect(leaveSeat(game.authority, me, "left")).toBe(true);
    game.sync();
    game.advance(1 / 60, false);
    expect(game.camera.baseViewHeight).toBe(zoomLimit(game.sim.rules));
  });
});
