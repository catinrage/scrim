/**
 * No shader indexes one vector type by a variable both on a uniform and on a local (the user's lights through walls,
 * on Windows only). ANGLE's D3D11 backend — Chrome on Windows — emulates a vector component read or written through a
 * variable index with a helper function per vector type; when one shader does it to a uniform's vector and to a
 * local one, the HLSL it hands FXC defines that helper twice (`dyn_index_vec4_float4_int`), FXC rejects the pixel
 * shader ("Error compiling dynamic pixel executable" at the first draw) and the program never draws. The occlusion
 * pass did (the smoke flood's `uSmokeFloodB[…][l.y & 3]` beside the smoke rows' `outT[slot] = acc`): its rows kept
 * their cleared "nothing in the way", so every light shone through every wall and the fog of war hid nothing.
 *
 * On one side, select the lane instead: `mix(v, vec4(x), equal(ivec4(k), ivec4(0, 1, 2, 3)))` to write, a dot with
 * `vec4(equal(ivec4(k), ivec4(0, 1, 2, 3)))` to read.
 */
import { describe, expect, test } from "bun:test";
import { Renderer } from "../src/render/renderer";
import { preprocess } from "../tools/glsl-cost";

interface Decl {
  type: string;
  array: boolean;
}

/** A vector component read or written through a variable index: the vector's type, on a uniform or a local. */
export interface DynamicIndex {
  type: string;
  uniform: boolean;
  at: string;
}

const VECTOR = /^[biu]?vec[234]$/;
const DECL = /\b((?:[biu]?vec[234])|float|int|uint|bool|mat[234])\s+([A-Za-z_]\w*)\s*(\[)?/g;
const LITERAL = /^\s*\d+[uU]?\s*$/;

function declare(text: string, into: Map<string, Decl>): void {
  for (const m of text.matchAll(DECL)) into.set(m[2]!, { type: m[1]!, array: m[3] === "[" });
}

/** Each top-level function's parameters and body. */
function functions(code: string): { head: string; body: string }[] {
  const out: { head: string; body: string }[] = [];
  let depth = 0;
  let start = -1;
  let head = "";
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === "{") {
      if (depth === 0) {
        start = i;
        const before = code.slice(Math.max(0, code.lastIndexOf(";", i) + 1, code.lastIndexOf("}", i) + 1), i);
        head = before.includes("(") ? before.slice(before.indexOf("(")) : "";
      }
      depth++;
    } else if (c === "}") {
      depth--;
      if (depth === 0 && head) out.push({ head, body: code.slice(start, i + 1) });
    }
  }
  return out;
}

/** Every vector component indexed by a variable in the shader `src` (after the preprocessor). */
export function dynamicVectorIndexing(src: string): DynamicIndex[] {
  const code = preprocess(src);
  const uniforms = new Map<string, Decl>();
  for (const block of code.matchAll(/\buniform\s+\w+\s*\{([^}]*)\}/g)) declare(block[1]!, uniforms);
  for (const u of code.matchAll(/\buniform\s+(?:(?:highp|mediump|lowp)\s+)?(\w+)\s+(\w+)\s*(\[)?/g)) uniforms.set(u[2]!, { type: u[1]!, array: u[3] === "[" });
  const out: DynamicIndex[] = [];
  for (const f of functions(code)) {
    const locals = new Map<string, Decl>();
    declare(f.head, locals);
    declare(f.body, locals);
    for (const m of f.body.matchAll(/(?<![.\w])([A-Za-z_]\w*)((?:\s*\[[^[\]]*\])+)/g)) {
      const name = m[1]!;
      const local = locals.get(name);
      const decl = local ?? uniforms.get(name);
      if (!decl || !VECTOR.test(decl.type)) continue;
      const groups = [...m[2]!.matchAll(/\[([^[\]]*)\]/g)].map((g) => g[1]!);
      const index = decl.array ? groups[1] : groups[0];
      if (index === undefined || LITERAL.test(index)) continue;
      out.push({ type: decl.type, uniform: !local, at: m[0].replace(/\s+/g, " ") });
    }
  }
  return out;
}

/** The vector types a shader indexes by a variable both on a uniform and on a local. */
export function clashes(src: string): string[] {
  const sites = dynamicVectorIndexing(src);
  const types = new Set(sites.map((s) => s.type));
  return [...types].filter((t) => sites.some((s) => s.type === t && s.uniform) && sites.some((s) => s.type === t && !s.uniform));
}

/** GL constants read as 1, a framebuffer is always complete, every other method a no-op (tests/shader-budget.test.ts). */
const SPECIAL: Record<string, () => unknown> = { checkFramebufferStatus: () => 1, getParameter: () => 16 };
const NULL_GL = new Proxy({}, { get: (_t, k) => (typeof k === "string" && /^[A-Z_0-9]+$/.test(k) ? 1 : typeof k === "string" && k in SPECIAL ? SPECIAL[k] : () => ({})) });

function programs(): { label: string; vs: string; fs: string }[] {
  const g = globalThis as Record<string, unknown>;
  const stub = g.window === undefined;
  if (stub) g.window = { devicePixelRatio: 1, addEventListener() {} };
  try {
    const canvas = { getContext: () => NULL_GL, clientWidth: 1280, clientHeight: 720 } as unknown as HTMLCanvasElement;
    return new Renderer(canvas, {}).programSpecs();
  } finally {
    if (stub) delete g.window;
  }
}

const HEADER = "#version 300 es\nprecision highp float;\nlayout(std140) uniform Frame { vec4 uA[4]; vec4 uB; };\nout vec4 o;\n";

describe("vectors indexed by a variable (ANGLE's D3D11 backend, FXC)", () => {
  test("the check finds both kinds, and a clash of the two", () => {
    const both = `${HEADER}void main() { int k = int(uB.x); vec4 t = vec4(0.0); t[k] = uA[k][k & 3]; o = t; }`;
    expect(dynamicVectorIndexing(both).map((s) => [s.type, s.uniform])).toEqual([
      ["vec4", false],
      ["vec4", true],
    ]);
    expect(clashes(both)).toEqual(["vec4"]);
    // A lane select on one side, constant indices, arrays of vectors indexed whole: no clash.
    const select = `${HEADER}void main() { int k = int(uB.x); vec4 t = vec4(0.0); t = mix(t, vec4(uA[k][k & 3]), equal(ivec4(k), ivec4(0, 1, 2, 3))); o = t + uA[k] + vec4(t[2]); }`;
    expect(clashes(select)).toEqual([]);
  });

  test("no program's shader indexes one vector type by a variable both on a uniform and on a local", () => {
    const specs = programs();
    expect(specs.length).toBeGreaterThan(50);
    const found: string[] = [];
    for (const { label, vs, fs } of specs) {
      for (const [stage, src] of [["vs", vs], ["fs", fs]] as const) for (const t of clashes(src)) found.push(`${label}:${stage} ${t}`);
    }
    expect(found).toEqual([]);
    // The occlusion pass still reads the flood's rows by a variable lane (the uniform side): the check sees it.
    const occlusion = specs.find((s) => s.label === "occlusion")!;
    expect(dynamicVectorIndexing(occlusion.fs).some((s) => s.type === "vec4" && s.uniform)).toBe(true);
  });
});
