/** Real bot movement and E swaps: useful loaded weapons, with danger interrupting the search. */
import { describe, expect, test } from "bun:test";
import { scavengeStep, upgrades } from "../src/sim/bot-scavenge";
import { pathfindCount } from "../src/sim/pathfinding";
import { PICKUP } from "../src/sim/drops";
import { newItem } from "../src/sim/items/inventory";
import { see } from "../src/sim/bot-memory";
import { addAt, arm, rangeSim, runTicks } from "./sim-fixtures";

function scene(mag = 30, reserve = 90) {
  const sim = rangeSim({ rules: { botsAi: true, botsFire: false, botsScavenge: true, fogOfWar: false } });
  const bot = addAt(sim, 20.5, 4.5, { team: 1, isBot: true });
  arm(sim, bot, "mp9");
  const item = newItem(sim.state, "ak47");
  Object.assign(item, { mag, reserve });
  const drop = sim.world.spawn(PICKUP, { x: 23.5, y: 4.5, z: 0, vx: 0, vy: 0, vz: 0, angle: 0, owner: -1, team: -1, item, spin: 0, age: 2, rack: -1 });
  return { sim, bot, drop };
}

describe("bots upgrade loose weapons", () => {
  test("a safe bot walks to a stronger loaded gun and swaps through normal pickup", () => {
    const { sim, bot, drop } = scene();
    expect(upgrades(bot, drop)).toBe(true);
    runTicks(sim, 64 * 3);
    expect(bot.items.some((i) => i.def === "ak47")).toBe(true);
    expect(bot.items.some((i) => i.def === "mp9")).toBe(false);
    expect(sim.state.entities.some((e) => e.kind === "pickup" && (e as typeof drop).item.def === "mp9")).toBe(true);
  });
  test("scavenging across multiple ticks reuses its planned path and preserves stuckCount instead of replanning at 64 Hz", () => {
    const { sim, bot, drop } = scene();
    drop.x = 26.5;
    drop.y = 4.5;
    sim.world.moved(drop);
    const before = pathfindCount();
    runTicks(sim, 1);
    const afterFirst = pathfindCount();
    expect(afterFirst - before).toBe(1);
    const firstPath = bot.bot!.path;
    expect(firstPath.length).toBeGreaterThan(0);
    bot.bot!.stuckCount = 1;
    for (let t = 0; t < 20; t++) {
      runTicks(sim, 1);
      expect(bot.bot!.path).toBe(firstPath);
      expect(bot.bot!.stuckCount).toBe(1);
    }
    expect(pathfindCount()).toBe(afterFirst);
    runTicks(sim, 64 * 3);
    expect(bot.items.some((i) => i.def === "ak47")).toBe(true);
  });
  test("empty and nearly empty upgrades are left alone", () => {
    for (const rounds of [0, 1, 7]) {
      const { sim, bot, drop } = scene(rounds, 0);
      expect(upgrades(bot, drop)).toBe(false);
      runTicks(sim, 128);
      expect(bot.items.some((i) => i.def === "mp9")).toBe(true);
    }
    const { bot, drop } = scene(0, 30);
    expect(upgrades(bot, drop)).toBe(true);
  });
  test("an enemy or a recent threat interrupts scavenging immediately", () => {
    const { sim, bot } = scene();
    expect(scavengeStep(sim, bot, bot.bot!, null)).not.toBeNull();
    const foe = addAt(sim, 26.5, 4.5, { team: 0 });
    expect(scavengeStep(sim, bot, bot.bot!, foe)).toBeNull();
    see(bot.bot!.memory, foe.id, foe.x, foe.y, sim.state.time);
    expect(scavengeStep(sim, bot, bot.bot!, null)).toBeNull();
    runTicks(sim, 128);
    expect(bot.items.some((i) => i.def === "mp9")).toBe(true);
  });
  test("a stronger loadout never swaps back for a weaker gun", () => {
    const { sim, bot, drop } = scene();
    arm(sim, bot, "ak47");
    drop.item = newItem(sim.state, "mp9");
    expect(upgrades(bot, drop)).toBe(false);
    runTicks(sim, 128);
    expect(bot.items.some((i) => i.def === "ak47")).toBe(true);
  });
  test("melee upgrades compare against the extra weapon and keep the backup knife", () => {
    const { sim, bot, drop } = scene();
    arm(sim, bot, "chainsaw");
    drop.item = newItem(sim.state, "machete");
    expect(upgrades(bot, drop)).toBe(false);
    bot.items = bot.items.filter(i => i.def !== "chainsaw");
    expect(upgrades(bot, drop)).toBe(true);
    runTicks(sim, 64 * 3);
    expect(bot.items.some(i => i.def === "knife")).toBe(true);
    expect(bot.items.some(i => i.def === "machete")).toBe(true);
  });
  test("bots fight with the lightning staff and Sunlance from the expanded pool", () => {
    for (const weapon of ["stormcaller-staff", "sunlance"]) {
      const sim = rangeSim({ rules: { botsAi: true, botsFire: true, fogOfWar: false } });
      const bot = addAt(sim, 20.5, 4.5, { team: 1, isBot: true, primary: null });
      bot.items = [];
      const it = arm(sim, bot, weapon);
      bot.drawTimer = 0;
      const foe = addAt(sim, 26.5, 4.5, { team: 0 });
      runTicks(sim, 256);
      expect(it.mag).toBeLessThan(weapon === "sunlance" ? 448 : 3);
      expect(foe.hp).toBeLessThan(100);
    }
  });
});
