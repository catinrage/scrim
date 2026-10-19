/**
 * Arcana, batch 1 — space and time: the looks of the Rift Dagger, the Changeling Bolt, the Backstep Hourglass and the
 * Void Pearl (their definitions: sim/content/arcana/space.ts; their models: space-models.ts) and their icons.
 *
 * - **Rift Dagger**: in the right hand like the knife; its stab is the knife's, a blue arc off its edge. Thrown as a
 *   grenade is — the arm drawn back, the arc to the cursor in the rift's blue —, it turns end over end, sings off
 *   what it strikes, and lies glowing with a ring round it that closes as its time runs out. The jump: the air
 *   closing on a seam of light where its thrower left, the seam torn open where it lay (`warp`: the `rift` style).
 * - **Changeling Bolt**: held as a pistol. Its bolt is light (`energy`: no flash or brass; `bolt`): a white heart with
 *   a blue strand and an orange one wound round it, their motes trailing the twist behind it. Where it strikes a
 *   soldier the two change places: each comes out of a seam in one of the two colours, a thread of both between the
 *   places for a moment (`warp`: the `swap` style); spent on a wall, a pale fizzle.
 * - **Backstep Hourglass**: worn across the back (`pack`), its sand alight. Turned (`warp`: the `rewind` style): where
 *   it left the sand falls; its ghosts stand along the way it came on a thread of gold light, fading one after
 *   another as the thread is drawn back to it, gold motes running with it; where it stands again rings close on it
 *   and sand rises off the floor into it. Whoever went back sees what it saw before fade over what it sees now
 *   (`dissolve`).
 * - **Void Pearl**: in the right hand as a grenade is, thrown as one, a violet arc; a solid knock where it bounces.
 *   Open (`field`): the picture bent in toward it, a black heart boiling inside a violet rim, motes spiralling in,
 *   dust and brass and the fallen dragged to it. Its pop: the heart gone in a violet-white flash, a ring out, and a
 *   blast with no fire in it (`grenade.blast`) — its shock, the dust it lifts, the stones it throws.
 *
 * APPEND ONLY.
 */
import type { BoltLook, FieldLook, GrenadeLook, IconDef, ItemLook, WarpLook } from "../types";
import type { ArcanaLooks } from "./index";
import { BACKSTEP_HOURGLASS_MODEL, CHANGELING_BOLT_MODEL, RIFT_DAGGER_MODEL, VOID_PEARL_MODEL } from "./space-models";

/** Thrown ones are drawn this much larger than life (they read from the camera's height; the grenades' is 1.62). */
const THROWN_SCALE = 1.55;

/** The rift's blue: a seam of white-hot light in it, a hard blue-white flash where it opens, red sparks when it cannot. */
const RIFT: WarpLook = {
  style: "rift",
  color: [0.5, 1.7, 4.4],
  core: [3.4, 4.6, 6.0],
  light: [0.8, 1.9, 4.2],
  reach: 7,
  time: 0.3,
  seam: 2.0,
  close: 0.26,
  motes: 26,
  sparks: 30,
  ring: 2.6,
  warp: 0.5,
  fail: [3.8, 0.85, 0.5],
};

const RIFT_DAGGER_THROWN: GrenadeLook = {
  scale: THROWN_SCALE,
  half: 0.185,
  radius: 0.024,
  shader: 2,
  arc: [0.5, 1.6, 3.4],
  trail: [0.3, 0.95, 2.1],
  ring: 0.45,
};

const RIFT_DAGGER_LOOK: ItemLook = {
  id: "rift-dagger",
  model: RIFT_DAGGER_MODEL.id,
  hold: "blade",
  reload: "none",
  fire: "thrown-blade",
  swing: "knife",
  trail: { color: [0.9, 2.4, 4.6], width: 0.022, life: 0.16 },
  grenade: RIFT_DAGGER_THROWN,
  warp: RIFT,
  sound: { draw: "blade", clatter: 0.6, swing: "knife", bounce: "blade", warp: "rift" },
  icon: "rift-dagger",
  short: "Rift",
};

/** The changeling's two colours: the portal's blue and its orange. */
const BLUE = [0.5, 1.7, 4.6] as const;
const ORANGE = [4.8, 1.25, 0.12] as const;

/** The bolt: a white heart 7 cm round, the two strands 13 cm off its line, turning once every 90 cm. */
const CHANGELING: BoltLook = {
  core: [4.4, 4.4, 5.0],
  size: 0.07,
  strands: [BLUE, ORANGE],
  twist: 0.13,
  turns: 1.1,
  trail: 0.34,
  every: 0.09,
  light: [1.5, 1.3, 1.7],
  reach: 3.8,
  sparks: 14,
  kick: 0.03,
  shake: 0.03,
};

/** The change of places: one comes out in blue, the other in orange; a pale violet fizzle when it is spent on a wall. */
const CHANGE: WarpLook = {
  style: "swap",
  color: BLUE,
  other: ORANGE,
  core: [4.6, 4.6, 5.2],
  light: [0.5, 1.1, 2.6],
  reach: 5.5,
  time: 0.26,
  seam: 1.7,
  close: 0.24,
  motes: 18,
  sparks: 24,
  ring: 2.2,
  warp: 0.4,
  fail: [2.2, 1.6, 2.8],
};

const CHANGELING_BOLT_LOOK: ItemLook = {
  id: "changeling-bolt",
  model: CHANGELING_BOLT_MODEL.id,
  hold: "pistol",
  reload: "none",
  fire: "energy",
  bolt: CHANGELING,
  warp: CHANGE,
  sound: { draw: "pistol", clatter: 0.6, launch: "bolt", warp: "swap" },
  icon: "changeling-bolt",
  short: "Changeling",
};

/**
 * The hourglass's sand: gold alight, a paler heart, a dull puff when there is no room to go back to. Seven ghosts
 * at most, 0.9 m apart at least; they are gone in 0.9 s, what was seen before in 0.35.
 */
const SAND: WarpLook = {
  style: "rewind",
  color: [4.6, 2.2, 0.32],
  core: [5.4, 4.2, 1.9],
  light: [2.4, 1.5, 0.5],
  reach: 6,
  time: 0.32,
  seam: 0,
  close: 0.34,
  motes: 40,
  sparks: 28,
  ring: 2.4,
  warp: 0.45,
  fail: [1.5, 1.2, 0.8],
  ghosts: { count: 7, gap: 0.9, alpha: 0.72, fade: 0.5, sweep: 0.4 },
  dissolve: 0.35,
};

const BACKSTEP_HOURGLASS_LOOK: ItemLook = {
  id: "backstep-hourglass",
  model: BACKSTEP_HOURGLASS_MODEL.id,
  pack: BACKSTEP_HOURGLASS_MODEL.id,
  hold: "grenade",
  reload: "none",
  fire: "none",
  warp: SAND,
  sound: { draw: "grenade", warp: "rewind" },
  icon: "backstep-hourglass",
  short: "Backstep",
};

/**
 * The void: a heart half a metre through inside a violet rim, hanging over the heads of whoever it has drawn in
 * (they pile onto the pearl: at their height it was hidden under them); the picture bent in within about 2 m, a
 * ring of the bend closing on it every 0.55 s; a little violet light. Its end: a violet-white flash.
 */
const VOID: FieldLook = {
  heart: 0.62,
  lift: 1.95,
  color: [2.8, 0.8, 4.8],
  core: [4.6, 3.8, 5.4],
  bend: 0.6,
  lens: 1.9,
  pulse: 0.55,
  ring: 3.6,
  motes: 70,
  dust: 22,
  light: [0.5, 0.18, 0.95],
  reach: 4.5,
  flash: [2.4, 1.2, 3.8],
  flashReach: 8,
  flashTime: 0.3,
  sparks: 34,
  consume: { time: 0.55, turns: 0.65, range: 2.4 },
};

const VOID_PEARL_THROWN: GrenadeLook = {
  scale: THROWN_SCALE,
  half: 0.075,
  radius: 0.04,
  shader: 0,
  arc: [1.6, 0.55, 3.0],
  trail: [0.75, 0.26, 1.4],
  ring: 0.45,
  // Its pop: a small blast with no fire in it.
  blast: { size: 0.5, light: 0, burning: 0, fire: false },
};

const VOID_PEARL_LOOK: ItemLook = {
  id: "void-pearl",
  model: VOID_PEARL_MODEL.id,
  hold: "grenade",
  reload: "none",
  fire: "throw",
  grenade: VOID_PEARL_THROWN,
  field: VOID,
  sound: { draw: "grenade", bounce: "solid", field: "void" },
  icon: "void-pearl",
  short: "Void",
};

/** Two decimals (the icons' paths). */
const n2 = (v: number): string => String(Math.round(v * 100) / 100);

/** A circle of radius `r` at (cx, cy), as a closed path. */
const circle = (cx: number, cy: number, r: number): string => `M${n2(cx - r)} ${n2(cy)}a${n2(r)} ${n2(r)} 0 1 0 ${n2(2 * r)} 0a${n2(r)} ${n2(r)} 0 1 0 ${n2(-2 * r)} 0Z`;

/** A four-pointed spark at (cx, cy): `r` to its long points, `w` to its waist. */
const spark = (cx: number, cy: number, r: number, w: number): string =>
  `M${n2(cx)} ${n2(cy - r)}L${n2(cx + w)} ${n2(cy - w)}L${n2(cx + r)} ${n2(cy)}L${n2(cx + w)} ${n2(cy + w)}L${n2(cx)} ${n2(cy + r)}L${n2(cx - w)} ${n2(cy + w)}L${n2(cx - r)} ${n2(cy)}L${n2(cx - w)} ${n2(cy - w)}Z`;

/** Side on, the business end to the right (the kill feed's 64 × 20 frame); pieces that never overlap (even-odd). */
const SPACE_ICONS: readonly IconDef[] = [
  {
    // The Rift Dagger: its ring, the wrapped grip in three turns, the guard, the leaf with its fuller cut out, and
    // the rift's spark off its point.
    id: "rift-dagger",
    path: [
      `${circle(6.6, 10, 3.5)}${circle(6.6, 10, 1.9)}`,
      "M10.6 8.5H13.6V11.5H10.6Z",
      "M14.4 8.4H17.6V11.6H14.4Z",
      "M18.4 8.3H21.6V11.7H18.4Z",
      "M22.4 5.4H24.8V14.6H22.4Z",
      "M25.6 8.1L37 6.3Q45.6 6.2 51.6 10Q45.6 13.8 37 13.7L25.6 11.9ZM29 9.5V10.5H43L44.6 10L43 9.5Z",
      spark(57.4, 10, 4.9, 1.15),
    ].join(""),
  },
  {
    // The Changeling Bolt: the barrel with its two bands' gaps, the raked grip, the guard with its trigger, the fork's
    // two prongs with the bead between their roots, and two arrowheads passing each other off its mouth.
    id: "changeling-bolt",
    path: [
      "M7.4 4.2H11V10H7.4Q6.2 10 6.2 8.8V5.4Q6.2 4.2 7.4 4.2Z",
      "M11.8 4.2H35.6V10H11.8Z",
      "M36.4 3.8H39.4V10.4H36.4Z",
      "M8.6 10.8H17.6L15.4 18C15.1 19 14.3 19.4 13.3 19.4H8.2C7 19.4 6.3 18.6 6.6 17.4Z",
      "M18.4 10.8H31.6V12.4L29.4 16.6H17.4L17.9 14.9H28.2L29.7 12.4H18.4Z",
      "M20.6 12.4H22.3L21.2 14.5H20.2Z",
      "M40.2 4H51.4L53 4.9L51.4 5.8H40.2Z",
      "M40.2 8.4H51.4L53 9.3L51.4 10.2H40.2Z",
      circle(42.6, 7.1, 0.95),
      "M55.6 2.6L60.8 4.9L55.6 7.2Z",
      "M62.4 7.6L57.2 9.9L62.4 12.2Z",
    ].join(""),
  },
  {
    // The Backstep Hourglass: its two plates, the upper bulb nearly empty (its glass an outline), the lower one full,
    // two chevrons pointing back before it, and the ghosts it leaves behind it: three dots, each smaller.
    id: "backstep-hourglass",
    path: [
      "M22 1.2H42V3.4H22Z",
      "M22 16.6H42V18.8H22Z",
      "M23.6 4.2H40.4C40.4 7.6 37 8.8 33.2 9.8H30.8C27 8.8 23.6 7.6 23.6 4.2ZM25.8 5.6C26.6 7.2 29 8 32 8.6C35 8 37.4 7.2 38.2 5.6Z",
      "M30.8 10.4H33.2C37 11.4 40.4 12.6 40.4 15.8H23.6C23.6 12.6 27 11.4 30.8 10.4Z",
      "M12.2 5.2L6.2 10L12.2 14.8V11.9L9.8 10L12.2 8.1Z",
      "M18.8 5.2L12.8 10L18.8 14.8V11.9L16.4 10L18.8 8.1Z",
      circle(47.6, 10, 2),
      circle(53, 10, 1.45),
      circle(57.4, 10, 1),
    ].join(""),
  },
  {
    // The Void Pearl: the pearl with its glint cut out, a thin ring round it, and six streaks drawn in to it from
    // both sides, each a wedge narrowing to its point.
    id: "void-pearl",
    path: [
      `${circle(32, 10, 4.9)}${circle(30.3, 8.3, 1.25)}`,
      `${circle(32, 10, 8.1)}${circle(32, 10, 7)}`,
      "M8.6 2.6L9.4 4.4L23 8.7Z",
      "M5.6 9.1V10.9L22.8 10Z",
      "M8.6 17.4L9.4 15.6L23 11.3Z",
      "M55.4 2.6L54.6 4.4L41 8.7Z",
      "M58.4 9.1V10.9L41.2 10Z",
      "M55.4 17.4L54.6 15.6L41 11.3Z",
    ].join(""),
  },
];

export const SPACE_LOOKS: ArcanaLooks = {
  id: "space",
  icons: SPACE_ICONS,
  looks: [RIFT_DAGGER_LOOK, CHANGELING_BOLT_LOOK, BACKSTEP_HOURGLASS_LOOK, VOID_PEARL_LOOK],
  models: [RIFT_DAGGER_MODEL, CHANGELING_BOLT_MODEL, BACKSTEP_HOURGLASS_MODEL, VOID_PEARL_MODEL],
};
