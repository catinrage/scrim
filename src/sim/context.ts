/**
 * What gameplay modules (weapons, damage, drops, dummies, …) get from the sim:
 * the state to change, the map to query, the world's entity store, the hook
 * lists and the event channel. `Sim` implements it; tests may pass a Sim
 * directly.
 */
import type { AreaEntity } from "./areas/types";
import type { ContentSet } from "./content-set";
import type { SimEvent, SimEventMap } from "./events";
import type { GameMap } from "./game-map";
import type { SimHooks } from "./hooks";
import type { Known, KnownEntity, KnownSoldier, KnownState } from "./known";
import type { Judging } from "./rewind";
import type { SimState } from "./state";
import type { ModeOptions } from "./teams/mode-registry";
import type { Entity, EntityKindDef } from "./world/entity";
import type { World } from "./world/world";

/**
 * The entity store's queries (sim/world/world.ts): what a function that only asks of the world takes — and what they
 * find is what a client may know of it (sim/known.ts: nothing of the server's). The store is one; so is the frozen
 * store of the client's view (sim/view.ts `WorldView`) — which is no `World`, so nothing that spawns or removes can
 * be handed it.
 */
export interface WorldRead extends Pick<World, "hasFootprints" | "hasBlockers" | "near" | "along"> {
  get(id: number): KnownEntity | undefined;
  all<V, E extends Entity & V>(kind: EntityKindDef<E, V>): readonly V[];
  sightBlockers(): readonly Known<AreaEntity>[];
  soldier(id: number): KnownSoldier | undefined;
}

/**
 * What a query of the sim asks for: the state, the map and the entity store's queries — no event channel, no hooks,
 * nothing to spawn or remove with — **as a client may know them** (sim/known.ts): a rule a server and a client both
 * ask is written against this, so it reads nothing of the server's (a bot's mind, the dice), by its type. The sim's
 * own context is one — the truth holds all a client may know —, and so is the read-only view the client gets
 * (sim/view.ts `SimView`). A function that takes the whole `SimContext` may change the sim (it can emit, and what
 * emits acts) and reads all of it, and cannot be handed a view; one that only asks, but of the whole — a server's
 * filter, a bot's senses — takes `SimWhole`.
 */
export interface SimRead {
  readonly state: KnownState;
  readonly map: GameMap;
  readonly world: WorldRead;
}

/** The entity store's queries over the whole of it: what a server-side question takes (`SimWhole`). */
export type WorldWhole = Pick<World, "get" | "all" | "sightBlockers" | "hasFootprints" | "hasBlockers" | "soldier" | "near" | "along">;

/**
 * The sim to ask, whole: its state with the server's own in it. What a question only a server asks takes — its
 * interest filter, which must read everything to say what each client may have of it. The sim's own context is one;
 * a client's view is not (its state has no server field: sim/view.ts).
 */
export interface SimWhole {
  readonly state: SimState;
  readonly map: GameMap;
  readonly world: WorldWhole;
}

export interface SimContext {
  readonly state: SimState;
  readonly map: GameMap;
  /** The entity store over `state.entities` (sim/world/world.ts). */
  readonly world: World;
  /** Where a mode (later a script) may change what happens: a blow, a heal … (sim/hooks.ts). */
  readonly hooks: SimHooks;
  emit<K extends keyof SimEventMap>(type: K, payload: SimEventMap[K]): void;
  // appended (prediction's seam, sim/predict.ts)
  /**
   * The one soldier this context may write, by id: a prediction's own (its events, its spawns, its blows and its dice
   * are kept from the world by the context itself; the few places that write another body or an entity directly — what
   * E acts on, a status dosed on someone else, a hole carved through smoke, a detonator — ask this and do nothing).
   * Absent: the sim's own context, which writes everything.
   */
  readonly predicting?: number;
  // appended (lag compensation, sim/rewind.ts)
  /**
   * The soldier whose command is being stepped with a rewind, and the tick the others are judged at for it: what
   * strikes at once meets them where they stood then. Null or absent: nobody's — the present.
   */
  readonly judging?: Judging | null;
  // appended (M9: a mode's knobs changed in play — the `setModeOptions` action)
  /**
   * The mode's knobs as the match has them now (sim/sim.ts `modeOptions`: its own over the mode's defaults, and what
   * `setModeOptions` changed since): what a mode that reads them again at its next round reads (Strike's). Absent: a
   * context that has none to give (a prediction's).
   */
  readonly modeOptions?: ModeOptions;
  // appended (Buildings batch 4: acoustic sensors read the tick's emitted sounds)
  /** Events emitted so far in the current tick, in emission order (Sim.log; absent on prediction contexts). */
  readonly log?: readonly SimEvent[];
  /** Active content set for this match (`M4.1`: defaults to `defaultContentSet()` on `Sim`). */
  readonly content?: ContentSet;
}

/** Is `ctx` a prediction's: one that must leave everything but its own soldier as it is (`SimContext.predicting`)? */
export const isPrediction = (ctx: Pick<SimContext, "predicting">): boolean => ctx.predicting !== undefined;

/**
 * May `ctx` write the body `id` — shove it, hold it, wear its plate down, dose it? Any body, unless it is a
 * prediction's context, which writes its own soldier alone. What writes a body it was not handed as its own (another
 * soldier in a blast's cone, the bearer of a plate a round stopped on) asks first.
 */
export const mayWrite = (ctx: Pick<SimContext, "predicting">, id: number): boolean => ctx.predicting === undefined || ctx.predicting === id;
