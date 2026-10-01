/**
 * The noise maker's look (P7a's recipe: a definition, a look, a model; Heist's world pieces) and its icon.
 *
 * - **Noise maker**: a wind-up tin clacker in the right hand (`grenade` hold); its key clicks as it is wound (the
 *   pin's time), it is thrown as the grenades are, a hollow knock when it bounces, a warm yellow arc. Where it comes
 *   to rest it rattles — its `noise` event: the sound (audio/synth-fixtures.ts), the ring out to its reach
 *   (ui/ui-events.ts) — and lies there shaking, then still, for a few seconds (client/renderers/projectile.ts).
 *
 * APPEND ONLY.
 */
import type { GrenadeLook, IconDef, ItemLook } from "../types";

/** Thrown ones are drawn this much larger than life (the grenades' 1.62: they read from the camera's height). */
const THROWN_SCALE = 1.62;

const NOISE_MAKER_LOOK: GrenadeLook = {
  scale: THROWN_SCALE,
  half: 0.085,
  radius: 0.045,
  shader: 2,
  arc: [2.3, 1.7, 0.5],
  trail: [0.8, 0.6, 0.18],
  ring: 0.45,
  husk: { time: 8, shake: 1.3 },
};

export const NOISE_LOOKS: readonly ItemLook[] = [
  {
    id: "noise-maker",
    model: "noise-maker",
    hold: "grenade",
    reload: "none",
    fire: "throw",
    grenade: NOISE_MAKER_LOOK,
    sound: { draw: "grenade", bounce: "hollow", pin: "switch", noise: "rattle" },
    icon: "noise-maker",
    short: "Noise",
  },
];

/** Two decimals (the icons' paths). */
const n2 = (v: number): string => String(Math.round(v * 100) / 100);

/** A circle of radius `r` at (cx, cy), as a closed path. */
const circle = (cx: number, cy: number, r: number): string => `M${n2(cx - r)} ${n2(cy)}a${n2(r)} ${n2(r)} 0 1 0 ${n2(2 * r)} 0a${n2(r)} ${n2(r)} 0 1 0 ${n2(-2 * r)} 0Z`;

/** A sound wave: the band between radii `r` and `r + w` round (cx, cy), `half` rad either side of straight right. */
export function wave(cx: number, cy: number, r: number, w: number, half: number): string {
  const c = Math.cos(half);
  const s = Math.sin(half);
  const ro = r + w;
  return `M${n2(cx + ro * c)} ${n2(cy - ro * s)}A${n2(ro)} ${n2(ro)} 0 0 1 ${n2(cx + ro * c)} ${n2(cy + ro * s)}L${n2(cx + r * c)} ${n2(cy + r * s)}A${n2(r)} ${n2(r)} 0 0 0 ${n2(cx + r * c)} ${n2(cy - r * s)}Z`;
}

/** Side-view silhouette in the kill feed's 64 × 20 frame, the business end to the right. */
export const NOISE_ICONS: readonly IconDef[] = [
  {
    // The tin on its side, its bell to the right: the drum in three pieces (the gaps its band), the bell's rim, the
    // striker; the key's loop on its stem on top; three waves of sound leaving the bell.
    id: "noise-maker",
    path: [
      "M13.4 5.4H18.8V14.6H13.4Q12 14.6 12 13.2V6.8Q12 5.4 13.4 5.4Z",
      "M20 5.4H24.2V14.6H20Z",
      "M25.4 5.4H30.4V14.6H25.4Z",
      "M31.2 4.4H34V15.6H31.2Z",
      circle(36.2, 10, 1.4),
      "M21.6 4H22.6V5.4H21.6Z",
      `${circle(22.1, 2.3, 1.9)}${circle(22.1, 2.3, 0.9)}`,
      wave(36.2, 10, 4.6, 1.3, 0.7),
      wave(36.2, 10, 8.4, 1.3, 0.62),
      wave(36.2, 10, 12.2, 1.3, 0.54),
    ].join(""),
  },
];
