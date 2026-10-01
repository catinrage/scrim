/**
 * Arcana, batch 1 — space and time: the looks of the Rift Dagger, the Changeling Bolt, the Backstep Hourglass and the
 * Void Pearl (their definitions: sim/content/arcana/space.ts; their models: space-models.ts) and their icons.
 *
 * - **Rift Dagger**: in the right hand like the knife; its stab is the knife's, a blue arc off its edge. Thrown as a
 *   grenade is — the arm drawn back, the arc to the cursor in the rift's blue —, it turns end over end, sings off
 *   what it strikes, and lies glowing with a ring round it that closes as its time runs out. The jump: the air
 *   closing on a seam of light where its thrower left, the seam torn open where it lay (`warp`: the `rift` style).
 *
 * APPEND ONLY.
 */
import type { GrenadeLook, IconDef, ItemLook, WarpLook } from "../types";
import type { ArcanaLooks } from "./index";
import { RIFT_DAGGER_MODEL } from "./space-models";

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
];

export const SPACE_LOOKS: ArcanaLooks = {
  id: "space",
  icons: SPACE_ICONS,
  looks: [RIFT_DAGGER_LOOK],
  models: [RIFT_DAGGER_MODEL],
};
