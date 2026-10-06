/**
 * Nightfall's night eye (client/night-eye.ts): the sim's night darkens from dusk to its middle and lightens toward
 * dawn (sim/nightfall/night.ts: the moon dims to a sliver at midnight), and an unlit body is made out only a few
 * metres off. The picture keeps the ground readable for an eye used to the dark — a cold blue-grey under any lamp's
 * warm pool, a flashlight's cone or a flare's red light, which read as light against it —, a little darker than a
 * heist's: the night is the Hollow's, and the lights are the survivors' drama.
 */
import type { NightEye } from "../../night-eye";

export const NIGHTFALL_NIGHT_EYE: NightEye = {
  moon: [0.014, 0.02, 0.034],
  sky: [0.015, 0.0205, 0.031],
  ground: [0.0075, 0.0095, 0.013],
  covered: 0.7,
  ao: 0.9,
};
