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
 * map's item spawns shift no soldier's id; a refill takes the next id.
 *
 * `mg` and `mortar` (the emplacements round) are emplacements: the definition
 * whose `placement` is the kind (EMPLACEMENTS: an MG nest, a mortar pit), facing
 * the placement's angle, for the team of its `params.team` spawn group.
 * `pickup` and `humvee` (Phase 8) are vehicles the same way (VEHICLES); `car`
 * and `tank` wait for their definitions, the drone station for its kind.
 */
import { ITEMS } from "./content";
import type { SimContext } from "./context";
import { placeRack } from "./drops";
import type { ItemId } from "./items/types";
import type { EntityPlacement, PlacementKind } from "./map-placements";
import { emplacementFor, placeEmplacement } from "./seats/emplacement";
import { placeStation } from "./drone/station";
import { placeVehicle, vehicleFor } from "./vehicles/vehicle";
import { placeSwitch } from "./lamps/switch";
import { placeDoor } from "./doors/door";
import { placeSafe } from "./heist/safe";
import { placeWindow } from "./heist/security";

/** What makes a placement's entities. */
export type Spawner = (ctx: SimContext, p: EntityPlacement) => void;

/**
 * An item an item spawn can hold — what a rack holds: a gun (`droppable` true; not one that lies as a thing of its
 * own, the bomb; not what only the hands let go of, a knife or a medkit) —, or null.
 */
function spawnable(item: unknown): ItemId | null {
  const def = typeof item === "string" ? ITEMS.find(item) : undefined;
  return def?.droppable === true && def.lies === undefined ? def.id : null;
}

/** An item spawn: its gun lying on the ground, handed out like a rack's. One whose item the sim does not know holds nothing. */
function spawnItem(ctx: SimContext, p: EntityPlacement): void {
  const weapon = spawnable(p.params?.item);
  if (!weapon) return;
  placeRack(ctx, { x: p.x, y: p.y, angle: p.angle, prop: -1, weapon, shelf: ctx.map.groundAt(p.x, p.y) }, true);
}

/** An emplacement: the definition that stands for the placement's kind (an MG nest, a mortar pit), if there is one. */
function spawnEmplacement(ctx: SimContext, p: EntityPlacement): void {
  const def = emplacementFor(p.kind);
  if (def) placeEmplacement(ctx, p, def);
}

/** A vehicle: the definition that stands for the placement's kind (a pickup, a Humvee), if there is one yet — and the rules want vehicles. */
function spawnVehicle(ctx: SimContext, p: EntityPlacement): void {
  if (!ctx.state.rules.vehicles) return;
  const def = vehicleFor(p.kind);
  if (def) placeVehicle(ctx, p, def);
}

/** SPAWNERS: placement kind → what it makes (code registry; a kind without one is only the map's for now). */
export const SPAWNERS: Readonly<Partial<Record<PlacementKind, Spawner>>> = {
  item: spawnItem,
  // appended (the emplacements, sim/seats/emplacement.ts)
  mg: spawnEmplacement,
  mortar: spawnEmplacement,
  // appended (Phase 7: the drone, sim/drone/station.ts)
  "drone-station": (ctx, p) => void placeStation(ctx, p),
  // appended (Phase 8: the vehicles, sim/vehicles/vehicle.ts; a kind with no definition yet — the car, the tank —
  // stays the map's)
  car: spawnVehicle,
  pickup: spawnVehicle,
  humvee: spawnVehicle,
  tank: spawnVehicle,
  // appended (Heist's world pieces: sim/lamps/switch.ts)
  switch: (ctx, p) => void placeSwitch(ctx, p),
  // appended (Heist's world pieces: sim/doors/door.ts)
  door: (ctx, p) => void placeDoor(ctx, p),
  // appended (Heist: sim/heist/safe.ts)
  safe: (ctx, p) => void placeSafe(ctx, p),
  // appended (the quad, sim/content/vehicles.ts)
  quad: spawnVehicle,
  // appended (Heist security pass, M14: breakable glass windows)
  window: (ctx, p) => void placeWindow(ctx, p),
};

/** Every placement of the map that has a spawner, in the map's order. */
export function spawnPlacements(ctx: SimContext): void {
  for (const p of ctx.map.data.entities) SPAWNERS[p.kind as PlacementKind]?.(ctx, p);
}
