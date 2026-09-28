import { describe, expect, test } from "bun:test";
import { nearMisses, rayCircle, traceRay, traceTiles, type Target } from "../src/sim/hitscan";

/** A tile grid from rows: '#' is a solid 3 m tall, anything else open floor; outside the rows is solid. */
function grid(rows: readonly string[]) {
  const inBounds = (tx: number, ty: number): boolean => ty >= 0 && ty < rows.length && tx >= 0 && tx < rows[ty]!.length;
  const isSolid = (tx: number, ty: number): boolean => !inBounds(tx, ty) || rows[ty]![tx] === "#";
  return { inBounds, isSolid, heightAt: (tx: number, ty: number): number => (isSolid(tx, ty) ? 3 : 0) };
}

const ROOM = grid(["##########", "#........#", "#........#", "#........#", "##########"]);

describe("traceTiles (DDA through the tile grid)", () => {
  test("stops at the first solid along an axis, with the face normal", () => {
    const east = traceTiles(ROOM, 2.5, 2.5, 1, 0, 50)!;
    expect(east.t).toBeCloseTo(6.5, 9);
    expect(east).toMatchObject({ tx: 9, ty: 2, nx: -1, ny: 0 });
    expect(east.x).toBeCloseTo(9, 9);
    expect(east.y).toBeCloseTo(2.5, 9);
    const north = traceTiles(ROOM, 2.5, 2.5, 0, -1, 50)!;
    expect(north.t).toBeCloseTo(1.5, 9);
    expect(north).toMatchObject({ tx: 2, ty: 0, nx: 0, ny: 1 });
    const west = traceTiles(ROOM, 2.5, 2.5, -1, 0, 50)!;
    expect(west).toMatchObject({ tx: 0, ty: 2, nx: 1, ny: 0 });
    const south = traceTiles(ROOM, 2.5, 2.5, 0, 1, 50)!;
    expect(south).toMatchObject({ tx: 2, ty: 4, nx: 0, ny: -1 });
  });

  test("returns null when the range runs out before a wall", () => {
    expect(traceTiles(ROOM, 2.5, 2.5, 1, 0, 6.4)).toBeNull();
  });

  test("slanted rays hit the right face at the right point", () => {
    // Shallow: reaches the east wall (x = 9) at y = 1.2 + 7.5 / 3 = 3.7.
    const d = Math.hypot(3, 1);
    const a = traceTiles(ROOM, 1.5, 1.2, 3 / d, 1 / d, 50)!;
    expect(a).toMatchObject({ tx: 9, ty: 3, nx: -1, ny: 0 });
    expect(a.y).toBeCloseTo(3.7, 9);
    expect(a.t).toBeCloseTo((7.5 * d) / 3, 9);
    // Steep: reaches the floor wall (y = 4) at x = 2.5 + 2.5 / 2 = 3.75.
    const e = Math.hypot(1, 2);
    const b = traceTiles(ROOM, 2.5, 1.5, 1 / e, 2 / e, 50)!;
    expect(b).toMatchObject({ tx: 3, ty: 4, nx: 0, ny: -1 });
    expect(b.x).toBeCloseTo(3.75, 9);
  });

  test("outside the map counts as solid", () => {
    const open = grid(["....", "....", "...."]);
    const hit = traceTiles(open, 1.5, 1.5, 1, 0, 50)!;
    expect(hit).toMatchObject({ tx: 4, ty: 1, nx: -1 });
    expect(hit.t).toBeCloseTo(2.5, 9);
  });

  test("starting inside a solid hits at once", () => {
    const hit = traceTiles(ROOM, 0.5, 2.5, 1, 0, 50)!;
    expect(hit.t).toBe(0);
    expect(hit).toMatchObject({ tx: 0, ty: 2 });
  });

  describe("corners", () => {
    // Two solids touching only at the point (2, 2): the gap between them must not let bullets through.
    const DIAG = grid(["#####", "#.#.#", "#..##", "#...#", "#####"]);
    // (2,1) is solid and (3,2) is solid: they meet at the corner (3, 2); open (3,1) and (2,2) sit across it.

    test("a ray exactly through the corner between two diagonal solids is blocked", () => {
      // From the open tile (3,1) at its centre toward the open tile (2,2): through the point (3, 2).
      const hit = traceTiles(DIAG, 3.5, 1.5, -Math.SQRT1_2, Math.SQRT1_2, 50)!;
      expect(hit).not.toBeNull();
      expect(hit.t).toBeCloseTo(Math.SQRT1_2, 9);
      expect(hit.x).toBeCloseTo(3, 9);
      expect(hit.y).toBeCloseTo(2, 9);
    });

    test("no ray slips through the diagonal gap, whatever the angle", () => {
      for (let i = -20; i <= 20; i++) {
        const a = (3 * Math.PI) / 4 + i * 1e-3 + (i === 0 ? 0 : 1e-9);
        const hit = traceTiles(DIAG, 3.5, 1.5, Math.cos(a), Math.sin(a), 50);
        expect(hit).not.toBeNull();
        expect(hit!.t).toBeLessThanOrEqual(Math.SQRT1_2 + 1e-6);
      }
    });

    test("a ray grazing the corner of a single block from open diagonal tiles hits that corner", () => {
      const single = grid([".....", ".....", "..#..", ".....", "....."]);
      const hit = traceTiles(single, 1.5, 1.5, Math.SQRT1_2, Math.SQRT1_2, 50)!;
      expect(hit).toMatchObject({ tx: 2, ty: 2 });
      expect(hit.t).toBeCloseTo(Math.SQRT1_2, 9);
    });

    test("a ray through open corners goes on diagonally to the first solid", () => {
      // (1.5, 1.5) → corners (2,2), (3,3) are open all round; at (4,4) the tile below, (3,4), is solid.
      const hit = traceTiles(ROOM, 1.5, 1.5, Math.SQRT1_2, Math.SQRT1_2, 50)!;
      expect(hit).toMatchObject({ tx: 3, ty: 4, nx: 0, ny: -1 });
      expect(hit.t).toBeCloseTo(2.5 * Math.SQRT2, 9);
    });

    test("a ray passing a corner with a clear side goes on", () => {
      const single = grid([".....", ".....", "..#..", ".....", "....."]);
      // Just above the block's top-left corner, heading east: clears it.
      const hit = traceTiles(single, 0.5, 1.999, 1, 0, 50)!;
      expect(hit.tx).toBe(5);
    });
  });
});

describe("rayCircle", () => {
  test("distance to where the ray enters the circle", () => {
    expect(rayCircle(0, 0, 1, 0, 5, 0, 0.3)).toBeCloseTo(4.7, 9);
    expect(rayCircle(0, 0, 1, 0, 5, 0.29, 0.3)).not.toBeNull();
  });

  test("misses beside and behind", () => {
    expect(rayCircle(0, 0, 1, 0, 5, 0.31, 0.3)).toBeNull();
    expect(rayCircle(0, 0, 1, 0, -5, 0, 0.3)).toBeNull();
  });

  test("a ray starting inside the circle hits at 0", () => {
    expect(rayCircle(0, 0, 1, 0, 0.1, 0, 0.3)).toBe(0);
  });
});

describe("traceRay (tiles, then bodies)", () => {
  const body = (id: number, x: number, y: number): Target => ({ kind: "soldier", id, x, y, r: 0.3 });

  test("a wall in front of a body stops the bullet", () => {
    const g = grid(["..........", "....#.....", ".........."]);
    const r = traceRay(g, [body(1, 7.5, 1.5)], 0.5, 1.5, 0, 50);
    expect(r.end).toBe("wall");
    expect(r.target).toBeNull();
    expect(r.t).toBeCloseTo(3.5, 9);
  });

  test("a body in front of a wall takes the bullet", () => {
    const r = traceRay(ROOM, [body(1, 5.5, 2.5)], 1.5, 2.5, 0, 50);
    expect(r.end).toBe("body");
    expect(r.target?.id).toBe(1);
    expect(r.t).toBeCloseTo(3.7, 9);
    expect(r.x).toBeCloseTo(5.2, 9);
  });

  test("the nearest of several bodies wins, whatever their order", () => {
    const targets = [body(1, 7.5, 2.5), body(2, 4.5, 2.6), body(3, 6, 2.4)];
    const r = traceRay(ROOM, targets, 1.5, 2.5, 0, 50);
    expect(r.target?.id).toBe(2);
  });

  test("with nothing hit, the bullet ends on the floor at its range", () => {
    const open = grid(["..............................", ".............................."]);
    const r = traceRay(open, [body(1, 25, 0.5)], 1.5, 1.5, 0, 10);
    expect(r.end).toBe("floor");
    expect(r.t).toBe(10);
    expect(r.x).toBeCloseTo(11.5, 9);
  });

  test("a wall hit reports the tile and its normal", () => {
    const r = traceRay(ROOM, [], 2.5, 2.5, Math.PI, 50);
    expect(r.end).toBe("wall");
    expect(r.wall).toMatchObject({ tx: 0, ty: 2, nx: 1, ny: 0 });
  });
});

describe("nearMisses (whizz-bys)", () => {
  const who = (id: number, x: number, y: number): Target => ({ kind: "soldier", id, x, y, r: 0.3 });

  test("finds bodies the bullet passed close to, with the closest point", () => {
    const m = nearMisses([who(1, 5, 0.6), who(2, 5, 3), who(3, -2, 0.2), who(4, 12, 0.2)], 0, 0, 0, 10, 1);
    expect(m.map((x) => x.id)).toEqual([1]);
    expect(m[0]!.distance).toBeCloseTo(0.6, 9);
    expect(m[0]!.x).toBeCloseTo(5, 9);
    expect(m[0]!.y).toBeCloseTo(0, 9);
  });
});
