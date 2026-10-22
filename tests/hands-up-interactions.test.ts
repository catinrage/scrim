/** Raised hands leave ground items and vehicle seats alone, until the player lowers them. */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { DRONES, LOOTS } from "../src/sim/content";
import { KIT, launchDrone } from "../src/sim/drone/drone";
import { PICKUP } from "../src/sim/drops";
import { spawnLoot } from "../src/sim/heist/loot";
import { held } from "../src/sim/items/inventory";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { interactable } from "../src/sim/world/interact";
import { addAt, cmd, of, rangeSim, runTicks } from "./sim-fixtures";
import { bombOf, bombsOf, carries, liveRound, pressDrop, stand, takeInHand } from "./strike-bomb-fixtures";
import { ctfSim, flagOf, pair, touch } from "./ctf-fixtures";
import { PICKUP_AT, pressUse, vehicle, vehicleSim } from "./vehicle-fixtures";
import { addPickup } from "./world-fixtures";

function press(sim: Sim, s: Soldier, buttons: number): void {
  runTicks(sim, 2, (i) => new Map([[s.id, cmd({ buttons: i === 0 ? buttons : 0 })]]));
}

function surrender(sim: Sim, s: Soldier): void {
  press(sim, s, BUTTON.Holster);
  press(sim, s, BUTTON.HandsUp);
  expect(held(s)).toBeNull();
  expect(s.handsUp).toBe(true);
}

describe("hands up interaction restrictions", () => {
  for (const item of ["thermal", "rpg7", "vest-light"]) {
    test(`walking over ${item} leaves it on the ground until hands come down`, () => {
      const sim = rangeSim();
      const s = addAt(sim, 5.5, 4.5);
      surrender(sim, s);
      const drop = addPickup(sim, item, 5.7, 4.5, { age: 5 });
      const before = structuredClone(s.items);

      const log = runTicks(sim, 4, () => new Map([[s.id, cmd({ moveX: 1 })]]));
      expect(of(log, "pickup")).toEqual([]);
      expect(s.items).toEqual(before);
      expect(sim.world.all(PICKUP).some((d) => d.id === drop.id)).toBe(true);
      expect(s.handsUp).toBe(true);
      expect(held(s)).toBeNull();

      press(sim, s, BUTTON.HandsUp);
      runTicks(sim, 2);
      expect(s.handsUp).toBe(false);
      expect(s.items.some((it) => it.def === item)).toBe(true);
      expect(sim.world.all(PICKUP).some((d) => d.id === drop.id)).toBe(false);
    });
  }

  test("E cannot replace a weapon while hands are raised; lowering them allows the swap", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    surrender(sim, s);
    const drop = addPickup(sim, "longshot", 5.7, 4.5, { age: 5 });
    const before = structuredClone(s.items);

    expect(interactable(sim, s)).toBeNull();
    pressUse(sim, s);
    expect(s.items).toEqual(before);
    expect(sim.world.all(PICKUP).some((d) => d.id === drop.id)).toBe(true);
    expect(s.handsUp).toBe(true);
    expect(held(s)).toBeNull();

    press(sim, s, BUTTON.HandsUp);
    pressUse(sim, s);
    expect(s.items.some((it) => it.def === "longshot")).toBe(true);
    expect(held(s)?.def).toBe("longshot");
  });

  test("E cannot board a vehicle while hands are raised; lowering them allows entry", () => {
    const sim = vehicleSim();
    const e = vehicle(sim, "pickup");
    const s = addAt(sim, PICKUP_AT.x, PICKUP_AT.y - 1.8);
    surrender(sim, s);

    expect(interactable(sim, s)).toBeNull();
    pressUse(sim, s);
    expect(s.seat).toBe(-1);
    expect(e.seats).not.toContain(s.id);
    expect(s.handsUp).toBe(true);
    expect(s.hidden).toBe(false);

    press(sim, s, BUTTON.HandsUp);
    pressUse(sim, s);
    expect(s.seat).toBe(e.id);
    expect(e.seats[0]).toBe(s.id);
  });

  test("raising hands and pressing E together cannot pick up an item", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    press(sim, s, BUTTON.Holster);
    const drop = addPickup(sim, "thermal", 5.7, 4.5, { age: 5 });

    press(sim, s, BUTTON.HandsUp | BUTTON.Use);
    expect(s.handsUp).toBe(true);
    expect(s.items.some((it) => it.def === "thermal")).toBe(false);
    expect(sim.world.all(PICKUP).some((d) => d.id === drop.id)).toBe(true);
  });

  test("raising hands and pressing E together cannot enter a vehicle", () => {
    const sim = vehicleSim();
    const e = vehicle(sim, "pickup");
    const s = addAt(sim, PICKUP_AT.x, PICKUP_AT.y - 1.8);
    press(sim, s, BUTTON.Holster);

    press(sim, s, BUTTON.HandsUp | BUTTON.Use);
    expect(s.handsUp).toBe(true);
    expect(s.seat).toBe(-1);
    expect(e.seats).not.toContain(s.id);
  });

  test("E cannot recover a landed drone until hands are lowered", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    surrender(sim, s);
    const e = launchDrone(sim, DRONES.all[0]!, s, { x: 5.7, y: 4.5, z: 0, angle: 0 }, -1);
    e.mode = "idle";

    expect(interactable(sim, s)).toBeNull();
    pressUse(sim, s);
    expect(sim.world.get(e.id)).toBeDefined();
    expect(s.handsUp).toBe(true);

    press(sim, s, BUTTON.HandsUp);
    pressUse(sim, s);
    expect(sim.world.get(e.id)).toBeUndefined();
    expect(s.items.some((it) => it.def === KIT)).toBe(true);
  });

  test("E cannot lift a loot bag until hands are lowered", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    surrender(sim, s);
    const bag = spawnLoot(sim, LOOTS.get("loot-bag"), { x: 5.7, y: 4.5 });

    expect(interactable(sim, s)).toBeNull();
    pressUse(sim, s);
    expect(bag.carrier).toBe(-1);
    expect(s.handsUp).toBe(true);

    press(sim, s, BUTTON.HandsUp);
    pressUse(sim, s);
    expect(bag.carrier).toBe(s.id);
  });

  test("walking over or using a dropped bomb cannot take it until hands are lowered", () => {
    const { sim, carrier, mate } = liveRound();
    const s = mate!;
    surrender(sim, s);
    takeInHand(sim, carrier);
    pressDrop(sim, carrier);
    const bomb = bombOf(sim);
    stand(sim, carrier, 15.5, 10.5);
    stand(sim, s, bomb.x, bomb.y);

    runTicks(sim, 3);
    expect(carries(s)).toBe(false);
    expect(interactable(sim, s)).toBeNull();
    pressUse(sim, s);
    expect(bombsOf(sim)).toContain(bomb);
    expect(carries(s)).toBe(false);
    expect(s.handsUp).toBe(true);

    press(sim, s, BUTTON.HandsUp);
    expect(carries(s)).toBe(true);
    expect(bombsOf(sim)).toEqual([]);
  });

  test("touching an enemy flag cannot take it until hands are lowered", () => {
    const sim = ctfSim();
    const [s] = pair(sim);
    surrender(sim, s);
    const flag = flagOf(sim, 1);

    touch(sim, s, flag);
    expect(flag.carrier).toBe(-1);
    expect(s.handsUp).toBe(true);

    press(sim, s, BUTTON.HandsUp);
    expect(flag.carrier).toBe(s.id);
  });
});
