/**
 * Grenades and hulls (defect A4; sim/projectiles/hull-posts.ts, motion-bounce.ts): a vehicle's hull — a body with a
 * finite top — is ground and an obstacle to whatever bounces. A grenade lands on its roof and rests there or rolls off
 * it; one thrown at its side bounces off; none falls through the roof or passes through the hull. What lies on a roof
 * lies there only while the hull is under it.
 */
import { describe, expect, test } from "bun:test";
import { PICKUP } from "../src/sim/content/vehicles";
import { PROJECTILE, spawnProjectile, type ProjectileEntity, type ProjectileLaunch } from "../src/sim/projectiles/projectile";
import type { Sim } from "../src/sim/sim";
import type { VehicleEntity } from "../src/sim/vehicles/types";
import { kindOf } from "../src/sim/world/kinds";
import { topAlong } from "../src/sim/world/steps";
import { addAt, of, runTicks, type Logged } from "./sim-fixtures";
import { drive, holdFor, PICKUP_AT, pressUse, vehicle, vehicleSim } from "./vehicle-fixtures";

const ROOF = PICKUP.hull.height;
const HL = PICKUP.hull.length / 2;
const HW = PICKUP.hull.width / 2;

/** The yard with its pickup parked at PICKUP_AT facing east (its hull: x ± 2.65, y ± 1), and a bystander far off. */
function yard(bystander = true): { sim: Sim; e: VehicleEntity } {
  const sim = vehicleSim();
  if (bystander) addAt(sim, 40, 36, { team: 0 });
  return { sim, e: vehicle(sim, "pickup") };
}

/** A projectile of `def` let go at `at` (nobody's). */
const launch = (sim: Sim, def: string, at: Pick<ProjectileLaunch, "x" | "y" | "z"> & Partial<Pick<ProjectileLaunch, "vx" | "vy" | "vz">>): ProjectileEntity =>
  spawnProjectile(sim, { def, item: def, owner: -1, team: 0, vx: 0, vy: 0, vz: 0, ...at });

/**
 * Inside the hull's box, below its top there (its roof; its low bonnet's and bed's: sim/world/steps.ts): where nothing
 * that bounces may ever be (m of margin for the hull's rounded ends).
 */
function inHull(p: Readonly<ProjectileEntity>, e: Readonly<VehicleEntity>): boolean {
  const c = Math.cos(e.angle);
  const s = Math.sin(e.angle);
  const u = (p.x - e.x) * c + (p.y - e.y) * s;
  const v = -(p.x - e.x) * s + (p.y - e.y) * c;
  return Math.abs(u) < HL - HW && Math.abs(v) < HW - 0.25 && p.z < topAlong(kindOf(e).body!(e)!, u) - 1e-6;
}

/** Run `seconds`, checking every tick that `p` is never inside the hull; the log. */
function fly(sim: Sim, p: ProjectileEntity, e: VehicleEntity, seconds: number): Logged[] {
  const log: Logged[] = [];
  for (let i = 0; i < seconds * 64 && !p.dead; i++) {
    log.push(...runTicks(sim, 1));
    expect([i, inHull(p, e)]).toEqual([i, false]);
  }
  return log;
}

describe("a grenade and a hull's roof", () => {
  test("dropped over the roof it lands on it — metal, at the hull's height — and comes to rest there, not under it", () => {
    const { sim, e } = yard();
    const p = launch(sim, "satchel", { x: PICKUP_AT.x + 0.4, y: PICKUP_AT.y + 0.2, z: 4 });
    const log = fly(sim, p, e, 4);
    const [first] = of(log, "bounce");
    expect(first).toMatchObject({ grenadeId: p.id, z: ROOF, nx: 0, ny: 0, nz: 1, surface: "metal" });
    expect(p.resting).toBe(true);
    expect(p.z).toBe(ROOF);
    expect(of(log, "rest")).toEqual([expect.objectContaining({ grenadeId: p.id, z: ROOF })]);
  });

  test("with nobody alive on the map it lands on the roof all the same", () => {
    const { sim, e } = yard(false);
    const p = launch(sim, "satchel", { x: PICKUP_AT.x, y: PICKUP_AT.y, z: 4 });
    fly(sim, p, e, 4);
    expect([p.resting, p.z]).toEqual([true, ROOF]);
  });

  test("rolling across the roof it rolls off the edge and falls to the ground beside the hull, never through it", () => {
    const { sim, e } = yard();
    const p = launch(sim, "he", { x: PICKUP_AT.x, y: PICKUP_AT.y, z: ROOF, vy: 4 });
    p.fuse = -1;
    const log = fly(sim, p, e, 4);
    expect(p.resting).toBe(true);
    expect(p.z).toBe(0);
    expect(p.y).toBeGreaterThan(PICKUP_AT.y + HW);
    // It came down on the sand south of the hull.
    expect(of(log, "bounce").some((b) => b.z === 0 && b.surface === "sand" && b.y > PICKUP_AT.y + HW)).toBe(true);
  });

  test("lobbed up onto the roof (a throw that peaks over it) it lands on the roof", () => {
    const { sim, e } = yard();
    const p = launch(sim, "satchel", { x: PICKUP_AT.x, y: PICKUP_AT.y + 2.7, z: 1.2, vy: -3.2, vz: 4.5 });
    const log = fly(sim, p, e, 4);
    expect(of(log, "bounce")[0]).toMatchObject({ z: ROOF, nz: 1, surface: "metal" });
  });
});

describe("a grenade and a hull's side", () => {
  for (const bystander of [true, false]) {
    test(`thrown at its flank it bounces back off the metal${bystander ? "" : " (with nobody alive on the map too)"}`, () => {
      const { sim, e } = yard(bystander);
      const p = launch(sim, "he", { x: PICKUP_AT.x, y: PICKUP_AT.y + 4, z: 1.2, vy: -8, vz: 2 });
      p.fuse = -1;
      const log = fly(sim, p, e, 4);
      const [first] = of(log, "bounce");
      expect(first).toMatchObject({ surface: "metal", nz: 0 });
      expect(first!.ny).toBeGreaterThan(0.8);
      // Back on its own side of the hull.
      expect(p.resting).toBe(true);
      expect(p.y).toBeGreaterThan(PICKUP_AT.y + HW);
    });
  }

  test("at any angle and speed, from any side, it never ends up inside the hull", () => {
    const { sim, e } = yard();
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const speed = 4 + (i % 7) * 2;
      const p = launch(sim, "he", { x: PICKUP_AT.x + Math.cos(a) * 5, y: PICKUP_AT.y + Math.sin(a) * 5, z: 0.4 + (i % 5) * 0.4, vx: -Math.cos(a) * speed, vy: -Math.sin(a) * speed, vz: (i % 3) * 2 });
      p.fuse = -1;
      fly(sim, p, e, 3);
      sim.world.remove(p, "removed");
    }
  });
});

describe("what lies on a hull's roof lies there while the hull is under it", () => {
  test("a satchel at rest on the roof falls to the ground when the pickup drives off, and comes to rest there", () => {
    const { sim, e } = yard(false);
    const p = launch(sim, "satchel", { x: PICKUP_AT.x, y: PICKUP_AT.y, z: ROOF + 0.3 });
    runTicks(sim, 64 * 2);
    expect([p.resting, p.z]).toEqual([true, ROOF]);
    const at = { x: p.x, y: p.y };
    const driver = addAt(sim, PICKUP_AT.x, PICKUP_AT.y - 1.8);
    pressUse(sim, driver);
    expect(driver.seat).toBe(e.id);
    // It stays put while the hull stands under it.
    runTicks(sim, 32);
    expect([p.resting, p.z]).toEqual([true, ROOF]);
    holdFor(sim, driver.id, drive(1), 4);
    expect(e.x - HL).toBeGreaterThan(at.x + 1);
    expect(sim.world.all(PROJECTILE)).toContain(p);
    expect([p.resting, p.z]).toEqual([true, 0]);
    expect(Math.hypot(p.x - at.x, p.y - at.y)).toBeLessThan(1.5);
  });
});
