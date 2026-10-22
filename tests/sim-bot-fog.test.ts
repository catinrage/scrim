/** Fog-off matches give bots the same unobscured picture as players, within their screen. */
import { describe, expect, test } from "bun:test";
import { visibleEnemy } from "../src/sim/bot-senses";
import { inLineOfFire } from "../src/sim/bot-stance";
import { canSee, canSeePoint } from "../src/sim/perception";
import { playerView, viewSeesSoldier } from "../src/sim/perception/player";
import { Sim } from "../src/sim/sim";
import type { SimRules } from "../src/sim/state";
import { teamSees } from "../src/sim/team-sight";
import { setBlind } from "./damage-fixtures";
import { addAt, of, runTicks, setRules } from "./sim-fixtures";
import { PHYS } from "./sim-yards";
import { addCloud } from "./world-fixtures";

const yard = (fogOfWar: boolean, rules: Partial<SimRules> = {}) => new Sim(PHYS, { seed: 11, rules: { fogOfWar, godMode: true, ...rules } });

describe("bots respect the fog-of-war rule", () => {
  test("fog off: an enemy behind the bot on its screen is acquired and fought", () => {
    const sim = yard(false);
    const bot = addAt(sim, 12.5, 2.5, { isBot: true });
    const foe = addAt(sim, 5.5, 2.5, { team: 1 });
    expect(viewSeesSoldier(sim, playerView(sim, bot.id), foe)).toBe(true);
    expect(visibleEnemy(sim, bot)?.id).toBe(foe.id);
    runTicks(sim, 1);
    expect([bot.bot!.mode, bot.bot!.targetId]).toEqual(["engage", foe.id]);
    expect(of(runTicks(sim, 90), "shot").some((e) => e.soldierId === bot.id)).toBe(true);
  });

  test("fog on: an enemy behind the bot still has to be noticed", () => {
    const sim = yard(true);
    const bot = addAt(sim, 12.5, 2.5, { isBot: true });
    addAt(sim, 5.5, 2.5, { team: 1 });
    expect(visibleEnemy(sim, bot)).toBeNull();
  });

  test("fog off: an enemy behind a wall is known, without firing into the wall", () => {
    const sim = yard(false);
    const bot = addAt(sim, 12.5, 6.5, { isBot: true });
    const foe = addAt(sim, 19.5, 6.5, { team: 1 });
    expect(viewSeesSoldier(sim, playerView(sim, bot.id), foe)).toBe(true);
    expect(canSee(sim, bot, foe)).toBe(true);
    expect(visibleEnemy(sim, bot)?.id).toBe(foe.id);
    expect(inLineOfFire(sim, bot, foe)).toBe(false);
    runTicks(sim, 1);
    expect([bot.bot!.mode, bot.bot!.targetId]).toEqual(["engage", foe.id]);
    expect(teamSees(sim.state, bot.team, foe.id)).toBe(true);
    bot.bot!.reactTimer = 0;
    expect(of(runTicks(sim, 12), "shot").filter((e) => e.soldierId === bot.id)).toHaveLength(0);
  });

  test("toggling fog changes bot and shared sight immediately", () => {
    const sim = yard(true);
    const bot = addAt(sim, 12.5, 6.5, { isBot: true });
    const foe = addAt(sim, 19.5, 6.5, { team: 1 });
    for (const fogOfWar of [true, false, true]) {
      setRules(sim, { fogOfWar });
      expect(canSee(sim, bot, foe)).toBe(!fogOfWar);
      expect(visibleEnemy(sim, bot)?.id ?? null).toBe(fogOfWar ? null : foe.id);
      expect(canSeePoint(sim, bot, foe.x, foe.y)).toBe(!fogOfWar);
    }
  });

  test.each(["dark", "weather", "smoke"] as const)("fog off lifts the %s sight restriction just as it does for players", (obscured) => {
    for (const fogOfWar of [true, false]) {
      const sim = yard(fogOfWar, obscured === "dark" ? { gloom: 1 } : obscured === "weather" ? { visibility: 2 } : {});
      const bot = addAt(sim, 12.5, 2.5, { isBot: true });
      const foe = addAt(sim, 19.5, 2.5, { team: 1 });
      foe.lit = false;
      if (obscured === "smoke") addCloud(sim, { x: 16.5, y: 2.5, age: 5, duration: 16.25, radius: 3.5 });
      expect(viewSeesSoldier(sim, playerView(sim, bot.id), foe)).toBe(!fogOfWar);
      expect(canSee(sim, bot, foe)).toBe(!fogOfWar);
      expect(visibleEnemy(sim, bot)?.id ?? null).toBe(fogOfWar ? null : foe.id);
    }
  });

  test("fog off still bounds enemies and points to the bot's screen", () => {
    const sim = yard(false);
    const bot = addAt(sim, 4.5, 2.5, { isBot: true });
    const foe = addAt(sim, 23.5, 2.5, { team: 1 });
    expect(canSee(sim, bot, foe)).toBe(false);
    expect(visibleEnemy(sim, bot)).toBeNull();
    expect(canSeePoint(sim, bot, foe.x, foe.y)).toBe(false);
  });

  test("fog off does not remove flashbang blindness", () => {
    const sim = yard(false);
    const bot = addAt(sim, 12.5, 2.5, { isBot: true });
    const foe = addAt(sim, 19.5, 2.5, { team: 1 });
    setBlind(bot, 0.6, 1);
    expect(canSee(sim, bot, foe)).toBe(false);
    expect(visibleEnemy(sim, bot)).toBeNull();
    expect(canSeePoint(sim, bot, foe.x, foe.y)).toBe(false);
    runTicks(sim, 1);
    expect(bot.bot!.mode).toBe("blind");
  });
});
