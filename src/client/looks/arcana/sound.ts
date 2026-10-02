/**
 * Arcana, batch 5 — sound: the looks of the Echo Bell, the Whisper Stone and the Banshee Horn (their definitions:
 * sim/content/arcana/sound.ts; their models and icons beside this file). A nod to the game's old name and to its
 * sister game: sound here is sight.
 *
 * - **Echo Bell**: a bronze hand bell in the right hand, its mouth forward, rung with a flick of the wrist (it is
 *   swung as a knife is). Its wave is seen (`sonic.pulse`, client/systems/arcana/pulse-fx.ts): a ring of gold light
 *   — bronze's own voice — sweeping out with fainter rings in its wake and the picture bending a little along it,
 *   drawn at the height of what is under it, so where it goes through a wall it rides over the wall's top: the ring
 *   bends over what it passes. Light and a ring of motes where it left. Each enemy it finds leaves an echo for the
 *   ringer's side, in the cool colour of the answer: a point of light where he stood and rings going out from it
 *   for as long as he stays marked. It sounds a struck bell ringing down for seconds, and a small clear note for
 *   each echo, off the bell's own scale.
 * - **Whisper Stone**: a slate pebble in the right hand (`grenade` hold), a spiral and a rim of marks cut into it
 *   and alight in a cold pale blue; thrown as the grenades are, a solid knock where it bounces, a pale blue arc. Where
 *   it comes to rest it lies as it is (its `decoy`: client/renderers/decoy.ts) — and to anyone not of its thrower's
 *   side that is all: a stone on the floor, and sounds. Its thrower's side sees it awake (`sonic.decoy`,
 *   client/systems/arcana/decoy-fx.ts): motes of its light rising off it, a breath of light and a small ring at each
 *   sound it makes, its voice thrown as a thread to where the sound seems to come from, and that sound's ring
 *   marked as false (the HUD's); they hear it whisper as it wakes, and sigh as it falls silent.
 * - **Banshee Horn**: a black war horn bound in silver, held in both hands as a rifle is, a pale green light in the
 *   dark of its bell; blown, it kicks in the hands as a gun does. Its scream is seen (`sonic.scream`,
 *   client/systems/arcana/scream-fx.ts): the air torn in a fan — fronts of pale light racing down its cone one after
 *   another, broken where a wall stops them, threads of the same light among them —, streaks of driven air, the
 *   floor's dust lifted as the first front passes and thrown along, a pale light down the cone, the picture bent
 *   along rings racing down it; the camera kicks for whoever blew it and shakes hard for whoever stands in it. What it throws — brass, chips, the fallen — goes by the sim's own push. It sounds a horn's blare under a
 *   shriek that leaps and falls, and a flat slap for each thing it bats back.
 *
 * APPEND ONLY.
 */
import type { DecoyLook, GrenadeLook, ItemLook, PulseLook, ScreamLook } from "../types";
import type { ArcanaLooks } from "./index";
import { SOUND_ICONS } from "./sound-icons";
import { BANSHEE_HORN_MODEL, ECHO_BELL_MODEL, SOUND_MATERIALS, SOUND_MODELS, WHISPER_STONE_MODEL } from "./sound-models";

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

// ------------------------------------------------------------------ the Whisper Stone

/** Thrown ones are drawn this much larger than life (the grenades' 1.62: they read from the camera's height). */
const THROWN_SCALE = 1.62;

/** The stone's cold light. */
const WHISPER: readonly [number, number, number] = [0.5, 1.05, 1.9];

const WHISPER_STONE_THROWN: GrenadeLook = {
  scale: THROWN_SCALE,
  half: 0.05,
  radius: 0.04,
  shader: 0,
  arc: [0.75, 1.5, 2.6],
  trail: [0.26, 0.52, 0.9],
  ring: 0.45,
};

/** Awake, for its thrower's side: two dozen motes as it wakes and three a second after, a glow a hand across and a ring out to 0.9 m at each sound, a puff of dust at its end. */
const WHISPER_DECOY: DecoyLook = { sound: "whisper", color: WHISPER, motes: 24, drift: 3, glow: 0.2, ring: 0.9, dust: 9 };

const WHISPER_STONE_LOOK: ItemLook = {
  id: "whisper-stone",
  model: WHISPER_STONE_MODEL.id,
  hold: "grenade",
  reload: "none",
  fire: "throw",
  grenade: WHISPER_STONE_THROWN,
  sonic: { decoy: WHISPER_DECOY },
  sound: { draw: "grenade", bounce: "solid" },
  icon: "whisper-stone",
  short: "Whisper",
};

// ------------------------------------------------------------------ the Banshee Horn

/**
 * Its scream: eight fronts of pale green-white light leaving one after another at 30 m/s, two dozen tears racing
 * among them, four dozen streaks of air, seven dozen puffs of dust; a pale light down the cone; three rings of bent
 * picture racing down it, as hard as a grenade's and half as wide, and the air shimmering over it for half a second after; a
 * kick and a shake for whoever blew it, a hard shake for whoever stands at its mouth.
 */
const BANSHEE_SCREAM: ScreamLook = {
  sound: "banshee",
  fronts: 8,
  glow: [0.42, 0.98, 0.72],
  core: [1.25, 2.1, 1.7],
  width: 0.1,
  speed: 30,
  tears: 26,
  tear: 1.5,
  streaks: 44,
  color: [0.9, 0.97, 0.93],
  alpha: 0.5,
  dust: 84,
  light: [0.85, 2.3, 1.6],
  flare: 0.5,
  ripples: 3,
  warp: 0.6,
  bend: 0.6,
  haze: 0.9,
  linger: 0.5,
  kick: 0.16,
  shake: 0.07,
  struck: 0.2,
};

const BANSHEE_HORN_LOOK: ItemLook = {
  id: "banshee-horn",
  model: BANSHEE_HORN_MODEL.id,
  hold: "rifle",
  holdOffset: { forward: 0.03, up: 0.02 },
  reload: "none",
  fire: "scream",
  sonic: { scream: BANSHEE_SCREAM },
  sound: { draw: "rifle", clatter: 0.8 },
  icon: "banshee-horn",
  short: "Banshee",
};

export const SOUND_LOOKS: ArcanaLooks = {
  id: "sound",
  icons: SOUND_ICONS,
  looks: [ECHO_BELL_LOOK, WHISPER_STONE_LOOK, BANSHEE_HORN_LOOK],
  models: SOUND_MODELS,
  materials: SOUND_MATERIALS,
};
