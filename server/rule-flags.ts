/**
 * The match rules as a server takes them (sim/match-rules/: the registry): a flag each on the command line —
 * `--friendly-fire=1`, `--offscreen-damage=0`, `--regen=1 --regen-delay=4`, `--freeze-time=10` — and the configuration
 * file's `"rules"`, by each rule's id (`"friendlyFire": true`, `"regenDelay": 4`; a field of the sim's rules that is
 * no rule of the registry is taken as before, checked as a `setRules` action is). `--help` lists them all, with what
 * each takes and its default.
 *
 * What is wrong is said in a line, as for every other option: a value that is none of the rule's, a rule the mode
 * does not offer (Strike has no fog to lift: docs/plan D22).
 *
 * Pure.
 */
import { flagOf, formatRule, MATCH_RULES, offered, parseRule, ruleById, ruleDefault, ruleOfFlag, ruleParts, ruleValue, takesOf, type RuleParts, type RuleValue } from "../src/sim/match-rules";
import { cleanRules } from "../src/sim/rules-check";
import type { SimRules } from "../src/sim/state";
import { modeById } from "../src/sim/teams/modes";

/** The key a rule's flag sets among a command line's values. */
const KEY = "rule:";

/** The key of the command line's values flag `--name` sets when it is a rule's ("rule:friendlyFire"), or undefined. */
export function ruleFlagKey(flag: string): string | undefined {
  if (!flag.startsWith("--")) return undefined;
  const def = ruleOfFlag(flag.slice(2));
  return def ? `${KEY}${def.id}` : undefined;
}

/** Is flag `--name` a rule's switch (said alone, it means on)? */
export const ruleSwitch = (flag: string): boolean => ruleOfFlag(flag.slice(2))?.type === "toggle";

/** A word a switch may be given as its own argument (`--regen on`). */
export const switchWord = (word: string): boolean => ["1", "0", "on", "off", "true", "false", "yes", "no"].includes(word.toLowerCase());

/** Every rule's flag, what it takes and its default (the default mode's, or the mode's own), for `--help`. */
export function ruleUsage(defaultMode: string): string {
  const lines = MATCH_RULES.all
    .filter((d) => !d.id.startsWith("test-"))
    .map((d) => {
      const flag = `--${flagOf(d)}=${d.type === "toggle" ? "0|1" : "N"}`;
      const def = offered(d, defaultMode) ? `default ${formatRule(d, ruleDefault(d, defaultMode))}` : "the mode's own";
      return `  ${flag.padEnd(28)} ${d.name}: ${takesOf(d)}, ${def}. ${d.help}`;
    });
  return `Match rules (each also in the configuration file's "rules", by its name: "friendlyFire": true):\n${lines.join("\n")}`;
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** What a server's match is played with of the rules: the values given (by rule id), and what they make of it. */
export interface ReadRules extends RuleParts {
  /** The registry's rules given, each as it holds it. */
  readonly values: Readonly<Record<string, RuleValue>>;
  readonly errors: readonly string[];
}

/**
 * The rules of a match of `mode` from the configuration file's `"rules"` (`file`; undefined: none) and the command
 * line's values (`args`: a rule's flag under `rule:<id>`), the command line over the file — and what was wrong.
 */
export function readRules(mode: string, file: unknown, args: Readonly<Record<string, unknown>>): ReadRules {
  const errors: string[] = [];
  const values: Record<string, RuleValue> = {};
  let raw: Partial<SimRules> = {};
  const m = modeById(mode);
  // (A file's value is JSON — a switch's true, a number —; a command line's is text: "1", "off", "45".)
  const take = (id: string, given: unknown, where: string, text: boolean): void => {
    const def = ruleById(id)!;
    const v = text && typeof given === "string" ? parseRule(def, given) : ruleValue(def, given);
    if (v === undefined) errors.push(`${where}: ${JSON.stringify(given)} is not a rule's value (${def.name}: ${takesOf(def)})`);
    else if (!offered(def, m)) errors.push(`${where}: ${m.name} has no rule "${def.name}"`);
    else values[id] = v;
  };
  if (file !== undefined) {
    if (!isRecord(file)) errors.push("rules: not an object of rules");
    else {
      const rest: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(file)) {
        if (ruleById(key)) take(key, value, `rules.${key}`, false);
        else rest[key] = value;
      }
      // (A field of the sim's rules that is no rule of the registry: as a `setRules` action takes it.)
      raw = cleanRules(rest);
      for (const key of Object.keys(rest)) if (!Object.hasOwn(raw, key)) errors.push(`rules.${key}: ${JSON.stringify(rest[key])} is not a rule's value`);
    }
  }
  for (const [key, value] of Object.entries(args)) if (key.startsWith(KEY) && ruleById(key.slice(KEY.length))) take(key.slice(KEY.length), value, `--${flagOf(ruleById(key.slice(KEY.length))!)}`, true);
  const parts = ruleParts(m, values);
  return { values, rules: { ...raw, ...parts.rules }, modeOptions: parts.modeOptions, errors };
}
