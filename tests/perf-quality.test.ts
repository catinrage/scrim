import { describe, expect, test } from "bun:test";
import { Camera } from "../src/client/camera";
import { FrameBuilder, type DrawLists } from "../src/client/frame-builder";
import { Interpolator } from "../src/client/interpolate";
import { MAX_PARTICLES, Particles } from "../src/client/particles";
import { AdaptiveResolution } from "../src/client/perf";
import { createPost } from "../src/client/post";
import { applyQuality, GRAPHICS_QUALITIES, QUALITY, type QualityPreset } from "../src/client/quality";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import type { ClientContext, FrameInfo } from "../src/client/system";
import { Visibility } from "../src/client/visibility";
import { WeatherState } from "../src/client/weather";
import { TEST_YARD } from "../src/maps/test-yard";
import { MAX_LIGHTS, PLAY_LIGHTS } from "../src/render/frame-uniforms";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import type { SimAction } from "../src/sim/actions";

const KEYS: (keyof QualityPreset)[] = ["maxScale", "lights", "glowParticles", "litParticles", "bloomLevels"];

function context(): ClientContext {
  const sim = new Sim(parseMap(TEST_YARD), { seed: 1 });
  const me = sim.addSoldier({ name: "p", team: 0 });
  const camera = new Camera();
  camera.snap(10, 10);
  return {
    sim,
    camera,
    settings: { ...DEFAULT_SETTINGS },
    glow: new Particles(16),
    lit: new Particles(16),
    localId: me.id,
    input: { isDown: () => false, pressed: () => false, released: () => false, moveVector: () => ({ x: 0, y: 0 }), aimStick: () => null, mouseX: 0, mouseY: 0, mouseInside: false, viewWidth: 1280, viewHeight: 720 },
    paused: false,
    visibility: new Visibility(),
    weather: new WeatherState(),
    stats: { frameTime: 0, renderScale: 1, ticks: 0, lights: 0, entities: 0, particles: 0 },
    aspect: () => 16 / 9,
    setPaused: () => {},
    setControlsEnabled: () => {},
    applySettings: () => {},
    restart: () => sim.reset(),
    dispatch: <A extends SimAction>(action: A) => sim.dispatch(action),
  };
}

const frame = (): FrameInfo => ({ dt: 1 / 60, realDt: 1 / 60, time: 1, alpha: 0.5, ticks: 1, interp: new Interpolator(), aim: { x: 12, y: 10 } });

describe("graphics quality (client/quality.ts)", () => {
  test("high is the game as designed; each step down costs less on every budget", () => {
    expect(DEFAULT_SETTINGS.graphicsQuality).toBe("high");
    expect(QUALITY.high).toEqual({ maxScale: 1, lights: PLAY_LIGHTS, glowParticles: MAX_PARTICLES, litParticles: 3000, bloomLevels: 6 });
    for (const k of KEYS) {
      expect(QUALITY.low[k]).toBeLessThan(QUALITY.medium[k]);
      expect(QUALITY.medium[k]).toBeLessThan(QUALITY.high[k]);
    }
    expect(GRAPHICS_QUALITIES).toEqual(["low", "medium", "high"]);
  });

  test("applyQuality sets every target (an unknown value counts as high)", () => {
    const t = { resolution: new AdaptiveResolution({ renderScale: 1 }), frame: { lightBudget: 0 }, glow: { budget: 0 }, lit: { budget: 0 }, renderer: { bloomLevels: 0 } };
    applyQuality("low", t);
    expect([t.resolution.maxScale, t.frame.lightBudget, t.glow.budget, t.lit.budget, t.renderer.bloomLevels]).toEqual([0.7, 8, 2500, 1200, 4]);
    applyQuality("nonsense" as never, t);
    expect(t.frame.lightBudget).toBe(PLAY_LIGHTS);
  });

  test("a particle pool stops spawning at its budget (and frees within it)", () => {
    const p = new Particles(100);
    p.budget = 10;
    for (let i = 0; i < 50; i++) p.spawn({ x: 0, y: 0, life: 1, size: 0.1, color: [1, 1, 1] });
    expect(p.count).toBe(10);
    expect(p.free).toBe(0);
    p.budget = 1000;
    expect(p.free).toBe(90);
  });

  test("the frame builder keeps the light budget's most important lights", () => {
    const ctx = context();
    const flood = {
      name: "flood",
      draw: (_c: ClientContext, _f: FrameInfo, out: DrawLists) => {
        for (let i = 0; i < 30; i++) out.lights.add({ x: 10 + (i % 5), y: 10, z: 1, color: [1, 1, 1], radius: 3 });
        out.lights.add({ x: 12, y: 12, z: 1, color: [9, 9, 9], radius: 3, priority: 5, shadows: true });
      },
    };
    const builder = new FrameBuilder(createPost());
    builder.lightBudget = QUALITY.low.lights;
    const view = builder.build(ctx, frame(), [flood]);
    // More lamps than room: the budget at most, the lamps by the cut faded out (client/light-budget.ts).
    expect(view.lights.length).toBeGreaterThan(1);
    expect(view.lights.length).toBeLessThanOrEqual(QUALITY.low.lights);
    expect(view.lights[0]!.color[0]).toBe(9);
    builder.lightBudget = 99;
    const all = builder.build(ctx, frame(), [flood]).lights;
    expect(all.length).toBeGreaterThan(QUALITY.low.lights);
    expect(all.length).toBeLessThanOrEqual(MAX_LIGHTS);
  });
});
