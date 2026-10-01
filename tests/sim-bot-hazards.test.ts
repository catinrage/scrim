/**
 * Bots keep out of fire and gas (ROADMAP Phases 4–5; sim/bot-hazards.ts): a patrolling bot walks round a burning
 * pool on its way, never into it; one standing in a fire walks out of it at once; one in a toxic cloud without a mask
 * leaves it, one with a gas mask pulls it on and is not dosed; a fire that cannot hurt it (a friend's, friendly fire
 * off) is no hazard; and with nothing burning bots think exactly as before (the golden master holds it too).
 */
import { describe, expect, test } from "bun:test";
import { AREA, startArea, type AreaEntity } from "../src/sim/areas/area";
import { hazardAt, hazardGrid, hurts, steerClear } from "../src/sim/bot-hazards";
import { botGrid } from "../src/sim/bot-nav";
import { statusOf } from "../src/sim/damage/status";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import type { SimRules, Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { addAt, cmd, runTicks } from "./sim-fixtures";

/** An open yard (x 1–24, y 1–9), two waypoints on its middle row either side. */
const YARD = parseMap({
  id: "test-hazard-yard",
  name: "Hazard yard",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHH",
    "HA.......................H",
    "H........................H",
    "H........................H",
    "H..w..................w..H",
    "H........................H",
    "H........................H",
    "H........................H",
    "H........................H",
    "H.......................BH",
    "HHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
});

const make = (rules: Partial<SimRules> = {}): Sim => new Sim(YARD, { seed: 9, rules: { botsAi: true, botsFire: false, friendlyFire: false, ...rules } });
const ticks = (s: number): number => Math.round(s / TICK_DT);
const fire = (sim: Sim, def: string, x: number, y: number, owner = -1, team = -1): AreaEntity => startArea(sim, def, { x, y, owner, team, item: "test", source: -1 });

/** How deep inside area `a` soldier `s` is (m past its rim; negative outside). */
const depth = (a: AreaEntity, s: Soldier): number => a.radius - Math.hypot(s.x - a.x, s.y - a.y);

describe("bots keep out of fire", () => {
  test("a patrolling bot walks round a burning pool on its way, never into it, and gets past it", () => {
    const sim = make();
    const bot = addAt(sim, 3.5, 4.5, { team: 0, isBot: true, aim: 0 });
    // A burning pool across its way to the far waypoint, lasting the walk.
    const pool = fire(sim, "fire", 13, 4.5);
    pool.duration = 60;
    let deepest = -Infinity;
    let farthest = bot.x;
    for (let i = 0; i < ticks(9); i++) {
      runTicks(sim, 1);
      deepest = Math.max(deepest, depth(pool, bot));
      farthest = Math.max(farthest, bot.x);
    }
    expect(deepest).toBeLessThan(0.1);
    expect(statusOf(bot, "burning")).toBeUndefined();
    expect(farthest).toBeGreaterThan(pool.x + pool.radius);
  });

  test("a bot standing in a fire walks straight out of it", () => {
    const sim = make();
    const bot = addAt(sim, 12.5, 4.5, { team: 0, isBot: true });
    const pool = fire(sim, "fire", 12.8, 4.7);
    pool.duration = 60;
    runTicks(sim, ticks(1.2));
    expect(depth(pool, bot)).toBeLessThan(0);
    expect(bot.hp).toBeGreaterThan(80);
  });

  test("a fire that cannot hurt it — a friend's, friendly fire off — is no hazard; an enemy's is", () => {
    const sim = make();
    const bot = addAt(sim, 3.5, 4.5, { team: 0, isBot: true });
    const friend = addAt(sim, 3.5, 8.5, { team: 0 });
    const foe = addAt(sim, 20.5, 8.5, { team: 1 });
    const ours = fire(sim, "fire", 8, 4.5, friend.id, friend.team);
    const theirs = fire(sim, "fire", 16, 4.5, foe.id, foe.team);
    // Swollen to its size.
    runTicks(sim, ticks(1), () => new Map([[bot.id, cmd()]]));
    expect(hurts(sim, ours, bot)).toBe(false);
    expect(hurts(sim, theirs, bot)).toBe(true);
    expect(hazardAt(sim, bot, 8, 4.5)).toBeNull();
    expect(hazardAt(sim, bot, 16, 4.5)?.id).toBe(theirs.id);
  });
});

describe("bots keep out of gas", () => {
  test("without a mask a bot leaves the cloud; with its mask on the gas is no hazard to it, and does not take", () => {
    const sim = make({ botsAi: false });
    const bare = addAt(sim, 12.5, 3.5, { team: 0, isBot: true });
    const masked = addAt(sim, 12.5, 5.5, { team: 0, isBot: true });
    sim.give(masked.id, "gas-mask");
    runTicks(sim, ticks(1.2), (i) => new Map([[masked.id, cmd(i === 0 ? { equip: 0 } : {})]]));
    expect(masked.items.find((it) => it.def === "gas-mask")?.on).toBe(true);
    const cloud = fire(sim, "gas", 12.5, 4.5);
    cloud.age = cloud.duration * 0.3;
    runTicks(sim, 1);
    expect(hazardAt(sim, bare, bare.x, bare.y)?.id).toBe(cloud.id);
    expect(hazardAt(sim, masked, masked.x, masked.y)).toBeNull();
    // The bots think again: the bare one leaves, the masked one stays unhurt (its mask stays on while it is in gas).
    sim.dispatch({ type: "setRules", rules: { botsAi: true } });
    runTicks(sim, ticks(2.5));
    const a = sim.world.all(AREA).find((x) => x.id === cloud.id)!;
    expect(Math.hypot(bare.x - a.x, bare.y - a.y)).toBeGreaterThan(a.radius - 0.5);
    expect(masked.hp).toBe(100);
    expect(statusOf(masked, "gassed")).toBeUndefined();
  });
});

describe("with nothing hurting about, bots are as they were", () => {
  test("the grid is the grid itself, and the move the move", () => {
    const sim = make();
    const bot = addAt(sim, 3.5, 4.5, { team: 0, isBot: true });
    const base = botGrid(sim.map);
    expect(hazardGrid(sim, bot, base)).toBe(base);
    const move = { x: 1, y: 0 };
    expect(steerClear(sim, bot, bot.bot!, move)).toBe(move);
    // A smoke cloud hurts nobody: still nothing to keep out of.
    startArea(sim, "smoke", { x: 6, y: 4.5, owner: -1, team: -1, item: "smoke", source: -1 });
    expect(hazardGrid(sim, bot, base)).toBe(base);
    expect(steerClear(sim, bot, bot.bot!, move)).toBe(move);
    void cmd;
  });
});
