/**
 * Team skins (like Counter-Strike's agents): each team has SKINS_PER_TEAM
 * faction looks, and every soldier wears one of its team's (`Soldier.skin`,
 * an index into its team's list; 0 is the team's classic look). The sim only
 * carries which one — in the state, so snapshots, hashes and a future server
 * carry it too; the client draws it (client/rig/skins.ts: names, colours,
 * the parts the soldier shader builds).
 *
 * A bot is given one when it joins (`botSkin`): chosen among the skins its
 * team wears least, by a hash of the sim's seed and its id — deterministic,
 * and it draws nothing from the gameplay RNG (`state.rng`), so adding a bot
 * never changes what happens afterwards. A player picks their own.
 */
import { hash2 } from "../core/rng";

/** Skins per team (append-only: a skin's index never changes). */
export const SKINS_PER_TEAM = 4;

/** Every team's classic look. */
export const DEFAULT_SKIN = 0;

/** Salt of the bot skin hash (any constant; changing it re-deals every bot). */
const SKIN_SALT = 0x5c1a;

/** `skin` if it is one of a team's skins (an integer in range), else the classic look. */
export function validSkin(skin: unknown): number {
  return typeof skin === "number" && Number.isInteger(skin) && skin >= 0 && skin < SKINS_PER_TEAM ? skin : DEFAULT_SKIN;
}

/**
 * The skin of bot `id` joining a team whose soldiers already wear `worn`:
 * one of the skins worn least there (all four before any repeats), picked by
 * a hash of the sim's `seed` and the bot's id.
 */
export function botSkin(seed: number, id: number, worn: readonly number[]): number {
  const count = new Array<number>(SKINS_PER_TEAM).fill(0);
  for (const s of worn) count[validSkin(s)]!++;
  const least = Math.min(...count);
  const free: number[] = [];
  for (let k = 0; k < SKINS_PER_TEAM; k++) if (count[k] === least) free.push(k);
  return free[Math.floor(hash2(id, SKIN_SALT, seed) * free.length)] ?? DEFAULT_SKIN;
}
