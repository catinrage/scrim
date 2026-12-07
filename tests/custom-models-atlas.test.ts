/**
 * Integration tests for Dynamic Model Atlas Registration, Renderer Upload, Item/Actor Look Resolution,
 * and Server Script `models` Query API (`src/client/looks/custom-models.ts`, `src/script/guest/content.ts`):
 * - `registerCustomModels` + `clearCustomModels` preserve built-in `MODELS.all`, `MATERIALS.all`, and `contentHash()`.
 * - Custom models resolve via `MODELS.find`, `modelRow`, `modelAt`, `boundsOf`, `modelShader`, `itemModel`, `itemModelRow`,
 *   and `actorCustomModelRow`.
 * - `renderer.updateModelAtlas(atlasData)` receives the packed custom atlas on register and the exact base atlas on cleanup,
 *   and gracefully no-ops when renderer is null/headless.
 * - Server scripts can call `models.list()`, `models.exists(id)`, `items.define({ look: "<custom-model-id>" })`,
 *   and `actors.define({ look: "<custom-model-id>" })`.
 * - 100% clean teardown after cleanup (safe for single-process `bun test`).
 */
import { describe, expect, test } from "bun:test";
import { ITEM_LOOKS, lookOf } from "../src/client/looks";
import {
  actorCustomModelRow,
  clearCustomModels,
  registerCustomModels,
  type ModelAtlasTarget,
} from "../src/client/looks/custom-models";
import { modelShader } from "../src/client/looks/model-custom";
import { boundsOf } from "../src/client/looks/model-draw";
import { itemModel, itemModelRow } from "../src/client/looks/model-items";
import { activeMaterials, activeModels, MATERIALS, modelAt, modelRow, MODELS } from "../src/client/looks/models";
import { applyPackageDataToSim, parseItemsData, parseModelsData } from "../src/packages";
import { packAtlas, type AtlasData } from "../src/render/model-atlas";
import { ACTORS, contentHash, ITEMS } from "../src/sim/content";
import { hasCustomModelId, listCustomModelIds } from "../src/sim/custom-models";
import { hostedMatch, source } from "./script-host-fixtures";
import { rangeSim } from "./sim-fixtures";

const SAMPLE_MODELS_JSON = JSON.stringify({
  materials: {
    "aether-glow": { color: "#22e6ff", roughness: 0.15, emissive: "#22e6ff", emissiveStrength: 2.5, pattern: "emissive" },
    "obsidian-hull": { color: "#1d2230", roughness: 0.4, metallic: 0.8, pattern: "metal" },
  },
  models: {
    "plasma-blade": {
      kind: "item",
      scale: 1,
      parts: [
        { shape: "cylinder", pos: [-0.06, 0, 0], size: [0.12, 0.024, 0.024], material: "obsidian-hull" },
        { shape: "box", pos: [0.22, 0, 0], size: [0.36, 0.032, 0.01], round: 0.004, material: "aether-glow", anim: "pulse" },
      ],
    },
    "sentinel-obelisk": {
      kind: "actor",
      scale: 1.2,
      parts: [
        { shape: "disc", pos: [0, 0, 0.1], size: [0.7, 0.7, 0.2], material: "obsidian-hull" },
        { shape: "cone", pos: [0, 0, 0.9], size: [0.8, 0.35, 0.35], rot: [0, 90, 0], material: "aether-glow" },
      ],
    },
  },
});

describe("Dynamic Model Atlas Registration & Cleanup (`src/client/looks/custom-models.ts`)", () => {
  test("registers custom models into atlas, notifies renderer.updateModelAtlas, resolves items/looks, and restores exact base atlas on cleanup", () => {
    const baseModelsCount = MODELS.size;
    const baseMaterialsCount = MATERIALS.size;
    const baseHash = contentHash();
    const baseAtlas = packAtlas(MODELS.all, MATERIALS.all);

    const uploaded: AtlasData[] = [];
    const fakeRenderer: ModelAtlasTarget = {
      updateModelAtlas(atlasData: AtlasData): void {
        uploaded.push(atlasData);
      },
    };

    const bundle = parseModelsData(SAMPLE_MODELS_JSON);
    const cleanup = registerCustomModels(bundle, fakeRenderer);
    try {
      // Built-in catalogues & contentHash stay completely immutable!
      expect(MODELS.size).toBe(baseModelsCount);
      expect(MATERIALS.size).toBe(baseMaterialsCount);
      expect(contentHash()).toBe(baseHash);

      // Custom models & materials resolve seamlessly via registries, active lists, modelRow, modelAt, boundsOf, modelShader.
      expect(MODELS.has("plasma-blade")).toBe(true);
      expect(MODELS.has("sentinel-obelisk")).toBe(true);
      expect(MATERIALS.has("aether-glow")).toBe(true);
      expect(hasCustomModelId("plasma-blade")).toBe(true);
      expect(activeModels().length).toBe(baseModelsCount + 2);
      expect(activeMaterials().length).toBe(baseMaterialsCount + 2);

      const bladeRow = modelRow("plasma-blade");
      const obeliskRow = modelRow("sentinel-obelisk");
      expect(bladeRow).toBe(baseModelsCount + 1);
      expect(obeliskRow).toBe(baseModelsCount + 2);
      expect(modelAt(bladeRow)?.id).toBe("plasma-blade");
      expect(modelAt(obeliskRow)?.id).toBe("sentinel-obelisk");
      expect(boundsOf(bladeRow)).not.toBeNull();
      expect(modelShader(bladeRow)).toBe("model");

      // Renderer received the updated custom atlas immediately.
      expect(uploaded).toHaveLength(1);
      expect(uploaded[0]!.height).toBeGreaterThanOrEqual(baseAtlas.height);

      // Headless / null renderer registration is a safe no-op.
      const noopCleanup = registerCustomModels({ models: {} }, null);
      noopCleanup();
    } finally {
      cleanup();
    }

    // Idempotent cleanup restored exact base atlas and removed all custom entries.
    cleanup();
    expect(MODELS.has("plasma-blade")).toBe(false);
    expect(MODELS.has("sentinel-obelisk")).toBe(false);
    expect(MATERIALS.has("aether-glow")).toBe(false);
    expect(hasCustomModelId("plasma-blade")).toBe(false);
    expect(listCustomModelIds()).toEqual([]);
    expect(activeModels().length).toBe(baseModelsCount);
    expect(activeMaterials().length).toBe(baseMaterialsCount);
    expect(modelAt(baseModelsCount + 1)).toBeUndefined();
    expect(boundsOf(baseModelsCount + 1)).toBeNull();
    expect(contentHash()).toBe(baseHash);

    // Renderer received the exact restored base atlas on cleanup!
    expect(uploaded).toHaveLength(2);
    expect(uploaded[1]!.width).toBe(baseAtlas.width);
    expect(uploaded[1]!.height).toBe(baseAtlas.height);
    expect(uploaded[1]!.data).toEqual(baseAtlas.data);
  });

  test("data/items.json `look: <custom-model-id>` resolves through itemModel, itemModelRow, and cleans up completely", () => {
    const baseMelee = ITEMS.all.find((d) => !d.id.startsWith("test-") && d.fire?.kind === "melee")!;
    const modelsBundle = parseModelsData(SAMPLE_MODELS_JSON);
    const itemsSpec = parseItemsData(
      JSON.stringify([
        {
          id: "pkg-plasma-sword",
          base: baseMelee.id,
          name: "Plasma Sword",
          look: "plasma-blade",
          damage: 95,
          sound: "crisp",
        },
      ]),
    );

    const sim = rangeSim();
    const cleanup = applyPackageDataToSim(sim, { models: modelsBundle, items: itemsSpec });
    try {
      expect(ITEMS.has("pkg-plasma-sword")).toBe(true);
      expect(lookOf("pkg-plasma-sword")?.model).toBe("plasma-blade");
      expect(itemModel("pkg-plasma-sword")).toBe("plasma-blade");
      expect(itemModelRow("pkg-plasma-sword")).toBe(modelRow("plasma-blade"));
      expect(itemModelRow("pkg-plasma-sword")).toBeGreaterThan(MODELS.size);
    } finally {
      cleanup();
    }

    expect(ITEMS.has("pkg-plasma-sword")).toBe(false);
    expect(ITEM_LOOKS.has("pkg-plasma-sword")).toBe(false);
    expect(MODELS.has("plasma-blade")).toBe(false);
    expect(itemModel("pkg-plasma-sword")).toBeNull();
    expect(itemModelRow("pkg-plasma-sword")).toBe(0);
  });

  test("server scripts can query `models.list()` / `models.exists()` and pass custom model ids to `actors.define` & `items.define`", async () => {
    const modelsBundle = parseModelsData(SAMPLE_MODELS_JSON);
    const offModels = registerCustomModels(modelsBundle);
    let hostRef: { close(): void } | null = null;
    try {
      const code = `
        import { actors, items, models, store } from "scrim";
        const available = models.list();
        const hasBlade = models.exists("plasma-blade");
        const hasMissing = models.exists("does-not-exist");
        const actorId = actors.define("obelisk-guard", { extends: "soldier", name: "Obelisk Guard", look: "sentinel-obelisk", hp: 250 });
        const itemId = items.define("script-blade", { extends: "knife", name: "Script Blade", look: "plasma-blade", damage: 80 });
        store.set("result", { available, hasBlade, hasMissing, actorId, itemId });
      `;
      const h = await hostedMatch({ mode: "tdm", map: "dust-yard", bots: [1, 1], seed: 7 }, [source("model-check", code)]);
      hostRef = h.host;
      const result = h.sim.state.scripts!.bags["model-check"]!.data.result as {
        available: string[];
        hasBlade: boolean;
        hasMissing: boolean;
        actorId: string;
        itemId: string;
      };
      expect(result.available).toEqual(["plasma-blade", "sentinel-obelisk"]);
      expect(result.hasBlade).toBe(true);
      expect(result.hasMissing).toBe(false);

      // Actor & item definitions resolve their custom 3D models cleanly!
      expect(ACTORS.find(result.actorId)?.look).toBe("sentinel-obelisk");
      expect(actorCustomModelRow(result.actorId)).toBe(modelRow("sentinel-obelisk"));
      expect(ITEMS.find(result.itemId)?.look).toBe("plasma-blade");
      expect(lookOf(result.itemId)?.model).toBe("plasma-blade");
      expect(itemModelRow(result.itemId)).toBe(modelRow("plasma-blade"));
    } finally {
      hostRef?.close();
      offModels();
      clearCustomModels();
    }

    expect(listCustomModelIds()).toEqual([]);
    expect(MODELS.has("sentinel-obelisk")).toBe(false);
  });
});
