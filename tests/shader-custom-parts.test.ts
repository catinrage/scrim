import { describe, expect, test } from "bun:test";
import { hasCustomPart, modelShader, soldierShader } from "../src/client/looks/model-custom";
import { ITEM_MODELS } from "../src/client/looks/model-items";
import { MODELS, modelRow } from "../src/client/looks/models";
import { ON_DEMAND_ENTITY_SHADERS } from "../src/render/glsl/entities";
import { MODEL_CUSTOM_FS, MODEL_FS } from "../src/render/glsl/entity-model";
import { SOLDIER_CUSTOM_FS, SOLDIER_FS } from "../src/render/glsl/entity-soldier";
import { ProgramBuilds } from "../src/render/program-builds";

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
    expect([...ON_DEMAND_ENTITY_SHADERS].sort()).toEqual(["model-custom", "soldier-custom"]);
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
