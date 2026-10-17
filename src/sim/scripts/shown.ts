/**
 * What a client may know of scripts' part of the state (sim/scripts/types.ts; docs/plan principle 6): the field is
 * public, and cut key by key here — by the interest filter for each player (sim/interest/state-for.ts) and for the
 * lobby (sim/interest/lobby.ts).
 *
 * Of each script's bag a client is sent: its data's keys shown "public"; of what it keeps of a soldier, the keys whose
 * showing the player has of that soldier ("public": anyone; "team", "owner", "presence": the groups the player knows
 * the soldier by — its side's, its own, its body's: sim/field-groups.ts); of an entity's, those shown "public", or
 * "presence" of an entity the player knows. Its dice are 0, and nothing of the events still to be heard nor of who
 * stands in which zone is sent. The zones scripts made are the map's kind of thing: everyone's.
 */
import { GROUPS } from "../field-groups";
import type { ScriptBag, ScriptShown, ScriptsState, ScriptValues } from "./types";

/** The groups a player knows soldier `id` by (0: not at all), and whether it knows entity `id`. */
export interface ScriptsLooking {
  soldierGroups(id: number): number;
  knowsEntity(id: number): boolean;
}

/** May a key shown `shown` of a record the player knows by `groups` be sent? */
function mayKnow(shown: ScriptShown | undefined, groups: number): boolean {
  if (shown === undefined) return false;
  if (shown === "public") return true;
  return (groups & GROUPS[shown]) !== 0;
}

/** `values` cut to the keys of `shown` the groups may know (the same object when nothing is cut). */
function cut(values: ScriptValues, shown: Readonly<Record<string, ScriptShown>>, groups: number): ScriptValues | null {
  let out: ScriptValues | null = null;
  for (const key in values) {
    if (!mayKnow(Object.hasOwn(shown, key) ? shown[key] : undefined, groups)) continue;
    (out ??= {})[key] = values[key]!;
  }
  return out;
}

/** The records of a bag's `table` cut for a player (by `groupsOf` each). */
function cutTable(table: Readonly<Record<string, ScriptValues>>, shown: Readonly<Record<string, ScriptShown>>, groupsOf: (id: number) => number): Record<string, ScriptValues> {
  const out: Record<string, ScriptValues> = {};
  for (const key in table) {
    const values = cut(table[key]!, shown, groupsOf(Number(key)));
    if (values) out[key] = values;
  }
  return out;
}

/** A bag as a player may know it. */
function bagFor(bag: Readonly<ScriptBag>, looking: ScriptsLooking): ScriptBag {
  const entityGroups = (id: number): number => GROUPS.public | (looking.knowsEntity(id) ? GROUPS.presence : 0);
  return {
    rng: 0,
    data: cut(bag.data, bag.shown, GROUPS.public) ?? {},
    soldiers: cutTable(bag.soldiers, bag.shown, (id) => GROUPS.public | looking.soldierGroups(id)),
    entities: cutTable(bag.entities, bag.shown, entityGroups),
    shown: bag.shown,
  };
}

/** Scripts' part of the state as a player looking by `looking` may know it (see the file's comment). */
export function scriptsFor(scripts: Readonly<ScriptsState>, looking: ScriptsLooking): ScriptsState {
  const bags: Record<string, ScriptBag> = {};
  for (const id in scripts.bags) bags[id] = bagFor(scripts.bags[id]!, looking);
  return { bags, events: [], inside: {}, zones: scripts.zones };
}

/** Nobody's look: what anyone may know (the lobby's, a state cut to the public alone). */
export const NOBODY_LOOKING: ScriptsLooking = { soldierGroups: () => 0, knowsEntity: () => false };
