/**
 * What flies high, as the camera shows it (the playtest: "mortar shells at the top of their arc get hidden, then
 * reappear lower"). The camera looks straight down from ~20 m (much higher over the mortar's targeting view); a
 * mortar's shell climbs to 45–90 m, a 40 mm round lobbed far past 20 m. Anything at or over the lens cannot be
 * projected at all, so what flies is drawn at its true height up to ALTITUDE.from of the camera's height, and above
 * that at a height that eases toward ALTITUDE.to of it and never reaches the lens: it stays in the picture over its
 * whole flight — climbing, hanging, coming down — with no pop, sliding along with its true place on the map. The
 * higher it truly is, the softer it is drawn (`altitudeBlur`: out of focus, as a thing that close to the lens would
 * be). The projectile renderer draws bodies so, and everything drawn on or behind a body in flight (a glint, a trail,
 * a streak, a motor's flame and smoke) is laid at the same shown height.
 */

/** From this share of the camera's height what flies is drawn lower than it is, toward `to` of it (never over). */
export const ALTITUDE = { from: 0.5, to: 0.75, blur: 1.2 } as const;

/** The height (m) something `z` m up is drawn at under a camera `camHeight` m up: its own, then eased under the lens. */
export function shownHeight(z: number, camHeight: number): number {
  const from = camHeight * ALTITUDE.from;
  if (z <= from) return z;
  const room = camHeight * (ALTITUDE.to - ALTITUDE.from);
  // Slope 1 where it starts (no kink as it passes `from`), and never past `to`.
  return from + room * (1 - Math.exp(-(z - from) / room));
}

/** How out of focus something `z` m up is drawn (0: sharp, at or under `from`; toward 1 the higher it truly is). */
export function altitudeBlur(z: number, camHeight: number): number {
  const from = camHeight * ALTITUDE.from;
  if (z <= from) return 0;
  return 1 - Math.exp(-(z - from) / (camHeight * ALTITUDE.blur));
}
