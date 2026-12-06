/**
 * Unit tests for Scrim Tools Workshop Studio (`src/tools-app/`):
 * - `?tools` query detection, slugification, and `ToolsBridge` contract binding
 * - Manifest & Rules form round-trip (`manifest-tab.ts`)
 * - Attributes & Teams validation & serialization (`data-tab.ts`)
 * - `.scrimpack` Studio build preview & strict server-script exclusion (`pack-tab.ts`)
 * - Workshop launcher project listing, new-project creation (built-in + Blank Arena), and starter cloning
 */
import { describe, expect, test } from "bun:test";
import type { AddonMeta } from "../src/client/addon-meta";
import type { DesktopBridge } from "../src/client/desktop-bridge";
import { STARTER_CUSTOM_GAMES } from "../src/custom-games/catalog";
import { parseJsonMap } from "../src/maps/json-map";
import { isPackHash, parsePackageManifest } from "../src/packages";
import {
  isToolsQuery,
  MemoryProjectStore,
  slugifyPackageId,
  toolsBridge,
  toolsProjectFromQuery,
  type ToolsBridge,
  type ToolsPackageFiles,
} from "../src/tools-app/bridge";
import {
  attributesToModel,
  availableWeaponsCatalog,
  modelToAttributesJson,
  modelToTeamsJson,
  teamsToModel,
  validateAttributesJson,
  validateTeamsJson,
} from "../src/tools-app/data-tab";
import {
  formatBotsString,
  formToManifestJson,
  manifestToForm,
  parseBotsString,
} from "../src/tools-app/manifest-tab";
import { packAddonClientBundle } from "../src/tools-app/pack-tab";
import {
  BLANK_ARENA_ID,
  buildNewProjectFiles,
  buildStarterCloneFiles,
  cloneStarterWorkflow,
  createProjectWorkflow,
  filterWorkshopPackages,
  startingMapOptions,
} from "../src/tools-app/project-factory";

describe("Scrim Tools query detection & bridge helpers (src/tools-app/bridge.ts)", () => {
  test("detects ?tools query variants accurately and extracts optional project id", () => {
    expect(isToolsQuery(new URLSearchParams(""))).toBe(false);
    expect(isToolsQuery(new URLSearchParams("?editor=1"))).toBe(false);
    expect(isToolsQuery(new URLSearchParams("?tools=0"))).toBe(false);
    expect(isToolsQuery(new URLSearchParams("?tools=false"))).toBe(false);

    expect(isToolsQuery(new URLSearchParams("?tools"))).toBe(true);
    expect(isToolsQuery(new URLSearchParams("?tools=1"))).toBe(true);
    expect(isToolsQuery(new URLSearchParams("?tools=true"))).toBe(true);
    expect(isToolsQuery(new URLSearchParams("?tools=my-arena"))).toBe(true);

    expect(toolsProjectFromQuery(new URLSearchParams("?tools"))).toBeNull();
    expect(toolsProjectFromQuery(new URLSearchParams("?tools=1"))).toBeNull();
    expect(toolsProjectFromQuery(new URLSearchParams("?tools=true"))).toBeNull();
    expect(toolsProjectFromQuery(new URLSearchParams("?tools=my-arena"))).toBe("my-arena");
  });

  test("auto-slugifies titles into valid package IDs and binds desktop tools bridge cleanly", () => {
    expect(slugifyPackageId("Desert Showdown!")).toBe("desert-showdown");
    expect(slugifyPackageId("  My___Arena 2026  ")).toBe("my-arena-2026");
    expect(slugifyPackageId("   ")).toBe("");

    expect(toolsBridge(null)).toBeNull();
    const fakeTools: ToolsBridge = {
      readProject: async () => null,
      writeProjectFile: async () => ({ ok: true }),
      revealProject: async () => true,
      launchTestGame: async () => ({ ok: true, port: 4477, pid: 1234 }),
      stopTestGame: async () => {},
      onTestStatus: () => () => {},
    };
    const fakeDesktop = { tools: fakeTools } as unknown as DesktopBridge;
    expect(toolsBridge(fakeDesktop)).toBe(fakeTools);
  });
});

describe("Manifest & Rules visual form round-trip (src/tools-app/manifest-tab.ts)", () => {
  test("parses and formats bots strings cleanly", () => {
    expect(formatBotsString([4, 4])).toBe("4v4");
    expect(formatBotsString([6])).toBe("6");
    expect(parseBotsString("4v4")).toEqual([4, 4]);
    expect(parseBotsString("3, 3, 2")).toEqual([3, 3, 2]);
    expect(parseBotsString("6")).toEqual([6]);
    expect(parseBotsString("bad")).toBeNull();
    expect(parseBotsString("50v50")).toBeNull();
  });

  test("round-trips scrim.json through form while preserving scripts, data, assets, and advanced rules", () => {
    const initialJson = JSON.stringify(
      {
        id: "desert-ops",
        title: "Desert Ops",
        blurb: "Tactical squad shootout.",
        version: "1.2.0",
        author: "Ada",
        baseMode: "tdm",
        map: "maps/main.scrimmap.json",
        defaultHour: 18,
        defaultWeather: "rain",
        bots: [4, 4],
        maxPlayers: 12,
        rules: {
          friendlyFire: false,
          fogOfWar: true,
          infiniteAmmo: false,
          building: false,
          damageScale: 1.5,
        },
        modeOptions: {
          scoreLimit: 30,
          timeLimit: 600,
          customKnob: 42,
        },
        scripts: ["scripts/main.ts", "scripts/waves.ts"],
        data: {
          attributes: "data/attributes.json",
          teams: "data/teams.json",
        },
      },
      null,
      2,
    );

    const { form, error } = manifestToForm(initialJson, "desert-ops");
    expect(error).toBeUndefined();
    expect(form.title).toBe("Desert Ops");
    expect(form.botsText).toBe("4v4");
    expect(form.defaultHour).toBe(18);
    expect(form.defaultWeather).toBe("rain");
    expect(form.scoreLimit).toBe(30);
    expect(form.timeLimit).toBe(600);
    expect(form.rules).toEqual({
      friendlyFire: false,
      fogOfWar: true,
      infiniteAmmo: false,
      building: false,
    });

    // Mutate form fields and serialize back.
    const edited = {
      ...form,
      title: "Desert Ops Reloaded",
      version: "2.0.0",
      author: "Grace",
      baseMode: "ctf",
      defaultHour: 6.5,
      defaultWeather: "mist" as const,
      botsText: "5v5",
      maxPlayers: 16,
      scoreLimit: 5,
      timeLimit: 900,
      rules: {
        friendlyFire: true,
        fogOfWar: false,
        infiniteAmmo: true,
        building: true,
      },
    };

    const out = formToManifestJson(initialJson, "desert-ops", edited);
    expect(out.ok).toBe(true);
    if (!out.ok) return;

    const reparsed = parsePackageManifest("desert-ops", out.json);
    expect(reparsed.ok).toBe(true);
    if (!reparsed.ok) return;

    expect(reparsed.manifest.title).toBe("Desert Ops Reloaded");
    expect(reparsed.manifest.version).toBe("2.0.0");
    expect(reparsed.manifest.author).toBe("Grace");
    expect(reparsed.manifest.baseMode).toBe("ctf");
    expect(reparsed.manifest.defaultHour).toBe(6.5);
    expect(reparsed.manifest.defaultWeather).toBe("mist");
    expect(reparsed.manifest.bots).toEqual([5, 5]);
    expect(reparsed.manifest.maxPlayers).toBe(16);
    expect(reparsed.manifest.rules?.friendlyFire).toBe(true);
    expect(reparsed.manifest.rules?.fogOfWar).toBe(false);
    expect(reparsed.manifest.rules?.infiniteAmmo).toBe(true);
    expect(reparsed.manifest.rules?.building).toBe(true);
    // Preserved untouched fields!
    expect(reparsed.manifest.rules?.damageScale).toBe(1.5);
    expect(reparsed.manifest.modeOptions).toEqual({ scoreLimit: 5, timeLimit: 900, customKnob: 42 });
    expect(reparsed.manifest.scripts).toEqual(["scripts/main.ts", "scripts/waves.ts"]);
    expect(reparsed.manifest.data).toEqual({ attributes: "data/attributes.json", teams: "data/teams.json" });

    // Invalid bots text fails validation cleanly.
    const badBots = formToManifestJson(initialJson, "desert-ops", { ...edited, botsText: "not-a-roster" });
    expect(badBots.ok).toBe(false);
  });
});

describe("Attributes & Teams validation and serialization (src/tools-app/data-tab.ts)", () => {
  test("validates and round-trips data/attributes.json with player and data-driven weapon overrides", () => {
    const catalog = availableWeaponsCatalog();
    expect(catalog.length).toBeGreaterThan(5);
    const firstWeaponId = catalog[0]!.id;

    const modelRes = attributesToModel(
      JSON.stringify({
        player: { maxHp: 150, armour: 50, speedScale: 1.25, reloadScale: 0.8 },
        weapons: {
          [firstWeaponId]: { damageScale: 1.4, reloadScale: 0.75, magScale: 1.5 },
        },
      }),
    );
    expect(modelRes.ok).toBe(true);
    if (!modelRes.ok) return;

    expect(modelRes.model.player).toEqual({ maxHp: 150, armour: 50, speedScale: 1.25, reloadScale: 0.8 });
    expect(modelRes.model.weapons.length).toBe(1);
    expect(modelRes.model.weapons[0]!.itemId).toBe(firstWeaponId);

    const serialized = modelToAttributesJson(modelRes.model);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;
    expect(serialized.data.player?.maxHp).toBe(150);
    expect(serialized.data.weapons?.[firstWeaponId]?.damageScale).toBe(1.4);

    // Rejects out-of-range speedScale and invalid JSON.
    expect(validateAttributesJson('{"player":{"speedScale":99}}').ok).toBe(false);
    expect(validateAttributesJson("{bad json").ok).toBe(false);
  });

  test("validates and round-trips data/teams.json with names and hex colors", () => {
    const teamsRes = teamsToModel(
      JSON.stringify([
        { index: 0, name: "Vanguard", shortName: "VGD", color: "#E63946" },
        { index: 1, name: "Spectres", shortName: "SPC", color: "#457B9D" },
      ]),
    );
    expect(teamsRes.ok).toBe(true);
    if (!teamsRes.ok) return;

    const out = modelToTeamsJson(teamsRes.teams);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.data[0]).toMatchObject({ index: 0, name: "Vanguard", shortName: "VGD", color: "#e63946" });
    expect(out.data[1]).toMatchObject({ index: 1, name: "Spectres", shortName: "SPC", color: "#457b9d" });

    // Rejects invalid hex colors.
    expect(validateTeamsJson('[{"index":0,"color":"red"}]').ok).toBe(false);
  });
});

describe(".scrimpack studio build preview & script exclusion (src/tools-app/pack-tab.ts)", () => {
  test("packs client-safe files, computes SHA-256 & ratio, and strictly excludes all server scripts", async () => {
    const built = buildNewProjectFiles({
      id: "pack-test-arena",
      title: "Pack Test Arena",
      baseMode: "tdm",
      startingMap: "dust-yard",
    });
    const projectWithTeams: ToolsPackageFiles = {
      ...built.files,
      manifestJson: JSON.stringify(
        {
          ...JSON.parse(built.files.manifestJson),
          data: { attributes: "data/attributes.json", teams: "data/teams.json" },
        },
        null,
        2,
      ),
      teamsJson: JSON.stringify([{ index: 0, name: "Gold Squad", color: "#fcc137" }], null, 2),
    };

    // Attempt to smuggle server scripts alongside a client-safe PNG asset.
    const extraFiles = new Map<string, Uint8Array>([
      ["scripts/main.ts", new TextEncoder().encode("export const secret = 1;")],
      ["scripts/cheat-helper.js", new TextEncoder().encode("console.log('leak');")],
      ["evil.ts", new TextEncoder().encode("throw new Error();")],
      ["assets/icon.png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])],
    ]);

    const preview = await packAddonClientBundle(projectWithTeams, extraFiles);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;

    expect(isPackHash(preview.hash)).toBe(true);
    expect(preview.compressedBytes).toBeGreaterThan(0);
    expect(preview.uncompressedBytes).toBeGreaterThan(preview.compressedBytes);
    expect(preview.ratioPercent).toBeGreaterThan(0);

    // Client-safe files are present.
    const paths = preview.entries.map((e) => e.path);
    expect(paths).toContain("scrim.json");
    expect(paths).toContain("maps/main.scrimmap.json");
    expect(paths).toContain("data/attributes.json");
    expect(paths).toContain("data/teams.json");
    expect(paths).toContain("assets/icon.png");

    // Zero server scripts packed!
    expect(preview.scriptsExcludedConfirmed).toBe(true);
    expect(preview.packedScriptFiles).toEqual([]);
    expect(paths.some((p) => /\.(?:m?[jt]s)$/i.test(p) || p.startsWith("scripts/"))).toBe(false);
    expect("scripts" in (preview.bundle.manifest as Record<string, unknown>)).toBe(false);
  });
});

describe("Studio launcher project listing, creation, and starter cloning (src/tools-app/project-factory.ts)", () => {
  test("filters folder packages cleanly and lists built-in maps plus Blank Arena", () => {
    const sampleMetas: readonly AddonMeta[] = [
      { file: "solo.ts", title: "Solo Script", blurb: "Single file", mode: "dm" },
      { file: "z-arena", title: "Z Arena", blurb: "Pkg Z", mode: "tdm", isPackage: true },
      { file: "a-mod", title: "Alpha Mod", blurb: "Pkg A", mode: "ctf", isPackage: true },
    ];
    const pkgs = filterWorkshopPackages(sampleMetas);
    expect(pkgs.map((p) => p.file)).toEqual(["a-mod", "z-arena"]);

    const mapOpts = startingMapOptions();
    expect(mapOpts.some((m) => m.id === "dust-yard")).toBe(true);
    expect(mapOpts.some((m) => m.id === BLANK_ARENA_ID)).toBe(true);
  });

  test("creates new custom game with Blank Arena in browser memory store", async () => {
    const store = new MemoryProjectStore();
    const res = await createProjectWorkflow(
      {
        id: "blank-box",
        title: "Blank Box",
        author: "Tester",
        baseMode: "elimination",
        startingMap: BLANK_ARENA_ID,
      },
      store,
      { bridge: null, tools: null },
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(store.has("blank-box")).toBe(true);
    const mapDef = parseJsonMap(res.files.mapJson!);
    expect(mapDef.name).toBe("Blank Box Arena");
    const metas = store.listMetas();
    expect(metas.length).toBe(1);
    expect(metas[0]).toMatchObject({ file: "blank-box", title: "Blank Box", mode: "elimination", author: "Tester", isPackage: true });
  });

  test("clones every shipped starter template into a full editable package with its script and map", async () => {
    const store = new MemoryProjectStore();
    expect(STARTER_CUSTOM_GAMES.length).toBeGreaterThanOrEqual(6);

    const gunGame = STARTER_CUSTOM_GAMES.find((s) => s.id === "gun-game")!;
    const previewClone = buildStarterCloneFiles(gunGame);
    expect(previewClone.scriptCode).toBe(gunGame.code);
    expect(previewClone.files.scripts).toEqual(["scripts/main.ts"]);
    expect(previewClone.files.mapPath).toBe("maps/main.scrimmap.json");
    expect(() => parseJsonMap(previewClone.files.mapJson!)).not.toThrow();

    // Clone through workflow into MemoryProjectStore (and verify duplicate-id suffixing).
    const first = await cloneStarterWorkflow(gunGame, store, { bridge: null, tools: null });
    expect(first.ok).toBe(true);
    const second = await cloneStarterWorkflow(gunGame, store, { bridge: null, tools: null });
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(second.files.id).not.toBe(first.files.id);
    expect(store.listMetas().length).toBe(2);
  });
});
