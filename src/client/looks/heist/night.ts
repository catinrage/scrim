/**
 * Heist's night eye (client/night-eye.ts): the sim's night is a sliver of moon — a guard sees six metres past the
 * lamps (sim/teams/mode-heist.ts HEIST_NIGHT) —, and drawn as it is, the ground between the pools is black: nothing
 * to plan a way through by. The thief's eye is used to the dark, so the picture is drawn with more:
 *
 * - ground no lamp reaches at about a tenth to a seventh of white, cool: a low moon's blue-grey, well under any
 *   lamp's warm pool or a flashlight's cone, which still read as light against it;
 * - the moon strong enough for walls and containers to throw a shadow, and the wall bases darkened hard: a wall's
 *   top, lit whole, stands clear of the floor at its foot;
 * - a room with no lamp on darker than the yard (about half of it), never black: its walls, its doors and what
 *   stands in it show.
 *
 * Tuned on the Depot's stills (tools/scenarios/heist-level.ts logs each spot's share of white).
 */
import type { NightEye } from "../../night-eye";

export const HEIST_NIGHT_EYE: NightEye = {
  moon: [0.017, 0.024, 0.038],
  sky: [0.018, 0.0245, 0.036],
  ground: [0.009, 0.011, 0.015],
  covered: 0.75,
  ao: 0.9,
};
