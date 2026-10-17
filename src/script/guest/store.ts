/**
 * Where a script keeps what must last. A script's own variables live in its engine and are gone with a snapshot (a
 * replay that begins mid-match, a server that reloads one): what must outlive one goes here — kept in the match's
 * state, hashed, snapshotted and replayed.
 *
 * - `store`: the match's (a restart keeps it, a new match on the server starts it afresh);
 * - `saved`: the server's, across matches — saved to its disk (in single player, to the game's storage where it
 *   has one); what it held as the match began is part of the match's record, so a replay reads the same;
 * - a player's own (`player.data`) and a thing's own (`entity.data`): per record.
 *
 * Nobody but the server knows a key until it is shown (`show`).
 */
import { N, parsed } from "./_natives";
import type { Json, Visibility } from "./types";

/** A table of values by key. */
export interface Store {
  get(key: string): Json | undefined;
  /** Keep `value` (JSON; copied) under `key`; undefined deletes it. */
  set(key: string, value: Json | undefined): void;
  has(key: string): boolean;
  keys(): string[];
}

function storeOf(scope: string): Store {
  return Object.freeze({
    get: (key: string) => parsed<Json | undefined>(N.dGet(scope, -1, key), undefined),
    set: (key: string, value: Json | undefined) => N.dSet(scope, -1, key, value === undefined ? undefined : JSON.stringify(value)),
    has: (key: string) => N.dGet(scope, -1, key) !== undefined,
    keys: () => parsed<string[]>(N.dKeys(scope, -1), []),
  });
}

/** The match's store (see the file's comment). */
export const store: Store = storeOf("match");

/** The server's store, across matches (see the file's comment). */
export const saved: Store = storeOf("saved");

/**
 * Who may know key `key` — of the match's store ("public" alone counts there), and of every player's and thing's
 * data: "public", "team" (a player's side), "owner" (its own player), "presence" (whoever sees it), "server" (back to
 * nobody). A client is sent what it may know: what a HUD of SC4's shows, it reads from there.
 */
export function show(key: string, who: Visibility): void {
  N.show(key, who);
}
