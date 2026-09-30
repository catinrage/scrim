/**
 * Bots in the vehicles (docs/tracks/vehicles.md "Bots"; sim/bot-vehicles.ts): a bot gets into a Humvee with its gun
 * free, climbs up to the M2 and fights from it; a bot takes the wheel for a friend at the gun and drives off along its
 * path at a sane speed; a bot bails out of a burning hull.
 */
import { describe, expect, test } from "bun:test";
import { RIDE } from "../src/sim/bot-vehicles";
import { HUMVEE } from "../src/sim/content/vehicles";
import { applyDamage } from "../src/sim/damage/damage";
import { takeSeat } from "../src/sim/seats/seats";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { VEHICLE_STATE } from "../src/sim/vehicles/types";
import { addAt, of, runTicks } from "./sim-fixtures";
import { HUMVEE_AT, speedOf, vehicle, vehicleSim } from "./vehicle-fixtures";

const GUN = HUMVEE.seats.findIndex((q) => q.mounts.length > 0);
const WHEEL = HUMVEE.seats.findIndex((q) => q.control === "drive");

/** A bot of team `team` at (x, y). */
const bot = (sim: Sim, x: number, y: number, team = 0): Soldier => addAt(sim, x, y, { team, isBot: true });

describe("bots in the vehicles", () => {
  test("a bot on its way to a Humvee gets in, climbs up to the M2 and fires from it at an enemy ahead", () => {
    const sim = vehicleSim();
    const e = vehicle(sim, "humvee");
    const b = bot(sim, HUMVEE_AT.x - 5, HUMVEE_AT.y + 5);
    // (It goes now and then — RIDE.chance —: this one has made up its mind.)
    b.bot!.rideGoal = e.id;
    runTicks(sim, 64 * 5);
    expect(b.seat).toBe(e.id);
    expect(b.seatIndex).toBe(GUN);
    const enemy = addAt(sim, HUMVEE_AT.x + 14, HUMVEE_AT.y + 1.5, { team: 1 });
    const log = runTicks(sim, 64 * 4);
    expect(of(log, "shot").filter((s) => s.soldierId === b.id && s.weapon === "m2").length).toBeGreaterThan(0);
    expect(of(log, "death")).toEqual([expect.objectContaining({ victimId: enemy.id, killerId: b.id, source: "m2" })]);
    expect(b.seatIndex).toBe(GUN);
  });

  test("with a friend at the gun, a bot nearby takes the wheel and drives off along its path at a sane speed", () => {
    const sim = vehicleSim();
    const e = vehicle(sim, "humvee");
    const gunner = addAt(sim, HUMVEE_AT.x, HUMVEE_AT.y - 2);
    expect(takeSeat(sim, gunner, e, GUN)).toBe(true);
    const b = bot(sim, HUMVEE_AT.x - 12, HUMVEE_AT.y - 6);
    runTicks(sim, 64 * 6);
    expect(b.seat).toBe(e.id);
    expect(b.seatIndex).toBe(WHEEL);
    let top = 0;
    let travelled = 0;
    let last = { x: e.x, y: e.y };
    runTicks(sim, 64 * 12, () => {
      top = Math.max(top, Math.abs(speedOf(e)));
      travelled += Math.hypot(e.x - last.x, e.y - last.y);
      last = { x: e.x, y: e.y };
      return new Map();
    });
    expect(travelled).toBeGreaterThan(25);
    expect(top).toBeLessThan(RIDE.cruise + 1);
    expect(e.hp).toBe(HUMVEE.hp);
  });

  test("a bot bails out of a hull on fire", () => {
    const sim = vehicleSim();
    const e = vehicle(sim, "humvee");
    const b = bot(sim, HUMVEE_AT.x, HUMVEE_AT.y - 2);
    expect(takeSeat(sim, b, e, WHEEL)).toBe(true);
    runTicks(sim, 8);
    applyDamage(sim, e.id, { attackerId: -1, source: "world", damage: HUMVEE.hp * 0.8, angle: 0, x: e.x, y: e.y, z: 1, type: "crush", penetration: 1, byId: -1, fromAbove: false });
    expect(e.state).toBe(VEHICLE_STATE.Burning);
    runTicks(sim, 32);
    expect(b.seat).toBe(-1);
    expect(b.alive).toBe(true);
  });
});
