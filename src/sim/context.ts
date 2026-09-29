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

export interface SimContext {
  readonly state: SimState;
  readonly map: GameMap;
  /** The entity store over `state.entities` (sim/world/world.ts). */
  readonly world: World;
  /** Where a mode (later a script) may change what happens: a blow, a heal … (sim/hooks.ts). */
  readonly hooks: SimHooks;
  emit<K extends keyof SimEventMap>(type: K, payload: SimEventMap[K]): void;
}
