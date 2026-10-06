/**
 * The registry of match rules and its three views agree (sim/match-rules/): every rule is a row of the menu's setup in
 * every game that offers it (and of Host a game where it is the host's), a flag of the server, and a console variable
 * — each the same kind, with the same bounds and the same print, and a value said in any of them makes the same match.
 */
import { describe, expect, test } from "bun:test";
import { hostArgs } from "../desktop/host";
import { configOf, parseArgs, USAGE } from "../server/config";
import { formatSetting, SETTINGS } from "../src/client/config";
import { canStep, flagOf, formatRule, MATCH_RULES, ruleDefault, ruleParts, rulesOf, ruleText, stepRule, variableOf, type MatchRuleDef, type RuleValue } from "../src/sim/match-rules";
import { menuGames } from "../src/ui/shell/games";
import { adjustHost, defaultHost, hostRows, hostSetup } from "../src/ui/shell/host";
import { defaultSetup, setupRows } from "../src/ui/shell/setup";

/** A value of `def` that is not its default in `mode`. */
const other = (def: MatchRuleDef, mode: string): RuleValue => {
  const d = ruleDefault(def, mode);
  return canStep(def, d, 1) ? stepRule(def, d, 1) : stepRule(def, d, -1);
};

describe("one registry, three views", () => {
  const games = menuGames();

  test("the menu: each rule is a row of every listed game that offers it, printed as the registry prints it", () => {
    for (const def of MATCH_RULES.all) {
      const offering = games.filter((g) => rulesOf(g.id).includes(def));
      expect({ rule: def.id, games: offering.length > 0 }).toEqual({ rule: def.id, games: true });
      for (const g of offering) {
        const setup = { ...defaultSetup(g), variant: undefined, rulesOpen: true };
        const row = setupRows(setup, { ...g, variants: undefined }).find((r) => r.field === `rule:${def.id}`);
        expect({ rule: def.id, game: g.id, value: row?.value }).toEqual({ rule: def.id, game: g.id, value: formatRule(def, ruleDefault(def, g.id)) });
      }
    }
  });

  test("the server: each a flag, listed by --help, which makes what the registry makes of it", () => {
    for (const def of MATCH_RULES.all) {
      const mode = rulesOf("tdm").includes(def) ? "tdm" : games.find((g) => rulesOf(g.id).includes(def))!.id;
      const v = other(def, mode);
      const args = parseArgs([`--mode=${mode}`, `--${flagOf(def)}=${ruleText(def, v)}`]);
      expect({ rule: def.id, errors: args.errors }).toEqual({ rule: def.id, errors: [] });
      const { config, errors } = configOf(undefined, args.values);
      expect({ rule: def.id, errors }).toEqual({ rule: def.id, errors: [] });
      const parts = ruleParts(mode, { [def.id]: v });
      expect({ rule: def.id, rules: config.rules, knobs: config.modeOptions }).toEqual({ rule: def.id, rules: parts.rules, knobs: parts.modeOptions });
      expect(USAGE).toContain(`--${flagOf(def)}=`);
    }
  });

  test("the console: each a variable of the same kind, bounds and print", () => {
    for (const def of MATCH_RULES.all) {
      const v = SETTINGS.find(variableOf(def));
      expect({ rule: def.id, apply: v?.apply, rule2: v?.rule, type: v?.type, scope: v?.scope }).toEqual({ rule: def.id, apply: "rule", rule2: def.id, type: def.type === "toggle" ? "toggle" : "range", scope: "match" });
      if (def.type === "number") expect({ rule: def.id, min: v!.min, max: v!.max, step: v!.step }).toEqual({ rule: def.id, min: def.min, max: def.max, step: def.step });
      for (const value of def.type === "toggle" ? [true, false] : (def.stops ?? [def.min!])) expect({ rule: def.id, print: formatSetting(v!, value) }).toEqual({ rule: def.id, print: formatRule(def, value) });
    }
  });

  test("Host a game: the host's rules a row each, passed to its server as their flags", () => {
    for (const g of games.filter((x) => x.link)) {
      const draft = adjustHost(defaultHost(g), "rules", 1, undefined, g);
      const fields = hostRows(draft, g).flatMap((r) => (r.field.startsWith("rule:") ? [r.field.slice(5)] : []));
      expect({ game: g.id, rules: fields }).toEqual({ game: g.id, rules: rulesOf(g.id, true).map((d) => d.id) });
      // Every rule stepped once off its default: the server is told each, and makes the match the registry makes.
      let all = draft;
      for (const id of fields) all = adjustHost(all, `rule:${id}`, canStep(MATCH_RULES.get(id), ruleDefault(MATCH_RULES.get(id), g.id), 1) ? 1 : -1, undefined, g);
      const made = hostSetup(all, "Ada", g).setup!;
      const { config, errors } = configOf(undefined, parseArgs(hostArgs(made)).values);
      expect({ game: g.id, errors }).toEqual({ game: g.id, errors: [] });
      const parts = ruleParts(g.id, all.setup.rules ?? {});
      expect({ game: g.id, rules: config.rules, knobs: config.modeOptions }).toEqual({ game: g.id, rules: parts.rules, knobs: parts.modeOptions });
    }
  });
});
