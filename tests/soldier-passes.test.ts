import { describe, expect, test } from "bun:test";
import { quadPixels } from "../src/render/body-scratch";
import { BODY_LIGHT_FS } from "../src/render/glsl/body-light";
import { BODY_KIND } from "../src/render/glsl/body-scratch";
import { ENTITY_PRE_PASSES, ENTITY_SHADERS, SHARED_ENTITY_PROGRAMS } from "../src/render/glsl/entities";
import { MODEL_FS, MODEL_SURFACE_FS } from "../src/render/glsl/entity-model";
import { SOLDIER_FS, SOLDIER_PASS_FS, SOLDIER_PASS_STARTS, SOLDIER_SEGMENTS, SOLDIER_WHOLE_FS, soldierFs } from "../src/render/glsl/entity-soldier";
import type { EntityDraw } from "../src/render/frame";

const define = (fs: string, name: string): number => Number(new RegExp(`#define ${name} (-?\\d+)`).exec(fs)?.[1]);

describe("the soldier drawn in passes (load performance)", () => {
  test("the passes lay every stretch of the body once, in order, each to the body scratch", () => {
    expect(SOLDIER_PASS_STARTS[0]).toBe(0);
    for (let k = 1; k < SOLDIER_PASS_STARTS.length; k++) expect(SOLDIER_PASS_STARTS[k]!).toBeGreaterThan(SOLDIER_PASS_STARTS[k - 1]!);
    let next = 0;
    SOLDIER_PASS_FS.forEach((fs, k) => {
      expect(define(fs, "SEG_FROM")).toBe(next);
      next = define(fs, "SEG_TO");
      expect(fs).toContain("#define SURF_OUT");
      expect(fs).toContain("#define BODY_KIND BODY_SOLDIER");
      expect(fs.includes("#define SURF_IN")).toBe(k > 0);
    });
    expect(next).toBe(SOLDIER_SEGMENTS);
    // The whole soldier in one program: every stretch, no scratch, lit.
    expect(define(SOLDIER_WHOLE_FS, "SEG_FROM")).toBe(0);
    expect(define(SOLDIER_WHOLE_FS, "SEG_TO")).toBe(SOLDIER_SEGMENTS);
    expect(SOLDIER_WHOLE_FS).not.toContain("#define SURF_");
    expect(SOLDIER_WHOLE_FS).toContain("bodyLit(s, soldierLight(base, night, dim));");
    expect(soldierFs(true)).toContain("#define MODEL_CUSTOM_PARTS");
  });

  test("the soldier and a model are lit by one program, the bodies' lighting pass, after their passes", () => {
    // The soldier's passes, then its own program: the lighting pass.
    expect(SOLDIER_FS).toBe(BODY_LIGHT_FS);
    expect(ENTITY_SHADERS.soldier).toBe(BODY_LIGHT_FS);
    expect(ENTITY_PRE_PASSES.soldier).toEqual(SOLDIER_PASS_FS);
    // A model: its surface, then the same lighting pass (the whole model in one program lights itself).
    expect(ENTITY_SHADERS.model).toBe(BODY_LIGHT_FS);
    expect(ENTITY_PRE_PASSES.model).toEqual([MODEL_SURFACE_FS]);
    expect(MODEL_SURFACE_FS).toContain("#define BODY_KIND BODY_MODEL");
    expect(MODEL_SURFACE_FS).toContain("#define SURF_OUT");
    expect(MODEL_FS).not.toContain("#define SURF_OUT");
    expect(MODEL_FS).toContain("bodyLit(s, modelLight(legacy));");
    // Built once, under its own label; the lighting called from one place (FXC inlines every call site).
    expect(SHARED_ENTITY_PROGRAMS.get(BODY_LIGHT_FS)).toBe("body-light");
    expect(BODY_LIGHT_FS.split("bodyLit(s, l);").length - 1).toBe(1);
    expect(BODY_LIGHT_FS).toContain(`#define BODY_SOLDIER ${BODY_KIND.soldier}`);
    expect(BODY_LIGHT_FS).toContain(`#define BODY_MODEL ${BODY_KIND.model}`);
  });

  test("a body's box covers its quad's pixels, clipped to the target", () => {
    const cam = { x: 10, y: 10, viewHeight: 10, height: 12 };
    const e = { x: 10, y: 10, z: 0, rot: 0.3, hw: 1, hh: 0.5 } as EntityDraw;
    const box = quadPixels(e, cam, 16 / 9, 1600, 900, { x: 0, y: 0, w: 0, h: 0 })!;
    // A 2 × 1 m quad turned 0.3 rad at the centre of a 10 m tall view of 900 px: ~90 px a metre.
    expect(box.x).toBeGreaterThan(650);
    expect(box.x + box.w).toBeLessThan(950);
    expect(box.w).toBeGreaterThan(180);
    expect(box.h).toBeGreaterThan(90);
    // Off the target: nothing.
    expect(quadPixels({ ...e, x: 100 } as EntityDraw, cam, 16 / 9, 1600, 900, box)).toBeNull();
  });
});
