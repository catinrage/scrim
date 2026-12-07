/**
 * Scrim Panorama — NetTables (`tables`) and Typed Bidirectional Custom UI Events (`ui`).
 *
 * - `tables`: Dota 2 `CustomNetTables`-style replicated key-value tables with public, team, and
 *   owner-private visibility scoping. Clients read them via `ScrimUI.tables` inside their sandboxed UI.
 * - `ui`: typed server -> client events (`send`, `sendTeam`, `broadcast`) and authenticated
 *   client -> server events (`on`), rate-limited and capped at 4 KB JSON per client event.
 */
import { N, parsed } from "./_natives";
import { addHandler } from "./_runtime";
import { Player } from "./players";
import type { Json, Off } from "./types";

/** Callback invoked when a client's custom UI sends an event via `ScrimUI.send(event, payload)`. */
export type UiEventFn = (who: Player, payload: Json) => void;

/** Replicated key-value NetTables pushed to clients' sandboxed Panorama UIs. */
export interface NetTables {
  /** Set a public key replicated to all clients. */
  set(table: string, key: string, value: Json): void;
  /** Set an owner-private key replicated ONLY to `who`'s client. */
  setFor(who: Player, table: string, key: string, value: Json): void;
  /** Set a team-scoped key replicated ONLY to players on `team`. */
  setTeam(team: number, table: string, key: string, value: Json): void;
  /** Read a public key from `table` (undefined if absent). */
  get(table: string, key: string): Json | undefined;
  /** Read an owner-private key for `who` from `table` (undefined if absent). */
  getFor(who: Player, table: string, key: string): Json | undefined;
  /** Read a team-scoped key for `team` from `table` (undefined if absent). */
  getTeam(team: number, table: string, key: string): Json | undefined;
  /** Delete a public key from `table`. */
  delete(table: string, key: string): void;
  /** Delete an owner-private key for `who` from `table`. */
  deleteFor(who: Player, table: string, key: string): void;
  /** Delete a team-scoped key for `team` from `table`. */
  deleteTeam(team: number, table: string, key: string): void;
  /** List all public keys currently set in `table`. */
  keys(table: string): string[];
  /** Clear all keys in `table` (public, team, and owner-private). */
  clear(table: string): void;
  /** Clear all owner-private keys for `who` in `table`. */
  clearFor(who: Player, table: string): void;
  /** Clear all team-scoped keys for `team` in `table`. */
  clearTeam(team: number, table: string): void;
}

/** Bidirectional typed event channel between server scripts and sandboxed Panorama UIs. */
export interface UiApi {
  /** Send a typed event to one player's custom UI. */
  send(who: Player, event: string, payload?: Json): void;
  /** Send a typed event to every player on `team`. */
  sendTeam(team: number, event: string, payload?: Json): void;
  /** Broadcast a typed event to every connected client's custom UI. */
  broadcast(event: string, payload?: Json): void;
  /** Listen for authenticated events sent from a player's custom UI via `ScrimUI.send(event, payload)`. */
  on(event: string, fn: UiEventFn): Off;
}

const uiListeners = new Map<string, UiEventFn[]>();

/** Replicated NetTables API (`tables.set`, `setFor`, `setTeam`, `get`, `delete`, `keys`, `clear`). */
export const tables: NetTables = Object.freeze({
  set(table: string, key: string, value: Json): void {
    N.ntSet("public", -1, table, key, JSON.stringify(value));
  },
  setFor(who: Player, table: string, key: string, value: Json): void {
    N.ntSet("owner", who.id, table, key, JSON.stringify(value));
  },
  setTeam(team: number, table: string, key: string, value: Json): void {
    N.ntSet("team", team, table, key, JSON.stringify(value));
  },
  get(table: string, key: string): Json | undefined {
    return parsed<Json | undefined>(N.ntGet("public", -1, table, key), undefined);
  },
  getFor(who: Player, table: string, key: string): Json | undefined {
    return parsed<Json | undefined>(N.ntGet("owner", who.id, table, key), undefined);
  },
  getTeam(team: number, table: string, key: string): Json | undefined {
    return parsed<Json | undefined>(N.ntGet("team", team, table, key), undefined);
  },
  delete(table: string, key: string): void {
    N.ntDel("public", -1, table, key);
  },
  deleteFor(who: Player, table: string, key: string): void {
    N.ntDel("owner", who.id, table, key);
  },
  deleteTeam(team: number, table: string, key: string): void {
    N.ntDel("team", team, table, key);
  },
  keys(table: string): string[] {
    return parsed<string[]>(N.ntKeys("public", -1, table), []);
  },
  clear(table: string): void {
    N.ntClear("public", -1, table);
  },
  clearFor(who: Player, table: string): void {
    N.ntClear("owner", who.id, table);
  },
  clearTeam(team: number, table: string): void {
    N.ntClear("team", team, table);
  },
});

/** Bidirectional custom UI events API (`ui.send`, `sendTeam`, `broadcast`, `on`). */
export const ui: UiApi = Object.freeze({
  send(who: Player, event: string, payload: Json = null): void {
    N.uiSend("owner", who.id, event, JSON.stringify(payload));
  },
  sendTeam(team: number, event: string, payload: Json = null): void {
    N.uiSend("team", team, event, JSON.stringify(payload));
  },
  broadcast(event: string, payload: Json = null): void {
    N.uiSend("public", -1, event, JSON.stringify(payload));
  },
  on(event: string, fn: UiEventFn): Off {
    const had = uiListeners.get(event);
    uiListeners.set(event, [...(had ?? []), fn]);
    if (!had) {
      N.uiOn(event);
      addHandler(`ui:${event}`, ((args: [number, string]) => {
        const [by, raw] = args;
        if (typeof by !== "number" || by < 0) return;
        const who = new Player(by);
        const payload = raw === undefined || raw === "" ? null : (JSON.parse(raw) as Json);
        for (const listener of uiListeners.get(event) ?? []) listener(who, payload);
      }) as (args: never) => unknown);
    }
    return () => {
      const cur = uiListeners.get(event);
      if (cur) uiListeners.set(event, cur.filter((f) => f !== fn));
    };
  },
});
