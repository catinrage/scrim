/**
 * Fonts (ui track): the page ships only the faces it uses, woff2 only. The
 * bundler inlines every font the CSS references as base64, so a WOFF fallback
 * (or a weight nobody uses) is dead weight on the render-blocking stylesheet.
 * A variable face (the shell's Tektur: one file for its weights and widths)
 * declares the range of weights it holds.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = join(import.meta.dir, "../src");
/** Where the page's stylesheets are: the HUD's and the menus', and the UI kit's. */
const CSS_DIRS = ["ui/css", "ui/kit"];
const CSS_FILES = [
  join(SRC, "styles.css"),
  ...CSS_DIRS.flatMap((dir) =>
    readdirSync(join(SRC, dir))
      .filter((f) => f.endsWith(".css"))
      .map((f) => join(SRC, dir, f)),
  ),
];
const css = CSS_FILES.map((f) => readFileSync(f, "utf8")).join("\n");

interface Face {
  family: string;
  /** The weights it holds: one (min = max), or a variable face's range. */
  min: number;
  max: number;
  src: string;
}

const faces: Face[] = [...css.matchAll(/@font-face\s*{([^}]*)}/g)].map((m) => {
  const body = m[1]!;
  const weight = /font-weight:\s*(\d+)(?:\s+(\d+))?/.exec(body)!;
  return {
    family: /font-family:\s*"?([^";]+)"?/.exec(body)![1]!,
    min: Number(weight[1]),
    max: Number(weight[2] ?? weight[1]),
    src: /src:\s*([^;]+);/.exec(body)![1]!,
  };
});

describe("fonts", () => {
  test("every face is a local woff2 file that exists, with no WOFF fallback and no package import", () => {
    expect(faces.length).toBeGreaterThan(0);
    expect(/@import\s+["']@fontsource/.test(css)).toBe(false);
    for (const f of faces) {
      const urls = [...f.src.matchAll(/url\("?([^")]+)"?\)/g)].map((m) => m[1]!);
      expect(urls).toHaveLength(1);
      expect(urls[0]!.endsWith(".woff2")).toBe(true);
      expect(f.src).not.toContain("format(\"woff\")");
      expect(existsSync(join(SRC, urls[0]!))).toBe(true);
    }
  });

  test("every weight the CSS asks for has a face, and every face is asked for", () => {
    const used = new Set([...css.replace(/@font-face\s*{[^}]*}/g, "").matchAll(/font-weight:\s*(\d+)/g)].map((m) => Number(m[1])));
    used.add(300); // body text (Jost's default weight here)
    const holds = (f: Face, w: number): boolean => w >= f.min && w <= f.max;
    for (const w of used) expect({ weight: w, declared: faces.some((f) => holds(f, w)) }).toEqual({ weight: w, declared: true });
    for (const f of faces) expect({ face: `${f.family} ${f.min}–${f.max}`, used: [...used].some((w) => holds(f, w)) }).toEqual({ face: `${f.family} ${f.min}–${f.max}`, used: true });
  });

  test("every face is set in a stylesheet by its family, and the only fonts in ui/fonts are the faces' own", () => {
    const rules = css.replace(/@font-face\s*{[^}]*}/g, "");
    for (const family of new Set(faces.map((f) => f.family))) expect({ family, set: rules.includes(`"${family}"`) }).toEqual({ family, set: true });
    const files = readdirSync(join(SRC, "ui/fonts")).filter((f) => f.endsWith(".woff2"));
    const referenced = faces.map((f) => /url\("?([^")]+)"?\)/.exec(f.src)![1]!.split("/").pop()!);
    expect(files.sort()).toEqual([...referenced].sort());
    // Each family's licence text lies beside its files.
    for (const family of new Set(faces.map((f) => f.family))) expect({ family, licence: existsSync(join(SRC, "ui/fonts", `${family.toUpperCase()}-OFL.txt`)) }).toEqual({ family, licence: true });
  });

  test("the bundled stylesheet inlines only woff2 faces", async () => {
    const out = await Bun.build({ entrypoints: [join(SRC, "styles.css")], minify: true });
    expect(out.success).toBe(true);
    const text = (await Promise.all(out.outputs.map((o) => o.text()))).join("");
    const fonts = [...text.matchAll(/data:font\/([a-z0-9]+)/g)].map((m) => m[1]);
    expect(fonts.length).toBe(faces.length);
    expect(fonts.every((f) => f === "woff2")).toBe(true);
  });
});
