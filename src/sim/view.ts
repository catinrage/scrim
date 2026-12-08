/**
 * The sim as the client reads it (the sim boundary, M3.4): its state and its
 * queries, and nothing to change it with. Every client system, UI and audio
 * module gets a `SimView` (`ClientContext.sim`) — in single player the very
 * sim that is stepped, later a replica fed by a server, which cannot be
 * written to — and changes the sim only by an action (`ctx.dispatch`,
 * sim/actions.ts).
 *
 * What the type rules out, at any depth:
 *
 * - **what a client is not sent** (docs/plan principle 6): the state the
 *   view shows is the state as a client may know it (sim/known.ts, cut by
 *   the field groups a server's filter sends by) — a bot's mind, the dice, a
 *   shot counter, a decoy's script are not on it, and a side's or an owner's
 *   field is there perhaps absent. One's own soldier and one's own things are
 *   known with theirs (`ownSoldier`, `ownThing`). In single player the client
 *   happens to hold the whole match; its code cannot tell;
 * - the sim's own mutators: `step`, `dispatch`, `addSoldier`, `reset`, `emit`,
 *   the hooks … are simply not on the view;
 * - writes into the state: every field is read-only (`Frozen`), and an
 *   array's mutating methods cannot be called;
 * - the world's and the map's mutators: the view's world has the store's
 *   queries only (`WorldView` is no `World`: `spawn` and `remove` are not
 *   there) and what they return is frozen; the map's `setTile` and
 *   `applyTiles` cannot be called.
 *
 * A frozen value is still assignable to its plain type — the plain type of
 * what a client may know —, so the sim's query functions — `friendly(st, a,
 * b)`, `eyeHeight(s)`, `links(world)` … —, which are written against that,
 * take it as it is: the read side of the sim is called as before. A sim
 * function that changes the sim takes its whole context (`SimContext`: its
 * `emit`, its hooks) or its entity store (`World`), and one that reads the
 * whole takes the whole (`SimWhole`, a `Soldier`), none of which a view is:
 * `SimRead` and `WorldRead` (sim/context.ts) are all a query may ask for.
 * (What is left open: a function that writes a soldier or an entity it is
 * handed — `restock(s)` — takes a frozen one too. None is called from the
 * client; tests/boundary-view.test.ts keeps the list of what is.)
 */
import type { AreaEntity } from "./areas/types";
import type { LoggedAction } from "./actions";
import type { TileChange } from "./damage/types";
import type { EventStamp, SimEvent, SimEventMap } from "./events";
import type { WorldRead } from "./context";
import type { GameMap } from "./game-map";
import type { Known, KnownEntity, KnownSoldier, KnownState, Own, OwnSoldier } from "./known";
import type { SimRules } from "./state";
import type { ModeOptions } from "./teams/mode-registry";
import type { Entity, EntityKindDef } from "./world/entity";
import type { World } from "./world/world";

/**
 * An array that cannot be changed: its elements are read-only and its mutating methods cannot be called (their
 * `this` is `never`), yet it is still an `Array` — so it passes where a plain array is asked for.
 */
export interface FrozenArray<T> extends Array<T> {
  readonly [index: number]: T;
  readonly length: number;
  push(this: never, ...items: T[]): number;
  pop(this: never): T | undefined;
  shift(this: never): T | undefined;
  unshift(this: never, ...items: T[]): number;
  splice(this: never, start: number, deleteCount?: number): T[];
  splice(this: never, start: number, deleteCount: number, ...items: T[]): T[];
  sort(this: never, compareFn?: (a: T, b: T) => number): this;
  reverse(this: never): T[];
  fill(this: never, value: T, start?: number, end?: number): this;
  copyWithin(this: never, target: number, start: number, end?: number): this;
}

/** `T` read-only at every depth: no field can be assigned, no array changed (plain data: the state's shape). */
export type Frozen<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends (infer U)[]
    ? FrozenArray<Frozen<U>>
    : T extends readonly (infer U)[]
      ? readonly Frozen<U>[]
      : T extends object
        ? { readonly [K in keyof T]: Frozen<T[K]> }
        : T;

/**
 * The sim's events, to subscribe to (the sim emits them; nothing else does). A handler is called once the tick that
 * emitted the event is whole (sim/sim.ts `emit`), with the event's fields and, second, its stamp — the tick it
 * happened in and its number within that tick (`EventStamp`) —, which it may ignore.
 */
export interface SimEvents {
  /** Call `handler` for every event of `type` from now on; returns the way to stop. */
  on<K extends keyof SimEventMap>(type: K, handler: (payload: SimEventMap[K], stamp: EventStamp) => void): () => void;
}

/** The map, to query: its tiles are changed by the sim alone. */
export interface GameMapView extends GameMap {
  readonly version: number;
  applyTiles(this: never, changes: readonly TileChange[]): void;
  setTile(this: never, c: TileChange): boolean;
  resetTile(this: never, i: number): boolean;
}

// (`any`: what a client may know of the kind's entities is read off it below.)
type AnyKind = EntityKindDef<any, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
/** What a client may know of an entity of kind `K` (the kind's own word: sim/world/entity.ts `EntityKindDef`'s `V`). */
type KnownOf<K> = K extends EntityKindDef<any, infer V> ? V : never; // eslint-disable-line @typescript-eslint/no-explicit-any
/**
 * The store's `all`, what it finds frozen: the signature a call picks first (the queries' own stays behind it, so the
 * view still passes where the store's queries are asked for).
 */
type FrozenAll = <K extends AnyKind>(kind: K) => readonly Frozen<KnownOf<K>>[];

/**
 * The entity store, to query: its queries alone (sim/context.ts `WorldRead`), and what they find is frozen, and is
 * what a client may know (sim/known.ts: nothing of the server's). It is no `World`: nothing is spawned, removed or
 * re-indexed through it, and no sim function that takes the store can be handed it.
 */
export interface WorldView extends Pick<World, "hasFootprints" | "hasBlockers" | "near" | "along"> {
  get(id: number): Frozen<KnownEntity> | undefined;
  all: FrozenAll & WorldRead["all"];
  sightBlockers(): readonly Frozen<Known<AreaEntity>>[];
  soldier(id: number): Frozen<KnownSoldier> | undefined;
}

/** The sim, to read (see the header). */
export interface SimView {
  /** The state as a client may know it (sim/known.ts: nothing of the server's in it), frozen. */
  readonly state: Frozen<KnownState>;
  readonly map: GameMapView;
  readonly world: WorldView;
  /** Subscribe to what happens (handlers run once each tick is whole; they read, never write). */
  readonly events: SimEvents;
  /** The rules in force (`state.rules`). */
  readonly rules: Frozen<SimRules>;
  /** Every event of the last step, in emission order. */
  readonly log: readonly Frozen<SimEvent>[];
  /** Every action taken, with the tick it took effect on (sim/actions.ts). */
  readonly actionLog: readonly Frozen<LoggedAction>[];
  // (Not on the view: the seed the match's dice start from. It is the server's, as the dice are.)
  readonly modeOptions: ModeOptions;
  soldier(id: number): Frozen<KnownSoldier> | undefined;
  /** FNV hash of the whole state. */
  stateHash(): number;
}

/**
 * Soldier `id` of the view as its own player knows it: its side's and its own fields there (sim/known.ts
 * `OwnSoldier`: its ammunition, its timers, what it picked, who is noticing it). `id` is the soldier the client's
 * player is (`ClientContext.localId`) — the one body a client is sent whole but for the server's own
 * (sim/interest/bodies.ts) —, so this is where client code says "mine"; tests/boundary-known.test.ts holds every
 * call to that id. Anyone else's soldier a client knows without those fields: read them off `view.soldier(id)`, where
 * the type has them perhaps absent, and say what is done without them.
 */
export function ownSoldier(view: Pick<SimView, "soldier">, id: number): Frozen<OwnSoldier> | undefined {
  return view.soldier(id) as Frozen<OwnSoldier> | undefined;
}

/** Is `s` the client's own soldier (`id`: `ClientContext.localId`)? Then it is known as its own player knows it (`ownSoldier`). */
export function isOwn(s: Frozen<KnownSoldier>, id: number): s is Frozen<OwnSoldier> {
  return s.id === id;
}

/**
 * Thing `e` (a record of kind `E`: name it) as its owner knows it — its owner's fields there (sim/known.ts `Own`: a
 * drone's battery and link, a hull's hit points) — when `mine`, the client's own soldier, owns it or sits in it: whom
 * a server sends them to (sim/interest/knowledge.ts). Else undefined: a client knows it without them.
 */
export function ownThing<E extends Entity>(e: Frozen<Known<E>> | undefined | null, mine: Readonly<OwnSoldier>): Frozen<Own<E>> | undefined {
  if (!e) return undefined;
  const thing = e as unknown as { readonly owner: number; readonly seats?: readonly number[] };
  return thing.owner === mine.id || thing.seats?.includes(mine.id) === true ? (e as unknown as Frozen<Own<E>>) : undefined;
}

export type { SimRead, WorldRead } from "./context";
