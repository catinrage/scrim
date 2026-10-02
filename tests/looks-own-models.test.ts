/**
 * A scenario's own models (M4.7): the showcase (`show-*`: tools/scenarios/looks-showcase.ts) is no longer in the
 * game's atlas — the `models` scenario hands it to the page it drives (`__scrim.ext.looks.add`), and the atlas
 * packs again with it after the game's models, whose rows do not move.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { box } from "../src/client/looks/model-parts";
import { hasCustomPart, hasPages, modelShader } from "../src/client/looks/model-custom";
import { itemModel, useModel, wield, wieldedRow } from "../src/client/looks/model-items";
import { MATERIALS, MODELS, modelRow } from "../src/client/looks/models";
import type { MaterialDef, ModelDef } from "../src/client/looks/model-types";
import { addModels } from "../src/client/systems/looks";
import { TEX_UNIT } from "../src/render/glsl/common";
import { ATLAS_WIDTH, atlasRows, ModelAtlas, modelPages, packAtlas, PAGE_PARTS } from "../src/render/model-atlas";
import { SHOWCASE_MODELS } from "../tools/scenarios/looks-showcase";
import { fakeGl } from "./fake-gl";

describe("the showcase", () => {
  test("is the scenarios': no model of the game's atlas is one of it, and the legacy weapons keep the first rows", () => {
    expect(MODELS.all.filter((m) => m.id.startsWith("show-"))).toEqual([]);
    expect(SHOWCASE_MODELS.length).toBeGreaterThan(50);
    for (const m of SHOWCASE_MODELS) expect(m.id.startsWith("show-")).toBe(true);
    expect(modelRow("legacy-carbine")).toBe(1);
    expect(MODELS.all[8]!.id.startsWith("legacy-")).toBe(false);
  });

  test("packs after the game's models, which keep their rows", () => {
    const own = packAtlas(MODELS.all, MATERIALS.all);
    const both = packAtlas([...MODELS.all, ...SHOWCASE_MODELS], MATERIALS.all);
    for (const m of SHOWCASE_MODELS) expect(modelPages(m)).toBe(1);
    expect(atlasRows([...MODELS.all, ...SHOWCASE_MODELS]).rows).toBe(atlasRows(MODELS.all).rows + SHOWCASE_MODELS.length);
    // Every row of the game's own is the same texel for texel — but H5.w, where a model of more than a page says
    // which row its second page is in: those rows come after the last model's, so they move down with the new ones.
    const rows = (MODELS.size + 1) * ATLAS_WIDTH * 4;
    const firstPages = (a: Float32Array): Float32Array => {
      const copy = a.slice(0, rows);
      for (let row = 1; row <= MODELS.size; row++) copy[(row * ATLAS_WIDTH + 5) * 4 + 3] = 0;
      return copy;
    };
    expect(firstPages(both.data)).toEqual(firstPages(own.data));
    const { more } = atlasRows(MODELS.all);
    const moved = atlasRows([...MODELS.all, ...SHOWCASE_MODELS]).more.slice(0, MODELS.size);
    expect(moved).toEqual(more.map((row) => (row === 0 ? 0 : row + SHOWCASE_MODELS.length)));
  });
});

describe("models added as the page runs (__scrim.ext.looks.add)", () => {
  const mat: MaterialDef = { ...MATERIALS.get("steel"), id: "test-added-steel" };
  const a: ModelDef = { id: "test-added-a", parts: [box(0, 1, { mat: "test-added-steel", w: 0.1 })] };
  const b: ModelDef = { id: "test-added-b", parts: [box(0, 1, { mat: "steel", w: 0.1 }), box(1, 2, { mat: "brass", w: 0.1 })] };
  const models = MODELS.size;
  const materials = MATERIALS.size;
  afterAll(() => {
    for (const m of [a, b]) if (MODELS.has(m.id)) MODELS.remove(m.id);
    if (MATERIALS.has(mat.id)) MATERIALS.remove(mat.id);
  });

  test("a list the atlas cannot pack, or a registry would refuse, throws and adds nothing", () => {
    const bad: ModelDef = { id: "test-added-bad", parts: [box(0, 1, { mat: "test-no-such", w: 0.1 })] };
    expect(() => addModels([a, bad], [mat])).toThrow('model "test-added-bad" part 0: unknown material "test-no-such"');
    expect([MODELS.size, MATERIALS.size]).toEqual([models, materials]);
    // The same id twice, a number that is none: the registries' own refusals, before a material has joined.
    expect(() => addModels([a, a], [mat])).toThrow('Duplicate model "test-added-a"');
    expect(() => addModels([{ ...a, parts: [{ ...a.parts[0]!, len: Number.NaN }] }], [mat])).toThrow(/parts\[0\]\.len is NaN/);
    expect(() => addModels([a], [mat, mat])).toThrow('Duplicate material "test-added-steel"');
    expect([MODELS.size, MATERIALS.size]).toEqual([models, materials]);
  });

  test("they join after the game's, once: rows past the last, the game's own unmoved", () => {
    const carbine = modelRow("carbine");
    expect(addModels([a, b], [mat])).toBe(2);
    expect([MODELS.size, MATERIALS.size]).toEqual([models + 2, materials + 1]);
    expect([modelRow(a.id), modelRow(b.id), modelRow("carbine")]).toEqual([models + 1, models + 2, carbine]);
    expect(MATERIALS.index(mat.id)).toBe(materials);
    // Handed them again (a scenario run twice on one page): nothing more to add.
    expect(addModels([a, b], [mat])).toBe(0);
    expect(MODELS.size).toBe(models + 2);
    // What draws a row is asked of the registry as it is now (a model with a custom part: client/looks/model-custom.ts).
    expect([hasCustomPart(modelRow(a.id)), hasCustomPart(modelRow("legacy-carbine"))]).toEqual([false, true]);
  });

  test("a model of more than a page is drawn by the program that turns the atlas's pages, any other by the lean one", () => {
    const wide: ModelDef = { id: "test-added-wide", parts: Array.from({ length: PAGE_PARTS + 1 }, (_, i) => box(i, i + 0.5, { mat: "steel", w: 0.1 })) };
    const full: ModelDef = { id: "test-added-full", parts: wide.parts.slice(0, PAGE_PARTS) };
    expect(addModels([wide, full])).toBe(2);
    try {
      expect([hasPages(modelRow(wide.id)), hasPages(modelRow(full.id)), hasPages(modelRow("carbine")), hasPages(0)]).toEqual([true, false, false, false]);
      expect([modelShader(modelRow(wide.id)), modelShader(modelRow(full.id)), modelShader(modelRow("legacy-carbine"))]).toEqual(["model-paged", "model", "model-custom"]);
      // A hand holds a page: the soldiers' programs read no further, so a model of more is refused, not drawn short.
      expect(() => wield(1, wide.id)).toThrow(`model "test-added-wide": ${PAGE_PARTS + 1} parts (a hand holds at most ${PAGE_PARTS}, a page of the atlas)`);
      expect(() => useModel("carbine", wide.id)).toThrow(/a hand holds at most 64/);
      expect([wieldedRow(1), itemModel("carbine")]).toEqual([0, "carbine"]);
      wield(1, full.id);
      expect(wieldedRow(1)).toBe(modelRow(full.id));
      wield(1, null);
    } finally {
      MODELS.remove(wide.id);
      MODELS.remove(full.id);
    }
    expect(MODELS.size).toBe(models + 2);
  });

  test("the atlas's texture is filled again when a list has grown, and only then", () => {
    const fake = fakeGl();
    const list = [...MODELS.all];
    const mats = [...MATERIALS.all];
    const atlas = new ModelAtlas(fake.gl, list, mats);
    const fills = (): number => fake.named("texImage2D").length;
    expect(fills()).toBe(1);
    atlas.sync(list, mats);
    expect(fills()).toBe(1);
    list.push({ id: "test-added-later", parts: [box(0, 1, { mat: "steel", w: 0.1 })] });
    atlas.sync(list, mats);
    expect(fills()).toBe(2);
    const packed = packAtlas(list, mats);
    const [, , , width, height, , , , data] = fake.named("texImage2D")[1]!.args as [number, number, number, number, number, number, number, number, Float32Array];
    expect([width, height]).toEqual([ATLAS_WIDTH, packed.height]);
    expect(data).toEqual(packed.data);
    // On its own unit (the world's other textures keep theirs), bound before it is filled.
    expect(fake.named("activeTexture").at(-1)!.args[0]).toBe(fake.enumOf("TEXTURE0") + TEX_UNIT.models);
    const order = fake.calls.map((c) => c.name);
    expect(order.lastIndexOf("bindTexture")).toBeLessThan(order.lastIndexOf("texImage2D"));
    atlas.sync(list, mats);
    expect(fills()).toBe(2);
    // A material alone is a reason too.
    mats.push({ ...MATERIALS.get("steel"), id: "test-added-brass" });
    atlas.sync(list, mats);
    expect(fills()).toBe(3);
  });

  test("a list that does not pack throws at every sync until it is put right: no frame is drawn from a stale atlas", () => {
    const fake = fakeGl();
    const list = [...MODELS.all];
    const atlas = new ModelAtlas(fake.gl, list, MATERIALS.all);
    list.push({ id: "test-added-wrong", parts: [box(0, 1, { mat: "test-no-such", w: 0.1 })] });
    expect(() => atlas.sync(list, MATERIALS.all)).toThrow('unknown material "test-no-such"');
    expect(() => atlas.sync(list, MATERIALS.all)).toThrow('unknown material "test-no-such"');
    expect(fake.named("texImage2D").length).toBe(1);
    list[list.length - 1] = { id: "test-added-right", parts: [box(0, 1, { mat: "steel", w: 0.1 })] };
    atlas.sync(list, MATERIALS.all);
    expect(fake.named("texImage2D").length).toBe(2);
  });
});
