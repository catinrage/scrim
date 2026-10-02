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
 * - a `/* *\/` comment leaves a space behind (it parts two tokens), a `//` comment nothing — but a space after a
 *   backslash, which it kept from joining the next line;
 * - a line left blank goes with its line end, unless it may be the rest of a directive: after a line that ends in a
 *   backslash or in an interpolation (which may end in one), and after the template's own first line end (which ends
 *   whatever line the template is put after);
 * - the template's first line, when blank, and its last line stay as written: they are parts of the lines the
 *   template is put between (a template that is one space parts two tokens);
 * - preprocessor lines are lines like any other: `#version`, `#define` (a `//` after its body is a comment, as the
 *   compiler reads it), `#ifndef NO_<ID>` (the shader features: render/shader-features.ts) all stay where they are;
 * - nothing outside a marked template is touched: a string that is not a shader keeps its `//`, and the mark named
 *   in a comment, a string or another template's text marks nothing.
 *
 * The scan tells a module's code from its comments, strings, templates and regular expression literals — those by
 * what stands before the `/` (an operator: a literal; a value: a division), which is right for code as it is written
 * here and not for every program: a module the scan misreads fails the tests of the bundled shaders, or the build.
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
    const block = src[i + 1] === "*";
    let end: number;
    if (block) {
      const close = src.indexOf("*/", i + 2);
      end = close < 0 ? n + 1 : close + 2;
    } else {
      // To the end of its line; a line that ends in a backslash goes on with the next.
      end = i + 2;
      while (end < n && !(src[end] === "\n" && src[end - 1] !== "\\")) end++;
      if (end >= n) end = n + 1;
    }
    // Still open where the text ends, or an interpolation sits in it: left as written.
    if (end > n || src.slice(i, end).includes(HOLE)) {
      i = Math.min(end, n);
      continue;
    }
    // (A backslash the comment stood right after must not come to stand before the line's end.)
    out += src.slice(from, i) + (block || src[i - 1] === "\\" ? " " : "");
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
    const blank = line.trim() === "";
    const before = kept[kept.length - 1] ?? "";
    const trimmed = line.trimEnd();
    // The first line, when blank, and the last: parts of the lines the text is put between.
    if (k === last || (k === 0 && blank)) kept.push(line);
    // A blank line that may be the rest of a directive: after a backslash, after an interpolation (it may end in one),
    // after the text's own first line end (the line before that is not the text's to read).
    else if (blank && (before.endsWith("\\") || before.endsWith(HOLE) || (k === 1 && before === ""))) kept.push("");
    // (Spaces after a backslash keep it from joining the next line.)
    else if (!blank) kept.push(trimmed.endsWith("\\") ? line : trimmed);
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

/** The words a `/` after which starts a regular expression literal, not a division. */
const BEFORE_REGEX = /(?:^|[^\w$.])(?:return|typeof|case|in|of|void|delete|throw|new|else|do|instanceof|yield|await)$/;

/** Does a regular expression literal start at the `/` at `i`? By what stands before it: a value divides, anything else does not. */
function regexStarts(source: string, i: number): boolean {
  let k = i - 1;
  while (k >= 0 && /\s/.test(source[k]!)) k--;
  if (k < 0) return true;
  const before = source[k]!;
  if (/[\w$]/.test(before)) return BEFORE_REGEX.test(source.slice(Math.max(0, k - 12), k + 1));
  return !/[)\]}"'`]/.test(before);
}

/** Just past the regular expression literal that starts at `i`; past its `/` alone when its line ends first (a division after all). */
function pastRegex(source: string, i: number): number {
  let inClass = false;
  for (let k = i + 1; k < source.length && source[k] !== "\n"; k++) {
    const c = source[k];
    if (c === "\\") k++;
    else if (c === "[") inClass = true;
    else if (c === "]") inClass = false;
    else if (c === "/" && !inClass) return k + 1;
  }
  return i + 1;
}

/**
 * Just past what starts at `i` and is not code — a comment, a string, a regular expression literal; `i` itself when
 * code does (or a template: its text is not code, its interpolations are, and the caller reads both).
 */
function pastProse(source: string, i: number): number {
  const c = source[i];
  const next = source[i + 1];
  if (c === "/" && next === "/") {
    const end = source.indexOf("\n", i);
    return end < 0 ? source.length : end;
  }
  if (c === "/" && next === "*") {
    const end = source.indexOf("*/", i + 2);
    return end < 0 ? source.length : end + 2;
  }
  if (c === '"' || c === "'") {
    let k = i + 1;
    while (k < source.length && source[k] !== c) k += source[k] === "\\" ? 2 : 1;
    return Math.min(source.length, k + 1);
  }
  return c === "/" && regexStarts(source, i) ? pastRegex(source, i) : i;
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
  let i = from;
  while (i < source.length) {
    const c = source[i];
    const past = c === "`" ? readTemplate(source, i).end : pastProse(source, i);
    if (past > i) {
      i = past;
      continue;
    }
    if (c === "}" && depth === 0) return i;
    if (c === "{") depth++;
    else if (c === "}") depth--;
    i++;
  }
  throw new Error("stripGlsl: an interpolation that does not end");
}

/** A template as it is written again, each text through `text`; the marked templates inside its interpolations stripped. */
function writeBack(t: Template, text: (k: number) => string): string {
  return `\`${text(0)}${t.exprs.map((e, k) => `\${${stripGlslTemplates(e)}}${text(k + 1)}`).join("")}\``;
}

/** A marked template, stripped: its text between the interpolations, and the marked templates inside those. */
function stripTemplate(t: Template): string {
  const cooked = t.quasis.map(cookTemplate);
  if (cooked.some((q) => q.includes(HOLE))) throw new Error("stripGlsl: a shader template holds U+E000, which the scan keeps for itself");
  const stripped = stripGlsl(cooked.join(HOLE)).split(HOLE);
  // (A text left as it was keeps its own spelling.)
  return writeBack(t, (k) => (stripped[k] === cooked[k] ? t.quasis[k]! : writeTemplate(stripped[k]!)));
}

/**
 * TypeScript source with every template literal marked `/* glsl *\/` stripped of its GLSL comments and blank lines.
 * The mark counts where it stands in the module's code, a template right after it — not in a comment, a string or
 * another template's text, where it is only named.
 */
export function stripGlslTemplates(source: string): string {
  let out = "";
  let from = 0;
  let i = 0;
  while (i < source.length) {
    let tick = i;
    if (source.startsWith(GLSL_TAG, i)) {
      tick += GLSL_TAG.length;
      while (tick < source.length && /\s/.test(source[tick]!)) tick++;
    }
    if (source[tick] === "`") {
      // A template: marked (the mark stood at `i`), or one of the module's own, whose interpolations may hold marked ones.
      const template = readTemplate(source, tick);
      out += source.slice(from, tick) + (tick > i ? stripTemplate(template) : writeBack(template, (k) => template.quasis[k]!));
      from = i = template.end;
      continue;
    }
    const past = pastProse(source, i);
    i = past > i ? past : i + 1;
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
