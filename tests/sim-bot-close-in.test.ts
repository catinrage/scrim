/**
 * A bot with only a blade, its foe across a long low wall it sees him over (sim/bot-close-in.ts): it takes the way
 * round the wall's end and cuts him, never squaring up to the cover as a gunner would. With a gun as well, a foe
 * across the wall within a chainsaw's charge is shot, not charged.
 */
import { describe, expect, test } from "bun:test";
import { held } from "../src/sim/items/inventory";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { addAt, cmd, of, runTicks, slotItem, SLOT, type Logged } from "./sim-fixtures";

/** 24 × 9 yard: a low wall (0.95 m) along row 4 from x 1 to 17, open at its east end. Spawns A and B. */
const ROWS = [
  "H".repeat(24),
  `HA${".".repeat(21)}H`,
  `H${".".repeat(22)}H`,
  `H${".".repeat(22)}H`,
  `H${"n".repeat(17)}${".".repeat(5)}H`,
  `H${".".repeat(22)}H`,
  `H${".".repeat(22)}H`,
  `H${".".repeat(21)}BH`,
  "H".repeat(24),
];
const YARD = parseMap({ id: "test-low-wall-yard", name: "Low wall yard", map: ROWS });

/** A bot (team 1) south of the wall, a human foe (god mode) 3 m north of it across the wall. */
function across(primary: string | null): { sim: Sim; bot: Soldier; foe: Soldier } {
  const sim = new Sim(YARD, { seed: 3, rules: { godMode: true, botsCrouch: false, botViewHalfWidth: 30, botViewHalfHeight: 12 } });
  const bot = addAt(sim, 5.5, 6, { team: 1, isBot: true, name: "bot", primary, aim: -Math.PI / 2 });
  const foe = addAt(sim, 5.5, 3, { team: 0, name: "foe", aim: Math.PI / 2 });
  return { sim, bot, foe };
}

function run(sim: Sim, foe: Soldier, seconds: number): Logged[] {
  const log: Logged[] = [];
  for (let i = 0; i < Math.round(seconds / TICK_DT); i++) log.push(...runTicks(sim, 1, () => new Map([[foe.id, cmd({ aimAngle: Math.PI / 2 })]])));
  return log;
}

describe("a blade across a low wall", () => {
  test("a bot with only a knife goes round the wall's end and cuts its foe", () => {
    const { sim, bot, foe } = across(null);
    Object.assign(slotItem(bot, SLOT.sidearm)!, { mag: 0, reserve: 0 });
    sim.state.rules.infiniteAmmo = false;
    const log = run(sim, foe, 12);
    expect(held(bot)!.def).toBe("knife");
    // Round the end (x 18+): it never stood its ground behind the wall.
    expect(of(log, "hit").filter((h) => h.attackerId === bot.id).length).toBeGreaterThan(0);
  });

  test("with a rifle and a chainsaw, a foe across the wall within the charge is shot, not charged", () => {
    const { sim, bot, foe } = across("carbine");
    sim.give(bot.id, "chainsaw");
    const log = run(sim, foe, 3);
    expect(held(bot)!.def).toBe("carbine");
    expect(of(log, "shot").filter((e) => e.soldierId === bot.id).length).toBeGreaterThan(0);
  });
});
