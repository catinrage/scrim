/**
 * Weight and reserves (foundation P3c.1, §3.5 "Weight"): an 8 kg allowance
 * keeps today's loadouts at today's speeds to the bit, every kilogram over it
 * slows the soldier, down to 0.6 of its run speed; refilling puts every
 * carried gun's spare rounds back.
 */
import { describe, expect, test } from "bun:test";
import { ITEMS } from "../src/sim/content";
import { refillReserves } from "../src/sim/items/inventory";
import type { ItemDef } from "../src/sim/items/types";
import { carriedWeight, load, LOAD } from "../src/sim/items/weight";
import { maxSpeed, MOVE } from "../src/sim/soldiers";
import { BUTTON } from "../src/sim/command";
import { addAt, arm, cmd, hold, rangeSim, setBelt, slotItem, SLOT } from "./sim-fixtures";
import { withTestDefs } from "./test-defs";

/** A heavy weapon of 18 kg (the M134's weight): only data. */
const MINIGUN: ItemDef = { ...ITEMS.get("carbine"), id: "test-weight-minigun", name: "Test minigun", category: "heavy", weight: 18, runSpeed: 4.4 };
/** Heavier still: the load's floor. */
const ANVIL: ItemDef = { ...MINIGUN, id: "test-weight-anvil", name: "Test anvil", weight: 40 };
withTestDefs(ITEMS, MINIGUN, ANVIL);

describe("weight", () => {
  test("today's loadouts weigh 5.7–6.9 kg: their load is exactly 1, and every speed is the item's run speed to the bit", () => {
    const sim = rangeSim();
    for (const primary of ["carbine", "scattergun", "longshot", null]) {
      const s = addAt(sim, 5.5, 4.5, { primary });
      const kg = carriedWeight(s);
      expect(kg).toBeGreaterThanOrEqual(primary ? 5.7 - 1e-9 : 2.3);
      expect(kg).toBeLessThanOrEqual(6.9 + 1e-9);
      expect(load(s)).toBe(1);
      for (const item of ["carbine", "scattergun", "longshot", "sidearm", "knife"].filter((id) => id === primary || !["carbine", "scattergun", "longshot"].includes(id))) {
        arm(sim, s, item);
        expect(maxSpeed(s, false)).toBe(ITEMS.get(item).runSpeed);
        expect(maxSpeed(s, true)).toBe(ITEMS.get(item).runSpeed * MOVE.walkFactor);
      }
    }
  });

  test("a stack weighs as many as it holds; one used up weighs nothing", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    const full = carriedWeight(s);
    setBelt(s, { he: 0, flash: 0 });
    expect(carriedWeight(s)).toBeCloseTo(full - 2 * ITEMS.get("he").weight, 12);
  });

  test("an 18 kg heavy weapon with a sidearm, a knife and the grenades (20.4 kg) runs at 0.69 of its run speed, walking at half that", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5, { primary: null });
    arm(sim, s, MINIGUN.id);
    expect(carriedWeight(s)).toBeCloseTo(20.4, 12);
    expect(load(s)).toBeCloseTo(1 - LOAD.perKg * 12.4, 12);
    expect(load(s)).toBeCloseTo(0.69, 12);
    expect(maxSpeed(s, false)).toBeCloseTo(4.4 * 0.69, 12);
    expect(maxSpeed(s, true)).toBeCloseTo(4.4 * 0.69 * MOVE.walkFactor, 12);
    // It runs no faster than that, whatever it holds: the load is what it carries, not what is in hand.
    hold(sim, s.id, cmd({ moveX: 1 }), 1);
    expect(Math.hypot(s.vx, s.vy)).toBeCloseTo(4.4 * 0.69, 9);
    arm(sim, s, "knife");
    hold(sim, s.id, cmd({ moveX: 1, slot: SLOT.knife }), 1);
    expect(Math.hypot(s.vx, s.vy)).toBeCloseTo(ITEMS.get("knife").runSpeed * 0.69, 9);
  });

  test("no load slows a soldier below LOAD.min of its run speed", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    arm(sim, s, ANVIL.id);
    expect(load(s)).toBe(LOAD.min);
    expect(maxSpeed(s, false)).toBeCloseTo(ANVIL.runSpeed * LOAD.min, 12);
  });
});

describe("refilling reserves", () => {
  test("every carried gun's spare rounds go back to a fresh one's; magazines, stacks and fuller reserves are left alone", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    const carbine = slotItem(s, SLOT.primary)!;
    const sidearm = slotItem(s, SLOT.sidearm)!;
    carbine.mag = 3;
    carbine.reserve = 0;
    sidearm.reserve = 50;
    setBelt(s, { he: 0 });
    refillReserves(s);
    expect(carbine).toMatchObject({ mag: 3, reserve: 90 });
    expect(sidearm.reserve).toBe(50);
    expect(s.items.find((i) => i.def === "he")!.count).toBe(0);
    // And it fires them: a reload takes from the refilled reserve.
    hold(sim, s.id, cmd({ buttons: BUTTON.Reload }), 3);
    expect(carbine).toMatchObject({ mag: 30, reserve: 63 });
  });
});
