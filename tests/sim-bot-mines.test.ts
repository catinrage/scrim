/**
 * Bots and the deployables (ROADMAP Phase 5; sim/bot-mines.ts,
 * sim/bot-grenades.ts): a bot on patrol carrying an AP mine plants one in a
 * choke point — a narrow passage — and walks on (not in the open); a bot
 * whose team knows an enemy tripwire in its way shoots it clear (a land mine
 * it does not: rounds pass it by); one walking past a known mine is pushed
 * wide of it; at night a bot that lost an enemy throws
 * its flare toward the spot. A bot with none of it thinks as before.
 */
import { describe, expect, test } from "bun:test";
import { chokeAt } from "../src/sim/bot-mines";
import { MINE, mines } from "../src/sim/deployables/mine";
import { WALL_Z } from "../src/sim/items/deploy";
import { teamBit } from "../src/sim/deployables/spotting";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import type { SimRules, Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { heardAt, lostAt } from "./bot-fixtures";
import { addAt, of, runTicks } from "./sim-fixtures";

/** A 3 m corridor between two rooms, waypoints at either end: the corridor is a choke point, the rooms are not. */
const CORRIDOR = parseMap({
  id: "test-corridor",
  name: "Corridor",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    "H......HHHHHHHHHHHHHHHH......H",
    "H......HHHHHHHHHHHHHHHH......H",
    "H.w....................w.....H",
    "H..........................A.H",
    "H.....................B......H",
    "H......HHHHHHHHHHHHHHHH......H",
    "H......HHHHHHHHHHHHHHHH......H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
});

const sim = (rules: Partial<SimRules> = {}): Sim =>
  new Sim(CORRIDOR, { seed: 3, rules: { godMode: true, botsCrouch: false, infiniteAmmo: true, botViewHalfWidth: 30, botViewHalfHeight: 12, ...rules } });

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

describe("choke points", () => {
  test("the corridor is one, walking along it; the rooms are not", () => {
    const s = sim();
    expect(chokeAt(s, 14.5, 4.5, 0)).toBe(true);
    expect(chokeAt(s, 3.5, 4.5, 0)).toBe(false);
    // Across the corridor (walking into its wall) it is no passage.
    expect(chokeAt(s, 14.5, 4.5, Math.PI / 2)).toBe(false);
  });
});

describe("a bot laying a mine", () => {
  test("on patrol with an AP mine, it plants one in the corridor and walks on", () => {
    const s = sim();
    const bot = addAt(s, 3.5, 4.5, { team: 1, isBot: true, name: "sapper", aim: 0 });
    s.give(bot.id, "ap-mine");
    const log = runTicks(s, ticks(30));
    const planted = of(log, "deploy");
    expect(planted.length).toBeGreaterThanOrEqual(1);
    const m = mines(s)[0]!;
    expect(m.owner).toBe(bot.id);
    // In the corridor (x 7..23), not in a room.
    expect(m.x).toBeGreaterThan(7);
    expect(m.x).toBeLessThan(23);
    // It walked on afterwards.
    expect(Math.hypot(bot.x - m.x, bot.y - m.y)).toBeGreaterThan(2);
  });

  test("it keeps to the mines' spacing: never within 4/3 m of another mine, anyone's", () => {
    const s = sim({ respawnDelay: 999 });
    const other = addAt(s, 27.5, 1.5, { team: 0, name: "other", aim: 0, primary: null });
    // An AT plate of the other side's in the corridor (only a vehicle sets it off), known to nobody but its side.
    const plate = MINE.deploy!(s, other, "at-mine", { x: 9.5, y: 4.5, z: 0, angle: 0 });
    other.alive = false;
    const bot = addAt(s, 3.5, 4.5, { team: 1, isBot: true, name: "sapper", aim: 0 });
    s.give(bot.id, "ap-mine");
    const log = runTicks(s, ticks(30));
    for (const d of of(log, "deploy")) expect(Math.hypot(d.x - plate.x, d.y - plate.y)).toBeGreaterThanOrEqual(4 / 3);
  });

  test("a bot carrying none plants nothing, and its brain's clock is untouched", () => {
    const s = sim();
    const bot = addAt(s, 3.5, 4.5, { team: 1, isBot: true, name: "rifleman", aim: 0 });
    runTicks(s, ticks(10));
    expect(mines(s)).toHaveLength(0);
    expect(bot.bot!.plantWait).toBe(0);
  });
});

/**
 * A bot of team 1 patrolling the corridor westward, and a mine of team 0's in its way, known to team 1 (or not): an AP
 * mine in the middle of the floor, or a tripwire on the north wall, its beam across the corridor.
 */
function mined(known: boolean, def: "ap-mine" | "tripwire" = "ap-mine"): { s: Sim; bot: Soldier; mineId: number } {
  const s = sim({ respawnDelay: 999 });
  const owner = addAt(s, 27.5, 1.5, { team: 0, name: "owner", aim: 0, primary: null });
  const at = def === "tripwire" ? { x: 14.5, y: 3.02, z: WALL_Z, angle: Math.PI / 2 } : { x: 14.5, y: 4.5, z: 0, angle: 0 };
  const m = MINE.deploy!(s, owner, def, at);
  // Its owner out of the picture (dead, not gone: a soldier who leaves takes its mines with it).
  owner.alive = false;
  owner.hp = 0;
  m.armIn = 0;
  if (known) m.seen |= teamBit(1);
  const bot = addAt(s, 22.5, 4.5, { team: 1, isBot: true, name: "walker", aim: Math.PI });
  bot.bot!.goalX = 2.5;
  bot.bot!.goalY = 3.5;
  return { s, bot, mineId: m.id };
}

describe("a mine in a bot's way", () => {
  test("a tripwire known to its team: the bot stops and shoots its box clear", () => {
    const { s, mineId } = mined(true, "tripwire");
    const log = runTicks(s, ticks(6));
    const hits = of(log, "mineHit");
    expect(hits.length).toBeGreaterThan(0);
    expect(of(log, "explode").some((e) => e.grenadeId === mineId)).toBe(true);
    // Shot, not crossed: its beam never tripped.
    expect(of(log, "mineTrip").filter((e) => e.entityId === mineId)).toHaveLength(0);
  });

  test("a land mine known to its team is not shot (rounds pass it by): the bot steers wide instead", () => {
    const { s, bot, mineId } = mined(true);
    const log = runTicks(s, ticks(6));
    expect(of(log, "mineHit")).toHaveLength(0);
    expect(of(log, "shot").filter((e) => e.soldierId === bot.id)).toHaveLength(0);
    // If it went off, the bot walked into it: never shot.
    if (of(log, "explode").some((e) => e.grenadeId === mineId)) expect(of(log, "mineTrip").some((e) => e.entityId === mineId)).toBe(true);
  });

  test("not known, the bot walks on into it", () => {
    const { s, mineId } = mined(false);
    const log = runTicks(s, ticks(6));
    expect(of(log, "mineTrip").some((e) => e.entityId === mineId)).toBe(true);
  });
});

describe("a flare at night", () => {
  test("a bot going to look for an enemy — one it lost, or only heard — throws its flare toward the spot at night; by day it does not", () => {
    const run = (dark: number, heard = false) => {
      const s = sim({ dark });
      const bot = addAt(s, 3.5, 4.5, { team: 1, isBot: true, name: "lighter", aim: 0 });
      s.give(bot.id, "flare");
      // A light hurts nobody: it goes where the bot is going to look, a sound's place too.
      if (heard) heardAt(s, bot, 16.5, 4.5);
      else lostAt(s, bot, 99, 16.5, 4.5);
      return of(runTicks(s, ticks(3)), "throw").filter((e) => e.kind === "flare");
    };
    expect(run(1)).toHaveLength(1);
    expect(run(1, true)).toHaveLength(1);
    expect(run(0)).toHaveLength(0);
  });
});
