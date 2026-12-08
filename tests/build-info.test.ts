/**
 * A build's number (src/core/build-info.ts, tools/build-info.ts): the version, the commit and the day, written into
 * a production bundle as it is made and read back there; "dev" wherever nothing was written — the dev server, and
 * here.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BUILD, buildLabel, parseBuild, type BuildInfo } from "../src/core/build-info";
import { versionLine } from "../src/ui/shell/shell";
import { buildDefine, builtAt, readBuildInfo, readPackage, treeCommit } from "../tools/build-info";

const SAMPLE: BuildInfo = { version: "0.1.0", commit: "2bbbe544", built: "2026-10-02 11:08" };

describe("a build's number", () => {
  test("as it is shown: the version, the commit and the day — the minute too where two builds of a day must be told apart; \"dev\" for none", () => {
    expect(buildLabel(SAMPLE)).toBe("0.1.0 (2bbbe544, 2026-10-02)");
    expect(buildLabel(SAMPLE, true)).toBe("0.1.0 (2bbbe544, 2026-10-02 11:08 UTC)");
    expect(buildLabel({ ...SAMPLE, commit: "2bbbe544+" })).toBe("0.1.0 (2bbbe544+, 2026-10-02)");
    expect([buildLabel(null), buildLabel(null, true)]).toEqual(["dev", "dev"]);
  });

  test("it is read from the text a build wrote, and from nothing else", () => {
    expect(parseBuild(JSON.stringify(SAMPLE))).toEqual(SAMPLE);
    // (Only its own fields: what else a file holds is not a build's number.)
    expect(parseBuild(JSON.stringify({ ...SAMPLE, more: 1 }))).toEqual(SAMPLE);
    for (const not of [null, undefined, "", "dev", "{", "null", "[]", JSON.stringify({ version: "0.1.0" }), JSON.stringify({ ...SAMPLE, built: 5 })]) expect(parseBuild(not)).toBeNull();
  });

  test("nothing is written in here, nor on the dev server: the menu's version line says dev, and names the content instead", () => {
    expect(BUILD).toBeNull();
    expect(versionLine(false)).toMatch(/^Scrim dev · Dev · Content [0-9A-F]{8} · Web$/);
  });

  test("a build's version line is its number, Dev tag on dev builds, and where it runs — short enough for one line beside the widest key hints", () => {
    expect(versionLine(true, SAMPLE, false)).toBe("Scrim 0.1.0 (2bbbe544, 2026-10-02) · Desktop");
    expect(versionLine(false, SAMPLE, false)).toBe("Scrim 0.1.0 (2bbbe544, 2026-10-02) · Web");
    expect(versionLine(true, SAMPLE, true)).toBe("Scrim 0.1.0 (2bbbe544, 2026-10-02) · Dev · Desktop");
    expect(versionLine(false, SAMPLE, true)).toBe("Scrim 0.1.0 (2bbbe544, 2026-10-02) · Dev · Web");
    // The menu's foot holds 58 characters of it beside the setup level's four hints (measured at 1280 px: 523 px of
    // 9 px letters); a longer line wraps there. The longest: the desktop app's, built from a tree with changes.
    for (const line of [versionLine(true, { ...SAMPLE, commit: "2bbbe544+" }, true), versionLine(true, { ...SAMPLE, commit: "2bbbe544+" }, false), versionLine(true)]) expect({ line, fits: line.length <= 58 }).toEqual({ line, fits: true });
  });
});

describe("the number of a build made now (tools/build-info.ts)", () => {
  test("package.json's version, the tree's commit, the time to the minute in UTC", async () => {
    const info = await readBuildInfo(undefined, new Date(Date.UTC(2026, 9, 2, 11, 8, 59)));
    const pkg = await readPackage();
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
    expect(info.version).toBe(pkg.version!);
    expect(info.commit).toMatch(/^([0-9a-f]{7,40}\+?|unknown)$/);
    expect(info.commit).toBe(await treeCommit());
    expect(info.built).toBe("2026-10-02 11:08");
    expect(builtAt(new Date(Date.UTC(2027, 0, 9, 4, 5)))).toBe("2027-01-09 04:05");
  });

  test("outside a repository the commit is unknown, and the build is still numbered", async () => {
    expect(await treeCommit(tmpdir())).toBe("unknown");
  });

  describe("in a bundle", () => {
    const dir = mkdtempSync(join(tmpdir(), "scrim-build-info-"));
    afterAll(() => rmSync(dir, { recursive: true, force: true }));
    const bundle = async (name: string, define: Record<string, string>): Promise<{ BUILD: BuildInfo | null }> => {
      const built = await Bun.build({ entrypoints: [join(import.meta.dir, "../src/core/build-info.ts")], outdir: dir, naming: `${name}.js`, target: "bun", minify: true, define });
      expect(built.success).toBe(true);
      return (await import(join(dir, `${name}.js`))) as { BUILD: BuildInfo | null };
    };

    test("what the bundler defines is what the bundle's modules read", async () => {
      expect((await bundle("stamped", buildDefine(SAMPLE))).BUILD).toEqual(SAMPLE);
      // The number is in the bundle's text: nothing is asked of the page or the process it runs in.
      expect(await Bun.file(join(dir, "stamped.js")).text()).toContain("2bbbe544");
    });

    test("a bundle made with nothing defined is a dev build", async () => {
      expect((await bundle("plain", {})).BUILD).toBeNull();
    });
  });
});
