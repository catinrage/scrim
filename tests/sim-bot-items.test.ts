/**
 * Bots and their items' hints (foundation P3c.1, §3.5 "Bots"): the bots'
 * per-weapon tables moved onto the items (`ItemDef.bot`: the range a bot
 * likes, how far it opens fire from, its bursts, a blade's reach), and its
 * weapon choice runs over everything it carries — the best gun it can use at
 * the distance, today's hysteresis kept — raised through `Command.item`. With
 * today's guns nothing changed (the golden master's 90 s fight is identical);
 * these show items that are only data taking part.
 */
import { describe, expect, test } from "bun:test";
import { hintsOf } from "../src/sim/bot-arms";
import { CATEGORIES, ITEMS } from "../src/sim/content";
import { held } from "../src/sim/items/inventory";
import type { HitscanAction, ItemDef } from "../src/sim/items/types";
import { Sim } from "../src/sim/sim";
import type { SimRules, Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { addAt, arm, of, runTicks, slotItem, SLOT, type Logged } from "./sim-fixtures";
import { ARENA } from "./sim-yards";
import { withTestDefs } from "./test-defs";

const carbine = ITEMS.get("carbine");
/** A heavy gun bots fight with from up to 40 m, liking 20 m. */
const HEAVY: ItemDef = {
  ...carbine,
  id: "test-bots-heavy",
  name: "Test heavy gun",
  category: "heavy",
  bot: { range: 20, fireRange: 40, burst: [3, 5], role: "fight" },
};
/** A primary with no hints: bots never choose it. */
const { bot: _hints, ...unhinted } = carbine;
const MYSTERY: ItemDef = { ...unhinted, id: "test-bots-mystery", name: "Test gun without hints" };
/** A primary whose bursts are always two rounds. */
const PAIRS: ItemDef = {
  ...carbine,
  id: "test-bots-pairs",
  name: "Test gun that fires pairs",
  fire: { ...(carbine.fire as HitscanAction), trigger: { press: "press", rpm: 600 } },
  bot: { range: 12, fireRange: 60, burst: [2, 2], role: "fight" },
};
withTestDefs(ITEMS, HEAVY, PAIRS, MYSTERY);

/** The arena with a bot's screen wide enough to see across it; humans spared. */
const sim = (rules: Partial<SimRules> = {}, seed = 5): Sim =>
  new Sim(ARENA, { seed, rules: { godMode: true, botViewHalfWidth: 30, botViewHalfHeight: 12, botsCrouch: false, ...rules } });

/** A bot at (x, 2.5) facing east and a target at (tx, 2.5). */
function pair(s: Sim, x: number, tx: number, primary: string | null = "scattergun"): { bot: Soldier; foe: Soldier } {
  const bot = addAt(s, x, 2.5, { team: 1, isBot: true, name: "bot", primary, aim: 0 });
  const foe = addAt(s, tx, 2.5, { team: 0, name: "target", aim: Math.PI });
  return { bot, foe };
}

/** Run `seconds` with the target standing still, recording what the bot holds each tick. */
function watch(s: Sim, bot: Soldier, foe: Soldier, seconds: number): { log: Logged[]; held: string[] } {
  const log: Logged[] = [];
  const inHand: string[] = [];
  for (let i = 0; i < Math.round(seconds / TICK_DT); i++) {
    foe.x = Math.max(foe.x, bot.x + 1.5);
    log.push(...runTicks(s, 1, () => new Map([[foe.id, { moveX: 0, moveY: 0, aimAngle: Math.PI, aimDist: 4, buttons: 0, slot: -1 }]])));
    inHand.push(held(bot)?.def ?? "");
  }
  return { log, held: inHand };
}

describe("the hints are on the items", () => {
  test("today's weapons carry the numbers the bots' tables had; an item without hints fights with none", () => {
    const hints = (id: string) => ITEMS.get(id).bot;
    expect(hints("carbine")).toEqual({ range: 22, fireRange: 60, burst: [3, 6], role: "fight" });
    expect(hints("sidearm")).toEqual({ range: 14, fireRange: 30, burst: [2, 3], role: "fight" });
    expect(hints("scattergun")).toEqual({ range: 4, fireRange: 13, burst: [1, 1], role: "fight" });
    expect(hints("longshot")).toEqual({ range: 45, fireRange: 90, burst: [1, 1], role: "fight" });
    expect(hints("knife")).toEqual({ range: 0, fireRange: 60, burst: [1, 1], role: "fight", reach: 1.25 });
    // A grenade that hurts is thrown at a foe by a bot with nothing else (sim/bot-lobs.ts); the rest fight with none.
    expect(hints("he")).toEqual({ range: 11, fireRange: 18, burst: [1, 1], role: "grenade", minRange: 6 });
    for (const g of ["flash", "smoke"]) expect(hints(g)).toBeUndefined();
    expect(hintsOf(ITEMS.get("flash")).role).toBe("none");
  });
});

describe("the weapon choice, over everything carried", () => {
  test("the best gun for the distance: a heavy weapon out where the Scattergun cannot reach, raised by Command.item", () => {
    const s = sim();
    const { bot, foe } = pair(s, 2.5, 22.5);
    s.give(bot.id, HEAVY.id);
    arm(s, bot, "scattergun");
    const { log, held: inHand } = watch(s, bot, foe, 3);
    // 20 m: beyond the Scattergun's 13 m, within the heavy gun's 40 m (it ranks above the sidearm).
    expect(inHand.slice(0, 64)).toContain(HEAVY.id);
    expect(of(log, "switch").find((e) => e.soldierId === bot.id)?.slot).toBe(CATEGORIES.get("heavy").index);
    expect(of(log, "shot").some((e) => e.soldierId === bot.id && (e.weapon as string) === HEAVY.id)).toBe(true);
    expect(of(log, "shot").some((e) => e.soldierId === bot.id && e.weapon === "scattergun")).toBe(false);
  });

  test("close in, the primary is best again", () => {
    const s = sim();
    const { bot, foe } = pair(s, 2.5, 8.5);
    s.give(bot.id, HEAVY.id);
    const { held: inHand } = watch(s, bot, foe, 2);
    expect(inHand.at(-1)).toBe("scattergun");
  });

  test("a gun without hints is never a bot's weapon: it fights with its sidearm", () => {
    const s = sim();
    const { bot, foe } = pair(s, 2.5, 12.5, MYSTERY.id);
    expect(held(bot)!.def).toBe(MYSTERY.id);
    const { log, held: inHand } = watch(s, bot, foe, 3);
    expect(inHand.at(-1)).toBe("sidearm");
    expect(of(log, "shot").filter((e) => e.soldierId === bot.id).every((e) => e.weapon === "sidearm")).toBe(true);
  });

  test("with every gun dry it draws the knife, and strikes only within its hint's reach", () => {
    const s = sim({ infiniteAmmo: false });
    const { bot, foe } = pair(s, 2.5, 8.5);
    for (const slot of [SLOT.primary, SLOT.sidearm]) Object.assign(slotItem(bot, slot)!, { mag: 0, reserve: 0 });
    const log: Logged[] = [];
    const dists: number[] = [];
    for (let i = 0; i < Math.round(4 / TICK_DT); i++) {
      log.push(...runTicks(s, 1));
      dists.push(Math.hypot(foe.x - bot.x, foe.y - bot.y));
    }
    expect(held(bot)!.def).toBe("knife");
    const swings = of(log, "melee").filter((e) => e.soldierId === bot.id);
    expect(swings.length).toBeGreaterThan(0);
    for (const e of swings) expect(dists[e.at - 1]!).toBeLessThanOrEqual(ITEMS.get("knife").bot!.reach! + 0.1);
  });
});

describe("bursts from the hints", () => {
  test("a gun whose hints say two rounds a burst is fired two rounds at a time", () => {
    const s = sim({}, 9);
    const { bot, foe } = pair(s, 2.5, 12.5, PAIRS.id);
    const { log } = watch(s, bot, foe, 4);
    const shots = of(log, "shot").filter((e) => e.soldierId === bot.id).map((e) => e.at);
    expect(shots.length).toBeGreaterThanOrEqual(4);
    const bursts: number[][] = [[shots[0]!]];
    for (let i = 1; i < shots.length; i++) {
      if ((shots[i]! - shots[i - 1]!) * TICK_DT < 0.25) bursts.at(-1)!.push(shots[i]!);
      else bursts.push([shots[i]!]);
    }
    // Every burst but a last one cut short by the watch's end is exactly two rounds.
    for (const b of bursts.slice(0, -1)) expect(b.length).toBe(2);
  });
});
