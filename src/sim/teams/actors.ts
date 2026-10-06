/**
 * Actors (foundation F6, P6b; docs/design/foundation.md §3.9): the body a
 * soldier fights in — `Soldier.actor`, an id into ACTORS (content/actors.ts),
 * set when it joins from its team's definition (`TeamDef.actor`). What the sim
 * reads of it: the radius and hit points a soldier (re)spawns with, what
 * healing tops up to, its resistance profile (sim/damage/damage.ts), its speed
 * (sim/soldiers.ts `maxSpeed`) and its stance — the heights standing and
 * crouched, the crouch's time, speed, stride and steadiness (sim/stance.ts).
 * What it `carries` is asked before it takes anything up (`mayCarry`: sim/pickup.ts); its `brain` is data a mode may
 * name over (sim/brains.ts).
 *
 * Every soldier is a `soldier` today, so every number is the one the sim had
 * before actors (the golden master holds it).
 */
import { ACTORS, ITEMS } from "../content";
import { DEFAULT_ACTOR } from "../content/actors";
import type { ItemId } from "../items/types";
import type { ActorDef, StanceDef } from "./types";

export { DEFAULT_ACTOR } from "../content/actors";

/** Anything that names its actor (a soldier); absent: the default one (a plain `{ crouch }` in a test). */
export interface HasActor {
  readonly actor?: string;
}

/** The default actor: a soldier. */
export const SOLDIER_ACTOR: ActorDef = ACTORS.get(DEFAULT_ACTOR);

/** The soldier's stance (sim/stance.ts: CROUCH is its crouch). */
export const SOLDIER_STANCE: StanceDef = SOLDIER_ACTOR.stance;

/** The actor `x` fights as (throws for an unknown id). The default one needs no lookup: it is asked for every sight line. */
export function actorOf(x: HasActor): ActorDef {
  const id = x.actor;
  return id === undefined || id === DEFAULT_ACTOR ? SOLDIER_ACTOR : ACTORS.get(id);
}

/** Its stance: heights and crouch. */
export const stanceOf = (x: HasActor): StanceDef => actorOf(x).stance;

/** Its personal space (m): how far from its centre it keeps other soldiers' (ActorDef.crowdRadius). */
export const crowdOf = (x: HasActor): number => actorOf(x).crowdRadius;

/** The least distance between two soldiers' centres (m): the sum of their personal spaces (sim/separate.ts). */
export const spacing = (a: HasActor, b: HasActor): number => crowdOf(a) + crowdOf(b);

/**
 * May `x` take item `id` up: is the item's category one its body carries (`ActorDef.carries`)? A soldier carries every
 * category; the Hollow none (their claws are given, never taken up: sim/pickup.ts asks this before a pickup).
 */
export function mayCarry(x: HasActor, id: ItemId): boolean {
  const a = actorOf(x);
  return a === SOLDIER_ACTOR || a.carries.includes(ITEMS.get(id).category);
}
