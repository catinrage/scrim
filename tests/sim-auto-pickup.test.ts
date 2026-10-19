/**
 * Picking up as in CS (playtest: "when a player doesn't have a weapon type, walking over it should automatically
 * equip it, like in cs, but if it has a weapon of that type and walks over it, the thing shows up that says press E
 * to replace"): walking over a loose weapon whose slot is empty takes it into its slot (sim/pickup.ts autoPickup) —
 * the hands keep what they hold unless that is nothing or a blade; with the slot full nothing happens, the HUD says
 * "[E] Replace … with …", and E swaps them, the old one put down where the new one lay. Racks wait for E; the
 * weapon a soldier just let go of waits OWN_DROP_WAIT s, for E too; bots walk them up as well.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { PICKUP } from "../src/sim/drops";
import { held, inCategory } from "../src/sim/items/inventory";
import { OWN_DROP_WAIT } from "../src/sim/pickup";
import { TICK_DT } from "../src/sim/types";
import { pickupText } from "../src/ui/format";
import { addAt, cmd, emptySlot, holdSlot, of, rangeSim, runTicks } from "./sim-fixtures";
import { addPickup } from "./world-fixtures";

const ticks = (s: number): number => Math.round(s / TICK_DT);
const carries = (s: { items: readonly { def: string }[] }, id: string): boolean => s.items.some((it) => it.def === id);

describe("walking over a weapon", () => {
  test("walking over thermal goggles takes them when the eyes slot is empty, without E", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    const goggles = addPickup(sim, "thermal", 5.7, 4.5, { age: 5 });
    expect(carries(s, "thermal")).toBe(false);
    runTicks(sim, 2);
    expect(carries(s, "thermal")).toBe(true);
    expect(sim.world.all(PICKUP).some(d => d.id === goggles.id)).toBe(false);
    expect(held(s)?.def).toBe("carbine");
  });
  test("its slot empty, it is taken into it; the hands keep the gun they hold; a bot does the same", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    const bot = addAt(sim, 20.5, 2.5, { isBot: true, team: 1 });
    addPickup(sim, "rpg7", 8.5, 4.5, { age: 5 });
    addPickup(sim, "rpg7", 20.5, 2.5, { age: 5 });
    // Out of reach: nothing; walking east onto it: taken.
    expect(of(runTicks(sim, 1), "pickup").filter((e) => e.soldierId === s.id)).toEqual([]);
    const log = runTicks(sim, ticks(1), () => new Map([[s.id, cmd({ moveX: 1 })]]));
    const taken = of(log, "pickup").find((e) => e.soldierId === s.id)!;
    expect([taken.weapon, taken.fromRack]).toEqual(["rpg7", undefined]);
    expect([carries(s, "rpg7"), held(s)?.def]).toEqual([true, "carbine"]);
    expect(of(log, "switch").filter((e) => e.soldierId === s.id)).toEqual([]);
    expect(carries(bot, "rpg7")).toBe(true);
    expect(sim.world.all(PICKUP).filter((d) => d.item.def === "rpg7")).toEqual([]);
  });

  test("with nothing but a blade in hand, it is raised", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    emptySlot(s, 0);
    holdSlot(s, 2);
    addPickup(sim, "carbine", 5.7, 4.5, { age: 5 });
    const log = runTicks(sim, 2);
    expect(of(log, "pickup").map((e) => e.weapon)).toEqual(["carbine"]);
    expect(held(s)?.def).toBe("carbine");
  });

  test("its slot full, nothing happens: the HUD says Replace, and E swaps them, the old one lying where the new one lay", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    const lying = addPickup(sim, "longshot", 5.7, 4.6, { age: 5 });
    expect(of(runTicks(sim, 4), "pickup")).toEqual([]);
    expect(pickupText(s, "longshot")).toBe("[E] Replace Carbine with Longshot");
    // A slot with room: the plain hint.
    expect(pickupText(s, "rpg7")).toBe("[E] Pick up RPG-7");
    const log = runTicks(sim, 2, (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Use : 0 })]]));
    expect(of(log, "pickup").map((e) => e.weapon)).toEqual(["longshot"]);
    expect(held(s)?.def).toBe("longshot");
    const old = sim.world.all(PICKUP).find((d) => d.item.def === "carbine")!;
    expect({ x: old.x, y: old.y, z: old.z }).toEqual({ x: lying.x, y: lying.y, z: lying.z });
    // E again at once does not swap them straight back (a bot pressing E to man a gun would swap for ever); its slot
    // full again, the carbine stays where it lies.
    expect(of(runTicks(sim, 2, (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Use : 0 })]])), "pickup")).toEqual([]);
    expect(of(runTicks(sim, ticks(2)), "pickup")).toEqual([]);
  });

  test("a rack's gun waits for E, and the gun a soldier lets go of waits a moment at its feet", () => {
    const sim = rangeSim();
    const s = addAt(sim, 2.5, 6.5);
    emptySlot(s, 0);
    expect(of(runTicks(sim, 4), "pickup")).toEqual([]);
    expect(of(runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: BUTTON.Use })]])), "pickup")).toMatchObject([{ weapon: "longshot", fromRack: true }]);
    // G: the Longshot tossed; standing on it, it is taken back only once it has lain OWN_DROP_WAIT s.
    runTicks(sim, ticks(1.2), (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Drop : 0 })]]));
    const drop = sim.world.all(PICKUP).find((d) => d.rack < 0)!;
    Object.assign(s, { x: drop.x, y: drop.y });
    expect(inCategory(s, 0)).toEqual([]);
    const log = runTicks(sim, ticks(1));
    const taken = of(log, "pickup")[0]!;
    expect(taken.weapon).toBe("longshot");
    expect(taken.at * TICK_DT).toBeGreaterThanOrEqual(OWN_DROP_WAIT);
  });
});
