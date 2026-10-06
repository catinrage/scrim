/**
 * The actors (docs/design/foundation.md §3.9, P6b): the bodies soldiers fight
 * in — size, hit points, the heights and crouch of the crouch round
 * (sim/stance.ts), speed, resistance profile, what they carry, how their bots
 * think. Today every soldier is a `soldier`; zombies and hostages are more
 * actors later. Data, so no code names an actor but through its team
 * (TeamDef.actor) or a mode.
 *
 * APPEND ONLY: a new actor at the end.
 */
import type { ActorDef } from "../teams/types";
import { AIM_HEIGHT, EYE_HEIGHT, MAX_HP, SOLDIER_RADIUS } from "../types";
import { CATEGORY_DEFS } from "./categories";

/** The actor a soldier is unless its team says otherwise. */
export const DEFAULT_ACTOR = "soldier";

export const ACTOR_DEFS: readonly ActorDef[] = [
  {
    id: DEFAULT_ACTOR,
    name: "Soldier",
    radius: SOLDIER_RADIUS,
    // 0.8 m apart centre to centre: the drawn soldier and its gun are wider than its 0.3 m body, and pressed any closer two look as if they pass through each other.
    crowdRadius: 0.4,
    hp: MAX_HP,
    profile: "soldier",
    speed: 1,
    // The crouch round's numbers: standing eye 1.6, chest 1.2, top 1.8 m — over a low wall (0.95 m: sim/map-types.ts
    // SOLID_HEIGHT) every one of them; a full crouch 0.75, 0.65, 0.9 — under it every one, so a soldier crouched
    // against a low wall is hidden from, blind to and out of the line of fire of what is beyond it (crouch cover, as in
    // CS: the owner, 2026-10-06) — in 0.18 s, a third of the run speed, short steps, 0.6 of the spread.
    stance: {
      eye: EYE_HEIGHT,
      chest: AIM_HEIGHT,
      top: 1.8,
      crouch: { time: 0.18, eyeDrop: 0.85, chestDrop: 0.55, topDrop: 0.9, speed: 0.34, stride: 0.55, spread: 0.6 },
    },
    carries: CATEGORY_DEFS.map((c) => c.id),
    brain: "soldier",
  },
];
