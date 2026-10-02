/**
 * Shader comments out of the production bundle (docs/plan M0.7): the game's GLSL is written in template literals
 * marked `/* glsl *\/` (src/render/glsl), with its documentation in GLSL comments — a fifth of the bundle, and the
 * only prose of the source that would ship. A production build (tools/build-game.ts) takes the comments and the blank
 * lines out of those templates as it bundles them; the dev server and the tests never do, so a shader error there
 * still points at a readable line.
 *
 *   stripGlsl(text)                the GLSL text without its comments and blank lines
 *   stripGlslTemplates(source)     a TypeScript source with every marked template stripped
 *   glslStrip()                    the bundler plugin that does it to every module it loads
 *
 * What a shader computes does not change, however its pieces are put together (tests/glsl-strip.test.ts holds every
 * program of both backends, and every variant, to the same tokens):
 *
 * - a comment goes only when the whole of it is in the template's own text: one that an interpolation sits in, or
 *   that is still open where the template ends, stays as it is written (what follows it is someone else's text);
 * - a `/* *\/` comment leaves a space behind (it parts two tokens), a `//` comment nothing; a line left blank goes
 *   with its line end — but the template's first line keeps its line end (it ends whatever line the template is put
 *   after), and a blank line after a `\` stays (it is the rest of a directive);
 * - preprocessor lines are lines like any other: `#version`, `#define` (a `//` after its body is a comment, as the
 *   compiler reads it), `#ifndef NO_<ID>` (the shader features: render/shader-features.ts) all stay where they are;
 * - nothing outside a marked template is touched: a string that is not a shader keeps its `//`.
 *
 * The scan of a template's `${…}` knows strings, templates and comments, not regular expression literals: one
 * holding a quote or a brace inside an interpolation of a shader template would end the build with a syntax error.
 */
import type { BunPlugin } from "bun";

/** What marks a template literal as GLSL. */
export const GLSL_TAG = "/* glsl */";

/**
 * Stands for an interpolation while a template's text is stripped: opaque code, on a line that is never blank. A
 * private-use character: never in GLSL, and a template that holds one is refused.
 */
const HOLE = "\uE000";

/** The comments of `src` taken out: `//` to its line's end, `/* *\/` for a space (see the header for what stays). */
function withoutComments(src: string): string {
  const n = src.length;
  let out = "";
  let from = 0;
  let i = 0;
  while (i < n - 1) {
    if (src[i] !== "/" || (src[i + 1] !== "/" && src[i + 1] !== "*")) {
      i++;
      continue;
    }
    let end: number;
    let open: boolean;
    if (src[i + 1] === "/") {
      // To the end of its line; a line that ends in a backslash goes on with the next.
      end = i + 2;
      while (end < n && !(src[end] === "\n" && src[end - 1] !== "\\")) end++;
      open = end >= n;
    } else {
      const close = src.indexOf("*/", i + 2);
      open = close < 0;
      end = open ? n : close + 2;
    }
    if (open || src.slice(i, end).includes(HOLE)) {
      i = end;
      continue;
    }
    out += src.slice(from, i) + (src[i + 1] === "*" ? " " : "");
    from = end;
    i = end;
  }
  return out + src.slice(from);
}

/** GLSL text without its comments and its blank lines (see the header: what it computes is the same). */
export function stripGlsl(src: string): string {
  if (/\b__LINE__\b/.test(src)) throw new Error("stripGlsl: the shader reads __LINE__, which taking lines out would change");
  const lines = withoutComments(src).split("\n");
  const last = lines.length - 1;
  const kept: string[] = [];
  lines.forEach((line, k) => {
    if (line.trim() === "") {
      // The first line's end ends the line the text is put after; the last line is the start of what follows it.
      // A blank line after a backslash is the rest of that directive.
      if (k === 0 || k === last || kept[kept.length - 1]!.endsWith("\\")) kept.push("");
      return;
    }
    // (The last line has no end of its own: what follows the text goes on it. And spaces after a backslash keep it
    // from joining the next line.)
    const trimmed = line.trimEnd();
    kept.push(k === last || trimmed.endsWith("\\") ? line : trimmed);
  });
  return kept.join("\n");
}

const SIMPLE_ESCAPES: Readonly<Record<string, string>> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", v: "\v", "0": "\0", "\n": "" };

/** A template's text as it is written (between its backticks and interpolations), as the string it makes. */
export function cookTemplate(raw: string): string {
  return raw.replace(/\r\n?/g, "\n").replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|[\s\S])/g, (_all, e: string) => {
    if (e.length > 1) return String.fromCodePoint(Number.parseInt(e.replace(/[ux{}]/g, ""), 16));
    if (/[1-9ux]/.test(e)) throw new Error(`stripGlsl: an escape the scan does not know in a shader template: \\${e}`);
    return SIMPLE_ESCAPES[e] ?? e;
  });
}

/** A string as a template's text that makes it. */
export function writeTemplate(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${").replace(/\r/g, "\\r");
}

interface Template {
  /** Where it ends in the source: just past its closing backtick. */
  readonly end: number;
  /** Its text as written, between the interpolations: one more than there are of those. */
  readonly quasis: readonly string[];
  /** The source of each interpolation, between `${` and `}`. */
  readonly exprs: readonly string[];
}

/** The template literal whose opening backtick is at `tick`. */
function readTemplate(source: string, tick: number): Template {
  const quasis: string[] = [];
  const exprs: string[] = [];
  let start = tick + 1;
  for (let i = start; i < source.length; i++) {
    const c = source[i];
    if (c === "\\") i++;
    else if (c === "`") return { end: i + 1, quasis: [...quasis, source.slice(start, i)], exprs };
    else if (c === "$" && source[i + 1] === "{") {
      quasis.push(source.slice(start, i));
      const close = endOfInterpolation(source, i + 2);
      exprs.push(source.slice(i + 2, close));
      i = close;
      start = close + 1;
    }
  }
  throw new Error("stripGlsl: a template literal that does not end");
}

/** Where the `}` is that closes the interpolation whose code starts at `from`. */
function endOfInterpolation(source: string, from: number): number {
  let depth = 0;
  for (let i = from; i < source.length; i++) {
    const c = source[i];
    if (c === "{") depth++;
    else if (c === "}") {
      if (depth === 0) return i;
      depth--;
    } else if (c === '"' || c === "'") {
      for (i++; i < source.length && source[i] !== c; i++) if (source[i] === "\\") i++;
    } else if (c === "`") i = readTemplate(source, i).end - 1;
    else if (c === "/" && (source[i + 1] === "/" || source[i + 1] === "*")) {
      // A comment of the code's own: to its line's end, or to its closing mark.
      const end = source[i + 1] === "/" ? source.indexOf("\n", i) : source.indexOf("*/", i + 2) + 1;
      i = end <= 0 ? source.length : end;
    }
  }
  throw new Error("stripGlsl: an interpolation that does not end");
}

/** A marked template, stripped: its text between the interpolations, and the marked templates inside those. */
function stripTemplate(t: Template): string {
  const cooked = t.quasis.map(cookTemplate);
  if (cooked.some((q) => q.includes(HOLE))) throw new Error("stripGlsl: a shader template holds U+E000, which the scan keeps for itself");
  const stripped = stripGlsl(cooked.join(HOLE)).split(HOLE);
  // (A text left as it was keeps its own spelling.)
  const text = (k: number): string => (stripped[k] === cooked[k] ? t.quasis[k]! : writeTemplate(stripped[k]!));
  return `\`${text(0)}${t.exprs.map((e, k) => `\${${stripGlslTemplates(e)}}${text(k + 1)}`).join("")}\``;
}

/** TypeScript source with every template literal marked `/* glsl *\/` stripped of its GLSL comments and blank lines. */
export function stripGlslTemplates(source: string): string {
  let out = "";
  let from = 0;
  for (;;) {
    const at = source.indexOf(GLSL_TAG, from);
    if (at < 0) break;
    let tick = at + GLSL_TAG.length;
    while (tick < source.length && /\s/.test(source[tick]!)) tick++;
    out += source.slice(from, tick);
    from = tick;
    if (source[tick] !== "`") continue;
    const template = readTemplate(source, tick);
    out += stripTemplate(template);
    from = template.end;
  }
  return out + source.slice(from);
}

/** The bundler plugin: every TypeScript module with a marked template is bundled stripped. */
export function glslStrip(): BunPlugin {
  return {
    name: "glsl-strip",
    setup(build) {
      build.onLoad({ filter: /\.ts$/ }, async (args) => {
        const source = await Bun.file(args.path).text();
        return { contents: source.includes(GLSL_TAG) ? stripGlslTemplates(source) : source, loader: "ts" };
      });
    },
  };
}
