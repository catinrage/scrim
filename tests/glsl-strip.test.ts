/**
 * Shader comments out of the production bundle (tools/glsl-strip.ts): what goes and what stays in GLSL text, which
 * templates of a module are touched, and — the point of it — that every program the renderer builds, on FXC's backend
 * and on every other, is the same shader with its comments gone as with them: the same tokens after the
 * preprocessor, the same features read, the same variants.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { liveSwitches } from "../src/render/glsl-preprocess";
import { featuresRead, withoutFeatures } from "../src/render/shader-features";
import { productionBundle } from "../tools/build-game";
import { preprocess, tokenize } from "../tools/glsl-cost";
import { cookTemplate, GLSL_TAG, stripGlsl, stripGlslTemplates, writeTemplate } from "../tools/glsl-strip";
import { shaderSources, type ShaderSource } from "./program-sets";

const lines = (...l: string[]): string => l.join("\n");
/** What the compiler is left with: the tokens after the preprocessor (tools/glsl-cost.ts: the renderer's own). */
const tokens = (src: string): string => tokenize(preprocess(src)).join(" ");

describe("GLSL without its comments (tools/glsl-strip.ts stripGlsl)", () => {
  test("comments and blank lines go, the code stays as written; a block comment between two tokens leaves a space", () => {
    const src = lines(
      "#version 300 es",
      "precision highp float; // the header",
      "",
      "/**",
      " * What f is for, at length.",
      " */",
      "float f(float x) { return x * 2.0; } /* twice */",
      "",
      "  // a note of its own, indented",
      "void main() {",
      "  float a = f(1.0); // a call",
      "  a = a/**/+ 1.0;",
      "}",
      "",
    );
    expect(stripGlsl(src)).toBe(lines("#version 300 es", "precision highp float;", "float f(float x) { return x * 2.0; }", "void main() {", "  float a = f(1.0);", "  a = a + 1.0;", "}", ""));
    expect(tokens(stripGlsl(src))).toBe(tokens(src));
  });

  test("preprocessor lines stay where they are: #version first, a feature's #ifndef, #line — and a // after a #define is a comment, as the compiler reads it", () => {
    const src = lines(
      "#version 300 es",
      "// what follows is the frame",
      "#define TIME uCam2.y // seconds since the match began",
      "#define LOOP_ZERO int(uCam3.y) /* always 0 */",
      "#ifndef NO_HEAD_HELMET // a shader feature (render/shader-features.ts)",
      "float helmet() { return TIME; }",
      "#endif",
      "#line 40",
      "#if !defined(NO_TORSO_VEST) || !defined(NO_PACK_RADIO) /* two features share it */",
      "float strap() { return 1.0; }",
      "#endif",
    );
    const out = stripGlsl(src);
    expect(out).toBe(
      lines(
        "#version 300 es",
        "#define TIME uCam2.y",
        "#define LOOP_ZERO int(uCam3.y)",
        "#ifndef NO_HEAD_HELMET",
        "float helmet() { return TIME; }",
        "#endif",
        "#line 40",
        "#if !defined(NO_TORSO_VEST) || !defined(NO_PACK_RADIO)",
        "float strap() { return 1.0; }",
        "#endif",
      ),
    );
    const switches = new Set(["NO_HEAD_HELMET", "NO_TORSO_VEST", "NO_PACK_RADIO"]);
    expect([...liveSwitches(out, switches)].sort()).toEqual([...liveSwitches(src, switches)].sort());
    expect([...liveSwitches(out, switches)].sort()).toEqual([...switches].sort());
    expect(tokens(out)).toBe(tokens(src));
  });

  test("a #define over several lines keeps its backslashes; a blank line after one is the directive's and stays", () => {
    const src = lines("#define LERP(a, b, t) \\", "  ((a) + ((b) - (a)) * (t)) // a mix by hand", "", "float x = LERP(0.0, 1.0, 0.5);");
    expect(stripGlsl(src)).toBe(lines("#define LERP(a, b, t) \\", "  ((a) + ((b) - (a)) * (t))", "float x = LERP(0.0, 1.0, 0.5);"));
    expect(tokens(stripGlsl(src))).toBe(tokens(src));
    const continued = lines("#define ONE 1 \\", "", "float y;");
    expect(stripGlsl(continued)).toBe(continued);
    // Spaces after a backslash keep it from joining the next line: they stay.
    expect(stripGlsl(lines("float a; // ends in a backslash \\  ", "float b;"))).toBe(lines("float a;", "float b;"));
    // A // comment that ends in a backslash goes on with the next line, as the compiler reads it.
    expect(stripGlsl(lines("float a; // goes on \\", "float hidden;", "float b;"))).toBe(lines("float a;", "float b;"));
    // A comment right after a backslash kept it from joining the next line: a space does so in its place.
    const stray = lines("#define A 1 \\// a note", "float kept;", "");
    expect(stripGlsl(stray)).toBe(lines("#define A 1 \\ ", "float kept;", ""));
    expect(stripGlsl(lines("#define B 2 \\/* a note */", "float kept;", ""))).toBe(lines("#define B 2 \\ ", "float kept;", ""));
  });

  test("where the text meets what it is put between: a blank first line and the last line are left as written", () => {
    // A piece that starts on a new line ends the line it is put after — and if that line ends in a backslash, the
    // piece's next line is the rest of its directive: blank or not, it stays a line.
    expect(stripGlsl("\n  // what a is\n  float a;\n  ")).toBe("\n\n  float a;\n  ");
    expect(stripGlsl("\n\n\n// a\n\nfloat a;\n")).toBe("\n\nfloat a;\n");
    // (Spaces before the first line end: no backslash stands right before it, and nothing more is owed.)
    expect(stripGlsl("  \n\n\n")).toBe("  \n");
    // The last line goes on with whatever follows the text: its trailing space parts two tokens.
    expect(stripGlsl("#define COUNT ")).toBe("#define COUNT ");
    expect(stripGlsl("float a;\nreturn ")).toBe("float a;\nreturn ");
    // A text that is one line is both: a space, or a comment alone, still parts what it is put between.
    expect([stripGlsl(""), stripGlsl(" "), stripGlsl("/* between two tokens */")]).toEqual(["", " ", " "]);
  });

  test("a blank line after an interpolation stays: what the interpolation makes may end in a backslash", () => {
    const hole = String.fromCharCode(0xe000);
    expect(stripGlsl(`float a;\n${hole}\n// about b\n\nfloat b;\n`)).toBe(`float a;\n${hole}\n\nfloat b;\n`);
    // (Elsewhere a comment's line goes whole.)
    expect(stripGlsl(`float a;\nfloat c; ${hole} c\n// about b\n\nfloat b;\n`)).toBe(`float a;\nfloat c; ${hole} c\nfloat b;\n`);
  });

  test("a comment still open where the text ends is left: what follows is part of it", () => {
    expect(stripGlsl("float a; // to the end")).toBe("float a; // to the end");
    expect(stripGlsl("float a; /* not closed\n here")).toBe("float a; /* not closed\n here");
    // (One that ends inside the text is whole, and goes.)
    expect(stripGlsl("float a; // to the line's end\n")).toBe("float a;\n");
  });

  test("a shader that reads __LINE__ is refused: its lines would be counted anew", () => {
    expect(() => stripGlsl("int at = __LINE__;\n")).toThrow(/__LINE__/);
  });

  test("it is done once: stripped text is left as it is", () => {
    const src = lines("#version 300 es", "", "// a", "float a; /* b */ float b;", "");
    expect(stripGlsl(stripGlsl(src))).toBe(stripGlsl(src));
  });
});

/** What a template literal makes (`source`: its text in a module, mark and all), with `scope`'s names in reach. */
const made = (source: string, scope: Readonly<Record<string, unknown>> = {}): string => new Function(...Object.keys(scope), `return ${source};`)(...Object.values(scope)) as string;

describe("a module's shader templates (stripGlslTemplates)", () => {
  test("only a template marked /* glsl */ is touched: a string, a plain template, a regular expression and a comment keep their //", () => {
    const untouched = lines(
      'const URL = "https://example.com/a // not a comment";',
      "const PLAIN = `// not a shader: ${URL} /* kept */`;",
      "const COMMENTS = /\\/\\/[^\\n]*/g;",
      "// prose that names the mark, /* glsl */ in passing, changes nothing",
      "",
    );
    const shader = lines("export const SHADER = /* glsl */ `#version 300 es", "// the header", "float one() { return 1.0; } /* 1 */", "`;", "");
    expect(stripGlslTemplates(untouched)).toBe(untouched);
    expect(stripGlslTemplates(untouched + shader)).toBe(untouched + lines("export const SHADER = /* glsl */ `#version 300 es", "float one() { return 1.0; }", "`;", ""));
    expect(GLSL_TAG).toBe("/* glsl */");
  });

  test("the mark named in a comment, a string or another template's text marks nothing; a regular expression is not a string", () => {
    const named = lines(
      "// Shader templates are marked `/* glsl */` for the production build.",
      "export const DIGITS = /\\d+/; // a run of digits",
      "export const NAME = `scrim`;",
      'const IN_A_STRING = "/* glsl */ `// kept`";',
      "const IN_A_TEMPLATE = `the mark, /* glsl */ \\`// kept\\`, in passing: ${NAME} // kept`;",
      "",
    );
    expect(stripGlslTemplates(named)).toBe(named);
    // A quote in a regular expression opens no string: the template after it is still found, and the division is none.
    const code = lines("const QUOTES = /[\"'`]/g;", "const HALF = total / 2; // of \"it\"", "const S = /* glsl */ `float a; // gone", "`;", "");
    expect(stripGlslTemplates(code)).toBe(lines("const QUOTES = /[\"'`]/g;", "const HALF = total / 2; // of \"it\"", "const S = /* glsl */ `float a;", "`;", ""));
    // A marked template inside a plain template's interpolation is a shader all the same.
    expect(stripGlslTemplates("const P = `${on ? /* glsl */ `float a; // gone\n` : \"\"} // kept`;")).toBe("const P = `${on ? /* glsl */ `float a;\n` : \"\"} // kept`;");
  });

  test("pieces put together: a directive that ends one piece is not run into the next, and a piece that is a space still parts two tokens", () => {
    // Each constant as its module writes it, stripped, then made with the ones before it in reach.
    const piece = (source: string, scope: Readonly<Record<string, unknown>> = {}): [dev: string, prod: string] => [made(source, scope), made(stripGlslTemplates(source), scope)];
    // A piece that ends in a backslash, then one that starts with a comment's line.
    const [aDev, aProd] = piece("/* glsl */ `#define X \\\\`");
    const [bDev, bProd] = piece("/* glsl */ `\n// what y is\nfloat y;\n`");
    for (const whole of ["/* glsl */ `${A}${B}`", "/* glsl */ `${A}\n// what y is\nfloat y;\n`"]) {
      const dev = made(whole, { A: aDev, B: bDev });
      const prod = made(stripGlslTemplates(whole), { A: aProd, B: bProd });
      expect(tokens(prod)).toBe(tokens(dev));
      expect(tokens(prod)).toBe("float y ;");
    }
    // A piece that is one space, and one that is a comment alone.
    for (const sep of ["/* glsl */ ` `", "/* glsl */ `/* a gap */`"]) {
      const [sepDev, sepProd] = piece(sep);
      const fn = "/* glsl */ `float${SEP}f(void) { return 1.0; }`";
      expect(tokens(made(stripGlslTemplates(fn), { SEP: sepProd }))).toBe(tokens(made(fn, { SEP: sepDev })));
      expect(made(stripGlslTemplates(fn), { SEP: sepProd })).toBe("float f(void) { return 1.0; }");
    }
  });

  test("interpolations stay as written — a nested template, a brace in a string — and a marked template inside one is stripped too", () => {
    const source = lines(
      "/* glsl */ `",
      "// about the pieces",
      "${A}",
      "#define SIZE ${n.toFixed(1)} // metres",
      "${surface ? `#define SURF_OUT\\n${B}` : \"}\"}",
      "${custom ? /* glsl */ `// the legacy parts\\nfloat custom() { return 1.0; }\\n` : \"\"}",
      "float z; /* gone */",
      "`",
    );
    const out = stripGlslTemplates(source);
    for (const kept of ["${A}", "${n.toFixed(1)}", '${surface ? `#define SURF_OUT\\n${B}` : "}"}']) expect(out).toContain(kept);
    for (const gone of ["about the pieces", "metres", "the legacy parts", "gone"]) expect(out).not.toContain(gone);
    for (const scope of [
      { A: "float a;", B: "float b;", n: 2, surface: true, custom: true },
      { A: "", B: "", n: 0.5, surface: false, custom: false },
    ]) {
      const [dev, prod] = [made(source, scope), made(out, scope)];
      expect(stripGlsl(prod)).toBe(stripGlsl(dev));
      expect(prod).not.toMatch(/\/\/|\/\*/);
    }
    expect(made(out, { A: "float a;", B: "float b;", n: 2, surface: true, custom: true })).toBe(lines("", "", "float a;", "#define SIZE 2.0", "#define SURF_OUT", "float b;", "", "float custom() { return 1.0; }", "", "float z;", ""));
  });

  test("a comment an interpolation sits in is left as written: what the interpolation makes may end it", () => {
    const source = "/* glsl */ `float a; // see ${NAME} for why\nfloat b; /* ${NOTE} */ float c; // gone\n`";
    const out = stripGlslTemplates(source);
    expect(out).toBe("/* glsl */ `float a; // see ${NAME} for why\nfloat b; /* ${NOTE} */ float c;\n`");
    // (A name that holds a line end ends the comment, with the comment there or not.)
    const scope = { NAME: "the header\nfloat late;", NOTE: "x" };
    expect(tokens(made(out, scope))).toBe(tokens(made(source, scope)));
  });

  test("escapes: a backtick in a comment, a \\n in the text, a ${ written out — the template makes the same shader", () => {
    const source = "/* glsl */ `/** How lit \\`p\\` is. */\\nfloat lit(vec3 p) { return 1.0; } // \\${not} one\n#define A 1 \\\\\n  + 2\n`";
    const out = stripGlslTemplates(source);
    expect(made(out)).toBe(stripGlsl(made(source)));
    expect(made(out)).toBe(" \nfloat lit(vec3 p) { return 1.0; }\n#define A 1 \\\n  + 2\n");
    for (const text of ["a\\b", "`tick`", "${x}", "$ {x}", "line\r\nend", "tab\tbed", "\u00e9\u{1f600}"]) expect(made(`\`${writeTemplate(text)}\``)).toBe(text);
    expect(cookTemplate("a\\n\\x41\\u0042\\u{43}\\`\\$\\\\\\\nb")).toBe("a\nABC`$\\b");
    expect(() => cookTemplate("\\u12")).toThrow(/escape/);
    // The character the scan stands an interpolation in for is refused in a shader's own text, written out or escaped.
    for (const held of [String.fromCharCode(0xe000), "\\uE000"]) expect(() => stripGlslTemplates(`${GLSL_TAG} \`float a; // ${held}\n\``)).toThrow(/U\+E000/);
  });

  test("every module of src/render/glsl still parses once stripped, keeps its marks, and is stripped once and for all", async () => {
    const dir = join(import.meta.dir, "../src/render/glsl");
    const transpiler = new Bun.Transpiler({ loader: "ts" });
    let modules = 0;
    let saved = 0;
    for await (const name of new Glob("*.ts").scan(dir)) {
      const text = await Bun.file(join(dir, name)).text();
      const out = stripGlslTemplates(text);
      expect(() => transpiler.transformSync(out)).not.toThrow();
      expect({ name, marks: out.split(GLSL_TAG).length }).toEqual({ name, marks: text.split(GLSL_TAG).length });
      expect({ name, again: stripGlslTemplates(out) === out }).toEqual({ name, again: true });
      modules++;
      saved += text.length - out.length;
    }
    // (A glob that finds nothing would pass: the shaders are there, and their comments are a good part of them.)
    expect(modules).toBeGreaterThan(60);
    expect(saved).toBeGreaterThan(100_000);
  });
});

describe("the programs of a production build", () => {
  const dir = mkdtempSync(join(tmpdir(), "scrim-glsl-strip-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  /** Each distinct shader text as the tests (and the dev server) have it, with the text a production bundle makes of it. */
  const pairs: { name: string; dev: string; prod: string }[] = [];

  beforeAll(async () => {
    // Bundled as production bundles the game (tools/build-game.ts), and run: what the page would hand the GPU.
    const built = await Bun.build({ entrypoints: [join(import.meta.dir, "program-sets.ts")], outdir: dir, target: "bun", ...productionBundle() });
    expect(built.success).toBe(true);
    const bundled = (await import(join(dir, "program-sets.js"))) as { shaderSources(): ShaderSource[] };
    const [dev, prod] = [shaderSources(), bundled.shaderSources()];
    expect(prod.map((s) => s.name)).toEqual(dev.map((s) => s.name));
    const seen = new Set<string>();
    dev.forEach((s, i) => {
      if (seen.has(s.source)) return;
      seen.add(s.source);
      pairs.push({ name: s.name, dev: s.source, prod: prod[i]!.source });
    });
  });

  test("both backends' programs are there, and none has a comment left", () => {
    expect(pairs.length).toBeGreaterThan(80);
    for (const backend of ["fxc ", "whole "]) expect(pairs.some((p) => p.name.startsWith(backend))).toBe(true);
    expect(pairs.filter((p) => /\/\/|\/\*/.test(p.prod)).map((p) => p.name)).toEqual([]);
    const bytes = (pick: (p: { dev: string; prod: string }) => string): number => pairs.reduce((n, p) => n + pick(p).length, 0);
    expect(bytes((p) => p.prod)).toBeLessThan(bytes((p) => p.dev) * 0.8);
  });

  test("every shader is the same text with its comments and blank lines gone, and starts with its #version line", () => {
    expect(pairs.filter((p) => stripGlsl(p.prod) !== stripGlsl(p.dev)).map((p) => p.name)).toEqual([]);
    expect(pairs.filter((p) => !p.prod.startsWith("#version 300 es\n")).map((p) => p.name)).toEqual([]);
  });

  test("every shader gives the compiler the same tokens after the preprocessor", () => {
    expect(pairs.filter((p) => tokens(p.prod) !== tokens(p.dev)).map((p) => p.name)).toEqual([]);
  });

  test("every shader reads the same features, and its variant without them is the same shader too", () => {
    let variants = 0;
    for (const p of pairs) {
      const reads = featuresRead(p.dev);
      expect({ name: p.name, reads: featuresRead(p.prod) }).toEqual({ name: p.name, reads });
      if (reads.length === 0) continue;
      variants++;
      expect({ name: p.name, same: tokens(withoutFeatures(p.prod, reads)) === tokens(withoutFeatures(p.dev, reads)) }).toEqual({ name: p.name, same: true });
    }
    expect(variants).toBeGreaterThan(5);
  });
});
