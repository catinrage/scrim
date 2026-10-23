import { describe, expect, test } from "bun:test";
import { CASTER_BIN_SLOTS, CASTER_BINS, CASTER_GRID_H, CASTER_GRID_W, CASTER_NONE, casterGrid, packCasterBins } from "../src/render/caster-bins";
import type { CameraView, CasterView } from "../src/render/frame";
import { MAX_CASTERS } from "../src/render/frame-uniforms";
import { cullCasters, viewRect } from "../src/client/world-props";

/** A cell's casters as the shader reads them (glsl/lighting-sun.ts casterShadow). */
function cellList(d: Float32Array, cell: number): number[] {
  const out: number[] = [];
  for (let s = 0; s < CASTER_BIN_SLOTS; s++) {
    const i = (Math.round(d[cell * 4 + Math.floor(s / 3)]!) >> (7 * (s % 3))) & 127;
    if (i >= CASTER_NONE) break;
    out.push(i);
  }
  return out;
}

/** The shader's quick reject: may the caster's shadow fall on the floor point (x, y)? */
function reaches(c: CasterView, x: number, y: number, sun: readonly [number, number, number], softness: number): boolean {
  const lhx = sun[0] / sun[2];
  const lhy = sun[1] / sun[2];
  const tx = -lhx * c.top;
  const ty = -lhy * c.top;
  const bx = x - c.x;
  const by = y - c.y;
  const along = Math.max(0, Math.min(1, (bx * tx + by * ty) / Math.max(tx * tx + ty * ty, 1e-6)));
  const reach = (c.kind === 1 ? c.crown + 1 : c.radius) + 0.3 + Math.max(softness, 0.005) * c.top * Math.hypot(lhx, lhy);
  return Math.hypot(bx - tx * along, by - ty * along) <= reach;
}

let seed = 11;
const rand = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** A spectator's widest view over a town full of palms and barrels. */
const cam: CameraView = { x: 60, y: 40, viewHeight: 44, height: 20 };
const aspect = 16 / 9;
const sun: [number, number, number] = [0.55, -0.35, 0.45];
const town = (): CasterView[] =>
  Array.from({ length: 110 }, () => {
    const palm = rand() < 0.5;
    return { x: 20 + rand() * 80, y: 18 + rand() * 44, top: palm ? 4 + rand() : 1.1, radius: palm ? 0.2 : 0.35, kind: palm ? 1 : 0, crown: palm ? 1.6 : 0, seed: rand(), sway: 0 };
  });

describe("the casters binned over the view", () => {
  test("a zoomed-out view carries every caster whose shadow falls in it, not just the 16 nearest its centre", () => {
    const all = town();
    const shown = cullCasters(all, viewRect(cam.x, cam.y, cam.viewHeight, aspect, 1), sun, []);
    expect(shown.length).toBeGreaterThan(90);
    expect(shown.length).toBeLessThanOrEqual(MAX_CASTERS);
  });

  test("every point of the view finds in its cell each caster whose shadow can reach it", () => {
    const casters = cullCasters(town(), viewRect(cam.x, cam.y, cam.viewHeight, aspect, 1), sun, []);
    const grid = casterGrid(cam, aspect);
    const d = new Float32Array(CASTER_BINS * 4);
    packCasterBins(d, 0, casters, casters.length, grid, sun, 0.03);
    let checked = 0;
    for (let n = 0; n < 4000; n++) {
      const x = cam.x + (rand() - 0.5) * cam.viewHeight * aspect;
      const y = cam.y + (rand() - 0.5) * cam.viewHeight;
      const cell = Math.floor((y - grid[1]) / grid[3]) * CASTER_GRID_W + Math.floor((x - grid[0]) / grid[2]);
      const list = cellList(d, cell);
      const want = casters.map((c, i) => (reaches(c, x, y, sun, 0.03) ? i : -1)).filter((i) => i >= 0);
      // A full cell keeps the casters standing nearest it; a cell with room lists every one.
      if (list.length === CASTER_BIN_SLOTS) continue;
      for (const i of want) expect(list).toContain(i);
      checked += want.length;
    }
    expect(checked).toBeGreaterThan(500);
  });

  test("the grid is the view's own: zoomed in it covers the smaller floor, in finer cells", () => {
    const wide = casterGrid(cam, aspect);
    const close = casterGrid({ ...cam, viewHeight: 15 }, aspect);
    expect(wide[2] * CASTER_GRID_W).toBeCloseTo(44 * aspect + 1, 6);
    expect(wide[3] * CASTER_GRID_H).toBeCloseTo(45, 6);
    expect(close[3]).toBeLessThan(wide[3] / 2.5);
  });

  test("with the sun down there are no caster shadows: every cell empty", () => {
    const casters = town();
    const d = new Float32Array(CASTER_BINS * 4);
    packCasterBins(d, 0, casters, casters.length, casterGrid(cam, aspect), [0.2, 0.1, 0.01], 0.03);
    for (let cell = 0; cell < CASTER_BINS; cell++) expect(cellList(d, cell)).toHaveLength(0);
  });
});
