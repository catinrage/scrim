/**
 * Arcana, batch 3 — nature and death: the looks of the Starfall Scroll, the Bloodthirst Blade, the Mirror Ward, the
 * Bonecaller and the Thornseed (their definitions: sim/content/arcana/nature.ts; their models: nature-models.ts) and
 * their icons.
 *
 * - **Starfall Scroll**: held open before the chest, its sigil alight. While it is in hand its holder sees where the
 *   meteor would come down: a ring of ember light on the ground, red where the call cannot be made (`call`). Read —
 *   both hands lift it to the eyes, motes rising off the sigil — and cast: thrust at the sky in a flash of its
 *   light. Then the fall (`fall`, the meteor's own look): the whistle building, a shadow gathering where it will
 *   strike and the ground under it starting to glow; the meteor crossing overhead with its tail of fire and smoke,
 *   shedding sparks, its light sweeping the ground; the strike — a blast near twice an HE's, a pillar of fire,
 *   rocks thrown out trailing sparks —, and what is left: seven fires round a crater, its heart molten for a while.
 * - **Bloodthirst Blade**: held as a blade, swung as a sword — a wide sweep, and a lunge for its thrust —, a crimson
 *   arc off its edge. Each blow that takes something tears motes of red light out of the wound (`leech`): thrown
 *   out along the blow, then drawn across into the chest of whoever swung it, which pulses with their colour as
 *   they arrive.
 * - **Mirror Ward**: carried, swung and shoved with as a riot shield is; blades crack it, and a ward worn through
 *   bursts into bright shards. What it throws back (`mirror`): where the round's tracer meets the glass, a hard
 *   glint of moonlight — a star laid along the way the round leaves —, a ring racing out, sparks down that way, a
 *   blink of cold light on the ground; the tracer itself bends there (its next leg). A rocket turned is all of that
 *   larger, with a ripple in the air.
 * - **Bonecaller**: a wand held out as a blade is. In hand, its holder sees which body its aim means: a ring of its
 *   green light turning round it (`raise`). The call — the wand held out low over the body and drawn up, wisps of
 *   the light running from it down to the body, the ground there beginning to glow —, and the rising: the ground
 *   breaks in a ring of the light, and what was a body gets up as a **skeleton** (the actor's look: bare bones, a
 *   skull, ribs — a row of the soldier palette of its own, in whatever side's ring it stands), motes climbing
 *   round it. It bleeds bone chips, not blood; when it falls its bones scatter and a last wisp goes up.
 * - **Thornseed**: a thorny pod thrown as a grenade is, a green arc ahead of it. Where it splits the hedge grows
 *   (its area's look, `hedge`: client/systems/arcana/hedge-fx.ts): tile after tile of thicket shouldering up out of
 *   the ground — the scene's `hedge` wall: clumps of leaf, dark between them, brown canes and pale thorns —, earth
 *   thrown aside and leaves bursting off each as it comes; standing, sprigs ragged out of its top and sides,
 *   stirring; cut, leaves and twigs flying; burning, flames along it and its leaves gone brown; withering, they fall.
 *
 * APPEND ONLY.
 */
import { CAMO, HEAD, PACK, TORSO, type Rgb, type SkinLook } from "../../rig/skins";
import type { ActorLook } from "../actor-looks";
import type { AreaLook, FireLook } from "../area-looks";
import type { CallLook, CraterLook, FallLook, GrenadeLook, HedgeLook, IconDef, ItemLook, LeechLook, MirrorLook, ProjectileLook, RaiseLook } from "../types";
import type { ArcanaLooks } from "./index";
import { BLOODTHIRST_BLADE_MODEL, BONECALLER_MODEL, MIRROR_WARD_MODEL, STARFALL_METEOR_MODEL, STARFALL_SCROLL_MODEL, THORNSEED_MODEL } from "./nature-models";

// ------------------------------------------------------------------ the Starfall Scroll

/** Ember light: the scroll's sigil, the mark it lays on the ground. */
const EMBER = [4.4, 1.7, 0.3] as const;

/** The call: a ring of ember light 3.2 m across where it would land, a hard red where it may not; a gold flash as it is cast. */
const STARFALL_CALL: CallLook = {
  sound: "scroll",
  mark: EMBER,
  deny: [4.2, 0.35, 0.2],
  ring: 3.2,
  glow: [3.6, 1.9, 0.5],
  motes: 26,
  light: [3.2, 1.9, 0.7],
  reach: 7,
  time: 0.35,
  sparks: 30,
};

/**
 * The crater: a bowl 2.3 m in radius, its rays out to 5.5 m; its heart molten for 14 s, lighting 7 m round it; a
 * pillar of fire 7 m tall as it strikes, thirty-odd rocks thrown out, embers raining back.
 */
const STARFALL_CRATER: CraterLook = {
  radius: 2.3,
  rays: 2.4,
  molten: [4.2, 1.3, 0.2],
  cool: 14,
  light: [2.0, 0.66, 0.15],
  reach: 7,
  pillar: 7,
  rocks: 34,
  embers: 60,
};

/**
 * The fall: a ball of fire 1 m through round its white-hot nose, a tongue of flame laid every 16 cm of its way and
 * gone in 0.6 s, sparks shed, black smoke after; its light reaching 11 m as it lands; under it a shadow growing to
 * 3.6 m across and the ground glowing red-hot out to 2.6 m.
 */
const STARFALL_FALL: FallLook = {
  glow: [1.5, 0.55, 0.12],
  heart: [5.0, 4.2, 2.6],
  size: 1.0,
  flame: [1.45, 0.6, 0.14],
  flameLife: 0.6,
  every: 0.16,
  sparks: 60,
  smoke: { color: [0.07, 0.062, 0.055], every: 0.9, size: 0.4, sizeEnd: 1.3, life: 1.8, alpha: 0.4, rise: 0.5, drift: 0.6 },
  light: [2.6, 1.0, 0.28],
  reach: 11,
  shadow: 3.6,
  dark: 0.72,
  ground: [1.1, 0.26, 0.04],
  spread: 2.6,
  crater: STARFALL_CRATER,
};

/**
 * The meteor: half as big again as life so it reads from overhead, turning slowly; its strike 1.8 HE's with less of
 * the smoke (the crater shows through), and the ground shakes.
 */
const STARFALL_METEOR_LOOK: ProjectileLook = {
  id: "starfall-meteor",
  model: STARFALL_METEOR_MODEL.id,
  scale: 1.5,
  spin: 2.2,
  blast: { size: 1.8, light: 2.2, burning: 10, boom: true, smoke: 0.4 },
  incoming: "meteor",
  fall: STARFALL_FALL,
};

const STARFALL_SCROLL_LOOK: ItemLook = {
  id: "starfall-scroll",
  model: STARFALL_SCROLL_MODEL.id,
  hold: "grenade",
  reload: "none",
  fire: "call",
  nature: { call: STARFALL_CALL },
  channel: { label: "Reading", hands: "read" },
  sound: { draw: "grenade", clatter: 0.2 },
  icon: "starfall-scroll",
  short: "Starfall",
};

/** The fires a meteor leaves: a Molotov's patch grown — taller, hotter at the root, more smoke — over its own soot. */
const STARFALL_FIRE_LOOK: FireLook = {
  height: 1.05,
  grain: 3.2,
  steps: 16,
  lean: 0.35,
  bright: 2.2,
  heat: 0.8,
  soot: 0.35,
  glow: 0.12,
  embers: 2.4,
  smoke: { puffs: 3, life: [2.2, 3.2], from: 0.9, rise: 0.95, size: [0.3, 1.1], drift: 0.4, wander: 0.3, color: [0.06, 0.055, 0.05], alpha: 0.3 },
  smokeGlow: [0.5, 0.17, 0.04],
  light: [2.4, 1.0, 0.28],
  lightRadius: 4.8,
  lightZ: 0.7,
  flicker: 0.4,
  haze: 0.5,
  scorch: 0.5,
};

// ------------------------------------------------------------------ the Bloodthirst Blade

/**
 * The blood it drinks: motes of crimson light, their hearts red too (not white-hot), 4.5 cm each — 2.4 for every ten points a blow
 * took, five at least and eighteen at most —, thrown 80 cm out of the wound and at the wielder two thirds of a
 * second later; a red pulse on it as they arrive.
 */
const BLOOD: LeechLook = {
  sound: "blood",
  color: [3.4, 0.16, 0.12],
  core: [2.3, 0.1, 0.08],
  size: 0.045,
  per10: 2.4,
  least: 5,
  most: 18,
  time: 0.65,
  burst: 0.8,
  light: [1.5, 0.1, 0.08],
  reach: 3.2,
  pulse: 0.4,
};

const BLOODTHIRST_BLADE_LOOK: ItemLook = {
  id: "bloodthirst-blade",
  model: BLOODTHIRST_BLADE_MODEL.id,
  hold: "blade",
  holdOffset: { forward: 0.02, up: 0.02 },
  reload: "none",
  fire: "melee",
  swing: "sword",
  trail: { color: [3.4, 0.3, 0.26], width: 0.032, life: 0.24 },
  nature: { leech: BLOOD },
  sound: { draw: "blade", clatter: 0.9, swing: "machete" },
  icon: "bloodthirst-blade",
  short: "Bloodthirst",
};

// ------------------------------------------------------------------ the Mirror Ward

/**
 * What it throws back: a glint of moonlight 30 cm across with a white heart, gone in 0.16 s — smaller than the
 * muzzle's flash that sent it: a glint, not a blast —; ten sparks down the way the round leaves; a blink of cold
 * light 3.5 m round it.
 */
const MOONLIGHT: MirrorLook = {
  sound: "ward",
  color: [1.3, 2.0, 3.4],
  core: [2.6, 3.0, 3.6],
  size: 0.3,
  time: 0.16,
  sparks: 10,
  light: [0.5, 0.8, 1.35],
  reach: 3.5,
};

const MIRROR_WARD_LOOK: ItemLook = {
  id: "mirror-ward",
  model: MIRROR_WARD_MODEL.id,
  hold: "blade",
  reload: "none",
  fire: "shield",
  swing: "bash",
  toggle: "shield",
  // What a swing into each stance is called, should the dial show one (a flick: it does not).
  modes: [
    { mode: "front", channel: "Bringing the ward up" },
    { mode: "aside", channel: "Swinging the ward aside" },
  ],
  // What blades (and a round past its limit of bounces) leave on the glass; its shards, bright silver.
  shield: { marks: ["shield-splat", "shield-crack"], sparks: 8, shards: [0.8, 0.88, 1.0] },
  nature: { mirror: MOONLIGHT },
  sound: { draw: "rifle", clatter: 1.1, swing: "bash", toggle: "shield", block: "shield" },
  icon: "mirror-ward",
  short: "Ward",
};

// ------------------------------------------------------------------ the Bonecaller

/** Old bone (linear): ivory gone a little yellow; in its hollows, darker. */
const OLD_BONE: Rgb = [0.56, 0.52, 0.4];
const BONE_SHADE: Rgb = [0.4, 0.37, 0.28];

/**
 * The raising: a sickly green light — a ring of it 1.5 m across round the body its holder means; fourteen wisps a
 * second down to the body while it calls; forty motes climbing round what stands up, in a light that reaches 5 m;
 * and twenty-six pieces of bone thrown out when it falls.
 */
const SOUL: RaiseLook = {
  sound: "bones",
  color: [0.5, 3.0, 1.1],
  core: [2.0, 3.6, 2.5],
  ring: 1.5,
  wisps: 14,
  motes: 40,
  light: [0.35, 1.5, 0.6],
  reach: 5,
  pieces: 26,
  piece: OLD_BONE,
};

const BONECALLER_LOOK: ItemLook = {
  id: "bonecaller",
  model: BONECALLER_MODEL.id,
  hold: "blade",
  holdOffset: { forward: 0.02, up: 0.02 },
  reload: "none",
  fire: "raise",
  nature: { raise: SOUL },
  channel: { label: "Calling", hands: "raise" },
  sound: { draw: "blade", clatter: 0.5 },
  icon: "bonecaller",
};

/**
 * A skeleton, as the soldier's rig draws it: bare bones — thin limbs, a skull for a head, ribs for a chest, nothing
 * worn or carried on its back —, all of it old bone; narrower through the chest than a soldier in its kit.
 */
const SKELETON_SKIN: SkinLook = {
  id: "skeleton",
  name: "Skeleton",
  note: "Bare bones: a skull, a ribcage, nothing worn",
  head: HEAD.Skull,
  torso: TORSO.Ribs,
  pack: PACK.None,
  camo: CAMO.None,
  legCamo: CAMO.None,
  rolled: false,
  knees: false,
  torsoSize: [0.125, 0.2, 0.26],
  cloth: OLD_BONE,
  pants: OLD_BONE,
  vest: OLD_BONE,
  strap: BONE_SHADE,
  boot: BONE_SHADE,
  glove: OLD_BONE,
  packColor: OLD_BONE,
  face: [0.62, 0.58, 0.46],
  camoA: [0, 0, 0],
  camoB: [0, 0, 0],
  gear: OLD_BONE,
  neck: BONE_SHADE,
  bones: true,
};

/** The skeleton's look: its kit; bone where a team's colour would be; chips of bone where a body would bleed. */
const SKELETON_LOOK: ActorLook = { id: "skeleton", color: OLD_BONE, sleeve: 1, skin: SKELETON_SKIN, chips: [0.62, 0.58, 0.46] };

// ------------------------------------------------------------------ the Thornseed

/** Its arc ahead of the throw: leaf green. */
const THORN_ARC: readonly [number, number, number] = [0.7, 2.3, 0.6];

/** The seed thrown: half as big again as life so it reads from overhead, its arc and the ring where it would split in green. */
const THORNSEED_THROWN: GrenadeLook = {
  scale: 1.62,
  half: 0.05,
  radius: 0.04,
  shader: 0,
  arc: THORN_ARC,
  trail: [THORN_ARC[0] * 0.35, THORN_ARC[1] * 0.35, THORN_ARC[2] * 0.35],
  ring: 0.5,
};

/**
 * The hedge: deep green leaves (brown when they die), brown canes, the sand's own colour for the earth it breaks;
 * seven sprigs a tile, each up to 36 cm; nine leaves off a tile at each step of its growing (half as many shaken
 * off by a blow), twenty-two leaves and twigs when one is cut down; burning, a fire's flames along it and a warm
 * light 6 m round it.
 */
const THORN: HedgeLook = {
  sound: "thorn",
  leaf: [0.075, 0.17, 0.04],
  dead: [0.2, 0.13, 0.05],
  cane: [0.15, 0.085, 0.045],
  earth: [0.55, 0.44, 0.3],
  sprigs: 7,
  sprig: 0.36,
  burst: 9,
  cut: 22,
  flame: 1.5,
  light: [2.2, 0.9, 0.25],
  reach: 6,
};

const THORNSEED_LOOK: ItemLook = {
  id: "thornseed",
  model: THORNSEED_MODEL.id,
  hold: "grenade",
  reload: "none",
  fire: "throw",
  grenade: THORNSEED_THROWN,
  sound: { draw: "grenade", bounce: "solid" },
  icon: "thornseed",
  short: "Thorn",
};

const NATURE_AREA_LOOKS: Readonly<Record<string, AreaLook>> = {
  "starfall-fire": { style: "fire", fire: STARFALL_FIRE_LOOK },
  "thorn-hedge": { style: "none", hedge: THORN },
};

/** Two decimals (the icons' paths). */
const n2 = (v: number): string => String(Math.round(v * 100) / 100);

/** A circle of radius `r` at (cx, cy), as a closed path. */
const circle = (cx: number, cy: number, r: number): string => `M${n2(cx - r)} ${n2(cy)}a${n2(r)} ${n2(r)} 0 1 0 ${n2(2 * r)} 0a${n2(r)} ${n2(r)} 0 1 0 ${n2(-2 * r)} 0Z`;

/** Side on, the business end to the right (the kill feed's 64 × 20 frame); pieces that never overlap (even-odd). */
const NATURE_ICONS: readonly IconDef[] = [
  {
    // The Starfall Scroll: the scroll open between its two rods — three lines of script cut out of the sheet —, and
    // the meteor coming down on the right: its head, and three streaks of its tail back up to the left.
    id: "starfall-scroll",
    path: [
      "M5.2 1.6H7.6Q8.8 1.6 8.8 2.8V17.2Q8.8 18.4 7.6 18.4H5.2Q4 18.4 4 17.2V2.8Q4 1.6 5.2 1.6Z",
      "M24.4 1.6H26.8Q28 1.6 28 2.8V17.2Q28 18.4 26.8 18.4H24.4Q23.2 18.4 23.2 17.2V2.8Q23.2 1.6 24.4 1.6Z",
      "M9.6 3.6H22.4V16.4H9.6ZM11.6 6H20.4V7.4H11.6ZM11.6 9.3H20.4V10.7H11.6ZM11.6 12.6H17.6V14H11.6Z",
      circle(53.6, 13.4, 4.4),
      "M33.4 1.6L49.2 8.4L47.6 10.6Z",
      "M38.6 1.2L52.2 6.6L50.6 8.2Z",
      "M32.2 6.2L46.8 12L45.8 14Z",
      circle(60.2, 4.4, 1.1),
      circle(43.4, 16.6, 0.95),
    ].join(""),
  },
  {
    // The Bloodthirst Blade: its pommel, the grip, the guard and its two horns swept forward, the blade swelling to
    // its belly and hooked to the point — its fuller cut out —, and three drops of what it drinks running back
    // under it toward the hilt, each smaller.
    id: "bloodthirst-blade",
    path: [
      circle(5.6, 10, 2.7),
      "M8.8 8.4H19.2V11.6H8.8Z",
      "M20 5.6H22.6V14.4H20Z",
      "M22.6 5.6L27.4 3.2L24.4 7.3Z",
      "M22.6 14.4L27.4 16.8L24.4 12.7Z",
      "M23.4 7.6L44 5.2Q54.4 4.6 60.6 8.2Q55 14.4 44 14.2L23.4 12.4ZM27.4 9.4H46L48.2 10L46 10.6H27.4Z",
      circle(52.6, 17.6, 1.15),
      circle(45.6, 17.9, 0.9),
      circle(39.6, 18, 0.7),
    ].join(""),
  },
  {
    // The Mirror Ward, face on: its frame — the glass cut out of it —, the eye in the glass with its pupil cut out,
    // and a round thrown back off its right edge: in from the upper right, out to the lower right (its arrow's head).
    id: "mirror-ward",
    path: [
      "M11.6 1.2H32.4V11Q32.4 16.8 22 19.2Q11.6 16.8 11.6 11ZM13.8 3.4V11Q13.8 15 22 17Q30.2 15 30.2 11V3.4Z",
      circle(22, 8.8, 3.3),
      circle(22, 8.8, 1.2),
      "M57.78 1.33L58.22 2.67L35.22 10.17L34.78 8.83Z",
      "M35.83 11.88L36.17 10.52L56.17 15.52L55.83 16.88Z",
      "M55.83 18.11L56.75 14.43L60.46 17.32Z",
    ].join(""),
  },
  {
    // The Bonecaller, side on: the bone's two knuckles, its shaft with the thong's band cut out of it, the skull on
    // its end — its socket and the gap of its teeth cut out —, and three motes of what it raises going up behind it.
    id: "bonecaller",
    path: [
      circle(5, 7.4, 2.5),
      circle(5, 12.6, 2.5),
      "M7 8.4H42.6V11.6H7ZM16.4 8.4V11.6H18.4V8.4ZM20.6 8.4V11.6H22.6V8.4Z",
      "M43.4 4.6Q49 1.2 54.6 3.4Q59.8 5.6 59.8 10.4Q59.8 13.6 57.4 14.6V17.6H47.6V14.8Q43.4 13.6 43.4 9.4ZM50.2 7.2A2.3 2.3 0 1 0 54.8 7.2A2.3 2.3 0 1 0 50.2 7.2ZM50 15.4V17.6H51.2V15.4ZM53 15.4V17.6H54.2V15.4Z",
      circle(30, 3.6, 1.2),
      circle(35.6, 1.9, 0.95),
      circle(25, 5, 0.8),
    ].join(""),
  },
  {
    // The Thornseed: the pod on the left — its seam cut out of it, a thorn off its top and its foot, the shoot's
    // curl over it — and what grows of it on the right: three canes rising out of the ground line, thorns off each.
    id: "thornseed",
    path: [
      "M5 10.4Q5 4.4 12.6 4.4Q20.2 4.4 20.2 10.4Q20.2 16.4 12.6 16.4Q5 16.4 5 10.4ZM12 5.6V15.2H13.2V5.6Z",
      "M12.6 4.4L11.4 1L14.2 3.8Z",
      "M8 15.2L5.4 18.6L9.8 16.2Z",
      "M17.4 15.2L20 18.6L15.6 16.2Z",
      "M16.6 3.6Q20 0.6 23.4 2.6Q20.6 2.4 18 4.8Z",
      "M28 17.6H61V19.2H28Z",
      "M33 17.6L33.8 6.4L35.4 6.6L35 17.6ZM33.4 12L30.4 10.4L33.5 10.6ZM35.2 9L38 7.2L35.3 10.4Z",
      "M43 17.6L44.4 2.4L46 2.6L45.2 17.6ZM43.6 11L40.4 9.2L43.7 9.6ZM45.6 6.4L48.6 4.4L45.7 7.8ZM45.3 13.6L48 12.4L45.4 14.8Z",
      "M53.4 17.6L54.6 7.4L56.2 7.6L55.4 17.6ZM54 13L51 11.4L54.1 11.6ZM55.8 10L58.6 8.2L55.9 11.4Z",
    ].join(""),
  },
];

export const NATURE_LOOKS: ArcanaLooks = {
  id: "nature",
  icons: NATURE_ICONS,
  looks: [STARFALL_SCROLL_LOOK, BLOODTHIRST_BLADE_LOOK, MIRROR_WARD_LOOK, BONECALLER_LOOK, THORNSEED_LOOK],
  projectileLooks: [STARFALL_METEOR_LOOK],
  models: [STARFALL_SCROLL_MODEL, STARFALL_METEOR_MODEL, BLOODTHIRST_BLADE_MODEL, MIRROR_WARD_MODEL, BONECALLER_MODEL, THORNSEED_MODEL],
  areaLooks: NATURE_AREA_LOOKS,
  actorLooks: [SKELETON_LOOK],
};
