/**
 * The console's variables (docs/plan/milestones/shell.md SH.5): the registry
 * of settings (client/config/registry.ts), each by its id. Typed alone, a
 * variable prints what it is, what it is by default, what it takes and its
 * help; with a value it is set — through the page's settings
 * (client/config/host.ts), as the settings page and the sandbox panel set it:
 * validated, kept when its definition is remembered, applied at once.
 *
 * A value is written the way the settings page prints it, or the way the
 * registry holds it: `audio.master 0.5`, `50%` or `50`; `env.hour 21.5`, `21:30`
 * or `night`; `rules.fog on`, `off` or `toggle`; `video.bloom high`;
 * `bind.fire mouse1 pad7`; and `default` for any of them.
 *
 * What is refused: a rule of the match (and every one of the sandbox's
 * tools) is its operator's to set — it travels as an action, which a server
 * takes from nobody else —; a tool is no part of a mode without the
 * sandbox's tools (docs/plan D22); and a value that is none of the setting's
 * is never guessed.
 */
import { BINDABLE, RESERVED, slotClass, type BindableAction } from "../../core/bindings";
import { formatNumber, formatSetting, settingValue, type SettingChoice, type SettingDef, type SettingValue } from "../config";
import type { ConsoleContext } from "./defs";
import type { Standing } from "./env";
import { keyToken } from "./key-names";
import { numberOf } from "./parse";
import { flagOf, liveIn, offered, ruleById, ruleDefault, takesOf, type MatchRuleDef } from "../../sim/match-rules";

/** Is `def` one of the sandbox's tools: what its panel lists (the registry's `sandbox` and `debug` tabs)? */
export const isToolSetting = (def: Pick<SettingDef, "tab">): boolean => def.tab === "sandbox" || def.tab === "debug";

/** The match rule `def` is (the console's `mp.*`: sim/match-rules/), or undefined. */
const matchRuleOf = (def: Pick<SettingDef, "rule">): MatchRuleDef | undefined => (def.rule !== undefined ? ruleById(def.rule) : undefined);

/** The mode of the match that is played ("": none). */
const modeIdOf = (s: Standing): string => s.match?.sim.state.mode.id ?? "";

/** Is `def` there at all where the player stands? Not a tool where the mode has none, nor a match rule its mode does not offer. */
export function variableOffered(def: SettingDef, s: Standing): boolean {
  if (isToolSetting(def) && !s.tools) return false;
  const rule = matchRuleOf(def);
  return !rule || !s.match || offered(rule, modeIdOf(s));
}

/** Why `def` cannot be set where the player stands, in a sentence — or null: it can. */
export function variableRefusal(def: SettingDef, s: Standing): string | null {
  const tool = isToolSetting(def);
  if (tool && !s.tools) return `${def.id} is not part of ${s.mode}: it has no sandbox tools.`;
  if (!tool && def.scope !== "match") return null;
  const what = def.scope === "match" ? "a rule of the match" : "one of the sandbox's tools";
  if (!s.match) return def.scope === "match" && def.remembered ? null : `${def.id} is ${what}: none is being played.`;
  if (!s.operator) return `${def.id} is ${what}: only who runs the match sets it.`;
  if (s.replaying) return `${def.id} is ${what}: a replay only plays what was recorded.`;
  // A match rule: one its mode offers, and one that changes in play (a knob is the match's from its start).
  const rule = matchRuleOf(def);
  if (rule && !offered(rule, modeIdOf(s))) return `${def.id} is not a rule of ${s.mode}.`;
  if (rule && !liveIn(rule, modeIdOf(s))) return `${def.id} is fixed when a match starts: the setup's Rules, Host a game or the server's --${flagOf(rule)} set it.`;
  return null;
}

/** What the console calls a choice: its word where its label is none ("½×": "half"), else its value. */
export const choiceWord = (c: SettingChoice): string => c.name ?? String(c.value);

/** What `def` takes, in words: "on or off", "0 % to 100 %", "low, medium or high". */
export function takes(def: SettingDef): string {
  switch (def.type) {
    case "toggle":
      return "on or off";
    case "range": {
      // (A match rule's, in its own units: sim/match-rules/ `takesOf`.)
      const rule = matchRuleOf(def);
      return rule ? takesOf(rule) : `${formatNumber(def.format, def.min ?? 0)} to ${formatNumber(def.format, def.max ?? 1)}`;
    }
    case "choice": {
      const words = (def.choices ?? []).map(choiceWord);
      return words.length > 1 ? `${words.slice(0, -1).join(", ")} or ${words[words.length - 1]}` : (words[0] ?? "nothing");
    }
    case "key":
      return "up to two keys and one gamepad button";
    case "text":
      return `text, ${def.maxLength ?? 64} characters at most`;
    case "binds":
      return 'keys and console lines (bind <key> "<line>" sets one)';
  }
}

/** The hours that go by a name. */
const HOURS: Readonly<Record<string, number>> = { midnight: 0, night: 0, dawn: 6, morning: 9, noon: 12, golden: 18, dusk: 19.5 };

/**
 * The number `text` writes for a range: a plain number; "50%" of a share — or "50", a number past the share's top
 * being a percentage too (nobody means 5000 %) —; "21:30" or "night" of an hour. Null: none.
 */
function rangeNumber(def: SettingDef, text: string): number | null {
  const t = text.trim().toLowerCase();
  if (def.format === "percent") {
    const sign = t.endsWith("%");
    const n = numberOf(sign ? t.slice(0, -1).trim() : t);
    if (n === null) return null;
    return sign || n > (def.max ?? 1) ? n / 100 : n;
  }
  if (def.format === "hour") {
    if (t in HOURS) return HOURS[t]!;
    const clock = /^(\d{1,2}):(\d{2})$/.exec(t);
    if (clock) return Number(clock[1]) + Number(clock[2]) / 60;
  }
  return numberOf(t);
}

/** A value read, with a warning where it was not taken as written — or why it is none. */
export type ReadValue = { readonly value: SettingValue; readonly note?: string } | { readonly error: string };

/** A binding's tokens from the words `text` holds: at most two keys and one gamepad button, each a key by name. */
function readKeys(def: SettingDef, text: string): ReadValue {
  const tokens: string[] = [];
  for (const word of text.split(/\s+/).filter((w) => w !== "")) {
    if (word.toLowerCase() === "none") continue;
    const token = keyToken(word);
    if (!token) return { error: RESERVED.has(word) ? `${word} is the game's own key: no action takes it.` : `"${word}" is no key, button or wheel notch.` };
    tokens.push(token);
  }
  const keys = tokens.filter((t) => slotClass(t) === "keys");
  const pads = tokens.filter((t) => slotClass(t) === "pad");
  if (keys.length > 2 || pads.length > 1) return { error: `${def.id} takes ${takes(def)}.` };
  const value = settingValue(def, tokens.join(" "));
  return value === undefined ? { error: `${def.id} takes ${takes(def)}.` } : { value };
}

/**
 * The value `text` writes for `def` (see the header); `now`: what it is (for `toggle`). A number out of a range's
 * bounds is brought within them, and the note says so.
 */
export function readValue(def: SettingDef, text: string, now: SettingValue): ReadValue {
  const t = text.trim();
  const lower = t.toLowerCase();
  if (lower === "default") return { value: def.default };
  switch (def.type) {
    case "toggle": {
      if (lower === "toggle") return { value: now !== true };
      const on = ["1", "on", "true", "yes"].includes(lower);
      return on || ["0", "off", "false", "no"].includes(lower) ? { value: on } : { error: `${def.id} is on or off (or toggle), not "${t}".` };
    }
    case "range": {
      const n = rangeNumber(def, t);
      if (n === null) return { error: `${def.id} takes a number, ${takes(def)}: "${t}" is none.` };
      const value = settingValue(def, n);
      if (value === undefined) return { error: `${def.id} takes a number, ${takes(def)}.` };
      const out = n < (def.min ?? 0) - 1e-9 || n > (def.max ?? 1) + 1e-9;
      return out ? { value, note: `${def.id} takes ${takes(def)}: ${t} was brought to ${formatSetting(def, value)}.` } : { value };
    }
    case "choice": {
      const hit = (def.choices ?? []).find((c) => choiceWord(c).toLowerCase() === lower || String(c.value).toLowerCase() === lower || c.label.toLowerCase() === lower);
      return hit ? { value: hit.value } : { error: `${def.id} is ${takes(def)}, not "${t}".` };
    }
    case "key":
      return readKeys(def, t);
    case "text":
    case "binds": {
      const value = settingValue(def, t);
      return value === undefined ? { error: `${def.id} takes ${takes(def)}.` } : { value };
    }
  }
}

/** A value as the console writes it back: what would set it again ("on", "0.8", "high", "KeyW ArrowUp"). */
export function valueWord(def: SettingDef, value: SettingValue): string {
  if (def.type === "toggle") return value === true ? "on" : "off";
  if (def.type === "choice") {
    const hit = def.choices?.find((c) => c.value === value);
    return hit ? choiceWord(hit) : String(value);
  }
  return String(value) === "" ? "none" : String(value);
}

/**
 * What a variable is, in one line: its value as the settings page prints it and as it is written, its default (`own`:
 * the one where the player stands — a match rule's, its mode's), what it takes.
 */
export function describe(def: SettingDef, value: SettingValue, own: SettingValue = def.default): string {
  const print = formatSetting(def, value);
  const word = valueWord(def, value);
  const shown = print.toLowerCase() === word.toLowerCase() ? print : `${print} (${word})`;
  const facts = [shown, `default ${formatSetting(def, own)}`];
  if (def.type !== "key") facts.push(takes(def));
  if (def.scope === "match") facts.push("a rule of the match");
  return facts.join("  ·  ");
}

/** Print variable `def`: what it is, then its help. */
export function printVariable(c: ConsoleContext, def: SettingDef): void {
  // (A match rule's default is its mode's, in a match that offers it.)
  const rule = matchRuleOf(def);
  const mode = modeIdOf(c.standing);
  const own = rule && mode !== "" && offered(rule, mode) ? ruleDefault(rule, mode) : def.default;
  c.row(def.id, describe(def, c.env.settings.get(def.id), own));
  c.row("", def.help);
}

/**
 * Set variable `def` to what `text` writes: refused where the player may not, or the value is none of its; else set
 * through the page's settings, and answered with what it is now.
 */
export function setVariable(c: ConsoleContext, def: SettingDef, text: string): void {
  const refusal = variableRefusal(def, c.standing);
  if (refusal) return c.fail(refusal);
  const host = c.env.settings;
  const read = readValue(def, text, host.get(def.id));
  if ("error" in read) return c.fail(read.error);
  if (host.set(def.id, read.value) === undefined) return c.fail(`${def.id} did not take ${text}.`);
  if (read.note) c.warn(read.note);
  const now = host.get(def.id);
  c.row(def.id, formatSetting(def, now));
  // Set, and nothing took it yet: the desktop app's window in a browser, a match's own where none is played.
  if (def.apply === "window" && now !== read.value) c.warn(`${def.id} is the desktop app's window: there is none here.`);
  else if (def.scope === "match" && !c.standing.match) c.warn(`${def.id} is a rule of the match: the next one starts with it.`);
}

/** The setting that binds `action`, by its id. */
export const bindingOf = (action: string): string => `bind.${action}`;

/** Is `word` an action a player may bind? */
export const isBindable = (word: string): word is BindableAction => (BINDABLE as readonly string[]).includes(word);
