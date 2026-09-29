/**
 * Bot tuning for Dust Yard's long sightlines (lead, M6): a bot never fires a
 * gun from beyond its reach (its hints' fireRange: ItemDef.bot); a Scattergun bot draws its
 * sidearm out there, keeps closing in, and takes the Scattergun back once the
 * target is well within its reach. Since bots see only what a player would
 * have on screen (sim/bot-senses.ts botView), "far" is the edge of that view:
 * 14 m east, beyond the Scattergun's 13 m reach.
 */
import { describe, expect, test } from "bun:test";
import { BOT } from "../src/sim/bots";
import { ITEMS } from "../src/sim/content";
import { Sim } from "../src/sim/sim";
import { TICK_DT } from "../src/sim/types";
import { addAt, handSlot, type Logged, of, runTicks } from "./sim-fixtures";
import { ARENA } from "./sim-yards";

/** How far a bot fires the Scattergun from (its hints). */
const SCATTERGUN_REACH = ITEMS.get("scattergun").bot!.fireRange;

function duel(seed: number): { sim: Sim; bot: number; foe: number; log: Logged[]; slots: number[]; dists: number[] } {
  const sim = new Sim(ARENA, { seed, rules: { godMode: true } });
  const bot = addAt(sim, 2.5, 2.5, { team: 1, isBot: true, name: "bot", primary: "scattergun", aim: 0 });
  const foe = addAt(sim, 16.5, 2.5, { team: 0, name: "target", aim: Math.PI });
  const log: Logged[] = [];
  const slots: number[] = [];
  const dists: number[] = [];
  for (let i = 0; i < Math.round(8 / TICK_DT); i++) {
    log.push(...runTicks(sim, 1));
    slots.push(handSlot(bot));
    dists.push(Math.hypot(foe.x - bot.x, foe.y - bot.y));
  }
  return { sim, bot: bot.id, foe: foe.id, log, slots, dists };
}

describe("bots on long sightlines", () => {
  test("a Scattergun bot draws its sidearm out of reach, closes in, and takes the Scattergun back", () => {
    for (const seed of [1, 2, 3]) {
      const { bot, log, slots, dists } = duel(seed);
      const shots = of(log, "shot").filter((e) => e.soldierId === bot);
      // Never a Scattergun shot from beyond its reach.
      for (const e of shots.filter((e) => e.weapon === "scattergun")) expect(dists[e.at - 1]!).toBeLessThanOrEqual(SCATTERGUN_REACH + 0.5);
      // The sidearm came out while the target was far, and fired.
      expect(slots.slice(0, 64).includes(1)).toBe(true);
      expect(shots.some((e) => e.weapon === "sidearm")).toBe(true);
      // It closed in and went back to the Scattergun.
      expect(Math.min(...dists)).toBeLessThan(SCATTERGUN_REACH * BOT.swapBack);
      expect(shots.some((e) => e.weapon === "scattergun")).toBe(true);
    }
  });

  test("a carbine bot keeps its carbine at the same range", () => {
    const sim = new Sim(ARENA, { seed: 4, rules: { godMode: true } });
    const bot = addAt(sim, 2.5, 1.5, { team: 1, isBot: true, name: "bot", primary: "carbine", aim: 0 });
    addAt(sim, 16.5, 1.5, { team: 0, name: "target", aim: Math.PI });
    const log = runTicks(sim, Math.round(3 / TICK_DT));
    expect(handSlot(bot)).toBe(0);
    expect(of(log, "shot").filter((e) => e.soldierId === bot.id && e.weapon === "carbine").length).toBeGreaterThan(0);
  });
});
