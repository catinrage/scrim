/**
 * How the quad drives (sim/content/vehicles.ts QUAD; sim/vehicles/drive.ts): against the pickup on a paved road and
 * in the sand of the strip (tests/quad-fixtures.ts) — quicker off the mark, slower at the top on the road, faster
 * than the pickup in the sand (where the pickup bogs down: its `ground`), turning tighter; and sliding in the sand
 * where the road holds it.
 */
import { describe, expect, test } from "bun:test";
import { PICKUP, QUAD } from "../src/sim/content/vehicles";
import { runTicks } from "./sim-fixtures";
import { atWheel, ROAD_Y, SAND_Y, stripSim } from "./quad-fixtures";
import { drive, holdFor, speedOf } from "./vehicle-fixtures";

/** Full throttle from rest for `seconds` on the road or in the sand: when it passed 13 m/s (s; Infinity: never) and its speed then. */
function flatOut(def: string, y: number, seconds: number): { to13: number; speed: number } {
  const sim = stripSim();
  const { e, s } = atWheel(sim, def, 6, y);
  let to13 = Infinity;
  runTicks(sim, Math.round(seconds * 64), (i) => {
    if (to13 === Infinity && speedOf(e) >= 13) to13 = i / 64;
    return new Map([[s.id, drive(1)]]);
  });
  return { to13, speed: speedOf(e) };
}

/** At `v` m/s on the road, full lock to the right: how fast it turns (rad/s) once settled, and its widest slide. */
function fullLock(def: string, y: number, v: number): { spin: number; slip: number } {
  const sim = stripSim();
  const { e, s } = atWheel(sim, def, 6, y);
  while (speedOf(e) < v) holdFor(sim, s.id, drive(1), 1 / 64);
  let slip = 0;
  runTicks(sim, 40, () => {
    slip = Math.max(slip, e.slip);
    return new Map([[s.id, drive(0.3, 1)]]);
  });
  return { spin: Math.abs(e.spin), slip };
}

describe("the quad's handling, against the pickup's", () => {
  test("off the mark it is the quicker: 13 m/s in under 2 s on the road, a third sooner than the pickup", () => {
    const quad = flatOut("quad", ROAD_Y, 4);
    const pickup = flatOut("pickup", ROAD_Y, 4);
    expect(quad.to13).toBeLessThan(2);
    expect(quad.to13).toBeLessThan(pickup.to13 * 0.75);
  });

  test("on the road its top speed is lower than the pickup's", () => {
    const quad = flatOut("quad", ROAD_Y, 9);
    const pickup = flatOut("pickup", ROAD_Y, 9);
    expect(quad.speed).toBeLessThanOrEqual(QUAD.drive.top + 1e-9);
    expect(quad.speed).toBeGreaterThan(QUAD.drive.top - 0.5);
    expect(pickup.speed).toBeGreaterThan(QUAD.drive.top + 1.5);
    expect(PICKUP.drive.top).toBeGreaterThan(QUAD.drive.top);
  });

  test("in the sand it keeps its speed and leaves the pickup behind", () => {
    const quad = flatOut("quad", SAND_Y, 9);
    const pickup = flatOut("pickup", SAND_Y, 9);
    expect(quad.speed).toBeGreaterThan(QUAD.drive.top - 0.5);
    expect(pickup.speed).toBeLessThanOrEqual(PICKUP.drive.top * PICKUP.drive.ground!.sand!.top! + 1e-9);
    expect(quad.speed).toBeGreaterThan(pickup.speed);
  });

  test("full lock at 5 m/s turns it far quicker than the pickup", () => {
    const quad = fullLock("quad", ROAD_Y, 5);
    const pickup = fullLock("pickup", ROAD_Y, 5);
    expect(quad.spin).toBeGreaterThan(pickup.spin * 1.6);
  });

  test("thrown into a turn at speed it slides in the sand, where the road holds it better", () => {
    const sand = fullLock("quad", SAND_Y, 12);
    const road = fullLock("quad", ROAD_Y, 12);
    expect(sand.slip).toBeGreaterThan(1);
    expect(sand.slip).toBeGreaterThan(road.slip);
  });
});
