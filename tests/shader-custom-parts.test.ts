import { describe, expect, test } from "bun:test";
import { hasCustomPart, hasPages, modelShader, soldierShader } from "../src/client/looks/model-custom";
import { ITEM_MODELS } from "../src/client/looks/model-items";
import { MODELS, modelRow } from "../src/client/looks/models";
import { BODY_LIGHT_FS } from "../src/render/glsl/body-light";
import { resolveSkinPalette } from "../src/render/glsl/entity-soldier-skins";
import { ENTITY_PRE_PASSES, ENTITY_SHADERS, ON_DEMAND_ENTITY_SHADERS, UNIFIED_ENTITY_SHADERS } from "../src/render/glsl/entities";
import { MODEL_CUSTOM_FS, MODEL_CUSTOM_SURFACE_FS, MODEL_FS, MODEL_PAGED_FS, MODEL_PAGED_SURFACE_FS, MODEL_SURFACE_FS } from "../src/render/glsl/entity-model";
import { SOLDIER_CARRY_PASS, SOLDIER_CUSTOM_FS, SOLDIER_CUSTOM_PASS_FS, SOLDIER_FS, SOLDIER_PASS_FS, SOLDIER_WHOLE_FS } from "../src/render/glsl/entity-soldier";
import { preprocess } from "../src/render/glsl-preprocess";
import { ProgramBuilds } from "../src/render/program-builds";
import { D3D11_RENDERER, rendererPrograms } from "./null-renderer";

describe("the model atlas's custom parts live in their own programs (load performance)", () => {
  test("a model with a custom part is drawn by the custom programs, every other model by the lean ones", () => {
    for (const [i, m] of MODELS.all.entries()) {
      const custom = m.parts.some((p) => p.shape === "custom");
      expect(hasCustomPart(i + 1)).toBe(custom);
      expect(soldierShader(i + 1)).toBe(custom ? "soldier-custom" : "soldier");
      expect(modelShader(i + 1)).toBe(custom ? "model-custom" : "model");
    }
    expect(hasCustomPart(0)).toBe(false);
    expect(modelShader(modelRow("legacy-carbine"))).toBe("model-custom");
    // No shipped item is drawn with one: the custom programs are built only when one is first drawn.
    for (const model of Object.values(ITEM_MODELS)) expect(hasCustomPart(modelRow(model))).toBe(false);
    // … nor is a shipped model of more than a page of the atlas: its program too is built only when one is drawn.
    // The first one to ship fails here: take `model-paged` out of ON_DEMAND_ENTITY_SHADERS and COSMETIC_ENTITY_SHADERS
    // (render/glsl/entities.ts) — from then on it shows gameplay information and is built with the rest — and move it
    // in the lists of this test and of tests/render-guard.test.ts.
    expect(MODELS.all.filter((_, i) => hasPages(i + 1)).map((m) => `${m.id}: ${m.parts.length} parts, the first model of more than a page`)).toEqual([]);
    expect([...ON_DEMAND_ENTITY_SHADERS].sort()).toEqual(["model-custom", "model-paged", "soldier-custom"]);
  });

  test("only the paged program turns the atlas's pages: every other reads one page, with the loop it had before there were any", () => {
    const paged = (fs: string): boolean => fs.includes("#define MODEL_PAGES\n");
    expect([MODEL_PAGED_FS, MODEL_PAGED_SURFACE_FS].map(paged)).toEqual([true, true]);
    expect([MODEL_FS, MODEL_SURFACE_FS, MODEL_CUSTOM_FS, SOLDIER_WHOLE_FS, SOLDIER_CUSTOM_FS, ...SOLDIER_PASS_FS].map(paged).includes(true)).toBe(false);
    // The lean loop: a part's texels by its number in the model's own row, and no more parts than a page holds.
    for (const fs of [MODEL_FS, SOLDIER_WHOLE_FS]) {
      const code = preprocess(fs);
      expect(code.replace(/\s+/g, "")).toContain("intn=min(int(head.x+0.5),64);");
      expect(code.replace(/\s+/g, "")).toContain("if(((mask[i>>4]>>(i&15))&1)==0)continue;");
      expect(code).not.toContain("pend");
    }
    const turning = preprocess(MODEL_PAGED_FS).replace(/\s+/g, "");
    expect(turning).toContain("intn=int(head.x+0.5);");
    expect(turning).toContain("if(i==pend){");
    expect(turning).toContain("if(((mask[(i>>4)&3]>>(i&15))&1)==0)continue;");
  });

  test("only the custom programs hold the legacy looks' code", () => {
    for (const fs of [SOLDIER_FS, MODEL_FS]) {
      expect(fs).not.toContain("#define MODEL_CUSTOM_PARTS");
      expect(fs).not.toContain("void drawCarbine(");
    }
    for (const fs of [SOLDIER_CUSTOM_FS, MODEL_CUSTOM_FS]) {
      expect(fs).toContain("#define MODEL_CUSTOM_PARTS");
      expect(fs).toContain("void customPart(");
    }
  });

  test("where FXC compiles, a legacy look costs one pass: the one that draws what is carried, and a model's surface", () => {
    // The custom looks are lit by the bodies' lighting pass, after passes of their own.
    expect(ENTITY_SHADERS["soldier-custom"]).toBe(BODY_LIGHT_FS);
    expect(ENTITY_SHADERS["model-custom"]).toBe(BODY_LIGHT_FS);
    expect(ENTITY_PRE_PASSES["soldier-custom"]).toEqual(SOLDIER_CUSTOM_PASS_FS);
    expect(ENTITY_PRE_PASSES["model-custom"]).toEqual([MODEL_CUSTOM_SURFACE_FS]);
    // Only the pass that draws what is carried differs from the soldier's own, and only it holds the custom parts.
    SOLDIER_CUSTOM_PASS_FS.forEach((fs, k) => {
      expect(fs === SOLDIER_PASS_FS[k]).toBe(k !== SOLDIER_CARRY_PASS);
      expect(fs.includes("#define MODEL_CUSTOM_PARTS")).toBe(k === SOLDIER_CARRY_PASS);
    });
    expect(SOLDIER_PASS_FS[SOLDIER_CARRY_PASS]).toContain("drawCarried(s, kind,");
    expect(MODEL_CUSTOM_SURFACE_FS).toContain("#define MODEL_CUSTOM_PARTS");
    expect(MODEL_SURFACE_FS).not.toContain("#define MODEL_CUSTOM_PARTS");
    // The renderer builds that pass alone for them (the others are the soldier's, built once), and no whole body.
    const specs = rendererPrograms(D3D11_RENDERER);
    const labels = specs.map((s) => s.label);
    expect(labels.filter((l) => l.startsWith("entity:") && l.includes("custom")).sort()).toEqual(["entity:model-custom#0", "entity:soldier-custom#1"]);
    expect(specs.find((s) => s.label === "entity:soldier-custom#1")?.fs).toBe(resolveSkinPalette(SOLDIER_CUSTOM_PASS_FS[SOLDIER_CARRY_PASS]!));
    expect(specs.find((s) => s.label === "entity:model-custom#0")?.fs).toBe(MODEL_CUSTOM_SURFACE_FS);
    const resolvedSoldierPasses = SOLDIER_PASS_FS.map((fs) => resolveSkinPalette(fs));
    expect(specs.filter((s) => resolvedSoldierPasses.includes(s.fs)).map((s) => s.label)).toEqual(["entity:soldier#0", "entity:soldier#1", "entity:soldier#2"]);
    // (Cosmetic and on demand: the game goes on without them, and they are built only when one is drawn.)
    for (const s of specs.filter((x) => x.label.includes("custom"))) expect(s.required).toBe(false);
    // Every other backend draws each with one program, as before.
    expect(UNIFIED_ENTITY_SHADERS["soldier-custom"]).toBe(SOLDIER_CUSTOM_FS);
    expect(UNIFIED_ENTITY_SHADERS["model-custom"]).toBe(MODEL_CUSTOM_FS);
    const whole = new Map(rendererPrograms("ANGLE (NVIDIA, Vulkan 1.3.277 (NVIDIA NVIDIA GeForce RTX 3070 Laptop GPU (0x000024DD)), NVIDIA-560.94.0.0)").map((s) => [s.label, s.fs]));
    expect(whole.get("entity:soldier-custom")).toBe(resolveSkinPalette(SOLDIER_CUSTOM_FS));
    expect(whole.get("entity:model-custom")).toBe(MODEL_CUSTOM_FS);
  });

  test("an on-demand build is never pre-warmed, only built when asked for", () => {
    const started: string[] = [];
    const builds = new ProgramBuilds<string>(
      { start: (s) => (started.push(s.label), s.label), isComplete: () => true, finalize: () => {} },
      { parallel: true, maxInFlight: 4, maxPrewarm: 4, finalizePerPump: 4 },
    );
    const lean = builds.add({ label: "lean", vs: "", fs: "" });
    const custom = builds.add({ label: "custom", vs: "", fs: "" }, () => {}, false);
    builds.markBooted();
    builds.prewarmAll();
    for (let i = 0; i < 4; i++) builds.pump();
    expect(lean.ready).toBe(true);
    expect(custom.ready).toBe(false);
    expect(started).toEqual(["lean"]);
    expect(custom.get()).toBeNull();
    for (let i = 0; i < 4; i++) builds.pump();
    expect(custom.ready).toBe(true);
  });
});
