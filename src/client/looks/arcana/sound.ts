/**
 * Arcana, batch 5 — sound: the looks of the Echo Bell (its definition: sim/content/arcana/sound.ts; its model and its
 * icon beside this file). A nod to the game's old name and to its sister game: sound here is sight.
 *
 * - **Echo Bell**: a bronze hand bell in the right hand, its mouth forward, rung with a flick of the wrist (it is
 *   swung as a knife is). Its wave is seen (`sonic.pulse`, client/systems/arcana/pulse-fx.ts): a ring of gold light
 *   — bronze's own voice — sweeping out with fainter rings in its wake and the picture bending a little along it,
 *   drawn at the height of what is under it, so where it goes through a wall it rides over the wall's top: the ring
 *   bends over what it passes. Light and a ring of motes where it left. Each enemy it finds leaves an echo for the
 *   ringer's side, in the cool colour of the answer: a point of light where he stood and rings going out from it
 *   for as long as he stays marked. It sounds a struck bell ringing down for seconds, and a small clear note for
 *   each echo, off the bell's own scale.
 *
 * APPEND ONLY.
 */
import type { ItemLook, PulseLook } from "../types";
import type { ArcanaLooks } from "./index";
import { SOUND_ICONS } from "./sound-icons";
import { ECHO_BELL_MODEL, SOUND_MATERIALS, SOUND_MODELS } from "./sound-models";

// ------------------------------------------------------------------ the Echo Bell

/**
 * Its wave: a gold ring a hand wide with two fainter ones 0.8 m apart behind it, white-gold where it rides over a
 * wall; the picture bent a little along it; a warm light 6 m round where it was rung, two dozen motes. Its echoes:
 * pale cyan — a point at a body's height, a ring out to 1.5 m twice a second.
 */
const ECHO_PULSE: PulseLook = {
  sound: "bell",
  color: [1.05, 0.64, 0.19],
  crest: [1.6, 1.1, 0.42],
  ridge: 0.06,
  wake: 2,
  gap: 0.8,
  fade: 0.42,
  warp: 0.06,
  light: [2.0, 1.4, 0.62],
  reach: 6,
  motes: 26,
  echo: { color: [0.36, 0.95, 1.2], point: 0.13, every: 0.5, ring: 1.5, life: 0.95 },
};

const ECHO_BELL_LOOK: ItemLook = {
  id: "echo-bell",
  model: ECHO_BELL_MODEL.id,
  hold: "blade",
  holdOffset: { forward: 0.02, up: 0.06 },
  reload: "none",
  // Rung as a blade is swung (the `pulse` style: the rig swings it, nothing leaves a muzzle, nobody is struck).
  fire: "pulse",
  swing: "knife",
  sonic: { pulse: ECHO_PULSE },
  sound: { draw: "grenade", clatter: 0.7 },
  icon: "echo-bell",
  short: "Bell",
};

export const SOUND_LOOKS: ArcanaLooks = {
  id: "sound",
  icons: SOUND_ICONS,
  looks: [ECHO_BELL_LOOK],
  models: SOUND_MODELS,
  materials: SOUND_MATERIALS,
};
