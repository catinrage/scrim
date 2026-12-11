/**
 * Unit tests for Scrim Tools creator ergonomics (`src/tools-app/pack-validator.ts` &
 * starter templates in `src/tools-app/project-factory.ts`).
 */
import { describe, expect, test } from "bun:test";
import { MemoryProjectStore, type ToolsPackageFiles } from "../src/tools-app/bridge";
import { packAddonClientBundle } from "../src/tools-app/pack-tab";
import { validateToolsProject } from "../src/tools-app/pack-validator";
import {
  buildNewProjectFiles,
  createProjectWorkflow,
  STUDIO_TEMPLATE_OPTIONS,
  type StudioStarterTemplate,
} from "../src/tools-app/project-factory";

describe("Scrim Tools pre-export validation checklist (src/tools-app/pack-validator.ts)", () => {
  test("passes cleanly on every starter template created via buildNewProjectFiles", async () => {
    for (const opt of STUDIO_TEMPLATE_OPTIONS) {
      const { files } = buildNewProjectFiles({
        id: `test-${opt.id}`,
        title: `Test ${opt.id}`,
        author: "Ada",
        baseMode: "tdm",
        startingMap: "dust-yard",
        template: opt.id,
      });

      const report = validateToolsProject(files);
      expect(report.ready).toBe(true);
      expect(report.errors).toBe(0);
      expect(report.warnings).toBe(0);

      // Every template must also pack cleanly into a client-safe .scrimpack with 0 scripts leaked
      const packed = await packAddonClientBundle(files);
      expect(packed.ok).toBe(true);
      if (packed.ok) {
        expect(packed.scriptsExcludedConfirmed).toBe(true);
        if (opt.id === "surface-hud") {
          expect(packed.entries.some((e) => e.path === "ui/index.html")).toBe(true);
          expect(packed.entries.some((e) => e.path === "ui/main.js")).toBe(true);
        }
        if (opt.id === "content-pack") {
          expect(packed.entries.some((e) => e.path === "data/items.json")).toBe(true);
          expect(packed.entries.some((e) => e.path === "data/models.json")).toBe(true);
        }
      }
    }
  });

  test("surfaces actionable warnings for missing metadata and external UI URLs", () => {
    const { files } = buildNewProjectFiles({
      id: "warn-pack",
      title: "Warn Pack",
      baseMode: "tdm",
      startingMap: "dust-yard",
      template: "surface-hud",
    });
    const withExternal: ToolsPackageFiles = {
      ...files,
      uiSources: {
        ...files.uiSources,
        "ui/index.html": `<!doctype html><link rel="stylesheet" href="https://cdn.example.com/a.css"><script src="./main.js"></script>`,
      },
    };

    const report = validateToolsProject(withExternal);
    expect(report.ready).toBe(true);
    expect(report.warnings).toBeGreaterThanOrEqual(2);
    expect(report.items.find((i) => i.id === "manifest")?.status).toBe("warn");
    expect(report.items.find((i) => i.id === "ui")?.status).toBe("warn");
  });

  test("catches blocking errors for bad manifest, missing custom map, invalid data JSON, missing scripts, and broken UI refs", () => {
    const badManifest: ToolsPackageFiles = {
      id: "broken",
      dir: "addons/broken",
      manifestJson: "{ not json",
      scripts: [],
    };
    const r1 = validateToolsProject(badManifest);
    expect(r1.ready).toBe(false);
    expect(r1.errors).toBeGreaterThanOrEqual(1);
    expect(r1.items.find((i) => i.id === "manifest")?.status).toBe("error");

    const brokenProject: ToolsPackageFiles = {
      id: "broken-refs",
      dir: "addons/broken-refs",
      manifestJson: JSON.stringify({
        id: "broken-refs",
        title: "Broken Refs",
        author: "Ada",
        blurb: "Has broken references.",
        version: "1.0.0",
        map: "maps/main.scrimmap.json",
        scripts: ["scripts/main.ts"],
        data: { items: "data/items.json" },
        ui: { entry: "ui/index.html" },
      }),
      // mapJson intentionally missing
      itemsJson: "{ bad json",
      scripts: [],
      uiFiles: ["ui/index.html"],
      uiSources: {
        "ui/index.html": `<!doctype html><script src="./nope.js"></script>`,
      },
    };

    const r2 = validateToolsProject(brokenProject);
    expect(r2.ready).toBe(false);
    expect(r2.items.find((i) => i.id === "map")?.status).toBe("error");
    expect(r2.items.find((i) => i.id === "data")?.status).toBe("error");
    expect(r2.items.find((i) => i.id === "scripts")?.status).toBe("error");
    expect(r2.items.find((i) => i.id === "ui")?.status).toBe("error");
  });

  test("creates every StudioStarterTemplate cleanly in MemoryProjectStore via createProjectWorkflow", async () => {
    const memory = new MemoryProjectStore();
    const templates: readonly StudioStarterTemplate[] = ["standard", "surface-hud", "stealth", "content-pack"];
    for (const template of templates) {
      const res = await createProjectWorkflow(
        {
          id: `wf-${template}`,
          title: `Workflow ${template}`,
          author: "Creator",
          baseMode: "tdm",
          startingMap: "dust-yard",
          template,
        },
        memory,
        { bridge: null, tools: null },
      );
      expect(res.ok).toBe(true);
      if (res.ok) {
        const check = validateToolsProject(res.files);
        expect(check.ready).toBe(true);
        expect(check.errors).toBe(0);
      }
    }
  });
});
