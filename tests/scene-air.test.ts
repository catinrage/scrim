/**
 * The scene in parts and the air over them (FXC's backend: render/scene-trace.ts), on the real Renderer over the
 * recording fake GL: the trace, each part into the view's lit target, then one air pass into the view's own target —
 * the fog of war, the mist and the smoke's glow built once for every part (load performance).
 */
import { describe, expect, test } from "bun:test";
import { clearWeatherView } from "../src/client/frame-builder";
import { createPost } from "../src/client/post";
import { skyAt, TIME_PRESETS } from "../src/client/sky";
import { DUST_YARD } from "../src/maps/dust-yard";
import type { FrameView } from "../src/render/frame";
import { TEX_UNIT } from "../src/render/glsl/common";
import { SCENE_AIR_CLEAR_FS, SCENE_AIR_FS, SCENE_CLEAR_FS, SCENE_PART_CLEAR_FS, SCENE_PART_FS, SCENE_TRACE_FS } from "../src/render/glsl/scene";
import { LevelTextures } from "../src/render/level-textures";
import { parseMap } from "../src/sim/map-parser";
import { fxcSeconds, glslCost } from "../tools/glsl-cost";
import { glslProfile } from "../tools/glsl-profile";
import { fakeRenderer, pumpToIdle, withWindow, type FakeGl, type GlCall } from "./fake-gl";
import { D3D11_RENDERER } from "./null-renderer";

const MAP = parseMap(DUST_YARD);

function view(weather = false): FrameView {
  return {
    time: 3.5,
    dt: 1 / 60,
    camera: { x: 20, y: 12, viewHeight: 15, height: 20.4 },
    sky: skyAt(TIME_PRESETS.golden),
    fog: { enabled: 1, eyeX: 20, eyeY: 12, eyeZ: 1.6, outsideDim: 0.5, desaturate: 0.6, cool: 0.4, aim: 0.3, focusCos: 0.26, focusDim: 0.2 },
    lights: [],
    shocks: [],
    smokes: [],
    entities: [],
    glow: { count: 0, data: new Float32Array(0) },
    lit: { count: 0, data: new Float32Array(0) },
    decals: [],
    clearDecals: false,
    post: createPost(),
    ...(weather ? { weather: { ...clearWeatherView(), wet: 0.6, extinction: 0.02 } } : {}),
  };
}

/** A frame's calls from the scene's trace to the air pass: each draw with its program's fragment source, the framebuffer bound and the depth function then. */
function sceneDraws(fake: FakeGl, calls: readonly GlCall[]): { fs: string; fbo: unknown; depthFunc: unknown; source: unknown; trace: unknown }[] {
  const out: { fs: string; fbo: unknown; depthFunc: unknown; source: unknown; trace: unknown }[] = [];
  let fs = "";
  let fbo: unknown = null;
  let depthFunc: unknown = null;
  let unit = 0;
  const bound = new Map<number, unknown>();
  for (const c of calls) {
    if (c.name === "useProgram") fs = fake.fragmentOf(c.args[0]);
    else if (c.name === "bindFramebuffer") fbo = c.args[1];
    else if (c.name === "depthFunc") depthFunc = c.args[0];
    else if (c.name === "activeTexture") unit = (c.args[0] as number) - fake.enumOf("TEXTURE0");
    else if (c.name === "bindTexture") bound.set(unit, c.args[1]);
    else if (c.name.startsWith("draw")) out.push({ fs, fbo, depthFunc, source: bound.get(TEX_UNIT.source), trace: bound.get(TEX_UNIT.sceneTrace) });
  }
  const from = out.findIndex((d) => d.fs === SCENE_TRACE_FS);
  const to = out.findIndex((d) => d.fs === SCENE_AIR_FS || d.fs === SCENE_AIR_CLEAR_FS);
  return from < 0 || to < 0 ? [] : out.slice(from, to + 1);
}

describe("the scene in parts and the air over them (FXC's backend)", () => {
  test("the trace, each part into the lit target at its own depth, then the air into the view's target with their colour and the trace's depth", () => {
    const { renderer, fake } = fakeRenderer({ eager: true }, { renderer: D3D11_RENDERER });
    renderer.setLevel(new LevelTextures(fake.gl, MAP, { deferDistances: true }));
    pumpToIdle(renderer);
    for (const weather of [false, true]) {
      const from = fake.calls.length;
      withWindow(() => renderer.render(view(weather)));
      expect(renderer.frameWhole).toBe(true);
      const calls = fake.calls.slice(from);
      const draws = sceneDraws(fake, calls);
      // In order: the trace, the four parts (the weather's programs while it shows, their copies without it), the air.
      expect(draws.map((d) => d.fs)).toEqual([SCENE_TRACE_FS, ...(weather ? SCENE_PART_FS : SCENE_PART_CLEAR_FS), weather ? SCENE_AIR_FS : SCENE_AIR_CLEAR_FS]);
      const [trace, ...rest] = draws;
      const air = rest.pop()!;
      // The parts: one target for all of them, not the trace's and not the view's, each tested for its own depth.
      expect(new Set(rest.map((d) => d.fbo)).size).toBe(1);
      expect(rest[0]!.fbo).not.toBe(trace!.fbo);
      expect(rest[0]!.fbo).not.toBe(air.fbo);
      for (const d of rest) expect(d.depthFunc).toBe(fake.enumOf("EQUAL"));
      const ranges = calls.filter((c) => c.name === "depthRange").map((c) => c.args[0]);
      expect(ranges).toEqual([1 / 16, 2 / 16, 3 / 16, 4 / 16, 0]);
      // The air: every pixel, into the view's own target, reading the parts' texture and the trace's.
      expect(air.depthFunc).toBe(fake.enumOf("ALWAYS"));
      const attached = (fbo: unknown): unknown[] => {
        const out: unknown[] = [];
        let now: unknown = null;
        for (const c of fake.calls) {
          if (c.name === "bindFramebuffer") now = c.args[1];
          else if (c.name === "framebufferTexture2D" && now === fbo) out.push(c.args[3]);
        }
        return out;
      };
      expect(attached(rest[0]!.fbo)).toContain(air.source);
      expect(attached(trace!.fbo)).toContain(air.trace);
      expect(attached(air.fbo)).not.toContain(air.source);
      // (The colour is never masked: the air pass writes it with the depth.)
      expect(calls.some((c) => c.name === "colorMask")).toBe(false);
    }
    // The lit target holds the parts' colour exactly: RGBA32F, made once for the view.
    const storages = fake.named("texStorage2D").map((c) => c.args[2]);
    expect(storages.filter((f) => f === fake.enumOf("RGBA32F")).length).toBe(1);
    expect(renderer.programFailures()).toEqual([]);
  });

  test("the air's code is built once, not in every part: each part with the weather is lighter than the whole scene's share of it", () => {
    const air = glslProfile(SCENE_AIR_FS);
    for (const name of ["applyFogSurface", "applyMist", "mistLamps", "smokeGlow", "smokeLumps"]) expect(air.functions.some((f) => f.name === name)).toBe(true);
    for (const fs of SCENE_PART_FS) {
      const part = glslProfile(fs);
      for (const name of ["applyFogSurface", "applyMist", "mistLamps", "smokeGlow", "smokeLumps", "visibilityAt"]) expect(part.functions.some((f) => f.name === name)).toBe(false);
      // What a part keeps of the light through smoke: the veil over what the lamps light under it.
      expect(part.functions.some((f) => f.name === "smokeVeil")).toBe(true);
    }
    // The four parts and the air together cost FXC far less than the four parts did with the air in each.
    const now = [...SCENE_PART_FS, SCENE_AIR_FS].reduce((s, fs) => s + fxcSeconds(glslCost(fs)), 0);
    expect(now).toBeLessThan(20);
    expect(fxcSeconds(glslCost(SCENE_AIR_CLEAR_FS))).toBeLessThan(0.1);
    // The whole scene (every other backend) still does it all in one program.
    expect(glslProfile(SCENE_CLEAR_FS).functions.some((f) => f.name === "applyFogSurface")).toBe(true);
  });
});
