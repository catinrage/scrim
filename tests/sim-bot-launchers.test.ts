/**
 * Bots and launchers (sim/bot-launchers.ts; `BotHints.minRange`, `splash`):
 * a bot never fires a launcher point-blank — it takes its sidearm instead —,
 * fires it at range, takes it up over its rifle against a group (not against
 * one foe in the open), and minds the backblast: never with its back to a wall
 * (it steps off first) nor with a friend behind the tube.
 */
import { describe, expect, test } from "bun:test";
import { coneShare } from "../src/sim/items/backblast";
import { held } from "../src/sim/items/inventory";
import { launchClear } from "../src/sim/bot-launchers";
import { ITEMS } from "../src/sim/content";
import { Sim } from "../src/sim/sim";
import type { SimRules, Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { addAt, arm, of, raise, runTicks, type Logged } from "./sim-fixtures";
import { ARENA } from "./sim-yards";

/** The arena with a bot's screen wide enough to see across it; humans spared. */
const arena = (rules: Partial<SimRules> = {}, seed = 5): Sim =>
  new Sim(ARENA, { seed, rules: { godMode: true, botViewHalfWidth: 30, botViewHalfHeight: 12, botsCrouch: false, friendlyFire: false, ...rules } });

/** Run `seconds`, the listed foes standing still (a still command each tick); every event. */
function run(s: Sim, still: readonly Soldier[], seconds: number): Logged[] {
  return runTicks(s, Math.round(seconds / TICK_DT), () => new Map(still.map((f) => [f.id, { moveX: 0, moveY: 0, aimAngle: Math.PI, aimDist: 4, buttons: 0, slot: -1 }])));
}

/** A bot at (x, y) facing east with an RPG (and no rifle), a sidearm and a knife. */
function rpgBot(s: Sim, x: number, y = 2.5): Soldier {
  const bot = addAt(s, x, y, { team: 1, isBot: true, name: "bot", primary: null, aim: 0 });
  arm(s, bot, "rpg7");
  return bot;
}

const launches = (log: readonly Logged[], id: number) => of(log, "launch").filter((e) => e.soldierId === id);

describe("bots and launchers", () => {
  test("never point-blank: a foe 6 m off gets the sidearm, not the RPG", () => {
    const s = arena();
    const bot = rpgBot(s, 5.5);
    const foe = addAt(s, 11.5, 2.5, { team: 0, aim: Math.PI });
    const log = run(s, [foe], 3);
    expect(launches(log, bot.id)).toHaveLength(0);
    expect(of(log, "shot").filter((e) => e.soldierId === bot.id && e.weapon === "sidearm").length).toBeGreaterThan(0);
  });

  test("at range in the open it fires the RPG, and the rocket goes off by the foe", () => {
    const s = arena();
    const bot = rpgBot(s, 3.5);
    const foe = addAt(s, 25.5, 2.5, { team: 0, aim: Math.PI });
    const log = run(s, [foe], 3);
    const fired = launches(log, bot.id);
    expect(fired.length).toBeGreaterThan(0);
    expect(fired[0]!.item).toBe("rpg7");
    // It goes off by the foe (its aim wanders a little: on him, or the wall behind him, within its blast).
    const boom = of(log, "explode")[0];
    expect(boom).toBeDefined();
    expect(Math.hypot(boom!.x - foe.x, boom!.y - foe.y)).toBeLessThan(ITEMS.get("rpg7").bot!.splash!.radius + 1.5);
  });

  test("against a group it takes the RPG up over its rifle; against one foe in the open it keeps the rifle", () => {
    const group = arena();
    const bot = addAt(group, 4.5, 2.5, { team: 1, isBot: true, name: "bot", primary: "carbine", aim: 0 });
    arm(group, bot, "rpg7");
    raise(bot, "carbine");
    const foes = [addAt(group, 24.5, 1.8, { team: 0, aim: Math.PI }), addAt(group, 25.5, 2.9, { team: 0, aim: Math.PI }), addAt(group, 26.2, 1.5, { team: 0, aim: Math.PI })];
    const log = run(group, foes, 3);
    expect(launches(log, bot.id).length).toBeGreaterThan(0);
    const lone = arena();
    const bot2 = addAt(lone, 4.5, 2.5, { team: 1, isBot: true, name: "bot", primary: "carbine", aim: 0 });
    arm(lone, bot2, "rpg7");
    raise(bot2, "carbine");
    const foe = addAt(lone, 25.5, 2.5, { team: 0, aim: Math.PI });
    const log2 = run(lone, [foe], 3);
    expect(launches(log2, bot2.id)).toHaveLength(0);
    expect(of(log2, "shot").filter((e) => e.soldierId === bot2.id && e.weapon === "carbine").length).toBeGreaterThan(0);
    expect(held(bot2)?.def).toBe("carbine");
  });

  test("its back to a wall it holds its fire and steps off it: no rocket fired with the blast thrown back", () => {
    const s = arena();
    // Its back to the arena's west wall (its face at x 1).
    const bot = rpgBot(s, 1.36);
    const foe = addAt(s, 25.5, 2.5, { team: 0, aim: Math.PI });
    expect(launchClear(s, bot, ITEMS.get("rpg7"))).toBe("wall");
    const log = run(s, [foe], 4);
    const blasts = of(log, "backblast").filter((e) => e.soldierId === bot.id);
    expect(blasts.length).toBeGreaterThan(0);
    for (const b of blasts) expect(b.reflected).toBeLessThanOrEqual(0.05);
    expect(bot.x).toBeGreaterThan(2);
  });

  test("never with a friend in its backblast", () => {
    const s = arena();
    const bot = rpgBot(s, 6.5);
    const mate = addAt(s, 4.6, 2.5, { team: 1, aim: 0 });
    const foe = addAt(s, 26.5, 2.5, { team: 0, aim: Math.PI });
    expect(launchClear(s, bot, ITEMS.get("rpg7"))).toBe("friend");
    const log = run(s, [foe, mate], 4);
    for (const b of of(log, "backblast").filter((e) => e.soldierId === bot.id)) {
      expect(coneShare(b.x, b.y, Math.cos(b.angle), Math.sin(b.angle), b.arc, b.length, mate.x, mate.y, mate.radius)).toBe(0);
    }
  });

  test("the hints: launchers fight at range, never closer than their blast; today's guns have neither", () => {
    for (const id of ["rpg7", "m32"]) {
      const h = ITEMS.get(id).bot!;
      expect(h.role).toBe("fight");
      expect(h.minRange).toBeGreaterThan(5);
      expect(h.splash?.group).toBeGreaterThanOrEqual(2);
      expect(h.fireRange).toBeGreaterThan(h.range);
    }
    for (const id of ["carbine", "sidearm", "scattergun", "longshot"]) {
      expect(ITEMS.get(id).bot?.minRange).toBeUndefined();
      expect(ITEMS.get(id).bot?.splash).toBeUndefined();
    }
  });
});
