import { describe, expect, test } from "bun:test";
import { BUILD, buildMap, pieceProgress, sceneAlpha } from "../src/ui/loading-build-model";

describe("the loading screen's wireframe map", () => {
  test("the same seed builds the same map, another seed another", () => {
    expect(buildMap(7)).toEqual(buildMap(7));
    expect(buildMap(7)).not.toEqual(buildMap(8));
  });

  test("every map has walls and crates, on its floor, none overlapping", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const map = buildMap(seed);
      const walls = map.pieces.filter((p) => p.kind === "wall");
      expect(walls.length).toBeGreaterThan(6);
      expect(map.pieces.some((p) => p.kind === "crate")).toBe(true);
      for (const p of map.pieces) {
        expect(p.x0).toBeLessThan(p.x1);
        expect(p.y0).toBeLessThan(p.y1);
        expect(p.x0).toBeGreaterThanOrEqual(-map.w / 2);
        expect(p.x1).toBeLessThanOrEqual(map.w / 2);
        expect(p.y0).toBeGreaterThanOrEqual(-map.h / 2);
        expect(p.y1).toBeLessThanOrEqual(map.h / 2);
      }
      for (const [i, a] of map.pieces.entries())
        for (const b of map.pieces.slice(i + 1)) expect(a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1).toBe(false);
    }
  });

  test("it goes up piece by piece and stands before it holds, then fades out before the next", () => {
    const map = buildMap(3);
    const starts = map.pieces.map((p) => p.at);
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
    for (const p of map.pieces) {
      expect(pieceProgress(p, 0)).toBe(0);
      expect(pieceProgress(p, BUILD.last)).toBeCloseTo(1, 9);
    }
    expect(BUILD.last).toBeLessThan(BUILD.hold);
    expect(sceneAlpha(BUILD.hold)).toBe(1);
    expect(sceneAlpha(BUILD.fade)).toBe(0);
    expect(BUILD.fade).toBeLessThanOrEqual(BUILD.cycle);
  });
});
