/**
 * The match rules as settings (sim/match-rules/: the registry, read here and nowhere copied): a variable each for the
 * console, `mp.<name>` as CS2D's `mp_friendlyfire` — `mp.friendly_fire on`, `mp.regen_delay 4`. Each is a rule of the
 * match (its operator's to set, never remembered), listed on no page (`match`: the console's alone), and applied as a
 * rule (client/config/apply.ts): asked of the match that runs — or, for one that is a field of the world's settings
 * too (friendly fire, the fog of war …), through that field, as the sandbox panel's and the settings page's switch is.
 *
 * Its default is the game's (the dedicated server's mode's, where it offers the rule; else the first mode's that does):
 * what a match of another mode starts with is that mode's own (the console says so).
 */
import { MATCH_RULES, offered, ruleDefault, ruleOfVariable, variableOf, type MatchRuleDef } from "../../sim/match-rules";
import { TEST_PREFIX } from "../../sim/registry";
import { modes } from "../../sim/teams/modes";
import { settingOfRule } from "../match-rules";
import { plain, settingById, type SettingDef } from "./registry";

/** The mode a rule's default is read from: Team Deathmatch (a server's by default) where it offers it, else the first that does. */
function homeMode(def: MatchRuleDef): string {
  if (offered(def, "tdm")) return "tdm";
  return Object.keys(modes()).find((m) => !m.startsWith(TEST_PREFIX) && offered(def, m)) ?? "tdm";
}

/** Rule `def`'s variable. */
export function ruleSetting(def: MatchRuleDef): SettingDef {
  const field = settingOfRule(def.id);
  return plain({
    id: variableOf(def),
    type: def.type === "toggle" ? "toggle" : "range",
    tab: "match",
    group: def.group,
    label: def.name,
    help: def.help,
    scope: "match",
    default: ruleDefault(def, homeMode(def)),
    remembered: false,
    apply: "rule",
    rule: def.id,
    field,
    min: def.min,
    max: def.max,
    step: def.step,
    format: def.type === "number" ? "number" : undefined,
  }) as SettingDef;
}

export const RULE_SETTINGS_DEFS: readonly SettingDef[] = MATCH_RULES.all.filter((d) => !d.id.startsWith(TEST_PREFIX)).map(ruleSetting);

/** The variable of the rule another name of which is `name` (its `alias`: "mp_forcecamera" is mp.spectate), or undefined. */
export function aliasedSetting(name: string): SettingDef | undefined {
  const def = ruleOfVariable(name);
  return def && def.alias?.toLowerCase() === name.trim().toLowerCase() ? settingById(variableOf(def)) : undefined;
}
