/**
 * Every number: the match's rules (friendly fire, damage scale, respawn delays, regeneration, spawn protection …),
 * the items' definitions (read whole), item tuning (globally, or for one player), and rules of the script's own
 * (`defineRule`), which the server's console and its server.cfg set like any other variable.
 */
import { N, parsed } from "./_natives";
import { addHandler } from "./_runtime";
import type { ItemSpec } from "./content";
import type { Json, RuleValue } from "./types";

export const rules = Object.freeze({
  /** A rule of the match by its name ("friendlyFire", "damageScale", "respawnDelay" …), or undefined: none such. */
  get(name: string): RuleValue | undefined {
    return parsed<RuleValue | undefined>(N.rGet(name), undefined);
  },
  /** Set a rule of the match (held to its range): false — no such rule, invalid value, or refused by ruleChange. */
  set(name: string, value: RuleValue): boolean {
    return N.rSet(name, JSON.stringify(value));
  },
  /** Every rule of the match and its value. */
  all(): Readonly<Record<string, RuleValue>> {
    return parsed<Record<string, RuleValue>>(N.rAll(), {});
  },
});

/** How an item is tuned: multipliers (1: as it is), and its price in the shop (absolute). */
export interface ItemTune {
  /** The damage of each of its rounds (bullets, pellets, blows). */
  readonly damage?: number | null;
  /** Its spread cone. */
  readonly spread?: number | null;
  /** What the shop asks for it (Strike). */
  readonly price?: number | null;
}

export const items = Object.freeze({
  /** Define a data-only variant of a shipped item and return its content-addressed id. */
  define(name:string,spec:ItemSpec):string{return N.contentDefine("item",name,JSON.stringify(spec));},
  /** Every item's id. */
  list(): string[] {
    return parsed<string[]>(N.iList(), []);
  },
  /** Item `id`'s definition, whole (plain data: its every number — damage, rate, spread, recoil, magazine, reload, price …), or null. */
  def(id: string): { readonly [key: string]: Json } | null {
    return parsed<{ readonly [key: string]: Json } | null>(N.iDef(id), null);
  },
  /** Tune item `id` for everyone (fields set to null go back to the item's own). */
  tune(id: string, t: ItemTune): void {
    N.iTune(-1, id, JSON.stringify(t));
  },
  /** Tune item `id` for one player (over the global tuning). */
  tuneFor(playerId: number, id: string, t: ItemTune): void {
    N.iTune(playerId, id, JSON.stringify(t));
  },
  /** How item `id` is tuned now (for `playerId`: its own over everyone's). */
  tuning(id: string, playerId = -1): ItemTune {
    return parsed<ItemTune>(N.iTuned(playerId, id), {});
  },
});

/** A rule of the script's own (`defineRule`). */
export interface RuleSpec<T extends RuleValue> {
  /** Its value unless the server says otherwise. */
  readonly value: T;
  /** One line of help, for the console's `help`. */
  readonly help?: string;
  /** A number's range. */
  readonly min?: number;
  readonly max?: number;
}

/** A rule of the script's own, as it stands. */
export interface ScriptRule<T extends RuleValue> {
  readonly name: string;
  /** Its value now. */
  readonly value: T;
  /** Set it (held to its kind and range): false — not that kind of value. */
  set(value: T): boolean;
  /** Hear it change (from the console, server.cfg, or a `set`). */
  onChange(fn: (value: T) => void): void;
}

/**
 * A rule of the script's own: a variable of the server's console (`name`, lower case: letters, digits, `_`, `.`) and
 * of its server.cfg, its value kept in the match (replayed). Defined as the script loads.
 */
export function defineRule<T extends RuleValue>(name: string, spec: RuleSpec<T>): ScriptRule<T> {
  N.ruleDef(name, JSON.stringify(spec));
  const changes: ((value: T) => void)[] = [];
  addHandler(`rule:${name}`, ((v: T) => {
    for (const fn of changes) fn(v);
  }) as (args: never) => unknown);
  return Object.freeze({
    name,
    get value(): T {
      return parsed<T>(N.ruleOwn(name), spec.value);
    },
    set: (value: T) => {
      if (!N.ruleOwnSet(name, JSON.stringify(value))) return false;
      const now = parsed<T>(N.ruleOwn(name), spec.value);
      for (const fn of changes) fn(now);
      return true;
    },
    onChange: (fn: (value: T) => void) => void changes.push(fn),
  });
}
