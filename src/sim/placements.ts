/**
 * Map placements into entities (foundation §3.3): `SPAWNERS`, the code
 * registry that turns each `EntityPlacement` a map carries (its kind is a
 * PLACEMENT_KINDS id, sim/map-placements.ts: the map's vocabulary) into
 * entities at `populate()`, in the map's order, after the dummies and racks.
 *
 * Today only `item` has one: an item spawn is a rack with no rack prop
 * (sim/drops.ts): the gun its `params.item` names lies on the ground there,
 * and E takes a fresh one; RACK_RESPAWN seconds later another lies there. Its
 * id and its first weapon's come from the map's range (`World.place`), so a
 * map's item spawns shift no soldier's id; a refill takes the next id. The other
 * kinds — vehicles, emplacements, the drone station — get theirs with their
 * entity kinds (phases 7–8); until then the sim leaves them to the map.
 */
import { ITEMS } from "./content";
import { placeRack } from "./drops";
import type { GameMap } from "./game-map";
import { slotOf } from "./items/legacy";
import type { EntityPlacement, PlacementKind } from "./map-placements";
import type { GunId } from "./types";
import type { World } from "./world/world";

/** What makes a placement's entities. */
export type Spawner = (world: World, map: GameMap, p: EntityPlacement) => void;

/** A gun an item spawn can hold (what a rack holds: an item of the primary or the secondary category), or null. */
function gunOf(item: unknown): GunId | null {
  const def = typeof item === "string" ? ITEMS.find(item) : undefined;
  if (!def) return null;
  const slot = slotOf(def);
  return slot === 0 || slot === 1 ? (def.id as GunId) : null;
}

/** An item spawn: its gun lying on the ground, handed out like a rack's. One whose item the sim does not know holds nothing. */
function spawnItem(world: World, map: GameMap, p: EntityPlacement): void {
  const weapon = gunOf(p.params?.item);
  if (!weapon) return;
  placeRack(world, { x: p.x, y: p.y, angle: p.angle, prop: -1, weapon, shelf: map.groundAt(p.x, p.y) }, true);
}

/** SPAWNERS: placement kind → what it makes (code registry; a kind without one is only the map's for now). */
export const SPAWNERS: Readonly<Partial<Record<PlacementKind, Spawner>>> = {
  item: spawnItem,
};

/** Every placement of the map that has a spawner, in the map's order. */
export function spawnPlacements(world: World, map: GameMap): void {
  for (const p of map.data.entities) SPAWNERS[p.kind as PlacementKind]?.(world, map, p);
}
