/**
 * Roofs as the client shows them (sim/roofs.ts; the playtest: under a roof a shell's burst does not hurt — a little
 * shake and ringing ears): a blast on a roof the local player stands under shakes the view only a little, by
 * distance, with no kick and no flash, where one in the open shakes it hard; the targeting view knows the roofs as
 * rectangles of covered tiles.
 */
import { describe, expect, test } from "bun:test";
import { blastShake } from "../src/client/systems/effects-blasts";
import type { SimEventMap } from "../src/sim/events";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";
import { COVERED_ROOF_HEIGHT } from "../src/sim/map-types";
import type { Soldier } from "../src/sim/state";
import { roofRects } from "../src/ui/targeting-model";

/** 20 × 12: an open hall's roof over x 5–12, y 3–8, a second strip over x 15–16, y 3–4; spawns in the open. */
const MAP = new GameMap(
  parseMap({
    id: "t",
    name: "t",
    map: Array.from({ length: 12 }, (_, y) =>
      Array.from({ length: 20 }, (_, x) => {
        if (x === 0 || y === 0 || x === 19 || y === 11) return "H";
        if (x >= 5 && x < 13 && y >= 3 && y < 9) return "-";
        if (x >= 15 && x < 17 && y >= 3 && y < 5) return "-";
        return x === 1 && y === 1 ? "A" : x === 18 && y === 10 ? "B" : ".";
      }).join(""),
    ),
    legend: {},
  }),
);

const boom = (x: number, y: number, z: number): SimEventMap["explode"] => ({ grenadeId: 1, ownerId: 2, x, y, z, radius: 7.5, item: "m252", def: "mortar-he" });
const standing = (x: number, y: number): Soldier => ({ x, y, crouch: 0, alive: true }) as unknown as Soldier;
const K = 1.7;

describe("a blast's shake", () => {
  test("on a roof the local player stands under: small, by distance — no kick, no flash", () => {
    const e = boom(8.5, 5.5, COVERED_ROOF_HEIGHT);
    const near = blastShake(MAP, e, standing(9.5, 5.5), { x: 0, y: 0 }, K);
    const far = blastShake(MAP, e, standing(12.4, 8.4), { x: 0, y: 0 }, K);
    expect(near.sheltered).toBe(true);
    expect(near.shake).toBeGreaterThan(0);
    expect(far.shake).toBeGreaterThan(0);
    expect(far.shake).toBeLessThan(near.shake);
    expect([near.kick, near.flash]).toEqual([0, 0]);
    // The same blast in the open, as far away, shakes far harder, kicks and flashes.
    const open = blastShake(MAP, boom(8.5, 9.8, 0), standing(9.5, 9.8), { x: 0, y: 0 }, K);
    expect(open.sheltered).toBe(false);
    expect(open.shake).toBeGreaterThan(2 * near.shake);
    expect(open.kick).toBeGreaterThan(0);
    expect(open.flash).toBeGreaterThan(0);
  });

  test("outside, beside the roof it went off on: shaken as by any blast near", () => {
    const e = boom(12.8, 5.5, COVERED_ROOF_HEIGHT);
    const out = blastShake(MAP, e, standing(14.2, 5.5), { x: 0, y: 0 }, K);
    expect(out.sheltered).toBe(false);
    expect(out.kick).toBeGreaterThan(0);
  });
});

describe("the targeting view's roofs", () => {
  test("covered tiles as rectangles: each roof one", () => {
    expect([...roofRects(MAP)].sort((a, b) => a.x0 - b.x0)).toEqual([
      { x0: 5, y0: 3, x1: 13, y1: 9 },
      { x0: 15, y0: 3, x1: 17, y1: 5 },
    ]);
  });
});
