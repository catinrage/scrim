/**
 * Integration (lead, M6 "Night"): bots switch their flashlights on at night.
 * The sim holds the rule (`rules.botFlashlights`); with an environment it
 * follows the sim's own hour (`flashlightsAt`, sim/daylight.ts; M3.2) — the
 * client asks for an hour, it pushes no rule.
 */
import { describe, expect, test } from "bun:test";
import { flashlightsAt } from "../src/client/game";
import { TIME_PRESETS } from "../src/client/sky";
import { DUST_YARD } from "../src/maps/dust-yard";
import { BUTTON, idleCommand, type Command } from "../src/sim/command";
import { parseMap } from "../src/sim/map-parser";
import { headlessGame } from "./game-fixtures";
import { Sim } from "../src/sim/sim";
import type { SimRules } from "../src/sim/state";

const MAP = parseMap(DUST_YARD);

function night(rules: Partial<SimRules> = {}): { sim: Sim; player: number; bots: number[]; toggles: { id: number; on: boolean }[] } {
  const sim = new Sim(MAP, { seed: 7, rules: { botFlashlights: true, godMode: true, ...rules } });
  const player = sim.addSoldier({ name: "Player", team: 0 }).id;
  const bots = [sim.addSoldier({ name: "Viper", team: 1, isBot: true }).id, sim.addSoldier({ name: "Hawk", team: 0, isBot: true }).id];
  const toggles: { id: number; on: boolean }[] = [];
  sim.events.on("flashlight", (e) => toggles.push({ id: e.soldierId, on: e.on }));
  return { sim, player, bots, toggles };
}

const step = (sim: Sim, n: number, commands: ReadonlyMap<number, Command> = new Map()): void => {
  for (let i = 0; i < n; i++) sim.step(commands);
};

describe("bots' flashlights follow the night rule", () => {
  for (const botsAi of [true, false]) {
    test(`on at night, off by day (AI ${botsAi ? "on" : "off"})`, () => {
      const { sim, player, bots, toggles } = night({ botsAi });
      step(sim, 2);
      for (const id of bots) expect(sim.soldier(id)!.flashlight).toBe(true);
      expect(sim.soldier(player)!.flashlight).toBe(false);
      expect(toggles.filter((t) => t.on).map((t) => t.id).sort()).toEqual([...bots].sort());
      sim.dispatch({ type: "setRules", rules: { botFlashlights: false } });
      step(sim, 3);
      for (const id of bots) expect(sim.soldier(id)!.flashlight).toBe(false);
      // Each light switched once each way: no flicker from a held button.
      expect(toggles.length).toBe(bots.length * 2);
    });
  }

  test("the player's flashlight stays on F: the rule never touches humans", () => {
    const { sim, player } = night();
    const f: Command = { ...idleCommand(0), buttons: BUTTON.Flashlight };
    step(sim, 1, new Map([[player, f]]));
    expect(sim.soldier(player)!.flashlight).toBe(true);
    step(sim, 1, new Map([[player, idleCommand(0)]]));
    sim.dispatch({ type: "setRules", rules: { botFlashlights: false } });
    step(sim, 4);
    expect(sim.soldier(player)!.flashlight).toBe(true);
    step(sim, 1, new Map([[player, f]]));
    expect(sim.soldier(player)!.flashlight).toBe(false);
  });

  test("a bot that respawns at night lights up again, and the rule is deterministic", () => {
    const run = (): number => {
      const { sim, bots } = night({ godMode: false });
      const viper = sim.soldier(bots[0]!)!;
      step(sim, 2);
      viper.flashlight = false; // as if a respawn had reset it
      step(sim, 2);
      expect(viper.flashlight).toBe(true);
      step(sim, 64 * 5);
      return sim.stateHash();
    };
    expect(run()).toBe(run());
  });
});

describe("the rule follows the time of day", () => {
  test("night and dusk light them; noon and golden hour do not", () => {
    expect(flashlightsAt(TIME_PRESETS.night)).toBe(true);
    expect(flashlightsAt(19.5)).toBe(true);
    expect(flashlightsAt(4)).toBe(true);
    expect(flashlightsAt(TIME_PRESETS.golden)).toBe(false);
    expect(flashlightsAt(TIME_PRESETS.noon)).toBe(false);
    expect(flashlightsAt(8)).toBe(false);
  });

  test("in the game it is the sim's own: the panel's hour is asked for, and the sim derives the rule", () => {
    const { game } = headlessGame({ map: DUST_YARD, settings: { timeOfDay: 0 } });
    expect(game.sim.state.env!.hour).toBe(0);
    expect(game.sim.rules.botFlashlights).toBe(true);
    game.settings.timeOfDay = 18;
    game.applySettings();
    expect(game.sim.state.env!.hour).toBe(18);
    expect(game.sim.rules.botFlashlights).toBe(false);
    // The hour written without a word (a scenario, the console) is asked for at the next frame.
    game.settings.timeOfDay = 1;
    expect(game.sim.rules.botFlashlights).toBe(false);
    game.advance(1 / 60, false);
    expect(game.sim.rules.botFlashlights).toBe(true);
  });
});
