/**
 * The roof layer's tiles (overhead round, client/overhead.ts): which covered tiles carry the faint roof, as
 * rectangles that never overlap, each with its region's material, beam direction and outline — on Dust Yard, Dust
 * Valley and a map with no roof at all.
 */
import { describe, expect, test } from "bun:test";
import { MAX_EDGES, ROOF_MATERIAL, ROOF_OF_FLOOR, roofRects, roofsInView, roofTiles, type RoofRect, type RoofSource } from "../src/client/overhead";
import { DUST_VALLEY } from "../src/maps/dust-valley";
import { ROOF_LAYER_FS, ROOF_LOOK } from "../src/render/glsl/entity-roof";
import { DUST_YARD } from "../src/maps/dust-yard";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";
import { COVERED_ROOF_HEIGHT, FLOOR, TILE_FLAG } from "../src/sim/map-types";

const YARD = new GameMap(parseMap(DUST_YARD));
const VALLEY = new GameMap(parseMap(DUST_VALLEY));
const awnings = (m: GameMap) => m.data.props.filter((p) => p.kind === "awning");

/** Every tile of every rect, counted: each roof tile exactly once, nothing else. */
function coverage(m: GameMap, rects: readonly RoofRect[]): { roof: Uint8Array; seen: Uint8Array } {
  const roof = roofTiles(m.tiles, awnings(m));
  const seen = new Uint8Array(m.w * m.h);
  for (const r of rects) for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) seen[y * m.w + x]!++;
  return { roof, seen };
}

/** The rect holding tile (x, y). */
const rectAt = (rects: readonly RoofRect[], x: number, y: number) => rects.find((r) => x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1);

describe("the roof layer's look", () => {
  test("its skin faintest, its frame stronger, stronger still at night; never more than a veil but for snow and lines", () => {
    const L = ROOF_LOOK;
    expect(L.skin).toBeLessThan(L.beam);
    expect(L.beam).toBeLessThan(L.edge);
    expect(L.beamNight).toBeGreaterThan(L.beam);
    expect(L.edgeNight).toBeGreaterThan(L.edge);
    expect(L.skin).toBeLessThanOrEqual(0.1);
    expect(L.snow).toBeLessThanOrEqual(0.45);
    expect(L.cut).toBeLessThan(1);
    expect(L.cutIn).toBeLessThan(L.cutOut);
    // The shader is built from the same numbers.
    expect(ROOF_LAYER_FS).toContain(`#define SKIN_A ${L.skin.toFixed(4)}`);
    expect(ROOF_LAYER_FS).toContain(`#define EDGE_NIGHT_A ${L.edgeNight.toFixed(4)}`);
    expect(ROOF_LAYER_FS).toContain(`#define M_CANVAS ${ROOF_MATERIAL.canvas}`);
  });
});

describe("the roof layer's tiles", () => {
  test("every covered tile no taller than the roof carries it, but an awning's (the awning is its cover)", () => {
    const roof = roofTiles(YARD.tiles, awnings(YARD));
    let covered = 0;
    for (let y = 0; y < YARD.h; y++) {
      for (let x = 0; x < YARD.w; x++) {
        const i = y * YARD.w + x;
        const hasAwning = awnings(YARD).some((a) => Math.floor(a.x) === x && Math.floor(a.y) === y);
        const want = YARD.isCovered(x, y) && YARD.heightAt(x, y) <= COVERED_ROOF_HEIGHT + 0.01 && !hasAwning;
        expect(roof[i]).toBe(want ? 1 : 0);
        if (YARD.isCovered(x, y)) covered++;
      }
    }
    expect(covered).toBeGreaterThan(200);
    // The arcade's floor is roofed; the tiles its awnings hang over are not (theirs is the awning).
    expect(roof[6 * YARD.w + 28]).toBe(1);
    expect(roof[9 * YARD.w + 29]).toBe(0);
  });

  test("the rectangles cover each roof tile exactly once, and nothing else, on both maps", () => {
    for (const m of [YARD, VALLEY]) {
      const rects = roofRects(m.tiles, awnings(m));
      const { roof, seen } = coverage(m, rects);
      for (let i = 0; i < m.w * m.h; i++) expect(seen[i]).toBe(roof[i]!);
      // Rectangles, not tiles: a few per region.
      const tiles = roof.reduce((n, v) => n + v, 0);
      expect(rects.length).toBeLessThan(tiles / 3);
    }
  });

  test("a region's material is the floor it covers: the arcade's paving under tiles, the tunnel's stone under planks", () => {
    const rects = roofRects(YARD.tiles, awnings(YARD));
    const arcade = rectAt(rects, 28, 6)!;
    expect(arcade.material).toBe(ROOF_MATERIAL.tiles);
    // The arcade runs east–west: its beams are lines of constant x, laid from its west end.
    expect(arcade.alongX).toBe(true);
    expect(arcade.rx0).toBe(16);
    const tunnel = rectAt(rects, 24, 30)!;
    expect(tunnel.material).toBe(ROOF_MATERIAL.planks);
    expect(ROOF_OF_FLOOR.concrete).toBe("tin");
    expect(ROOF_OF_FLOOR.earth).toBe("canvas");
  });

  test("Dust Valley: the checkpoint's canopy is tin, the village stalls canvas, the colonnades clay tiles", () => {
    const rects = roofRects(VALLEY.tiles, awnings(VALLEY));
    expect(rectAt(rects, 66, 66)!.material).toBe(ROOF_MATERIAL.tin);
    // The canopy spans the road north–south: its beams are lines of constant y.
    expect(rectAt(rects, 66, 66)!.alongX).toBe(false);
    expect(rectAt(rects, 161, 24)!.material).toBe(ROOF_MATERIAL.canvas);
    expect(rectAt(rects, 133, 74)!.material).toBe(ROOF_MATERIAL.tiles);
    // Under the awnings of the market row: no roof layer of its own.
    expect(rectAt(rects, 130, 72)).toBeUndefined();
  });

  test("every rect is outlined where no roof lies beyond it — its sides against open floor, walls, awnings", () => {
    for (const m of [YARD, VALLEY]) {
      const roof = roofTiles(m.tiles, awnings(m));
      const isRoof = (x: number, y: number) => x >= 0 && y >= 0 && x < m.w && y < m.h && roof[y * m.w + x] === 1;
      for (const r of roofRects(m.tiles, awnings(m))) {
        expect(r.edges.length % 4).toBe(0);
        expect(r.edges.length / 4).toBeLessThanOrEqual(MAX_EDGES);
        // Each segment lies on one of the rect's sides, with no roof beyond it (checked at its midpoints).
        for (let k = 0; k < r.edges.length; k += 4) {
          const [x0, y0, x1, y1] = r.edges.slice(k, k + 4) as [number, number, number, number];
          if (x0 === x1) {
            expect([r.x0, r.x1]).toContain(x0);
            const out = x0 === r.x0 ? x0 - 1 : x0;
            for (let y = y0; y < y1; y++) expect(isRoof(out, y)).toBe(false);
          } else {
            expect([r.y0, r.y1]).toContain(y0);
            const out = y0 === r.y0 ? y0 - 1 : y0;
            for (let x = Math.min(x0, x1); x < Math.max(x0, x1); x++) expect(isRoof(x, out)).toBe(false);
          }
        }
      }
    }
    // The arcade's south side is outlined along the pillars and awnings in front of it.
    const arcade = rectAt(roofRects(YARD.tiles, awnings(YARD)), 28, 8)!;
    const south: number[][] = [];
    for (let k = 0; k < arcade.edges.length; k += 4) if (arcade.edges[k + 1] === 9 && arcade.edges[k + 3] === 9) south.push(arcade.edges.slice(k, k + 4));
    expect(south.reduce((n, s) => n + Math.abs(s[2]! - s[0]!), 0)).toBe(arcade.x1 - arcade.x0);
  });

  test("a map with no covered tile has no roof layer; the view keeps only the rects it can see", () => {
    const w = 8;
    const h = 6;
    const bare: RoofSource = { w, h, height: new Float32Array(w * h), floor: new Uint8Array(w * h).fill(FLOOR.paving), flags: new Uint8Array(w * h) };
    expect(roofRects(bare, [])).toEqual([]);
    // One covered block, 3 × 2, and a covered tall tile (its top is above the roof: none).
    const flags = new Uint8Array(w * h);
    const height = new Float32Array(w * h);
    for (let y = 1; y < 3; y++) for (let x = 2; x < 5; x++) flags[y * w + x] = TILE_FLAG.Covered;
    flags[5 * w + 7] = TILE_FLAG.Covered;
    height[5 * w + 7] = 3;
    const rects = roofRects({ w, h, height, floor: bare.floor, flags }, []);
    expect(rects.map(({ x0, y0, x1, y1 }) => [x0, y0, x1, y1])).toEqual([[2, 1, 5, 3]]);
    expect(rects[0]!.edges.length / 4).toBe(4);
    const out: RoofRect[] = [];
    expect(roofsInView(rects, { x0: 0, y0: 0, x1: 2, y1: 6 }, out)).toEqual([]);
    expect(roofsInView(rects, { x0: 0, y0: 0, x1: 2.5, y1: 6 }, out)).toEqual(rects);
  });
});
