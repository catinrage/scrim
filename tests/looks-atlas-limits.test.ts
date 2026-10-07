/**
 * The model atlas's limits (M4.7; defect J6: the first atlas was full — 64 of 64 materials, 15 of 16 animation codes,
 * 60 of 64 parts — and one more animation would have landed in another field's bits without a word). Now nothing
 * overflows in silence: a value past its field, a model past its parts, an atlas past its rows each throw as the
 * atlas is packed, naming what broke it; and the game's own content is packed here and held to a share of every
 * limit, so the room runs out in this test long before it does at boot.
 */
import { describe, expect, test } from "bun:test";
import { ITEM_LOOKS } from "../src/client/looks/index";
import { box, cluster, tube } from "../src/client/looks/model-parts";
import { MATERIALS, MODELS } from "../src/client/looks/models";
import { ANIM, DETAIL, PART_FLAG, SHAPE, type MaterialDef, type ModelDef, type PartDef } from "../src/client/looks/model-types";
import {
  atlasRows,
  atlasUse,
  BIN_TEXEL,
  CLUSTER_TUBES,
  CUSTOM_PARTS,
  ITEM_PARTS,
  MAT_X,
  MAX_MATERIALS,
  MAX_PARTS,
  MAX_ROWS,
  MODEL_BINS,
  MODEL_HEADER,
  modelBins,
  modelBounds,
  modelPages,
  modelSteps,
  packAtlas,
  PAGE_PARTS,
  PAGE_SHIFT,
  PART_TEXELS,
  partBox,
  partCodes,
  partExtent,
  partRadius,
  turnQuat,
  type AtlasData,
} from "../src/render/model-atlas";
import { assertCodeTables, CODE, codeLayoutProblem, codeUse, fieldMax, packCode, unpackCode, WORD_BITS } from "../src/render/model-code";

/** The share of a limit the game's content may take before this test asks for the limit to be raised. */
const SHARE = 0.75;

const texel = (a: AtlasData, row: number, i: number): number[] => [...a.data.subarray((row * a.width + i) * 4, (row * a.width + i) * 4 + 4)];

/** Part i of the model in row `row`, texel by texel, the way the shader finds it (render/glsl/model.ts drawModel). */
function readPart(a: AtlasData, row: number, i: number): number[][] {
  const page = i >> PAGE_SHIFT;
  const prow = page === 0 ? row : texel(a, row, 5)[3]! + page - 1;
  const base = MODEL_HEADER + (i & (PAGE_PARTS - 1)) * PART_TEXELS;
  return [0, 1, 2, 3, 4].map((k) => texel(a, prow, base + k));
}

/** Material m's texels, the way the shader finds them (render/glsl/model-materials.ts mMaterial). */
const readMaterial = (a: AtlasData, m: number): number[][] => [0, 1, 2, 3].map((k) => texel(a, m, MAT_X + k));

const f32 = (xs: readonly number[]): number[] => xs.map(Math.fround);

/** A model of `n` small boxes in a row along x, each of its own size. */
function long(id: string, n: number, mat = "steel"): ModelDef {
  return { id, parts: Array.from({ length: n }, (_, i) => box(i * 0.1, i * 0.1 + 0.08, { mat, w: 0.01 + i * 1e-4, h: 0.02, z: 0.02 })) };
}

describe("the atlas's limits against the game's content", () => {
  const use = atlasUse(MODELS.all, MATERIALS.all);
  const of = (what: string) => use.find((u) => u.what === what)!;

  test("the limits are what the atlas was widened to: 256 materials and parts and 64 animations at least", () => {
    expect(MAX_MATERIALS).toBeGreaterThanOrEqual(256);
    expect(MAX_PARTS).toBeGreaterThanOrEqual(256);
    expect(fieldMax("anim") + 1).toBeGreaterThanOrEqual(64);
    // A material has a row of the atlas, and a part's code a number for every one of them.
    expect(MAX_MATERIALS).toBe(Math.min(fieldMax("material") + 1, MAX_ROWS));
    expect(CUSTOM_PARTS).toBeLessThanOrEqual(fieldMax("custom"));
  });

  test("the game's models and materials pack, and every table they grow in has room left", () => {
    expect(() => packAtlas(MODELS.all, MATERIALS.all)).not.toThrow();
    expect(use.map((u) => u.what)).toEqual(["materials", "rows", "parts of the largest model", "shape codes", "anim codes", "detail codes", "custom codes", "flags bits"]);
    // What content adds to as it grows: over SHARE of a limit, raise the limit (render/model-code.ts CODE,
    // render/model-atlas.ts MAX_ROWS) before the content that would pass it is written.
    for (const what of ["materials", "rows", "shape codes", "anim codes", "detail codes", "custom codes", "flags bits"]) {
      const u = of(what);
      expect({ what, used: u.used, within: u.used <= u.limit * SHARE }).toEqual({ what, used: u.used, within: true });
    }
    // A model's parts are its own: the packer stops one past MAX_PARTS.
    expect(of("parts of the largest model").used).toBeLessThanOrEqual(MAX_PARTS);
    expect(of("materials").used).toBe(MATERIALS.size);
  });

  test("an item's model keeps to ITEM_PARTS: what a hand holds is small on the screen", () => {
    // (A piece of armour is worn from its slot, never in a hand: its model is what lies on the floor, a page at most.)
    const worn = new Set(ITEM_LOOKS.all.filter((l) => l.armour).map((l) => l.model));
    for (const m of MODELS.all) if (m.anchors && !worn.has(m.id)) expect({ id: m.id, parts: m.parts.length <= ITEM_PARTS }).toEqual({ id: m.id, parts: true });
  });

  test("what a soldier's program draws keeps to a page: an item's model in every mode, and the pack worn for it", () => {
    // (The soldiers' programs read one page: render/glsl/model.ts. An item's own model is refused by the packer —
    // it has anchors —; a pack has none, so it is held to the page here.)
    for (const look of ITEM_LOOKS.all) {
      const drawn = [look.model, ...(look.modes ?? []).flatMap((m) => (m.model ? [m.model] : [])), ...(look.pack ? [look.pack] : [])];
      for (const id of drawn) expect({ item: look.id, model: id, parts: MODELS.get(id).parts.length <= PAGE_PARTS }).toEqual({ item: look.id, model: id, parts: true });
    }
  });
});

describe("the part code (render/model-code.ts)", () => {
  test("its fields do not overlap, and each word is a whole number a float holds, after the shader's + 0.5 too", () => {
    expect(codeLayoutProblem()).toBeNull();
    expect(codeLayoutProblem({ a: { word: 0, shift: 0, bits: 5 }, b: { word: 0, shift: 4, bits: 3 } })).toMatch(/"b" overlaps/);
    expect(codeLayoutProblem({ a: { word: 1, shift: 0, bits: 12 }, b: { word: 1, shift: 12, bits: 12 } })).toMatch(/word 1 is 24 bits/);
    const full = Object.fromEntries(Object.keys(CODE).map((k) => [k, fieldMax(k as keyof typeof CODE)])) as Parameters<typeof packCode>[0];
    for (const word of packCode(full, "the fullest part")) {
      expect(word).toBeLessThan(2 ** WORD_BITS);
      expect(Math.floor(Math.fround(Math.fround(word) + 0.5))).toBe(word);
    }
    expect(unpackCode(...packCode(full, "the fullest part"))).toEqual(full);
  });

  test("a value past its field throws, naming the model, the part, the field and its limit", () => {
    const ok = { shape: 1, anim: 2, detail: 3, custom: 0, material: 4, flags: 5 };
    expect(unpackCode(...packCode(ok, "x"))).toEqual(ok);
    expect(() => packCode({ ...ok, anim: fieldMax("anim") + 1 }, 'model "test-wide" part 3')).toThrow('model "test-wide" part 3: anim 128 does not fit its 7 bits (0 to 127)');
    expect(() => packCode({ ...ok, material: fieldMax("material") + 1 }, 'model "test-wide" part 0')).toThrow(/part 0: material 4096 does not fit its 12 bits \(0 to 4095\)/);
    expect(() => packCode({ ...ok, flags: 1 << CODE.flags.bits }, "p")).toThrow(/flags 1024 does not fit/);
    expect(() => packCode({ ...ok, detail: -1 }, "p")).toThrow(/detail -1 does not fit/);
    expect(() => packCode({ ...ok, shape: 1.5 }, "p")).toThrow(/shape 1.5 does not fit/);
    expect(() => partCodes(tube(0, 1, { mat: "steel", r: 0.1 }), fieldMax("material") + 1, 'model "test-m" part 7')).toThrow(/model "test-m" part 7: material 4096/);
  });

  test("a table that outgrew its field throws as the atlas is packed, before a part uses its new entry", () => {
    // What the first atlas let through (J6): one animation more than its field held landed in the next field's bits.
    const tables = { shape: SHAPE, anim: ANIM, detail: DETAIL, flags: PART_FLAG };
    expect(() => assertCodeTables(CUSTOM_PARTS, tables)).not.toThrow();
    expect(() => assertCodeTables(CUSTOM_PARTS, { ...tables, anim: { ...ANIM, wobble: fieldMax("anim") } })).not.toThrow();
    expect(() => assertCodeTables(CUSTOM_PARTS, { ...tables, anim: { ...ANIM, wobble: 128 } })).toThrow("the anim table reaches 128, its field's 7 bits hold 0 to 127");
    expect(() => assertCodeTables(CUSTOM_PARTS, { ...tables, detail: { ...DETAIL, dots: 64 } })).toThrow("the detail table reaches 64, its field's 6 bits hold 0 to 63");
    expect(() => assertCodeTables(CUSTOM_PARTS, { ...tables, shape: { ...SHAPE, cone: 32 } })).toThrow("the shape table reaches 32, its field's 5 bits hold 0 to 31");
    expect(() => assertCodeTables(CUSTOM_PARTS, { ...tables, flags: { ...PART_FLAG, mirrored: 1 << CODE.flags.bits } })).toThrow(/the flags table reaches 1039, its field's 10 bits hold 0 to 1023/);
    expect(() => assertCodeTables(fieldMax("custom") + 1)).toThrow(/the custom table reaches 32, its field's 5 bits hold 0 to 31/);
    // How full: the codes a table has (a code is free whatever its number), the highest it reaches.
    expect(codeUse(CUSTOM_PARTS, { ...tables, anim: { none: 0, far: 100 } }).find((u) => u.what === "anim")).toEqual({ what: "anim", used: 2, limit: 128, top: 100 });
  });
});

describe("packing past a limit", () => {
  const steel = MATERIALS.all;

  test("an unknown name throws: a material, a shape, an animation, a pattern, a finish", () => {
    const bad = (part: Partial<PartDef>) => () => packAtlas([{ id: "test-bad", parts: [{ ...box(0, 1, { mat: "steel", w: 0.1 }), ...part } as PartDef] }], steel);
    expect(bad({ mat: "no-such" })).toThrow('model "test-bad" part 0: unknown material "no-such"');
    expect(bad({ shape: "blob" as PartDef["shape"] })).toThrow('model "test-bad" part 0: unknown shape "blob"');
    expect(bad({ anim: "wobble" as PartDef["anim"] })).toThrow('model "test-bad" part 0: unknown animation "wobble"');
    expect(bad({ detail: "dots" as PartDef["detail"] })).toThrow('model "test-bad" part 0: unknown pattern "dots"');
    const odd = { ...steel[0]!, id: "test-odd", finish: "chrome" as MaterialDef["finish"] };
    expect(() => packAtlas([], [odd])).toThrow('material "test-odd": unknown finish "chrome"');
    // A name every object answers to is no name of a table.
    expect(bad({ shape: "constructor" as PartDef["shape"] })).toThrow('unknown shape "constructor"');
    expect(bad({ anim: "toString" as PartDef["anim"] })).toThrow('unknown animation "toString"');
    expect(() => packAtlas([], [{ ...odd, finish: "__proto__" as MaterialDef["finish"] }])).toThrow('unknown finish "__proto__"');
  });

  test("a tuple one number short, or a cluster with no whole number of tubes, throws: nothing slides a place along", () => {
    const short = [0.1, 0.2] as unknown as MaterialDef["albedo"];
    expect(() => packAtlas([], [{ ...steel[0]!, id: "test-short", albedo: short }])).toThrow('material "test-short": its albedo must be 3 numbers');
    expect(() => packAtlas([], [{ ...steel[0]!, id: "test-short", glow: short }])).toThrow('material "test-short": its glow must be 3 numbers');
    expect(() => packAtlas([], [{ ...steel[0]!, id: "test-short", wearTo: short }])).toThrow('material "test-short": what it wears to must be 3 numbers');
    const one = long("test-held", 1);
    expect(() => packAtlas([{ ...one, held: { len: 0.1, color: short } }], steel)).toThrow('model "test-held": its held magazine\'s colour must be 3 numbers');
    expect(() => packAtlas([{ ...one, rest: { roll: 0, legacy: { mid: 0.1, shadow: [0.4] as unknown as [number, number] } } }], steel)).toThrow('model "test-held": its legacy shadow must be 2 numbers');
    const tubes = (n: number): ModelDef => ({ id: "test-tubes", parts: [box(0, 1, { mat: "steel", w: 0.1 }), { ...cluster(0, 1, { mat: "steel", count: 4, r: 0.01, radius: 0.03 }), n }] });
    for (const n of [1, 6, CLUSTER_TUBES]) expect(() => packAtlas([tubes(n)], steel)).not.toThrow();
    for (const n of [0, 2.5, -1, CLUSTER_TUBES + 1]) expect(() => packAtlas([tubes(n)], steel)).toThrow(`model "test-tubes" part 1: a cluster of ${n} tubes (a whole number, 1 to ${CLUSTER_TUBES})`);
  });

  test("too many parts, materials or rows throw with their limit", () => {
    expect(() => packAtlas([long("test-long", MAX_PARTS)], steel)).not.toThrow();
    expect(() => packAtlas([long("test-long", MAX_PARTS + 1)], steel)).toThrow(`model "test-long": ${MAX_PARTS + 1} parts (at most ${MAX_PARTS})`);
    // What a hand holds keeps to a page: the soldiers' programs read no further (render/glsl/model.ts).
    const held = (n: number): ModelDef => ({ ...long("test-held", n), anchors: MODELS.get("carbine").anchors! });
    expect(() => packAtlas([held(PAGE_PARTS)], steel)).not.toThrow();
    expect(() => packAtlas([held(PAGE_PARTS + 1)], steel)).toThrow(`model "test-held": ${PAGE_PARTS + 1} parts, and anchors (a hand holds it: at most ${PAGE_PARTS}, a page)`);
    const many = (n: number): MaterialDef[] => Array.from({ length: n }, (_, i) => ({ ...steel[0]!, id: `test-mat-${i}` }));
    const last: ModelDef = { id: "test-last", parts: [box(0, 1, { mat: `test-mat-${MAX_MATERIALS - 1}`, w: 0.1 })] };
    const a = packAtlas([last], many(MAX_MATERIALS));
    expect(unpackCode(readPart(a, 1, 0)[4]![0]!, readPart(a, 1, 0)[4]![3]!).material).toBe(MAX_MATERIALS - 1);
    expect(readMaterial(a, MAX_MATERIALS - 1)[0]).toEqual(f32([...steel[0]!.albedo, steel[0]!.spec]));
    expect(a.height).toBe(MAX_MATERIALS);
    expect(() => packAtlas([last], many(MAX_MATERIALS + 1))).toThrow(`${MAX_MATERIALS + 1} materials (at most ${MAX_MATERIALS}: a row of the atlas each)`);
    const small = (n: number): ModelDef[] => Array.from({ length: n }, (_, i) => long(`test-small-${i}`, 1));
    expect(() => packAtlas(small(MAX_ROWS - 1), steel)).not.toThrow();
    expect(() => packAtlas(small(MAX_ROWS), steel)).toThrow(`the model atlas needs ${MAX_ROWS + 1} rows for ${MAX_ROWS} models and ${steel.length} materials (at most ${MAX_ROWS})`);
  });
});

describe("a model of more than PAGE_PARTS parts", () => {
  // A long model between two short ones, then another long one: their later pages follow the last model's row.
  const turned: ModelDef = { id: "test-turned", parts: [...long("x", 70).parts, tube(7.2, 7.4, { mat: "brass", r: 0.02, solid: true, turn: { yaw: 0.4, pitch: 0.2 }, detail: "ribs", n: 6, anim: "action", travel: 0.03 }), cluster(7.5, 7.7, { mat: "gunmetal", count: 5, r: 0.01, radius: 0.03 })] };
  const models: ModelDef[] = [long("test-a", 3), long("test-wide", 150, "black"), long("test-b", PAGE_PARTS), turned, long("test-full", MAX_PARTS)];
  const a = packAtlas(models, MATERIALS.all);

  test("continues in pages of its own, in the rows after the last model's", () => {
    expect(models.map(modelPages)).toEqual([1, 3, 1, 2, 4]);
    const { more, rows } = atlasRows(models);
    expect(more).toEqual([0, 6, 0, 8, 9]);
    expect(rows).toBe(12);
    expect(a.height).toBe(Math.max(12, MATERIALS.size));
    // H0: its part count and its loop's steps (a cluster's a step a tube); H5.w: the row of its second page.
    models.forEach((m, i) => {
      expect(texel(a, i + 1, 0)[0]).toBe(m.parts.length);
      expect(texel(a, i + 1, 0)[3]).toBe(modelSteps(m));
      expect(texel(a, i + 1, 5)[3]).toBe(more[i]!);
    });
    expect(modelSteps(turned)).toBe(72 + 4);
  });

  test("every part reads back from its page as the shader reads it: place, sizes, turn or box, code", () => {
    models.forEach((m, at) => {
      m.parts.forEach((p, i) => {
        const t = readPart(a, at + 1, i);
        expect(t[0]).toEqual(f32([p.at.x, p.at.y, p.at.z, partRadius(p)]));
        expect(t[1]).toEqual(f32([p.len, p.w0, p.w1, p.round ?? 0]));
        expect(t[2]).toEqual(f32([p.h0, p.h1, p.bevel ?? 0, p.param ?? 0]));
        expect(t[3]).toEqual(f32(p.turn ? turnQuat(p.turn.yaw, p.turn.pitch, p.turn.roll) : [...partExtent(p), 0]));
        const [codeA, codeB] = partCodes(p, MATERIALS.index(p.mat));
        expect(t[4]).toEqual(f32([codeA, p.n ?? 0, p.travel ?? 0, codeB]));
      });
    });
    // Part 64 is its second page's first, part 149 its third's: not in the model's own row.
    expect(readPart(a, 2, 64)[0]).toEqual(texel(a, 6, MODEL_HEADER));
    expect(readPart(a, 2, 149)[0]).toEqual(texel(a, 7, MODEL_HEADER + (149 - 128) * PART_TEXELS));
    expect(readPart(a, 5, MAX_PARTS - 1)[0]).toEqual(texel(a, 11, MODEL_HEADER + (PAGE_PARTS - 1) * PART_TEXELS));
  });

  test("each page has its own bins, of its own parts, in its own row; the rest of a later page's header is empty", () => {
    const { more } = atlasRows(models);
    models.forEach((m, at) => {
      let seen = 0;
      const b = modelBounds(m);
      const w = (b.max[0] - b.min[0]) / MODEL_BINS;
      for (let page = 0; page < modelPages(m); page++) {
        const row = page === 0 ? at + 1 : more[at]! + page - 1;
        const bins = modelBins(m, page);
        bins.forEach((words, k) => expect(texel(a, row, BIN_TEXEL + k)).toEqual(words));
        // As the atlas holds them, each bin has the page's parts that reach into its slice of x (within the bins' 2 mm), and no other.
        m.parts.slice(page * PAGE_PARTS, (page + 1) * PAGE_PARTS).forEach((p, slot) => {
          const pb = partBox(p, m);
          for (let k = 0; k < MODEL_BINS; k++) {
            const x0 = b.min[0] + k * w;
            const reaches = (pad: number): boolean => pb.max[0] >= x0 - pad && pb.min[0] <= x0 + w + pad;
            const has = ((texel(a, row, BIN_TEXEL + k)[slot >> 4]! >> (slot & 15)) & 1) === 1;
            if (reaches(0.0019) && !has) throw new Error(`${m.id} part ${page * PAGE_PARTS + slot} missing from bin ${k} of page ${page}`);
            if (!reaches(0.0021) && has) throw new Error(`${m.id} part ${page * PAGE_PARTS + slot} in bin ${k} of page ${page}, which it does not reach`);
          }
        });
        // Every part of the page is in a bin (it reaches into one slice at least), and no part of another page is.
        const inPage = Math.min(PAGE_PARTS, m.parts.length - page * PAGE_PARTS);
        for (let slot = 0; slot < PAGE_PARTS; slot++) {
          const there = bins.some((words) => ((words[slot >> 4]! >> (slot & 15)) & 1) === 1);
          expect({ id: m.id, page, slot, there }).toEqual({ id: m.id, page, slot, there: slot < inPage });
        }
        seen += inPage;
        if (page > 0) for (let h = 0; h < BIN_TEXEL; h++) expect(texel(a, row, h)).toEqual([0, 0, 0, 0]);
      }
      expect(seen).toBe(m.parts.length);
    });
  });

  test("the game's own models read back the same way, with their materials", () => {
    const real = packAtlas(MODELS.all, MATERIALS.all);
    MODELS.all.forEach((m, at) => {
      m.parts.forEach((p, i) => {
        const t = readPart(real, at + 1, i);
        expect(t[0]).toEqual(f32([p.at.x, p.at.y, p.at.z, partRadius(p)]));
        const code = unpackCode(t[4]![0]!, t[4]![3]!);
        const mat = MATERIALS.all[code.material]!;
        expect({ id: m.id, i, mat: mat.id }).toEqual({ id: m.id, i, mat: p.mat });
        expect(readMaterial(real, code.material)[0]).toEqual(f32([...mat.albedo, mat.spec]));
      });
    });
  });
});
