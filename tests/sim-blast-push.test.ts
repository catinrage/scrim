/**
 * Explosions move loose things (user feedback: "explosions should have
 * effect on weapons on the ground or like bodies"). An HE blast gives every
 * weapon lying on the floor and every grenade in the world a radial shove
 * with a bit of lift, falling off with distance and blocked by walls (the
 * blast's own 3D line, clearLine); they fly, tumble, bounce and settle with
 * their usual physics. `push` announces each; `blastPush` is the pure rule
 * the client uses for corpses and particles. Living soldiers get no
 * knockback.
 */
import { describe, expect, test } from "bun:test";
import { blastPush, PUSH, pushVelocity } from "../src/sim/blast-push";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import { fullItem, type DroppedWeapon, type Grenade } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { addAt, of, runTicks, type Logged } from "./sim-fixtures";
import { insideSolid } from "./sim-yards";

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

/**
 * 30 × 12 sand yard: a one-tile tall wall at x = 15 (y 1–10) and a crate
 * block (x 6–7, y 8–9, 0.95 m).
 */
const YARD = parseMap({
  id: "test-push",
  name: "Push yard",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    "H..............H...........A.H",
    "H..............H.............H",
    "H..............H.............H",
    "H..............H.............H",
    "H..............H.............H",
    "H..............H.............H",
    "H..............H.............H",
    "H.....xx.......H.............H",
    "H.....xx.......H.............H",
    "H..............H...........B.H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
});
const YARD_MAP = new GameMap(YARD);

const yardSim = (seed = 1): Sim => new Sim(YARD, { seed, rules: { infiniteAmmo: false } });

function dropAt(sim: Sim, x: number, y: number): DroppedWeapon {
  const d: DroppedWeapon = { id: sim.state.nextId++, item: fullItem("carbine"), x, y, z: 0, vx: 0, vy: 0, vz: 0, rot: 0, spin: 0, age: 5, fromRack: false };
  sim.state.drops.push(d);
  return d;
}

function grenadeAt(sim: Sim, kind: Grenade["kind"], x: number, y: number, fuse: number, resting = true): Grenade {
  const g: Grenade = { id: sim.state.nextId++, kind, ownerId: -1, team: 0, x, y, z: 0, vx: 0, vy: 0, vz: 0, fuse, spin: 0, spinRate: 0, resting, bounces: 0 };
  sim.state.grenades.push(g);
  return g;
}

/** An HE that goes off at (x, y) on the next tick. */
const heAt = (sim: Sim, x: number, y: number): Grenade => grenadeAt(sim, "he", x, y, TICK_DT / 2);

describe("the push rule (blastPush)", () => {
  test("points away from the blast, fades to nothing at PUSH.radius, and lifts", () => {
    const near = blastPush(YARD_MAP, 4.5, 4.5, 0, 5.5, 4.5, 0)!;
    const far = blastPush(YARD_MAP, 4.5, 4.5, 0, 8.5, 4.5, 0)!;
    expect(near.dx).toBeCloseTo(1, 9);
    expect(near.dy).toBeCloseTo(0, 9);
    expect(near.strength).toBeGreaterThan(far.strength);
    expect(far.strength).toBeGreaterThan(0);
    expect(blastPush(YARD_MAP, 4.5, 4.5, 0, 4.5 + PUSH.radius + 0.01, 4.5, 0)).toBeNull();
    const v = pushVelocity(near, 10);
    expect(v.vx).toBeCloseTo(10 * near.strength, 9);
    expect(v.vy).toBeCloseTo(0, 9);
    expect(v.vz).toBeCloseTo(10 * near.strength * PUSH.lift, 9);
  });

  test("walls stop it; a crate shields a floor blast behind it; directly on top, it still pushes somewhere", () => {
    expect(blastPush(YARD_MAP, 13.5, 4.5, 0, 16.5, 4.5, 0)).toBeNull();
    expect(blastPush(YARD_MAP, 4.5, 8.5, 0, 8.5, 8.5, 0)).toBeNull();
    const on = blastPush(YARD_MAP, 4.5, 4.5, 0, 4.5, 4.5, 0)!;
    expect(on.strength).toBeCloseTo(1, 6);
    expect(Math.hypot(on.dx, on.dy)).toBeCloseTo(1, 9);
  });
});

describe("an HE blast shoves loose weapons", () => {
  test("away from the blast, harder the nearer they lie, with a push event each; they tumble and settle", () => {
    const sim = yardSim();
    const near = dropAt(sim, 5.5, 4.5);
    const far = dropAt(sim, 4.5, 8.0 - 1.5);
    const out = dropAt(sim, 4.5 + PUSH.radius + 1, 2.5);
    heAt(sim, 4.5, 4.5);
    const log = runTicks(sim, 1);
    const pushes = of(log, "push");
    expect(pushes.map((p) => p.targetId).sort()).toEqual([near.id, far.id].sort());
    const pn = pushes.find((p) => p.targetId === near.id)!;
    const pf = pushes.find((p) => p.targetId === far.id)!;
    expect(pn).toMatchObject({ targetKind: "drop", x: 5.5, y: 4.5 });
    expect(pn.vx).toBeGreaterThan(0);
    expect(Math.abs(pn.vy)).toBeLessThan(1e-9);
    expect(pn.vz).toBeGreaterThan(0);
    expect(pf.vy).toBeGreaterThan(0);
    expect(Math.hypot(pn.vx, pn.vy)).toBeGreaterThan(Math.hypot(pf.vx, pf.vy));
    expect(near.spin).not.toBe(0);
    expect(out.vx + out.vy + out.vz).toBe(0);
    runTicks(sim, ticks(4));
    for (const d of [near, far]) {
      expect(d.z).toBe(0);
      expect([d.vx, d.vy, d.vz, d.spin]).toEqual([0, 0, 0, 0]);
    }
    expect(near.x).toBeGreaterThan(7);
    expect(far.y).toBeGreaterThan(7);
  });

  test("the wall between stops the blast; weapons on the rack stay put", () => {
    const sim = yardSim();
    const behind = dropAt(sim, 16.5, 4.5);
    const racked = dropAt(sim, 12.5, 5.5);
    racked.fromRack = true;
    racked.z = 0.9;
    heAt(sim, 13.5, 4.5);
    const log = runTicks(sim, ticks(1));
    expect(of(log, "push").map((p) => p.targetId)).toEqual([]);
    expect([behind.x, behind.y, behind.z]).toEqual([16.5, 4.5, 0]);
    expect([racked.x, racked.y, racked.z]).toEqual([12.5, 5.5, 0.9]);
  });

  test("never through a wall: weapons blown hard against it stay on the blast's side", () => {
    for (let i = 0; i < 40; i++) {
      const sim = yardSim(i);
      const y = 1.5 + (i % 9);
      const d = dropAt(sim, 14.8, y + (i % 3) * 0.1);
      heAt(sim, 14.2, y);
      runTicks(sim, ticks(3));
      expect(d.x).toBeLessThan(15);
      expect(Number.isFinite(d.x + d.y + d.z)).toBe(true);
    }
  });

  test("living soldiers get no knockback", () => {
    const sim = yardSim();
    const s = addAt(sim, 6.5, 4.5, { team: 1 });
    heAt(sim, 4.5, 4.5);
    const log = runTicks(sim, 1);
    expect(of(log, "hit").some((h) => h.targetId === s.id)).toBe(true);
    expect([s.vx, s.vy]).toEqual([0, 0]);
    expect(of(log, "push")).toHaveLength(0);
  });
});

describe("an HE blast shoves grenades", () => {
  test("a resting grenade flies off, bounces and comes to rest again; one rolling gets the shove on top", () => {
    const sim = yardSim();
    const resting = grenadeAt(sim, "flash", 6, 4.5, 10);
    const rolling = grenadeAt(sim, "flash", 4.5, 6, 10, false);
    rolling.vx = 1;
    heAt(sim, 4.5, 4.5);
    const log = runTicks(sim, 1);
    const pushes = of(log, "push");
    expect(pushes.map((p) => p.targetKind)).toEqual(["grenade", "grenade"]);
    expect(resting.resting).toBe(false);
    expect(resting.vx).toBeGreaterThan(0);
    expect(rolling.vy).toBeGreaterThan(0);
    expect(rolling.vx).toBeGreaterThan(0.5);
    const after: Logged[] = runTicks(sim, ticks(4));
    expect(of(after, "bounce").some((b) => b.grenadeId === resting.id)).toBe(true);
    expect(resting.resting).toBe(true);
    expect(rolling.resting).toBe(true);
    expect(resting.x).toBeGreaterThan(7);
    for (const g of [resting, rolling]) expect(insideSolid(YARD_MAP, g)).toBe(false);
  });

  test("an HE blown by another HE still goes off on its own fuse, where it was blown to", () => {
    const sim = yardSim();
    const second = grenadeAt(sim, "he", 6.5, 4.5, 0.5);
    heAt(sim, 4.5, 4.5);
    const log = runTicks(sim, ticks(1));
    const booms = of(log, "explode");
    expect(booms.map((b) => b.grenadeId)).toContain(second.id);
    expect(booms.find((b) => b.grenadeId === second.id)!.x).toBeGreaterThan(6.6);
  });

  test("never through a wall, however hard: 60 grenades blown at it all stay on the blast's side", () => {
    for (let i = 0; i < 60; i++) {
      const sim = yardSim(i);
      const y = 1.3 + (i % 10) * 0.9;
      const g = grenadeAt(sim, "flash", 14.9 - (i % 4) * 0.05, y, 30);
      heAt(sim, 14.3, y + ((i % 5) - 2) * 0.1);
      runTicks(sim, ticks(3));
      expect(g.x).toBeLessThan(15);
      expect(insideSolid(YARD_MAP, g)).toBe(false);
    }
  });
});

describe("determinism", () => {
  test("the same blasts twice: equal hashes and event logs", () => {
    const run = () => {
      const sim = yardSim(3);
      for (let i = 0; i < 8; i++) dropAt(sim, 3 + i, 3 + (i % 3));
      grenadeAt(sim, "flash", 5, 5, 10);
      heAt(sim, 6.5, 4.5);
      const log = runTicks(sim, ticks(3));
      return { hash: sim.stateHash(), log: JSON.stringify(log) };
    };
    expect(run()).toEqual(run());
  });
});
