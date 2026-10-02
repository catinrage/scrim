import { describe, expect, test } from "bun:test";
import { ANIM, DETAIL, FINISH, PART_FLAG, SHAPE, type ModelDef } from "../src/client/looks/model-types";
import { box, custom, P, tube } from "../src/client/looks/model-parts";
import { MATERIALS, MODELS, modelAt, modelRow } from "../src/client/looks/models";
import {
  ATLAS_WIDTH,
  atlasRows,
  BIN_TEXEL,
  CUSTOM_PARTS,
  MODEL_BINS,
  modelBins,
  modelPages,
  partBox,
  ITEM_PARTS,
  MAT_PER_ROW,
  MAT_ROW_SHIFT,
  MAT_TEXELS,
  MAT_X,
  MAX_PARTS,
  MODEL_HEADER,
  modelBounds,
  modelSteps,
  packAtlas,
  PAGE_PARTS,
  PAGE_SHIFT,
  PART_TEXELS,
  partCodes,
  partExtent,
  partRadius,
  quatRotate,
  turnQuat,
} from "../src/render/model-atlas";
import { CODE_GLSL, unpackCode, WORD_BITS } from "../src/render/model-code";
import { MODEL_DEFS } from "../src/render/glsl/model-defs";
import { WEAPON_GEOMETRY } from "../src/client/rig/holds";
import { SHOWCASE_MODELS } from "../tools/scenarios/looks-showcase";

const atlas = packAtlas(MODELS.all, MATERIALS.all);
const texel = (row: number, i: number): number[] => [...atlas.data.subarray((row * atlas.width + i) * 4, (row * atlas.width + i) * 4 + 4)];
/** Texel k of material m, where the shader reads it (render/glsl/model-materials.ts mMaterial). */
const matTexel = (m: number, k: number): number[] => texel(m >> MAT_ROW_SHIFT, MAT_X + (m & (MAT_PER_ROW - 1)) * MAT_TEXELS + k);
const close = (a: readonly number[], b: readonly number[], eps = 1e-9) => a.forEach((v, i) => expect(Math.abs(v - b[i]!)).toBeLessThan(eps));

describe("the model atlas", () => {
  test("a row per model — more for one of more than PAGE_PARTS parts — and the materials in the last columns", () => {
    expect(atlas.width).toBe(ATLAS_WIDTH);
    expect(ATLAS_WIDTH).toBe(MODEL_HEADER + PART_TEXELS * PAGE_PARTS + MAT_PER_ROW * MAT_TEXELS);
    expect(MAT_X).toBe(MODEL_HEADER + PART_TEXELS * PAGE_PARTS);
    expect([PAGE_PARTS, MAT_PER_ROW]).toEqual([1 << PAGE_SHIFT, 1 << MAT_ROW_SHIFT]);
    const { rows } = atlasRows(MODELS.all);
    expect(rows).toBe(1 + MODELS.all.reduce((sum, m) => sum + modelPages(m), 0));
    expect(atlas.height).toBe(Math.max(rows, Math.ceil(MATERIALS.size / MAT_PER_ROW)));
    expect(atlas.data.length).toBe(atlas.width * atlas.height * 4);
  });

  test("today's weapons keep the old kinds' numbers as their rows (the soldier shader's uExtra[15].x)", () => {
    const ids = ["carbine", "scattergun", "longshot", "sidearm", "knife", "he", "flash", "smoke"];
    ids.forEach((id, i) => {
      expect(modelRow(`legacy-${id}`)).toBe(i + 1);
      expect(modelAt(i + 1)!.id).toBe(`legacy-${id}`);
    });
    expect(modelAt(0)).toBeUndefined();
  });

  test("a legacy weapon's header: one custom part, its bore, the old lying rule and magazine", () => {
    const row = modelRow("legacy-carbine");
    expect(texel(row, 0)).toEqual([1, Math.fround(0.05), 1, 1]);
    expect(texel(row, 3)).toEqual([Math.fround(0.11), 0, Math.fround(0.45), Math.fround(0.035)]);
    expect(texel(row, 4)[0]).toBe(Math.fround(0.07));
    const part = texel(row, MODEL_HEADER + 4);
    expect(unpackCode(part[0]!, part[3]!)).toMatchObject({ shape: SHAPE.custom, custom: 1 });
    // The sidearm's bore, the knife's none, the grenades' none (the old weaponBore).
    expect(texel(modelRow("legacy-sidearm"), 0)[1]).toBe(Math.fround(0.045));
    expect(texel(modelRow("legacy-knife"), 0)[1]).toBe(0);
    expect(texel(modelRow("legacy-knife"), 4)[0]).toBe(0);
  });

  test("H0.w: the steps of the shader's loop over the parts, a cluster's a step a tube", () => {
    const clustered = MODELS.all.filter((m) => m.parts.some((p) => p.shape === "cluster"));
    expect(clustered.length).toBeGreaterThan(0);
    for (const m of MODELS.all) {
      const tubes = m.parts.reduce((sum, p) => sum + (p.shape === "cluster" ? Math.max(p.n ?? 0, 1) - 1 : 0), 0);
      expect(modelSteps(m)).toBe(m.parts.length + tubes);
      expect(texel(modelRow(m.id), 0)[3]).toBe(modelSteps(m));
    }
  });

  test("the legacy weapons carry the rig's anchors", () => {
    for (const id of ["carbine", "scattergun", "longshot", "sidearm", "knife", "he"] as const) expect(MODELS.get(`legacy-${id}`).anchors).toEqual(WEAPON_GEOMETRY[id]);
  });

  test("materials sit in the atlas's last columns, four texels each, MAT_PER_ROW a row", () => {
    MATERIALS.all.forEach((m, i) => {
      const [r, g, b, spec] = matTexel(i, 0);
      close([r!, g!, b!, spec!], [...m.albedo, m.spec].map(Math.fround));
      close(matTexel(i, 1), [m.gloss, FINISH[m.finish], m.wear, m.grain].map(Math.fround));
      close(matTexel(i, 2), [...m.wearTo, m.clear ?? 0].map(Math.fround));
      close(matTexel(i, 3), [...m.glow, 0].map(Math.fround));
    });
    // Beside the models' rows, not in them: a model's last part ends where they start.
    expect(MODEL_HEADER + PAGE_PARTS * PART_TEXELS).toBe(MAT_X);
  });

  test("a part's code packs its shape, material, animation, detail and flags exactly, in two floats", () => {
    const p = { ...tube(0, 0.2, { mat: "steel", r: 0.01, solid: true, turn: { yaw: 0.3 }, detail: "ribs", n: 8, anim: "action", travel: 0.05 }), round: 1 };
    const [a, b] = partCodes(p, 37);
    for (const word of [a, b]) {
      // A whole number a float holds, and still after the shader's + 0.5.
      expect(word).toBeLessThan(2 ** WORD_BITS);
      expect(Math.fround(word)).toBe(word);
      expect(Math.floor(Math.fround(Math.fround(word) + 0.5))).toBe(word);
    }
    expect(unpackCode(a, b)).toEqual({ shape: SHAPE.tube, anim: ANIM.action, detail: DETAIL.ribs, custom: 0, material: 37, flags: PART_FLAG.solid | PART_FLAG.turned | PART_FLAG.round });
    // Flat: no solid flag; a ring is always flat.
    expect(unpackCode(...partCodes(tube(0, 0.2, { mat: "steel", r: 0.01 }), 0)).flags).toBe(0);
    // A custom part carries its number; nothing else does.
    expect(unpackCode(...partCodes(custom(3, P(0, 0, 0), P(1, 1, 1)), 2))).toMatchObject({ shape: SHAPE.custom, custom: 3, material: 2 });
  });

  test("a part's texels: centre and reach, sizes, turn, code", () => {
    const m: ModelDef = { id: "test-atlas", parts: [box(-0.1, 0.3, { mat: "black", w: 0.02, w1: 0.01, h: 0.015, round: 0.004, bevel: 0.003, turn: { pitch: 0.2 } })] };
    const a = packAtlas([m], MATERIALS.all);
    const t = (i: number) => [...a.data.subarray((a.width + MODEL_HEADER + i) * 4, (a.width + MODEL_HEADER + i) * 4 + 4)];
    close(t(0), [0.1, 0, 0, partRadius(m.parts[0]!)].map(Math.fround));
    close(t(1), [0.2, 0.02, 0.01, 0.004].map(Math.fround));
    close(t(2), [0.015, 0.015, 0.003, 0].map(Math.fround));
    close(t(3), turnQuat(0, 0.2, 0).map(Math.fround), 1e-7);
    // A part with no turn carries its box instead.
    const flat: ModelDef = { id: "test-atlas-box", parts: [box(-0.1, 0.3, { mat: "black", w: 0.02, h: 0.015 })] };
    const b = packAtlas([flat], MATERIALS.all);
    close([...b.data.subarray((b.width + MODEL_HEADER + 3) * 4, (b.width + MODEL_HEADER + 3) * 4 + 4)], [0.2, 0.02, 0.015, 0].map(Math.fround));
    expect(unpackCode(t(4)[0]!, t(4)[3]!).flags).toBe(PART_FLAG.solid | PART_FLAG.turned);
  });

  test("turns: yaw toward +y, pitch lifts the +x end, roll lifts the +y side", () => {
    close(quatRotate(turnQuat(0.5, 0, 0), [1, 0, 0]), [Math.cos(0.5), Math.sin(0.5), 0], 1e-12);
    close(quatRotate(turnQuat(0, 0.5, 0), [1, 0, 0]), [Math.cos(0.5), 0, Math.sin(0.5)], 1e-12);
    close(quatRotate(turnQuat(0, 0, 0.5), [0, 1, 0]), [0, Math.cos(0.5), Math.sin(0.5)], 1e-12);
    // Composed: roll first, then pitch, then yaw.
    const q = turnQuat(Math.PI / 2, 0, Math.PI / 2);
    close(quatRotate(q, [0, 1, 0]), [0, 0, 1], 1e-12);
    close(quatRotate(q, [1, 0, 0]), [0, 1, 0], 1e-12);
  });

  test("bounds hold every part; a part's reach holds its extent", () => {
    for (const m of MODELS.all) {
      const b = modelBounds(m);
      for (const p of m.parts) {
        const e = partExtent(p);
        expect(partRadius(p)).toBeGreaterThanOrEqual(Math.hypot(...e) - 1e-12);
        expect(p.at.x).toBeGreaterThanOrEqual(b.min[0]);
        expect(p.at.x).toBeLessThanOrEqual(b.max[0]);
        expect(p.at.z).toBeGreaterThanOrEqual(b.min[2]);
        expect(p.at.z).toBeLessThanOrEqual(b.max[2]);
      }
    }
  });

  test("every model keeps to its part budget and names known materials and custom parts", () => {
    for (const m of MODELS.all) {
      expect(m.parts.length).toBeLessThanOrEqual(m.anchors ? ITEM_PARTS : MAX_PARTS);
      for (const p of m.parts) {
        expect(MATERIALS.has(p.mat)).toBe(true);
        if (p.shape === "custom") expect(p.custom! >= 1 && p.custom! <= CUSTOM_PARTS).toBe(true);
      }
    }
    const bad = (parts: ModelDef["parts"]) => () => packAtlas([{ id: "test-bad", parts }], MATERIALS.all);
    expect(bad([box(0, 1, { mat: "no-such", w: 0.1 })])).toThrow(/unknown material/);
    expect(bad([custom(CUSTOM_PARTS + 1, P(0, 0, 0), P(1, 1, 1))])).toThrow(/custom part/);
    expect(bad(Array.from({ length: MAX_PARTS + 1 }, () => box(0, 1, { mat: "black", w: 0.1 })))).toThrow(/parts/);
  });

  test("every part is in the bins its reach crosses along x, and in no other", () => {
    const { more } = atlasRows(MODELS.all);
    for (const [at, m] of MODELS.all.entries()) {
      const b = modelBounds(m);
      const w = (b.max[0] - b.min[0]) / MODEL_BINS;
      for (let page = 0; page < modelPages(m); page++) {
        const bins = modelBins(m, page);
        m.parts.forEach((p, i) => {
          const pb = partBox(p, m);
          const slot = i & (PAGE_PARTS - 1);
          bins.forEach((words, k) => {
            const x0 = b.min[0] + k * w;
            // Within the bins' own pad (2 mm) it must be there; beyond it, never — nor in another page's bins.
            const reaches = (pad: number) => i >> PAGE_SHIFT === page && pb.max[0] >= x0 - pad && pb.min[0] <= x0 + w + pad;
            const has = i >> PAGE_SHIFT === page && ((words[slot >> 4]! >> (slot & 15)) & 1) === 1;
            if (reaches(0.0019) && !has) throw new Error(`${m.id} part ${i} missing from bin ${k}`);
            if (!reaches(0.0021) && has) throw new Error(`${m.id} part ${i} in bin ${k} it does not reach`);
          });
        });
        // In the atlas, in the page's own row, as floats that hold them exactly.
        const row = page === 0 ? modelRow(m.id) : more[at]! + page - 1;
        bins.forEach((words, k) => expect(texel(row, BIN_TEXEL + k)).toEqual(words));
      }
    }
  });

  test("an action's slide and a turret's sweep are inside the bounds", () => {
    // (The showcase's car: a scenario's own model, tools/scenarios/looks-showcase.ts.)
    const car = SHOWCASE_MODELS.find((m) => m.id === "show-turret")!;
    const b = modelBounds(car);
    const pv = car.pivots!.turret;
    for (const p of car.parts.filter((q) => q.anim === "turret" || q.anim === "barrel")) {
      const r = Math.hypot(p.at.x - pv.x, p.at.y - pv.y);
      for (const a of [0, 1, 2, 3, 4, 5]) {
        expect(pv.x + r * Math.cos(a)).toBeGreaterThanOrEqual(b.min[0]);
        expect(pv.x + r * Math.cos(a)).toBeLessThanOrEqual(b.max[0]);
      }
    }
    const carbine = MODELS.get("carbine");
    const handle = carbine.parts.find((p) => p.anim === "action")!;
    expect(partBox(handle, carbine).min[0]).toBeCloseTo(handle.at.x - handle.len - handle.travel!, 9);
  });

  test("the GLSL reads the same numbers as the tables", () => {
    for (const [prefix, table] of [["SHAPE", SHAPE], ["ANIM", ANIM], ["DETAIL", DETAIL], ["FINISH", FINISH], ["FLAG", PART_FLAG]] as const) {
      for (const [k, v] of Object.entries(table)) expect(MODEL_DEFS).toContain(`#define ${prefix}_${k.toUpperCase()} ${v}\n`);
    }
    expect(MODEL_DEFS).toContain(`#define MODEL_HEADER ${MODEL_HEADER}\n`);
    expect(MODEL_DEFS).toContain(`#define PART_TEXELS ${PART_TEXELS}\n`);
    expect(MODEL_DEFS).toContain(`#define MODEL_BINS ${MODEL_BINS}\n`);
    expect(MODEL_DEFS).toContain(`#define BIN_TEXEL ${BIN_TEXEL}\n`);
    for (const [name, v] of Object.entries({ PAGE_PARTS, PAGE_SHIFT, MAT_TEXELS, MAT_X, MAT_PER_ROW, MAT_ROW_SHIFT })) expect(MODEL_DEFS).toContain(`#define ${name} ${v}\n`);
    expect(MODEL_DEFS).toContain(CODE_GLSL);
  });

  test("the GLSL's readers of a part's code give what was packed (the macros, run as written)", () => {
    // `#define P_ANIM(a) (((a) >> 5) & 127)`: the body is an expression JavaScript reads the same way.
    const readers = Object.fromEntries(
      CODE_GLSL.split("\n").map((line) => {
        const m = /^#define P_([A-Z]+)\(([ab])\) (.+)$/.exec(line)!;
        return [m[1]!.toLowerCase(), { word: m[2]!, read: new Function(m[2]!, `return ${m[3]!};`) as (x: number) => number }];
      }),
    );
    expect(Object.keys(readers).sort()).toEqual(["anim", "custom", "detail", "flags", "material", "shape"]);
    for (const m of MODELS.all) {
      const row = modelRow(m.id);
      for (const [i, p] of m.parts.slice(0, PAGE_PARTS).entries()) {
        const p4 = texel(row, MODEL_HEADER + i * PART_TEXELS + 4);
        // As the shader does: int(x + 0.5) of each word.
        const words = { a: Math.floor(Math.fround(p4[0]! + 0.5)), b: Math.floor(Math.fround(p4[3]! + 0.5)) };
        const got = Object.fromEntries(Object.entries(readers).map(([name, r]) => [name, r.read(words[r.word as "a" | "b"])]));
        expect(got).toEqual({ ...unpackCode(p4[0]!, p4[3]!) });
        expect({ id: m.id, i, shape: got.shape, anim: got.anim, detail: got.detail, material: got.material }).toEqual({ id: m.id, i, shape: SHAPE[p.shape], anim: ANIM[p.anim ?? "none"], detail: DETAIL[p.detail ?? "none"], material: MATERIALS.index(p.mat) });
      }
    }
  });
});
