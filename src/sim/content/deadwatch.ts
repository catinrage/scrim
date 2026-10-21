/** Deadwatch's infected bodies. The custom script chooses and tunes these ordinary registry actors. */
import type { ActorDef } from "../teams/types";
import type { ResistanceProfile } from "../damage/types";
import { HOLLOW_ACTOR, HOLLOW_FLESH } from "./nightfall";
import { INFECTED } from "./deadwatch-roster";
import {ACTOR_DEFS} from "./actors";

export const DEADWATCH_PROFILES: readonly ResistanceProfile[] = [
  { ...HOLLOW_FLESH, id: "infected-plated", scale: { ...HOLLOW_FLESH.scale, bullet: 0.58, pellet: 0.65, explosive: 1.3 } },
];
export const DEADWATCH_ACTORS: readonly ActorDef[] = [...INFECTED.map(d=>({
 ...HOLLOW_ACTOR,id:d.id,name:d.name,hp:d.hp,speed:d.speed,brain:d.brain??"hunter",profile:d.profile??HOLLOW_FLESH.id,attacksBuildings:true,
 radius:d.radius??HOLLOW_ACTOR.radius,crowdRadius:(d.radius??HOLLOW_ACTOR.radius)+.1,
 carries:d.kit?["primary","secondary","heavy","melee","equipment"]:HOLLOW_ACTOR.carries,
 ...(d.height?{stance:{...HOLLOW_ACTOR.stance,eye:d.height*.875,chest:d.height*.625,top:d.height}}:{}),
})),{...ACTOR_DEFS[0]!,id:"deadwatch-operative",name:"Operative"}];

/** Minimal spawn kits; the custom script deals the real starter and progression. */
export const DEADWATCH_SPAWN_KIT = [{ item: "knife" }, { item: "p2000" }, { item: "flashlight" }] as const;
export const DEADWATCH_INFECTED_KIT = [{ item: "hollow-claws" }] as const;
/** Functional support and weapon installations only: no walls, gates, towers or other blocking plans. */
export const DEADWATCH_BUILDINGS = ["floodlight","supply-depot","med-tent","sentry-turret","flame-sentry","spotter-mortar","interceptor","tesla-coil"] as const;
