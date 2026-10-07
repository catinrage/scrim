/**
 * The registry of match rules (sim/match-rules/): well-formed data; every rule's default in every mode that offers it
 * is what a match of that mode plays with today (and saying every default changes nothing a match is made of); each
 * mode's limits (docs/plan D22: competitive Strike has no sandbox rules); values checked, read, printed and stepped.
 */
import { describe, expect, test } from "bun:test";
import { mapForMode } from "../src/maps";
import { canStep, flagOf, formatRule, liveIn, MATCH_RULES, offered, parseRule, ruleById, ruleDefault, ruleNow, ruleParts, rulesOf, ruleValue, stepRule, variableOf, type MatchRuleDef } from "../src/sim/match-rules";
import { createMatch } from "../src/sim/recipe";
import { DEFAULT_RULES } from "../src/sim/state";
import { modes } from "../src/sim/teams/modes";

const rule = (id: string): MatchRuleDef => ruleById(id)!;
const MODES = Object.keys(modes()).filter((m) => !m.startsWith("test-"));

describe("the rules as data", () => {
  test("each is named, helped, grouped, and lands somewhere real", () => {
    expect(MATCH_RULES.all.length).toBeGreaterThanOrEqual(25);
    for (const d of MATCH_RULES.all) {
      expect({ id: d.id, ok: /^[a-z][a-zA-Z]+$/.test(d.id) && d.name.length > 0 && /\.$/.test(d.help) }).toEqual({ id: d.id, ok: true });
      expect({ id: d.id, lands: d.rule !== undefined || d.option !== undefined }).toEqual({ id: d.id, lands: true });
      if (d.rule) expect({ id: d.id, kind: typeof DEFAULT_RULES[d.rule] }).toEqual({ id: d.id, kind: d.type === "toggle" ? "boolean" : "number" });
      if (d.type === "number") {
        expect({ id: d.id, ok: d.min! < d.max! && d.step! > 0 && d.format !== undefined }).toEqual({ id: d.id, ok: true });
        const stops = d.stops ?? [];
        expect({ id: d.id, sorted: stops.every((s, i) => i === 0 || s > stops[i - 1]!), within: stops.every((s) => ruleValue(d, s) === s) }).toEqual({ id: d.id, sorted: true, within: true });
      }
    }
  });

  test("a flag and a variable each, all different", () => {
    const flags = MATCH_RULES.all.map(flagOf);
    expect(new Set(flags).size).toBe(flags.length);
    expect([flagOf(rule("friendlyFire")), flagOf(rule("offscreenDamage")), variableOf(rule("friendlyFire")), variableOf(rule("regenDelay"))]).toEqual(["friendly-fire", "offscreen-damage", "mp.friendly_fire", "mp.regen_delay"]);
  });
});

describe("every default is today's game, in every mode", () => {
  for (const mode of MODES) {
    test(`${mode}: what a match plays with when nobody says otherwise, and saying it all again changes nothing`, () => {
      const map = mapForMode(mode);
      const plain = createMatch({ mode, map, bots: [], seed: 4 }).sim;
      const offeredHere = rulesOf(mode);
      expect(offeredHere.length).toBeGreaterThan(5);
      for (const d of offeredHere) {
        expect({ rule: d.id, now: ruleNow(d, mode, plain.rules, plain.modeOptions) }).toEqual({ rule: d.id, now: ruleDefault(d, mode) });
      }
      const all = Object.fromEntries(offeredHere.map((d) => [d.id, ruleDefault(d, mode)]));
      const parts = ruleParts(mode, all);
      const said = createMatch({ mode, map, bots: [], seed: 4, options: { rules: parts.rules, modeOptions: parts.modeOptions } }).sim;
      expect(said.stateHash()).toBe(plain.stateHash());
    });
  }
});

describe("each mode's limits", () => {
  test("competitive Strike: no infinite ammo, armour at spawn, fog off or tools; its practice has the tools; both their round's knobs", () => {
    const ids = (mode: string): string[] => rulesOf(mode).map((d) => d.id);
    for (const id of ["infiniteAmmo", "armour", "fogOfWar", "tools", "respawnDelay", "scoreLimit", "timeLimit"]) expect({ id, strike: ids("strike").includes(id) }).toEqual({ id, strike: false });
    for (const id of ["friendlyFire", "offscreenDamage", "regen", "roundsToWin", "freezeTime", "roundTime", "buyTime", "startMoney", "maxMoney"]) expect({ id, strike: ids("strike").includes(id) }).toEqual({ id, strike: true });
    expect(ids("strike-practice")).toContain("tools");
    expect(ids("strike-practice")).toContain("infiniteAmmo");
    expect(ruleDefault(rule("roundsToWin"), "strike")).toBe(13);
    expect(ruleDefault(rule("startMoney"), "strike-practice")).toBe(16000);
    expect(ruleDefault(rule("roundTime"), "strike-practice")).toBe(0);
  });

  test("a knob only where the mode has it; a respawn's wait where the rules or the mode's knob hold it", () => {
    expect(offered(rule("freezeTime"), "tdm")).toBe(false);
    expect(offered(rule("scoreLimit"), "sandbox")).toBe(false);
    expect([ruleDefault(rule("scoreLimit"), "tdm"), ruleDefault(rule("timeLimit"), "tdm"), ruleDefault(rule("scoreLimit"), "beacon")]).toEqual([25, 10, 200]);
    expect([ruleDefault(rule("respawnDelay"), "dm"), ruleDefault(rule("respawnDelay"), "tdm"), ruleDefault(rule("respawnDelay"), "ctf")]).toEqual([2, 3, 5]);
    expect(ruleParts("ctf", { respawnDelay: 8 })).toEqual({ rules: {}, modeOptions: { respawn: 8 } });
    expect(ruleParts("tdm", { respawnDelay: 8, timeLimit: 5, freezeTime: 3 })).toEqual({ rules: { respawnDelay: 8 }, modeOptions: { timeLimit: 300 } });
    expect(offered(rule("respawnDelay"), "strike")).toBe(false);
    expect([liveIn(rule("respawnDelay"), "tdm"), liveIn(rule("respawnDelay"), "ctf"), liveIn(rule("vehicles"), "sandbox"), liveIn(rule("timeLimit"), "tdm")]).toEqual([true, false, false, false]);
  });

  test("spawn protection's default is the game's (3 s), a mode's own where it has one", () => {
    expect([ruleDefault(rule("spawnProtection"), "tdm"), ruleDefault(rule("spawnProtection"), "strike"), ruleDefault(rule("spawnProtection"), "heist")]).toEqual([3, 0, 0]);
  });
});

describe("a value: checked, read, printed, stepped", () => {
  test("held to its bounds and grain; a switch a boolean", () => {
    expect([ruleValue(rule("regenRate"), 1000), ruleValue(rule("regenRate"), 7.4), ruleValue(rule("friendlyFire"), 1), ruleValue(rule("friendlyFire"), true)]).toEqual([100, 7, undefined, true]);
  });

  test("read as a flag or a variable writes it", () => {
    const ff = rule("friendlyFireScale");
    expect([parseRule(rule("friendlyFire"), "on"), parseRule(rule("friendlyFire"), "0"), parseRule(ff, "50%"), parseRule(ff, "0.25"), parseRule(ff, "lots"), parseRule(rule("startMoney"), "$1600")]).toEqual([true, false, 0.5, 0.25, undefined, 1600]);
  });

  test("printed as the menu shows it", () => {
    expect([formatRule(rule("friendlyFire"), false), formatRule(rule("regenDelay"), 5), formatRule(rule("timeLimit"), 10), formatRule(rule("timeLimit"), 0), formatRule(rule("regenCap"), 0.75), formatRule(rule("damageScale"), 1.5), formatRule(rule("startMoney"), 800), formatRule(rule("roundTime"), 0)]).toEqual([
      "Off",
      "5 sec",
      "10 min",
      "No limit",
      "75 %",
      "×1.5",
      "$800",
      "No clock",
    ]);
  });

  test("stepped through its stops, held at its ends", () => {
    const delay = rule("regenDelay");
    expect([stepRule(delay, 5, 1), stepRule(delay, 5, -1), stepRule(delay, 5.5, 1), stepRule(delay, 30, 1), stepRule(rule("regen"), false, 1)]).toEqual([6, 4, 6, 30, true]);
    expect([canStep(delay, 30, 1), canStep(delay, 30, -1), canStep(rule("regen"), true, 1)]).toEqual([false, true, true]);
  });
});
