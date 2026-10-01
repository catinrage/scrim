/**
 * A frozen match means nobody is at the controls (defects A3 and H8; sim/sim.ts, sim/seats/control.ts `releaseSeat`):
 * while play is held (a match's end) a seated soldier's command is not read, and what it sat at the controls of gets
 * no input — instead of keeping the last command's. A vehicle with the throttle down rolls to a stop on its handbrake;
 * a drone flying on its pilot's stick comes to a hover, its clamp shut.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { DRONES } from "../src/sim/content";
import { applyDamage } from "../src/sim/damage/damage";
import type { Sim } from "../src/sim/sim";
import { matchOf, matchOver } from "../src/sim/teams/match";
import { blow } from "./damage-fixtures";
import { droneSim, fly, flyFor, launchKit, pilotAt } from "./drone-fixtures";
import { addAt, of, runTicks } from "./sim-fixtures";
import { drive, holdFor, pressUse, speedOf, vehicleSim } from "./vehicle-fixtures";

const QUAD = DRONES.get("quad");
/** A Team Deathmatch that ends at the first kill and stays frozen for a minute. */
const MATCH = { mode: "tdm", modeOptions: { scoreLimit: 1, intermission: 60 } } as const;

/** `by` kills `victim`: its team reaches the score limit, and the match ends as the tick's mode phase runs. */
const win = (sim: Sim, by: number, victim: number) => applyDamage(sim, victim, blow({ damage: 500, attackerId: by }));
const frozen = (sim: Sim): boolean => matchOver(matchOf(sim.state)!);

describe("while play is frozen, nobody is at the controls", () => {
  test("a pickup with its throttle down as the match ends does not speed up: it rolls to a stop, and runs nobody over", () => {
    const sim = vehicleSim({ parked: false, ...MATCH });
    const e = sim.spawnVehicle("pickup", 20, 30.5, 0)!;
    const driver = addAt(sim, 20, 30.5 - 1.8, { team: 0 });
    pressUse(sim, driver);
    const far = addAt(sim, 90, 10, { team: 1 });
    // An enemy standing in its way, 20 m ahead of where the match will end.
    const ahead = addAt(sim, 46, 30.5, { team: 1 });
    holdFor(sim, driver.id, drive(1), 1.2);
    expect(speedOf(e)).toBeGreaterThan(5);
    win(sim, driver.id, far.id);
    holdFor(sim, driver.id, drive(1), 1 / 64);
    expect(frozen(sim)).toBe(true);
    // Frozen for 5 s, the driver's throttle (and the horn) held down all along.
    const at = speedOf(e);
    const x0 = e.x;
    let fastest = 0;
    const log = runTicks(sim, 64 * 5, () => {
      fastest = Math.max(fastest, speedOf(e));
      return new Map([[driver.id, drive(1, 0, { horn: true })]]);
    });
    expect(fastest).toBeLessThanOrEqual(at);
    expect(speedOf(e)).toBe(0);
    expect([e.throttle, e.steerIn, e.handbrake, e.horn]).toEqual([0, 0, true, false]);
    // It rolled a few metres on its handbrake; its driver sat in it all along.
    expect(e.x - x0).toBeGreaterThan(1);
    expect(e.x - x0).toBeLessThan(6);
    expect(driver.seat).toBe(e.id);
    expect(of(log, "hit")).toEqual([]);
    expect([ahead.alive, ahead.hp]).toEqual([true, 100]);
  });

  test("a drone flying on its pilot's stick as the match ends does not fly on: it comes to a hover, and drops nothing", () => {
    const sim = droneSim({ ...MATCH });
    const pilot = pilotAt(sim, 30.5, 20.5, 0, 0);
    const e = launchKit(sim, pilot);
    flyFor(sim, pilot, fly(pilot, 0, 0), 4);
    flyFor(sim, pilot, fly(pilot, 1, 0), 1.5);
    expect(e.vx).toBeGreaterThan(8);
    const far = addAt(sim, 100.5, 10.5, { team: 1 });
    win(sim, pilot.id, far.id);
    flyFor(sim, pilot, fly(pilot, 1, 0), 1 / 64);
    expect(frozen(sim)).toBe(true);
    // Frozen for 4 s, the stick still held east and Fire pressed again and again.
    const x0 = e.x;
    const log = runTicks(sim, 64 * 4, (i) => new Map([[pilot.id, fly(pilot, 1, 0, i % 4 === 0 ? BUTTON.Fire : 0)]]));
    expect([e.stickX, e.stickY, e.drop]).toEqual([0, 0, false]);
    expect(Math.hypot(e.vx, e.vy)).toBeLessThan(0.05);
    // It coasted to a stop (12 m/s against its 16 m/s² push: under 6 m), still in the air, its pilot still linked.
    expect(e.x - x0).toBeLessThan(6);
    expect(e.mode).toBe("fly");
    expect(pilot.seat).toBe(e.id);
    expect(e.bombs).toBe(QUAD.bombs);
    expect(of(log, "drone").filter((d) => d.what === "drop")).toEqual([]);
  });
});
