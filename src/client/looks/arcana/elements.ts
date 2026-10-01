/**
 * Arcana, batch 2 — elements: the looks of the Rime Flask, the Stormcaller Staff, the Tide Orb and the Gale Fan
 * (their definitions: sim/content/arcana/elements.ts; their models and icons beside this file).
 *
 * - **Rime Flask**: a flask in the right hand (`grenade` hold), thrown as the grenades are, a solid knock if it
 *   bounces off a body; a pale cyan arc. Where it lands it cracks open (`crack`, client/systems/cryo-fx.ts): a small
 *   hard white-blue flash, glass and ice flung out glinting, crystals in the air, a breath of vapour — and the ground
 *   freezes over (its area's look): a sheet of ice stamped into the snow layer (`ice`: glazed blue, white at its
 *   ragged rim, the lamps streaking across it), rime's feathers creeping at its rim and up the foot of the walls and a
 *   thin mist lying low over it (`frost`, the freeze grenade's ground: thinner, no cloud to speak of), the ground
 *   left wet when it has gone. It sounds its glass and the sheet cracking as it sets (`shatter: "ice"`).
 *
 * APPEND ONLY.
 */
import type { AreaLook, FrostLook } from "../area-looks";
import type { BurstLook, GrenadeLook, ItemLook } from "../types";
import { ELEMENTS_ICONS } from "./elements-icons";
import { ELEMENTS_MODELS } from "./elements-models";
import type { ArcanaLooks } from "./index";

/** Thrown ones are drawn this much larger than life (the grenades' 1.62: they read from the camera's height). */
const THROWN_SCALE = 1.62;

/** A thrown one's trail: its arc's colour, dimmer (the grenades'). */
const trail = (arc: readonly [number, number, number]): [number, number, number] => [arc[0] * 0.35, arc[1] * 0.35, arc[2] * 0.35];

// ------------------------------------------------------------------ the Rime Flask

/** The flask cracking open: a small hard flash, glass and ice flung a couple of metres, crystals, a low breath of vapour. */
const RIME_CRACK: BurstLook = {
  light: [2.1, 3.3, 5.6],
  reach: 7,
  time: 0.26,
  glow: [0.9, 1.45, 2.2],
  size: 1.15,
  shards: 30,
  ice: [0.66, 0.82, 0.95],
  speed: 4.6,
  crystals: 38,
  glint: [2.0, 2.8, 3.6],
  puffs: 16,
  vapour: [0.82, 0.91, 1.0],
  roll: 2.6,
  life: 1.8,
};

const RIME_ARC: readonly [number, number, number] = [1.1, 2.2, 2.7];

const RIME_FLASK_LOOK: GrenadeLook = {
  scale: THROWN_SCALE,
  half: 0.1,
  radius: 0.045,
  shader: 2,
  arc: RIME_ARC,
  trail: trail(RIME_ARC),
  ring: 0.5,
  crack: RIME_CRACK,
};

/**
 * What creeps round the sheet: rime's feathers at its rim and up the walls' feet (kept off its glazed heart: `fringe`),
 * a thin mist lying ankle deep over it, a glint now and then; wet ground for a while after.
 */
const RIME_FROST: FrostLook = {
  color: [0.78, 0.88, 1.0],
  opacity: 0.13,
  top: 0.38,
  roll: 0.16,
  swirl: 0.03,
  rime: [0.86, 0.93, 1.0],
  reach: 1.1,
  creep: 1.5,
  climb: 0.42,
  sparkle: 1,
  wet: 5,
  glints: 16,
  fringe: 1,
};

const RIME_ICE_LOOK: AreaLook = { style: "frost", frost: RIME_FROST, ice: { reach: 1 } };

const ITEM_LOOKS: readonly ItemLook[] = [
  {
    id: "rime-flask",
    model: "rime-flask",
    hold: "grenade",
    reload: "none",
    fire: "throw",
    grenade: RIME_FLASK_LOOK,
    sound: { draw: "grenade", bounce: "solid", shatter: "ice" },
    icon: "rime-flask",
    short: "Rime",
  },
];

export const ELEMENTS_LOOKS: ArcanaLooks = {
  id: "elements",
  icons: ELEMENTS_ICONS,
  looks: ITEM_LOOKS,
  models: ELEMENTS_MODELS,
  areaLooks: { "rime-ice": RIME_ICE_LOOK },
};
