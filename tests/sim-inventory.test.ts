/**
 * The inventory by categories (foundation P3b, §3.5 "What a soldier carries"
 * and "Rules"): the kit a soldier spawns with, item instances and their uids,
 * category keys and belts, the wheel and Q over categories that hold
 * something, `give`, and pickups that carry the very instance a soldier let go
 * of. Today's behaviour is the golden master's; these pin the new rules and
 * the room left for keys 5–7.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON, sanitizeCommand } from "../src/sim/command";
import { CATEGORIES, ITEMS } from "../src/sim/content";
import { PICKUP } from "../src/sim/drops";
import { categoryAt, categoryIndex, handCategory, held, NO_ITEM } from "../src/sim/items/inventory";
import type { ItemDef } from "../src/sim/items/types";
import { Sim } from "../src/sim/sim";
import { createSoldier } from "../src/sim/state";
import { SCRIPTS } from "./golden";
import type { StartSim } from "./golden/recorder";
import { addAt, belt, cmd, handSlot, lastSlot, of, rangeSim, runTicks, setBelt, slotItem, SLOT } from "./sim-fixtures";
import { loose } from "./world-fixtures";
import { withTestDefs } from "./test-defs";

/** A heavy weapon that is only data (category 5, key "5"). */
const HEAVY: ItemDef = {
  ...ITEMS.get("carbine"),
  id: "test-inventory-heavy",
  name: "Test heavy gun",
  category: "heavy",
  weight: 9,
  runSpeed: 4.3,
};
/** A stack of three on the consumables' belt (key "7"). */
const BANDAGE: ItemDef = { id: "test-inventory-bandage", name: "Test bandage", category: "consumable", tags: ["bandage"], weight: 0.1, runSpeed: 5, drawTime: 0.3, stack: 3, droppable: false, aim: "chest" };
withTestDefs(ITEMS, HEAVY, BANDAGE);

const HEAVY_SLOT = CATEGORIES.get("heavy").index;
const CONSUMABLE_SLOT = CATEGORIES.get("consumable").index;

/** One tick of `buttons` / `slot` for soldier `id`: its switch events' targets. */
const press = (sim: Sim, id: number, part: { buttons?: number; slot?: number }): string[] =>
  of(runTicks(sim, 1, () => new Map([[id, cmd(part)]])), "switch").map((e) => e.to);

describe("the kit", () => {
  test("a soldier spawns with its primary, a sidearm, a knife and one of each grenade, by category, the best in hand", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    expect(s.items.map((i) => [i.def, categoryIndex(i.def), i.count])).toEqual([
      ["carbine", 0, 1],
      ["sidearm", 1, 1],
      ["knife", 2, 1],
      ["he", 3, 1],
      ["flash", 3, 1],
      ["smoke", 3, 1],
      ["flashlight", 7, 1],
    ]);
    expect(slotItem(s, SLOT.primary)).toMatchObject({ mag: 30, reserve: 90, ammo: "556", mode: 0, heat: 0, spin: 0, on: false });
    expect(held(s)!.def).toBe("carbine");
    // Q goes to the knife, as it always did; each category's first item is its pick; nothing channelled.
    expect(lastSlot(s)).toBe(SLOT.knife);
    expect(s.picks).toEqual([s.items[0]!.uid, s.items[1]!.uid, s.items[2]!.uid, s.items[3]!.uid, NO_ITEM, NO_ITEM, NO_ITEM, s.items[6]!.uid, NO_ITEM, NO_ITEM]);
    expect(s.busy).toBeNull();
    const bare = addAt(sim, 7.5, 4.5, { primary: null });
    expect(bare.items.map((i) => i.def)).toEqual(["sidearm", "knife", "he", "flash", "smoke", "flashlight"]);
    expect(handSlot(bare)).toBe(SLOT.sidearm);
  });

  test("item uids come from the state's own counter: unique, after the map's racks, never shifting a soldier's id", () => {
    const sim = rangeSim();
    // The range's rack holds a Longshot: it took the first uid.
    expect(sim.state.nextItemUid).toBe(2);
    const a = addAt(sim, 5.5, 4.5);
    const b = addAt(sim, 7.5, 4.5);
    expect([a.id, b.id]).toEqual([2, 3]);
    const uids = [...a.items, ...b.items].map((i) => i.uid);
    expect(uids).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
    expect(sim.state.nextItemUid).toBe(16);
    // A soldier made outside a sim brings its own counter.
    expect(createSoldier(1, { name: "x", team: 0, x: 1, y: 1 }).items.map((i) => i.uid)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  test("a respawn deals a fresh kit (new uids) and a reset gives the very same uids again", () => {
    const sim = rangeSim({ rules: { respawnDelay: 0.1 } });
    const s = addAt(sim, 5.5, 4.5);
    const first = s.items.map((i) => i.uid);
    s.hp = 1;
    s.alive = false;
    s.respawnTimer = 0.05;
    runTicks(sim, 10);
    expect(s.alive).toBe(true);
    expect(s.items.map((i) => i.def)).toEqual(["carbine", "sidearm", "knife", "he", "flash", "smoke", "flashlight"]);
    expect(Math.min(...s.items.map((i) => i.uid))).toBeGreaterThan(Math.max(...first));
    sim.reset();
    expect(sim.soldier(s.id)!.items.map((i) => i.uid)).toEqual(first);
  });
});

describe("keys, belts, the wheel and Q", () => {
  test("key 4 raises the belt's pick; again, its next kind still carried; a kind used up is skipped with counted ammo", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    expect(press(sim, s.id, { slot: SLOT.grenades })).toEqual(["he"]);
    runTicks(sim, 1);
    setBelt(s, { flash: 0 });
    expect(press(sim, s.id, { slot: SLOT.grenades })).toEqual(["smoke"]);
    runTicks(sim, 1);
    expect(press(sim, s.id, { slot: SLOT.grenades })).toEqual(["he"]);
    // Away and back: the belt remembers the kind last held.
    runTicks(sim, 1);
    press(sim, s.id, { slot: SLOT.grenades });
    runTicks(sim, 1);
    press(sim, s.id, { slot: SLOT.primary });
    runTicks(sim, 1);
    expect(press(sim, s.id, { slot: SLOT.grenades })).toEqual(["smoke"]);
    expect(belt(s)).toEqual({ he: 1, flash: 0, smoke: 1 });
  });

  test("keys 5–8 raise nothing while nothing is carried there; the worn category is never raised; a slot out of range is none", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    for (const slot of [4, 5, 6, 7, 8]) expect(press(sim, s.id, { slot })).toEqual([]);
    expect(categoryAt(7)!.worn).toBe(true);
    // (Appended: the body armour's slot, 9, worn too — a category there is, never raised.)
    expect(categoryAt(9)!.worn).toBe(true);
    expect(press(sim, s.id, { slot: 9 })).toEqual([]);
    expect(sanitizeCommand(cmd({ slot: 8 })).slot).toBe(8);
    expect(sanitizeCommand(cmd({ slot: 10 })).slot).toBe(-1);
    expect(sanitizeCommand(cmd({ slot: 2.5 })).slot).toBe(-1);
    expect(sanitizeCommand(cmd({ slot: 6 })).slot).toBe(6);
    expect(handSlot(s)).toBe(SLOT.primary);
  });

  test("a heavy weapon answers key 5, and the wheel visits every category that holds something, in index order", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    expect(sim.give(s.id, HEAVY.id)).toBe(true);
    runTicks(sim, 1);
    expect(handSlot(s)).toBe(HEAVY_SLOT);
    expect(held(s)!.def).toBe(HEAVY.id);
    const wheel = [BUTTON.Next, BUTTON.Next, BUTTON.Next, BUTTON.Next, BUTTON.Next].map((buttons) => press(sim, s.id, { buttons }));
    expect(wheel.flat()).toEqual(["carbine", "sidearm", "knife", "he", HEAVY.id]);
    expect(press(sim, s.id, { buttons: BUTTON.Prev })).toEqual(["he"]);
    expect(press(sim, s.id, { slot: HEAVY_SLOT })).toEqual([HEAVY.id]);
  });

  test("Q goes back to what was held in another category; the belt's next kind is not a switch Q remembers", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    press(sim, s.id, { slot: SLOT.grenades });
    press(sim, s.id, { slot: SLOT.grenades });
    expect(held(s)!.def).toBe("flash");
    expect(press(sim, s.id, { buttons: BUTTON.Last })).toEqual(["carbine"]);
    expect(press(sim, s.id, { buttons: BUTTON.Last })).toEqual(["flash"]);
  });

  test("the item a switch leaves gone (G), Q falls back to the one before it, then the knife, sidearm, primary, grenades", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    press(sim, s.id, { slot: SLOT.grenades });
    press(sim, s.id, { slot: SLOT.primary });
    // Q's target is the belt; G throws the carbine away: the sidearm comes up, and Q keeps the belt.
    expect(press(sim, s.id, { buttons: BUTTON.Drop })).toEqual(["sidearm"]);
    expect(lastSlot(s)).toBe(SLOT.grenades);
    // With the belt empty and counted, the knife is next.
    const t = addAt(sim, 7.5, 4.5);
    setBelt(t, { he: 0, flash: 0, smoke: 0 });
    press(sim, t.id, { slot: SLOT.sidearm });
    expect(lastSlot(t)).toBe(SLOT.primary);
    expect(press(sim, t.id, { slot: SLOT.primary })).toEqual(["carbine"]);
    expect(press(sim, t.id, { buttons: BUTTON.Drop })).toEqual(["sidearm"]);
    expect(lastSlot(t)).toBe(SLOT.knife);
  });
});

describe("give", () => {
  test("a gun into a full category tosses the old one aside (its very instance) and is raised; the event says what", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    const old = slotItem(s, SLOT.primary)!;
    old.mag = 7;
    const events: string[] = [];
    for (const type of ["give", "drop", "switch"] as const) sim.events.on(type, () => events.push(type));
    expect(sim.give(s.id, "longshot")).toBe(true);
    expect(events).toEqual(["give", "drop", "switch"]);
    expect(slotItem(s, SLOT.primary)).toMatchObject({ def: "longshot", mag: 5, reserve: 20 });
    expect(held(s)!.def).toBe("longshot");
    const tossed = loose(sim)[0]!;
    expect(tossed.item).toEqual(old);
    expect(sim.world.all(PICKUP).filter((d) => d.rack < 0)).toHaveLength(1);
  });

  test("a belt's kind carried takes one more onto its stack, up to the item's stack, and nothing is raised", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    setBelt(s, { flash: 0 });
    let switches = 0;
    sim.events.on("switch", () => switches++);
    expect(sim.give(s.id, "flash")).toBe(true);
    expect(belt(s).flash).toBe(1);
    // The grenades stack to one (today's rule): another does nothing more.
    sim.give(s.id, "flash");
    expect(belt(s).flash).toBe(1);
    expect(switches).toBe(0);
    // A new kind on another belt comes as a stack of one, raised; more of it, up to three.
    sim.give(s.id, BANDAGE.id);
    expect(handSlot(s)).toBe(CONSUMABLE_SLOT);
    sim.give(s.id, BANDAGE.id);
    sim.give(s.id, BANDAGE.id);
    sim.give(s.id, BANDAGE.id);
    expect(s.items.find((i) => i.def === BANDAGE.id)!.count).toBe(3);
    expect(switches).toBe(1);
  });

  test("only a living soldier, and only an item there is", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    expect(sim.give(s.id, "no-such-item")).toBe(false);
    expect(sim.give(999, "carbine")).toBe(false);
    s.alive = false;
    expect(sim.give(s.id, "carbine")).toBe(false);
  });
});

describe("items keep their instance", () => {
  test("a gun dropped and picked up again is the same instance: magazine, reserve and uid", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    const gun = slotItem(s, SLOT.primary)!;
    gun.mag = 11;
    gun.reserve = 33;
    runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: BUTTON.Drop })]]));
    runTicks(sim, 64 * 2);
    const d = loose(sim)[0]!;
    expect(d.item).toEqual(gun);
    s.x = d.x - 0.5;
    s.y = d.y;
    runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: BUTTON.Use })]]));
    expect(slotItem(s, SLOT.primary)).toEqual(gun);
    expect(handCategory(s)).toBe(SLOT.primary);
  });
});

describe("the inventory through every golden script", () => {
  for (const script of SCRIPTS) {
    test(`${script.name}: uids unique, items by category, hands on what is carried`, () => {
      const start: StartSim = (map, opts) => new Sim(map, opts);
      const scene = script.build(start);
      let checked = 0;
      for (let t = 1; t <= script.ticks; t++) {
        scene.sim.step(scene.commands(t));
        checked++;
        const st = scene.sim.state;
        const uids = [...st.soldiers.flatMap((s) => s.items), ...scene.sim.world.all(PICKUP).map((d) => d.item)].map((i) => i.uid);
        if (new Set(uids).size !== uids.length) throw new Error(`${script.name}, tick ${t}: a uid twice (${uids.join(" ")})`);
        if (uids.some((u) => u >= st.nextItemUid)) throw new Error(`${script.name}, tick ${t}: a uid beyond the counter`);
        for (const s of st.soldiers) {
          const order = s.items.map((i) => categoryIndex(i.def));
          if (order.some((c, i) => i > 0 && c < order[i - 1]!)) throw new Error(`${script.name}, tick ${t}: ${s.name}'s items out of category order`);
          if (s.alive && !held(s)) throw new Error(`${script.name}, tick ${t}: ${s.name} holds nothing`);
        }
      }
      expect(checked).toBe(script.ticks);
    });
  }
});
