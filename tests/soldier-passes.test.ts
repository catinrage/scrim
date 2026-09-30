import { describe, expect, test } from "bun:test";
import { quadPixels } from "../src/render/body-scratch";
import { ENTITY_PRE_PASSES } from "../src/render/glsl/entities";
import { SOLDIER_FS, SOLDIER_PASS_FS, SOLDIER_PASS_STARTS, SOLDIER_SEGMENTS, SOLDIER_WHOLE_FS, soldierFs } from "../src/render/glsl/entity-soldier";
import type { EntityDraw } from "../src/render/frame";

const define = (fs: string, name: string): number => Number(new RegExp(`#define ${name} (-?\\d+)`).exec(fs)?.[1]);

describe("the soldier drawn in passes (load performance)", () => {
  test("the passes lay every stretch of the body once, in order; only the last lights", () => {
    expect(SOLDIER_PASS_STARTS[0]).toBe(0);
    for (let k = 1; k < SOLDIER_PASS_STARTS.length; k++) expect(SOLDIER_PASS_STARTS[k]!).toBeGreaterThan(SOLDIER_PASS_STARTS[k - 1]!);
    let next = 0;
    SOLDIER_PASS_FS.forEach((fs, k) => {
      expect(define(fs, "SEG_FROM")).toBe(next);
      next = define(fs, "SEG_TO");
      const last = k === SOLDIER_PASS_FS.length - 1;
      expect(fs.includes("#define SURF_OUT")).toBe(!last);
      expect(fs.includes("#define SURF_IN")).toBe(k > 0);
    });
    expect(next).toBe(SOLDIER_SEGMENTS);
    // The last pass lays no part: it only lights (the lighting in a program of its own).
    expect(define(SOLDIER_FS, "SEG_FROM")).toBe(SOLDIER_SEGMENTS);
    // The whole soldier in one program: every stretch, no scratch.
    expect(define(SOLDIER_WHOLE_FS, "SEG_FROM")).toBe(0);
    expect(define(SOLDIER_WHOLE_FS, "SEG_TO")).toBe(SOLDIER_SEGMENTS);
    expect(SOLDIER_WHOLE_FS).not.toContain("#define SURF_");
    // The entity look is the last pass; the ones before it are its pre-passes.
    expect(SOLDIER_FS).toBe(SOLDIER_PASS_FS.at(-1)!);
    expect(ENTITY_PRE_PASSES.soldier).toEqual(SOLDIER_PASS_FS.slice(0, -1));
    expect(soldierFs(true)).toContain("#define MODEL_CUSTOM_PARTS");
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
