/**
 * The actors' looks (the sim's ACTORS, sim/content/actors.ts): what a player sees of a body that is not dressed by
 * its team — a skeleton something raised —, by its actor's id. An actor without one (a soldier) wears its team look's
 * kit (team-looks.ts); one with one is drawn in a palette row of its own, after the teams' rows (the soldier
 * shader's tables: render/glsl/entity-soldier-skins.ts), whatever side it is on — its side shows in the ring round
 * its feet.
 *
 * A registry file, like the item looks' and the models': Arcana's batches add theirs (client/looks/arcana/).
 *
 * APPEND ONLY (the palette's rows follow this order).
 */
import { Registry } from "../../sim/registry";
import { ACTORS } from "../../sim/content";
import type { Rgb, SkinLook } from "../rig/skins";
import { DEADWATCH_ACTOR_LOOKS } from "./deadwatch-actors";
import { ARCANA_ACTOR_LOOKS } from "./arcana";
import { SHARDFALL_ACTOR_LOOKS } from "./shardfall-heroes";

export interface ActorLook {
  /** The actor it dresses (ACTORS). */
  readonly id: string;
  /** Its colour where a team's would be on a body (linear), and its sleeves' shade: its palette row's. */
  readonly color: Rgb;
  readonly sleeve: number;
  /** Its kit: one row of the soldier palette, with shapes of its own (a skull, ribs, bare bones). */
  readonly skin: SkinLook;
  /**
   * What a blow knocks off it in place of blood (linear, lit): chips and a puff of dust — and it leaves no blood on
   * the floor, the wall or under it. Absent: it bleeds.
   */
  readonly chips?: Rgb;
}

export const ACTOR_LOOKS = new Registry<ActorLook>("actor look").add(...ARCANA_ACTOR_LOOKS).add(...DEADWATCH_ACTOR_LOOKS).add(...SHARDFALL_ACTOR_LOOKS);

/** The look of actor `actor`, if it has one of its own (a soldier: none — its team dresses it). */
export const actorLookOf = (actor: string): ActorLook | undefined => ACTOR_LOOKS.find(ACTORS.find(actor)?.look ?? actor);
