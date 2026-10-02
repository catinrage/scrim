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
 * - the sim's own mutators: `step`, `dispatch`, `addSoldier`, `reset`, `emit`,
 *   the hooks … are simply not on the view;
 * - writes into the state: every field is read-only (`Frozen`), and an
 *   array's mutating methods cannot be called;
 * - the world's and the map's mutators: the view's world has the store's
 *   queries only (`WorldView` is no `World`: `spawn` and `remove` are not
 *   there) and what they return is frozen; the map's `setTile` and
 *   `applyTiles` cannot be called.
 *
 * A frozen value is still assignable to its plain type, so the sim's query
 * functions — `friendly(st, a, b)`, `eyeHeight(s)`, `links(world)` … — take
 * it as it is: the read side of the sim is called as before. A sim function
 * that changes the sim takes its whole context (`SimContext`: its `emit`,
 * its hooks) or its entity store (`World`), neither of which a view is:
 * `SimRead` and `WorldRead` (sim/context.ts) are all a query may ask for.
 * (What is left open: a function that writes a soldier or an entity it is
 * handed — `restock(s)` — takes a frozen one too. None is called from the
 * client; tests/boundary-view.test.ts keeps the list of what is.)
 */
import type { AreaEntity } from "./areas/types";
import type { LoggedAction } from "./actions";
import type { TileChange } from "./damage/types";
import type { EventStamp, SimEvent, SimEventMap } from "./events";
import type { GameMap } from "./game-map";
import type { SimRules, SimState, Soldier } from "./state";
import type { ModeOptions } from "./teams/modes";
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

// (`any`: the kind's own entity type is read off it below.)
type AnyKind = EntityKindDef<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type EntityOf<K> = K extends EntityKindDef<infer E> ? E : never;
/** `World.all`, its entities frozen: the signature a call picks first (the store's own stays behind it, so the view still passes where the store's queries are asked for). */
type FrozenAll = <K extends AnyKind>(kind: K) => readonly Frozen<EntityOf<K>>[];

/**
 * The entity store, to query: its queries alone (sim/context.ts `WorldRead`), and what they find is frozen. It is no
 * `World`: nothing is spawned, removed or re-indexed through it, and no sim function that takes the store can be
 * handed it.
 */
export interface WorldView extends Pick<World, "hasFootprints" | "hasBlockers" | "near" | "along"> {
  get(id: number): Frozen<Entity> | undefined;
  all: FrozenAll & World["all"];
  sightBlockers(): readonly Frozen<AreaEntity>[];
  soldier(id: number): Frozen<Soldier> | undefined;
}

/** The sim, to read (see the header). */
export interface SimView {
  /** The whole state, frozen. */
  readonly state: Frozen<SimState>;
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
  readonly seed: number;
  readonly modeOptions: ModeOptions;
  soldier(id: number): Frozen<Soldier> | undefined;
  /** FNV hash of the whole state. */
  stateHash(): number;
}

export type { SimRead, WorldRead } from "./context";
