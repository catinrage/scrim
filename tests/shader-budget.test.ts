/**
 * The shader budget (load performance): every shader of every program the renderer builds, estimated for FXC —
 * ANGLE's D3D compiler, which Chrome on Windows runs on the CPU for each program, in a time that grows nearly with the
 * square of the program's size with every call inlined, and faster still for code in loops (tools/glsl-cost.ts) —
 * stays within its budget. A shader over it fails here by name: split it (a pass of its own, a part of its own) or
 * call its heavy functions from one place, as the soldier, the model and the scene do (docs in their files).
 */
import { describe, expect, test } from "bun:test";
import { Renderer } from "../src/render/renderer";
import { fxcSeconds, glslCost, preprocess } from "../tools/glsl-cost";

/**
 * The seconds FXC may take over any shader (fxcSeconds, on the machine it was fitted on): the largest healthy ones'
 * today (~3.9 s: the dummy, a streetlight, the gun in hand) and some room.
 */
const BUDGET_S = 4.5;

/** The known heavy shaders, each with its own budget (today's estimate and some room), and why they may be. */
const NAMED_BUDGETS_S: Readonly<Record<string, number>> = {
  // The scene's parts with the weather's code: drawn only while the weather shows or a light crosses smoke, and
  // built in the background after the first frame (their clear copies are the first frame's).
  "scene-ground": 7,
  "scene-paved": 9,
  "scene-masonry": 7.5,
  "scene-works": 9,
  // The street props' copies with the weather's code: the same.
  "entity:lamp": 6,
  "entity:prop": 6,
  // The legacy looks' programs, the whole body in one: built only when one is drawn, which no shipped item is.
  "entity:soldier-custom": 52,
  "entity:soldier-custom:clear": 44,
  "entity:model-custom": 18,
  "entity:model-custom:clear": 13,
};

/** GL constants read as 1, a framebuffer is always complete, every other method a no-op returning an empty object. */
const SPECIAL: Record<string, () => unknown> = { checkFramebufferStatus: () => 1, getParameter: () => 16 };
const NULL_GL = new Proxy({}, { get: (_t, k) => (typeof k === "string" && /^[A-Z_0-9]+$/.test(k) ? 1 : typeof k === "string" && k in SPECIAL ? SPECIAL[k] : () => ({})) });

/** Every program the renderer registers (its own and its hooks'), from a renderer made over a GL that does nothing. */
function programs(): { label: string; vs: string; fs: string }[] {
  const g = globalThis as Record<string, unknown>;
  const stub = !("window" in g);
  if (stub) g.window = { devicePixelRatio: 1, addEventListener() {} };
  try {
    const canvas = { getContext: () => NULL_GL, clientWidth: 1280, clientHeight: 720 } as unknown as HTMLCanvasElement;
    return new Renderer(canvas, {}).programSpecs();
  } finally {
    if (stub) delete g.window;
  }
}

describe("the shader budget (FXC, ANGLE's D3D compiler)", () => {
  const specs = programs();

  test("every program the renderer builds is measured, and every named budget is one of them", () => {
    expect(specs.length).toBeGreaterThan(50);
    const labels = new Set(specs.map((s) => s.label));
    for (const label of ["composite", "scene-ground:clear", "entity:body-light", "entity:soldier#0", "entity:model#0", "litParticles:clear", "occlusion"]) {
      expect(labels.has(label)).toBe(true);
    }
    for (const label of Object.keys(NAMED_BUDGETS_S)) expect(labels.has(label)).toBe(true);
  });

  test("every shader stays within its budget", () => {
    const over: string[] = [];
    for (const { label, vs, fs } of specs) {
      const budget = NAMED_BUDGETS_S[label] ?? BUDGET_S;
      for (const [stage, src] of [["vertex", vs], ["fragment", fs]] as const) {
        const s = fxcSeconds(glslCost(src));
        if (s > budget) over.push(`${label} (${stage}): ~${s.toFixed(1)} s for FXC, over its ${budget} s`);
      }
    }
    expect(over).toEqual([]);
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
