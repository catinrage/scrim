/**
 * The registry of match rules (sim/match-rules/defs.ts) and what everyone who shows or takes one asks of it: which
 * rules a mode offers, what each is by default there (the mode's own: its rules over the game's, its knobs), how a
 * value is checked, written, printed and stepped, and what a set of values makes of a match — rules for the sim and
 * knobs for its mode (`ruleParts`). Three views read it and nothing else: the menu's setup and Host a game
 * (ui/shell/rules.ts), the dedicated server's flags and configuration (server/config.ts, server/rule-flags.ts), the
 * console's variables (client/config/defs-rules.ts).
 *
 * A rule is a field of the sim's rules (a `setRules` action changes it in play: a tick-stamped, logged input) or a knob
 * of the mode's (fixed when the match is made, part of its recipe): either way a replay plays it again.
 *
 * Pure.
 */
import { Registry } from "../registry";
import { gameSpawnProtection } from "../spawn-guard";
import { DEFAULT_RULES, type SimRules } from "../state";
import { knobTakes, modes, type GameModeDef, type ModeOptions } from "../teams/mode-registry";
import { RULE_DEFS } from "./defs";
import type { MatchRuleDef, RuleFormat, RuleValue, RuleValues } from "./types";

export * from "./types";

export const MATCH_RULES = new Registry<MatchRuleDef>("match rule").add(...RULE_DEFS);

/** Rule `id`, or undefined. */
export const ruleById = (id: string): MatchRuleDef | undefined => MATCH_RULES.find(id);

/** Its flag's name on the server's command line: "friendly-fire" (`--friendly-fire=1`). */
export const flagOf = (def: Pick<MatchRuleDef, "id">): string => def.id.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** Its console variable: "mp.friendly_fire" (CS2D's `mp_friendlyfire`). */
export const variableOf = (def: Pick<MatchRuleDef, "id">): string => `mp.${def.id.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)}`;

/** The rule whose flag is `flag` (without its dashes), or undefined. */
export const ruleOfFlag = (flag: string): MatchRuleDef | undefined => MATCH_RULES.all.find((d) => flagOf(d) === flag);

/** The rule whose console variable is `name` — "mp.spectate", or its other name, "mp_forcecamera" (any case) — or undefined. */
export function ruleOfVariable(name: string): MatchRuleDef | undefined {
  const n = name.trim().toLowerCase();
  return MATCH_RULES.all.find((d) => variableOf(d) === n || d.alias?.toLowerCase() === n);
}

/** The label of value `v` of rule `def` (its `labels`, from its `min`), or undefined: it has none for it. */
const labelOf = (def: MatchRuleDef, v: number): string | undefined => (Number.isInteger(v) ? def.labels?.[v - (def.min ?? 0)] : undefined);

/** The value of rule `def` whose label is `text` — whole ("team only") or its first word ("team") — or undefined. */
function labelled(def: MatchRuleDef, text: string): number | undefined {
  const i = def.labels?.findIndex((l) => l.toLowerCase() === text || l.toLowerCase().split(" ")[0] === text) ?? -1;
  return i < 0 ? undefined : i + (def.min ?? 0);
}

const modeOf = (mode: string | GameModeDef): GameModeDef | undefined => (typeof mode === "string" ? modes()[mode] : mode);

/** The knob of `mode` rule `def` is there (null: it lands on the rules, or the mode has none of it). */
function knobOf(def: MatchRuleDef, mode: GameModeDef): string | null {
  return def.option !== undefined && mode.options !== undefined && Object.hasOwn(mode.options, def.option) ? def.option : null;
}

/** Is rule `def` offered in `mode`: its lists allow it, the tools it needs are the mode's, and it lands somewhere there? */
export function offered(def: MatchRuleDef, mode: string | GameModeDef): boolean {
  const m = modeOf(mode);
  if (!m) return false;
  if (def.only && !def.only.includes(m.id)) return false;
  if (def.except?.includes(m.id)) return false;
  if (def.tools && m.tools === false) return false;
  return knobOf(def, m) !== null || def.rule !== undefined;
}

/** The rules `mode` offers, in the registry's order; `hosted`: only those the host's to set. */
export const rulesOf = (mode: string | GameModeDef, hosted = false): MatchRuleDef[] => MATCH_RULES.all.filter((d) => (!hosted || d.host) && !d.id.startsWith("test-") && offered(d, mode));

/** The rules a match of `mode` plays with when nobody says otherwise: the game's, its mode's over them, its spawn protection. */
export const modeRules = (mode: GameModeDef): SimRules => ({ ...DEFAULT_RULES, ...mode.rules, spawnProtection: gameSpawnProtection(mode) });

/** A knob's value as the rule holds it (÷ its factor). */
const fromKnob = (def: MatchRuleDef, v: number): number => v / (def.factor ?? 1);

/** Rule `def` as a match of `mode` has it in play: its knob (`modeOptions`: the mode's own under what was given) or its field of `rules`. */
export function ruleNow(def: MatchRuleDef, mode: string | GameModeDef, rules: Readonly<SimRules>, modeOptions: ModeOptions): RuleValue {
  const m = modeOf(mode);
  const knob = m ? knobOf(def, m) : null;
  if (knob !== null) return fromKnob(def, modeOptions[knob] ?? m!.options![knob]!);
  return rules[def.rule!] as RuleValue;
}

/** Rule `def`'s default in `mode` (offered there): the mode's knob, else its rules' field. */
export function ruleDefault(def: MatchRuleDef, mode: string | GameModeDef): RuleValue {
  const m = modeOf(mode);
  if (!m) return def.rule !== undefined ? (DEFAULT_RULES[def.rule] as RuleValue) : 0;
  return ruleNow(def, m, modeRules(m), m.options ?? {});
}

/** Does a change of rule `def` take in play in `mode` (a field of the rules, not read only at the start)? Else from the next match. */
export function liveIn(def: MatchRuleDef, mode: string | GameModeDef): boolean {
  const m = modeOf(mode);
  return m !== undefined && knobOf(def, m) === null && def.rule !== undefined && def.startOnly !== true;
}

/** The knob of `mode` rule `def` lands on (its `options` key), or null: it lands on the rules, or the mode has none of it. */
export const knobIn = (def: MatchRuleDef, mode: string | GameModeDef): string | null => {
  const m = modeOf(mode);
  return m ? knobOf(def, m) : null;
};

/**
 * When a change of rule `def` in play takes effect in `mode` (a server's `mp.*`): "now" — a field of the rules (a
 * `setRules` action), or a knob the mode's clock re-reads (`GameModeDef.retunes`); "round" — a knob the mode takes at
 * its next round (Strike's); "match" — from the next match (a rule read only as a match is made, a knob the mode takes
 * no other way).
 */
export function ruleTakes(def: MatchRuleDef, mode: string | GameModeDef): "now" | "round" | "match" {
  const m = modeOf(mode);
  if (!m) return "match";
  const knob = knobOf(def, m);
  if (knob !== null) return knobTakes(m, knob);
  return def.rule !== undefined && def.startOnly !== true ? "now" : "match";
}

const roundTo = (v: number, step: number, min: number): number => (step > 0 ? Math.round((min + Math.round((v - min) / step) * step) * 1e6) / 1e6 : v);

/** `raw` as rule `def` holds it — a switch's boolean; a number within its bounds, on its grain — or undefined: none of its. */
export function ruleValue(def: MatchRuleDef, raw: unknown): RuleValue | undefined {
  if (def.type === "toggle") return typeof raw === "boolean" ? raw : undefined;
  if (typeof raw !== "number" || !Number.isFinite(raw)) return undefined;
  const min = def.min ?? 0;
  const max = def.max ?? Number.MAX_SAFE_INTEGER;
  return Math.min(max, Math.max(min, roundTo(Math.min(max, Math.max(min, raw)), def.step ?? 0, min)));
}

const YES = new Set(["1", "on", "true", "yes"]);
const NO = new Set(["0", "off", "false", "no"]);

/** What `text` writes for rule `def` ("on", "0", "45", "50%"), or undefined: nothing of its. A number out of bounds is held to them. */
export function parseRule(def: MatchRuleDef, text: string): RuleValue | undefined {
  const t = text.trim().toLowerCase();
  if (def.type === "toggle") return YES.has(t) ? true : NO.has(t) ? false : undefined;
  // (A rule whose 0 is none — no limit, no clock — takes the word for none too: `mp.timelimit none`, `--time-limit=off`.)
  if (def.zero !== undefined && (isNoneWord(t) || t === def.zero.toLowerCase())) return ruleValue(def, 0);
  const named = labelled(def, t);
  if (named !== undefined) return ruleValue(def, named);
  const percent = def.format === "percent" && t.endsWith("%");
  const body = percent ? t.slice(0, -1).trim() : t.replace(/^\$/, "");
  if (body === "" || !/^-?\d*\.?\d+$/.test(body)) return undefined;
  return ruleValue(def, percent ? Number(body) / 100 : Number(body));
}

/** The words for none that a limit takes as its 0 (`parseRule`; a server's `--minutes=none`). */
export const NONE_WORDS: ReadonlySet<string> = new Set(["none", "off", "no", "inf", "infinite", "infinity", "unlimited", "∞"]);

/** Is `text` a word for none (NONE_WORDS, whatever its case and the space round it)? */
export const isNoneWord = (text: string): boolean => NONE_WORDS.has(text.trim().toLowerCase());

/** A value as a flag or a variable takes it back: "1" / "0", or the number. */
export const ruleText = (def: MatchRuleDef, v: RuleValue): string => (def.type === "toggle" ? (v ? "1" : "0") : String(v));

const UNITS: Readonly<Record<RuleFormat, (v: number) => string>> = {
  seconds: (v) => `${v} sec`,
  minutes: (v) => `${v} min`,
  percent: (v) => `${Math.round(v * 100)} %`,
  times: (v) => `×${v}`,
  money: (v) => `$${v}`,
  rate: (v) => `${v} hp/s`,
  count: (v) => String(v),
};

/** A value as the menu prints it: "On", "45 s", "10 min", "50 %", "×1.5", "$800", "10 hp/s"; a zero that means none says so. */
export function formatRule(def: MatchRuleDef, v: RuleValue): string {
  if (def.type === "toggle") return v ? "On" : "Off";
  const n = Number(v);
  // (0 is "none" where the rule says what it means: no limit, no clock, buying all round.)
  if (n === 0 && def.zero !== undefined) return def.zero;
  // (A number that is a choice says which: "Team only".)
  const label = labelOf(def, n);
  if (label !== undefined) return label;
  return UNITS[def.format ?? "count"](n);
}

/** What rule `def` takes, in words: "on or off", "0 s to 60 s", "0 (Everyone), 1 (Team only) or 2 (None)". */
export function takesOf(def: MatchRuleDef): string {
  if (def.type === "toggle") return "on or off";
  if (def.labels) {
    const each = def.labels.map((l, i) => `${i + (def.min ?? 0)} (${l})`);
    return `${each.slice(0, -1).join(", ")} or ${each[each.length - 1]}`;
  }
  return `${UNITS[def.format ?? "count"](def.min ?? 0)} to ${UNITS[def.format ?? "count"](def.max ?? 0)}`;
}

/** Rule `def` stepped by `dir` from `v` (the menu's arrows): a switch flips; a number goes to its next stop that way (held at its ends). */
export function stepRule(def: MatchRuleDef, v: RuleValue, dir: 1 | -1): RuleValue {
  if (def.type === "toggle") return !v;
  const n = Number(v);
  const stops = def.stops;
  if (stops && stops.length > 0) {
    const next = dir > 0 ? stops.find((s) => s > n + 1e-9) : [...stops].reverse().find((s) => s < n - 1e-9);
    return next ?? n;
  }
  return ruleValue(def, n + dir * (def.step ?? 1)) ?? n;
}

/** Can rule `def` step `dir` from `v` (a switch always; a number not past its last stop or bound)? */
export const canStep = (def: MatchRuleDef, v: RuleValue, dir: 1 | -1): boolean => def.type === "toggle" || stepRule(def, v, dir) !== v;

/** The values `raw` names that are rules (by id), each as its rule holds it; what is not is left out. */
export function cleanRuleValues(raw: unknown): Record<string, RuleValue> {
  const out: Record<string, RuleValue> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    const def = ruleById(id);
    const v = def ? ruleValue(def, value) : undefined;
    if (v !== undefined) out[id] = v;
  }
  return out;
}

/** What a match's rules and its mode's knobs are made of. */
export interface RuleParts {
  readonly rules: Partial<SimRules>;
  readonly modeOptions: Record<string, number>;
}

/**
 * What `values` make of a match of `mode`: each rule it offers, as a field of the sim's rules or a knob of the mode's
 * (× its factor). A rule the mode does not offer, an id no rule has, a value none of its: left out.
 */
export function ruleParts(mode: string | GameModeDef, values: RuleValues): RuleParts {
  const m = modeOf(mode);
  const rules: Record<string, RuleValue> = {};
  const modeOptions: Record<string, number> = {};
  if (!m) return { rules, modeOptions };
  for (const [id, raw] of Object.entries(values)) {
    const def = ruleById(id);
    if (!def || !offered(def, m)) continue;
    const v = ruleValue(def, raw);
    if (v === undefined) continue;
    const knob = knobOf(def, m);
    if (knob !== null) modeOptions[knob] = Number(v) * (def.factor ?? 1);
    else rules[def.rule!] = v;
  }
  return { rules: rules as Partial<SimRules>, modeOptions };
}

/** Of `values`, those that differ from `mode`'s defaults and that it offers (what a setup or a host need say). */
export function changedRules(mode: string | GameModeDef, values: RuleValues): Record<string, RuleValue> {
  const out: Record<string, RuleValue> = {};
  for (const [id, v] of Object.entries(values)) {
    const def = ruleById(id);
    if (def && offered(def, mode) && v !== ruleDefault(def, mode)) out[id] = v;
  }
  return out;
}
