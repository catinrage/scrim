/**
 * The satchel charge and the flare (ROADMAP Phase 5; content/deployables.ts):
 * a satchel thrown sticks where it lands and waits; Alt with it in hand, or V
 * with anything in hand, sets off every one of its owner's (not a grenade in
 * flight, not another soldier's) — a big blast credited with its icon; as
 * many out as it throws (no cap). A flare thrown lit burns 40 s where it comes to rest; from dusk
 * on, the enemies standing in its light are spotted for the thrower's team
 * (not by day, not behind a wall, not its own side).
 */
import { describe, expect, test } from "bun:test";
import { AREA, type AreaEntity } from "../src/sim/areas/area";
import { BUTTON } from "../src/sim/command";
import { VEHICLES } from "../src/sim/content";
import { statusAmount } from "../src/sim/damage/status";
import { held } from "../src/sim/items/inventory";
import { PROJECTILE, type ProjectileEntity } from "../src/sim/projectiles/projectile";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { parseMap } from "../src/sim/map-parser";
import { spawnVehicle, VEHICLE } from "../src/sim/vehicles/vehicle";
import { addAt, cmd, hold, of, RANGE, RANGE_DEF, rangeSim, runTicks } from "./sim-fixtures";

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

/** The range with a wall across it at x = 19 (a doorless partition). */
const WALLED = parseMap({ ...RANGE_DEF, id: "test-walled", map: RANGE_DEF.map.map((row, y) => (y > 0 && y < 8 ? `${row.slice(0, 19)}H${row.slice(20)}` : row)) });

/** A soldier of team 0 at (x, y) with `n` of item `id` raised, ready. */
function carrier(sim: Sim, id: string, x: number, y: number, n = 1): Soldier {
  const s = addAt(sim, x, y);
  for (let i = 0; i < n; i++) sim.give(s.id, id);
  s.drawTimer = 0;
  return s;
}

/** Throw what is in hand at `dist` along `aim`: Fire pressed until the pin is out, then let go. */
function toss(sim: Sim, s: Soldier, aim: number, dist: number): void {
  runTicks(sim, ticks(0.5), (i) => new Map([[s.id, cmd({ aimAngle: aim, aimDist: dist, buttons: i < ticks(0.4) ? BUTTON.Fire : 0 })]]));
}

const satchels = (sim: Sim): readonly ProjectileEntity[] => sim.world.all(PROJECTILE).filter((p) => p.def === "satchel");
const flares = (sim: Sim): readonly AreaEntity[] => sim.world.all(AREA).filter((a) => a.def === "flare");

describe("the satchel charge", () => {
  test("thrown, it sticks where it lands (no bounce, no roll) and waits there", () => {
    const sim = rangeSim();
    const s = carrier(sim, "satchel", 5, 4.5, 2);
    toss(sim, s, 0, 6);
    hold(sim, s.id, cmd(), 2);
    const [c] = satchels(sim);
    expect(c).toBeDefined();
    expect(c!.resting).toBe(true);
    expect(Math.abs(c!.x - 11)).toBeLessThan(0.4);
    // It never goes off by itself.
    expect(of(hold(sim, s.id, cmd(), 10), "explode")).toHaveLength(0);
    expect(satchels(sim)).toHaveLength(1);
  });

  test("Alt in hand sets off all of its owner's: a big blast with its icon, walls hit hard; the detonator stays in hand", () => {
    const sim = rangeSim();
    const s = carrier(sim, "satchel", 5, 4.5, 2);
    toss(sim, s, 0, 6);
    hold(sim, s.id, cmd(), 0.8);
    toss(sim, s, -0.3, 8);
    hold(sim, s.id, cmd(), 1.5);
    const e = addAt(sim, 12, 4.5, { team: 1, primary: null });
    expect(satchels(sim)).toHaveLength(2);
    expect(held(s)).toMatchObject({ def: "satchel", count: 0 });
    const log = hold(sim, s.id, cmd({ buttons: BUTTON.Alt }), TICK_DT * 2);
    expect(of(log, "detonate")).toEqual([expect.objectContaining({ soldierId: s.id, item: "satchel", kind: "projectile", count: 2 })]);
    expect(of(log, "explode").map((x) => x.item)).toEqual(["satchel", "satchel"]);
    expect(of(log, "death")[0]).toMatchObject({ victimId: e.id, killerId: s.id, source: "satchel" });
    expect(satchels(sim)).toHaveLength(0);
  });

  test("with 0 charges left (finite ammo), Fire cannot throw or wall-mount extra satchels, while Alt still detonates", () => {
    const sim = rangeSim({ map: WALLED });
    const s = carrier(sim, "satchel", 18.2, 4.5, 1);
    // Stick the 1 carried charge onto the wall at x = 19.
    hold(sim, s.id, cmd({ aimAngle: 0, aimDist: 1, buttons: BUTTON.Fire }), TICK_DT * 2);
    hold(sim, s.id, cmd({ aimAngle: 0, aimDist: 1 }), 1.0);
    expect(held(s)).toMatchObject({ def: "satchel", count: 0 });
    expect(satchels(sim)).toHaveLength(1);
    // Try sticking again and throwing into open space at count === 0: neither may spawn another charge.
    hold(sim, s.id, cmd({ aimAngle: 0, aimDist: 1, buttons: BUTTON.Fire }), TICK_DT * 2);
    hold(sim, s.id, cmd({ aimAngle: 0, aimDist: 1 }), 0.8);
    toss(sim, s, Math.PI, 6);
    hold(sim, s.id, cmd(), 0.8);
    expect(satchels(sim)).toHaveLength(1);
    expect(held(s)).toMatchObject({ def: "satchel", count: 0 });
    // Detonator still works at count === 0.
    const log = hold(sim, s.id, cmd({ buttons: BUTTON.Alt }), TICK_DT * 2);
    expect(of(log, "detonate")).toEqual([expect.objectContaining({ soldierId: s.id, item: "satchel", count: 1 })]);
    expect(satchels(sim)).toHaveLength(0);
  });

  test("V sets them off whatever is in hand; a grenade of its own in flight and another soldier's satchel wait", () => {
    const sim = rangeSim({ rules: { infiniteAmmo: true } });
    const s = carrier(sim, "satchel", 5, 4.5);
    const other = carrier(sim, "satchel", 5, 2.5);
    toss(sim, other, 0, 5);
    toss(sim, s, 0, 6);
    hold(sim, s.id, cmd(), 1.5);
    // The rifle up again (key 1), an HE thrown and still in flight.
    hold(sim, s.id, cmd({ slot: 3 }), 0.6);
    runTicks(sim, ticks(0.35), (i) => new Map([[s.id, cmd({ aimAngle: Math.PI / 2, aimDist: 3, buttons: i < ticks(0.3) ? BUTTON.Fire : 0 })]]));
    hold(sim, s.id, cmd({ slot: 0 }), 0.1);
    expect(held(s)!.def).not.toBe("satchel");
    const log = hold(sim, s.id, cmd({ buttons: BUTTON.Gadget }), TICK_DT);
    expect(of(log, "detonate")).toEqual([expect.objectContaining({ soldierId: s.id, count: 1 })]);
    expect(of(log, "explode").map((x) => x.item)).toEqual(["satchel"]);
    expect(satchels(sim).map((c) => c.owner)).toEqual([other.id]);
  });

  test("no cap (the playtest): with infinite ammo, seven thrown are seven waiting, and Alt sets off all seven", () => {
    const sim = rangeSim({ rules: { infiniteAmmo: true } });
    const s = carrier(sim, "satchel", 5, 4.5);
    const ids: number[] = [];
    for (const d of [2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5]) {
      toss(sim, s, 0, d);
      ids.push(sim.world.all(PROJECTILE).at(-1)!.id);
      hold(sim, s.id, cmd(), 0.9);
    }
    expect(satchels(sim).map((c) => c.id)).toEqual(ids);
    const log = hold(sim, s.id, cmd({ buttons: BUTTON.Alt }), TICK_DT * 2);
    expect(of(log, "detonate")).toEqual([expect.objectContaining({ soldierId: s.id, count: 7 })]);
  });

  test("Fire close to and facing a wall sticks it flush on the wall facing outward; Alt always detonates even next to a wall", () => {
    const sim = rangeSim({ map: WALLED });
    const s = carrier(sim, "satchel", 18.2, 4.5, 3);
    // Wall is at x = 19 (west face at x = 19.0, outward normal (-1, 0)): soldier at x = 18.2 is 0.8 m away facing east (0).
    const first = hold(sim, s.id, cmd({ aimAngle: 0, buttons: BUTTON.Fire }), TICK_DT * 2);
    expect(of(first, "deploy")).toEqual([expect.objectContaining({ soldierId: s.id, item: "satchel", kind: "projectile" })]);
    expect(of(first, "throw")).toHaveLength(0);
    expect(held(s)!.count).toBe(2);
    const [c] = satchels(sim);
    expect(c).toBeDefined();
    expect(c!.resting).toBe(true);
    expect(c!.wallMount).toBe(true);
    // Outward normal of x = 19 west face is (-1, 0) -> angle = ±π (facing the player).
    expect(Math.cos(c!.angle)).toBeCloseTo(-1, 3);
    expect(c!.x).toBeGreaterThan(18.7);
    expect(c!.x).toBeLessThanOrEqual(19.0);
    // Facing AWAY from the wall (west, π) into open space throws normally instead of sticking behind you.
    hold(sim, s.id, cmd({ aimAngle: Math.PI }), 0.75);
    toss(sim, s, Math.PI, 6);
    expect(satchels(sim)).toHaveLength(2);
    // Right-click (Alt) ALWAYS detonates even while standing right against a wall with charges still left.
    hold(sim, s.id, cmd({ aimAngle: 0 }), 0.75);
    const boom = hold(sim, s.id, cmd({ aimAngle: 0, buttons: BUTTON.Alt }), TICK_DT * 2);
    expect(of(boom, "detonate")).toEqual([expect.objectContaining({ soldierId: s.id, count: 2 })]);
    expect(satchels(sim)).toHaveLength(0);
  });

  test("Fire close to and facing a vehicle sticks onto its flank (wallMount) so it rides and rotates with the vehicle", () => {
    const sim = rangeSim();
    const car = spawnVehicle(sim, VEHICLES.get("pickup"), 10, 4.5, 0);
    expect(car).not.toBeNull();
    // Stand right beside the pickup's south flank (half-width ~1.0 m, so y = 6.0 is ~0.5 m off the door) facing north (-π/2).
    const s = carrier(sim, "satchel", 10, 6.0, 2);
    const placed = hold(sim, s.id, cmd({ aimAngle: -Math.PI / 2, buttons: BUTTON.Fire }), TICK_DT * 2);
    expect(of(placed, "deploy")).toHaveLength(1);
    expect(of(placed, "throw")).toHaveLength(0);
    expect(held(s)!.count).toBe(1);
    const [c] = satchels(sim);
    expect(c!.wallMount).toBe(true);
    expect(c!.attachment?.target).toBe(car!.id);
    // South flank outward normal is (0, +1) -> sin(angle) = +1.
    expect(Math.sin(c!.angle)).toBeCloseTo(1, 3);
    // Move and rotate the vehicle: the stuck satchel moves and rotates its outward face with it.
    const startX = c!.x;
    car!.x += 2;
    car!.angle += Math.PI / 2;
    runTicks(sim, 2);
    expect(c!.x).toBeGreaterThan(startX);
    expect(Math.cos(c!.angle)).toBeCloseTo(-1, 3);
    // Right-click (Alt) immediately detonates even with a charge still in hand next to the vehicle.
    hold(sim, s.id, cmd(), 0.75);
    const det = hold(sim, s.id, cmd({ buttons: BUTTON.Alt }), TICK_DT * 2);
    expect(of(det, "detonate")).toEqual([expect.objectContaining({ soldierId: s.id, count: 1 })]);
    expect(sim.world.all(VEHICLE).length).toBeLessThanOrEqual(1);
  });
});

describe("the flare", () => {
  test("thrown lit, it burns where it comes to rest for 40 s", () => {
    const sim = rangeSim();
    const s = carrier(sim, "flare", 5, 4.5);
    const log = runTicks(sim, ticks(0.5), (i) => new Map([[s.id, cmd({ aimAngle: 0, aimDist: 8, buttons: i < ticks(0.4) ? BUTTON.Fire : 0 })]]));
    expect(of(log, "throw")[0]).toMatchObject({ kind: "flare" });
    const lit = hold(sim, s.id, cmd(), 3);
    const [f] = flares(sim);
    expect(of(lit, "area")[0]).toMatchObject({ def: "flare", item: "flare", owner: s.id, duration: 40 });
    expect(Math.abs(f!.x - 13)).toBeLessThan(1);
    const out = hold(sim, s.id, cmd(), 40);
    expect(of(out, "areaEnd")).toEqual([expect.objectContaining({ def: "flare", reason: "expired" })]);
  });

  test("at night the enemies in its light are spotted for the thrower's team; not by day, not behind a wall, not its own", () => {
    const run = (darkness: number, enemyAt: readonly [number, number], map = RANGE): { spotted: number; friend: number } => {
      const sim = rangeSim({ map, rules: { dark: darkness } });
      const s = carrier(sim, "flare", 5, 4.5);
      const e = addAt(sim, enemyAt[0], enemyAt[1], { team: 1, primary: null });
      const friend = addAt(sim, 16, 4.5, { team: 0, primary: null });
      toss(sim, s, 0, 8);
      hold(sim, s.id, cmd(), 3);
      return { spotted: statusAmount(e, "spotted"), friend: statusAmount(friend, "spotted") };
    };
    const night = run(1, [18, 4.5]);
    expect(night.spotted).toBe(1);
    expect(night.friend).toBe(0);
    expect(run(0, [18, 4.5]).spotted).toBe(0);
    // Out of its reach; behind a wall.
    expect(run(1, [30, 4.5]).spotted).toBe(0);
    expect(run(1, [20.5, 4.5], WALLED).spotted).toBe(0);
  });

  test("spotted enemies show for the thrower's team (team sight): a sighting while it burns", () => {
    const sim = rangeSim({ rules: { dark: 1 } });
    const s = carrier(sim, "flare", 1.5, 4.5);
    // 15 m off: past the edge of the thrower's screen (team sight's), 5 m from where the flare lands.
    const e = addAt(sim, 16.5, 4.5, { team: 1, primary: null });
    runTicks(sim, 2);
    expect(sim.state.sightings.some((r) => r.team === 0 && r.id === e.id && r.seen)).toBe(false);
    toss(sim, s, 0, 10);
    const log = hold(sim, s.id, cmd(), 3);
    expect(statusAmount(e, "spotted")).toBe(1);
    expect(of(log, "sighting").some((x) => x.team === 0 && x.soldierId === e.id && x.seen)).toBe(true);
  });
});
