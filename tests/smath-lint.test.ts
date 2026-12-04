/**
 * The determinism lint (decision D18): the modules the sim's results depend
 * on never call what differs between JavaScript engines or between runs.
 *
 * Which modules: src/sim and src/maps (the server and every client must
 * build identical maps), the golden runner (its scripts compute the sims'
 * inputs), and every module those import — read from the import graph
 * (Bun.Transpiler.scanImports), so a new core module the sim starts using is
 * covered the day it is imported.
 *
 * What is forbidden there:
 * - the transcendental `Math.*` (JavaScriptCore and V8 differ in their last
 *   bits): use smath;
 * - `Math.pow` and `**` (x ** 3 differs between the two on a quarter of all
 *   x; only multiplication is exact): `x * x`, `x * x * x`, `smath.pow`;
 * - `Math.random`, `Date`, `performance`: the sim has no clock and no dice
 *   but its own.
 */
import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { existsSync } from "node:fs";
import { posix } from "node:path";

const ROOT = posix.normalize(`${import.meta.dir}/..`);

/** Where the graph starts: the sim, map construction, and what the cross-engine golden runner runs. */
const ROOTS = ["src/sim/**/*.ts", "src/maps/**/*.ts", "tests/golden/engine-runner.ts"];
/** Fewer modules than this and the graph was not read (src/sim alone has over 220). */
const MIN_MODULES = 240;
/** Modules that must be in the set, whatever else moves. */
const ANCHORS = ["src/sim/sim.ts", "src/sim/bots.ts", "src/maps/index.ts", "src/core/math.ts", "src/core/rng.ts", "src/core/smath.ts", "tests/golden/plan.ts"];

const SMATH = 'import * as smath from "…/core/smath"';
const DIRECT = ["sin", "cos", "tan", "atan", "atan2", "asin", "acos", "exp", "log", "cbrt"];
const UNPORTED = ["log2", "log10", "log1p", "expm1", "sinh", "cosh", "tanh", "asinh", "acosh", "atanh"];

interface Rule {
  readonly pattern: RegExp;
  /** What to write instead, given the match. */
  readonly instead: (m: RegExpExecArray) => string;
}

const RULES: readonly Rule[] = [
  { pattern: new RegExp(`\\bMath\\s*\\.\\s*(${DIRECT.join("|")})\\b`, "g"), instead: (m) => `smath.${m[1]}(…) (${SMATH}): Math.${m[1]} differs between engines in its last bits` },
  { pattern: /\bMath\s*\.\s*hypot\b/g, instead: () => `smath.hypot(x, y) or smath.hypot3(x, y, z) (${SMATH}): Math.hypot differs between engines` },
  { pattern: /\bMath\s*\.\s*pow\b/g, instead: () => `x * x for a square, x * x * x for a cube, smath.pow(x, y) otherwise (${SMATH}): Math.pow differs between engines` },
  { pattern: /\*\*=?/g, instead: () => `x * x for a square, x * x * x for a cube, smath.pow(x, y) otherwise (${SMATH}): x ** 3 already differs between JavaScriptCore and V8` },
  {
    pattern: new RegExp(`\\bMath\\s*\\.\\s*(${UNPORTED.join("|")})\\b`, "g"),
    instead: (m) => `nothing yet: smath has no ${m[1]}. Port fdlibm's into src/core/smath/ (keep its notice; + − × ÷ √ and a double's words only), export it from src/core/smath.ts and test it in tests/smath.test.ts`,
  },
  { pattern: /\bMath\s*\.\s*random\b/g, instead: () => "nextRandom(state) or randomRange (src/sim/random.ts), or the stateless hash2 / a seeded Rng (src/core/rng.ts): the sim's only dice are seeded" },
  { pattern: /\bDate\b/g, instead: () => "state.tick and TICK_DT (src/sim/types.ts): the sim's only clock is its ticks" },
  { pattern: /\bperformance\b/g, instead: () => "state.tick and TICK_DT (src/sim/types.ts): the sim's only clock is its ticks" },
  { pattern: /\bMath\s*\[|[=(,]\s*Math\s*[;,)\n]/g, instead: () => "Math.<name>(…) written out, so this lint can read which function is called" },
];

/** The source with its comments, strings and template text blanked (line breaks kept): what is left is code. */
function codeOf(src: string): string {
  let out = "";
  const templates: number[] = []; // per open template: how deep in braces its current ${ } is (0: in its text)
  const n = src.length;
  let i = 0;
  let prev = ""; // the last code character that was not a space
  const blank = (to: number): void => {
    for (; i < to && i < n; i++) out += src[i] === "\n" ? "\n" : " ";
  };
  while (i < n) {
    const c = src[i]!;
    const d = src[i + 1];
    if (templates.length > 0 && templates[templates.length - 1] === 0) {
      // In a template's text.
      if (c === "\\") blank(i + 2);
      else if (c === "`") {
        templates.pop();
        blank(i + 1);
      } else if (c === "$" && d === "{") {
        templates[templates.length - 1] = 1;
        blank(i + 2);
      } else blank(i + 1);
      continue;
    }
    if (c === "/" && d === "/") {
      let e = src.indexOf("\n", i);
      if (e < 0) e = n;
      blank(e);
    } else if (c === "/" && d === "*") {
      const e = src.indexOf("*/", i + 2);
      blank(e < 0 ? n : e + 2);
    } else if (c === '"' || c === "'") {
      let e = i + 1;
      while (e < n && src[e] !== c && src[e] !== "\n") e += src[e] === "\\" ? 2 : 1;
      blank(e + 1);
      prev = '"';
    } else if (c === "`") {
      templates.push(0);
      blank(i + 1);
      prev = '"';
    } else if (c === "/" && (prev === "" || "(,=:[!&|?{};+-*%<>~^".includes(prev))) {
      // A regular expression (a division follows a value).
      let e = i + 1;
      let inClass = false;
      while (e < n && src[e] !== "\n" && (src[e] !== "/" || inClass)) {
        if (src[e] === "\\") e++;
        else if (src[e] === "[") inClass = true;
        else if (src[e] === "]") inClass = false;
        e++;
      }
      blank(e + 1);
      prev = '"';
    } else {
      if (templates.length > 0) {
        if (c === "{") templates[templates.length - 1]! += 1;
        else if (c === "}" && --templates[templates.length - 1]! === 0) {
          blank(i + 1);
          continue;
        }
      }
      out += c;
      if (c !== " " && c !== "\n" && c !== "\t" && c !== "\r") prev = c;
      i++;
    }
  }
  return out;
}

/** What breaks the rules in a module's source: `path:line: what was written → what to write instead`. */
function findings(path: string, src: string): string[] {
  const code = codeOf(src);
  const lines = src.split("\n");
  const out: string[] = [];
  for (const rule of RULES) {
    rule.pattern.lastIndex = 0;
    for (let m = rule.pattern.exec(code); m; m = rule.pattern.exec(code)) {
      const line = code.slice(0, m.index).split("\n").length;
      out.push(`${path}:${line}: \`${lines[line - 1]!.trim().slice(0, 100)}\`\n    → instead of \`${m[0].trim()}\`: ${rule.instead(m)}`);
    }
  }
  return out;
}

/** The module an import leads to (a path from the project root), or null for a package, `node:` or `bun:`. */
function resolveImport(from: string, spec: string): string | null {
  if (!spec.startsWith("./") && !spec.startsWith("../")) return null;
  const base = posix.normalize(posix.join(posix.dirname(from), spec));
  for (const candidate of [base, `${base}.ts`, `${base}/index.ts`]) if (candidate.endsWith(".ts") && existsSync(`${ROOT}/${candidate}`)) return candidate;
  throw new Error(`${from} imports "${spec}", which is no module of the project`);
}

/** Every module the roots reach, with its source: the import graph, type-only imports left out (they run nothing). */
async function simModules(): Promise<Map<string, string>> {
  const transpiler = new Bun.Transpiler({ loader: "ts" });
  const seen = new Map<string, string>();
  const queue: string[] = [];
  for (const pattern of ROOTS) for await (const path of new Glob(pattern).scan({ cwd: ROOT })) queue.push(path.replaceAll("\\", "/"));
  while (queue.length > 0) {
    const path = queue.pop()!;
    if (seen.has(path)) continue;
    const src = await Bun.file(`${ROOT}/${path}`).text();
    seen.set(path, src);
    for (const imp of transpiler.scanImports(src)) {
      const target = resolveImport(path, imp.path);
      if (target) queue.push(target);
    }
  }
  return seen;
}

describe("the determinism lint: the sim's modules call smath, never what differs between engines or runs", () => {
  test("no transcendental Math.*, no Math.pow or **, no Math.random, Date or performance in any module the sim's results depend on", async () => {
    const modules = await simModules();
    const paths = [...modules.keys()];
    // The graph was read: the set is as big as the sim, and holds what it must.
    expect(paths.length).toBeGreaterThanOrEqual(MIN_MODULES);
    expect(ANCHORS.filter((a) => !modules.has(a))).toEqual([]);
    expect(paths.filter((p) => p.startsWith("src/sim/")).length).toBeGreaterThanOrEqual(200);
    // And only where it may go: the sim, the maps, the pure core, the golden harness.
    expect(paths.filter((p) => !/^(src\/(sim|maps|core)\/|tests\/)/.test(p))).toEqual([]);

    const found = paths.sort().flatMap((path) => findings(path, modules.get(path)!));
    if (found.length > 0) {
      throw new Error(
        `${found.length} call${found.length === 1 ? "" : "s"} in the sim's modules would not give the same result in every engine, or on every run (D18):\n` +
          `${found.join("\n")}\n` +
          "The sim's maths goes through src/core/smath.ts (bit-identical in JavaScriptCore and V8). Exact, and fine as they are: + - * / %, " +
          "Math.sqrt, abs, floor, ceil, round, trunc, sign, min, max, fround, imul, and the constants (Math.PI …).",
      );
    }
  });

  test("the lint reads code, not comments or strings, and names what to write instead", () => {
    const bad = (src: string): string[] => findings("src/sim/x.ts", src);
    expect(bad("const d = Math.hypot(dx, dy);")).toHaveLength(1);
    expect(bad("const d = Math.hypot(dx, dy);")[0]).toContain("smath.hypot(x, y)");
    expect(bad("const a = Math.atan2(y, x) + Math . sin(a);")).toHaveLength(2);
    expect(bad("const a = Math.atan2(y, x);")[0]).toContain("src/sim/x.ts:1:");
    expect(bad("\n\nconst a = Math.atan(y);")[0]).toContain("src/sim/x.ts:3:");
    for (const fn of [...DIRECT, ...UNPORTED, "hypot", "pow", "random"]) expect({ fn, found: bad(`f(Math.${fn}(x));`).length }).toEqual({ fn, found: 1 });
    expect(bad("const p = x ** 2;")[0]).toContain("x * x");
    expect(bad("x **= 3;")).toHaveLength(1);
    expect(bad("const p = Math.pow(x, 3);")[0]).toContain("smath.pow");
    expect(bad("const l = Math.log2(x);")[0]).toContain("Port fdlibm");
    expect(bad("const t = Date.now();")[0]).toContain("state.tick");
    expect(bad("const t = new Date();")).toHaveLength(1);
    expect(bad("const t = performance.now();")).toHaveLength(1);
    expect(bad("const r = Math.random();")[0]).toContain("nextRandom");
    expect(bad("const { sin, cos } = Math;")).toHaveLength(1);
    expect(bad("const f = Math[name];")).toHaveLength(1);
    expect(bad("call(Math);")).toHaveLength(1);
    // What is exact stays.
    expect(bad("const a = Math.sqrt(x * x + y * y) + Math.abs(x) + Math.floor(y) + Math.PI + Math.max(a, b) + Math.imul(a, b) + smath.sin(x);")).toEqual([]);
    expect(bad("const updated = 1; const candidate = 2; const mathPow = 3; const a = b * c * d;")).toEqual([]);
    // Comments, strings and a template's text are not code; a template's ${ } is.
    expect(bad("/** No Math.random, no clock: Date.now() ** 2. */\n// Math.sin(x)\nconst a = 1; /* Math.pow */")).toEqual([]);
    expect(bad("const s = \"Math.sin(x) ** 2\" + 'Date.now()' + `Math.cos(${a}) at ${b}`;")).toEqual([]);
    expect(bad("const s = `${Math.cos(a)} and ${`${x ** 2}`}`;")).toHaveLength(2);
    expect(bad("const r = /Math\\.sin\\(/.test(s) ? a / b / c : 0;")).toEqual([]);
    expect(bad("const q = a / b; const r = Math.tan(q) / 2;")).toHaveLength(1);
  });
});
