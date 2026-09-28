/**
 * Fonts (ui track): the page ships only the faces it uses, woff2 only. The
 * bundler inlines every font the CSS references as base64, so a WOFF fallback
 * (or a weight nobody uses) is dead weight on the render-blocking stylesheet.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = join(import.meta.dir, "../src");
const CSS_FILES = [join(SRC, "styles.css"), ...readdirSync(join(SRC, "ui/css")).map((f) => join(SRC, "ui/css", f))];
const css = CSS_FILES.map((f) => readFileSync(f, "utf8")).join("\n");

interface Face {
  family: string;
  weight: number;
  src: string;
}

const faces: Face[] = [...css.matchAll(/@font-face\s*{([^}]*)}/g)].map((m) => {
  const body = m[1]!;
  return {
    family: /font-family:\s*"?([^";]+)"?/.exec(body)![1]!,
    weight: Number(/font-weight:\s*(\d+)/.exec(body)![1]),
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
    const declared = new Set(faces.map((f) => f.weight));
    for (const w of used) expect(declared.has(w)).toBe(true);
    for (const w of declared) expect(used.has(w)).toBe(true);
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
