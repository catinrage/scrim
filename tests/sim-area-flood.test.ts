/**
 * Areas stay out of walls (the playtest round, ROADMAP Phase 0b): an area
 * fills the space it is in — a flood from its centre over open floor and
 * low cover, through a doorway and round a corner, never through or over a
 * wall or a tall block, never between two blocks that touch at a corner —
 * and sight follows the same shape: a cloud against a wall hides nothing in
 * the corridor on the wall's far side.
 */
import { describe, expect, test } from "bun:test";
import { floodFrom, floodGaps, floodHas, floodReach, GAP_END, GAP_START, WALL_TOP } from "../src/sim/areas/flood";
import { lineOfSight } from "../src/sim/los";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import { SMOKE_RADIUS } from "../src/sim/smoke-clouds";
import { smokeDensityAt } from "../src/sim/smoke-carve";
import { TICK_DT } from "../src/sim/types";
import { addCloud, clouds } from "./world-fixtures";

/**
 * Two corridors (y 1–3 and y 5–7) either side of a wall (y 4, 2.2 m) with a
 * doorway at x 10; a low block in the south corridor at (6, 6), a tall block
 * at (16, 2).
 */
const CORRIDORS = parseMap({
  id: "test-corridors",
  name: "Corridors",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHH",
    "HA...................H",
    "H...............H....H",
    "H....................H",
    "H#########.##########H",
    "H....................H",
    "H.....n..............H",
    "H...................BH",
    "HHHHHHHHHHHHHHHHHHHHHH",
  ],
});

const sim = (): Sim => new Sim(CORRIDORS, { seed: 1, rules: { botsAi: false } });
const cloudAt = (s: Sim, x: number, y: number) => addCloud(s, { x, y, age: 5 });

/** A tiny grid of heights for floodFrom alone (rows of numbers, y down). */
const grid = (rows: number[][]) => ({
  heightAt: (x: number, y: number) => rows[y]?.[x] ?? 3,
  inBounds: (x: number, y: number) => y >= 0 && y < rows.length && x >= 0 && x < rows[0]!.length,
});

describe("the flood", () => {
  test("a cloud against a wall fills its own corridor, not the one behind the wall", () => {
    const s = sim();
    const c = cloudAt(s, 4.5, 2.5);
    for (let y = 1; y <= 3; y++) for (let x = 2; x <= 7; x++) expect(floodHas(c.flood, x, y)).toBe(true);
    for (let x = 1; x <= 9; x++) {
      expect(floodHas(c.flood, x, 4)).toBe(false);
      expect(floodHas(c.flood, x, 5)).toBe(false);
      expect(floodHas(c.flood, x, 6)).toBe(false);
    }
  });

  test("it spills through a doorway, and thins out past it", () => {
    const s = sim();
    const c = cloudAt(s, 9.5, 2.5);
    expect(floodHas(c.flood, 10, 4)).toBe(true);
    expect(floodHas(c.flood, 10, 5)).toBe(true);
    expect(floodHas(c.flood, 9, 5)).toBe(true);
    // Round the doorway it has come a long way: the far side's corners stay clear.
    expect(floodHas(c.flood, 6, 6)).toBe(false);
    expect(floodHas(c.flood, 14, 7)).toBe(false);
  });

  test("over low cover, not over a wall or a tall block; never between two blocks touching at a corner", () => {
    const s = sim();
    const c = cloudAt(s, 5.5, 6.5);
    expect(floodHas(c.flood, 6, 6)).toBe(true);
    expect(floodHas(c.flood, 7, 6)).toBe(true);
    const t = cloudAt(s, 16.5, 1.5);
    expect(floodHas(t.flood, 16, 2)).toBe(false);
    expect(floodHas(t.flood, 16, 3)).toBe(true);
    // (0, 0) and (1, 1) touch only at a corner, between two walls: no way through.
    const f = floodFrom(grid([[0, 2.2, 0], [2.2, 0, 0], [0, 0, 0]]), 0.5, 0.5, 3, false, 0);
    expect([floodHas(f, 0, 0), floodHas(f, 1, 1), floodHas(f, 2, 2)]).toEqual([true, false, false]);
    expect(WALL_TOP).toBe(2.2);
  });

  test("a pool floods only floor at its own level", () => {
    const f = floodFrom(grid([[0, 0, 0.95, 0], [0, 0, 0.95, 0], [0, 0, 0, 0]]), 0.5, 0.5, 8, true, 0);
    expect([floodHas(f, 1, 1), floodHas(f, 2, 0), floodHas(f, 2, 1), floodHas(f, 3, 0)]).toEqual([true, false, false, true]);
    const low = floodFrom(grid([[0, 0, 0.95, 0], [0, 0, 0.95, 0], [0, 0, 0, 0]]), 0.5, 0.5, 3, false, 0);
    expect(floodHas(low, 2, 0)).toBe(true);
  });

  test("it reaches past the disc in the open (the disc keeps the round edge), and is the same every time", () => {
    const s = sim();
    const c = cloudAt(s, 12.5, 6.5);
    expect(c.flood.reach).toBe(floodReach(SMOKE_RADIUS));
    for (let a = 0; a < 64; a++) {
      const x = 12.5 + Math.cos((a / 64) * Math.PI * 2) * 3.5;
      const y = 6.5 + Math.sin((a / 64) * Math.PI * 2) * 3.5;
      if (y > 5 && y < 8) expect(floodHas(c.flood, Math.floor(x), Math.floor(y))).toBe(true);
    }
    const again = floodFrom(s.map, 12.5, 6.5, c.flood.reach, false, 0);
    expect(again).toEqual(c.flood);
  });

  test("as a cloud drifts into another tile it floods from there", () => {
    const s = new Sim(CORRIDORS, { seed: 1, rules: { botsAi: false, windX: 12, windY: 0 } });
    const c = cloudAt(s, 12.9, 2.5);
    expect(c.flood.cx).toBe(12);
    for (let i = 0; i < Math.round(2 / TICK_DT); i++) s.step(new Map());
    expect(c.x).toBeGreaterThan(13);
    expect(c.flood.cx).toBe(Math.floor(c.x));
  });

  test("the stretches of a ray outside the flood", () => {
    const s = sim();
    const c = cloudAt(s, 4.5, 2.5);
    // Down from the cloud's heart across the wall into the next corridor.
    const n = floodGaps(c.flood, 4.5, 2.5, 0, 1, 0, 4.2);
    expect(n).toBe(1);
    expect([GAP_START[0], GAP_END[0]]).toEqual([1.5, 4.2]);
  });
});

describe("sight follows the flood", () => {
  test("a cloud against a wall hides nothing in the corridor behind it", () => {
    const s = sim();
    cloudAt(s, 4.5, 2.5);
    // Along the next corridor, through the cloud's disc beyond the wall.
    expect(lineOfSight(s.map, clouds(s), 1.5, 5.3, 8.5, 5.3)).toBe(true);
    // Along its own corridor, through its heart.
    expect(lineOfSight(s.map, clouds(s), 1.5, 2.5, 8.5, 2.5)).toBe(false);
    expect(smokeDensityAt(clouds(s)[0]!, 4.5, 5.5)).toBe(0);
    expect(smokeDensityAt(clouds(s)[0]!, 4.5, 3.5)).toBeGreaterThan(0.5);
  });

  test("the same line with the flood left out (a cloud made by hand) is hidden, as before", () => {
    const s = sim();
    const c = { id: 1, x: 4.5, y: 2.5, age: 5, duration: 16.25, radius: 3.5, carves: [] };
    expect(lineOfSight(s.map, [c], 1.5, 5.3, 8.5, 5.3)).toBe(false);
  });
});
