/**
 * Unit tests for Creator Pack Scaffolding CLI (`tools/create-pack.ts`) & Pack Validator (`tools/check-pack.ts`).
 *
 * Covers:
 * - Scaffolding every curated template (`minimal`, `surface-hud`, `stealth`, `content-pack`)
 * - Validating every scaffolded package end-to-end (manifest, scripts, data, maps, UI, dry-run `.scrimpack`)
 * - CLI argument parsing (`parseCreateArgs`) and `--force` overwrite protection
 * - Beginner-friendly error & warning reporting on invalid packages
 */
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkPackageDir, formatCheckReport } from "../tools/check-pack";
import { parseCreateArgs, scaffoldPackage, TEMPLATE_NAMES } from "../tools/create-pack";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("Creator Pack CLI argument parsing (tools/create-pack.ts)", () => {
  test("parses help, list, validate, create flags, and rejects unknown options", () => {
    expect(parseCreateArgs([])).toEqual({ action: "help" });
    expect(parseCreateArgs(["--help"])).toEqual({ action: "help" });
    expect(parseCreateArgs(["--list"])).toEqual({ action: "list" });

    expect(parseCreateArgs(["--validate", "addons/my-game", "--json"])).toEqual({
      action: "validate",
      target: "addons/my-game",
      json: true,
    });

    const created = parseCreateArgs([
      "neon-stealth",
      "--template=stealth",
      "--dir=/tmp/packs",
      "--title=Neon Stealth",
      "--author=Ada",
      "--map=depot",
      "--force",
      "--no-types",
    ]);
    expect(created).toEqual({
      action: "create",
      options: {
        name: "neon-stealth",
        template: "stealth",
        parentDir: "/tmp/packs",
        title: "Neon Stealth",
        author: "Ada",
        map: "depot",
        force: true,
        includeTypes: false,
      },
    });

    const badTemplate = parseCreateArgs(["my-mod", "--template=nonexistent"]);
    expect(badTemplate.action).toBe("error");
    expect(parseCreateArgs(["--unknown-flag"]).action).toBe("error");
    expect(parseCreateArgs(["--validate"]).action).toBe("error");
  });
});

describe("Scaffolding every curated template + end-to-end validation", () => {
  for (const template of TEMPLATE_NAMES) {
    test(`scaffolds "${template}" template and passes pack:check with 0 errors & 0 warnings`, async () => {
      const root = makeTempDir(`scrim-tpl-${template}-`);
      const res = scaffoldPackage({
        name: `demo-${template}`,
        template,
        parentDir: root,
        author: "Ada",
        includeTypes: true,
      });

      expect(res.id).toBe(`demo-${template}`);
      expect(res.template).toBe(template);
      expect(existsSync(join(res.dir, "scrim.json"))).toBe(true);
      expect(existsSync(join(res.dir, "scripts", "game.ts"))).toBe(true);
      expect(existsSync(join(res.dir, "scrim.d.ts"))).toBe(true);
      if (template === "surface-hud") {
        expect(existsSync(join(res.dir, "scrim-ui.d.ts"))).toBe(true);
        expect(existsSync(join(res.dir, "ui", "index.html"))).toBe(true);
        expect(existsSync(join(res.dir, "ui", "main.ts"))).toBe(true);
      }
      if (template === "content-pack") {
        expect(existsSync(join(res.dir, "maps", "arena.scrimmap.json"))).toBe(true);
        expect(existsSync(join(res.dir, "data", "items.json"))).toBe(true);
        expect(existsSync(join(res.dir, "data", "models.json"))).toBe(true);
      }

      const report = await checkPackageDir(res.dir);
      expect(report.errors).toEqual([]);
      expect(report.warnings).toEqual([]);
      expect(report.ok).toBe(true);
      expect(report.bundle).toBeDefined();
      expect(report.bundle!.files.some((f) => f.startsWith("scripts/"))).toBe(false);
      // IDE files (tsconfig.json, scrim.d.ts, scrim-ui.d.ts) must never leak into .scrimpack
      expect(report.bundle!.files.some((f) => f.endsWith(".d.ts") || f.endsWith("tsconfig.json"))).toBe(false);
      if (template === "surface-hud") {
        expect(report.bundle!.files).toContain("ui/index.html");
        expect(report.bundle!.files).toContain("ui/main.js");
      }
      expect(formatCheckReport(report)).toContain("PASS");
    });
  }

  test("refuses to overwrite existing folder unless --force is passed", () => {
    const root = makeTempDir("scrim-force-");
    const first = scaffoldPackage({ name: "my-mode", parentDir: root, includeTypes: false });
    expect(() => scaffoldPackage({ name: "my-mode", parentDir: root, includeTypes: false })).toThrow(/already exists/i);
    const second = scaffoldPackage({ name: "my-mode", parentDir: root, force: true, title: "Updated Mode", includeTypes: false });
    expect(second.dir).toBe(first.dir);
    expect(readFileSync(join(second.dir, "scrim.json"), "utf8")).toContain("Updated Mode");
  });
});

describe("Pack validator (tools/check-pack.ts) error & warning diagnostics", () => {
  test("reports missing directory and missing scrim.json cleanly", async () => {
    const missing = await checkPackageDir(join(tmpdir(), "scrim-does-not-exist-999999"));
    expect(missing.ok).toBe(false);
    expect(missing.errors[0]?.code).toBe("dir-missing");

    const emptyDir = makeTempDir("scrim-empty-");
    const noManifest = await checkPackageDir(emptyDir);
    expect(noManifest.ok).toBe(false);
    expect(noManifest.errors[0]?.code).toBe("manifest-missing");
  });

  test("flags disallowed script imports, syntax errors, and determinism warnings", async () => {
    const root = makeTempDir("scrim-bad-script-");
    const res = scaffoldPackage({ name: "bad-script", parentDir: root, includeTypes: false });
    writeFileSync(
      join(res.dir, "scripts", "game.ts"),
      `import { readFileSync } from "node:fs";\nconst r = Math.random();\nconst c = Math.cos(r);\nreadFileSync("x");\n`,
      "utf8",
    );

    const report = await checkPackageDir(res.dir);
    expect(report.ok).toBe(false);
    expect(report.errors.some((e) => e.code === "script-import-disallowed")).toBe(true);
    expect(report.warnings.some((w) => w.code === "script-nondeterministic")).toBe(true);
    expect(report.warnings.some((w) => w.code === "script-transcendental-math")).toBe(true);
  });

  test("flags unknown built-in maps, broken data JSON, missing UI refs, and external URLs", async () => {
    const root = makeTempDir("scrim-bad-assets-");
    const pkgDir = join(root, "broken-pack");
    mkdirSync(join(pkgDir, "scripts"), { recursive: true });
    mkdirSync(join(pkgDir, "data"), { recursive: true });
    mkdirSync(join(pkgDir, "ui"), { recursive: true });

    writeFileSync(
      join(pkgDir, "scrim.json"),
      JSON.stringify({
        id: "broken-pack",
        title: "Broken Pack",
        version: "1.0.0",
        map: "no-such-map",
        scripts: ["scripts/game.ts", "scripts/missing.ts"],
        data: { items: "data/items.json" },
        ui: { entry: "ui/index.html" },
      }),
      "utf8",
    );
    writeFileSync(join(pkgDir, "scripts", "game.ts"), `import { log } from "scrim";\nlog("ok");\n`, "utf8");
    writeFileSync(join(pkgDir, "data", "items.json"), `{ "items": [ { "id": "BAD ID!!" } ] }`, "utf8");
    writeFileSync(
      join(pkgDir, "ui", "index.html"),
      `<!doctype html><link rel="stylesheet" href="https://cdn.example.com/app.css"><script src="./missing.js"></script>`,
      "utf8",
    );

    const report = await checkPackageDir(pkgDir);
    expect(report.ok).toBe(false);
    const errCodes = new Set(report.errors.map((e) => e.code));
    const warnCodes = new Set(report.warnings.map((w) => w.code));
    expect(errCodes.has("map-unknown")).toBe(true);
    expect(errCodes.has("script-missing")).toBe(true);
    expect(errCodes.has("data-items-invalid")).toBe(true);
    expect(errCodes.has("ui-ref-missing")).toBe(true);
    expect(warnCodes.has("ui-external-url")).toBe(true);
    expect(warnCodes.has("manifest-no-author")).toBe(true);
    expect(warnCodes.has("manifest-no-blurb")).toBe(true);
  });
});
