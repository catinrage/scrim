/**
 * What the weather does to the light (weather round), on top of the time of
 * day (client/sky.ts): pure functions on the frame's SkyView, so they are
 * tested (tests/weather-ui.test.ts, tests/weather-thunder.test.ts).
 *
 * - **Overcast**: a full cloud deck leaves the sun (and the moon) 2 %, blurs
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

/**
 * The light of a lightning flash at its brightest (a near strike, flash 1): radiance at night — by day the eye,
 * used to the daylight, takes it as less of a blow — its colour, and the clouds' glow.
 */
export const FLASH_RADIANCE = 2.0;
const FLASH_DAY = 0.42;
const FLASH_COLOR: readonly [number, number, number] = [0.86, 0.92, 1.0];
const FLASH_SKY: readonly [number, number, number] = [0.11, 0.13, 0.17];
/** A flash's shadows: hard from a near bolt (small, bright), softer from a far one (a glowing reach of cloud). */
const FLASH_SOFT_NEAR = 0.012;
const FLASH_SOFT_FAR = 0.055;

/**
 * Light the world with a lightning flash (`amount`, client/lightning.ts
 * strikeFlash) from `angle` (world, toward the strike) at `elevation`: while
 * it outshines what is left of the sun, it takes the sun's place — so every
 * wall, palm and body throws a hard shadow away from it — and the clouds
 * light the sky. `night` 0..1 (darkness: brighter to a dark-adapted eye),
 * `distance` (m: a far strike's light is softer). Changes `sky` in place.
 */
export function lightningSky(sky: SkyView, amount: number, angle: number, elevation: number, night = 1, distance = 600): void {
  if (amount <= 0) return;
  const sun = sky.sunColor as [number, number, number];
  const skyC = sky.skyColor as [number, number, number];
  const flash = amount * FLASH_RADIANCE * (FLASH_DAY + (1 - FLASH_DAY) * Math.min(1, Math.max(0, night)));
  const far = Math.min(1, Math.max(0, (distance - 500) / 3500));
  const soft = FLASH_SOFT_NEAR + (FLASH_SOFT_FAR - FLASH_SOFT_NEAR) * far;
  const share = flash / (flash + lum(sun) + 1e-6);
  if (share > 0.5) {
    const dir = sky.sunDir as [number, number, number];
    const c = Math.cos(elevation);
    dir[0] = Math.cos(angle) * c;
    dir[1] = Math.sin(angle) * c;
    dir[2] = Math.sin(elevation);
    sky.sunSoftness += (soft - sky.sunSoftness) * Math.min(1, (share - 0.5) * 4);
  }
  for (let i = 0; i < 3; i++) {
    sun[i] = sun[i]! * (1 - share) + FLASH_COLOR[i]! * flash;
    skyC[i] = skyC[i]! + FLASH_SKY[i]! * amount;
  }
}
