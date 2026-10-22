/**
 * Shardfall's heroes' bodies (sim/content/shardfall.ts): a soldier's, with each hero's health, speed and size. Apart
 * from the heroes' data, which the game's script bundles and so must not pull in the actors' registry.
 */
import type { ActorDef } from "../teams/types";
import { ACTOR_DEFS } from "./actors";
import { HEROES, heroActor } from "./shardfall";

export const HERO_ACTORS: readonly ActorDef[] = HEROES.map((h) => ({ ...ACTOR_DEFS[0]!, id: heroActor(h.id), name: h.name, hp: h.hp, speed: h.speed, radius: h.radius, crowdRadius: h.radius + 0.1 }));
