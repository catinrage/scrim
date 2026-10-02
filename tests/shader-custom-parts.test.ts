import { describe, expect, test } from "bun:test";
import { hasCustomPart, hasPages, modelShader, soldierShader } from "../src/client/looks/model-custom";
import { ITEM_MODELS } from "../src/client/looks/model-items";
import { MODELS, modelRow } from "../src/client/looks/models";
import { ON_DEMAND_ENTITY_SHADERS } from "../src/render/glsl/entities";
import { MODEL_CUSTOM_FS, MODEL_FS, MODEL_PAGED_FS, MODEL_PAGED_SURFACE_FS, MODEL_SURFACE_FS } from "../src/render/glsl/entity-model";
import { SOLDIER_CUSTOM_FS, SOLDIER_FS, SOLDIER_PASS_FS, SOLDIER_WHOLE_FS } from "../src/render/glsl/entity-soldier";
import { ProgramBuilds } from "../src/render/program-builds";
import { preprocess } from "../tools/glsl-cost";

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
    for (const [i] of MODELS.all.entries()) expect(hasPages(i + 1)).toBe(false);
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
