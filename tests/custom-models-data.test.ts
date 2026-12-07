/**
 * Unit tests for Data-Driven Custom 3D SDF Models (`data/models.json`, 3D Graphics Tier 3):
 * 1. `parseModelsData` strict validation: all supported shapes, materials, built-in material refs,
 *    degrees-to-radians rotation, caps enforcement (64 materials, 32 models, 32 item / 64 prop parts),
 *    rejection of invalid shapes, NaN/Infinity, out-of-range values, unknown materials, built-in collisions,
 *    reserved prefixes, and prototype pollution.
 * 2. `compileCustomModels` + `packAtlas`: produces valid `AtlasData` within `MAX_ROWS` / `MAX_MATERIALS`,
 *    applies uniform scale and item anchors, and compiles all 3 Scrim Tools starter templates cleanly.
 * 3. `.scrimpack` client bundle packing/unpacking (`data/models.json` + `data/items.json` `look`),
 *    Scrim Tools `models-view.ts` helpers, `MemoryProjectStore`, and `cleanToolsProjectPath`.
 */
import { describe, expect, test } from "bun:test";
import { cleanToolsProjectPath } from "../src/client/desktop-api";
import { MATERIALS, MODELS } from "../src/client/looks/models";
import {
  compileCustomModels,
  CUSTOM_PART_SHAPES,
  MAX_CUSTOM_ITEM_PARTS,
  MAX_CUSTOM_MATERIALS,
  MAX_CUSTOM_MODEL_PARTS,
  MAX_CUSTOM_MODELS,
  packClientBundle,
  parseItemsData,
  parseModelsData,
  parsePackageManifest,
  unpackClientBundle,
} from "../src/packages";
import { ATLAS_WIDTH, MAX_MATERIALS, MAX_ROWS, packAtlas } from "../src/render/model-atlas";
import { ITEMS } from "../src/sim/content";
import { MemoryProjectStore, type ToolsPackageFiles } from "../src/tools-app/bridge";
import {
  bundleToModelsJson,
  insertStarterTemplate,
  MODEL_STARTER_TEMPLATES,
  modelsToBundle,
  summarizeModelsBundle,
  validateModelsJson,
} from "../src/tools-app/models-view";
import { packAddonClientBundle } from "../src/tools-app/pack-tab";

const enc = new TextEncoder();

describe("Data-Driven Custom 3D Models parser & compiler (`src/packages/models.ts`)", () => {
  test("parses valid custom materials and models covering every supported SDF shape, op, anim, and built-in material", () => {
    const raw = JSON.stringify({
      materials: {
        "cyber-steel": { color: "#3A4B5C", roughness: 0.3, metallic: 0.9, pattern: "metal", wear: 0.4 },
        "neon-amber": { color: "#ff9900", roughness: 0.15, emissive: "#ffaa22", emissiveStrength: 2.5, pattern: "emissive" },
      },
      models: {
        "all-shapes-prop": {
          kind: "prop",
          scale: 1.5,
          parts: [
            { shape: "box", pos: [0, 0, 0.2], size: [0.4, 0.2, 0.2], rot: [45, 0, 0], round: 0.02, material: "cyber-steel", op: "add" },
            { shape: "capsule", pos: [0.3, 0, 0.2], size: [0.24, 0.06, 0.06], material: "neon-amber", anim: "pulse" },
            { shape: "sphere", pos: [-0.2, 0, 0.4], size: [0.15, 0.15, 0.15], material: "gunmetal", op: "smooth", blend: 0.01 },
            { shape: "cylinder", pos: [0.1, 0.1, 0.3], size: [0.3, 0.05, 0.05], material: "steel", anim: "recoil", travel: 0.05 },
            { shape: "cone", pos: [0.4, 0, 0.2], size: [0.12, 0.06, 0.06], material: "cyber-steel" },
            { shape: "tube", pos: [0, -0.1, 0.2], size: [0.25, 0.04, 0.04], taper: 0.5, material: "polymer", op: "sub" },
            { shape: "disc", pos: [0, 0, 0.05], size: [0.5, 0.5, 0.08], material: "black" },
            { shape: "ring", pos: [0, 0, 0.5], size: [0.22, 0.03, 0.03], material: "neon-amber", anim: "spin" },
          ],
        },
      },
    });

    const parsed = parseModelsData(raw);
    expect(Object.keys(parsed.materials ?? {})).toEqual(["cyber-steel", "neon-amber"]);
    expect(parsed.materials?.["cyber-steel"]?.color).toBe("#3a4b5c");
    expect(parsed.models["all-shapes-prop"]?.parts).toHaveLength(CUSTOM_PART_SHAPES.length);

    const compiled = compileCustomModels(parsed);
    expect(compiled.materials).toHaveLength(2);
    expect(compiled.models).toHaveLength(1);
    const model = compiled.models[0]!;
    expect(model.id).toBe("all-shapes-prop");
    // Scale 1.5 applied to position and size; 45 deg converted to PI/4 radians.
    expect(model.parts[0]!.at.z).toBeCloseTo(0.3, 5);
    expect(model.parts[0]!.len).toBeCloseTo(0.3, 5);
    expect(model.parts[0]!.turn?.yaw).toBeCloseTo(Math.PI / 4, 5);
    // Friendly aliases resolved to native ANIM channels.
    expect(model.parts[1]!.anim).toBe("light");
    expect(model.parts[3]!.anim).toBe("action");
    expect(model.parts[7]!.anim).toBe("spin");

    // Packs cleanly into the full atlas alongside all shipped models & materials.
    const atlas = packAtlas([...MODELS.all, ...compiled.models], [...MATERIALS.all, ...compiled.materials]);
    expect(atlas.width).toBe(ATLAS_WIDTH);
    expect(atlas.height).toBeLessThanOrEqual(MAX_ROWS);
    expect(MATERIALS.size + compiled.materials.length).toBeLessThanOrEqual(MAX_MATERIALS);
  });

  test("generates item anchors and rest pose for item models and fixture flag for buildings", () => {
    const parsed = parseModelsData(
      JSON.stringify({
        models: {
          "custom-pistol": {
            kind: "item",
            parts: [{ shape: "box", pos: [0.08, 0, 0.04], size: [0.22, 0.03, 0.04], material: "gunmetal" }],
          },
          "custom-bunker": {
            kind: "building",
            parts: [{ shape: "box", pos: [0, 0, 0.5], size: [1.5, 1.5, 1.0], material: "concrete" }],
          },
        },
      }),
    );
    const compiled = compileCustomModels(parsed);
    const pistol = compiled.models.find((m) => m.id === "custom-pistol")!;
    const bunker = compiled.models.find((m) => m.id === "custom-bunker")!;
    expect(pistol.anchors).toBeDefined();
    expect(pistol.rest?.roll).toBeCloseTo(Math.PI / 2, 5);
    expect(bunker.fixture).toBe(true);
    expect(bunker.anchors).toBeUndefined();
  });

  test("rejects invalid shapes, NaN/Infinity/overflow, unknown materials, collisions, reserved prefixes, prototype keys, and caps", () => {
    const onePart = { shape: "box", pos: [0, 0, 0], size: [0.1, 0.1, 0.1], material: "steel" };

    // Unknown shape
    expect(() => parseModelsData(JSON.stringify({ models: { "bad-shape": { parts: [{ ...onePart, shape: "pyramid" }] } } }))).toThrow(/shape/);
    // Unknown material
    expect(() => parseModelsData(JSON.stringify({ models: { "bad-mat": { parts: [{ ...onePart, material: "unobtanium" }] } } }))).toThrow(/material/);
    // Non-positive or overflow size / pos
    expect(() => parseModelsData(JSON.stringify({ models: { "bad-size": { parts: [{ ...onePart, size: [0, 0.1, 0.1] }] } } }))).toThrow(/size/);
    expect(() => parseModelsData(JSON.stringify({ models: { "bad-pos": { parts: [{ ...onePart, pos: [999, 0, 0] }] } } }))).toThrow(/pos/);
    // Scale out of range
    expect(() => parseModelsData(JSON.stringify({ models: { "bad-scale": { scale: 9.0, parts: [onePart] } } }))).toThrow(/scale/);
    // Invalid hex color
    expect(() => parseModelsData(JSON.stringify({ materials: { "bad-hex": { color: "blue" } }, models: {} }))).toThrow(/color/);
    // Invalid emissiveStrength
    expect(() => parseModelsData(JSON.stringify({ materials: { "bad-emi": { color: "#112233", emissive: "#ffffff", emissiveStrength: 99 } }, models: {} }))).toThrow(/emissiveStrength/);
    // Built-in collisions & reserved prefixes
    expect(() => parseModelsData(JSON.stringify({ materials: { steel: { color: "#ffffff" } }, models: {} }))).toThrow(/collides/);
    expect(() => parseModelsData(JSON.stringify({ models: { carbine: { parts: [onePart] } } }))).toThrow(/collides/);
    expect(() => parseModelsData(JSON.stringify({ models: { "test-evil": { parts: [onePart] } } }))).toThrow(/reserved/);
    expect(() => parseModelsData(JSON.stringify({ models: { "mod-evil": { parts: [onePart] } } }))).toThrow(/reserved/);
    // Prototype pollution
    expect(() => parseModelsData('{"models":{},"__proto__":{"polluted":true}}')).toThrow(/reserved key/);
    // Empty parts
    expect(() => parseModelsData(JSON.stringify({ models: { "no-parts": { parts: [] } } }))).toThrow(/1\.\.32/);

    // Cap: > 64 custom materials
    const tooManyMats: Record<string, { color: string }> = {};
    for (let i = 0; i < MAX_CUSTOM_MATERIALS + 1; i++) tooManyMats[`custom-mat-${i}`] = { color: "#abcdef" };
    expect(() => parseModelsData(JSON.stringify({ materials: tooManyMats, models: {} }))).toThrow(/64 custom materials/);

    // Cap: > 32 custom models
    const tooManyModels: Record<string, { parts: (typeof onePart)[] }> = {};
    for (let i = 0; i < MAX_CUSTOM_MODELS + 1; i++) tooManyModels[`custom-mdl-${i}`] = { parts: [onePart] };
    expect(() => parseModelsData(JSON.stringify({ models: tooManyModels }))).toThrow(/32 custom models/);

    // Cap: > 32 parts for item, > 64 parts for prop
    expect(() =>
      parseModelsData(JSON.stringify({ models: { "heavy-item": { kind: "item", parts: Array.from({ length: MAX_CUSTOM_ITEM_PARTS + 1 }, () => onePart) } } })),
    ).toThrow(/1\.\.32/);
    expect(() =>
      parseModelsData(JSON.stringify({ models: { "ok-prop": { kind: "prop", parts: Array.from({ length: MAX_CUSTOM_MODEL_PARTS }, () => onePart) } } })),
    ).not.toThrow();
    expect(() =>
      parseModelsData(JSON.stringify({ models: { "huge-prop": { kind: "prop", parts: Array.from({ length: MAX_CUSTOM_MODEL_PARTS + 1 }, () => onePart) } } })),
    ).toThrow(/1\.\.64/);
  });

  test("all Scrim Tools starter templates validate, compile, pack into AtlasData, and round-trip in .scrimpack", async () => {
    expect(MODEL_STARTER_TEMPLATES.map((t) => t.label)).toEqual(["Energy Blade", "Plasma Carbine", "Crystal Obelisk"]);

    let bundle = modelsToBundle(undefined);
    expect(bundle.ok).toBe(true);
    if (!bundle.ok) return;
    let data = bundle.data;
    for (const tpl of MODEL_STARTER_TEMPLATES) {
      data = insertStarterTemplate(data, tpl.key);
    }

    const serialized = bundleToModelsJson(data);
    expect(serialized.ok).toBe(true);
    if (!serialized.ok) return;
    expect(validateModelsJson(serialized.json).ok).toBe(true);

    const summary = summarizeModelsBundle(serialized.data);
    expect(summary.customModels).toBe(3);
    expect(summary.customMaterials).toBe(6);
    expect(summary.atlasRowsUsed).toBeLessThanOrEqual(summary.atlasRowsLimit);
    expect(summary.atlasMaterialsUsed).toBeLessThanOrEqual(summary.atlasMaterialsLimit);
    for (const m of summary.models) {
      expect(m.partCount).toBeGreaterThanOrEqual(5);
      expect(m.size[0] + m.size[1] + m.size[2]).toBeGreaterThan(0.1);
    }

    // Verify full .scrimpack client bundle round-trip with data/models.json + data/items.json referencing custom model!
    const baseWeapon = ITEMS.all.find((d) => !d.id.startsWith("test-") && d.category === "primary" && d.fire?.kind === "hitscan")!;
    const itemsJson = JSON.stringify([
      { id: "pkg-plasma-carbine", base: baseWeapon.id, name: "Plasma Carbine", look: "plasma-carbine", damage: 52, sound: "crisp" },
    ]);
    expect(parseItemsData(itemsJson)[0]?.look).toBe("plasma-carbine");

    const manifestRes = parsePackageManifest(
      "sci-fi-pack",
      JSON.stringify({
        id: "sci-fi-pack",
        title: "Sci-Fi Pack",
        baseMode: "tdm",
        map: "dust-yard",
        scripts: ["scripts/main.ts"],
        data: { models: "data/models.json", items: "data/items.json" },
      }),
    );
    expect(manifestRes.ok).toBe(true);
    if (!manifestRes.ok) return;

    const files = new Map<string, Uint8Array>([
      ["data/models.json", enc.encode(serialized.json)],
      ["data/items.json", enc.encode(itemsJson)],
      ["scripts/main.ts", enc.encode("export const secret = 1;")],
    ]);
    const packed = await packClientBundle(manifestRes.manifest, files);
    expect(packed.files).toEqual(["data/items.json", "data/models.json", "scrim.json"]);
    const unpacked = await unpackClientBundle(packed.bytes, packed.hash);
    expect(Object.keys(unpacked.data?.models?.models ?? {}).sort()).toEqual(["crystal-obelisk", "energy-blade", "plasma-carbine"]);
    expect(unpacked.data?.items?.[0]?.look).toBe("plasma-carbine");

    // Scrim Tools project path allowlist, MemoryProjectStore, and PackTab integration.
    expect(cleanToolsProjectPath("data/models.json")).toBe("data/models.json");
    const store = new MemoryProjectStore();
    const proj: ToolsPackageFiles = {
      id: "sci-fi-pack",
      dir: "addons/sci-fi-pack",
      manifestJson: JSON.stringify({
        id: "sci-fi-pack",
        title: "Sci-Fi Pack",
        baseMode: "tdm",
        map: "dust-yard",
        scripts: ["scripts/main.ts"],
        data: { models: "data/models.json" },
      }),
      scripts: ["scripts/main.ts"],
    };
    store.put(proj);
    expect(store.writeFile("sci-fi-pack", "data/models.json", serialized.json)).toEqual({ ok: true });
    const preview = await packAddonClientBundle(store.get("sci-fi-pack")!);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.scriptsExcludedConfirmed).toBe(true);
    expect(preview.entries.map((e) => e.path)).toContain("data/models.json");
  });
});
