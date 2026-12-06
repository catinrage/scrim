/**
 * A setup's Rules (the owner, 2026-10-07: "more match settings … much more customizable"): the match rules the game
 * offers (sim/match-rules/: the registry, never a list kept here), as rows under one more row of the setup that opens
 * and closes them — Play's setup and Host a game alike (setup.ts, host.ts). Closed by default: the setup reads as it
 * did, and its header says how many of them are changed.
 *
 * What a row shows is what the match would be played with: the value the player stepped to, else the game's own — its
 * form's knob (a short match's 7 rounds), its mode's rules, and for a local match what the player keeps of the rules
 * that are settings too (the fog of war, from the settings page; a hosted game's server keeps none of the page's).
 *
 * Pure and immutable, as the rest of the menu's model.
 */
import { canStep, formatRule, offered, ruleById, ruleDefault, rulesOf, stepRule, type MatchRuleDef, type RuleValue } from "../../sim/match-rules";
import { modeById } from "../../sim/teams/modes";
import type { GameEntry } from "./games";
import type { MatchSetup, SetupBaseline, SetupRow } from "./setup";

/** The header's field, and a rule's (`rule:<id>`). */
export const RULES_FIELD = "rules";
export type RuleField = typeof RULES_FIELD | `rule:${string}`;

/** The rule a row's field names, or undefined. */
export const ruleOfField = (field: string): MatchRuleDef | undefined => (field.startsWith("rule:") ? ruleById(field.slice("rule:".length)) : undefined);

/** The mode a setup is played as: its form's (a practice mode), its base mode (a custom script game), or its own id. */
function modeOfSetup(setup: Pick<MatchSetup, "mode" | "variant">, game: Pick<GameEntry, "variants" | "baseMode">): { readonly mode: string; readonly options: Readonly<Record<string, number>> } {
  const forms = game.variants ?? [];
  const form = forms.find((f) => f.id === setup.variant) ?? forms[0];
  return { mode: form?.mode ?? game.baseMode ?? setup.mode, options: form?.mode === undefined ? (form?.options ?? {}) : {} };
}

/**
 * Rule `def`'s value in the match `setup` would make if the player said nothing: its form's knob, the mode's own rules,
 * then — `base`, a local match — what the player keeps of a rule that is a setting too.
 */
export function setupDefault(def: MatchRuleDef, setup: Pick<MatchSetup, "mode" | "variant">, game: Pick<GameEntry, "variants" | "baseMode">, base?: Pick<SetupBaseline, "rules">): RuleValue {
  const { mode, options } = modeOfSetup(setup, game);
  if (def.option !== undefined && Object.hasOwn(options, def.option)) return options[def.option]! / (def.factor ?? 1);
  const own = def.rule !== undefined ? modeById(mode).rules?.[def.rule] : undefined;
  const kept = base?.rules?.[def.id];
  return own === undefined && kept !== undefined ? kept : ruleDefault(def, mode);
}

/** The rules `setup` offers (its mode's; `hosted`: those that are a host's to set). */
export const setupRules = (setup: Pick<MatchSetup, "mode" | "variant">, game: Pick<GameEntry, "variants" | "baseMode">, hosted: boolean): MatchRuleDef[] => rulesOf(modeOfSetup(setup, game).mode, hosted);

/** Rule `def` in `setup`: what the player stepped it to, else its default there. */
export const setupRule = (def: MatchRuleDef, setup: Pick<MatchSetup, "mode" | "variant" | "rules">, game: Pick<GameEntry, "variants" | "baseMode">, base?: Pick<SetupBaseline, "rules">): RuleValue =>
  setup.rules?.[def.id] ?? setupDefault(def, setup, game, base);

/** Of what the player stepped, the rules the setup's mode offers that differ from their defaults: what its match is told. */
export function changedOf(setup: Pick<MatchSetup, "mode" | "variant" | "rules">, game: Pick<GameEntry, "variants" | "baseMode">, base?: Pick<SetupBaseline, "rules">): Record<string, RuleValue> {
  const out: Record<string, RuleValue> = {};
  const { mode } = modeOfSetup(setup, game);
  for (const [id, v] of Object.entries(setup.rules ?? {})) {
    const def = ruleById(id);
    if (def && offered(def, mode) && v !== setupDefault(def, setup, game, base)) out[id] = v;
  }
  return out;
}

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`;

/** The Rules header's row, then — open — a row a rule (`hosted`: a host's; `base`: a local match's baseline). */
export function ruleRows(setup: MatchSetup, game: GameEntry, hosted: boolean, base?: Pick<SetupBaseline, "rules">): SetupRow[] {
  const rules = setupRules(setup, game, hosted);
  if (rules.length === 0) return [];
  const changed = Object.keys(changedOf(setup, game, base)).length;
  const head: SetupRow = { field: RULES_FIELD, label: "Rules", note: changed > 0 ? `${changed} changed` : "", value: setup.rulesOpen ? "Hide" : plural(rules.length, "rule"), less: true, more: true };
  if (!setup.rulesOpen) return [head];
  return [
    head,
    ...rules.map((def): SetupRow => {
      const v = setupRule(def, setup, game, base);
      const own = v === setupDefault(def, setup, game, base);
      return { field: `rule:${def.id}`, label: def.name, note: own ? "" : "changed", value: formatRule(def, v), less: canStep(def, v, -1), more: canStep(def, v, 1) };
    }),
  ];
}

/** `setup` with the Rules header or a rule's row stepped by `dir`; the same object when nothing changes. */
export function adjustRule<S extends MatchSetup>(setup: S, field: string, dir: 1 | -1, game: Pick<GameEntry, "variants" | "baseMode">, base?: Pick<SetupBaseline, "rules">): S {
  if (field === RULES_FIELD) return { ...setup, rulesOpen: !setup.rulesOpen };
  const def = ruleOfField(field);
  if (!def) return setup;
  const now = setupRule(def, setup, game, base);
  const next = stepRule(def, now, dir);
  if (next === now) return setup;
  const rules: Record<string, RuleValue> = { ...setup.rules, [def.id]: next };
  // (Back at its default it says nothing: the header counts what differs.)
  if (next === setupDefault(def, setup, game, base)) delete rules[def.id];
  return { ...setup, rules };
}
