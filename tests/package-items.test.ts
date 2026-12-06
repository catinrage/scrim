/**
 * Unit tests for Data-Driven Custom Items (`data/items.json`, M13) & Scrim Tools `.scrimpack` Export:
 * 1. Strict schema parsing & validation (`parseItemsData`): rejects prototype pollution, invalid hex
 *    tints, unknown base items, built-in id collisions, duplicates, reserved prefixes, bad numbers.
 * 2. Pure-data item & look cloning (`buildCustomItemDef`, `buildCustomItemLook`, `installCustomItems`):
 *    overrides stats, tint, and sound recipe without mutating built-in catalogues or `contentHash()`,
 *    works inside a live `Sim`, and restores registries cleanly on match end.
 * 3. `.scrimpack` client bundling & unpacking (`packClientBundle`, `unpackClientBundle`) with
 *    `data/items.json` and zero server scripts.
 * 4. Scrim Tools `data-tab.ts`, `pack-tab.ts`, `MemoryProjectStore`, `cleanToolsProjectPath`, and
 *    CSP-safe `data:application/octet-stream;base64,...` `.scrimpack` export URI.
 */
import { describe, expect, test } from "bun:test";
import { cleanToolsProjectPath } from "../src/client/desktop-api";
import { ITEM_LOOKS, lookOf } from "../src/client/looks";
import {
  applyPackageDataToSim,
  buildCustomItemDef,
  buildCustomItemLook,
  installCustomItems,
  packClientBundle,
  parseItemsData,
  parsePackageManifest,
  unpackClientBundle,
} from "../src/packages";
import { contentHash, ITEMS } from "../src/sim/content";
import { MemoryProjectStore, type ToolsPackageFiles } from "../src/tools-app/bridge";
import { availableWeaponsCatalog, itemsToModel, modelToItemsJson, validateItemsJson } from "../src/tools-app/data-tab";
import { buildScrimpackDataUri, packAddonClientBundle } from "../src/tools-app/pack-tab";
import { rangeSim } from "./sim-fixtures";

const enc = new TextEncoder();

/** Pick a shipped hitscan rifle dynamically from `ITEMS` (zero hardcoded legacy weapon ids). */
function pickShippedHitscanBase(): { readonly id: string; readonly name: string } {
  const def = ITEMS.all.find(
    (d) =>
      !d.id.startsWith("test-") &&
      d.category === "primary" &&
      d.fire?.kind === "hitscan" &&
      d.ammo !== undefined &&
      ITEM_LOOKS.find(d.id)?.sound.shot !== undefined,
  );
  if (!def) throw new Error("Expected at least one shipped hitscan primary item");
  return { id: def.id, name: def.name };
}

describe("Data-Driven Custom Items (`data/items.json`, src/packages/items.ts)", () => {
  const baseItem = pickShippedHitscanBase();

  test("parses valid custom items (array or { items }) and strictly rejects bad inputs", () => {
    const raw = JSON.stringify([
      {
        id: "gold-pulse-rifle",
        base: baseItem.id,
        name: "Gold Pulse Rifle",
        damage: 48,
        fireRate: 720,
        magSize: 40,
        spread: 0.012,
        range: 85,
        weight: 3.1,
        tint: "#FCC137",
        sound: "suppressed",
      },
    ]);
    const parsed = parseItemsData(raw);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toEqual({
      id: "gold-pulse-rifle",
      base: baseItem.id,
      name: "Gold Pulse Rifle",
      damage: 48,
      fireRate: 720,
      magSize: 40,
      spread: 0.012,
      range: 85,
      weight: 3.1,
      tint: "#fcc137",
      sound: "suppressed",
    });

    // Wrapper object `{ items: [...] }` is accepted too.
    const wrapped = parseItemsData(JSON.stringify({ items: [{ id: "heavy-proto", base: baseItem.id, name: "Heavy Proto", sound: "heavy" }] }));
    expect(wrapped).toHaveLength(1);
    expect(wrapped[0]!.id).toBe("heavy-proto");

    // Rejections: unknown base, built-in collision, reserved prefix, duplicate, invalid hex, bad sound, prototype pollution.
    expect(() => parseItemsData(JSON.stringify([{ id: "x-gun", base: "does-not-exist", name: "Bad" }]))).toThrow(/base/);
    expect(() => parseItemsData(JSON.stringify([{ id: baseItem.id, base: baseItem.id, name: "Collision" }]))).toThrow(/collides/);
    expect(() => parseItemsData(JSON.stringify([{ id: "test-evil", base: baseItem.id, name: "Bad" }]))).toThrow(/reserved/);
    expect(() => parseItemsData(JSON.stringify([{ id: "mod-evil", base: baseItem.id, name: "Bad" }]))).toThrow(/reserved/);
    expect(() => parseItemsData(JSON.stringify([{ id: "dup-gun", base: baseItem.id, name: "A" }, { id: "dup-gun", base: baseItem.id, name: "B" }]))).toThrow(/duplicate/);
    expect(() => parseItemsData(JSON.stringify([{ id: "bad-tint", base: baseItem.id, name: "A", tint: "red" }]))).toThrow(/tint/);
    expect(() => parseItemsData(JSON.stringify([{ id: "bad-snd", base: baseItem.id, name: "A", sound: "nonexistent-sfx" }]))).toThrow(/sound/);
    expect(() => parseItemsData(JSON.stringify([{ id: "bad-dmg", base: baseItem.id, name: "A", damage: -5 }]))).toThrow(/damage/);
    expect(() => parseItemsData('[{"id":"p","base":"x","name":"y","__proto__":{"polluted":1}}]')).toThrow(/reserved key/);
  });

  test("clones base item & look with stat/tint/sound overrides, preserves contentHash(), works in Sim, and cleans up on match end", () => {
    const hashBefore = contentHash();
    const sizeBefore = ITEMS.size;
    const specs = parseItemsData(
      JSON.stringify([
        {
          id: "pkg-tactical-rifle",
          base: baseItem.id,
          name: "Tactical Proto",
          damage: 66,
          fireRate: 900,
          magSize: 45,
          spread: 0.005,
          range: 95,
          weight: 2.5,
          tint: "#38d9a9",
          sound: "suppressed",
        },
      ]),
    );

    const def = buildCustomItemDef(specs[0]!);
    expect(def.id).toBe("pkg-tactical-rifle");
    expect(def.name).toBe("Tactical Proto");
    expect(def.weight).toBe(2.5);
    expect(def.ammo?.magazine).toBe(45);
    expect(def.fire?.kind).toBe("hitscan");
    if (def.fire?.kind === "hitscan") {
      expect(def.fire.damage).toBe(66);
      expect(def.fire.trigger.rpm).toBe(900);
      expect(def.fire.spread.base).toBe(0.005);
      expect(def.fire.range).toBe(95);
    }

    const customLook = buildCustomItemLook(specs[0]!);
    const baseLook = lookOf(baseItem.id)!;
    expect(customLook).not.toBeNull();
    expect(customLook!.tint).toBe("#38d9a9");
    expect(customLook!.fire).toBe("suppressed");
    expect(customLook!.sound.shot!.tail.gain).toBeLessThan(baseLook.sound.shot!.tail.gain);

    // Install via applyPackageDataToSim on a live Sim.
    const sim = rangeSim();
    const cleanup = applyPackageDataToSim(sim, { items: specs });
    try {
      expect(ITEMS.has("pkg-tactical-rifle")).toBe(true);
      expect(ITEMS.size).toBe(sizeBefore); // built-in catalogue untouched
      expect(contentHash()).toBe(hashBefore); // global content hash untouched!
      expect(lookOf("pkg-tactical-rifle")?.tint).toBe("#38d9a9");

      // Soldier can receive and equip the custom item cleanly inside Sim.
      const s = sim.addSoldier({ name: "Tester", team: 0, x: 5.5, y: 5.5 });
      sim.give(s.id, "pkg-tactical-rifle");
      const carried = s.items.find((it) => it.def === "pkg-tactical-rifle");
      expect(carried).toBeDefined();
      expect(carried!.mag).toBe(45);
    } finally {
      cleanup();
    }

    // Restored cleanly after match teardown (idempotent cleanup).
    cleanup();
    expect(ITEMS.has("pkg-tactical-rifle")).toBe(false);
    expect(ITEMS.find("pkg-tactical-rifle")).toBeUndefined();
    expect(ITEM_LOOKS.has("pkg-tactical-rifle")).toBe(false);
    expect(contentHash()).toBe(hashBefore);
  });

  test("packs data/items.json into .scrimpack client bundle, unpacks with SHA-256 verification, and strips scripts", async () => {
    const manifestRes = parsePackageManifest(
      "armory-mod",
      JSON.stringify({
        id: "armory-mod",
        title: "Armory Mod",
        baseMode: "tdm",
        map: "dust-yard",
        scripts: ["scripts/main.ts"],
        data: { items: "data/items.json" },
      }),
    );
    expect(manifestRes.ok).toBe(true);
    if (!manifestRes.ok) return;

    const itemsJson = JSON.stringify([
      { id: "armory-rail", base: baseItem.id, name: "Armory Rail", damage: 75, tint: "#55ccff", sound: "cannon" },
    ]);
    const files = new Map<string, Uint8Array>([
      ["data/items.json", enc.encode(itemsJson)],
      ["scripts/main.ts", enc.encode('export const secret = "server-only";')],
    ]);

    const packed = await packClientBundle(manifestRes.manifest, files);
    expect(packed.files).toEqual(["data/items.json", "scrim.json"]);
    expect(packed.files.some((f) => f.endsWith(".ts"))).toBe(false);

    const unpacked = await unpackClientBundle(packed.bytes, packed.hash);
    expect(unpacked.data?.items).toHaveLength(1);
    expect(unpacked.data?.items?.[0]).toMatchObject({
      id: "armory-rail",
      base: baseItem.id,
      name: "Armory Rail",
      damage: 75,
      tint: "#55ccff",
      sound: "cannon",
    });

    // Install unpacked items directly (simulating client join) and clean up.
    const off = installCustomItems(unpacked.data!.items!);
    expect(ITEMS.find("armory-rail")?.name).toBe("Armory Rail");
    off();
    expect(ITEMS.has("armory-rail")).toBe(false);
  });
});

describe("Scrim Tools Items Editor & CSP-Safe .scrimpack Export (src/tools-app/)", () => {
  test("data-tab validates & round-trips data/items.json, MemoryProjectStore persists it, and pack-tab builds a CSP-safe data URI", async () => {
    const catalog = availableWeaponsCatalog();
    expect(catalog.length).toBeGreaterThan(5);
    const baseId = catalog[0]!.id;

    expect(cleanToolsProjectPath("data/items.json")).toBe("data/items.json");

    const modelRes = itemsToModel(
      JSON.stringify([
        { id: "studio-custom-gun", base: baseId, name: "Studio Custom", damage: 55, fireRate: 650, magSize: 32, tint: "#ffaa00", sound: "crisp" },
      ]),
    );
    expect(modelRes.ok).toBe(true);
    if (!modelRes.ok) return;

    const jsonRes = modelToItemsJson(modelRes.items);
    expect(jsonRes.ok).toBe(true);
    if (!jsonRes.ok) return;
    expect(validateItemsJson(jsonRes.json).ok).toBe(true);

    // MemoryProjectStore persists data/items.json and packAddonClientBundle includes it.
    const store = new MemoryProjectStore();
    const proj: ToolsPackageFiles = {
      id: "studio-pack",
      dir: "addons/studio-pack",
      manifestJson: JSON.stringify({
        id: "studio-pack",
        title: "Studio Pack",
        baseMode: "tdm",
        map: "dust-yard",
        scripts: ["scripts/main.ts"],
        data: { items: "data/items.json" },
      }),
      scripts: ["scripts/main.ts"],
    };
    store.put(proj);
    expect(store.writeFile("studio-pack", "data/items.json", jsonRes.json)).toEqual({ ok: true });

    const latest = store.get("studio-pack")!;
    expect(latest.itemsJson).toBe(jsonRes.json);

    const preview = await packAddonClientBundle(latest);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.scriptsExcludedConfirmed).toBe(true);
    expect(preview.entries.map((e) => e.path)).toContain("data/items.json");

    // CSP-safe base64 data URI round-trips back to the exact compressed `.scrimpack` bytes.
    const uri = buildScrimpackDataUri(preview.bundle.bytes);
    expect(uri.startsWith("data:application/octet-stream;base64,")).toBe(true);
    expect(uri).not.toContain("blob:");
    const b64 = uri.slice("data:application/octet-stream;base64,".length);
    const decoded = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    expect(Array.from(decoded)).toEqual(Array.from(preview.bundle.bytes));
    const unpacked = await unpackClientBundle(decoded, preview.hash);
    expect(unpacked.data?.items?.[0]?.id).toBe("studio-custom-gun");
  });
});
