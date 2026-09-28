/**
 * What the weather does to the light (weather round), on top of the time of
 * day (client/sky.ts): pure functions on the frame's SkyView, so they are
 * tested (tests/weather-sky.test.ts).
 *
 * - **Overcast**: a cloud deck dims the sun (and the moon) to a tenth, blurs
 *   what shadows are left, drops the warm bounce off sunlit ground, and turns
 *   the sky's light into the cloud's own: a soft, even grey that carries a
 *   little of the hour's colour and some of the sunlight scattered through
 *   it. The eye opens up to meet it (`overcastExposure`).
 * - **Wind for the eye**: `gustOf` turns the wind's speed into the 0..~1.8
 *   "how hard it blows" the palms, awnings and dust read (0.33 in the
 *   default breeze, as the sky used to drive them).
 */
import type { RGB } from "../core/math";
import type { SkyView } from "../render/frame";

const lum = (c: RGB): number => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;

/** Under a full deck the sun keeps this share. */
export const OVERCAST_SUN = 0.02;
/**
 * Shadow softness under a full deck (the sky's own is 0.02–0.05): what is
 * left of the shadows is blurred, but no further than the sun's march keeps
 * smooth (past ~0.1 its penumbra shows the tile steps).
 */
export const OVERCAST_SOFTNESS = 0.085;
/** How much of the direct sunlight the deck scatters down as sky light. */
const SCATTER = 0.3;
/** How much of the clear sky's hue, and the sun's, the grey keeps; and the cool cast of rain cloud. */
const SKY_HUE = 0.18;
const SUN_HUE = 0.07;
const COOL: readonly [number, number, number] = [0.93, 0.98, 1.08];

function hue(c: RGB, out: [number, number, number]): void {
  const l = Math.max(lum(c), 1e-6);
  out[0] = c[0] / l;
  out[1] = c[1] / l;
  out[2] = c[2] / l;
}

const skyHue: [number, number, number] = [1, 1, 1];
const sunHue: [number, number, number] = [1, 1, 1];

/** Cover the sky with cloud: 0 clear .. 1 a full deck. Changes `sky` in place. */
export function overcastSky(sky: SkyView, overcast: number): void {
  const k = Math.min(1, Math.max(0, overcast));
  if (k <= 0) return;
  const sun = sky.sunColor as [number, number, number];
  const skyC = sky.skyColor as [number, number, number];
  const ground = sky.groundColor as [number, number, number];
  const elevation = Math.max(0, sky.sunDir[2]);
  // The deck closes over the sun faster than it greys the sky: a full deck leaves no shadows to speak of.
  const hidden = Math.min(1, k / 0.9);
  const keep = 1 - (1 - OVERCAST_SUN) * hidden * hidden * (3 - 2 * hidden);
  // The deck's brightness: the sky it hides plus the sunlight it scatters down.
  const deck = lum(skyC) + lum(sun) * elevation * SCATTER;
  hue(skyC, skyHue);
  hue(sun, sunHue);
  for (let i = 0; i < 3; i++) {
    const tint = (1 + (skyHue[i]! - 1) * SKY_HUE + (sunHue[i]! - 1) * SUN_HUE) * COOL[i]!;
    skyC[i] = skyC[i]! + (deck * tint * 0.85 - skyC[i]!) * k;
    sun[i] = sun[i]! * keep;
    ground[i] = ground[i]! * (1 - 0.7 * k);
  }
  sky.sunSoftness += (OVERCAST_SOFTNESS - sky.sunSoftness) * k;
  sky.heat *= 1 - k;
}

/** The eye opens up under a deck by day: exposure × this. */
export function overcastExposure(overcast: number, daylight: number): number {
  return 1 + 0.38 * Math.min(1, Math.max(0, overcast)) * Math.min(1, Math.max(0, daylight));
}

/** How hard it blows for the eye (palms, awnings, dust): the wind's speed over 6 m/s, capped. */
export const gustOf = (speed: number): number => Math.min(1.8, Math.max(0, speed / 6));
