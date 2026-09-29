/**
 * Smoke drift (PLAN §3 Smoke: "swells for 2 s, drifts and blocks sight"),
 * added in the fix round: the cloud's centre creeps downwind in the sim's
 * own state, so its line of sight, its holes, the eye's row, the veil and
 * the puffs — which all read the cloud from the state — move together; the
 * canister stays where it lies, and the cloud never drifts off the ground it
 * started on (off a crate, into a wall).
 */
import { describe, expect, test } from "bun:test";
import { startArea } from "../src/sim/areas/area";
import { SMOKE_DRIFT_MAX, smokeDrift } from "../src/sim/smoke-clouds";
import { lineOfSight } from "../src/sim/los";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import { carveBullet } from "../src/sim/smoke-carve";
import type { SmokeCloud } from "../src/sim/state";
import { EYE_HEIGHT, TICK_DT } from "../src/sim/types";
import { harness } from "./effects-fixtures";
import { RANGE } from "./sim-fixtures";
import { addCloud, clouds } from "./world-fixtures";

const steps = (sim: Sim, seconds: number) => {
  for (let i = 0; i < Math.round(seconds / TICK_DT); i++) sim.step(new Map());
};

/** Pop a smoke cloud at (x, y) as a smoke grenade coming to rest there would. */
function pop(sim: Sim, x: number, y: number): SmokeCloud {
  return startArea(sim, "smoke", { x, y, owner: -1, team: -1, item: "smoke", source: 999 });
}

describe("smoke drift", () => {
  test("the cloud creeps downwind on the rules' wind (gusts and all); the canister stays where it came to rest", () => {
    const sim = new Sim(RANGE);
    const c = pop(sim, 12.5, 4.5);
    expect([c.originX, c.originY]).toEqual([12.5, 4.5]);
    // The drift, tick by tick, is smokeDrift at each tick's sim time (sim/weather.ts windAt).
    let ex = 0;
    let ey = 0;
    const d = { x: 0, y: 0 };
    for (let i = 0; i < Math.round(10 / TICK_DT); i++) {
      sim.step(new Map());
      smokeDrift(sim.rules, sim.state.time, d);
      ex += d.x * TICK_DT;
      ey += d.y * TICK_DT;
    }
    expect(c.x - 12.5).toBeCloseTo(ex, 6);
    expect(c.y - 4.5).toBeCloseTo(ey, 6);
    // Downwind: the default breeze blows east-south-east.
    expect(ex).toBeGreaterThan(0);
    expect(ey).toBeGreaterThan(0);
    expect([c.originX, c.originY]).toEqual([12.5, 4.5]);
    // Slow in the default breeze: a metre or two over its whole life.
    expect(Math.hypot(ex, ey) * (c.duration / 10)).toBeLessThan(2.5);
    expect(Math.hypot(ex, ey) * (c.duration / 10)).toBeGreaterThan(0.8);
  });

  test("a gale drives it harder, but never faster than SMOKE_DRIFT_MAX; no wind, no drift", () => {
    const gale = new Sim(RANGE, { rules: { windX: 14, windY: 0 } });
    const c = pop(gale, 12.5, 4.5);
    steps(gale, 5);
    expect(c.x - 12.5).toBeGreaterThan(1.2);
    expect(c.x - 12.5).toBeLessThanOrEqual(SMOKE_DRIFT_MAX * 5 + 1e-9);
    const calm = new Sim(RANGE, { rules: { windX: 0, windY: 0 } });
    const k = pop(calm, 12.5, 4.5);
    steps(calm, 5);
    expect([k.x, k.y]).toEqual([12.5, 4.5]);
  });

  test("the sim's line of sight moves with it: the downwind edge closes over a sightline in time", () => {
    const sim = new Sim(RANGE);
    const c = pop(sim, 12.5, 4.5);
    const x = 12.5 + c.radius + 0.3;
    const see = () => lineOfSight(sim.map, clouds(sim), x, 1.2, x, 7.8, EYE_HEIGHT, EYE_HEIGHT);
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

  test("the canister is drawn where it lies, the cloud where it has drifted", () => {
    const h = harness({ entities: true });
    addCloud(h.ctx.sim, { x: 9, y: 9.5, originX: 8, originY: 9, age: 6, duration: 15.25, radius: 3.5 });
    const view = h.build();
    // The canister's model (client/renderers/projectile.ts): where it lies is its uP[3].xy.
    const can = view.entities.find((e) => e.shader === "model");
    expect(can && [can.params[12], can.params[13]]).toEqual([8, 9]);
    const disc = view.smokes.find((s) => Math.abs(s.x - 9) < 1e-9);
    expect(disc && [disc.x, disc.y]).toEqual([9, 9.5]);
  });
});
