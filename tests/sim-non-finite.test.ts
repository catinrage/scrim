/**
 * Values that are not numbers are refused (defect A10): NaN and ±Infinity never reach hit points — a NaN blow would
 * leave a soldier with NaN hp, which no blow ever brings to 0 —, a vehicle is not put down at a place that is none, and
 * the tile loops of the collision and spawn code end whatever they are given (Infinity made them run for ever).
 *
 * A loop that never ends cannot fail a test: it hangs the suite. So the calls that used to hang are first made apart,
 * in a process of their own under a time limit (tests/non-finite-calls.ts); the tests that make them here are skipped
 * if that one did not come back.
 */
import { describe, expect, test } from "bun:test";
import { moveCircle, resolveTiles } from "../src/sim/collision";
import { HUMVEE } from "../src/sim/content/vehicles";
import { applyDamage } from "../src/sim/damage/damage";
import { heal } from "../src/sim/damage/heal";
import { DUMMY } from "../src/sim/dummies";
import { GameMap } from "../src/sim/game-map";
import { roomFor } from "../src/sim/respawn";
import { VEHICLE } from "../src/sim/vehicles/vehicle";
import { roomAt } from "../src/sim/world/blockers";
import { blow } from "./damage-fixtures";
import { NOT_NUMBERS, NOWHERE } from "./non-finite-calls";
import { addAt, cmd, DUMMY_RANGE, of, RANGE, rangeSim, runTicks } from "./sim-fixtures";
import { vehicle, vehicleSim } from "./vehicle-fixtures";

/** The calls that used to never end, made apart: `bun tests/non-finite-calls.ts`, given 30 s (it takes a fraction of one). */
const APART = Bun.spawnSync([process.execPath, `${import.meta.dir}/non-finite-calls.ts`], { stdout: "pipe", stderr: "pipe", timeout: 30_000 });
const ENDED = APART.exitCode === 0;

test("the collision and spawn loops end on values that are not numbers (each call made apart, under a time limit)", () => {
  expect({ exit: APART.exitCode, stderr: APART.stderr.toString() }).toEqual({ exit: 0, stderr: "" });
});

describe("damage that is not a number", () => {
  test("a NaN or infinite blow is no blow: no hit points, no armour, no event — and the soldier can still be killed", () => {
    for (const damage of NOT_NUMBERS) {
      const sim = rangeSim({ rules: { armour: true } });
      const s = addAt(sim, 5.5, 3.5);
      const before = [s.hp, s.armour];
      runTicks(sim, 1);
      expect(applyDamage(sim, s.id, blow({ damage }))).toBe(0);
      expect([s.hp, s.armour, s.alive, s.lastHit]).toEqual([...before, true, null]);
      expect(sim.log.filter((e) => e.type === "hit")).toEqual([]);
      // Not unkillable: the next real blow lands.
      expect(applyDamage(sim, s.id, blow({ damage: 500, penetration: 1 }))).toBeGreaterThan(0);
      expect([s.hp, s.alive]).toEqual([0, false]);
    }
  });

  test("a blow a hook turned into NaN is refused; so is one whose penetration or armour piercing is not a number", () => {
    const sim = rangeSim({ rules: { armour: true } });
    const s = addAt(sim, 5.5, 3.5);
    const remove = sim.hooks.damage.add((_ctx, _id, info) => ({ ...info, damage: info.damage * Number("nonsense") }));
    expect(applyDamage(sim, s.id, blow({ damage: 30 }))).toBe(0);
    remove();
    expect(applyDamage(sim, s.id, blow({ damage: 30, armourPierce: NaN }))).toBe(0);
    expect(applyDamage(sim, s.id, blow({ damage: 30, penetration: NaN }))).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(s.hp) && Number.isFinite(s.armour)).toBe(true);
    expect(s.hp).toBeGreaterThan(0);
  });

  test("an entity's hit points are safe too: a dummy and a hull take nothing from a NaN blow, nor from a NaN penetration", () => {
    const sim = rangeSim({ map: DUMMY_RANGE });
    const d = sim.world.all(DUMMY)[0]!;
    const hp = d.hp;
    for (const damage of NOT_NUMBERS) expect(applyDamage(sim, d.id, blow({ damage }))).toBe(0);
    expect(d.hp).toBe(hp);
    const yard = vehicleSim();
    const e = vehicle(yard, "humvee");
    for (const damage of NOT_NUMBERS) expect(applyDamage(yard, e.id, blow({ damage, x: e.x, y: e.y + 2, angle: -Math.PI / 2 }))).toBe(0);
    expect(applyDamage(yard, e.id, blow({ damage: 40, penetration: NaN, x: e.x, y: e.y + 2, angle: -Math.PI / 2 }))).toBe(0);
    expect(e.hp).toBe(HUMVEE.hp);
  });

  test("healing that is not a number heals nothing", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 3.5);
    applyDamage(sim, s.id, blow({ damage: 40 }));
    const hp = s.hp;
    runTicks(sim, 1);
    for (const amount of NOT_NUMBERS) expect(heal(sim, s.id, amount, "test")).toBe(0);
    expect(s.hp).toBe(hp);
    // A hook that returns no number cancels the heal.
    const remove = sim.hooks.heal.add(() => Infinity);
    expect(heal(sim, s.id, 10, "test")).toBe(0);
    remove();
    expect(of(runTicks(sim, 1), "heal")).toEqual([]);
    expect(heal(sim, s.id, 10, "test")).toBe(10);
    expect(s.hp).toBe(hp + 10);
  });
});

describe.skipIf(!ENDED)("a vehicle put down nowhere", () => {
  test("spawnVehicle refuses a spot or a heading that is not a number, roomy or not: nothing is spawned", () => {
    const sim = vehicleSim({ parked: false });
    for (const bad of NOT_NUMBERS) {
      for (const roomy of [false, true]) {
        expect(sim.spawnVehicle("pickup", bad, 20, 0, roomy)).toBeNull();
        expect(sim.spawnVehicle("pickup", 20, bad, 0, roomy)).toBeNull();
        expect(sim.spawnVehicle("pickup", 20, 20, bad, roomy)).toBeNull();
      }
    }
    expect(sim.world.all(VEHICLE)).toEqual([]);
    // A real spot still works.
    expect(sim.spawnVehicle("pickup", 20, 20, 0, true)).not.toBeNull();
  });
});

describe.skipIf(!ENDED)("the tile loops end, whatever they are given", () => {
  const map = new GameMap(RANGE);

  test("resolveTiles: a circle that is nowhere, or of no size a body has, is left where it is", () => {
    for (const bad of NOWHERE) {
      expect(resolveTiles(map, bad, 3.5, 0.3)).toEqual({ x: bad, y: 3.5, hit: false });
      expect(resolveTiles(map, 3.5, bad, 0.3)).toEqual({ x: 3.5, y: bad, hit: false });
    }
    for (const r of [NaN, Infinity, 1e300]) expect(resolveTiles(map, 3.5, 3.5, r)).toEqual({ x: 3.5, y: 3.5, hit: false });
    // A real one is pushed out of the wall as ever (the range's west wall is the tile x 0).
    expect(resolveTiles(map, 1.1, 3.5, 0.3)).toEqual({ x: 1.3, y: 3.5, hit: true });
  });

  test("moveCircle: a move that is not finite, or absurdly long, or of a body with no size, goes nowhere (stopped, as against a wall)", () => {
    for (const bad of NOWHERE) {
      expect(moveCircle(map, [], 3.5, 3.5, 0.3, bad, 0)).toEqual({ x: 3.5, y: 3.5, hit: true });
      expect(moveCircle(map, [], 3.5, 3.5, 0.3, 0, bad)).toEqual({ x: 3.5, y: 3.5, hit: true });
    }
    expect(moveCircle(map, [], 3.5, 3.5, 0, 1, 0)).toEqual({ x: 3.5, y: 3.5, hit: true });
    expect(moveCircle(map, [], Infinity, 3.5, 0.3, 0.1, 0)).toMatchObject({ x: Infinity, hit: false });
    // A real move still moves.
    expect(moveCircle(map, [], 3.5, 3.5, 0.3, 0.5, 0)).toEqual({ x: 4, y: 3.5, hit: false });
  });

  test("roomAt and roomFor: there is no room at a place that is none", () => {
    const sim = rangeSim();
    for (const bad of NOWHERE) {
      expect(roomAt(sim, bad, 3.5)).toBe(false);
      expect(roomAt(sim, 3.5, bad)).toBe(false);
      expect(roomFor(sim, bad, 3.5, -1)).toBe(false);
      expect(roomFor(sim, 3.5, bad, -1)).toBe(false);
    }
    expect(roomAt(sim, 3.5, 3.5, Infinity)).toBe(false);
    expect(roomAt(sim, 3.5, 3.5)).toBe(true);
    expect(roomFor(sim, 3.5, 3.5, -1)).toBe(true);
  });

  test("a soldier whose speed is not a number does not hang the tick: it is stopped where it stands", () => {
    for (const bad of NOT_NUMBERS) {
      const sim = rangeSim();
      const s = addAt(sim, 5.5, 3.5);
      s.vx = bad;
      runTicks(sim, 2, () => new Map([[s.id, cmd({ moveX: 1 })]]));
      expect([s.x, s.y].every(Number.isFinite)).toBe(true);
      expect([s.vx, s.vy].every(Number.isFinite)).toBe(true);
    }
  });
});
