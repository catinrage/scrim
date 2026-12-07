/**
 * Server scripting API (`graphics` from `"scrim"`), interest filtering, precedence resolution,
 * smooth transitions, camera/atmosphere hooks, and `gfxShake`/`gfxFlash` tests.
 */
import { describe, expect, test } from "bun:test";
import { Camera } from "../src/client/camera";
import { createDrawLists } from "../src/client/frame-builder";
import { Interpolator } from "../src/client/interpolate";
import { Particles } from "../src/client/particles";
import { createPost, resetTransientPost } from "../src/client/post";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import type { ClientContext, FrameInfo } from "../src/client/system";
import { resolveScriptGraphics, scriptGraphicsSystem } from "../src/client/systems/script-graphics";
import { Visibility } from "../src/client/visibility";
import { WeatherState } from "../src/client/weather";
import { GFX_KEYS } from "../src/script/graphics-protocol";
import { GROUPS } from "../src/sim/field-groups";
import { NOBODY_LOOKING, scriptsFor } from "../src/sim/scripts/shown";
import { hostOn, run, source } from "./script-host-fixtures";
import { addAt, rangeSim } from "./sim-fixtures";

function mockCtx(sim: ReturnType<typeof rangeSim>, localId: number, overrides: Partial<ClientContext["settings"]> = {}): ClientContext {
  return {
    sim,
    camera: new Camera(),
    settings: { ...DEFAULT_SETTINGS, ...overrides },
    glow: new Particles(16),
    lit: new Particles(16),
    localId,
    homeId: localId,
    input: {
      down: () => false,
      pressed: () => false,
      released: () => false,
      mouse: () => ({ x: 0, y: 0 }),
      wheel: () => 0,
      pollGamepad: () => {},
      endFrame: () => {},
    } as unknown as ClientContext["input"],
    paused: false,
    visibility: new Visibility(),
    stats: { frameTime: 0, renderScale: 1, ticks: 0, lights: 0, entities: 0, particles: 0 },
    weather: new WeatherState(),
    dispatch: (a) => sim.dispatch(a),
    aspect: () => 16 / 9,
    setPaused: () => {},
    setControlsEnabled: () => {},
    applySettings: () => {},
    restart: () => {},
  };
}

function frameInfo(time: number, dt: number): FrameInfo {
  return { dt, realDt: dt, time, alpha: 1, ticks: 1, interp: new Interpolator(), aim: { x: 0, y: 0 } };
}

describe("graphics script API roundtrip, clamping, interest filtering & precedence", () => {
  test("setPost / setPostFor / setPostTeam replicate with owner > team > public precedence and owner privacy", async () => {
    const sim = rangeSim();
    const pA = addAt(sim, 4, 4, { team: 0, name: "A" });
    const pB = addAt(sim, 8, 4, { team: 1, name: "B" });
    const pC = addAt(sim, 12, 4, { team: 0, name: "C" });
    const code = `
      import { graphics, players, command } from "scrim";
      graphics.setPost({ saturation: 0, contrast: 99, vignette: 0.4, transition: 0 });
      graphics.setPostTeam(0, { saturation: 0.5, sepia: 0.7, transition: 0 });
      command("own", () => {
        const a = players.named("A");
        graphics.setPostFor(a, { saturation: 1.8, invert: 0.25, transition: 0 });
      });
      command("clear", () => {
        const a = players.named("A");
        graphics.setPostFor(a, null);
        graphics.setPostTeam(0, null);
        graphics.setPost(null);
      });
    `;
    const h = await hostOn(sim, [source("gfx", code)]);
    try {
      h.host.runCommand("own", []);

      // Clamping verified on stored data (contrast 99 clamped to 2.5).
      const bag = sim.state.scripts!.bags.gfx!;
      expect((bag.data[GFX_KEYS.post] as Record<string, number>).contrast).toBe(2.5);

      // Owner-only privacy: player B must NOT receive player A's personal post override!
      const viewForB = scriptsFor(sim.state.scripts!, {
        soldierGroups: (id) => (id === pB.id ? GROUPS.owner | GROUPS.team : 0),
        knowsEntity: () => false,
      });
      expect(viewForB.bags.gfx!.soldiers[String(pA.id)]).toBeUndefined();

      const viewForA = scriptsFor(sim.state.scripts!, {
        soldierGroups: (id) => (id === pA.id ? GROUPS.owner | GROUPS.team : 0),
        knowsEntity: () => false,
      });
      expect(viewForA.bags.gfx!.soldiers[String(pA.id)]?.[GFX_KEYS.postOwn]).toBeDefined();

      // Precedence:
      // Player A (team 0, has owner override): owner saturation 1.8 > team 0.5 > public 0; inherits team sepia 0.7 and public contrast 2.5!
      const resA = resolveScriptGraphics(viewForA, pA.id, pA.team);
      expect(resA.post?.saturation).toBe(1.8);
      expect(resA.post?.invert).toBe(0.25);
      expect(resA.post?.sepia).toBe(0.7);
      expect(resA.post?.contrast).toBe(2.5);

      // Player C (team 0, no owner override): team saturation 0.5 > public 0; inherits public contrast 2.5!
      const resC = resolveScriptGraphics(sim.state.scripts, pC.id, pC.team);
      expect(resC.post?.saturation).toBe(0.5);
      expect(resC.post?.sepia).toBe(0.7);
      expect(resC.post?.contrast).toBe(2.5);

      // Player B (team 1, no team/owner override): gets public saturation 0!
      const resB = resolveScriptGraphics(viewForB, pB.id, pB.team);
      expect(resB.post?.saturation).toBe(0);
      expect(resB.post?.sepia).toBeUndefined();

      // Clear restores all layers cleanly.
      h.host.runCommand("clear", []);
      expect(resolveScriptGraphics(sim.state.scripts, pA.id, pA.team).post).toBeNull();
      expect(h.reports.filter((r) => r.level !== "info")).toEqual([]);
    } finally {
      h.host.close();
    }
  });

  test("setAtmosphere, setCamera/setCameraFor, shake, flash, setShader/setShaderFor/setUniform roundtrip cleanly", async () => {
    const sim = rangeSim();
    const pA = addAt(sim, 4, 4, { team: 0, name: "A" });
    const pB = addAt(sim, 8, 4, { team: 1, name: "B" });
    const code = `
      import { graphics, players, command } from "scrim";
      graphics.setAtmosphere({ fogColor: "#1a0824", fogDensity: 0.6, sunTint: "#ffaa66", ambientTint: "#446688", heat: 0.8, windX: 6, windY: -3, transition: 0 });
      graphics.setCamera({ zoom: 1.25, offsetX: 2, offsetY: -1, roll: 8, transition: 0 });
      graphics.setShader("crt", { curvature: 0.25, uCustom1: [1, 2, 3, 4] });
      command("perPlayer", () => {
        const a = players.named("A");
        graphics.setCameraFor(a, { zoom: 1.8, roll: -12, transition: 0 });
        graphics.setShaderFor(a, "sobel", { edge: 0.9 });
        graphics.setUniform("pulse", 0.75, a);
        graphics.setUniform("curvature", 0.5);
        graphics.shake(0.8, 0.4, a);
        graphics.flash("#ff2200", 0.7, 0.3, 1);
      });
    `;
    const h = await hostOn(sim, [source("gfx2", code)]);
    try {
      h.host.runCommand("perPlayer", []);

      // Check resolved values for A vs B
      const resA = resolveScriptGraphics(sim.state.scripts, pA.id, pA.team);
      const resB = resolveScriptGraphics(sim.state.scripts, pB.id, pB.team);

      expect(resA.atmo).toMatchObject({ fogColor: "#1a0824", fogDensity: 0.6, sunTint: "#ffaa66", ambientTint: "#446688", heat: 0.8, windX: 6, windY: -3 });
      expect(resA.cam).toMatchObject({ zoom: 1.8, offsetX: 2, offsetY: -1, roll: -12 });
      expect(resB.cam).toMatchObject({ zoom: 1.25, offsetX: 2, offsetY: -1, roll: 8 });
      expect(resA.shader).toMatchObject({ id: "sobel", uniforms: { curvature: 0.5, uCustom1: [1, 2, 3, 4], edge: 0.9, pulse: 0.75 } });
      expect(resB.shader).toMatchObject({ id: "crt", uniforms: { curvature: 0.5, uCustom1: [1, 2, 3, 4] } });

      // Check nobody-looking only gets public keys (not A's owner keys)
      const pubOnly = scriptsFor(sim.state.scripts!, NOBODY_LOOKING);
      expect(pubOnly.bags.gfx2!.soldiers[String(pA.id)]).toBeUndefined();

      // Check scriptMedia events emitted for gfxShake (to A) and gfxFlash (team 1)
      const gfxEvents = sim.log.filter((e) => e.type === "scriptMedia" && e.kind === "gfx");
      expect(gfxEvents).toHaveLength(2);
      expect(gfxEvents[0]).toMatchObject({ kind: "gfx", id: "gfxShake", to: pA.id, team: -1, volume: 0.8, scale: 0.4 });
      expect(gfxEvents[1]).toMatchObject({ kind: "gfx", id: "gfxFlash", to: -1, team: 1, volume: 0.7, scale: 0.3, color: 0xff2200 });
      expect(h.reports.filter((r) => r.level !== "info")).toEqual([]);
    } finally {
      h.host.close();
    }
  });
});

describe("scriptGraphicsSystem client transitions, camera, atmosphere, events & cleanup", () => {
  test("interpolates post/atmo/cam smoothly over transition, handles gfxShake/gfxFlash, respects customShaders toggle, and resets cleanly", async () => {
    const sim = rangeSim();
    const pA = addAt(sim, 5, 5, { team: 0, name: "A" });
    const code = `
      import { graphics, players, command } from "scrim";
      command("noir", () => {
        graphics.setPost({ saturation: 0, contrast: 1.4, bloom: 2.0, transition: 1.0 });
        graphics.setAtmosphere({ fogColor: "#102030", fogDensity: 0.5, sunTint: "#804020", windX: 10, windY: 0, transition: 1.0 });
        graphics.setCamera({ zoom: 2.0, offsetX: 4, offsetY: -2, roll: 10, transition: 1.0 });
        graphics.setShader("noir-shader", { uCustom0: 0.5 });
      });
      command("juice", () => {
        const a = players.named("A");
        graphics.shake(0.9, 0.5, a);
        graphics.flash("#ff0000", 0.8, 0.5, a);
      });
      command("resetGfx", () => {
        graphics.setPost(null);
        graphics.setAtmosphere(null);
        graphics.setCamera(null);
        graphics.setShader(null);
      });
    `;
    const h = await hostOn(sim, [source("client-gfx", code)]);
    const ctx = mockCtx(sim, pA.id);
    const sys = scriptGraphicsSystem();
    const release = sys.attach?.(ctx);
    const lists = createDrawLists(createPost());
    const clearCustom = (): void => {
      lists.customPost = null;
      lists.customAtmosphere = null;
      lists.customShader = null;
    };

    try {
      // Idle frame: no customPost, no customAtmosphere, no customShader
      resetTransientPost(lists.post);
      sys.update!(ctx, frameInfo(0, 0.016));
      sys.draw!(ctx, frameInfo(0, 0.016), lists);
      expect(lists.customPost).toBeNull();
      expect(lists.customAtmosphere).toBeNull();
      expect(lists.customShader).toBeNull();

      // Activate noir + atmosphere + camera with 1.0 s transition
      h.host.runCommand("noir", []);
      ctx.camera.baseViewHeight = 15;
      clearCustom();
      sys.update!(ctx, frameInfo(0.5, 0.5));
      sys.draw!(ctx, frameInfo(0.5, 0.5), lists);

      // Halfway through 1.0 s smoothstep transition (t = 0.5)
      expect(lists.customPost).not.toBeNull();
      expect(lists.customPost!.saturation).toBeCloseTo(0.5, 3);
      expect(lists.customPost!.contrast).toBeCloseTo(1.2, 3);
      expect(lists.customPost!.fogDensity).toBeCloseTo(0.25, 3);
      expect(ctx.camera.scriptOffsetX).toBeCloseTo(2, 3);
      expect(ctx.camera.baseViewHeight).toBeCloseTo(15 / 1.5, 3);
      expect(lists.customAtmosphere).not.toBeNull();
      expect(lists.customShader).toEqual({ id: "noir-shader", uniforms: { uCustom0: 0.5 }, enabled: true });

      // Finish transition (another 0.5 s)
      ctx.camera.baseViewHeight = 15;
      clearCustom();
      sys.update!(ctx, frameInfo(1.0, 0.5));
      sys.draw!(ctx, frameInfo(1.0, 0.5), lists);
      expect(lists.customPost!.saturation).toBeCloseTo(0, 5);
      expect(lists.customPost!.roll).toBeCloseTo((10 * Math.PI) / 180, 5);
      expect(ctx.camera.baseViewHeight).toBeCloseTo(7.5, 4);
      expect(lists.post.bloom).toBeCloseTo(0.6, 4); // 0.3 base * 2.0 (non-compounding!)

      // Settings toggle disables custom shader cleanly
      ctx.settings.customShaders = false;
      sys.draw!(ctx, frameInfo(1.0, 0.016), lists);
      expect(lists.customShader?.enabled).toBe(false);

      // One-shot shake & flash
      h.host.runCommand("juice", []);
      run(sim, 1); // flushes scriptMedia event listeners
      resetTransientPost(lists.post);
      sys.update!(ctx, frameInfo(1.05, 0.05));
      sys.draw!(ctx, frameInfo(1.05, 0.05), lists);
      expect(lists.post.flash[0]).toBeCloseTo(1, 3);
      expect(lists.post.flash[3]).toBeGreaterThan(0.5);

      // Clearing overrides transitions back to neutral and disables customPost
      h.host.runCommand("resetGfx", []);
      clearCustom();
      sys.update!(ctx, frameInfo(2.0, 1.0));
      sys.draw!(ctx, frameInfo(2.0, 1.0), lists);
      expect(lists.customPost).toBeNull();
      expect(lists.customShader).toBeNull();
      expect(ctx.camera.scriptOffsetX).toBeCloseTo(0, 5);
    } finally {
      if (typeof release === "function") release();
      sys.dispose?.();
      h.host.close();
    }
  });
});
