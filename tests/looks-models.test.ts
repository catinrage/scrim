import { afterEach, describe, expect, test } from "bun:test";
import { WEAPON_GEOMETRY } from "../src/client/rig/holds";
import { ITEM_MODELS, itemModel, itemModelRow, resetModels, useModel, wield, wieldedRow } from "../src/client/looks/model-items";
import { GRENADE_MODELS } from "../src/client/looks/model-grenades";
import { GUN_MODELS } from "../src/client/looks/model-guns";
import { MATERIALS, MODELS, modelRow } from "../src/client/looks/models";
import { ITEMS } from "../src/sim/content";
import { LEGACY_ITEMS } from "../src/sim/content/items-legacy";
import { TEST_PREFIX } from "../src/sim/registry";
import { modelBounds, packAtlas } from "../src/render/model-atlas";
import type { WeaponId } from "../src/sim/types";

afterEach(() => resetModels());

describe("the items' models", () => {
  test("every item has a model, and the atlas row it names", () => {
    // (Other tests add items of their own, "test-…": no look.)
    for (const item of ITEMS.all.filter((i) => !i.id.startsWith(TEST_PREFIX))) {
      const id = ITEM_MODELS[item.id];
      expect(id).toBeDefined();
      expect(MODELS.has(id!)).toBe(true);
      expect(itemModelRow(item.id)).toBe(modelRow(id!));
    }
    expect(itemModelRow("no-such-item")).toBe(0);
  });

  test("each of today's eight has its original beside it (legacy-<item>), and use() switches between them at run time", () => {
    // The Phase 3 arsenal (content/arsenal/) was drawn from parts from the start: it has no originals.
    for (const item of LEGACY_ITEMS.map((d) => d.id)) {
      expect(MODELS.has(`legacy-${item}`)).toBe(true);
      expect(useModel(item, `legacy-${item}`)).toBe(`legacy-${item}`);
      expect(itemModelRow(item)).toBe(modelRow(`legacy-${item}`));
      expect(useModel(item, null)).toBe(ITEM_MODELS[item]!);
      expect(itemModel(item)).toBe(ITEM_MODELS[item]!);
    }
    expect(() => useModel("carbine", "no-such-model")).toThrow(/Unknown model/);
  });

  test("wield draws one soldier's hands with another model, and only that soldier's", () => {
    wield(7, "legacy-longshot");
    expect(wieldedRow(7)).toBe(modelRow("legacy-longshot"));
    expect(wieldedRow(8)).toBe(0);
    wield(7, null);
    expect(wieldedRow(7)).toBe(0);
  });
});

describe("the ports to parts", () => {
  test("keep the rig's anchors: the grips, muzzle, port and magazine the hands and effects use", () => {
    for (const m of [...GUN_MODELS, ...GRENADE_MODELS]) expect(m.anchors).toEqual(WEAPON_GEOMETRY[m.id as WeaponId]);
  });

  test("reach from the butt to the muzzle, as the rig holds them (within 1.5 cm)", () => {
    for (const m of GUN_MODELS) {
      const g = WEAPON_GEOMETRY[m.id as WeaponId];
      const b = modelBounds(m);
      // The bounds count what an action slides back (a bolt, a slide): measure from the parts at rest.
      const front = Math.max(...m.parts.map((p) => p.at.x + p.len));
      const back = Math.min(...m.parts.map((p) => p.at.x - p.len));
      expect(Math.abs(front - g.muzzle)).toBeLessThan(0.015);
      expect(Math.abs(back - g.butt)).toBeLessThan(0.015);
      expect(b.max[0]).toBeGreaterThanOrEqual(front);
    }
  });

  test("keep to an item's part budget, and pack", () => {
    for (const m of [...GUN_MODELS, ...GRENADE_MODELS]) expect(m.parts.length).toBeLessThanOrEqual(32);
    expect(() => packAtlas([...GUN_MODELS, ...GRENADE_MODELS], MATERIALS.all)).not.toThrow();
  });

  test("the guns lie on their side; the knife and the grenades flat", () => {
    for (const m of GUN_MODELS) expect(m.rest!.roll).toBeCloseTo(m.id === "knife" ? 0 : Math.PI / 2, 9);
    for (const m of GRENADE_MODELS) expect(m.rest!.roll).toBe(0);
  });

  test("what moves: the magazine hides while it is out, the action slides by the rig's travel", () => {
    for (const m of GUN_MODELS) {
      const g = WEAPON_GEOMETRY[m.id as WeaponId];
      for (const p of m.parts.filter((q) => q.anim === "action")) expect(p.travel).toBeCloseTo(g.travel, 9);
    }
    expect(MODELS.get("carbine").parts.some((p) => p.anim === "mag")).toBe(true);
    expect(MODELS.get("carbine").parts.some((p) => p.anim === "light")).toBe(true);
  });
});
