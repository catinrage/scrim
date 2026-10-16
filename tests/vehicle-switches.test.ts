/**
 * A vehicle's lights and engine (the owner's ask, 2026-10-16; sim/vehicles/switches.ts): F at the wheel switches its
 * lights, O its engine — the driver's alone; they are the vehicle's, whoever drives it; the engine off, the throttle
 * pulls nothing until a fresh press of it (or O) starts it again; lit, the headlamps show a soldier in the dark, dark
 * they do not; everyone near sees and hears them; a bot at the wheel keeps them lit at night.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { litNow } from "../src/sim/dark-sight";
import { HUMVEE } from "../src/sim/content/vehicles";
import { takeSeat } from "../src/sim/seats/seats";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { lightsLit } from "../src/sim/vehicles/switches";
import { VEHICLE_LIGHTS, type VehicleEntity } from "../src/sim/vehicles/types";
import { got, serve } from "./interest-fixtures";
import { addAt, cmd, of, runTicks, setRules } from "./sim-fixtures";
import { drive, holdFor, HUMVEE_AT, PICKUP_AT, pressUse, speedOf, vehicle, vehicleSim } from "./vehicle-fixtures";

/** `s` taps `bit` (one tick down, one up), holding `throttle` all along. */
function tap(sim: Sim, s: Soldier, bit: number, throttle = 0) {
  return runTicks(sim, 2, (i) => new Map([[s.id, { ...drive(throttle), buttons: i === 0 ? bit : 0 }]]));
}

/** A pickup with a driver at its wheel and a passenger beside it. */
function crewed(night = false) {
  const sim = vehicleSim({ rules: { botsAi: false, ...(night ? { dark: 1, gloom: 1 } : {}) } });
  const e = vehicle(sim, "pickup");
  const driver = addAt(sim, PICKUP_AT.x, PICKUP_AT.y - 1.8);
  const rider = addAt(sim, PICKUP_AT.x, PICKUP_AT.y + 1.8);
  pressUse(sim, driver);
  pressUse(sim, rider);
  expect(e.seats).toEqual([driver.id, rider.id]);
  return { sim, e, driver, rider };
}

describe("its lights", () => {
  test("left to themselves as they always were: dark by day, lit at night with someone aboard, dark parked", () => {
    const { sim, e } = crewed();
    expect(e.lights).toBe(VEHICLE_LIGHTS.Auto);
    expect(lightsLit(sim.state.rules, e)).toBe(false);
    setRules(sim, { dark: 1 });
    runTicks(sim, 1);
    expect(lightsLit(sim.state.rules, e)).toBe(true);
    expect(lightsLit(sim.state.rules, vehicle(sim, "humvee"))).toBe(false);
  });

  test("F at the wheel switches them on and off; F in the passenger's seat does nothing", () => {
    const { sim, e, driver, rider } = crewed();
    let log = tap(sim, rider, BUTTON.Flashlight);
    expect(e.lights).toBe(VEHICLE_LIGHTS.Auto);
    expect(of(log, "vehicleSwitch")).toEqual([]);
    log = tap(sim, driver, BUTTON.Flashlight);
    expect(e.lights).toBe(VEHICLE_LIGHTS.On);
    expect(of(log, "vehicleSwitch")).toEqual([expect.objectContaining({ soldierId: driver.id, entityId: e.id, def: "pickup", what: "lights", on: true })]);
    // Pressed and held down: once.
    log = runTicks(sim, 10, () => new Map([[driver.id, cmd({ buttons: BUTTON.Flashlight })]]));
    expect(e.lights).toBe(VEHICLE_LIGHTS.Off);
    expect(of(log, "vehicleSwitch")).toEqual([expect.objectContaining({ what: "lights", on: false })]);
    // The driver's own flashlight is not touched.
    expect(driver.flashlight).toBe(false);
  });

  test("at night F puts out lights that were lit by themselves", () => {
    const { sim, e, driver } = crewed(true);
    expect(lightsLit(sim.state.rules, e)).toBe(true);
    tap(sim, driver, BUTTON.Flashlight);
    expect(e.lights).toBe(VEHICLE_LIGHTS.Off);
    expect(lightsLit(sim.state.rules, e)).toBe(false);
  });

  test("they are the vehicle's: the driver gets out, another gets in — as they were", () => {
    const { sim, e, driver, rider } = crewed(true);
    tap(sim, driver, BUTTON.Flashlight);
    tap(sim, driver, BUTTON.Engine);
    expect([e.lights, e.engine]).toEqual([VEHICLE_LIGHTS.Off, true]);
    pressUse(sim, driver);
    pressUse(sim, rider);
    expect(e.seats).toEqual([-1, -1]);
    // Nobody aboard: as they were left (its engine idling, its lamps dark).
    runTicks(sim, 30);
    expect([e.lights, e.engine]).toEqual([VEHICLE_LIGHTS.Off, true]);
    const other = addAt(sim, e.x, e.y - 1.8);
    pressUse(sim, other);
    expect(e.seats[0]).toBe(other.id);
    expect([e.lights, e.engine]).toEqual([VEHICLE_LIGHTS.Off, true]);
  });

  test("lit, its beam shows a soldier ahead in the dark; dark, it does not; behind it, never", () => {
    const { sim, e, driver } = crewed(true);
    const ahead = addAt(sim, PICKUP_AT.x + 14, PICKUP_AT.y, { team: 1 });
    const behind = addAt(sim, PICKUP_AT.x - 14, PICKUP_AT.y, { team: 1 });
    runTicks(sim, 1);
    expect([litNow(sim, ahead), litNow(sim, behind)]).toEqual([true, false]);
    tap(sim, driver, BUTTON.Flashlight);
    expect(lightsLit(sim.state.rules, e)).toBe(false);
    expect([litNow(sim, ahead), litNow(sim, behind)]).toEqual([false, false]);
  });
});

describe("its engine", () => {
  test("a fresh one is off; W starts it and it drives; O stops it and, W still held, it rolls to a stop", () => {
    const { sim, e, driver } = crewed();
    expect(e.engine).toBe(false);
    let log = holdFor(sim, driver.id, drive(1), 2);
    expect(of(log, "vehicleSwitch")).toEqual([expect.objectContaining({ soldierId: driver.id, what: "engine", on: true })]);
    expect(e.engine).toBe(true);
    const fast = speedOf(e);
    expect(fast).toBeGreaterThan(5);
    log = tap(sim, driver, BUTTON.Engine, 1);
    expect(e.engine).toBe(false);
    expect(of(log, "vehicleSwitch")).toEqual([expect.objectContaining({ what: "engine", on: false })]);
    // W held from before: no pull, no restart; it slows and stops.
    holdFor(sim, driver.id, drive(1), 1);
    expect(e.engine).toBe(false);
    expect(speedOf(e)).toBeLessThan(fast);
    holdFor(sim, driver.id, drive(1), 8);
    expect(speedOf(e)).toBe(0);
    expect(e.throttle).toBe(1);
  });

  test("off, it still steers and brakes; a fresh press of W starts it again, as does O", () => {
    const { sim, e, driver } = crewed();
    holdFor(sim, driver.id, drive(1), 1.5);
    tap(sim, driver, BUTTON.Engine, 1);
    const before = e.angle;
    holdFor(sim, driver.id, drive(0, 1), 0.5);
    expect(e.angle).not.toBe(before);
    holdFor(sim, driver.id, drive(0, 0, { handbrake: true }), 3);
    expect(speedOf(e)).toBe(0);
    // Let go, then W: it starts and pulls away.
    const log = holdFor(sim, driver.id, drive(1), 1);
    expect(of(log, "vehicleSwitch")).toEqual([expect.objectContaining({ what: "engine", on: true })]);
    expect(speedOf(e)).toBeGreaterThan(1);
    tap(sim, driver, BUTTON.Engine);
    expect(e.engine).toBe(false);
    tap(sim, driver, BUTTON.Engine);
    expect(e.engine).toBe(true);
  });

  test("O in the passenger's seat does nothing", () => {
    const { sim, e, rider } = crewed();
    const log = tap(sim, rider, BUTTON.Engine);
    expect(e.engine).toBe(false);
    expect(of(log, "vehicleSwitch")).toEqual([]);
  });
});

describe("seen and heard by everyone near it", () => {
  test("a foe outside is sent its lights and its engine, and hears them switched; the driver's side too", () => {
    const { sim, e, driver } = crewed();
    const foe = addAt(sim, PICKUP_AT.x + 9, PICKUP_AT.y + 4, { team: 1 });
    const served = serve(sim, [driver.id, foe.id]);
    served.step(new Map([[driver.id, { ...drive(0), buttons: BUTTON.Flashlight | BUTTON.Engine }]]));
    for (const id of [driver.id, foe.id]) {
      const f = served.frame(id);
      const v = f.state.entities.find((x) => x.id === e.id) as Partial<VehicleEntity>;
      expect({ id, lights: v.lights, engine: v.engine }).toEqual({ id, lights: VEHICLE_LIGHTS.On, engine: true });
      expect(got(f, "vehicleSwitch").map((x) => [x.what, x.on])).toEqual([
        ["lights", true],
        ["engine", true],
      ]);
    }
  });
});

describe("a bot at the wheel", () => {
  test("at night it puts its lights back on, and starts the engine to drive", () => {
    const sim = vehicleSim({ rules: { dark: 1, gloom: 1 } });
    const e = vehicle(sim, "humvee");
    e.lights = VEHICLE_LIGHTS.Off;
    const gunner = addAt(sim, HUMVEE_AT.x, HUMVEE_AT.y - 2);
    expect(takeSeat(sim, gunner, e, HUMVEE.seats.findIndex((q) => q.mounts.length > 0))).toBe(true);
    const b = addAt(sim, HUMVEE_AT.x - 12, HUMVEE_AT.y - 6, { isBot: true });
    runTicks(sim, 64 * 8);
    expect(b.seat).toBe(e.id);
    expect(e.seats[0]).toBe(b.id);
    expect(e.engine).toBe(true);
    expect(lightsLit(sim.state.rules, e)).toBe(true);
  });
});
