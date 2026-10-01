/**
 * Bots and the freeze grenade (sim/bot-hazards.ts, sim/bot-lobs.ts): frost is a hazard — it slows whoever it chills —
 * so a patrolling bot walks round it and one standing in it walks out; a bot carrying a freeze grenade lobs it at a
 * group of foes and at a foe holding its spot (a camper, a gunner), never at one on the move, nor too close to itself;
 * and a bot without one thinks as before.
 */
import { describe, expect, test } from "bun:test";
import { startArea, type AreaEntity } from "../src/sim/areas/area";
import { harmful, hazardAt, hurts } from "../src/sim/bot-hazards";
import { THROW_STAGE } from "../src/sim/bot-grenades";
import { STATUSES } from "../src/sim/content";
import { statusAmount } from "../src/sim/damage/status";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import type { SimRules, Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { addAt, cmd, of, runTicks, type Logged } from "./sim-fixtures";

/** An open yard (x 1–24, y 1–9), two waypoints on its middle row either side. */
const YARD = parseMap({
  id: "test-bot-freeze-yard",
  name: "Bot freeze yard",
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
const frost = (sim: Sim, x: number, y: number, owner = -1, team = -1): AreaEntity => startArea(sim, "frost", { x, y, owner, team, item: "freeze-grenade", source: -1 });
const depth = (a: AreaEntity, s: Soldier): number => a.radius - Math.hypot(s.x - a.x, s.y - a.y);

/** Foes that stand where they are, facing the bot (their commands each tick: none). */
const stand = (...foes: Soldier[]) => (): ReadonlyMap<number, ReturnType<typeof cmd>> => new Map(foes.map((f) => [f.id, cmd({ aimAngle: Math.PI })]));

/** A bot with a freeze grenade at (x, y) facing east. */
function lobber(sim: Sim, x: number, y: number): Soldier {
  const bot = addAt(sim, x, y, { team: 0, isBot: true, aim: 0 });
  sim.give(bot.id, "freeze-grenade");
  return bot;
}

const lobsOf = (log: readonly Logged[], bot: Soldier) => of(log, "throw").filter((e) => e.soldierId === bot.id && e.kind === "freeze-grenade");

describe("bots keep out of frost", () => {
  test("its chill is harmful: it slows; a frost of an enemy's is a hazard, a friend's (friendly fire off) is not", () => {
    expect(harmful(STATUSES.get("chilled"))).toBe(true);
    expect(harmful(STATUSES.get("spotted"))).toBe(false);
    const sim = make({ botsAi: false });
    const bot = addAt(sim, 3.5, 4.5, { team: 0, isBot: true });
    const friend = addAt(sim, 3.5, 8.5, { team: 0 });
    const foe = addAt(sim, 20.5, 8.5, { team: 1 });
    const ours = frost(sim, 8, 4.5, friend.id, friend.team);
    const theirs = frost(sim, 16, 4.5, foe.id, foe.team);
    runTicks(sim, ticks(1));
    expect([hurts(sim, ours, bot), hurts(sim, theirs, bot)]).toEqual([false, true]);
    expect(hazardAt(sim, bot, 16, 4.5)?.id).toBe(theirs.id);
  });

  test("a patrolling bot walks round frost on its way, never into it; one standing in it walks out", () => {
    const sim = make();
    const bot = addAt(sim, 3.5, 4.5, { team: 0, isBot: true, aim: 0 });
    const a = frost(sim, 13, 4.5);
    a.duration = 60;
    let deepest = -Infinity;
    for (let i = 0; i < ticks(9); i++) {
      runTicks(sim, 1);
      deepest = Math.max(deepest, depth(a, bot));
    }
    expect(deepest).toBeLessThan(0.1);
    expect(statusAmount(bot, "chilled")).toBe(0);
    const sim2 = make();
    const inside = addAt(sim2, 12.5, 4.5, { team: 0, isBot: true });
    const b = frost(sim2, 12.8, 4.7);
    b.duration = 60;
    runTicks(sim2, ticks(4));
    expect(depth(b, inside)).toBeLessThan(0);
  });
});

describe("bots lob the freeze grenade", () => {
  test("at a group: two foes within 3.5 m of each other, 11 m off — thrown at their middle", () => {
    const sim = make();
    const bot = lobber(sim, 4.5, 4.5);
    const a = addAt(sim, 15.5, 3.8, { team: 1, aim: Math.PI });
    const b = addAt(sim, 15.5, 5.6, { team: 1, aim: Math.PI });
    const log = runTicks(sim, ticks(5), stand(a, b));
    expect(lobsOf(log, bot)).toHaveLength(1);
    const burst = of(log, "burst").find((e) => e.ownerId === bot.id);
    expect(burst).toBeDefined();
    expect(Math.hypot(burst!.x - 15.5, burst!.y - 4.7)).toBeLessThan(2.5);
    expect(bot.bot!.throwStage).toBe(THROW_STAGE.None);
  });

  test("at a camper: a lone foe that holds its spot for 3 s; never one on the move", () => {
    const sim = make();
    const bot = lobber(sim, 4.5, 4.5);
    const camper = addAt(sim, 15.5, 4.5, { team: 1, aim: Math.PI });
    const early = runTicks(sim, ticks(2.2), stand(camper));
    expect(lobsOf(early, bot)).toHaveLength(0);
    const later = runTicks(sim, ticks(3), stand(camper));
    expect(lobsOf(later, bot)).toHaveLength(1);

    const sim2 = make();
    const bot2 = lobber(sim2, 4.5, 4.5);
    const runner = addAt(sim2, 15.5, 2.5, { team: 1, aim: Math.PI });
    // It paces up and down the yard, never 1.5 m from where it was for long.
    const log = runTicks(sim2, ticks(6), (i) => new Map([[runner.id, cmd({ moveY: Math.floor(i / 50) % 2 === 0 ? 1 : -1, aimAngle: Math.PI })]]));
    expect(lobsOf(log, bot2)).toHaveLength(0);
  });

  test("never at a foe too close (its own frost): a group 4 m off is left alone", () => {
    const sim = make();
    const bot = lobber(sim, 9.5, 4.5);
    const a = addAt(sim, 13.5, 3.8, { team: 1, aim: Math.PI });
    const b = addAt(sim, 13.5, 5.2, { team: 1, aim: Math.PI });
    expect(lobsOf(runTicks(sim, ticks(4), stand(a, b)), bot)).toHaveLength(0);
  });

  test("a bot without one: no lob, its brain's watch untouched", () => {
    const sim = make();
    const bot = addAt(sim, 4.5, 4.5, { team: 0, isBot: true, aim: 0 });
    const a = addAt(sim, 15.5, 3.8, { team: 1, aim: Math.PI });
    const b = addAt(sim, 15.5, 5.6, { team: 1, aim: Math.PI });
    const log = runTicks(sim, ticks(4), stand(a, b));
    expect(of(log, "throw").filter((e) => e.soldierId === bot.id)).toHaveLength(0);
    expect([bot.bot!.campId, bot.bot!.campTime, bot.bot!.lobbing]).toEqual([-1, 0, false]);
  });
});
