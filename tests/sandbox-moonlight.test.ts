/**
 * The sandbox's moonlight (client/sky.ts, settings.moonlight) and the dark's
 * rule it drives (sim/dark-sight.ts, `rules.gloom`): the moon and the night
 * sky's ambient scale with it, the day never changes, dusk and dawn blend; on a
 * dark night a soldier past the dark-sight range is seen only when lit — by
 * bots, by team sight and by the player's fog of war alike.
 */
import { describe, expect, test } from "bun:test";
import { DEFAULT_SETTINGS, type SandboxSettings } from "../src/client/settings";
import { darkness, FULL_MOON, gloomAt, moonScale, skyAt, STARLIGHT, TIME_PRESETS } from "../src/client/sky";
import { Visibility } from "../src/client/visibility";
import { visibleEnemy } from "../src/sim/bot-senses";
import { applyStatus } from "../src/sim/damage/status";
import { DARK_SIGHT, darkSightRange, litNow, seesInDark, stepLight } from "../src/sim/dark-sight";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import type { SimRules, Soldier } from "../src/sim/state";
import { teamSees } from "../src/sim/team-sight";
import { pickPrefs, sanitizePrefs } from "../src/ui/prefs";
import { sandboxStatus } from "../src/ui/format";
import { addAt, runTicks } from "./sim-fixtures";
import { headlessGame } from "./game-fixtures";
import { PHYS, PHYS_DEF } from "./sim-yards";
import { addCloud } from "./world-fixtures";

const NIGHT = TIME_PRESETS.night;
const MOONLESS: Partial<SimRules> = { gloom: 1, dark: 1, botsAi: false, botFlashlights: false };

/** The physics yard (open sand along y 1–2), a moonless night unless `rules` say otherwise. */
const yard = (rules: Partial<SimRules> = MOONLESS): Sim => new Sim(PHYS, { seed: 5, rules });

/** A bot at (2.5, 1.5) facing east and an enemy `d` m east of it, standing still. */
function pair(sim: Sim, d: number): { bot: Soldier; enemy: Soldier } {
  const bot = addAt(sim, 2.5, 1.5, { team: 0, isBot: true, aim: 0 });
  const enemy = addAt(sim, 2.5 + d, 1.5, { team: 1, aim: Math.PI });
  return { bot, enemy };
}

describe("the moonlight's sky", () => {
  test("a full moon is the night as it always was, and the day never changes with the moon", () => {
    for (let h = 0; h < 24; h += 0.5) expect(skyAt(h, undefined, FULL_MOON)).toEqual(skyAt(h));
    for (const h of [7, 9.5, 12, 15.5, 18, 19.2]) expect(skyAt(h, undefined, 0)).toEqual(skyAt(h));
    expect(DEFAULT_SETTINGS.moonlight).toBe(FULL_MOON);
  });

  test("no moon: the moon, the night sky and its bounce are a faint starlight; the dark is still night for the lamps", () => {
    const full = skyAt(NIGHT);
    const none = skyAt(NIGHT, undefined, 0);
    for (let i = 0; i < 3; i++) {
      expect(none.sunColor[i]).toBeCloseTo(full.sunColor[i]! * STARLIGHT, 9);
      expect(none.skyColor[i]).toBeCloseTo(full.skyColor[i]! * STARLIGHT, 9);
      expect(none.groundColor[i]).toBeCloseTo(full.groundColor[i]! * STARLIGHT, 9);
    }
    const half = skyAt(NIGHT, undefined, 0.5);
    expect(half.sunColor[2]).toBeGreaterThan(none.sunColor[2]!);
    expect(half.sunColor[2]).toBeLessThan(full.sunColor[2]!);
    expect(darkness(NIGHT)).toBeCloseTo(1, 1);
    expect(moonScale(NIGHT, 0)).toBeCloseTo(STARLIGHT, 9);
    expect(moonScale(12, 0)).toBe(1);
  });

  test("dusk and dawn blend into the darker night, with no jump anywhere in the day", () => {
    const dusk = skyAt(19.7, undefined, 0).skyColor[2]!;
    expect(dusk).toBeLessThan(skyAt(19.7).skyColor[2]!);
    expect(dusk).toBeGreaterThan(skyAt(NIGHT, undefined, 0).skyColor[2]!);
    const step = 0.01;
    for (let h = 0; h < 24; h += step) {
      const a = skyAt(h, undefined, 0);
      const b = skyAt(h + step, undefined, 0);
      for (let i = 0; i < 3; i++) {
        expect(Math.abs(a.sunColor[i]! - b.sunColor[i]!)).toBeLessThan(0.05);
        expect(Math.abs(a.skyColor[i]! - b.skyColor[i]!)).toBeLessThan(0.01);
      }
    }
  });

  test("the gloom the sim gets: none by day or under a full moon, whole on a moonless night", () => {
    expect(gloomAt(12, 0)).toBe(0);
    expect(gloomAt(19.2, 0)).toBeCloseTo(0, 9);
    expect(gloomAt(NIGHT, 1)).toBe(0);
    expect(gloomAt(NIGHT, 0)).toBe(1);
    expect(gloomAt(NIGHT, 0.5)).toBeCloseTo(0.5, 9);
    // In the game the sim derives it from the hour and the moon the panel asks for (M3.2).
    const gloomOf = (settings: Partial<SandboxSettings>): number => headlessGame({ map: PHYS_DEF, bots: [0, 0], settings }).game.sim.rules.gloom;
    expect(gloomOf({})).toBe(0);
    expect(gloomOf({ timeOfDay: NIGHT, moonlight: 0 })).toBe(1);
    expect(gloomOf({ timeOfDay: 12, moonlight: 0 })).toBe(0);
  });

  test("remembered like the other settings, and shown in the sandbox status only below a full moon", () => {
    expect(pickPrefs({ ...DEFAULT_SETTINGS, moonlight: 0.35 }).moonlight).toBe(0.35);
    expect(sanitizePrefs({ moonlight: 3 }).moonlight).toBe(1);
    expect(sanitizePrefs({ moonlight: -1 }).moonlight).toBe(0);
    expect(sandboxStatus(DEFAULT_SETTINGS).some((t) => t.startsWith("Moonlight"))).toBe(false);
    expect(sandboxStatus({ ...DEFAULT_SETTINGS, moonlight: 0.4 })).toContain("Moonlight 40 %");
  });
});

describe("the dark's rule", () => {
  test("the dark-sight range: none by day or under the moon, DARK_SIGHT.near with no moon, farther as it grows", () => {
    expect(darkSightRange({ gloom: 0 })).toBe(Number.POSITIVE_INFINITY);
    expect(darkSightRange({ gloom: 1 })).toBe(DARK_SIGHT.near);
    expect(darkSightRange({ gloom: 0.5 })).toBe(DARK_SIGHT.near * 2);
    expect(darkSightRange({ gloom: 0.1 })).toBe(Number.POSITIVE_INFINITY);
  });

  test("a bot sees an unlit enemy only within the dark-sight range; any night lighter than that, as before", () => {
    const sim = yard();
    const { bot, enemy } = pair(sim, 10);
    runTicks(sim, 1);
    expect(enemy.lit).toBe(false);
    expect(visibleEnemy(sim, bot)).toBeNull();
    enemy.x = 2.5 + DARK_SIGHT.near - 0.5;
    runTicks(sim, 1);
    expect(visibleEnemy(sim, bot)?.id).toBe(enemy.id);
    // Under the full moon (the default) the far one is seen.
    const moon = yard({ ...MOONLESS, gloom: 0 });
    const far = pair(moon, 10);
    runTicks(moon, 1);
    expect(visibleEnemy(moon, far.bot)?.id).toBe(far.enemy.id);
  });

  test("lit: its own flashlight, a muzzle flash (not a suppressed one), burning", () => {
    const sim = yard();
    const { bot, enemy } = pair(sim, 10);
    enemy.flashlight = true;
    runTicks(sim, 1);
    expect(enemy.lit).toBe(true);
    expect(visibleEnemy(sim, bot)?.id).toBe(enemy.id);
    enemy.flashlight = false;
    enemy.sinceShot = 0;
    expect(litNow(sim, enemy)).toBe(true);
    enemy.sinceShot = DARK_SIGHT.muzzle;
    expect(litNow(sim, enemy)).toBe(false);
    sim.give(enemy.id, "mp5sd");
    enemy.sinceShot = 0;
    expect(litNow(sim, enemy)).toBe(false);
    enemy.sinceShot = 10;
    applyStatus(sim, enemy, "burning", 1, { by: -1, source: "fire" });
    expect(litNow(sim, enemy)).toBe(true);
  });

  test("lit: someone's flashlight beam on it, a flare's or a fire's light, a lamp's pool — never through a wall", () => {
    // Bots carry their lights on (as at night: they press F until the rule agrees).
    const sim = yard({ ...MOONLESS, botFlashlights: true });
    const { bot, enemy } = pair(sim, 10);
    bot.flashlight = true;
    runTicks(sim, 1);
    expect(enemy.lit).toBe(true);
    expect(visibleEnemy(sim, bot)?.id).toBe(enemy.id);
    bot.aim = Math.PI / 2;
    expect(litNow(sim, enemy)).toBe(false);
    bot.flashlight = false;
    addCloud(sim, { def: "flare", x: enemy.x + 2, y: enemy.y + 1 });
    expect(litNow(sim, enemy)).toBe(true);
    // A lantern (L) at (2.5, 2.5): its pool reaches 3.45 m (4.6 × DARK_SIGHT.lamp), not through the wall at x 4–5.
    const lamp = new Sim(parseMap({ id: "test-lamp", name: "Lamp", map: ["HHHHHHHHHHHH", "H...H.....AH", "H.L.H......H", "H..........H", "H.........BH", "HHHHHHHHHHHH"] }), { seed: 1, rules: MOONLESS });
    const near = addAt(lamp, 3.5, 3.5, { team: 1 });
    const walled = addAt(lamp, 5.5, 1.5, { team: 1 });
    const far = addAt(lamp, 6.5, 3.5, { team: 1 });
    stepLight(lamp);
    expect([near.lit, walled.lit, far.lit]).toEqual([true, false, false]);
  });

  test("night vision sees in the dark", () => {
    const sim = yard();
    const { bot, enemy } = pair(sim, 10);
    sim.give(bot.id, "night-vision");
    runTicks(sim, 1);
    expect(visibleEnemy(sim, bot)).toBeNull();
    const nv = bot.items.find((i) => i.def === "night-vision")!;
    nv.on = true;
    expect(seesInDark(bot)).toBe(true);
    expect(visibleEnemy(sim, bot)?.id).toBe(enemy.id);
  });

  test("team sight follows it: the radar has an unlit enemy only in range or lit", () => {
    const sim = yard();
    const me = addAt(sim, 2.5, 1.5, { team: 0, aim: 0 });
    const enemy = addAt(sim, 12.5, 1.5, { team: 1, aim: 0 });
    runTicks(sim, 1);
    expect(teamSees(sim.state, 0, enemy.id)).toBe(false);
    enemy.flashlight = true;
    runTicks(sim, 1);
    expect(teamSees(sim.state, 0, enemy.id)).toBe(true);
    // The enemy, facing away with its light on, does not see the player in the dark.
    expect(teamSees(sim.state, 1, me.id)).toBe(false);
  });

  test("the player's fog of war: the same rule, told which soldier (no moon, fog on)", () => {
    const sim = yard();
    const me = addAt(sim, 2.5, 1.5, { team: 0, aim: 0 });
    const enemy = addAt(sim, 12.5, 1.5, { team: 1, aim: Math.PI });
    runTicks(sim, 1);
    const vis = new Visibility();
    const look = (fogOfWar = true) => {
      sim.dispatch({ type: "setRules", rules: { fogOfWar } });
      vis.update(sim, me.id);
      return vis.canSeeSoldier(enemy.x, enemy.y, undefined, enemy.id);
    };
    expect(look()).toBe(false);
    expect(vis.canSeeSoldier(enemy.x, enemy.y)).toBe(true);
    expect(look(false)).toBe(true);
    enemy.flashlight = true;
    runTicks(sim, 1);
    expect(look()).toBe(true);
    enemy.flashlight = false;
    runTicks(sim, 1);
    enemy.x = 6.5;
    expect(look()).toBe(true);
  });

  test("by default nothing changes and nobody is lit; a dark fight is as deterministic as any", () => {
    const sim = yard({ botsAi: false });
    const { enemy } = pair(sim, 10);
    enemy.flashlight = true;
    runTicks(sim, 2);
    expect(enemy.lit).toBe(false);
    const fight = () => {
      const s = new Sim(PHYS, { seed: 9, rules: { gloom: 1, dark: 1, botFlashlights: true } });
      for (let i = 0; i < 3; i++) {
        addAt(s, 2.5, 3 + i * 3, { team: 0, isBot: true });
        addAt(s, 21.5, 3 + i * 3, { team: 1, isBot: true, aim: Math.PI });
      }
      runTicks(s, 64 * 6);
      return s.stateHash();
    };
    expect(fight()).toBe(fight());
  });
});
