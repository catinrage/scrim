/**
 * Vehicles meeting the world and being hurt (docs/tracks/vehicles.md): crashes into walls, low walls and props; soldiers
 * shoved or run over; hulls knocking each other; armour by facing — small arms chip, the .50 bites, an RPG and an AT
 * blast wreck —; smoke, fire, burning down, the explosion and the wreck; the crew's fate; the gunner up in the ring.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { AT_BLAST } from "../src/sim/content/deployables";
import { HUMVEE, PICKUP } from "../src/sim/content/vehicles";
import { mines } from "../src/sim/deployables/mine";
import type { SimEventMap, SimEventType } from "../src/sim/events";
import { setOff } from "../src/sim/projectiles/payloads";
import type { Sim } from "../src/sim/sim";
import { VEHICLE_STATE } from "../src/sim/vehicles/types";
import { addAt, arm, cmd, of, runTicks } from "./sim-fixtures";
import { drive, holdFor, HUMVEE_AT, PICKUP_AT, pressUse, speedOf, vehicle, vehicleSim, wrecks } from "./vehicle-fixtures";

/** Every `type` event from now on (the sim's own events, as they happen: outside a step too). */
function listen<K extends SimEventType>(sim: Sim, type: K): SimEventMap[K][] {
  const out: SimEventMap[K][] = [];
  sim.events.on(type, (e) => out.push(e));
  return out;
}

/** `id` reloads (R), and waits for it (4 s). */
function reload(sim: Sim, id: number): void {
  runTicks(sim, 64 * 4, (i) => new Map([[id, cmd({ aimAngle: -Math.PI / 2, buttons: i === 0 ? BUTTON.Reload : 0 })]]));
}


describe("crashes", () => {
  test("into a wall at speed: it stops at the wall's face, hurt by how hard it hit", () => {
    const sim = vehicleSim({ parked: false });
    // Facing the wall at x 80 (y 4–14), 40 m off.
    const e = sim.spawnVehicle("pickup", 40, 9.5, 0)!;
    const s = addAt(sim, 40, 9.5 - 1.8);
    pressUse(sim, s);
    const log = holdFor(sim, s.id, drive(1), 4);
    const crash = of(log, "vehicleCrash");
    expect(crash.length).toBeGreaterThan(0);
    const hard = Math.max(...crash.map((c) => c.speed));
    expect(hard).toBeGreaterThan(12);
    // Its nose at the wall's face, never through it.
    expect(e.x + PICKUP.hull.length / 2).toBeLessThanOrEqual(80 + 1e-6);
    expect(e.x + PICKUP.hull.length / 2).toBeGreaterThan(79.7);
    expect(e.hp).toBeLessThan(PICKUP.hp - (hard - PICKUP.crash.speed) * PICKUP.crash.perSpeed + 1);
    expect(Math.abs(speedOf(e))).toBeLessThan(3);
  });

  test("a low wall stops it too: a hull cannot climb sandbags", () => {
    const sim = vehicleSim({ parked: false });
    const e = sim.spawnVehicle("humvee", 60, 23.5, 0)!;
    const s = addAt(sim, 60, 23.5 - 1.9);
    pressUse(sim, s);
    holdFor(sim, s.id, drive(1), 4);
    expect(e.x + HUMVEE.hull.length / 2).toBeLessThanOrEqual(80 + 1e-6);
    expect(e.x).toBeGreaterThan(75);
  });

  test("glancing along a wall, it slides and keeps going", () => {
    const sim = vehicleSim({ parked: false });
    // Heading north-east into the north wall (y 1) at a shallow angle.
    const e = sim.spawnVehicle("pickup", 20, 5, -0.25)!;
    const s = addAt(sim, 20, 3.2);
    pressUse(sim, s);
    holdFor(sim, s.id, drive(1), 4);
    // Along the wall: far east, never through it.
    expect(e.x).toBeGreaterThan(45);
    expect(e.y - Math.abs(Math.sin(e.angle)) * PICKUP.hull.length / 2 - Math.cos(e.angle) * PICKUP.hull.width / 2).toBeGreaterThan(1 - 0.05);
  });

  test("an enemy in its way at speed is run over; a friend is shoved aside unhurt; at a crawl nobody is hurt", () => {
    const sim = vehicleSim({ parked: false });
    const e = sim.spawnVehicle("humvee", 20, 30.5, 0)!;
    const driver = addAt(sim, 20, 30.5 - 1.9, { team: 0 });
    pressUse(sim, driver);
    const enemy = addAt(sim, 45, 30.5, { team: 1 });
    const log = holdFor(sim, driver.id, drive(1), 4);
    expect(enemy.alive).toBe(false);
    const death = of(log, "death").find((d) => d.victimId === enemy.id)!;
    expect(death).toMatchObject({ killerId: driver.id, source: "humvee" });
    expect(e.x).toBeGreaterThan(45);
    // A friend.
    const sim2 = vehicleSim({ parked: false });
    sim2.spawnVehicle("humvee", 20, 30.5, 0);
    const d2 = addAt(sim2, 20, 30.5 - 1.9, { team: 0 });
    pressUse(sim2, d2);
    const friend = addAt(sim2, 45, 30.5, { team: 0 });
    holdFor(sim2, d2.id, drive(1), 4);
    expect(friend.alive).toBe(true);
    expect(friend.hp).toBe(100);
    // At a crawl: shoved, unhurt.
    const sim3 = vehicleSim({ parked: false });
    sim3.spawnVehicle("pickup", 20, 30.5, 0);
    const d3 = addAt(sim3, 20, 30.5 - 1.8, { team: 0 });
    pressUse(sim3, d3);
    const slow = addAt(sim3, 25, 30.5, { team: 1 });
    holdFor(sim3, d3.id, drive(0.08), 4);
    expect(slow.hp).toBe(100);
    expect(slow.x).toBeGreaterThan(25.4);
  });

  test("hull into hull: the lighter one is shoved, both are hurt", () => {
    const sim = vehicleSim({ parked: false });
    const humvee = sim.spawnVehicle("humvee", 20, 30.5, 0)!;
    const pickup = sim.spawnVehicle("pickup", 40, 30.5, Math.PI / 2)!;
    const s = addAt(sim, 20, 30.5 - 1.9);
    pressUse(sim, s);
    const log = holdFor(sim, s.id, drive(1), 3.5);
    expect(of(log, "vehicleCrash").some((c) => c.what === "vehicle")).toBe(true);
    expect(pickup.x).toBeGreaterThan(41);
    expect(pickup.hp).toBeLessThan(PICKUP.hp);
    expect(humvee.hp).toBeLessThan(HUMVEE.hp);
  });
});

describe("armour and damage", () => {
  test("small arms chip the Humvee (under 1 % a 5.56 round) and hurt the pickup more; the .50 bites", () => {
    const sim = vehicleSim({ rules: { infiniteAmmo: true } });
    const humvee = vehicle(sim, "humvee");
    const pickup = vehicle(sim, "pickup");
    // From the south, at the Humvee's side (it faces east).
    const rifle = addAt(sim, HUMVEE_AT.x, HUMVEE_AT.y + 12, { team: 1 });
    arm(sim, rifle, "m4a4");
    const log = runTicks(sim, 2, (i) => new Map([[rifle.id, cmd({ aimAngle: -Math.PI / 2, aimDist: 12, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
    const hit = of(log, "vehicleHit")[0]!;
    expect(hit.entityId).toBe(humvee.id);
    expect(hit.damage / HUMVEE.hp).toBeGreaterThan(0.004);
    expect(hit.damage / HUMVEE.hp).toBeLessThan(0.01);
    // The pickup's side (from the north of it).
    const other = addAt(sim, PICKUP_AT.x, PICKUP_AT.y - 8, { team: 1 });
    arm(sim, other, "m4a4");
    const log2 = runTicks(sim, 2, (i) => new Map([[other.id, cmd({ aimAngle: Math.PI / 2, aimDist: 8, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
    const hit2 = of(log2, "vehicleHit")[0]!;
    expect(hit2.entityId).toBe(pickup.id);
    expect(hit2.damage / PICKUP.hp).toBeGreaterThan(0.02);
  });

  test("two RPG hits wreck a Humvee; one does not", () => {
    const sim = vehicleSim({ rules: { infiniteAmmo: true } });
    const e = vehicle(sim, "humvee");
    const s = addAt(sim, HUMVEE_AT.x, HUMVEE_AT.y + 16, { team: 1 });
    arm(sim, s, "rpg7");
    const fire = (i: number) => new Map([[s.id, cmd({ aimAngle: -Math.PI / 2, aimDist: 16, buttons: i === 0 ? BUTTON.Fire : 0 })]]);
    runTicks(sim, 64, fire);
    expect(e.hp).toBeGreaterThan(0);
    expect(e.hp).toBeLessThan(HUMVEE.hp * 0.6);
    // Reloaded (3 s), the second.
    reload(sim, s.id);
    const log = runTicks(sim, 64, fire);
    expect(of(log, "vehicleWrecked")).toHaveLength(1);
    expect(wrecks(sim)).toHaveLength(1);
  });

  test("an anti-tank blast under it wrecks it at once", () => {
    const sim = vehicleSim();
    const e = vehicle(sim, "humvee");
    const wrecked = listen(sim, "vehicleWrecked");
    setOff(sim, { id: -1, owner: -1, team: -1, item: "at-mine", x: e.x + 0.5, y: e.y, z: 0 }, AT_BLAST);
    expect(wrecked).toHaveLength(1);
    expect(e.dead).toBe(true);
  });

  test("an armed AT mine under its wheels wrecks it; one beside its track stays quiet", () => {
    const sim = vehicleSim();
    const e = vehicle(sim, "humvee");
    // An enemy sapper plants two, facing along the track: 1.8 m off it 8 m ahead (outside the 2.2 m wide hull), and on
    // it 14 m ahead.
    const sapper = addAt(sim, e.x + 7.5, e.y + 1.8, { team: 1, primary: null });
    sim.give(sapper.id, "at-mine");
    sim.give(sapper.id, "at-mine");
    sapper.drawTimer = 0;
    const plant = () => {
      runTicks(sim, 64 * 2.4, () => new Map([[sapper.id, cmd({ aimAngle: 0, aimDist: 1, buttons: BUTTON.Fire })]]));
      runTicks(sim, 64);
    };
    plant();
    sapper.x = e.x + 13.5;
    sapper.y = e.y;
    plant();
    sapper.x = 60;
    sapper.y = 40;
    const [beside, ahead] = mines(sim);
    expect(beside).toMatchObject({ def: "at-mine", y: e.y + 1.8 });
    expect(ahead).toMatchObject({ def: "at-mine", y: e.y });
    expect(beside!.x).toBeLessThan(ahead!.x - 4);
    const driver = addAt(sim, HUMVEE_AT.x, HUMVEE_AT.y - 2);
    pressUse(sim, driver);
    expect(driver.seatIndex).toBe(0);
    runTicks(sim, 64 * 3.2);
    const wrecked = listen(sim, "vehicleWrecked");
    const log = holdFor(sim, driver.id, drive(1), 3);
    expect(of(log, "mineTrip")).toEqual([expect.objectContaining({ entityId: ahead!.id, by: e.id })]);
    expect(wrecked).toHaveLength(1);
    expect(e.dead).toBe(true);
  });

  test("it smokes under half, burns under a quarter, burns down and blows up, leaving a burning wreck", () => {
    const sim = vehicleSim();
    const e = vehicle(sim, "pickup");
    const states = listen(sim, "vehicleState");
    // A blast at its flank, `n` at the hull (×3 for its soft skin).
    const hurt = (n: number) => setOff(sim, { id: -1, owner: -1, team: -1, item: "test", x: e.x, y: e.y - PICKUP.hull.width / 2 - 0.01, z: 0.5 }, { ...AT_BLAST, damage: n, penetration: 1, radius: 5 });
    hurt(80);
    expect(e.hp).toBe(PICKUP.hp - 240);
    expect(e.state).toBe(VEHICLE_STATE.Smoking);
    expect(states).toEqual([expect.objectContaining({ state: VEHICLE_STATE.Smoking })]);
    hurt(40);
    expect(e.state).toBe(VEHICLE_STATE.Burning);
    const hp = e.hp;
    // It burns down at 2.5 % a second: gone in hp / (0.025 × 450) s.
    const left = hp / (PICKUP.states.burnRate * PICKUP.hp);
    const log = runTicks(sim, Math.ceil((left + 0.5) * 64), () => new Map());
    const wrecked = of(log, "vehicleWrecked");
    expect(wrecked).toHaveLength(1);
    expect(wrecked[0]!.at / 64).toBeGreaterThan(left - 0.2);
    expect(wrecks(sim)).toHaveLength(1);
    // The explosion: a blast named after it.
    expect(of(log, "explode")).toEqual([expect.objectContaining({ item: "pickup" })]);
  });

  test("those inside take a share of a blast on the hull, die as it blows up, or bail out before", () => {
    const sim = vehicleSim({ rules: { infiniteAmmo: true } });
    const e = vehicle(sim, "humvee");
    const driver = addAt(sim, HUMVEE_AT.x, HUMVEE_AT.y - 2);
    pressUse(sim, driver);
    const rpg = addAt(sim, HUMVEE_AT.x, HUMVEE_AT.y + 16, { team: 1 });
    arm(sim, rpg, "rpg7");
    runTicks(sim, 64, (i) => new Map([[rpg.id, cmd({ aimAngle: -Math.PI / 2, aimDist: 16, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
    expect(driver.hp).toBeLessThan(100);
    expect(driver.hp).toBeGreaterThan(20);
    // Out by its door before the second.
    runTicks(sim, 1, () => new Map([[driver.id, cmd({ buttons: BUTTON.Use })]]));
    expect(driver.seat).toBe(-1);
    // A passenger who stays is killed as it goes up.
    const rider = addAt(sim, HUMVEE_AT.x + 0.35, HUMVEE_AT.y + 2);
    pressUse(sim, rider);
    expect(rider.seat).toBe(e.id);
    reload(sim, rpg.id);
    runTicks(sim, 64, (i) => new Map([[rpg.id, cmd({ aimAngle: -Math.PI / 2, aimDist: 16, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
    expect(e.dead || e.hp <= 0).toBe(true);
    expect(rider.alive).toBe(false);
  });

  test("the wreck is cover: a round at a soldier behind it stops on it; nobody walks through it", () => {
    const sim = vehicleSim({ parked: false });
    const at = { x: 40.5, y: 22.5 };
    const e = sim.spawnVehicle("pickup", at.x, at.y, 0)!;
    setOff(sim, { id: -1, owner: -1, team: -1, item: "test", x: e.x, y: e.y + 1.5, z: 0.5 }, AT_BLAST);
    expect(wrecks(sim)).toHaveLength(1);
    const behind = addAt(sim, at.x, at.y - 3, { team: 0 });
    const shooter = addAt(sim, at.x, at.y + 10, { team: 1 });
    arm(sim, shooter, "m4a4");
    const log = runTicks(sim, 2, (i) => new Map([[shooter.id, cmd({ aimAngle: -Math.PI / 2, aimDist: 13, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
    expect(behind.hp).toBe(100);
    expect(of(log, "vehicleHit")).toEqual([expect.objectContaining({ wreck: true })]);
    const walker = addAt(sim, at.x - 5, at.y + 0.2);
    holdFor(sim, walker.id, cmd({ moveX: 1 }), 2);
    expect(walker.x).toBeLessThan(at.x - 2.65 - 0.29);
  });
});

describe("the gunner", () => {
  test("up in the ring, a gunner is a body a round finds over the roof; the driver inside is not", () => {
    const sim = vehicleSim({ rules: { infiniteAmmo: true } });
    const e = vehicle(sim, "humvee");
    const driver = addAt(sim, HUMVEE_AT.x, HUMVEE_AT.y - 2);
    pressUse(sim, driver);
    const gunner = addAt(sim, HUMVEE_AT.x - 1, HUMVEE_AT.y + 2);
    pressUse(sim, gunner);
    runTicks(sim, 2, (i) => new Map([[gunner.id, cmd({ slot: i === 0 ? 1 : -1 })]]));
    expect(gunner.seatIndex).toBe(1);
    // From the south, 15 m off: aimed at the gunner (chest to chest), the round clears the roof.
    const s = addAt(sim, gunner.x, HUMVEE_AT.y + 15, { team: 1 });
    arm(sim, s, "m4a4");
    const log = runTicks(sim, 2, (i) => new Map([[s.id, cmd({ aimAngle: Math.atan2(gunner.y - s.y, gunner.x - s.x), aimDist: 15, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
    expect(of(log, "hit").map((h) => h.targetId)).toEqual([gunner.id]);
    // Aimed at the driver: the hull takes it.
    const log2 = runTicks(sim, 40, (i) => new Map([[s.id, cmd({ aimAngle: Math.atan2(driver.y - s.y, driver.x - s.x), aimDist: 15, buttons: i === 20 ? BUTTON.Fire : 0 })]]));
    expect(of(log2, "hit")).toEqual([]);
    expect(of(log2, "vehicleHit").map((h) => h.entityId)).toEqual([e.id]);
  });

  test("the M2 turns all round, and holds its bearing as the hull turns under it", () => {
    const sim = vehicleSim({ rules: { infiniteAmmo: true } });
    const e = vehicle(sim, "humvee");
    const driver = addAt(sim, HUMVEE_AT.x, HUMVEE_AT.y - 2);
    pressUse(sim, driver);
    const gunner = addAt(sim, HUMVEE_AT.x - 1, HUMVEE_AT.y + 2);
    pressUse(sim, gunner);
    runTicks(sim, 2, (i) => new Map([[gunner.id, cmd({ slot: i === 0 ? 1 : -1 })]]));
    // Aim behind (west): it gets there at 2 rad/s.
    runTicks(sim, 128, () => new Map([[gunner.id, cmd({ aimAngle: Math.PI, aimDist: 30 })]]));
    expect(Math.abs(Math.abs(e.mounts[0]!.yaw) - Math.PI)).toBeLessThan(0.05);
    // The driver turns hard; the gun keeps pointing west (it traverses to hold the aim).
    runTicks(sim, 128, () => new Map([[driver.id, drive(0.5, 1)], [gunner.id, cmd({ aimAngle: Math.atan2(0, -1), aimDist: 30 })]]));
    expect(Math.abs(e.angle)).toBeGreaterThan(0.5);
    expect(Math.cos(e.mounts[0]!.yaw)).toBeLessThan(-0.95);
  });
});
