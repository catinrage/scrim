/**
 * A setup's Rules in the main menu (ui/shell/rules.ts): closed by default under one header row; open, a row a rule the
 * game offers, each at the game's own value (its form's knob, its mode's rules, the fog of war the player keeps);
 * stepped, "changed" and counted; the plan and the address a setup makes agree, and the match is played with them; Host
 * a game offers the host's and passes those that differ as the server's flags.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import { optionsFromQuery } from "../src/client/url-options";
import { RANGE_DEF } from "./sim-fixtures";
import { flagOf, rulesOf, ruleById } from "../src/sim/match-rules";
import { menuGames, type GameEntry } from "../src/ui/shell/games";
import { adjustHost, defaultHost, hostRows, hostSetup } from "../src/ui/shell/host";
import { adjustSetup, baselineOf, defaultSetup, matchUrl, setupPlan, setupRows, type MatchSetup } from "../src/ui/shell/setup";
import { gamesToEnd } from "./game-fixtures";
import { hostArgs } from "../desktop/host";
import { configOf, parseArgs } from "../server/config";

const game = (id: string): GameEntry => menuGames().find((g) => g.id === id)!;
const step = (s: MatchSetup, g: GameEntry, field: string, dir: 1 | -1 = 1, times = 1): MatchSetup => {
  let out = s;
  for (let i = 0; i < times; i++) out = adjustSetup(out, field as never, dir, undefined, g);
  return out;
};
const row = (s: MatchSetup, g: GameEntry, field: string) => setupRows(s, g).find((r) => r.field === field);

describe("a setup's Rules", () => {
  test("closed by default: one header row, counting what the game offers; Enter or an arrow opens it", () => {
    const tdm = game("tdm");
    const s = defaultSetup(tdm);
    expect(setupRows(s, tdm).at(-1)).toEqual({ field: "rules", label: "Rules", note: "", value: `${rulesOf("tdm").length} rules`, less: true, more: true });
    const open = step(s, tdm, "rules");
    expect(open.rulesOpen).toBe(true);
    const rows = setupRows(open, tdm);
    expect(rows.filter((r) => r.field.startsWith("rule:")).map((r): string => r.field)).toEqual(rulesOf("tdm").map((d) => `rule:${d.id}`));
    expect(row(open, tdm, "rule:friendlyFire")).toMatchObject({ label: "Friendly fire", note: "", value: "Off" });
    expect(row(open, tdm, "rule:timeLimit")).toMatchObject({ value: "10 min" });
    expect(row(open, tdm, "rules")?.value).toBe("Hide");
    expect(step(open, tdm, "rules").rulesOpen).toBe(false);
  });

  test("a rule stepped says so, and the header counts it; stepped back to the game's own, it says nothing", () => {
    const tdm = game("tdm");
    const s = step(step(defaultSetup(tdm), tdm, "rules"), tdm, "rule:regen");
    expect(row(s, tdm, "rule:regen")).toMatchObject({ value: "On", note: "changed" });
    expect(row(s, tdm, "rules")?.note).toBe("1 changed");
    const delay = step(s, tdm, "rule:regenDelay", -1, 2);
    expect(row(delay, tdm, "rule:regenDelay")?.value).toBe("3 sec");
    expect(row(delay, tdm, "rules")?.note).toBe("2 changed");
    const back = step(delay, tdm, "rule:regenDelay", 1, 2);
    expect(back.rules).toEqual({ regen: true });
    // At an end a step changes nothing (the same object: the menu knocks).
    const most = step(s, tdm, "rule:regenRate", 1, 20);
    expect(adjustSetup(most, "rule:regenRate" as never, 1, undefined, tdm)).toBe(most);
  });

  test("each game's own: Strike's round, its short match's seven rounds; competitive Strike lifts no fog", () => {
    const strike = game("strike");
    const s = step(defaultSetup(strike), strike, "rules");
    expect([row(s, strike, "rule:roundsToWin")?.value, row(s, strike, "rule:freezeTime")?.value, row(s, strike, "rule:startMoney")?.value]).toEqual(["13", "15 sec", "$800"]);
    expect(row(s, strike, "rule:fogOfWar")).toBeUndefined();
    const short = step(s, strike, "variant");
    expect(row(short, strike, "rule:roundsToWin")?.value).toBe("7");
    const practice = step(short, strike, "variant");
    expect(row(practice, strike, "rule:tools")?.value).toBe("On");
    expect(row(practice, strike, "rule:roundTime")?.value).toBe("No clock");
  });

  test("the fog of war the player keeps is where its row starts, and it is not a change", () => {
    const tdm = game("tdm");
    const base = baselineOf({ ...DEFAULT_SETTINGS, fogOfWar: false });
    const s = adjustSetup(defaultSetup(tdm, base), "rules", 1, undefined, tdm, base);
    expect(setupRows(s, tdm, undefined, base).find((r) => r.field === "rule:fogOfWar")).toMatchObject({ value: "Off", note: "" });
  });
});

describe("what a setup's rules make of the match", () => {
  const games = gamesToEnd();
  afterEach(() => games.end());

  const changed = (): MatchSetup => {
    const tdm = game("tdm");
    let s = step(defaultSetup(tdm), tdm, "rules");
    for (const field of ["rule:friendlyFire", "rule:regen", "rule:offscreenDamage"] as const) s = step(s, tdm, field);
    return step(s, tdm, "rule:timeLimit", -1);
  };

  test("the plan: a rule that is a setting too in its settings, the rest its rules; the address says the same", () => {
    const tdm = game("tdm");
    const s = changed();
    const plan = setupPlan(s, tdm);
    expect(plan.settings).toMatchObject({ friendlyFire: true });
    expect(plan.rules).toEqual({ regen: true, offscreenDamage: false, timeLimit: 7 });
    const url = new URL(matchUrl("http://localhost/", s, tdm));
    expect(url.searchParams.get("rules")).toBe("friendly-fire:1,regen:1,offscreen-damage:0,time-limit:7");
    const read = optionsFromQuery(url.searchParams);
    expect(read.rules).toEqual(plan.rules);
    expect(read.settings).toMatchObject({ friendlyFire: true });
  });

  test("a match made from it plays with them", () => {
    const plan = setupPlan(changed(), game("tdm"));
    const { game: g } = games.make({ ...plan, map: { ...RANGE_DEF, modes: undefined } as never, bots: [0, 0] });
    const sim = g.authority;
    expect([sim.rules.friendlyFire, sim.rules.regen, sim.rules.offscreenDamage, sim.modeOptions.timeLimit]).toEqual([true, true, false, 420]);
  });
});

describe("Host a game's Rules", () => {
  test("the host's own, the game's defaults (a server keeps nothing of the page's), and those that differ go as flags", () => {
    const tdm = game("tdm");
    const draft = defaultHost(tdm, baselineOf({ ...DEFAULT_SETTINGS, fogOfWar: false }));
    const open = adjustHost(draft, "rules", 1, undefined, tdm);
    const rows = hostRows(open, tdm);
    expect(rows.filter((r) => r.field.startsWith("rule:")).length).toBe(rulesOf("tdm", true).length);
    expect(rows.find((r) => r.field === "rule:fogOfWar")?.value).toBe("On");
    const ff = adjustHost(open, "rule:friendlyFire", 1, undefined, tdm);
    const made = hostSetup(ff, "Ada", tdm);
    expect(made.setup?.rules).toEqual({ [flagOf(ruleById("friendlyFire")!)]: true });
    expect(hostSetup(draft, "Ada", tdm).setup?.rules).toBeUndefined();
  });

  test("Strike hosted: its rules reach its server, with competitive Strike's limits; its form's knobs are no change", () => {
    const strike = game("strike");
    let draft = adjustHost(defaultHost(strike), "rules", 1, undefined, strike);
    expect(hostRows(draft, strike).find((r) => r.field === "rule:fogOfWar")).toBeUndefined();
    for (const field of ["rule:friendlyFire", "rule:freezeTime"]) draft = adjustHost(draft, field as never, 1, undefined, strike);
    const competitive = hostSetup(draft, "Ada", strike).setup!;
    expect([competitive.mode, competitive.rules]).toEqual(["strike", { "friendly-fire": true, "freeze-time": 20 }]);
    const { config, errors } = configOf(undefined, parseArgs(hostArgs(competitive)).values);
    expect(errors).toEqual([]);
    expect([config.mode, config.rules.friendlyFire, config.modeOptions.freezeTime]).toEqual(["strike", true, 20]);
    // The short match: its 7 rounds are its own (the Match row's limit), not a rule changed.
    const short = adjustHost(draft, "variant", 1, undefined, strike);
    expect(hostRows(short, strike).find((r) => r.field === "rule:roundsToWin")).toMatchObject({ value: "7", note: "" });
    expect(hostSetup(short, "Ada", strike).setup).toMatchObject({ mode: "strike", limit: 7, rules: { "friendly-fire": true, "freeze-time": 20 } });
    // Practice: a mode of its own, which lifts the fog where the host says so.
    const practice = adjustHost(adjustHost(short, "variant", 1, undefined, strike), "rule:fogOfWar", 1, undefined, strike);
    const made = hostSetup(practice, "Ada", strike).setup!;
    expect([made.mode, made.rules?.["fog-of-war"]]).toEqual(["strike-practice", false]);
    expect(configOf(undefined, parseArgs(hostArgs(made)).values).errors).toEqual([]);
  });
});
