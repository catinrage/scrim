/**
 * A match rule's shape (sim/match-rules/: the registry). Plain data: what the rule is, what it takes, where it lands
 * in a match (a field of the sim's rules, or a knob of the mode's), the modes it is offered in and whose it is to set.
 */
import type { SimRules } from "../state";

/** What a rule holds: a switch's boolean, a number (in the unit it is printed in: minutes, seconds, a share …). */
export type RuleValue = boolean | number;

/** Rule values by rule id: what a setup, a host, a server's configuration says over a mode's own. */
export type RuleValues = Readonly<Record<string, RuleValue>>;

/** How a number is printed: "45 s", "10 min", "50 %", "×1.5", "800 $", "10 hp/s", "25". */
export type RuleFormat = "seconds" | "minutes" | "percent" | "times" | "money" | "rate" | "count";

/** The headings the rules stand under, in order. */
export const RULE_GROUPS = ["Combat", "Health", "Respawn", "Match", "Round", "World"] as const;
export type RuleGroup = (typeof RULE_GROUPS)[number];

/** A number a rule's field of the sim's rules is (the registry's `rule`). */
export type SimRuleKey = { [K in keyof SimRules]: SimRules[K] extends boolean | number ? K : never }[keyof SimRules];

export interface MatchRuleDef {
  /** camelCase, stable: the configuration file's key and what values are kept by ("friendlyFire"). */
  readonly id: string;
  /** Shown: "Friendly fire". */
  readonly name: string;
  /** One line: what it does. */
  readonly help: string;
  readonly group: RuleGroup;
  readonly type: "toggle" | "number";
  /** A number's unit, as printed. */
  readonly format?: RuleFormat;
  /** A number's bounds, and the grain it is held to (the console's and the server's: any value on it). */
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  /** What a number's 0 means, as printed ("No limit", "All round"); absent: it is printed as a number. */
  readonly zero?: string;
  /** The values the menu's arrows step through, in order (a number's); absent: by `step`. */
  readonly stops?: readonly number[];
  /** Where it lands: a field of the sim's rules (a `setRules` action changes it in play) … */
  readonly rule?: SimRuleKey;
  /**
   * … or a knob of the mode's (its `options`: a score limit, a round's time), fixed when a match starts, offered only
   * in a mode that has it. With `rule` too: the mode's knob where it has one, the rules' field elsewhere.
   */
  readonly option?: string;
  /** A knob's value is the rule's × this (a time limit in minutes is the mode's in seconds). */
  readonly factor?: number;
  /** A field of the rules read only as a match is made (the map's vehicles): it takes effect from the next match. */
  readonly startOnly?: boolean;
  /** Offered only in these modes (MODES ids) … */
  readonly only?: readonly string[];
  /** … or in every mode but these (a competitive game's limits: docs/plan D22). */
  readonly except?: readonly string[];
  /** Offered only where the mode has the sandbox's tools (`GameModeDef.tools`). */
  readonly tools?: boolean;
  /** The host's to set: Host a game and the dedicated server offer it (else the player's own match alone). */
  readonly host: boolean;
  // appended (spectating: a number that is a choice — sim/perception/watch.ts)
  /** A whole number's meaning, by value from `min` ("Everyone", "Team only", "None"): printed so, and read so too. */
  readonly labels?: readonly string[];
  /** Another name its console variable answers to: CS2's own ("mp_forcecamera"). */
  readonly alias?: string;
}
