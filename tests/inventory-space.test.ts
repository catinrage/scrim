import { expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import { PICKUP } from "../src/sim/drops";
import { held, inCategory, onBelt } from "../src/sim/items/inventory";
import { pickupText } from "../src/ui/format";
import { addAt, cmd, of, rangeSim, runTicks } from "./sim-fixtures";
import { addPickup } from "./world-fixtures";

test("slot 3 keeps the knife plus one extra weapon, cycles between them, and swaps only the extra", () => {
  const sim = rangeSim(), s = addAt(sim, 5.5, 4.5);
  const knife = s.items.find(i => i.def === "knife")!;
  addPickup(sim, "machete", 5.6, 4.5, { age: 5 });
  runTicks(sim, 2);
  expect(inCategory(s, 2).map(i => i.def)).toEqual(["knife", "machete"]);
  runTicks(sim, 1, () => new Map([[s.id, cmd({ slot: 2 })]]));
  expect(held(s)?.def).toBe("knife");
  runTicks(sim, 1, () => new Map([[s.id, cmd({ slot: 2 })]]));
  expect(held(s)?.def).toBe("machete");
  expect(onBelt("machete")).toBe(false); // A weapon with fuel / charge still uses its own ammo, not a grenade stack.
  addPickup(sim, "chainsaw", 5.7, 4.5, { age: 5 });
  expect(of(runTicks(sim, 2), "pickup")).toEqual([]);
  expect(pickupText(s, "chainsaw")).toBe("[E] Replace Machete with Chainsaw");
  runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: BUTTON.Use })]]));
  expect(inCategory(s, 2).map(i => i.def)).toEqual(["knife", "chainsaw"]);
  expect(s.items.find(i => i.def === "knife")?.uid).toBe(knife.uid);
  expect(held(s)?.def).toBe("chainsaw");
  expect(sim.world.all(PICKUP).some(d => d.item.def === "machete")).toBe(true);
});

test("an empty knife pocket stays free even when the extra melee pocket is full", () => {
  const sim = rangeSim(), s = addAt(sim, 5.5, 4.5);
  s.items = s.items.filter(i => i.def !== "knife");
  sim.give(s.id, "chainsaw");
  addPickup(sim, "machete", 5.6, 4.5, { age: 5 });
  addPickup(sim, "knife", 5.7, 4.5, { age: 5 });
  runTicks(sim, 3);
  expect(inCategory(s, 2).map(i => i.def).sort()).toEqual(["chainsaw", "knife"]);
  expect(sim.world.all(PICKUP).some(d => d.item.def === "machete")).toBe(true);
});

test("automatic stack refills leave surplus on the ground and skip full stacks for other items", () => {
  const sim = rangeSim(), s = addAt(sim, 5.5, 4.5);
  sim.give(s.id, "ap-mine");
  const stack = s.items.find(i => i.def === "ap-mine")!;
  stack.count = 2;
  const mines = addPickup(sim, "ap-mine", 5.6, 4.5, { age: 5 });
  mines.item.count = 3;
  addPickup(sim, "medkit", 5.7, 4.5, { age: 5 });
  runTicks(sim, 4);
  expect(stack.count).toBe(3);
  expect(mines.item.count).toBe(2);
  expect(sim.world.all(PICKUP).some(d => d.id === mines.id)).toBe(true);
  expect(s.items.some(i => i.def === "medkit")).toBe(true);
  expect(s.items.filter(i => i.def === "ap-mine")).toHaveLength(1);
  stack.count = 1;
  runTicks(sim, 2);
  expect(stack.count).toBe(3);
  expect(sim.world.all(PICKUP).some(d => d.id === mines.id)).toBe(false);
});

test("empty worn slots auto-collect while occupied eyes and body slots wait for E", () => {
  const sim = rangeSim(), s = addAt(sim, 5.5, 4.5);
  for (const id of ["night-vision", "gas-mask", "backstep-hourglass", "flashlight", "lockpick", "defuse-kit", "vest-light"]) {
    addPickup(sim, id, 5.7, 4.5, { age: 5 });
    runTicks(sim, 2);
    expect(s.items.some(i => i.def === id)).toBe(true);
  }
  const old = s.items.find(i => i.def === "night-vision")!;
  addPickup(sim, "thermal", 5.6, 4.5, { age: 5 });
  addPickup(sim, "plate-carrier", 5.8, 4.5, { age: 5 });
  expect(of(runTicks(sim, 3), "pickup")).toEqual([]);
  expect(s.items.some(i => i.uid === old.uid)).toBe(true);
  expect(s.items.some(i => i.def === "vest-light")).toBe(true);
  runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: BUTTON.Use })]]));
  expect(s.items.some(i => i.def === "thermal")).toBe(true);
  expect(s.items.some(i => i.def === "night-vision")).toBe(false);
  expect(held(s)?.def).toBe("carbine");
});

for (const [owned, incoming, index] of [["carbine", "ak47", 0], ["sidearm", "deagle", 1], ["rpg7", "m134", 4]] as const) {
  test(`slot ${index + 1} keeps its single weapon until E replaces it`, () => {
    const sim = rangeSim(), s = addAt(sim, 5.5, 4.5);
    sim.give(s.id, owned);
    addPickup(sim, incoming, 5.6, 4.5, { age: 5 });
    expect(of(runTicks(sim, 3), "pickup")).toEqual([]);
    expect(inCategory(s, index).map(i => i.def)).toEqual([owned]);
    runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: BUTTON.Use })]]));
    expect(inCategory(s, index).map(i => i.def)).toEqual([incoming]);
  });
}

test("automatic gear collection still lets custom scripts reject pickups", () => {
  const sim = rangeSim(), s = addAt(sim, 5.5, 4.5);
  const asked: boolean[] = [];
  let allow = false;
  sim.hooks.pickup.add((_ctx, p) => { asked.push(p.auto); return allow ? {} : null; });
  const goggles = addPickup(sim, "thermal", 5.6, 4.5, { age: 5 });
  runTicks(sim, 2);
  expect(asked).toEqual([true, true]);
  expect(s.items.some(i => i.def === "thermal")).toBe(false);
  expect(sim.world.all(PICKUP).some(d => d.id === goggles.id)).toBe(true);
  allow = true;
  runTicks(sim, 1);
  expect(s.items.some(i => i.def === "thermal")).toBe(true);
});

for (const category of ["grenade", "deployable", "consumable"]) test(`walking over ${category} items keeps every distinct kind beyond the old category limit`, () => {
  const sim = rangeSim(), s = addAt(sim, 5.5, 4.5);
  const ids = ITEMS.all.filter(d => d.category === category).map(d => d.id);
  expect(ids.length).toBeGreaterThan(3);
  for (const id of ids) addPickup(sim, id, 5.6, 4.5, { age: 5 });
  runTicks(sim, ids.length + 2);
  expect(ids.filter(id => !s.items.some(i => i.def === id))).toEqual([]);
  expect(held(s)?.def).toBe("carbine");
});
