/**
 * Scripts' place in the state (M10 SC2): `SimState.scripts`, absent until a script is attached — a match without
 * scripts has no such key, and hashes, snapshots and sends as it always has. PLAIN DATA ONLY, as the rest of the
 * state: hashed, snapshotted, replayed.
 *
 * - `bags`: each script's own, by script id — its dice (`rng`: a stream of its own, sim/random.ts STREAM.Scripts),
 *   its data (`data`), what it keeps of each soldier and each entity (by id: a side table, so a soldier's and an
 *   entity's records — and the wire's plans of them — stay as they are), and which of its keys a client may know
 *   (`shown`).
 * - `events`: what the sim told and the scripts have not yet heard (sim/scripts/bus.ts) — empty once a tick is whole,
 *   but for what an action between two ticks told (heard as the next one ends).
 * - `inside`: which zones each soldier stands in (sim/scripts/zones.ts), by soldier id.
 * - `zones`: the zones scripts made (the map's regions are zones too, without being listed here).
 *
 * **Who may know it** (sim/scripts/shown.ts). The field is public, and cut key by key: a key no script has shown is
 * the server's alone and is not sent; `shown[key]` lets it out — "public": everyone; and, of a soldier's value,
 * "team": its side, "owner": its own player, "presence": whoever knows its body (of an entity's: whoever knows the
 * entity). The dice, the events and who stands where are the server's.
 */

/** A value a script keeps: what JSON holds. */
export type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };

/** Who may know a script's key (absent: nobody but the server). */
export type ScriptShown = "public" | "team" | "owner" | "presence";

/** A table of a script's values by key. */
export type ScriptValues = Record<string, Json>;

/** One script's own part of the state. Every field is always present. */
export interface ScriptBag {
  /** Its dice (mulberry32's state). */
  rng: number;
  data: ScriptValues;
  /** By soldier id. */
  soldiers: Record<string, ScriptValues>;
  /** By entity id. */
  entities: Record<string, ScriptValues>;
  /** Who may know each key (of its data, and of what it keeps of soldiers and entities). */
  shown: Record<string, ScriptShown>;
  // appended (M10 SC3: src/script/host/)
  /** What its host keeps of it in the match (absent until the host keeps anything: a test's script has none). The server's. */
  host?: ScriptHostPart;
}

/** How an item is tuned by a script: × its damage, × its spread, and its price (absolute). Absent: as it is. */
export interface ItemTuning {
  damage?: number;
  spread?: number;
  price?: number;
}

/** A timer of a script's (src/script/guest/timers.ts): its number, its name ("": its function's), when it is due (a tick) and how often it repeats (ticks; 0: once). */
export interface ScriptTimer {
  id: number;
  name: string;
  at: number;
  every: number;
}

/**
 * What a script's host keeps of it in the match — plain data, hashed, snapshotted and replayed like the rest — so that
 * what it decides is the same in a replay and after a snapshot: the failures it counted and why it stopped the script,
 * the script's timers, its own rules' values, the saved store as it stands (src/script/host/storage.ts), and its items'
 * tunings — everyone's (`items`), and one soldier's (`kits`, by soldier id).
 */
export interface ScriptHostPart {
  errors: number;
  /** Why it was stopped ("": it runs). */
  off: string;
  timers: ScriptTimer[];
  nextTimer: number;
  rules: Record<string, Json>;
  saved: Record<string, Json>;
  items: Record<string, ItemTuning>;
  kits: Record<string, Record<string, ItemTuning>>;
  /** Server-only asynchronous HTTP state; callbacks resolve through recorded script actions. */
  http?: ScriptHttpPart;
}

/** HTTP callbacks that must survive a snapshot. No sockets, promises or guest functions enter state. */
export interface ScriptHttpPart {
  cursor: number;
  pending: Record<string, { callback: string; data: Json }>;
}

/** An event told and not yet heard by the scripts: its type, its fields (a copy), its stamp. */
export interface PendingEvent {
  type: string;
  payload: Json;
  tick: number;
  seq: number;
}

/** A zone a script made: a disc (`r`), or a box `w` × `h` turned `angle`. */
export interface ScriptZone {
  /** Its id ("script:<id>" in what a zone hook is told). */
  id: string;
  x: number;
  y: number;
  r: number;
  w: number;
  h: number;
  angle: number;
}

export interface ScriptsState {
  bags: Record<string, ScriptBag>;
  events: PendingEvent[];
  inside: Record<string, string[]>;
  zones: ScriptZone[];
}

/** The scripts' part of a state, as `SimState` has it (sim/state.ts takes it from sim/state-parts.ts `StateExtras`). */
export interface ScriptsPart {
  /** Absent while no script is attached. */
  scripts?: ScriptsState;
}
