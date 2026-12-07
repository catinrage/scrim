/**
 * Reading and writing scripts' part of the state (sim/scripts/types.ts): their bags, their data and what each keeps
 * of a soldier and an entity. Every value that goes in is checked and copied (`cleanJson`): plain JSON of a sane
 * depth and size, finite numbers — nothing a script holds is shared with the state, so nothing it keeps can change
 * the state behind the tick's back.
 */
import type { SimState } from "../state";
import { resetScriptDice, scriptSeed } from "../random";
import type { Json, ScriptBag, ScriptsState, ScriptValues } from "./types";

/** The deepest a script's value may nest, its most parts, its longest string, and its serialized byte caps. */
export const JSON_DEPTH = 16;
export const JSON_PARTS = 10_000;
export const JSON_STRING_MAX = 16_384;
export const JSON_VALUE_BYTES = 131_072;
export const BAG_BYTES_MAX = 512 * 1024;
export const SAVED_BYTES_MAX = 256 * 1024;

/** Keys a value may not have: an object's own machinery. */
const BAD_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/** Check that a table key is not a prototype-machinery name and fits the string cap. */
export function checkKey(key: string): void {
  if (BAD_KEYS.has(key)) throw new Error(`A script's key may not be "${key}"`);
  if (key.length > JSON_STRING_MAX) throw new Error(`A script's key exceeds ${JSON_STRING_MAX} characters`);
}

/**
 * `v` as a value a script may keep: a copy, of plain JSON — or it throws, saying why (a function, a cycle, a number
 * that is not finite, too deep or too big). `undefined` is no value (a key set to it is deleted: `setValue`).
 */
export function cleanJson(v: unknown): Json {
  let parts = 0;
  let bytes = 0;
  const charge = (n: number): void => {
    bytes += n;
    if (bytes > JSON_VALUE_BYTES) throw new Error(`A script's value exceeds ${JSON_VALUE_BYTES} bytes`);
  };
  const walk = (x: unknown, depth: number): Json => {
    if (++parts > JSON_PARTS) throw new Error(`A script's value has more than ${JSON_PARTS} parts`);
    if (depth > JSON_DEPTH) throw new Error(`A script's value nests deeper than ${JSON_DEPTH}`);
    if (x === null) {
      charge(4);
      return null;
    }
    if (typeof x === "boolean") {
      charge(x ? 4 : 5);
      return x;
    }
    if (typeof x === "string") {
      if (x.length > JSON_STRING_MAX) throw new Error(`A script's string exceeds ${JSON_STRING_MAX} characters`);
      charge(x.length + 2);
      return x;
    }
    if (typeof x === "number") {
      if (!Number.isFinite(x)) throw new Error("A script's value holds a number that is not finite");
      const n = Object.is(x, -0) ? 0 : x;
      charge(String(n).length);
      return n;
    }
    if (Array.isArray(x)) {
      charge(2 + x.length);
      return x.map((y) => walk(y, depth + 1));
    }
    if (typeof x === "object" && Object.getPrototypeOf(x) === Object.prototype) {
      charge(2);
      const out: Record<string, Json> = {};
      for (const key of Object.keys(x)) {
        checkKey(key);
        const y = (x as Record<string, unknown>)[key];
        if (y !== undefined) {
          charge(key.length + 4);
          out[key] = walk(y, depth + 1);
        }
      }
      return out;
    }
    throw new Error(`A script's value holds a ${typeof x}: only JSON is kept`);
  };
  return walk(v, 0);
}

/** Deterministic serialized-size estimate (chars) of a clean JSON value without allocating a JSON string. */
export function jsonBytes(v: Json | undefined): number {
  if (v === undefined) return 0;
  if (v === null) return 4;
  if (typeof v === "boolean") return v ? 4 : 5;
  if (typeof v === "string") return v.length + 2;
  if (typeof v === "number") return String(v).length;
  if (Array.isArray(v)) {
    let total = 2 + v.length;
    for (let i = 0; i < v.length; i++) total += jsonBytes(v[i]);
    return total;
  }
  let total = 2;
  for (const key in v) {
    if (!Object.hasOwn(v, key)) continue;
    total += key.length + 4 + jsonBytes((v as Record<string, Json>)[key]);
  }
  return total;
}

/** Deterministic size estimate of a script's replicated/live data bag (`data`, `soldiers`, `entities`). */
export function bagBytes(bag: Readonly<ScriptBag>): number {
  let total = jsonBytes(bag.data);
  for (const id in bag.soldiers) {
    if (Object.hasOwn(bag.soldiers, id)) total += id.length + 4 + jsonBytes(bag.soldiers[id]);
  }
  for (const id in bag.entities) {
    if (Object.hasOwn(bag.entities, id)) total += id.length + 4 + jsonBytes(bag.entities[id]);
  }
  return total;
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
  checkKey(key);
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

/**
 * A new match on the same sim (a restart): soldier/entity records, zones, pending events, transient quotas/actors,
 * one-shot timers, pending HTTP callbacks, and transient error counts reset cleanly; repeating timers re-base to the
 * new tick clock so they do not freeze waiting for an old match's tick; a script's own user data stays.
 */
export function restartScripts(state: SimState): void {
  const scripts = state.scripts;
  if (!scripts) return;
  for (const id in scripts.bags) {
    const bag = scripts.bags[id]!;
    bag.soldiers = {};
    bag.entities = {};
    resetScriptDice(bag, state.rng, id);
    delete bag.data.$mediaQuota;
    delete bag.data.$actors;
    delete bag.data.$ui_seq;
    delete bag.data.$ui_ev;
    for (const k of Object.keys(bag.data)) {
      if (k.startsWith("$ui_ev_t:")) delete bag.data[k];
    }
    const host = bag.host;
    if (host) {
      if (host.off === "") {
        host.errors = 0;
        host.timers = host.timers.filter((t) => t.every > 0).map((t) => ({ ...t, at: state.tick + t.every }));
      } else {
        host.timers = [];
      }
      host.kits = {};
      if (host.http) host.http.pending = {};
    }
  }
  scripts.inside = {};
  scripts.zones = [];
  scripts.events = [];
}
