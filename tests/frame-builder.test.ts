import { describe, expect, test } from "bun:test";
import { Camera } from "../src/client/camera";
import { FrameBuilder } from "../src/client/frame-builder";
import { Interpolator } from "../src/client/interpolate";
import { Particles } from "../src/client/particles";
import { createPost } from "../src/client/post";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import type { ClientContext, FrameInfo } from "../src/client/system";
import { SYSTEM_FACTORIES } from "../src/client/systems";
import { Visibility } from "../src/client/visibility";
import { WeatherState } from "../src/client/weather";
import type { InputSource } from "../src/core/input";
import { TEST_YARD } from "../src/maps/test-yard";
import { MAX_LIGHTS, MAX_SMOKES } from "../src/render/frame-uniforms";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import type { SimAction } from "../src/sim/actions";
import { addCloud, dummies } from "./world-fixtures";

const idleInput: InputSource = {
  isDown: () => false,
  pressed: () => false,
  released: () => false,
  moveVector: () => ({ x: 0, y: 0 }),
  aimStick: () => null,
  mouseX: 0,
  mouseY: 0,
  mouseInside: false,
  viewWidth: 1280,
  viewHeight: 720,
};

function context(): Omit<ClientContext, "sim"> & { sim: Sim } {
  const sim = new Sim(parseMap(TEST_YARD), { seed: 1 });
  const me = sim.addSoldier({ name: "p", team: 0 });
  sim.addSoldier({ name: "b", team: 1, isBot: true });
  const camera = new Camera();
  camera.snap(me.x, me.y);
  return {
    sim,
    camera,
    settings: { ...DEFAULT_SETTINGS },
    glow: new Particles(16),
    lit: new Particles(16),
    localId: me.id,
    input: idleInput,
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

const frame = (): FrameInfo => ({ dt: 1 / 60, realDt: 1 / 60, time: 1, alpha: 0.5, ticks: 1, interp: new Interpolator(), aim: { x: 30, y: 10.5 } });

describe("FrameBuilder with the registered systems", () => {
  test("builds a complete frame: sky, soldiers, dummies, lantern lights", () => {
    const ctx = context();
    const systems = SYSTEM_FACTORIES.map((f) => f());
    for (const s of systems) s.attach?.(ctx);
    const builder = new FrameBuilder(createPost());
    ctx.camera.snap(10, 16);
    const view = builder.build(ctx, frame(), systems);
    expect(view.sky.timeOfDay).toBe(DEFAULT_SETTINGS.timeOfDay);
    expect(view.entities.filter((e) => e.shader === "soldier").length).toBe(ctx.sim.state.soldiers.length);
    expect(view.entities.filter((e) => e.shader === "dummy").length).toBe(dummies(ctx.sim).length);
    // The arcade's lanterns are in view and light the frame.
    expect(view.lights.length).toBeGreaterThan(0);
    expect(view.lights.length).toBeLessThanOrEqual(MAX_LIGHTS);
    expect(view.post.whiteout).toBe(0);
  });

  test("the local soldier faces the live aim point", () => {
    const ctx = context();
    const systems = SYSTEM_FACTORIES.map((f) => f());
    const info = { ...frame(), aim: { x: 19.5, y: 0 } };
    for (const s of systems) s.update?.(ctx, info);
    const view = new FrameBuilder(createPost()).build(ctx, info, systems);
    const me = ctx.sim.soldier(ctx.localId)!;
    const body = view.entities.find((e) => e.shader === "soldier" && Math.abs(e.params[0]! - me.x) < 1e-6 && Math.abs(e.params[1]! - me.y) < 1e-6)!;
    expect(body.rot).toBeCloseTo(-Math.PI / 2, 6);
  });

  test("lights are culled to the view and budgeted, important ones first", () => {
    const ctx = context();
    const flood = {
      name: "flood",
      draw: (_c: ClientContext, _f: FrameInfo, out: import("../src/client/frame-builder").DrawLists) => {
        for (let i = 0; i < 30; i++) out.lights.add({ x: 10 + (i % 5), y: 10, z: 1, color: [1, 1, 1], radius: 3 });
        out.lights.add({ x: 500, y: 500, z: 1, color: [1, 1, 1], radius: 3, priority: 9 });
        out.lights.add({ x: 12, y: 12, z: 1, color: [9, 9, 9], radius: 3, priority: 5, shadows: true });
      },
    };
    ctx.camera.snap(10, 10);
    const view = new FrameBuilder(createPost()).build(ctx, frame(), [flood]);
    // Thirty lamps for fifteen slots: the nearest kept, the ones by the cut faded out (client/light-budget.ts).
    expect(view.lights.length).toBeGreaterThan(1);
    expect(view.lights.length).toBeLessThanOrEqual(MAX_LIGHTS);
    expect(view.lights[0]!.color[0]).toBe(9);
    expect(view.lights[0]!.shadowRow).toBe(1);
    expect(view.lights.every((l) => l.x < 100)).toBe(true);
    expect(view.lights[1]!.shadowRow).toBe(-1);
  });

  test("zoomed out (a spectator), every lamp the view shows is lit, not the play view's sixteen", () => {
    const ctx = context();
    const lamps = {
      name: "lamps",
      draw: (_c: ClientContext, _f: FrameInfo, out: import("../src/client/frame-builder").DrawLists) => {
        // Forty wall lamps across a 44 m view, the play view's light budget twice over.
        for (let i = 0; i < 40; i++) out.lights.add({ x: 30 + (i % 10) * 7, y: 25 + Math.floor(i / 10) * 8, z: 2.4, color: [2, 2, 2], radius: 4, shadows: true });
      },
    };
    ctx.camera.override = { x: 61, y: 37, viewHeight: 44 };
    const view = new FrameBuilder(createPost()).build(ctx, frame(), [lamps]);
    expect(view.lights).toHaveLength(40);
    expect(view.lights.every((l) => l.color[0] === 2)).toBe(true);
    // The low preset's eight a play view keeps as many per metre zoomed out.
    const low = new FrameBuilder(createPost());
    low.lightBudget = 8;
    expect(low.build(ctx, frame(), [lamps]).lights.length).toBeGreaterThan(30);
  });

  test("smoke clouds from the sim reach the frame, swelling, then thinning out", () => {
    const ctx = context();
    const builder = new FrameBuilder(createPost());
    addCloud(ctx.sim, { x: 12, y: 9, age: 0.5, duration: 15, radius: 3.5 });
    addCloud(ctx.sim, { x: 20, y: 9, age: 8, duration: 15, radius: 3.5 });
    addCloud(ctx.sim, { x: 30, y: 9, age: 15, duration: 15, radius: 3.5 });
    const smokes = builder.build(ctx, frame(), []).smokes;
    expect(smokes).toHaveLength(2);
    expect(smokes[0]!.radius).toBeGreaterThan(0);
    expect(smokes[0]!.radius).toBeLessThan(3.5);
    expect(smokes[1]).toMatchObject({ x: 20, y: 9, radius: 3.5, density: 1, carves: [] });
    // With the tiles it floods (sim/areas/flood.ts): the frame's window round its centre.
    expect(smokes[1]!.flood).toMatchObject({ x0: 15, y0: 4, w: 11, h: 11 });
  });

  test("more smoke clouds than the budget keeps the ones nearest the camera", () => {
    const ctx = context();
    ctx.camera.snap(0, 0);
    for (let i = 0; i < MAX_SMOKES + 5; i++) addCloud(ctx.sim, { x: 40 - i, y: 0, age: 5, duration: 15, radius: 3 });
    const smokes = new FrameBuilder(createPost()).build(ctx, frame(), []).smokes;
    expect(smokes).toHaveLength(MAX_SMOKES);
    expect(Math.max(...smokes.map((s) => s.x))).toBe(40 - 5);
  });

  test("a decal clear is sent for exactly one frame", () => {
    const ctx = context();
    const builder = new FrameBuilder(createPost());
    expect(builder.build(ctx, frame(), []).clearDecals).toBe(false);
    builder.clearDecals();
    expect(builder.build(ctx, frame(), []).clearDecals).toBe(true);
    expect(builder.build(ctx, frame(), []).clearDecals).toBe(false);
  });

  test("transient post layers reset every frame", () => {
    const ctx = context();
    const post = createPost();
    const builder = new FrameBuilder(post);
    let raise = true;
    const flash = { name: "flash", draw: (_c: ClientContext, _f: FrameInfo, out: { post: typeof post }) => void (raise && (out.post.whiteout = 0.8)) };
    expect(builder.build(ctx, frame(), [flash]).post.whiteout).toBe(0.8);
    raise = false;
    expect(builder.build(ctx, frame(), [flash]).post.whiteout).toBe(0);
  });
});
