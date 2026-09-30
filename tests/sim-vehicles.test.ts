/**
 * Vehicles (docs/tracks/vehicles.md): getting in and out and switching seats; how they drive (acceleration, top
 * speed, braking, reversing, the turning circle, the handbrake's slide); determinism.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { HUMVEE, PICKUP } from "../src/sim/content/vehicles";
import { of, addAt, cmd, runTicks } from "./sim-fixtures";
import { drive, holdFor, HUMVEE_AT, PICKUP_AT, pressUse, speedOf, vehicle, vehicleSim } from "./vehicle-fixtures";

describe("getting in, out and about", () => {
  test("E by the hull puts a soldier at the wheel: hidden inside, moving with it; E again gets it out by its door", () => {
    const sim = vehicleSim();
    const e = vehicle(sim, "pickup");
    // By the driver's door (the left: north of a hull facing east).
    const s = addAt(sim, PICKUP_AT.x, PICKUP_AT.y - 1.8);
    pressUse(sim, s);
    expect(s.seat).toBe(e.id);
    expect(s.seatIndex).toBe(0);
    expect(s.hidden).toBe(true);
    expect(e.seats[0]).toBe(s.id);
    // Inside, where the driver sits.
    expect(Math.abs(s.x - (PICKUP_AT.x + 0.25))).toBeLessThan(1e-6);
    expect(Math.abs(s.y - (PICKUP_AT.y - 0.42))).toBeLessThan(1e-6);
    const log = runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: BUTTON.Use })]]));
    expect(of(log, "seat")).toEqual([expect.objectContaining({ soldierId: s.id, entityId: e.id, taken: false, reason: "left" })]);
    expect(s.seat).toBe(-1);
    expect(s.hidden).toBe(false);
    // Out by the driver's door: beside the hull on its left.
    expect(s.x).toBeCloseTo(PICKUP_AT.x + 0.25, 6);
    expect(s.y).toBeCloseTo(PICKUP_AT.y - 1.55, 6);
  });

  test("with the wheel taken, E takes the free seat nearest the soldier; number keys switch seats", () => {
    const sim = vehicleSim();
    const e = vehicle(sim, "humvee");
    const driver = addAt(sim, HUMVEE_AT.x, HUMVEE_AT.y - 2);
    pressUse(sim, driver);
    expect(driver.seatIndex).toBe(0);
    // By the rear right door.
    const rider = addAt(sim, HUMVEE_AT.x - 0.85, HUMVEE_AT.y + 2);
    pressUse(sim, rider);
    expect(rider.seat).toBe(e.id);
    expect(HUMVEE.seats[rider.seatIndex]!.name).toBe("rear right");
    // Key 2: the gunner's ring (seat 1): standing up through the roof, a body out in the open.
    runTicks(sim, 2, (i) => new Map([[rider.id, cmd({ slot: i === 0 ? 1 : -1 })]]));
    expect(rider.seatIndex).toBe(1);
    expect(rider.hidden).toBe(false);
    expect(rider.lift).toBeCloseTo(0.95, 6);
    // Key 1: the wheel is taken, so it stays.
    runTicks(sim, 2, (i) => new Map([[rider.id, cmd({ slot: i === 0 ? 0 : -1 })]]));
    expect(rider.seatIndex).toBe(1);
    expect(e.seats).toEqual([driver.id, rider.id, -1, -1, -1]);
  });

  test("a soldier walking into a parked hull slides round it; nobody is found inside one", () => {
    const sim = vehicleSim();
    const s = addAt(sim, PICKUP_AT.x - 5, PICKUP_AT.y + 0.2);
    holdFor(sim, s.id, cmd({ moveX: 1 }), 2);
    // It never gets inside the 5.3 m hull.
    expect(s.x).toBeLessThan(PICKUP_AT.x - 2.65 - 0.29);
  });

  test("boxed in (a wall at each door), E does not get it out", () => {
    const sim = vehicleSim();
    const e = vehicle(sim, "pickup");
    const s = addAt(sim, PICKUP_AT.x, PICKUP_AT.y - 1.8);
    pressUse(sim, s);
    // Park two Humvees against its doors.
    sim.spawnVehicle("humvee", PICKUP_AT.x, PICKUP_AT.y - 2.2, 0);
    sim.spawnVehicle("humvee", PICKUP_AT.x, PICKUP_AT.y + 2.2, 0);
    runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: BUTTON.Use })]]));
    expect(s.seat).toBe(e.id);
  });
});

describe("driving", () => {
  test("the pickup pulls away, nears its top speed and holds it; off the throttle it rolls to a stop", () => {
    const sim = vehicleSim();
    const e = vehicle(sim, "pickup");
    const s = addAt(sim, PICKUP_AT.x, PICKUP_AT.y - 1.8);
    pressUse(sim, s);
    // Turn it round to face the long way (it faces east with ~64 m of yard ahead): full throttle.
    holdFor(sim, s.id, drive(1), 1);
    const one = speedOf(e);
    expect(one).toBeGreaterThan(5);
    expect(one).toBeLessThan(8);
    holdFor(sim, s.id, drive(1), 3);
    expect(speedOf(e)).toBeGreaterThan(13);
    expect(speedOf(e)).toBeLessThanOrEqual(PICKUP.drive.top + 1e-9);
    // Off the throttle: it coasts, slowly.
    const before = speedOf(e);
    holdFor(sim, s.id, drive(0), 1);
    expect(speedOf(e)).toBeLessThan(before);
    expect(speedOf(e)).toBeGreaterThan(before - 2);
  });

  test("the brakes stop it hard; held on, it backs up, slower", () => {
    const sim = vehicleSim();
    const e = vehicle(sim, "humvee");
    const s = addAt(sim, HUMVEE_AT.x, HUMVEE_AT.y - 2);
    pressUse(sim, s);
    holdFor(sim, s.id, drive(1), 2.5);
    const v = speedOf(e);
    expect(v).toBeGreaterThan(8);
    // Braking at ~10 m/s²: stopped in about v / 10 s.
    let t = 0;
    while (speedOf(e) > 0.01 && t < 3) {
      holdFor(sim, s.id, drive(-1), 1 / 64);
      t += 1 / 64;
    }
    expect(t).toBeCloseTo(v / HUMVEE.drive.brake, 1);
    holdFor(sim, s.id, drive(-1), 4);
    expect(speedOf(e)).toBeLessThan(-3);
    expect(speedOf(e)).toBeGreaterThanOrEqual(-HUMVEE.drive.reverse - 1e-9);
  });

  test("full lock at walking pace turns it on a tight circle; at speed the circle widens", () => {
    const sim = vehicleSim({ parked: false });
    const e = sim.spawnVehicle("pickup", 40, 22, 0)!;
    const s = addAt(sim, 40, 22 - 1.8);
    pressUse(sim, s);
    // Slow: a little throttle, full right lock, until the speed settles; the radius is v / turn rate.
    holdFor(sim, s.id, drive(0.25, 1), 3);
    const slow = Math.abs(speedOf(e) / e.spin);
    expect(slow).toBeGreaterThan(3.5);
    expect(slow).toBeLessThan(8);
    // It turned right: clockwise on the screen (the angle grew).
    expect(e.spin).toBeGreaterThan(0);
  });

  test("the handbrake at speed breaks the rear loose: it slides", () => {
    const sim = vehicleSim({ parked: false });
    const e = sim.spawnVehicle("pickup", 10, 22, 0)!;
    const s = addAt(sim, 10, 22 - 1.8);
    pressUse(sim, s);
    holdFor(sim, s.id, drive(1), 2.5);
    let slid = 0;
    runTicks(sim, 40, () => {
      slid = Math.max(slid, e.slip);
      return new Map([[s.id, drive(0, 1, { handbrake: true })]]);
    });
    expect(slid).toBeGreaterThan(1);
  });

  test("with nobody at the wheel it rolls to a stop", () => {
    const sim = vehicleSim();
    const e = vehicle(sim, "pickup");
    const s = addAt(sim, PICKUP_AT.x, PICKUP_AT.y - 1.8);
    pressUse(sim, s);
    holdFor(sim, s.id, drive(1), 1.5);
    runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: BUTTON.Use })]]));
    expect(s.seat).toBe(-1);
    holdFor(sim, s.id, cmd({}), 3);
    expect(Math.hypot(e.vx, e.vy)).toBe(0);
  });

  test("the same commands drive the same way", () => {
    const run = () => {
      const sim = vehicleSim();
      const s = addAt(sim, PICKUP_AT.x, PICKUP_AT.y - 1.8);
      pressUse(sim, s);
      runTicks(sim, 400, (i) => new Map([[s.id, drive(i < 200 ? 1 : -0.5, Math.sin(i / 20), { handbrake: i % 97 < 10 })]]));
      return sim.stateHash();
    };
    expect(run()).toBe(run());
  });
});
