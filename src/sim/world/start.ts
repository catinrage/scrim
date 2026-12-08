/**
 * The world as its match began (sim/round-restore.ts: a new round puts the map back as it was): what the map placed
 * and the mode's start left standing — a copy of every entity that is not round-scoped (doors, switches, dummies,
 * racks, vehicles, emplacements …) —, the tile changes the start made (a shut door's doorway) and the lamps.
 *
 * Taken by the sim once its map is populated and its mode set up (sim/sim.ts `setupMode`: as it is made, and at a
 * restart). It follows from the map, the mode and the content alone, so every sim of a match holds the same one — a
 * server's, a replay's, a snapshot loaded into a sim made for that match —, and none of it is state: nothing hashed,
 * nothing sent. Kept beside the world's store it describes, never in it.
 */
import type { TileChange } from "../damage/types";
import { clonePlain } from "../snapshot";
import type { SimState } from "../state";
import type { Entity } from "./entity";
import { kindOf } from "./kind-registry";
import type { World } from "./world";

/** The world's start: its pieces by id (copies, in id order), its tile changes by tile index, its lamps. */
export interface WorldStart {
  readonly pieces: ReadonlyMap<number, Readonly<Entity>>;
  readonly tiles: ReadonlyMap<number, Readonly<TileChange>>;
  readonly lamps: readonly number[];
}

const STARTS = new WeakMap<World, WorldStart>();

/** `world`, over `state`, is as its match begins: remember it (see the header). */
export function markStart(world: World, state: Readonly<SimState>): void {
  const pieces = new Map<number, Entity>();
  for (const e of state.entities) if (!e.dead && !kindOf(e).roundScoped) pieces.set(e.id, clonePlain(e));
  const tiles = new Map<number, TileChange>();
  for (const t of state.tiles) tiles.set(t.i, { ...t });
  STARTS.set(world, { pieces, tiles, lamps: state.lamps.slice() });
}

/** How `world` was as its match began (none: a store no sim began a match on). */
export const startOf = (world: World): WorldStart | undefined => STARTS.get(world);
