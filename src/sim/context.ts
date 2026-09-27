/**
 * What gameplay modules (weapons, damage, drops, dummies, …) get from the sim:
 * the state to change, the map to query and the event channel. `Sim`
 * implements it; tests may pass a Sim directly.
 */
import type { SimEventMap } from "./events";
import type { GameMap } from "./game-map";
import type { SimState } from "./state";

export interface SimContext {
  readonly state: SimState;
  readonly map: GameMap;
  emit<K extends keyof SimEventMap>(type: K, payload: SimEventMap[K]): void;
}
