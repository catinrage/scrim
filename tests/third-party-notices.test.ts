/**
 * The third-party notices (THIRD-PARTY-NOTICES.md: kept by hand) against what a build bundles: the notices the
 * fdlibm port keeps in its sources, each font the stylesheets bundle with its licence, Electron's licence, every
 * runtime dependency of package.json — and the game's own copyright line, which has one definition
 * (tools/copyright.ts: package.json's `author`) and is written into the file's header as a build ships it.
 *
 * A failure here names what has no entry: add it to THIRD-PARTY-NOTICES.md (a font: a `### <Family>` heading under
 * "Fonts", with the copyright lines of its licence file in src/ui/fonts).
 */
import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { exeDetails } from "../desktop/stage";
import { readPackage } from "../tools/build-info";
import { COPYRIGHT_YEAR, copyrightHolder, copyrightLine, DEFAULT_HOLDER } from "../tools/copyright";
import { COPYRIGHT_MARK, NOTICES_FILE, shippedNotices, stampNotices } from "../tools/notices";

const ROOT = join(import.meta.dir, "..");
const SRC = join(ROOT, "src");
const NOTICES = readFileSync(join(ROOT, NOTICES_FILE), "utf8");
/** Text with its line breaks and runs of spaces as single spaces: a notice is the same however it is wrapped. */
const flat = (text: string): string => text.replace(/\s+/g, " ").trim();
const FLAT = flat(NOTICES);

/** A section of the notices by its heading (`level` #s): its text to the next heading of that level or above. */
function section(title: string, level = 2, within = NOTICES): string | null {
  const lines = within.split("\n");
  const start = lines.findIndex((l) => l === `${"#".repeat(level)} ${title}`);
  if (start < 0) return null;
  const end = lines.findIndex((l, i) => i > start && /^#{1,6} /.test(l) && l.indexOf(" ") <= level);
  return lines.slice(start + 1, end < 0 ? undefined : end).join("\n");
}

/** The headings one level under a section: its entries. */
const entries = (text: string, level: number): string[] => text.split("\n").filter((l) => l.startsWith(`${"#".repeat(level)} `)).map((l) => l.slice(level + 1));

describe("the fdlibm port (src/core/smath)", () => {
  /** The paragraphs of a module's header that are a notice: a copyright, a permission, a credit. */
  function noticesOf(source: string): string[] {
    const header = /^\/\*\*([\s\S]*?)\*\//.exec(source)?.[1] ?? "";
    const text = header.split("\n").map((l) => l.replace(/^\s*\* ?/, "")).join("\n");
    return text
      .split(/\n\s*\n|\n=+\n/)
      .map((p) => flat(p.replace(/^=+$/gm, "")))
      .filter((p) => /Copyright|Permission to use|ptimized by/.test(p));
  }

  test("every notice its modules keep is reproduced: Sun's, of each file ported, and who optimised them", async () => {
    const files = ["core/smath.ts", ...(await Array.fromAsync(new Glob("core/smath/*.ts").scan(SRC))).map((p) => p.replaceAll("\\", "/"))];
    const missing: string[] = [];
    let kept = 0;
    for (const file of files) {
      for (const notice of noticesOf(await Bun.file(join(SRC, file)).text())) {
        kept++;
        if (!FLAT.includes(notice)) missing.push(`src/${file}: "${notice}"`);
      }
    }
    // (A glob that finds nothing would pass: the port is six modules, each with Sun's notice.)
    expect(files.length).toBeGreaterThanOrEqual(6);
    expect(kept).toBeGreaterThanOrEqual(10);
    expect(missing).toEqual([]);
    expect(section("fdlibm")).toContain("Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.");
  });

  test("the rule reads a header's notices, and nothing else of it", () => {
    const source = "/**\n * What it does.\n *\n * ====================================================\n * Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.\n *\n * Developed at SunSoft, a Sun Microsystems, Inc. business.\n * Permission to use, copy, modify, and distribute this\n * software is freely granted, provided that this notice\n * is preserved.\n * ====================================================\n *\n * e_rem_pio2.c was optimized by Bruce D. Evans.\n */\nexport {};\n";
    expect(noticesOf(source)).toEqual([
      "Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.",
      "Developed at SunSoft, a Sun Microsystems, Inc. business. Permission to use, copy, modify, and distribute this software is freely granted, provided that this notice is preserved.",
      "e_rem_pio2.c was optimized by Bruce D. Evans.",
    ]);
  });
});

describe("the bundled fonts (src/ui/fonts)", () => {
  const FONTS = join(SRC, "ui/fonts");
  /** Each font file a stylesheet bundles, with the family its @font-face gives it. */
  const families = new Map<string, string>();
  for (const path of new Glob("**/*.css").scanSync(SRC)) {
    for (const [, body] of readFileSync(join(SRC, path), "utf8").matchAll(/@font-face\s*{([^}]*)}/g)) {
      const family = /font-family:\s*"?([^";]+)"?/.exec(body!)?.[1]?.trim();
      for (const [, url] of body!.matchAll(/url\("?([^")]+)"?\)/g)) if (family) families.set(url!.split("/").pop()!, family);
    }
  }
  const files = readdirSync(FONTS).filter((f) => /\.(woff2?|ttf|otf)$/.test(f)).sort();
  const licenceOf = (family: string): string => join(FONTS, `${family.toUpperCase()}-OFL.txt`);
  /** A licence file's own notice: what stands before the licence's text (the copyright lines, the reserved names). */
  const noticeOf = (licence: string): string[] => {
    const text = readFileSync(licence, "utf8");
    return text.slice(0, text.indexOf("This Font Software is licensed")).split("\n").map((l) => l.trim()).filter(Boolean);
  };
  const fonts = section("Fonts") ?? "";

  test("every font file has its entry: its family's heading, with its licence file's copyright lines under it", () => {
    expect(files.length).toBeGreaterThan(0);
    const missing: string[] = [];
    for (const file of files) {
      const family = families.get(file);
      if (!family) {
        missing.push(`src/ui/fonts/${file}: no @font-face of any stylesheet names it, so its family is not known`);
        continue;
      }
      const entry = section(family, 3, fonts);
      if (entry === null) missing.push(`src/ui/fonts/${file}: no entry for ${family} (a "### ${family}" heading under "## Fonts" in ${NOTICES_FILE}, with the copyright lines of src/ui/fonts/${family.toUpperCase()}-OFL.txt)`);
      else if (!existsSync(licenceOf(family))) missing.push(`src/ui/fonts/${file}: ${family} has no licence file (src/ui/fonts/${family.toUpperCase()}-OFL.txt)`);
      else for (const line of noticeOf(licenceOf(family))) if (!entry.includes(line)) missing.push(`src/ui/fonts/${file}: the entry for ${family} lacks its licence's line "${line}"`);
    }
    expect(missing).toEqual([]);
  });

  test("every entry is a font that is bundled: none for a face that left", () => {
    const bundled = new Set(files.map((f) => families.get(f)));
    expect(entries(fonts, 3).filter((family) => !bundled.has(family))).toEqual([]);
    expect(entries(fonts, 3).length).toBeGreaterThanOrEqual(3);
  });

  test("the licence each font is under is reproduced: the SIL Open Font License 1.1, as its licence file has it", () => {
    const ofl = flat(section("SIL Open Font License") ?? "");
    expect(ofl).toContain("SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007");
    for (const family of new Set(families.values())) {
      // (A family with no licence file is named by the test above.)
      if (!existsSync(licenceOf(family))) continue;
      const text = readFileSync(licenceOf(family), "utf8");
      const licence = flat(text.slice(text.indexOf("SIL OPEN FONT LICENSE Version 1.1")));
      expect({ family, reproduced: ofl.includes(licence) }).toEqual({ family, reproduced: true });
    }
  });
});

describe("Electron, Chromium and the runtime dependencies", () => {
  test("Electron's licence is reproduced as the package has it, and the notices say where the app carries Chromium's", () => {
    const licence = flat(readFileSync(join(ROOT, "node_modules/electron/LICENSE"), "utf8"));
    expect(flat(section("Electron") ?? "")).toContain(licence);
    expect(section("Chromium")).toContain("LICENSES.chromium.html");
    expect(section("Electron")).toContain("`LICENSE`");
  });

  test("every runtime dependency of package.json has its section; what builds the game is not shipped, and is named as such", async () => {
    const pkg = await readPackage();
    const titles = entries(NOTICES, 2).map((t) => t.toLowerCase());
    // What ships of the dependencies: everything the game runs with (none today), and Electron, which the app is built on.
    const shipped = [...Object.keys(pkg.dependencies ?? {}), "electron"];
    expect(shipped.filter((name) => !titles.includes(name.toLowerCase()))).toEqual([]);
    expect(Object.keys(pkg.devDependencies ?? {})).toContain("electron");
  });
});

describe("the game's own copyright line (tools/copyright.ts)", () => {
  test("one definition: the year, and package.json's author — the Scrim authors until it names someone", () => {
    expect([COPYRIGHT_YEAR, DEFAULT_HOLDER]).toEqual([2026, "the Scrim authors"]);
    for (const unset of [undefined, "", "   ", {}, { name: "" }]) expect(copyrightLine(unset)).toBe("© 2026 the Scrim authors");
    expect(copyrightLine("Jane Doe")).toBe("© 2026 Jane Doe");
    expect(copyrightLine("Jane Doe <jane@example.com> (https://example.com)")).toBe("© 2026 Jane Doe");
    expect(copyrightLine({ name: "Night Yard Games" })).toBe("© 2026 Night Yard Games");
    expect(copyrightHolder("  Jane   Doe ")).toBe("Jane Doe");
  });

  test("the exe's details carry it: its company name is the holder, its legal copyright the line", () => {
    const build = { version: "0.1.0", commit: "2bbbe544", built: "2026-10-02 11:08" };
    expect(exeDetails(build, "")).toEqual({ appVersion: "0.1.0", appCopyright: "© 2026 the Scrim authors", win32metadata: { CompanyName: "the Scrim authors", ProductName: "Scrim", FileDescription: "Scrim", InternalName: "Scrim" } });
    const named = exeDetails(build, "Jane Doe <jane@example.com>");
    expect([named.appCopyright, named.win32metadata.CompanyName]).toEqual(["© 2026 Jane Doe", "Jane Doe"]);
  });

  test("package.json is UNLICENSED and the root LICENSE reserves all rights to catinrage", async () => {
    const pkg = await readPackage();
    expect(pkg.license).toBe("UNLICENSED");
    expect(copyrightLine(pkg.author)).toBe("© 2026 catinrage");
    expect(readdirSync(ROOT).filter((f) => /^(licen[cs]e|copying|unlicense)(\.|$)/i.test(f))).toEqual(["LICENSE"]);
    const license = readFileSync(join(ROOT, "LICENSE"), "utf8");
    expect(license).toContain("Copyright (c) 2026 catinrage");
    expect(license).toContain("All Rights Reserved");
    for (const oss of ["MIT License", "Apache License", "GNU General Public License"]) expect(license).not.toContain(oss);
  });

  test("the notices' header holds the mark the line is written at, once — and no line of its own", () => {
    expect(NOTICES.split(COPYRIGHT_MARK).length - 1).toBe(1);
    expect(NOTICES.split("\n").slice(0, 6)).toContain(`Scrim — ${COPYRIGHT_MARK}`);
    // (Every "©" and "Copyright" in the file is a third party's: the game's own line is not written twice.)
    expect(NOTICES).not.toContain("©");
    expect(NOTICES).not.toContain(DEFAULT_HOLDER);
  });

  test("as a build ships them, the notices carry the line and no note to their keeper", async () => {
    const pkg = await readPackage();
    const shipped = await shippedNotices();
    expect(shipped.split("\n").slice(0, 4)).toEqual(["# Third-party notices", "", `Scrim — ${copyrightLine(pkg.author)}`, ""]);
    expect(shipped).not.toContain(COPYRIGHT_MARK);
    expect(shipped).not.toContain("<!--");
    // Nothing else is changed: every notice is still there.
    expect(flat(shipped)).toContain(flat(section("fdlibm")!));
    expect(stampNotices(`# T\n<!-- a note -->\n${COPYRIGHT_MARK}\nrest\n`, "© 2026 Jane Doe")).toBe("# T\n© 2026 Jane Doe\nrest\n");
    expect(() => stampNotices("# T\nrest\n", "x")).toThrow(/once/);
    expect(() => stampNotices(`${COPYRIGHT_MARK}\n${COPYRIGHT_MARK}\n`, "x")).toThrow(/2 times/);
    // A mark inside a note is no mark: the line would be dropped with the note, and nobody told.
    expect(() => stampNotices(`# T\n<!-- Scrim — ${COPYRIGHT_MARK} -->\nrest\n`, "x")).toThrow(/0 times/);
  });
});
