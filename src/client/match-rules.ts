/**
 * The match rules (sim/match-rules/) as a local match takes them: a setup's (ui/shell/rules.ts) or a page address's
 * (`?rules=friendly-fire:1,regen:1`; client/url-options.ts), the same way for both so the two agree.
 *
 * A rule that is also one of the world's settings the game asks the sim for (client/match-settings.ts RULE_SETTINGS:
 * friendly fire, infinite ammo, armour, the fog of war, sound pings) goes into the match's settings — the game's own
 * requests then ask for what the setup said, and never undo it —; every other goes into `GameOptions.rules`, which
 * the recipe turns into the sim's rules and the mode's knobs (client/match-recipe.ts, `ruleParts`).
 *
 * Pure.
 */
import { flagOf, parseRule, ruleById, ruleOfFlag, ruleParts, ruleText, type RuleParts, type RuleValue, type RuleValues } from "../sim/match-rules";
import { RULE_SETTINGS } from "./match-settings";
import type { SandboxSettings } from "./settings";

/** The world's settings the rule is (its field of the sim's rules is one of RULE_SETTINGS), or undefined. */
export function settingOfRule(id: string): keyof SandboxSettings | undefined {
  const key = ruleById(id)?.rule;
  return key !== undefined && (RULE_SETTINGS as readonly string[]).includes(key) ? (key as keyof SandboxSettings) : undefined;
}

/** What a set of rule values makes of a local match's options: settings for some, rules for the rest. */
export interface RulesPlan {
  readonly settings: Partial<SandboxSettings>;
  readonly rules: RuleValues;
}

/** `values` split as a local match takes them (see the header). */
export function rulesPlan(values: RuleValues): RulesPlan {
  const settings: Record<string, RuleValue> = {};
  const rules: Record<string, RuleValue> = {};
  for (const [id, v] of Object.entries(values)) {
    if (!ruleById(id)) continue;
    const field = settingOfRule(id);
    if (field) settings[field] = v;
    else rules[id] = v;
  }
  return { settings: settings as Partial<SandboxSettings>, rules };
}

/** The rules and knobs `values` make of a match of `mode` (the recipe's). */
export const recipeRules = (mode: string, values: RuleValues | undefined): RuleParts => ruleParts(mode, values ?? {});

/** Rule values as an address writes them: "friendly-fire:1,regen-delay:4" (each rule's flag, as the server's). */
export const rulesText = (values: RuleValues): string =>
  Object.entries(values)
    .flatMap(([id, v]) => {
      const def = ruleById(id);
      return def ? [`${flagOf(def)}:${ruleText(def, v)}`] : [];
    })
    .join(",");

/** What an address's `rules` says (an unknown rule, or a value none of its, is left out). */
export function readRulesText(text: string): Record<string, RuleValue> {
  const out: Record<string, RuleValue> = {};
  for (const part of text.split(",")) {
    const [flag, value] = part.split(":");
    const def = flag ? ruleOfFlag(flag.trim()) : undefined;
    const v = def && value !== undefined ? parseRule(def, value) : undefined;
    if (def && v !== undefined) out[def.id] = v;
  }
  return out;
}
