/** Deadwatch's infected bodies. The custom script chooses and tunes these ordinary registry actors. */
import type { ActorDef } from "../teams/types";
import type { ResistanceProfile } from "../damage/types";
import { HOLLOW_ACTOR, HOLLOW_FLESH } from "./nightfall";

export const DEADWATCH_PROFILES: readonly ResistanceProfile[] = [
  { ...HOLLOW_FLESH, id: "infected-plated", scale: { ...HOLLOW_FLESH.scale, bullet: 0.58, pellet: 0.65, explosive: 1.3 } },
];
export const DEADWATCH_ACTORS: readonly ActorDef[] = [
  { ...HOLLOW_ACTOR, id: "infected-shambler", name: "Shambler", hp: 80, speed: 0.48, brain: "hunter" },
  { ...HOLLOW_ACTOR, id: "infected-runner", name: "Runner", hp: 55, speed: 0.95, brain: "hunter", crowdRadius: 0.32 },
  { ...HOLLOW_ACTOR, id: "infected-brute", name: "Brute", hp: 320, speed: 0.38, brain: "hunter", radius: 0.46, crowdRadius: 0.6 },
  { ...HOLLOW_ACTOR, id: "infected-plated", name: "Plated", hp: 180, speed: 0.52, brain: "hunter", profile: "infected-plated" },
  { ...HOLLOW_ACTOR, id: "infected-reaper", name: "Reaper", hp: 1100, speed: 0.6, brain: "hunter", radius: 0.56, crowdRadius: 0.72 },
];

/** Minimal spawn kits; the custom script deals the real starter and progression. */
export const DEADWATCH_SPAWN_KIT = [{ item: "knife" }, { item: "p2000" }, { item: "flashlight" }] as const;
export const DEADWATCH_INFECTED_KIT = [{ item: "hollow-claws" }] as const;
