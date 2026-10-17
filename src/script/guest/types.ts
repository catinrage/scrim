/**
 * The values the API speaks in. Everything a script keeps or is told is plain data: what JSON holds.
 */

/** A value a script may keep (in the match's store, a player's data, the saved store) or send. */
export type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };

/** A point on the map, in metres (x east, y south). */
export interface Vec {
  readonly x: number;
  readonly y: number;
}

/** The way to take a handler off again (a listener, a hook, a timer). */
export type Off = () => void;

/** Where an event was told: the tick it happened in, and its number in that tick. */
export interface Stamp {
  readonly tick: number;
  readonly seq: number;
}

/**
 * Who may know a key a script keeps (`show`). By default nobody but the server.
 * - "public": everyone;
 * - "team": of a player's data, its side;
 * - "owner": of a player's data, its own player;
 * - "presence": of a player's (an entity's) data, whoever sees its body (it);
 * - "server": nobody but the server (takes a showing back).
 */
export type Visibility = "public" | "team" | "owner" | "presence" | "server";

/** A rule's value: a number, a switch, or a word. */
export type RuleValue = number | boolean | string;
