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
 * - **Tide Orb**: a glass float full of sea in a net of cord, thrown as the grenades are; a deep teal arc. Where it
 *   lands it bursts (`gush`, client/systems/arcana/water-fx.ts): a column of white water and a crown of drops thrown
 *   up and out, spray racing out low, a mist over it — and its pool (`water`): standing water stamped onto the ground
 *   (dark and mirror-bright, in the hollows first as it drains, wet ground after), ringed by ripples, thrown up by
 *   whoever wades through it, steaming where it reaches a fire. **Soaked** shows on the body: water running off it,
 *   a glisten on it, the wet it leaves where it walks; a blue chip in the HUD. It sounds a deep slap and its drops
 *   pattering down (`burst: "water"`).
 * - **Stormcaller Staff**: a staff of dark wood with a ball of storm in a brass claw at its head, held as a rifle is.
 *   Its bolt is lightning (`lightning`, client/systems/arcana/lightning.ts): a jagged, forking channel — white-hot
 *   in a violet-blue glow — from the staff's head to what it strikes, and thinner ones from body to body as it chains,
 *   struck three times over in a third of a second; its flash lights the scene 13 m round for an instant, sparks fly
 *   where it lands, and its thunder cracks and rolls. Whoever it stuns shows the taser's arcs over the body.
 * - **Gale Fan**: a folding fan of black lacquer and cream paper, held open and flat as a blade is and beaten as a
 *   machete is swung. Its gust is seen (`gust`, client/systems/arcana/gust-fx.ts): pale streaks of air racing out
 *   down its cone, dust lifted along the ground with them, a ripple in the air; the particles in its way are shoved
 *   along and smoke is torn off a cloud it blows on — a cloud it carries leans the way it goes. It sounds its leaf
 *   snapping open and the rush of air.
 *
 * APPEND ONLY.
 */
import type { AreaLook, FrostLook, WaterLook } from "../area-looks";
import type { StatusLook } from "../status-looks";
import type { GushLook, GustLook, LightningLook } from "../element-looks";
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

// ------------------------------------------------------------------ the Tide Orb

/** The orb bursting: a column and a crown thrown 3 m up and out, spray racing out to the pool's rim, a mist, a glint. */
const TIDE_GUSH: GushLook = {
  drops: 110,
  speed: 5.2,
  up: 5.4,
  water: [0.3, 0.58, 0.82],
  spray: [0.86, 0.93, 1.0],
  puffs: 38,
  roll: 3.1,
  life: 0.9,
  mist: 9,
  glint: [1.3, 1.9, 2.3],
  size: 1.5,
};

const TIDE_ARC: readonly [number, number, number] = [0.5, 1.9, 2.1];

const TIDE_ORB_LOOK: GrenadeLook = {
  scale: THROWN_SCALE,
  half: 0.07,
  radius: 0.06,
  shader: 0,
  arc: TIDE_ARC,
  trail: trail(TIDE_ARC),
  ring: 0.5,
};

/** Its pool: the whole of its area, rippling (three faint rings a second at its fullest), splashing underfoot, steaming on fire. */
const TIDE_WATER: WaterLook = {
  reach: 1,
  ripples: 3,
  ring: 0.6,
  life: 1.3,
  glint: [0.11, 0.15, 0.18],
  wade: 9,
  water: [0.3, 0.58, 0.82],
  steam: 30,
  vapour: [0.9, 0.92, 0.94],
};

const TIDE_POOL_LOOK: AreaLook = { style: "none", water: TIDE_WATER };

/** Soaked: water running off the body, glints on it, a damp patch under it that dries in a couple of seconds. */
const SOAKED_LOOK: StatusLook = {
  id: "soaked",
  icon: "status-soaked",
  label: "Soaked",
  color: "#5fb4e6",
  hud: true,
  body: { kind: "wet", drops: 22, color: [0.36, 0.62, 0.84], glints: 5, glint: [0.9, 1.25, 1.5], print: 0.7, reach: 0.42 },
};

// ------------------------------------------------------------------ the Stormcaller Staff

/** Its lightning: a thin white-hot channel in a violet-blue glow, jagged in 40 cm pieces, a fork every metre and a half or so. */
const STORM_LIGHTNING: LightningLook = {
  core: [3.4, 3.8, 4.8],
  glow: [0.5, 0.7, 2.0],
  width: 0.034,
  halo: 0.15,
  piece: 0.4,
  jag: 0.5,
  forkEvery: 1.6,
  fork: 0.4,
  time: 0.34,
  strokes: 3,
  light: [1.9, 2.4, 4.0],
  reach: 13,
  flash: 0.06,
  sparks: 26,
  arc: 0.7,
};

// ------------------------------------------------------------------ the Gale Fan

/** Its wind: four dozen pale streaks leaving at 16 m/s, dust along the ground, the particles in its way shoved at up to 9 m/s. */
const GALE_GUST: GustLook = {
  streaks: 48,
  color: [0.97, 0.96, 0.93],
  alpha: 0.5,
  speed: 16,
  dust: 30,
  shove: 9,
  wisps: 18,
  embers: 56,
  ember: [3.4, 1.4, 0.28],
  warp: 0.07,
};

const ITEM_LOOKS: readonly ItemLook[] = [
  {
    id: "rime-flask",
    model: "rime-flask",
    hold: "grenade",
    reload: "none",
    fire: "throw",
    grenade: RIME_FLASK_LOOK,
    elements: { crack: RIME_CRACK },
    sound: { draw: "grenade", bounce: "solid", shatter: "ice" },
    icon: "rime-flask",
    short: "Rime",
  },
  {
    id: "tide-orb",
    model: "tide-orb",
    hold: "grenade",
    reload: "none",
    fire: "throw",
    grenade: TIDE_ORB_LOOK,
    elements: { gush: TIDE_GUSH },
    sound: { draw: "grenade", bounce: "solid", burst: "water" },
    icon: "tide-orb",
    short: "Tide",
  },
  {
    id: "stormcaller-staff",
    model: "stormcaller-staff",
    hold: "rifle",
    holdOffset: { forward: 0.02, up: 0 },
    reload: "none",
    // A beam (its Fire is one, a tick a press): nothing out of its head but the bolt, which its lightning draws.
    fire: "beam",
    elements: { lightning: STORM_LIGHTNING },
    sound: { draw: "rifle", clatter: 0.9 },
    icon: "stormcaller-staff",
    short: "Storm",
  },
  {
    id: "gale-fan",
    model: "gale-fan",
    hold: "blade",
    holdOffset: { forward: 0.03, up: 0.02 },
    reload: "none",
    fire: "gust",
    swing: "machete",
    elements: { gust: GALE_GUST },
    sound: { draw: "blade", clatter: 0.4 },
    icon: "gale-fan",
    short: "Gale",
  },
];

export const ELEMENTS_LOOKS: ArcanaLooks = {
  id: "elements",
  icons: ELEMENTS_ICONS,
  looks: ITEM_LOOKS,
  models: ELEMENTS_MODELS,
  areaLooks: { "rime-ice": RIME_ICE_LOOK, "tide-pool": TIDE_POOL_LOOK },
  statusLooks: [SOAKED_LOOK],
};
