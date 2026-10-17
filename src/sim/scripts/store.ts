/**
 * Reading and writing scripts' part of the state (sim/scripts/types.ts): their bags, their data and what each keeps
 * of a soldier and an entity. Every value that goes in is checked and copied (`cleanJson`): plain JSON of a sane
 * depth and size, finite numbers — nothing a script holds is shared with the state, so nothing it keeps can change
 * the state behind the tick's back.
 */
import type { SimState } from "../state";
import { scriptSeed } from "../random";
import type { Json, ScriptBag, ScriptsState, ScriptValues } from "./types";

/** The deepest a script's value may nest, and the most parts it may have. */
export const JSON_DEPTH = 16;
export const JSON_PARTS = 10_000;

/** Keys a value may not have: an object's own machinery. */
const BAD_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/**
 * `v` as a value a script may keep: a copy, of plain JSON — or it throws, saying why (a function, a cycle, a number
 * that is not finite, too deep or too big). `undefined` is no value (a key set to it is deleted: `setValue`).
 */
export function cleanJson(v: unknown): Json {
  let parts = 0;
  const walk = (x: unknown, depth: number): Json => {
    if (++parts > JSON_PARTS) throw new Error(`A script's value has more than ${JSON_PARTS} parts`);
    if (depth > JSON_DEPTH) throw new Error(`A script's value nests deeper than ${JSON_DEPTH}`);
    if (x === null || typeof x === "string" || typeof x === "boolean") return x;
    if (typeof x === "number") {
      if (!Number.isFinite(x)) throw new Error("A script's value holds a number that is not finite");
      return Object.is(x, -0) ? 0 : x;
    }
    if (Array.isArray(x)) return x.map((y) => walk(y, depth + 1));
    if (typeof x === "object" && Object.getPrototypeOf(x) === Object.prototype) {
      const out: Record<string, Json> = {};
      for (const key of Object.keys(x)) {
        if (BAD_KEYS.has(key)) throw new Error(`A script's value has a key "${key}"`);
        const y = (x as Record<string, unknown>)[key];
        if (y !== undefined) out[key] = walk(y, depth + 1);
      }
      return out;
    }
    throw new Error(`A script's value holds a ${typeof x}: only JSON is kept`);
  };
  return walk(v, 0);
}

/** A copy of a kept value to hand a script (nothing it does to it reaches the state). */
export const copyJson = (v: Json | undefined): Json | undefined => (v === undefined || v === null || typeof v !== "object" ? v : (JSON.parse(JSON.stringify(v)) as Json));

/** Scripts' part of `state`, made (empty) if it has none. */
export function scriptsOf(state: SimState): ScriptsState {
  return (state.scripts ??= { bags: {}, events: [], inside: {}, zones: [] });
}

/** Script `id`'s bag in `state`, made if it has none (its dice seeded from `seed` and its id). */
export function bagOf(state: SimState, id: string, seed: number): ScriptBag {
  const bags = scriptsOf(state).bags;
  return (bags[id] ??= { rng: scriptSeed(seed, id), data: {}, soldiers: {}, entities: {}, shown: {} });
}

/** `table[key]` set to `value` (cleaned), or deleted for `undefined`. */
export function setValue(table: ScriptValues, key: string, value: unknown): void {
  if (BAD_KEYS.has(key)) throw new Error(`A script's key may not be "${key}"`);
  if (value === undefined) delete table[key];
  else table[key] = cleanJson(value);
}

/** The values `bag` keeps of record `id` in `of` ("soldiers", "entities"), made when `make`. */
export function recordValues(bag: ScriptBag, of: "soldiers" | "entities", id: number, make: boolean): ScriptValues | undefined {
  const table = bag[of];
  const key = String(id);
  const had = table[key];
  if (had || !make) return had;
  return (table[key] = {});
}

/**
 * What scripts keep of soldiers and entities that are no more, let go (a soldier that left — not one benched while
 * its player is away —, an entity removed): once a tick, and only where anything is kept.
 */
export function pruneRecords(state: SimState, entityAlive: (id: number) => boolean): void {
  const scripts = state.scripts;
  if (!scripts) return;
  let soldiers: Set<number> | null = null;
  for (const id in scripts.bags) {
    const bag = scripts.bags[id]!;
    for (const key in bag.soldiers) {
      soldiers ??= new Set([...state.soldiers.map((s) => s.id), ...(state.bench ?? []).map((s) => s.id)]);
      if (!soldiers.has(Number(key)) || Object.keys(bag.soldiers[key]!).length === 0) delete bag.soldiers[key];
    }
    for (const key in bag.entities) if (!entityAlive(Number(key)) || Object.keys(bag.entities[key]!).length === 0) delete bag.entities[key];
  }
  for (const key in scripts.inside) {
    soldiers ??= new Set(state.soldiers.map((s) => s.id));
    if (!soldiers.has(Number(key))) delete scripts.inside[key];
  }
}

/** A new match on the same sim (a restart): what was kept of its soldiers and things goes — their ids are dealt again —, a script's own data stays. */
export function restartScripts(state: SimState): void {
  const scripts = state.scripts;
  if (!scripts) return;
  for (const id in scripts.bags) {
    scripts.bags[id]!.soldiers = {};
    scripts.bags[id]!.entities = {};
  }
  scripts.inside = {};
}
