/**
 * Thermal goggles in the sim (content/items-equipment.ts THERMAL_GOGGLES, sim/thermal-sight.ts): worn over the eyes
 * as night vision is — the slot holds one of the two, so taking one lets the other go —, N (the eyes' slot) flips
 * them down and up over 0.5 s, a 120 s battery drains while on and recharges while off; while on their wearer sees
 * through smoke (its bot eyes and its team's sight; walls still stop it, and the enemy in the smoke does not see it
 * back), sees in the dark, and a flash whites it out half as much. Bots bring them down with smoke about.
 */
import { describe, expect, test } from "bun:test";
import { visibleEnemy } from "../src/sim/bot-senses";
import { FLASHBANG_POP } from "../src/sim/content/projectiles";
import { blindness } from "../src/sim/damage/status";
import { seesInDark } from "../src/sim/dark-sight";
import { wornIn } from "../src/sim/items/toggle";
import { letGoFor } from "../src/sim/pickup";
import { popFlash } from "../src/sim/projectiles/flash";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { teamSees } from "../src/sim/team-sight";
import { seesHeat } from "../src/sim/thermal-sight";
import { TICK_DT } from "../src/sim/types";
import { addAt, cmd, of, rangeSim, runTicks, slotItem, SLOT } from "./sim-fixtures";
import { ARENA, PHYS } from "./sim-yards";
import { addCloud, addGrenade } from "./world-fixtures";

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);
const EYES = 1;

/** Toggle worn slot `slot` (N for the eyes) and wait `seconds` for its channel. */
const toggle = (sim: Sim, s: Soldier, slot: number, seconds: number) =>
  runTicks(sim, ticks(seconds), (i) => new Map([[s.id, cmd({ aimAngle: s.aim, ...(i === 0 ? { equip: slot } : {}) })]]));

/** Give `s` thermal goggles, switched on at once (the sight rules' tests). */
function wearThermal(sim: Sim, s: Soldier): void {
  sim.give(s.id, "thermal");
  wornIn(s, EYES)!.on = true;
}

describe("the eyes' slot holds one pair of goggles", () => {
  test("taking thermal goggles lets night vision go, and night vision back lets them go", () => {
    const sim = rangeSim();
    const s = addAt(sim, 3.5, 4.5);
    sim.give(s.id, "night-vision");
    expect(letGoFor(s, "thermal")?.def).toBe("night-vision");
    sim.give(s.id, "thermal");
    const eyes = () => s.items.filter((it) => it.def === "night-vision" || it.def === "thermal").map((it) => it.def);
    expect(eyes()).toEqual(["thermal"]);
    expect(wornIn(s, EYES)).toMatchObject({ def: "thermal", on: false, mag: 120 });
    sim.give(s.id, "night-vision");
    expect(eyes()).toEqual(["night-vision"]);
    // Worn kit is never raised: the gun stays in hand.
    expect(s.hand).toBe(slotItem(s, SLOT.primary)!.uid);
  });
});

describe("N and the battery", () => {
  test("0.5 s to flip down; 120 s of battery drains while on and switches them off flat; off, it recharges", () => {
    const sim = rangeSim();
    const s = addAt(sim, 3.5, 4.5);
    sim.give(s.id, "thermal");
    const th = wornIn(s, EYES)!;
    expect(seesHeat(s)).toBe(false);
    toggle(sim, s, EYES, 0.55);
    expect(th.on).toBe(true);
    expect([seesHeat(s), seesInDark(s)]).toEqual([true, true]);
    runTicks(sim, ticks(10));
    expect(th.mag).toBeCloseTo(120 - 10, 0);
    th.mag = 0.05;
    const flat = runTicks(sim, ticks(0.2));
    expect(of(flat, "toggle")).toEqual([expect.objectContaining({ item: "thermal", what: "worn", on: false })]);
    expect(seesHeat(s)).toBe(false);
    // Flat, they will not switch on until a tenth is back (12 s at a third of a second a second: 36 s).
    expect(of(toggle(sim, s, EYES, 0.6), "toggle")).toHaveLength(0);
    runTicks(sim, ticks(36));
    toggle(sim, s, EYES, 0.55);
    expect(th.on).toBe(true);
    // N again: up.
    toggle(sim, s, EYES, 0.55);
    expect(th.on).toBe(false);
  });

  test("a flashbang in front of them whites out half as deep as bare eyes (night vision: 1.6×)", () => {
    const sim = rangeSim();
    const th = addAt(sim, 10.5, 3.5, { aim: Math.PI });
    const bare = addAt(sim, 10.5, 5.5, { aim: Math.PI });
    wearThermal(sim, th);
    popFlash(sim, addGrenade(sim, "flash", 16.5, 4.5), FLASHBANG_POP);
    expect(blindness(bare)).toBeGreaterThan(0.2);
    expect(blindness(th)).toBeCloseTo(blindness(bare) * 0.5, 9);
  });
});

describe("thermal sight: smoke hides nothing from the wearer, walls still do", () => {
  /** The physics yard (sim-yards.ts): a tall wall at x 16, y 4–9; open sand along y 2.5. */
  const yard = (): Sim => new Sim(PHYS, { seed: 11 });

  test("team sight: the wearer's team sees the enemy through a dense cloud; the enemy does not see back", () => {
    const sim = yard();
    const me = addAt(sim, 12.5, 2.5, { team: 0 });
    const enemy = addAt(sim, 20.5, 2.5, { team: 1, aim: Math.PI });
    const cloud = addCloud(sim, { x: 16.5, y: 2.5, age: 5, duration: 16.25, radius: 3.5 });
    runTicks(sim, 1);
    expect([teamSees(sim.state, 0, enemy.id), teamSees(sim.state, 1, me.id)]).toEqual([false, false]);
    wearThermal(sim, me);
    runTicks(sim, 1);
    expect([teamSees(sim.state, 0, enemy.id), teamSees(sim.state, 1, me.id)]).toEqual([true, false]);
    // Switched off, the smoke hides it again; the cloud gone, each side sees the other.
    wornIn(me, EYES)!.on = false;
    runTicks(sim, 1);
    expect(teamSees(sim.state, 0, enemy.id)).toBe(false);
    sim.world.remove(cloud, "removed");
    runTicks(sim, 1);
    expect([teamSees(sim.state, 0, enemy.id), teamSees(sim.state, 1, me.id)]).toEqual([true, true]);
  });

  test("a tall wall still hides the enemy from the wearer", () => {
    const sim = yard();
    const me = addAt(sim, 12.5, 6.5, { team: 0 });
    const enemy = addAt(sim, 20.5, 6.5, { team: 1, aim: Math.PI });
    addCloud(sim, { x: 16.5, y: 6.5, age: 5, duration: 16.25, radius: 3.5 });
    wearThermal(sim, me);
    runTicks(sim, 1);
    expect(teamSees(sim.state, 0, enemy.id)).toBe(false);
  });

  test("a bot's eyes: the enemy through the cloud is its target with the goggles on, not without", () => {
    const sim = new Sim(ARENA, { seed: 3 });
    const b = addAt(sim, 5.5, 2.5, { team: 1, isBot: true, name: "bot" });
    const e = addAt(sim, 15.5, 2.5, { team: 0 });
    addCloud(sim, { x: 10.5, y: 2.5, age: 5, duration: 16, radius: 3.5 });
    expect(visibleEnemy(sim, b)).toBeNull();
    wearThermal(sim, b);
    expect(visibleEnemy(sim, b)?.id).toBe(e.id);
  });
});

describe("bots and thermal goggles", () => {
  test("by day they come down with a smoke cloud about, and go up once it is gone", () => {
    const sim = rangeSim({ rules: { botsAi: true, botFlashlights: false } });
    const bot = addAt(sim, 20.5, 4.5, { team: 1, isBot: true, name: "scout" });
    sim.give(bot.id, "thermal");
    bot.hand = slotItem(bot, SLOT.primary)!.uid;
    runTicks(sim, ticks(1));
    expect(wornIn(bot, EYES)!.on).toBe(false);
    const cloud = addCloud(sim, { x: 32.5, y: 4.5, age: 5, duration: 16, radius: 3 });
    runTicks(sim, ticks(1));
    expect(wornIn(bot, EYES)!.on).toBe(true);
    sim.world.remove(cloud, "removed");
    runTicks(sim, ticks(1));
    expect(wornIn(bot, EYES)!.on).toBe(false);
  });

  test("at night they come down, as night vision does, and the flashlight stays off", () => {
    const sim = rangeSim({ rules: { botsAi: true, botFlashlights: true } });
    const bot = addAt(sim, 20.5, 4.5, { team: 1, isBot: true, name: "scout" });
    sim.give(bot.id, "thermal");
    bot.hand = slotItem(bot, SLOT.primary)!.uid;
    runTicks(sim, ticks(1));
    expect(wornIn(bot, EYES)!.on).toBe(true);
    expect(bot.flashlight).toBe(false);
  });
});
