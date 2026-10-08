/**
 * Bots and the quad (sim/bot-vehicles.ts; sim/bots.ts `fromSaddle`): a bot climbs on behind — the pillion is the
 * quad's gun seat — and fights from the saddle with its own weapon; with a friend on the pillion a bot nearby takes the
 * bars and drives off; a pillion with nobody to drive it and nothing to shoot climbs off.
 */
import { describe, expect, test } from "bun:test";
import { RIDE } from "../src/sim/bot-vehicles";
import { takeSeat } from "../src/sim/seats/seats";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import type { VehicleEntity } from "../src/sim/vehicles/types";
import { addAt, of, runTicks } from "./sim-fixtures";
import { PILLION, QUAD_AT, RIDER } from "./quad-fixtures";
import { speedOf, vehicleSim } from "./vehicle-fixtures";

/** A yard with a quad (nobody's) and nothing else parked; bots think. */
function yard(): { sim: Sim; q: VehicleEntity } {
  const sim = vehicleSim({ parked: false, rules: { infiniteAmmo: true } });
  return { sim, q: sim.spawnVehicle("quad", QUAD_AT.x, QUAD_AT.y, 0)! };
}

/** A bot of team `team` at (x, y). */
const bot = (sim: Sim, x: number, y: number, team = 0): Soldier => addAt(sim, x, y, { team, isBot: true });

describe("bots and the quad", () => {
  test("a bot on its way climbs on behind and fights from the saddle with its own gun", () => {
    const { sim, q } = yard();
    const b = bot(sim, QUAD_AT.x - 6, QUAD_AT.y + 5);
    // (It goes now and then — RIDE.chance —: this one has made up its mind.)
    b.bot!.rideGoal = q.id;
    runTicks(sim, 64 * 5);
    expect(b.seat).toBe(q.id);
    expect(b.seatIndex).toBe(PILLION);
    // (Out to the side ahead of it, on its screen.)
    const enemy = addAt(sim, QUAD_AT.x + 13, QUAD_AT.y + 3, { team: 1 });
    const log = runTicks(sim, 64 * 4);
    expect(of(log, "shot").filter((e) => e.soldierId === b.id && e.mountId === undefined).length).toBeGreaterThan(0);
    expect(of(log, "death")).toEqual([expect.objectContaining({ victimId: enemy.id, killerId: b.id })]);
    expect(b.seatIndex).toBe(PILLION);
  });

  test("with a friend on the pillion, a bot nearby takes the bars and drives off at a sane speed", () => {
    const { sim, q } = yard();
    const friend = addAt(sim, QUAD_AT.x, QUAD_AT.y + 2);
    expect(takeSeat(sim, friend, q, PILLION)).toBe(true);
    const b = bot(sim, QUAD_AT.x - 12, QUAD_AT.y - 6);
    runTicks(sim, 64 * 6);
    expect(b.seat).toBe(q.id);
    expect(b.seatIndex).toBe(RIDER);
    let top = 0;
    let travelled = 0;
    let last = { x: q.x, y: q.y };
    runTicks(sim, 64 * 10, () => {
      top = Math.max(top, Math.abs(speedOf(q)));
      travelled += Math.hypot(q.x - last.x, q.y - last.y);
      last = { x: q.x, y: q.y };
      return new Map();
    });
    expect(travelled).toBeGreaterThan(20);
    expect(top).toBeLessThan(RIDE.cruise + 1);
  });

  test("a pillion with nobody to drive it and nothing to shoot climbs off after a while, and leaves the quad alone", () => {
    const { sim, q } = yard();
    const b = bot(sim, QUAD_AT.x, QUAD_AT.y + 2);
    expect(takeSeat(sim, b, q, PILLION)).toBe(true);
    runTicks(sim, Math.round(64 * (RIDE.wait - 1)));
    expect(b.seat).toBe(q.id);
    runTicks(sim, 64 * 3);
    expect(b.seat).toBe(-1);
    runTicks(sim, 64 * 5);
    expect(b.seat).toBe(-1);
  });
});
