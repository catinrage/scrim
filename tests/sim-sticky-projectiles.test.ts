import { expect, test } from "bun:test";
import { spawnProjectile, type ProjectileEntity } from "../src/sim/projectiles/projectile";
import { addAt, rangeSim, runTicks } from "./sim-fixtures";
import { vehicle, vehicleSim, PICKUP_AT } from "./vehicle-fixtures";
import type { Sim } from "../src/sim/sim";
const charge = (sim: Sim, x: number, y: number, z: number, vx = 0, vy = 0, vz = 0): ProjectileEntity => spawnProjectile(sim, { def: "satchel", item: "satchel", owner: -1, team: 0, x, y, z, vx, vy, vz });

test("a satchel sticks on its first wall contact instead of sliding down", () => {
  const sim = rangeSim();
  const p = charge(sim, 3, 4, 1.4, -10);
  runTicks(sim, 20);
  expect(p.resting).toBe(true);
  expect(p.wallMount).toBe(true);
  expect(Math.cos(p.angle)).toBeCloseTo(1, 3);
  expect(p.z).toBeGreaterThan(0.8);
  const at = [p.x, p.y, p.z];
  runTicks(sim, 100);
  expect([p.x, p.y, p.z]).toEqual(at);
});

test("a satchel sticks to the floor without sliding", () => {
  const sim = rangeSim();
  const p = charge(sim, 10, 4, 0.1, 9, 0, -2);
  runTicks(sim, 5);
  expect(p.resting).toBe(true);
  expect(p.wallMount).toBeUndefined();
  const at = [p.x, p.y, p.z];
  runTicks(sim, 30);
  expect([p.x, p.y, p.z]).toEqual(at);
});

test("a body carries an attached satchel, and respawning leaves it behind", () => {
  const sim = rangeSim();
  const s = addAt(sim, 14, 4, { team: 1 });
  const p = charge(sim, 11, 4, 1, 12);
  runTicks(sim, 20);
  expect(p.resting).toBe(true);
  const offset = p.x - s.x;
  sim.dispatch({ type: "teleport", id: s.id, x: 19, y: 4 });
  runTicks(sim, 1);
  expect(p.x - s.x).toBeCloseTo(offset, 4);
  expect(p.z).toBeGreaterThan(0.3);
  s.deaths++;
  sim.dispatch({ type: "teleport", id: s.id, x: 24, y: 4 });
  runTicks(sim, 1);
  expect(p.x).toBeLessThan(21);
});

test("a vehicle carries and rotates the satchel attached to its roof", () => {
  const sim = vehicleSim();
  const e = vehicle(sim, "pickup");
  const p = charge(sim, PICKUP_AT.x + 0.4, PICKUP_AT.y + 0.2, 3, 0, 0, -3);
  runTicks(sim, 40);
  expect(p.resting).toBe(true);
  const dx = p.x - e.x, dy = p.y - e.y, z = p.z;
  e.x += 4; e.angle += Math.PI / 2;
  runTicks(sim, 1);
  expect(p.x).toBeCloseTo(e.x - dy, 3);
  expect(p.y).toBeCloseTo(e.y + dx, 3);
  expect(p.z).toBe(z);
  sim.world.remove(e, "test");
  runTicks(sim, 40);
  expect(p.z).toBeLessThan(z);
});

test("a satchel adheres to an existing corpse and stays with its remains after the player returns", () => {
  const sim = rangeSim(); const s = addAt(sim, 15, 4);
  sim.dispatch({ type: "suicide", id: s.id });
  const p = charge(sim, 15.2, 4, 2, 0, 0, -2);
  runTicks(sim, 35);
  expect(p.resting).toBe(true); expect(p.attachment?.corpse).toBe(true);
  const at = [p.x, p.y, p.z];
  s.alive = true; s.hp = 100;
  sim.dispatch({ type: "teleport", id: s.id, x: 25, y: 4 });
  runTicks(sim, 1);
  expect([p.x, p.y, p.z]).toEqual(at);
});
