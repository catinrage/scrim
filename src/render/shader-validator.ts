/**
 * Tier 4 static GLSL fragment shader validator and locked wrapper for custom post-processing shaders.
 *
 * Modders author a fragment body defining `vec4 scrimPost(vec2 uv, vec4 color)` (typically in `shaders/*.frag`).
 * Before any GPU compilation, this validator strictly enforces:
 * - Size limit (<= 24576 bytes), no null bytes, no unterminated comments
 * - No `#version`, `#extension`, `#pragma`, `#include`, `#if*`, `##` token pasting, or non-numeric `#define`
 * - No `while`, `do`, `goto`, `uniform`, `layout`, `gl_FragDepth`, or custom `main()`
 * - Strictly bounded constant integer `for` loops (`<= 32` iterations, max nesting depth `<= 2`, loop var immutable)
 * - No `discard` inside loops, no recursion among helper functions
 * - Total texture fetch budget `<= 16` (including unrolled loop counts and helper function calls)
 */
export const MAX_CUSTOM_SHADER_BYTES = 24 * 1024;
export const MAX_CUSTOM_LOOP_ITERATIONS = 32;
export const MAX_CUSTOM_LOOP_DEPTH = 2;
export const MAX_CUSTOM_TEXTURE_FETCHES = 16;
export const MAX_CUSTOM_UNIFORM_SLOTS = 16;

export type ShaderValidationResult =
  | {
      readonly ok: true;
      /** Full wrapped `#version 300 es` fragment shader ready for WebGL2 compilation. */
      readonly wrappedSource: string;
      /** Optional `// @uniform <name> <slot>` mappings extracted from the shader. */
      readonly uniformSlots: ReadonlyMap<string, number>;
      /** Worst-case unrolled texture fetch count verified <= 16. */
      readonly textureFetches: number;
      /** Maximum loop nesting depth verified <= 2. */
      readonly maxLoopDepth: number;
    }
  | {
      readonly ok: false;
      readonly error: string;
    };

const FORBIDDEN_KEYWORDS = new Set([
  "while",
  "do",
  "goto",
  "uniform",
  "layout",
  "buffer",
  "shared",
  "subroutine",
  "asm",
  "typedef",
  "union",
  "extern",
  "volatile",
  "invariant",
  "centroid",
  "attribute",
  "varying",
]);

const FORBIDDEN_IDENTIFIERS = new Set([
  "gl_FragDepth",
  "gl_FragColor",
  "gl_FragData",
  "gl_MaxTextureImageUnits",
  "gl_SampleID",
  "gl_SamplePosition",
  "gl_SampleMask",
  "gl_PrimitiveID",
  "gl_Layer",
  "gl_ViewportIndex",
]);

const RESERVED_UNIFORM_NAMES = new Set([
  "uScene",
  "uBloom",
  "uTime",
  "uRes",
  "uCustom",
  "vUv",
  "outColor",
  "sampleScene",
  "sampleBloom",
  "scrimPost",
  "main",
]);

const TEXTURE_FUNCTIONS = new Set([
  "sampleScene",
  "sampleBloom",
  "texture",
  "textureLod",
  "textureOffset",
  "textureProj",
  "textureGrad",
  "texelFetch",
  "texture2D",
  "textureProjLod",
  "textureProjOffset",
  "textureLodOffset",
  "textureGradOffset",
  "texelFetchOffset",
]);

const GLSL_TYPES = new Set([
  "void", "bool", "int", "uint", "float",
  "vec2", "vec3", "vec4",
  "ivec2", "ivec3", "ivec4",
  "uvec2", "uvec3", "uvec4",
  "bvec2", "bvec3", "bvec4",
  "mat2", "mat3", "mat4",
]);

type TokKind = "ident" | "num" | "op";
interface Tok {
  readonly kind: TokKind;
  readonly text: string;
}

const enc = new TextEncoder();

function fail(error: string): ShaderValidationResult {
  return { ok: false, error };
}

/** Extract `// @uniform <name> <slot>` declarations before comments are stripped. */
function extractUniformMeta(source: string): { readonly ok: true; readonly slots: Map<string, number> } | { readonly ok: false; readonly error: string } {
  const slots = new Map<string, number>();
  for (const line of source.split(/\r?\n/)) {
    const m = /^\s*\/\/\s*@uniform\s+([A-Za-z_][A-Za-z0-9_]{0,31})\s+(\d+)\s*$/.exec(line);
    if (!m) continue;
    const name = m[1]!;
    const slot = Number(m[2]!);
    if (!Number.isInteger(slot) || slot < 0 || slot >= MAX_CUSTOM_UNIFORM_SLOTS) {
      return { ok: false, error: `@uniform "${name}" slot must be 0..${MAX_CUSTOM_UNIFORM_SLOTS - 1}` };
    }
    if (RESERVED_UNIFORM_NAMES.has(name) || FORBIDDEN_KEYWORDS.has(name) || FORBIDDEN_IDENTIFIERS.has(name) || GLSL_TYPES.has(name)) {
      return { ok: false, error: `@uniform name "${name}" is reserved` };
    }
    if (slots.size >= MAX_CUSTOM_UNIFORM_SLOTS && !slots.has(name)) {
      return { ok: false, error: `At most ${MAX_CUSTOM_UNIFORM_SLOTS} @uniform declarations are allowed` };
    }
    slots.set(name, slot);
  }
  return { ok: true, slots };
}

/** Strip line and block comments, preserving newlines; rejects unterminated block comments. */
function stripComments(src: string): string | null {
  let out = "";
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i]!;
    const next = src[i + 1];
    if (c === "/" && next === "/") {
      i += 2;
      while (i < n && src[i] !== "\n") i++;
    } else if (c === "/" && next === "*") {
      i += 2;
      let closed = false;
      while (i < n) {
        if (src[i] === "*" && src[i + 1] === "/") {
          i += 2;
          closed = true;
          break;
        }
        if (src[i] === "\n") out += "\n";
        i++;
      }
      if (!closed) return null;
      out += " ";
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/** Validate preprocessor lines: reject all directives except simple numeric `#define NAME NUMBER`, reject `##` and line continuations. */
function checkPreprocessor(cleaned: string): string | null {
  if (cleaned.includes("##")) return "Preprocessor token pasting (##) is forbidden";
  if (/\\\r?\n/.test(cleaned)) return "Backslash line continuations are forbidden";
  const lines = cleaned.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("#")) continue;
    const directive = /^#\s*([a-zA-Z_]\w*)/.exec(trimmed)?.[1] ?? "";
    if (directive === "define") {
      // Only allow simple numeric constant macros: `#define NAME 3.14` (no macro arguments or token smuggling).
      if (!/^#\s*define\s+[A-Za-z_][A-Za-z0-9_]*\s+[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?[uUfF]?\s*$/.test(trimmed)) {
        return "Only simple numeric #define constants are allowed";
      }
      continue;
    }
    return `Preprocessor directive "#${directive || trimmed.slice(1)}" is forbidden`;
  }
  return null;
}

/** Remove validated `#define` lines before tokenizing GLSL statements (keeps numeric constants safe). */
function stripAllowedDefines(cleaned: string): string {
  return cleaned
    .split(/\r?\n/)
    .map((line) => (line.trim().startsWith("#") ? "" : line))
    .join("\n");
}

function tokenize(src: string): Tok[] | null {
  const tokens: Tok[] = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i]!;
    if (ch <= " ") {
      i++;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_]/.test(src[j]!)) j++;
      tokens.push({ kind: "ident", text: src.slice(i, j) });
      i = j;
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === "." && i + 1 < n && /[0-9]/.test(src[i + 1]!))) {
      let j = i + 1;
      while (j < n && /[0-9a-fA-FxX._eE+-]/.test(src[j]!)) {
        if ((src[j] === "+" || src[j] === "-") && src[j - 1] !== "e" && src[j - 1] !== "E") break;
        j++;
      }
      tokens.push({ kind: "num", text: src.slice(i, j) });
      i = j;
      continue;
    }
    // Two-character operators
    const two = src.slice(i, i + 2);
    if (["++", "--", "<=", ">=", "==", "!=", "+=", "-=", "*=", "/=", "&&", "||", "<<", ">>"].includes(two)) {
      tokens.push({ kind: "op", text: two });
      i += 2;
      continue;
    }
    if (ch === "#" || ch === "$" || ch === "@" || ch === "`" || ch === "\\") return null;
    tokens.push({ kind: "op", text: ch });
    i++;
  }
  return tokens;
}

function parseIntLiteral(tokens: readonly Tok[], idx: number): { value: number; next: number } | null {
  let sign = 1;
  let i = idx;
  if (tokens[i]?.kind === "op" && (tokens[i]!.text === "-" || tokens[i]!.text === "+")) {
    sign = tokens[i]!.text === "-" ? -1 : 1;
    i++;
  }
  const t = tokens[i];
  if (!t || t.kind !== "num" || !/^\d+$/.test(t.text)) return null;
  const v = sign * Number(t.text);
  if (!Number.isSafeInteger(v)) return null;
  return { value: v, next: i + 1 };
}

/**
 * Strictly parse `for (int v = A; v < B; v++)` or `for (int v = A; v <= B; v++)` (with `++v` or `v += 1`).
 * Rejects floating-point counters, non-constant bounds, unbounded loops, or > MAX_CUSTOM_LOOP_ITERATIONS.
 */
function parseSafeForHeader(tokens: readonly Tok[], forIdx: number): { loopVar: string; iterations: number; bodyStart: number } | { error: string } {
  let i = forIdx + 1;
  if (tokens[i]?.text !== "(") return { error: "Malformed for loop: expected '('" };
  i++;
  if (tokens[i]?.kind !== "ident" || tokens[i]!.text !== "int") {
    return { error: "for loop must declare an integer counter: for (int i = 0; i < N; i++)" };
  }
  i++;
  const varTok = tokens[i];
  if (!varTok || varTok.kind !== "ident") return { error: "for loop missing counter variable" };
  const loopVar = varTok.text;
  i++;
  if (tokens[i]?.text !== "=") return { error: "for loop counter must initialize to a constant integer" };
  i++;
  const start = parseIntLiteral(tokens, i);
  if (!start) return { error: "for loop start bound must be a compile-time integer constant" };
  i = start.next;
  if (tokens[i]?.text !== ";") return { error: "for loop missing ';' after initializer" };
  i++;

  if (tokens[i]?.kind !== "ident" || tokens[i]!.text !== loopVar) {
    return { error: `for loop condition must test "${loopVar}" directly` };
  }
  i++;
  const cmp = tokens[i]?.text;
  if (cmp !== "<" && cmp !== "<=") {
    return { error: "for loop condition must use '<' or '<=' with a compile-time integer constant" };
  }
  i++;
  const end = parseIntLiteral(tokens, i);
  if (!end) return { error: "for loop upper bound must be a compile-time integer constant" };
  i = end.next;
  if (tokens[i]?.text !== ";") return { error: "for loop missing ';' after condition" };
  i++;

  // Step must be `i++`, `++i`, or `i += 1`.
  const s0 = tokens[i];
  const s1 = tokens[i + 1];
  const s2 = tokens[i + 2];
  if (s0?.kind === "ident" && s0.text === loopVar && s1?.text === "++") {
    i += 2;
  } else if (s0?.text === "++" && s1?.kind === "ident" && s1.text === loopVar) {
    i += 2;
  } else if (s0?.kind === "ident" && s0.text === loopVar && s1?.text === "+=" && s2?.kind === "num" && s2.text === "1") {
    i += 3;
  } else {
    return { error: `for loop step must increment "${loopVar}" by 1 (i++, ++i, or i += 1)` };
  }

  if (tokens[i]?.text !== ")") return { error: "Malformed for loop: expected ')'" };
  const iterations = cmp === "<" ? end.value - start.value : end.value - start.value + 1;
  if (iterations < 1) return { error: "for loop must execute at least 1 iteration" };
  if (iterations > MAX_CUSTOM_LOOP_ITERATIONS) {
    return { error: `for loop iterations (${iterations}) exceed limit of ${MAX_CUSTOM_LOOP_ITERATIONS}` };
  }
  return { loopVar, iterations, bodyStart: i + 1 };
}

interface LoopFrame {
  readonly loopVar: string;
  readonly iterations: number;
  readonly braced: boolean;
  readonly braceDepth: number;
}

interface FnInfo {
  readonly name: string;
  directTaps: number;
  readonly calls: Map<string, number>;
}

/** Check if token at `idx` mutates identifier `name`. */
function mutatesVar(tokens: readonly Tok[], idx: number, name: string): boolean {
  const cur = tokens[idx];
  if (!cur) return false;
  if (cur.kind === "ident" && cur.text === name) {
    const next = tokens[idx + 1]?.text;
    const prev = tokens[idx - 1]?.text;
    if (next === "=" || next === "+=" || next === "-=" || next === "*=" || next === "/=" || next === "++" || next === "--") return true;
    if (prev === "++" || prev === "--") return true;
  }
  return false;
}

/** Build the locked `#version 300 es` wrapper around the validated modder body. */
function wrapShader(body: string, uniformSlots: ReadonlyMap<string, number>): string {
  const slotAliases: string[] = [];
  for (let i = 0; i < MAX_CUSTOM_UNIFORM_SLOTS; i++) slotAliases.push(`#define uCustom${i} uCustom[${i}]`);
  for (const [name, slot] of uniformSlots) slotAliases.push(`#define ${name} uCustom[${slot}]`);
  return `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform float uTime;
uniform vec2 uRes;
uniform vec4 uCustom[${MAX_CUSTOM_UNIFORM_SLOTS}];
${slotAliases.join("\n")}
in vec2 vUv;
out vec4 outColor;
vec4 sampleScene(vec2 uv) { return texture(uScene, clamp(uv, vec2(0.0), vec2(1.0))); }
vec4 sampleBloom(vec2 uv) { return texture(uBloom, clamp(uv, vec2(0.0), vec2(1.0))); }

${body.trim()}

void main() {
  vec4 base = sampleScene(vUv);
  vec4 res = scrimPost(vUv, base);
  outColor = vec4(clamp(res.rgb, vec3(0.0), vec3(1.0)), 1.0);
}
`;
}

/**
 * Validate a modder custom post-processing GLSL fragment body and return the wrapped `#version 300 es` shader.
 */
export function validateCustomPostShader(source: string): ShaderValidationResult {
  if (typeof source !== "string") return fail("Shader source must be a string");
  if (source.trim().length === 0) return fail("Shader source must not be empty");
  if (source.includes("\0")) return fail("Shader source must not contain null bytes");
  if (enc.encode(source).byteLength > MAX_CUSTOM_SHADER_BYTES) {
    return fail(`Shader source exceeds maximum size of ${MAX_CUSTOM_SHADER_BYTES} bytes`);
  }

  const meta = extractUniformMeta(source);
  if (!meta.ok) return fail(meta.error);

  const noComments = stripComments(source);
  if (noComments === null) return fail("Unterminated block comment");

  const ppErr = checkPreprocessor(noComments);
  if (ppErr) return fail(ppErr);

  const tokens = tokenize(stripAllowedDefines(noComments));
  if (!tokens) return fail("Shader contains forbidden characters");

  // Validate required `vec4 scrimPost(vec2 <uv>, vec4 <color>)` signature and forbid `main(...)`.
  if (!/\bvec4\s+scrimPost\s*\(\s*vec2\s+[A-Za-z_]\w*\s*,\s*vec4\s+[A-Za-z_]\w*\s*\)/.test(noComments)) {
    return fail("Shader must define entry point: vec4 scrimPost(vec2 uv, vec4 color)");
  }

  // First pass: check forbidden tokens and balanced brackets, and discover top-level user functions.
  let braceDepth = 0;
  let parenDepth = 0;
  const userFns = new Map<string, FnInfo>();

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    if (t.kind === "ident") {
      if (FORBIDDEN_KEYWORDS.has(t.text)) return fail(`Forbidden keyword "${t.text}"`);
      if (FORBIDDEN_IDENTIFIERS.has(t.text)) return fail(`Forbidden identifier "${t.text}"`);
      if (t.text === "main" && tokens[i + 1]?.text === "(") return fail('Custom "main()" is forbidden; implement "vec4 scrimPost(vec2 uv, vec4 color)"');
    } else if (t.kind === "op") {
      if (t.text === "{") braceDepth++;
      else if (t.text === "}") {
        braceDepth--;
        if (braceDepth < 0) return fail("Unbalanced '}'");
      } else if (t.text === "(") parenDepth++;
      else if (t.text === ")") {
        parenDepth--;
        if (parenDepth < 0) return fail("Unbalanced ')'");
      }
    }
    // Top-level function definition: `<type> <name> ( ... ) {`
    if (braceDepth === 0 && parenDepth === 0 && t.kind === "ident" && GLSL_TYPES.has(t.text)) {
      const nameTok = tokens[i + 1];
      if (nameTok?.kind === "ident" && tokens[i + 2]?.text === "(") {
        let p = i + 2;
        let d = 0;
        while (p < tokens.length) {
          if (tokens[p]!.text === "(") d++;
          else if (tokens[p]!.text === ")") {
            d--;
            if (d === 0) break;
          }
          p++;
        }
        if (tokens[p + 1]?.text === "{") {
          userFns.set(nameTok.text, { name: nameTok.text, directTaps: 0, calls: new Map() });
        }
      }
    }
  }
  if (braceDepth !== 0) return fail("Unbalanced '{' / '}'");
  if (parenDepth !== 0) return fail("Unbalanced '(' / ')'");
  if (!userFns.has("scrimPost")) return fail("Missing scrimPost function body");

  // Second pass: analyze loops, `discard` inside loops, loop variable immutability, and per-function calls/taps.
  braceDepth = 0;
  let maxLoopDepth = 0;
  let currentFn: FnInfo | null = null;
  let currentFnBraceDepth = 0;
  const loopStack: LoopFrame[] = [];
  let pendingForBody: { loopVar: string; iterations: number } | null = null;

  const loopMultiplier = (): number => {
    let m = 1;
    for (const f of loopStack) m *= f.iterations;
    return m;
  };

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;

    // Track entering top-level function body.
    if (braceDepth === 0 && t.kind === "ident" && GLSL_TYPES.has(t.text)) {
      const nameTok = tokens[i + 1];
      if (nameTok?.kind === "ident" && tokens[i + 2]?.text === "(" && userFns.has(nameTok.text)) {
        let p = i + 2;
        let d = 0;
        while (p < tokens.length) {
          if (tokens[p]!.text === "(") d++;
          else if (tokens[p]!.text === ")") {
            d--;
            if (d === 0) break;
          }
          p++;
        }
        if (tokens[p + 1]?.text === "{") {
          currentFn = userFns.get(nameTok.text)!;
          currentFnBraceDepth = 1;
          braceDepth = 1;
          i = p + 1;
          continue;
        }
      }
    }

    if (pendingForBody) {
      const p = pendingForBody;
      pendingForBody = null;
      if (t.text === "{") {
        braceDepth++;
        loopStack.push({ loopVar: p.loopVar, iterations: p.iterations, braced: true, braceDepth });
        if (loopStack.length > maxLoopDepth) maxLoopDepth = loopStack.length;
        if (loopStack.length > MAX_CUSTOM_LOOP_DEPTH) {
          return fail(`Nested loop depth exceeds limit of ${MAX_CUSTOM_LOOP_DEPTH}`);
        }
        continue;
      } else {
        loopStack.push({ loopVar: p.loopVar, iterations: p.iterations, braced: false, braceDepth });
        if (loopStack.length > maxLoopDepth) maxLoopDepth = loopStack.length;
        if (loopStack.length > MAX_CUSTOM_LOOP_DEPTH) {
          return fail(`Nested loop depth exceeds limit of ${MAX_CUSTOM_LOOP_DEPTH}`);
        }
      }
    }

    if (t.kind === "ident" && t.text === "for") {
      const parsed = parseSafeForHeader(tokens, i);
      if ("error" in parsed) return fail(parsed.error);
      if (loopStack.some((f) => f.loopVar === parsed.loopVar)) {
        return fail(`Nested for loop shadows outer loop variable "${parsed.loopVar}"`);
      }
      pendingForBody = { loopVar: parsed.loopVar, iterations: parsed.iterations };
      i = parsed.bodyStart - 1;
      continue;
    }

    if (t.kind === "ident" && t.text === "discard" && loopStack.length > 0) {
      return fail('"discard" is forbidden inside loops');
    }

    for (const lf of loopStack) {
      if (mutatesVar(tokens, i, lf.loopVar)) {
        return fail(`Loop counter "${lf.loopVar}" must not be modified inside the loop body`);
      }
    }

    if (t.kind === "ident" && tokens[i + 1]?.text === "(") {
      const mult = loopMultiplier();
      if (TEXTURE_FUNCTIONS.has(t.text)) {
        if (currentFn) currentFn.directTaps += mult;
      } else if (userFns.has(t.text) && currentFn) {
        currentFn.calls.set(t.text, (currentFn.calls.get(t.text) ?? 0) + mult);
      }
    }

    if (t.kind === "op") {
      if (t.text === "{") {
        braceDepth++;
      } else if (t.text === "}") {
        while (loopStack.length > 0 && loopStack[loopStack.length - 1]!.braced && loopStack[loopStack.length - 1]!.braceDepth === braceDepth) {
          loopStack.pop();
        }
        braceDepth--;
        while (loopStack.length > 0 && !loopStack[loopStack.length - 1]!.braced && loopStack[loopStack.length - 1]!.braceDepth === braceDepth) {
          loopStack.pop();
        }
        if (currentFn && braceDepth < currentFnBraceDepth) {
          currentFn = null;
          currentFnBraceDepth = 0;
        }
      } else if (t.text === ";") {
        while (loopStack.length > 0 && !loopStack[loopStack.length - 1]!.braced && loopStack[loopStack.length - 1]!.braceDepth === braceDepth) {
          loopStack.pop();
        }
      }
    }
  }

  // Compute total unrolled texture taps from `scrimPost` and reject recursion.
  const visiting = new Set<string>();
  const memoTaps = new Map<string, number>();
  let recursionError: string | null = null;

  const totalTapsOf = (name: string): number => {
    if (memoTaps.has(name)) return memoTaps.get(name)!;
    if (visiting.has(name)) {
      recursionError = `Recursive function call "${name}" is forbidden`;
      return 0;
    }
    visiting.add(name);
    const fn = userFns.get(name)!;
    let total = fn.directTaps;
    for (const [callee, mult] of fn.calls) {
      total += mult * totalTapsOf(callee);
      if (recursionError) return 0;
    }
    visiting.delete(name);
    memoTaps.set(name, total);
    return total;
  };

  for (const name of userFns.keys()) {
    totalTapsOf(name);
    if (recursionError) return fail(recursionError);
  }

  const textureFetches = memoTaps.get("scrimPost") ?? 0;
  if (textureFetches > MAX_CUSTOM_TEXTURE_FETCHES) {
    return fail(`Texture fetch count (${textureFetches}) exceeds limit of ${MAX_CUSTOM_TEXTURE_FETCHES}`);
  }

  return {
    ok: true,
    wrappedSource: wrapShader(noComments, meta.slots),
    uniformSlots: meta.slots,
    textureFetches,
    maxLoopDepth,
  };
}
