/**
 * What gameplay modules (weapons, damage, drops, dummies, …) get from the sim:
 * the state to change, the map to query, the world's entity store, the hook
 * lists and the event channel. `Sim` implements it; tests may pass a Sim
 * directly.
 */
import type { SimEventMap } from "./events";
import type { GameMap } from "./game-map";
import type { SimHooks } from "./hooks";
import type { SimState } from "./state";
import type { World } from "./world/world";

/**
 * The entity store's queries (sim/world/world.ts): what a function that only asks of the world takes. The store is
 * one; so is the frozen store of the client's view (sim/view.ts `WorldView`) — which is no `World`, so nothing that
 * spawns or removes can be handed it.
 */
export type WorldRead = Pick<World, "get" | "all" | "sightBlockers" | "hasFootprints" | "hasBlockers" | "soldier" | "near" | "along">;

/**
 * What a query of the sim asks for: the state, the map and the entity store's queries — no event channel, no hooks,
 * nothing to spawn or remove with. The sim's own context is one, and so is the read-only view the client gets
 * (sim/view.ts `SimView`). A function that takes the whole `SimContext` may change the sim (it can emit, and what
 * emits acts), and cannot be handed a view: type a function that only asks with `SimRead`.
 */
export interface SimRead {
  readonly state: SimState;
  readonly map: GameMap;
  readonly world: WorldRead;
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
}

/** Is `ctx` a prediction's: one that must leave everything but its own soldier as it is (`SimContext.predicting`)? */
export const isPrediction = (ctx: Pick<SimContext, "predicting">): boolean => ctx.predicting !== undefined;

/**
 * May `ctx` write the body `id` — shove it, hold it, wear its plate down, dose it? Any body, unless it is a
 * prediction's context, which writes its own soldier alone. What writes a body it was not handed as its own (another
 * soldier in a blast's cone, the bearer of a plate a round stopped on) asks first.
 */
export const mayWrite = (ctx: Pick<SimContext, "predicting">, id: number): boolean => ctx.predicting === undefined || ctx.predicting === id;
