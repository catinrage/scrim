/**
 * A scenario's own models (M4.7): the showcase (`show-*`: tools/scenarios/looks-showcase.ts) is no longer in the
 * game's atlas — the `models` scenario hands it to the page it drives (`__scrim.ext.looks.add`), and the atlas
 * packs again with it after the game's models, whose rows do not move.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { box } from "../src/client/looks/model-parts";
import { hasCustomPart } from "../src/client/looks/model-custom";
import { MATERIALS, MODELS, modelRow } from "../src/client/looks/models";
import type { MaterialDef, ModelDef } from "../src/client/looks/model-types";
import { addModels } from "../src/client/systems/looks";
import { ATLAS_WIDTH, atlasRows, ModelAtlas, packAtlas } from "../src/render/model-atlas";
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
    expect(atlasRows([...MODELS.all, ...SHOWCASE_MODELS]).rows).toBe(atlasRows(MODELS.all).rows + SHOWCASE_MODELS.length);
    // Every row of the game's own is the same texel for texel (no model of either list has a second page).
    const rows = (MODELS.size + 1) * ATLAS_WIDTH * 4;
    expect(both.data.subarray(0, rows)).toEqual(own.data.subarray(0, rows));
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

  test("a list the atlas cannot pack throws and adds nothing", () => {
    const bad: ModelDef = { id: "test-added-bad", parts: [box(0, 1, { mat: "test-no-such", w: 0.1 })] };
    expect(() => addModels([a, bad], [mat])).toThrow('model "test-added-bad" part 0: unknown material "test-no-such"');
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

  test("the atlas's texture is filled again when a list has grown, and only then", () => {
    const fake = fakeGl();
    const list = [...MODELS.all];
    const atlas = new ModelAtlas(fake.gl, list, MATERIALS.all);
    const fills = (): number => fake.named("texImage2D").length;
    expect(fills()).toBe(1);
    atlas.sync(list, MATERIALS.all);
    expect(fills()).toBe(1);
    list.push({ id: "test-added-later", parts: [box(0, 1, { mat: "steel", w: 0.1 })] });
    atlas.sync(list, MATERIALS.all);
    expect(fills()).toBe(2);
    const [, , , width, height] = fake.named("texImage2D")[1]!.args as number[];
    expect([width, height]).toEqual([ATLAS_WIDTH, packAtlas(list, MATERIALS.all).height]);
    // On its own unit (the world's other textures keep theirs).
    expect(fake.named("activeTexture").at(-1)!.args[0]).toBe(fake.enumOf("TEXTURE0") + 11);
    atlas.sync(list, MATERIALS.all);
    expect(fills()).toBe(2);
  });
});
