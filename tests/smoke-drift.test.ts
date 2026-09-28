/**
 * Smoke drift (PLAN §3 Smoke: "swells for 2 s, drifts and blocks sight"),
 * added in the fix round: the cloud's centre creeps downwind in the sim's
 * own state, so its line of sight, its holes, the eye's row, the veil and
 * the puffs — which all read the cloud from the state — move together; the
 * canister stays where it lies, and the cloud never drifts off the ground it
 * started on (off a crate, into a wall).
 */
import { describe, expect, test } from "bun:test";
import { popSmoke, SMOKE_DRIFT } from "../src/sim/blast";
import { lineOfSight } from "../src/sim/los";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import { carveBullet } from "../src/sim/smoke-carve";
import type { Grenade, SmokeCloud } from "../src/sim/state";
import { EYE_HEIGHT, TICK_DT } from "../src/sim/types";
import { harness } from "./effects-fixtures";
import { RANGE } from "./sim-fixtures";

const steps = (sim: Sim, seconds: number) => {
  for (let i = 0; i < Math.round(seconds / TICK_DT); i++) sim.step(new Map());
};

/** Pop a smoke cloud at (x, y) as a smoke grenade coming to rest there would. */
function pop(sim: Sim, x: number, y: number): SmokeCloud {
  const g = { id: 999, kind: "smoke", x, y, z: 0 } as Grenade;
  popSmoke(sim, g);
  return sim.state.smokes[sim.state.smokes.length - 1]!;
}

describe("smoke drift", () => {
  test("the cloud creeps downwind at SMOKE_DRIFT; the canister stays where it came to rest", () => {
    const sim = new Sim(RANGE);
    const c = pop(sim, 12.5, 4.5);
    expect([c.originX, c.originY]).toEqual([12.5, 4.5]);
    steps(sim, 10);
    expect(c.x - 12.5).toBeCloseTo(SMOKE_DRIFT.x * 10, 6);
    expect(c.y - 4.5).toBeCloseTo(SMOKE_DRIFT.y * 10, 6);
    expect([c.originX, c.originY]).toEqual([12.5, 4.5]);
    // Slow: a metre or two over its whole life.
    expect(Math.hypot(SMOKE_DRIFT.x, SMOKE_DRIFT.y) * c.duration).toBeLessThan(2.5);
  });

  test("the sim's line of sight moves with it: the downwind edge closes over a sightline in time", () => {
    const sim = new Sim(RANGE);
    const c = pop(sim, 12.5, 4.5);
    const x = 12.5 + c.radius + 0.3;
    const see = () => lineOfSight(sim.map, sim.state.smokes, x, 1.2, x, 7.8, EYE_HEIGHT, EYE_HEIGHT);
    steps(sim, 3);
    expect(see()).toBe(true);
    steps(sim, 10);
    expect(see()).toBe(false);
  });

  test("a hole drifts with its cloud", () => {
    const sim = new Sim(RANGE);
    const c = pop(sim, 12.5, 4.5);
    steps(sim, 3);
    carveBullet(sim, 2.5, 4.5, 30.5, 4.5);
    const k = c.carves[0]!;
    const before = { x: c.x, y: c.y, ax: k.ax, ay: k.ay, bx: k.bx, by: k.by };
    steps(sim, 1);
    const dx = c.x - before.x;
    const dy = c.y - before.y;
    expect(dx).toBeGreaterThan(0);
    expect([k.ax - before.ax, k.ay - before.ay, k.bx - before.bx, k.by - before.by].map((v) => v.toFixed(9))).toEqual([dx, dy, dx, dy].map((v) => v.toFixed(9)));
  });

  test("it never drifts into a wall or off the ground it started on: it slides along", () => {
    const sim = new Sim(RANGE);
    // Against the east wall (x 49) and the south wall (y 8), downwind of both.
    const c = pop(sim, 48.5, 6.5);
    for (let i = 0; i < Math.round(c.duration / TICK_DT) - 2; i++) {
      sim.step(new Map());
      expect(sim.map.isSolid(Math.floor(c.x), Math.floor(c.y))).toBe(false);
      expect(sim.map.groundAt(c.x, c.y)).toBe(sim.map.groundAt(48.5, 6.5));
    }
    expect(c.x).toBeGreaterThan(48.8);
    expect(c.y).toBeGreaterThan(6.8);
  });

  test("the effects draw the canister where it lies, the cloud where it has drifted", () => {
    const h = harness();
    const c: SmokeCloud = { id: 77, x: 9, y: 9.5, originX: 8, originY: 9, age: 6, duration: 15.25, radius: 3.5, carves: [] };
    h.ctx.sim.state.smokes.push(c);
    const view = h.build();
    const can = view.entities.find((e) => e.shader === "grenade");
    expect(can && [can.x, can.y]).toEqual([8, 9]);
    const disc = view.smokes.find((s) => Math.abs(s.x - 9) < 1e-9);
    expect(disc && [disc.x, disc.y]).toEqual([9, 9.5]);
  });
});
