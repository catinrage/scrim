import { describe, expect, test } from "bun:test";
import { TEST_YARD } from "../src/maps/test-yard";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";
import { findPath, nearestWalkable } from "../src/sim/pathfinding";
import { ARENA, ROOMS } from "./sim-yards";

const arena = new GameMap(ARENA);
const rooms = new GameMap(ROOMS);
const yard = new GameMap(parseMap(TEST_YARD));

/** Every step goes to a neighbouring walkable tile, and diagonal steps never cut a solid corner. */
function expectValid(map: GameMap, sx: number, sy: number, path: readonly { x: number; y: number }[]): void {
  let px = sx;
  let py = sy;
  for (const p of path) {
    const tx = Math.floor(p.x);
    const ty = Math.floor(p.y);
    expect(p.x - tx).toBe(0.5);
    expect(p.y - ty).toBe(0.5);
    expect(map.isWalkable(tx, ty)).toBe(true);
    const dx = tx - px;
    const dy = ty - py;
    expect(Math.max(Math.abs(dx), Math.abs(dy))).toBe(1);
    if (dx !== 0 && dy !== 0) {
      expect(map.isWalkable(px + dx, py)).toBe(true);
      expect(map.isWalkable(px, py + dy)).toBe(true);
    }
    px = tx;
    py = ty;
  }
}

const length = (sx: number, sy: number, path: readonly { x: number; y: number }[]): number => {
  let d = 0;
  let px = sx + 0.5;
  let py = sy + 0.5;
  for (const p of path) {
    d += Math.hypot(p.x - px, p.y - py);
    px = p.x;
    py = p.y;
  }
  return d;
};

describe("A* over tiles", () => {
  test("a straight run in the open is as short as it can be, diagonals included", () => {
    const path = findPath(arena, 2, 2, 10, 2)!;
    expect(path).toHaveLength(8);
    expectValid(arena, 2, 2, path);
    const diag = findPath(arena, 2, 2, 7, 7)!;
    expect(length(2, 2, diag)).toBeCloseTo(5 * Math.SQRT2, 9);
  });

  test("goes round a block of walls, ending on the goal's centre", () => {
    const path = findPath(arena, 11, 6, 20, 6)!;
    expect(path).not.toBeNull();
    expectValid(arena, 11, 6, path);
    expect(path[path.length - 1]).toEqual({ x: 20.5, y: 6.5 });
    // Round the 6 × 5 block: at least as long as going over its top or under its bottom.
    expect(length(11, 6, path)).toBeGreaterThan(9 + 2);
    expect(path.some((p) => p.y < 4 || p.y > 9)).toBe(true);
  });

  test("finds its way across the test yard", () => {
    const spawns = yard.data.spawns;
    const a = spawns.find((s) => s.team === 0)!;
    const b = spawns.find((s) => s.team === 1)!;
    const path = findPath(yard, Math.floor(a.x), Math.floor(a.y), Math.floor(b.x), Math.floor(b.y))!;
    expect(path).not.toBeNull();
    expectValid(yard, Math.floor(a.x), Math.floor(a.y), path);
  });

  test("no path into a sealed room, nor onto a wall; none needed to stay put", () => {
    expect(findPath(rooms, 2, 2, 18, 2)).toBeNull();
    expect(findPath(arena, 2, 2, 14, 5)).toBeNull();
    expect(findPath(arena, 3, 3, 3, 3)).toEqual([]);
  });

  test("the nearest walkable tile to a wall tile is next to it", () => {
    const p = nearestWalkable(arena, 13, 6)!;
    expect(arena.isWalkable(p.x, p.y)).toBe(true);
    expect(Math.hypot(p.x - 13, p.y - 6)).toBe(1);
    expect(nearestWalkable(arena, 4, 4)).toEqual({ x: 4, y: 4 });
    expect(nearestWalkable(arena, 15, 6, 1)).toBeNull();
  });
});
