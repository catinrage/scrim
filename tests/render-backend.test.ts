import { describe, expect, test } from "bun:test";
import { compilesWithFxc } from "../src/render/backend";
import { BODY_LIGHT_FS } from "../src/render/glsl/body-light";
import { MODEL_FS } from "../src/render/glsl/entity-model";
import { SOLDIER_WHOLE_FS } from "../src/render/glsl/entity-soldier";
import { SCENE_CLEAR_FS, SCENE_DEPTH_FS, SCENE_FS, SCENE_PART_NAMES, SCENE_TRACE_FS } from "../src/render/glsl/scene";
import { withoutWeather } from "../src/render/weather-free";
import { D3D11_RENDERER, rendererPrograms } from "./null-renderer";

/** Renderer strings of backends whose GPU driver compiles the programs (no FXC). */
const OTHERS = [
  // The desktop app: Electron with ANGLE on Vulkan.
  "ANGLE (NVIDIA, Vulkan 1.3.277 (NVIDIA NVIDIA GeForce RTX 3070 Laptop GPU (0x000024DD)), NVIDIA-560.94.0.0)",
  // Chrome on Linux under WSL: ANGLE on OpenGL over Mesa's D3D12 driver (the shot harness's).
  "ANGLE (Microsoft Corporation, D3D12 (NVIDIA GeForce RTX 3070 Laptop GPU), OpenGL 4.6)",
  "ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)",
  "Mesa Intel(R) UHD Graphics 620 (KBL GT2)",
  "Apple GPU",
  "",
];

describe("the program set by backend (render/backend.ts)", () => {
  test("FXC compiles on ANGLE's Direct3D 11 and 9 backends only", () => {
    expect(compilesWithFxc(D3D11_RENDERER)).toBe(true);
    expect(compilesWithFxc("ANGLE (NVIDIA, NVIDIA GeForce GTX 980 Direct3D11 vs_5_0 ps_5_0), or similar")).toBe(true);
    expect(compilesWithFxc("ANGLE (Intel, Intel(R) HD Graphics 4000 Direct3D9Ex vs_3_0 ps_3_0, igdumd64.dll)")).toBe(true);
    for (const s of OTHERS) expect(compilesWithFxc(s)).toBe(false);
  });

  test("where FXC compiles: the scene in parts after its trace, the soldier and a model in passes", () => {
    const specs = rendererPrograms(D3D11_RENDERER);
    const labels = new Set(specs.map((s) => s.label));
    expect(specs.find((s) => s.label === "scene-trace")?.fs).toBe(SCENE_TRACE_FS);
    expect(specs.find((s) => s.label === "scene-depth")?.fs).toBe(SCENE_DEPTH_FS);
    for (const part of SCENE_PART_NAMES) for (const label of [`scene-${part}`, `scene-${part}:clear`]) expect(labels.has(label)).toBe(true);
    for (const label of ["entity:body-light", "entity:body-light:clear", "entity:soldier#0", "entity:soldier#1", "entity:soldier#2", "entity:model#0"]) {
      expect(labels.has(label)).toBe(true);
    }
    for (const label of ["scene", "scene:clear", "entity:soldier", "entity:model"]) expect(labels.has(label)).toBe(false);
    expect(specs.find((s) => s.label === "entity:body-light")?.fs).toBe(BODY_LIGHT_FS);
  });

  test("everywhere else: the whole scene, the whole soldier and the whole model, one program each", () => {
    for (const renderer of OTHERS) {
      const specs = rendererPrograms(renderer);
      const fs = new Map(specs.map((s) => [s.label, s.fs]));
      expect(fs.get("scene")).toBe(SCENE_FS);
      expect(fs.get("scene:clear")).toBe(SCENE_CLEAR_FS);
      expect(fs.get("entity:soldier")).toBe(SOLDIER_WHOLE_FS);
      expect(fs.get("entity:soldier:clear")).toBe(withoutWeather(SOLDIER_WHOLE_FS));
      expect(fs.get("entity:model")).toBe(MODEL_FS);
      expect(fs.get("entity:model:clear")).toBe(withoutWeather(MODEL_FS));
      for (const label of fs.keys()) expect(/^scene-|#\d+$|^entity:body-light/.test(label)).toBe(false);
      expect(SCENE_FS).toContain("gl_FragDepth = depthOf(h.pos.z);");
    }
  });

  test("a renderer option picks either set whatever the GPU (?fxc=1, ?fxc=0: the shot harness draws both)", () => {
    const labels = (renderer: string, fxc: boolean) => new Set(rendererPrograms(renderer, { fxc }).map((s) => s.label));
    expect(labels(OTHERS[1]!, true).has("scene-trace")).toBe(true);
    expect(labels(D3D11_RENDERER, false).has("scene")).toBe(true);
    expect(labels(D3D11_RENDERER, false).has("scene-trace")).toBe(false);
  });
});
