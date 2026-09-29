import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { MOVE } from "../src/sim/soldiers";
import { TICK_DT } from "../src/sim/types";
import { WEAPONS } from "../src/sim/weapons-data";
import { addAt, arm, cmd, hold, holdSlot, rangeSim, runTicks } from "./sim-fixtures";

const speedOf = (s: { vx: number; vy: number }): number => Math.hypot(s.vx, s.vy);

function runner(slot: 0 | 1 | 2 = 0) {
  const sim = rangeSim();
  const s = addAt(sim, 3.5, 4.5);
  holdSlot(s, slot);
  return { sim, s };
}

/** Ticks until the soldier's x velocity is no longer positive. */
function ticksToStop(sim: ReturnType<typeof rangeSim>, id: number, moveX: number): number {
  const s = sim.soldier(id)!;
  for (let i = 1; i < 64; i++) {
    runTicks(sim, 1, () => new Map([[id, cmd({ moveX })]]));
    if (s.vx <= 1e-9) return i;
  }
  return 64;
}

describe("movement feel", () => {
  test("running speed depends on the weapon in hand: knife fastest, Longshot slowest", () => {
    const top = (gun: "carbine" | "scattergun" | "longshot" | "sidearm" | "knife") => {
      const sim = rangeSim();
      const s = addAt(sim, 3.5, 4.5);
      if (gun === "knife") holdSlot(s, 2);
      else arm(sim, s, gun);
      hold(sim, s.id, cmd({ moveX: 1 }), 0.5);
      return speedOf(s);
    };
    for (const gun of ["carbine", "scattergun", "longshot", "sidearm", "knife"] as const) {
      expect(top(gun)).toBeCloseTo(WEAPONS[gun].runSpeed, 9);
    }
    expect(top("knife")).toBe(5.0);
    expect(top("longshot")).toBe(4.4);
    for (const gun of ["carbine", "scattergun", "sidearm"] as const) {
      expect(WEAPONS[gun].runSpeed).toBeGreaterThan(4.4);
      expect(WEAPONS[gun].runSpeed).toBeLessThan(5.0);
    }
  });

  test("walking is half speed", () => {
    const { sim, s } = runner();
    hold(sim, s.id, cmd({ moveX: 1, buttons: BUTTON.Walk }), 0.5);
    expect(speedOf(s)).toBeCloseTo(WEAPONS.carbine.runSpeed * MOVE.walkFactor, 9);
    expect(s.walking).toBe(true);
  });

  test("accelerates at 40 m/s² from rest", () => {
    const { sim, s } = runner();
    hold(sim, s.id, cmd({ moveX: 1 }), 3 * TICK_DT);
    expect(speedOf(s)).toBeCloseTo(MOVE.accel * 3 * TICK_DT, 9);
    expect(MOVE.accel).toBe(40);
  });

  test("releasing the keys stops quickly", () => {
    const { sim, s } = runner();
    hold(sim, s.id, cmd({ moveX: 1 }), 0.5);
    expect(ticksToStop(sim, s.id, 0)).toBeLessThanOrEqual(7);
    expect(speedOf(s)).toBe(0);
  });

  test("counter-strafing stops faster than letting go", () => {
    const a = runner();
    hold(a.sim, a.s.id, cmd({ moveX: 1 }), 0.5);
    const release = ticksToStop(a.sim, a.s.id, 0);
    const b = runner();
    hold(b.sim, b.s.id, cmd({ moveX: 1 }), 0.5);
    const counter = ticksToStop(b.sim, b.s.id, -1);
    expect(counter).toBeLessThan(release);
    expect(counter).toBeLessThanOrEqual(4);
  });

  test("turning a corner sheds the old direction's speed at least as fast as letting go", () => {
    const { sim, s } = runner();
    hold(sim, s.id, cmd({ moveX: 1 }), 0.5);
    let ticks = 0;
    while (s.vx > 1e-9 && ticks < 64) {
      runTicks(sim, 1, () => new Map([[s.id, cmd({ moveY: 1 })]]));
      ticks++;
    }
    expect(ticks).toBeLessThanOrEqual(7);
    expect(s.vy).toBeGreaterThan(0);
  });
});
