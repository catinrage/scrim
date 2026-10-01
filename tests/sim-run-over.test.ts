/**
 * Running a soldier over is one blow per contact (defect A1; docs/tracks/vehicles.md "Collisions"): judged by how fast
 * the hull comes at the soldier — its speed relative to the soldier's own —, and not again until the two have come
 * apart. A hull that pushes a soldier along does not strike it every tick.
 */
import { describe, expect, test } from "bun:test";
import { PICKUP } from "../src/sim/content/vehicles";
import { applyStatus } from "../src/sim/damage/status";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import type { VehicleEntity } from "../src/sim/vehicles/types";
import { addAt, cmd, of, runTicks, type Logged } from "./sim-fixtures";
import { drive, pressUse, speedOf, vehicleSim } from "./vehicle-fixtures";

/** The speed the pickup is held at (m/s): inside the 4–6 m/s the defect was measured at, past the 3 m/s that hurts. */
const CRUISE = 5;

/** A pickup facing east with its driver in, and an enemy standing in its way 9 m ahead of its nose. */
function scene(): { sim: Sim; e: VehicleEntity; driver: Soldier; enemy: Soldier } {
  const sim = vehicleSim({ parked: false });
  const e = sim.spawnVehicle("pickup", 20, 30.5, 0)!;
  const driver = addAt(sim, 20, 30.5 - 1.8, { team: 0 });
  pressUse(sim, driver);
  const enemy = addAt(sim, 32, 30.5, { team: 1 });
  return { sim, e, driver, enemy };
}

/** The driver holds the hull at CRUISE: the throttle while it is slower, coasting while it is faster. */
const cruise = (e: VehicleEntity, driver: Soldier) => () => new Map([[driver.id, speedOf(e) < CRUISE ? drive(1) : drive(0)]]);

/** The blows the pickup dealt `s` in `log`. */
const blows = (log: readonly Logged[], s: Soldier) => of(log, "hit").filter((h) => h.targetId === s.id && h.source === PICKUP.id);

/** Drive at CRUISE until the hull first strikes `enemy` (6 s at most): that tick's log. */
function untilStruck(sim: Sim, e: VehicleEntity, driver: Soldier, enemy: Soldier): Logged[] {
  for (let i = 0; i < 64 * 6; i++) {
    const log = runTicks(sim, 1, cruise(e, driver));
    if (blows(log, enemy).length > 0) return log;
  }
  throw new Error("the pickup never reached the enemy");
}

describe("running a soldier over", () => {
  test("a second of pushing a soldier along at 4–6 m/s deals exactly one blow: the one as the hull struck it", () => {
    const { sim, e, driver, enemy } = scene();
    const struck = blows(untilStruck(sim, e, driver, enemy), enemy);
    // One blow, by the speed it was struck at past the threshold (it stood still: the hull's own speed).
    expect(struck).toHaveLength(1);
    expect(struck[0]!.damage).toBe(Math.round((speedOf(e) - PICKUP.crash.runOver.speed) * PICKUP.crash.runOver.perSpeed));
    expect(struck[0]!.attackerId).toBe(driver.id);
    const x0 = enemy.x;
    // A second of pushing: the hull stays at 4–6 m/s and carries the soldier along in front of it.
    const speeds: number[] = [];
    const pushed = runTicks(sim, 64, () => {
      speeds.push(speedOf(e));
      return cruise(e, driver)();
    });
    expect(blows(pushed, enemy)).toEqual([]);
    expect(enemy.alive).toBe(true);
    expect(enemy.hp).toBe(100 - struck[0]!.damage);
    expect(Math.min(...speeds)).toBeGreaterThan(4);
    expect(Math.max(...speeds)).toBeLessThan(6);
    expect(enemy.x - x0).toBeGreaterThan(4);
  });

  test("a soldier frozen stiff (stopped dead every tick) is still struck once: the contact is remembered until they part", () => {
    const { sim, e, driver, enemy } = scene();
    untilStruck(sim, e, driver, enemy);
    expect(e.struck).toEqual([enemy.id]);
    // Encased in ice: it neither moves nor keeps the speed the hull gives it, so the hull gains on it at 5 m/s all along.
    applyStatus(sim, enemy, "frozen", 1, { source: "test", by: -1, hold: 4 });
    const x0 = enemy.x;
    const pushed = runTicks(sim, 64, cruise(e, driver));
    expect(blows(pushed, enemy)).toEqual([]);
    expect(enemy.alive).toBe(true);
    expect(enemy.x - x0).toBeGreaterThan(4);
    // Still against its nose, still remembered.
    expect(e.struck).toEqual([enemy.id]);
  });

  test("once they have come apart the hull can strike again: it backs off and rams a second time", () => {
    const { sim, e, driver, enemy } = scene();
    untilStruck(sim, e, driver, enemy);
    runTicks(sim, 32, cruise(e, driver));
    // It backs off 2 s (the soldier stays where it was left), then comes again.
    const backing = runTicks(sim, 128, () => new Map([[driver.id, drive(-1)]]));
    expect(blows(backing, enemy)).toEqual([]);
    expect(enemy.x - (e.x + PICKUP.hull.length / 2)).toBeGreaterThan(2);
    expect(e.struck).toEqual([]);
    const again = blows(untilStruck(sim, e, driver, enemy), enemy);
    expect(again).toHaveLength(1);
  });

  test("a soldier running from the hull is struck by how fast it gains on it: caught up slowly, it is carried along unhurt", () => {
    const { sim, e, driver, enemy } = scene();
    // The hull at 7 m/s (well past the 3 m/s that hurts) after a soldier running east at its 4.7 m/s: it gains 2.3 m/s.
    const chase = () => new Map([[driver.id, speedOf(e) < 7 ? drive(1) : drive(0)], [enemy.id, cmd({ moveX: 1 })]]);
    const log = runTicks(sim, 64 * 8, chase);
    // Caught: it is at the hull's nose, carried at the hull's speed.
    expect(enemy.x - enemy.radius - (e.x + PICKUP.hull.length / 2)).toBeLessThan(0.01);
    expect(enemy.vx).toBeGreaterThan(6);
    expect(blows(log, enemy)).toEqual([]);
    expect(enemy.hp).toBe(100);
  });
});
