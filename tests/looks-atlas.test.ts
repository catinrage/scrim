import { describe, expect, test } from "bun:test";
import { ANIM, DETAIL, FINISH, PART_FLAG, SHAPE, type ModelDef } from "../src/client/looks/model-types";
import { box, custom, P, tube } from "../src/client/looks/model-parts";
import { MATERIALS, MODELS, modelAt, modelRow } from "../src/client/looks/models";
import {
  ATLAS_WIDTH,
  BIN_TEXEL,
  CUSTOM_PARTS,
  MODEL_BINS,
  modelBins,
  packOrder,
  partBox,
  ITEM_PARTS,
  MAT_TEXELS,
  MAX_PARTS,
  MODEL_HEADER,
  modelBounds,
  packAtlas,
  PART_TEXELS,
  partCode,
  partExtent,
  partRadius,
  quatRotate,
  turnQuat,
} from "../src/render/model-atlas";
import { MODEL_DEFS } from "../src/render/glsl/model-defs";
import { WEAPON_GEOMETRY } from "../src/client/rig/holds";

const atlas = packAtlas(MODELS.all, MATERIALS.all);
const texel = (row: number, i: number): number[] => [...atlas.data.subarray((row * atlas.width + i) * 4, (row * atlas.width + i) * 4 + 4)];
const close = (a: readonly number[], b: readonly number[], eps = 1e-9) => a.forEach((v, i) => expect(Math.abs(v - b[i]!)).toBeLessThan(eps));

describe("the model atlas", () => {
  test("a row per model after the materials' row, wide enough for the largest model", () => {
    expect(atlas.width).toBe(ATLAS_WIDTH);
    expect(ATLAS_WIDTH).toBe(MODEL_HEADER + PART_TEXELS * MAX_PARTS);
    expect(atlas.height).toBe(MODELS.size + 1);
    expect(atlas.data.length).toBe(atlas.width * atlas.height * 4);
    expect(MATERIALS.size * MAT_TEXELS).toBeLessThanOrEqual(ATLAS_WIDTH);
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
    expect(texel(row, 0)).toEqual([1, Math.fround(0.05), 1, 0]);
    expect(texel(row, 3)).toEqual([Math.fround(0.11), 0, Math.fround(0.45), Math.fround(0.035)]);
    expect(texel(row, 4)[0]).toBe(Math.fround(0.07));
    const part = texel(row, MODEL_HEADER + 4);
    expect(part[0]! & 15).toBe(SHAPE.custom);
    expect(part[3]).toBe(1);
    // The sidearm's bore, the knife's none, the grenades' none (the old weaponBore).
    expect(texel(modelRow("legacy-sidearm"), 0)[1]).toBe(Math.fround(0.045));
    expect(texel(modelRow("legacy-knife"), 0)[1]).toBe(0);
    expect(texel(modelRow("legacy-knife"), 4)[0]).toBe(0);
  });

  test("the legacy weapons carry the rig's anchors", () => {
    for (const id of ["carbine", "scattergun", "longshot", "sidearm", "knife", "he"] as const) expect(MODELS.get(`legacy-${id}`).anchors).toEqual(WEAPON_GEOMETRY[id]);
  });

  test("materials sit in row 0, four texels each", () => {
    MATERIALS.all.forEach((m, i) => {
      const [r, g, b, spec] = texel(0, i * MAT_TEXELS);
      close([r!, g!, b!, spec!], [...m.albedo, m.spec].map(Math.fround));
      expect(texel(0, i * MAT_TEXELS + 1)[1]).toBe(FINISH[m.finish]);
      close(texel(0, i * MAT_TEXELS + 3).slice(0, 3), m.glow.map(Math.fround));
    });
  });

  test("a part's code packs its shape, material, animation, detail and flags exactly", () => {
    const p = { ...tube(0, 0.2, { mat: "steel", r: 0.01, solid: true, turn: { yaw: 0.3 }, detail: "ribs", n: 8, anim: "action", travel: 0.05 }), round: 1 };
    const code = partCode(p, 37);
    expect(code).toBeLessThan(2 ** 24);
    expect(Math.fround(code)).toBe(code);
    expect(code & 15).toBe(SHAPE.tube);
    expect((code >> 4) & 63).toBe(37);
    expect((code >> 10) & 15).toBe(ANIM.action);
    expect((code >> 14) & 15).toBe(DETAIL.ribs);
    expect(code >> 18).toBe(PART_FLAG.solid | PART_FLAG.turned | PART_FLAG.round);
    // Flat: no solid flag; a ring is always flat.
    expect(partCode(tube(0, 0.2, { mat: "steel", r: 0.01 }), 0) >> 18).toBe(0);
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
    expect(t(4)[0]! >> 18).toBe(PART_FLAG.solid | PART_FLAG.turned);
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
    for (const m of MODELS.all) {
      const b = modelBounds(m);
      const w = (b.max[0] - b.min[0]) / MODEL_BINS;
      const bins = modelBins(m);
      m.parts.forEach((p, i) => {
        const pb = partBox(p, m);
        bins.forEach((words, k) => {
          const x0 = b.min[0] + k * w;
          // Within the bins' own pad (2 mm) it must be there; beyond it, never.
          const reaches = (pad: number) => pb.max[0] >= x0 - pad && pb.min[0] <= x0 + w + pad;
          const has = ((words[i >> 4]! >> (i & 15)) & 1) === 1;
          if (reaches(0.0019) && !has) throw new Error(`${m.id} part ${i} missing from bin ${k}`);
          if (!reaches(0.0021) && has) throw new Error(`${m.id} part ${i} in bin ${k} it does not reach`);
        });
      });
      // In the atlas (its parts in packOrder), as floats that hold them exactly.
      const row = modelRow(m.id);
      modelBins(packOrder(m)).forEach((words, k) => expect(texel(row, BIN_TEXEL + k)).toEqual(words));
    }
  });

  test("an action's slide and a turret's sweep are inside the bounds", () => {
    const car = MODELS.get("show-turret");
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

  test("the atlas lists a model's parts top first, and only reorders them", () => {
    for (const m of MODELS.all) {
      const packed = packOrder(m);
      const tops = packed.parts.map((p) => partBox(p, m).max[2]);
      for (let i = 1; i < tops.length; i++) expect(tops[i]!).toBeLessThanOrEqual(tops[i - 1]!);
      expect([...packed.parts].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))).toEqual([...m.parts].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
    }
  });

  test("the GLSL reads the same numbers as the tables", () => {
    for (const [prefix, table] of [["SHAPE", SHAPE], ["ANIM", ANIM], ["DETAIL", DETAIL], ["FINISH", FINISH], ["FLAG", PART_FLAG]] as const) {
      for (const [k, v] of Object.entries(table)) expect(MODEL_DEFS).toContain(`#define ${prefix}_${k.toUpperCase()} ${v}\n`);
    }
    expect(MODEL_DEFS).toContain(`#define MODEL_HEADER ${MODEL_HEADER}\n`);
    expect(MODEL_DEFS).toContain(`#define PART_TEXELS ${PART_TEXELS}\n`);
    expect(MODEL_DEFS).toContain(`#define MODEL_BINS ${MODEL_BINS}\n`);
    expect(MODEL_DEFS).toContain(`#define BIN_TEXEL ${BIN_TEXEL}\n`);
  });
});
