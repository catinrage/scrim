/**
 * Team skins (like Counter-Strike's agents): each team has its definition's
 * `skins` faction looks (TEAMS, content/teams.ts: four for the raiders and
 * the task force), and every soldier wears one of its team's
 * (`Soldier.skin`, an index into its team's list; 0 is the team's classic
 * look). The sim only carries which one — in the state, so snapshots,
 * hashes and a future server carry it too; the client draws it (its team
 * look's skins, client/looks/team-looks.ts: names, colours, the parts the
 * soldier shader builds).
 *
 * A bot is given one when it joins (`botSkin`): chosen among the skins its
 * team wears least, by a hash of the sim's seed and its id — deterministic,
 * and it draws nothing from the gameplay RNG (`state.rng`), so adding a bot
 * never changes what happens afterwards. A player picks their own.
 */
import { hash2 } from "../core/rng";

/** Every team's classic look. */
export const DEFAULT_SKIN = 0;

/** The sandbox teams' skins (each TeamDef's `skins` since P6a; the client's tables still read this). */
export const SKINS_PER_TEAM = 4;

/** Salt of the bot skin hash (any constant; changing it re-deals every bot). */
const SKIN_SALT = 0x5c1a;

/** `skin` if it is one of a team's `count` skins (an integer in range), else the classic look. */
export function validSkin(skin: unknown, count: number = SKINS_PER_TEAM): number {
  return typeof skin === "number" && Number.isInteger(skin) && skin >= 0 && skin < count ? skin : DEFAULT_SKIN;
}

/**
 * The skin of bot `id` joining a team of `count` skins whose soldiers already
 * wear `worn`: one of the skins worn least there (all of them before any
 * repeats), picked by a hash of the sim's `seed` and the bot's id.
 */
export function botSkin(seed: number, id: number, worn: readonly number[], count: number = SKINS_PER_TEAM): number {
  const n = Math.max(1, Math.floor(count));
  const tally = new Array<number>(n).fill(0);
  for (const s of worn) tally[validSkin(s, n)]!++;
  const least = Math.min(...tally);
  const free: number[] = [];
  for (let k = 0; k < n; k++) if (tally[k] === least) free.push(k);
  return free[Math.floor(hash2(id, SKIN_SALT, seed) * free.length)] ?? DEFAULT_SKIN;
}
