/**
 * Base war, as data (the rules are sim/basewar/, the mode sim/teams/mode-basewar.ts, the buildings
 * content/buildings/basewar.ts): the match's knobs and its economy. Every number here is a first guess, to be tuned.
 *
 * - **Money** is each player's own: `startMoney` to begin with, a drip each second (`drip`, `dripPerAge` more for
 *   each HQ age past the first), and the kills — a unit's bounty (its UnitDef's) or a soldier's (`soldierBounty`),
 *   split among the killing side's players. Nobody holds more than `maxMoney`.
 * - **The cap**: 200 living units a side; at it, every spawner of that side waits.
 * - **The HQ's shield** drops while its side holds no forward pad and has lost `shieldLosses` buildings; a pad
 *   retaken raises it again. A pad is taken by standing on it alone for `padTime` s.
 * - **Ages**: the HQ's, bought by the team (any player chips in): `AGE_COSTS[n]` takes it from age n + 1 to n + 2.
 * - **The level 1 bot commander** thinks every `botEvery` s.
 *
 * APPEND-ONLY, like every content list.
 */

/** The mode's knobs and their defaults (its `options`; a host's `modeOptions` go over them). */
export const BASEWAR_OPTIONS = {
  timeLimit: 0,
  intermission: 15,
  cap: 200,
  startMoney: 600,
  maxMoney: 20000,
  drip: 4,
  dripPerAge: 2,
  soldierBounty: 40,
  shieldLosses: 3,
  padTime: 5,
  botEvery: 6,
} as const;

/** What each age of the HQ costs the team: from age 1 to 2, from 2 to 3. */
export const AGE_COSTS: readonly number[] = [1800, 3600];

/** The HQ's ages, at most. */
export const AGE_MOST = AGE_COSTS.length + 1;

/** A pad's ground (m): who stands within this of its middle holds it. */
export const PAD_RADIUS = 4;

/** What a player possessing a unit carries besides the unit's own gun (sim/basewar/possess.ts). */
export const RIDER_EXTRAS: readonly string[] = ["knife"];
