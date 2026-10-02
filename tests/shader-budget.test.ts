/**
 * The shader budget (load performance): every shader of every program the renderer builds, estimated for FXC —
 * ANGLE's D3D compiler, which Chrome on Windows runs on the CPU for each program, in a time that grows nearly with the
 * square of the program's size with every call inlined, and faster still for code in loops (tools/glsl-cost.ts) —
 * stays within its budget (tools/shader-budgets.ts). A shader over it fails here by name, and the failure says what
 * to do instead of raising its budget (OVER_BUDGET): `bun tools/shader-cost.ts <label>` shows where its cost is.
 */
import { describe, expect, test } from "bun:test";
import { fxcSeconds, glslCost, preprocess } from "../tools/glsl-cost";
import { functionModules, glslProfile, withoutFunctions } from "../tools/glsl-profile";
import { budgetFor, NAMED_BUDGETS_S, OVER_BUDGET } from "../tools/shader-budgets";
import { D3D11_RENDERER, rendererPrograms } from "./null-renderer";

describe("the shader budget (FXC, ANGLE's D3D compiler)", () => {
  // The program set a renderer builds where FXC compiles (render/backend.ts): the others' size does not matter.
  const specs = rendererPrograms(D3D11_RENDERER);

  test("every program the renderer builds on FXC's backend is measured, and every named budget is one of them", () => {
    expect(specs.length).toBeGreaterThan(50);
    const labels = new Set(specs.map((s) => s.label));
    for (const label of ["composite", "scene-trace", "scene-ground:clear", "entity:body-light", "entity:soldier#0", "entity:model#0", "litParticles:clear", "occlusion"]) {
      expect(labels.has(label)).toBe(true);
    }
    for (const label of Object.keys(NAMED_BUDGETS_S)) expect(labels.has(label)).toBe(true);
  });

  test("every shader stays within its budget", () => {
    const over: string[] = [];
    for (const { label, vs, fs } of specs) {
      const budget = budgetFor(label);
      for (const [stage, src] of [["vertex", vs], ["fragment", fs]] as const) {
        const s = fxcSeconds(glslCost(src));
        if (s > budget) over.push(`${label} (${stage}): ~${s.toFixed(1)} s for FXC, over its ${budget} s`);
      }
    }
    // (The advice is the failure's last line: what to do instead of asking for a higher limit.)
    expect(over.length > 0 ? [...over, OVER_BUDGET] : []).toEqual([]);
  });

  test("the advice for a shader over its budget names the tool, the variants and the split, never a higher limit", () => {
    for (const word of ["tools/shader-cost.ts", "variant", "a part or a pass", "docs/ARCHITECTURE.md"]) expect(OVER_BUDGET).toContain(word);
    expect(OVER_BUDGET).toContain("not raised");
  });
});

describe("the cost of a shader for FXC (tools/glsl-cost.ts)", () => {
  test("the preprocessor keeps what the defines leave, expanding macros", () => {
    const src = [
      "#version 300 es",
      "#define PART 2",
      "#define HAS(k) (PART == (k))",
      "#if HAS(1)",
      "float one;",
      "#elif HAS(2) && defined(PART)",
      "float two;",
      "#else",
      "float other;",
      "#endif",
      "#ifndef PART",
      "float none;",
      "#endif",
      "float x = PART; // a comment",
    ].join("\n");
    const out = preprocess(src).replace(/\s+/g, " ").trim();
    expect(out).toBe("float two; float x = 2 ;");
  });

  test("a function costs a copy at every call, and code in a loop costs more", () => {
    const f = "float f(float x) { return x * 2.0 + 1.0; }\n";
    const once = glslCost(`${f}void main() { float a = f(1.0); }`);
    const twice = glslCost(`${f}void main() { float a = f(1.0); float b = f(2.0); }`);
    // main's statement (8 tokens) and a copy of f's body (7) per call.
    expect(once.inlined).toBe(15);
    expect(twice.inlined).toBe(30);
    const flat = glslCost(`${f}void main() { float a = 0.0; a += f(a); }`);
    const looped = glslCost(`${f}void main() { float a = 0.0; for (int i = 0; i < 4; i++) { a += f(a); } }`);
    expect([flat.maxLoopDepth, looped.maxLoopDepth]).toEqual([0, 1]);
    expect(flat.weighted).toBe(flat.inlined);
    // Inside the loop (its block, the statement and f's copy: 15 tokens) every token weighs double.
    expect(looped.weighted - looped.inlined).toBe(15);
    expect(fxcSeconds(looped)).toBeGreaterThan(fxcSeconds(flat));
  });
});

describe("where a shader's cost is (tools/glsl-profile.ts)", () => {
  const src = [
    "float h(float x) { return x * 3.0; }",
    "float f(float x) { return h(x) + h(x + 1.0); }",
    "void main() { float a = f(1.0); for (int i = 0; i < 4; i++) { a += h(a); } }",
  ].join("\n");

  test("a function's copies, their loop weight, its own code and what the program loses without it add up to the program", () => {
    const p = glslProfile(src);
    expect(p.weighted).toBe(glslCost(src).weighted);
    expect(p.functions.reduce((sum, f) => sum + f.exclusive, 0)).toBe(p.weighted);
    const h = p.functions.find((f) => f.name === "h")!;
    // Two copies through f, one in main's loop (which weighs double).
    expect([h.sites, h.weight]).toEqual([3, 4]);
    expect(h.exclusive).toBe(h.own * 4);
    const f = p.functions.find((x) => x.name === "f")!;
    expect(f.inclusive).toBe(f.own + 2 * h.own);
    expect(p.functions.find((x) => x.name === "main")!.inclusive).toBe(p.weighted);
  });

  test("the weight by group: a function with no group of its own counts for its caller", () => {
    const p = glslProfile(src, (name) => (name === "f" ? "feature.ts" : undefined));
    const h = p.functions.find((x) => x.name === "h")!;
    const f = p.functions.find((x) => x.name === "f")!;
    const by = new Map(p.groups.map((g) => [g.group, g.weighted]));
    expect(by.get("feature.ts")).toBe(f.own + 2 * h.own);
    expect(by.get("(main)")).toBe(p.weighted - f.own - 2 * h.own);
    expect(functionModules(new Map([["a.ts", "export const A = `\nfloat f(float x) {\n  if (x > 0.0) {\n    return x;\n  }\n}\n`;"]])).get("f")).toBe("a.ts");
  });

  test("a program without a function's code costs what is left", () => {
    const lean = glslCost(withoutFunctions(src, ["f"]));
    const p = glslProfile(src);
    expect(lean.weighted).toBe(p.weighted - p.functions.find((x) => x.name === "f")!.inclusive);
    // (A call in an `if` head is not taken for the definition.)
    expect(withoutFunctions("float g(float x) { return x; }\nvoid main() { if (g(1.0) > 0.0) { discard; } }", ["g"])).toContain("{ discard; }");
  });
});
