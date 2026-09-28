import { describe, expect, test } from "bun:test";
import { Rng } from "../src/core/rng";
import { TEST_YARD } from "../src/maps/test-yard";
import { GameMap } from "../src/sim/game-map";
import { clearLine, lineOfSight, SMOKE_SEE_DEPTH, smokeChord, smokeClear, soldiersSee, tilesClear } from "../src/sim/los";
import { parseMap } from "../src/sim/map-parser";
import { SMOKE_SWELL, smokeExtent } from "../src/sim/smoke";
import type { SmokeCloud } from "../src/sim/state";
import { DIAG_MAP, PHYS_MAP } from "./sim-yards";

const cloud = (x: number, y: number, age = 5, radius = 3.5, duration = 16): SmokeCloud => ({ id: 1, x, y, age, duration, radius, carves: [] });

describe("along the floor (reach, and the fog of war's floor points until its client half)", () => {
  test("clear across open ground, blocked by a wall", () => {
    expect(tilesClear(PHYS_MAP, 2.5, 1.5, 21.5, 1.5)).toBe(true);
    expect(tilesClear(PHYS_MAP, 14.5, 6.5, 18.5, 6.5)).toBe(false);
    expect(tilesClear(PHYS_MAP, 14.5, 2.5, 18.5, 2.5)).toBe(true);
  });

  test("every solid blocks a line along the floor, low crates too; eye to eye sees over them", () => {
    expect(tilesClear(PHYS_MAP, 3.5, 4.5, 11.5, 4.5)).toBe(false);
    expect(lineOfSight(PHYS_MAP, [], 3.5, 4.5, 11.5, 4.5)).toBe(false);
    expect(soldiersSee(PHYS_MAP, [], 3.5, 4.5, 11.5, 4.5)).toBe(true);
  });

  test("a gap between two blocks that touch only at a corner blocks sight", () => {
    // Across the corner (4, 4) shared by blocks (3, 3) and (4, 4) of the diagonal room.
    expect(tilesClear(DIAG_MAP, 3.5, 4.5, 4.5, 3.5)).toBe(false);
    expect(tilesClear(DIAG_MAP, 2.5, 8.5, 5.5, 11.5)).toBe(true);
  });

  test("a line that grazes a wall face without entering it is clear", () => {
    // Along x = 15.999, just west of the tall wall at x = 16.
    expect(tilesClear(PHYS_MAP, 15.999, 2.5, 15.999, 12.5)).toBe(true);
    expect(tilesClear(PHYS_MAP, 16.001, 2.5, 16.001, 12.5)).toBe(false);
  });

  test("is symmetric", () => {
    const yard = new GameMap(parseMap(TEST_YARD));
    const rng = new Rng(3);
    for (let i = 0; i < 400; i++) {
      const [ax, ay, bx, by] = [rng.range(1, 40), rng.range(1, 20), rng.range(1, 40), rng.range(1, 20)];
      expect(tilesClear(yard, ax, ay, bx, by)).toBe(tilesClear(yard, bx, by, ax, ay));
    }
  });

  test("a point sees itself", () => {
    expect(tilesClear(PHYS_MAP, 5.5, 5.5, 5.5, 5.5)).toBe(true);
    expect(lineOfSight(PHYS_MAP, [], 5.5, 5.5, 5.5, 5.5)).toBe(true);
  });
});

describe("3D lines through the height field (the one line rule: blasts, flashes, sight)", () => {
  test("a line passes over a crate above its top and is stopped below it", () => {
    expect(clearLine(PHYS_MAP, 3.5, 4.5, 1.6, 11.5, 4.5, 1.6)).toBe(true);
    expect(clearLine(PHYS_MAP, 3.5, 4.5, 0.5, 11.5, 4.5, 0.5)).toBe(false);
  });

  test("a blast on the floor behind a crate does not reach a chest on the far side", () => {
    expect(clearLine(PHYS_MAP, 4.0, 4.5, 0.2, 10.5, 4.5, 1.0)).toBe(false);
    expect(clearLine(PHYS_MAP, 4.0, 1.5, 0.2, 10.5, 1.5, 1.0)).toBe(true);
  });

  test("a grenade sitting on a crate top sees over the rest of the crate block", () => {
    const top = PHYS_MAP.heightAt(7, 4);
    expect(clearLine(PHYS_MAP, 7.5, 4.5, top + 0.2, 3.5, 4.5, 1.0)).toBe(true);
    expect(clearLine(PHYS_MAP, 7.5, 4.5, top + 0.2, 7.5, 1.5, 1.6)).toBe(true);
  });

  test("tall walls stop it unless the line clears their top", () => {
    expect(clearLine(PHYS_MAP, 14.5, 6.5, 0.2, 18.5, 6.5, 1.0)).toBe(false);
    expect(clearLine(PHYS_MAP, 14.5, 6.5, 3.4, 18.5, 6.5, 3.4)).toBe(true);
  });

  test("a zero-length line is clear above the ground of its tile, not inside a solid", () => {
    expect(clearLine(PHYS_MAP, 7.5, 4.5, 1.2, 7.5, 4.5, 1.2)).toBe(true);
    expect(clearLine(PHYS_MAP, 7.5, 4.5, 0.5, 7.5, 4.5, 0.5)).toBe(false);
    expect(clearLine(PHYS_MAP, -2, 4.5, 5, -2, 4.5, 5)).toBe(false);
  });

  test("the corner rule holds in 3D too, and the map's edge always blocks", () => {
    expect(clearLine(DIAG_MAP, 3.5, 4.5, 1, 4.5, 3.5, 1)).toBe(false);
    expect(clearLine(PHYS_MAP, 2.5, 2.5, 5, -3, 2.5, 5)).toBe(false);
  });

  test("soldiers' sight is mutual (eye to eye), on the test yard", () => {
    const yard = new GameMap(parseMap(TEST_YARD));
    const rng = new Rng(5);
    for (let i = 0; i < 400; i++) {
      const [ax, ay, bx, by] = [rng.range(1, 40), rng.range(1, 20), rng.range(1, 40), rng.range(1, 20)];
      expect(soldiersSee(yard, [], ax, ay, bx, by)).toBe(soldiersSee(yard, [], bx, by, ax, ay));
    }
  });

  test("is symmetric", () => {
    const yard = new GameMap(parseMap(TEST_YARD));
    const rng = new Rng(4);
    for (let i = 0; i < 400; i++) {
      const [ax, ay, az, bx, by, bz] = [rng.range(1, 40), rng.range(1, 20), rng.range(0, 3.2), rng.range(1, 40), rng.range(1, 20), rng.range(0, 3.2)];
      expect(clearLine(yard, ax, ay, az, bx, by, bz)).toBe(clearLine(yard, bx, by, bz, ax, ay, az));
    }
  });
});

describe("smoke", () => {
  test("a dense cloud blocks a line through it; a line beside it is clear", () => {
    const c = cloud(10, 10);
    expect(smokeClear([c], 4, 10, 16, 10)).toBe(false);
    expect(smokeClear([c], 4, 14, 16, 14)).toBe(true);
    expect(smokeClear([c], 4, 13.4, 16, 13.4)).toBe(false);
  });

  test("the chord is the length of the line inside the cloud", () => {
    const c = cloud(10, 10);
    expect(smokeChord(c, 4, 10, 16, 10)).toBeCloseTo(7, 9);
    expect(smokeChord(c, 10, 10, 16, 10)).toBeCloseTo(3.5, 9);
    expect(smokeChord(c, 9, 10, 11, 10)).toBeCloseTo(2, 9);
    expect(smokeChord(c, 4, 20, 16, 20)).toBe(0);
    expect(smokeChord(c, 4, 10, 5, 10)).toBe(0);
  });

  test("two soldiers close together inside the smoke still see each other; farther apart they do not", () => {
    const c = cloud(10, 10);
    expect(smokeClear([c], 10, 10, 10 + SMOKE_SEE_DEPTH * 0.8, 10)).toBe(true);
    expect(smokeClear([c], 10, 10, 10 + SMOKE_SEE_DEPTH * 1.5, 10)).toBe(false);
  });

  test("a cloud blocks only while it is dense: not while it swells from nothing, not once it has thinned", () => {
    const young = cloud(10, 10, SMOKE_SWELL * 0.05);
    expect(smokeExtent(young).density).toBeLessThan(0.5);
    expect(smokeClear([young], 4, 10, 16, 10)).toBe(true);
    const old = cloud(10, 10, 15.9);
    expect(smokeClear([old], 4, 10, 16, 10)).toBe(true);
    expect(smokeClear([cloud(10, 10, 8)], 4, 10, 16, 10)).toBe(false);
  });

  test("line of sight needs both: no wall and no dense smoke", () => {
    expect(lineOfSight(PHYS_MAP, [], 2.5, 1.5, 21.5, 1.5)).toBe(true);
    expect(lineOfSight(PHYS_MAP, [cloud(12, 1.5)], 2.5, 1.5, 21.5, 1.5)).toBe(false);
    expect(lineOfSight(PHYS_MAP, [], 14.5, 6.5, 18.5, 6.5)).toBe(false);
  });
});
