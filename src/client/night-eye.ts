/**
 * A night eye: how a mode's night is drawn for an eye that has got used to the dark — in the picture only.
 *
 * The night's rules are the sim's and stay as they are (sim/daylight.ts: its hour, its moonlight, the `gloom` that
 * says who is seen past the lamps; sim/dark-sight.ts: what is lit). But a game played in the dark is planned by
 * reading the dark: where no lamp reaches, the walls, the lanes and the doors still have to be made out. So a mode
 * may say, for its look (client/looks/mode-huds.ts `nightEye`), the least light its night is drawn with: the moon's
 * (it throws the walls' shadows, so they stand on the ground), the sky's from above and its bounce from below, how
 * much of that reaches under a roof (an unlit room stays darker than the yard), and how hard the wall bases darken
 * (their foot is drawn on the ground). Lamps and flashlights are added on top as ever, and stand out of it.
 *
 * A mode without one is drawn exactly as before: the sandbox's moonlight slider, and every other mode's night.
 * Night vision's gain follows the picture (`nightEyeGain`): it amplifies what is drawn back to a full moon's, no more.
 */
import type { RGB } from "../core/math";
import { lerp } from "../core/math";
import type { SkyView } from "../render/frame";

/** The least light a night is drawn with, at full night (HDR, linear: the sky's own units, client/sky.ts). */
export interface NightEye {
  /** The moon's radiance: it lights what faces it and throws the walls' shadows. */
  readonly moon: RGB;
  /** The ambient from the sky above (floors, wall tops) and its bounce from below (the walls' faces take half of each). */
  readonly sky: RGB;
  readonly ground: RGB;
  /**
   * How much of that ambient reaches under a roof (`SkyView.coveredAmbient`): how dark a room with no lamp on is
   * beside the yard. Deep inside, the scene takes two fifths of it (render/glsl/lighting.ts); it may pass 1 — the
   * eye opens up indoors.
   */
  readonly covered: number;
  /** How hard wall bases, corners and alleys darken the ambient (`SkyView.aoStrength`): a wall's foot, drawn on the ground. */
  readonly ao: number;
}

/** A colour's luminance (linear). */
const luma = (c: RGB): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/** What reaches open ground from this sky: its ambient from above, and the sun's or the moon's light by how high it stands. */
export const groundLight = (sky: Readonly<Pick<SkyView, "sunColor" | "skyColor" | "sunDir">>): number => luma(sky.skyColor) + luma(sky.sunColor) * Math.max(sky.sunDir[2], 0);

/**
 * Draw `sky` — this hour's, as the sim's night has it — for `eye`: each of its lights at least the eye's, by how much
 * of the hour is night (`night`, 0 by day .. 1: client/sky.ts `moonShare`), the roofs' share and the wall bases' as
 * the eye has them. In place; by day (`night` 0) nothing changes.
 */
export function applyNightEye(sky: SkyView, eye: NightEye, night: number): SkyView {
  if (night <= 0) return sky;
  atLeast(sky.sunColor as [number, number, number], eye.moon, night);
  atLeast(sky.skyColor as [number, number, number], eye.sky, night);
  atLeast(sky.groundColor as [number, number, number], eye.ground, night);
  sky.coveredAmbient = lerp(sky.coveredAmbient, eye.covered, night);
  sky.aoStrength = lerp(sky.aoStrength, eye.ao, night);
  return sky;
}

function atLeast(c: [number, number, number], least: RGB, k: number): void {
  c[0] = Math.max(c[0], least[0] * k);
  c[1] = Math.max(c[1], least[1] * k);
  c[2] = Math.max(c[2], least[2] * k);
}

/**
 * Night vision's gain for a picture drawn `drawn` bright where a full moon's would be `full` (both `groundLight`):
 * it brings the picture back up to the full moon's, and never dims one already brighter.
 */
export const nightEyeGain = (full: number, drawn: number): number => (drawn > 0 ? Math.max(1, full / drawn) : 1);
