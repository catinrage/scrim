/**
 * Randomness that lives in the sim state (so snapshots carry it): the same
 * mulberry32 generator as core/rng.ts, its state a plain number in SimState.
 * Stateless per-event jitter uses `hash2` from core/rng.
 *
 * Three streams (docs/plan M3.8, defect H6), each seeded from the sim's seed
 * and advanced only by its own draws, so one more draw of one never moves
 * what another gives next:
 *
 * - **gameplay** (`state.rng`: `nextRandom`, `randomRange`): what decides an
 *   outcome — a status dosed by chance;
 * - **bots** (`state.rngBots`: `botRandom`, `botRange`): what a bot's mind
 *   draws — a reaction time, a burst's length, a strafe, which way to give way;
 * - **cosmetic** (`state.rngCosmetic`: `cosmeticRandom`): what only looks
 *   different — a dropped gun's spin, the side a dead soldier's gun is flung to.
 *
 * A new draw goes to the stream of what it decides; a bot module never draws
 * from the gameplay stream (tests/sim-rng-streams.test.ts).
 */
import { hash2 } from "../core/rng";

export interface RngHolder {
  rng: number;
}

/** Who holds the bots' stream (the state). */
export interface BotDice {
  rngBots: number;
}

/** Who holds the cosmetic stream (the state). */
export interface CosmeticDice {
  rngCosmetic: number;
}

/** The number the last `advance` drew, in [0, 1). */
let drawn = 0;

/** One step of mulberry32 from `state`: the state after it (the number is in `drawn`). */
function advance(state: number): number {
  const next = (state + 0x6d2b79f5) >>> 0;
  let t = next;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  drawn = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return next;
}

/** Next uniform number in [0, 1) of the gameplay stream, advancing `holder.rng`. */
export function nextRandom(holder: RngHolder): number {
  holder.rng = advance(holder.rng);
  return drawn;
}

export const randomRange = (holder: RngHolder, min: number, max: number): number => min + (max - min) * nextRandom(holder);

/** Next uniform number in [0, 1) of the bots' stream, advancing `holder.rngBots`. */
export function botRandom(holder: BotDice): number {
  holder.rngBots = advance(holder.rngBots);
  return drawn;
}

export const botRange = (holder: BotDice, min: number, max: number): number => min + (max - min) * botRandom(holder);

/** Next uniform number in [0, 1) of the cosmetic stream, advancing `holder.rngCosmetic`. */
export function cosmeticRandom(holder: CosmeticDice): number {
  holder.rngCosmetic = advance(holder.rngCosmetic);
  return drawn;
}

/** The streams, by number. */
export const STREAM = { Gameplay: 0, Bots: 1, Cosmetic: 2 } as const;

/**
 * Where stream `stream` of a sim seeded `seed` starts. The bots' starts at the seed itself — where the one stream
 * there was before started, so bots draw what they drew as long as nothing else did —, the others far from it and
 * from each other.
 */
export const streamSeed = (seed: number, stream: number): number =>
  stream === STREAM.Bots ? seed >>> 0 : Math.floor(hash2(seed, stream, 0x5712ea) * 4294967296) >>> 0;

/**
 * Reproducible jitter in [-1, 1) for one soldier's Nth shot (recoil, spread):
 * independent of everything else that happened, so tests can predict it.
 */
export const shotJitter = (soldierId: number, shotIndex: number, salt: number): number =>
  hash2(soldierId * 7919 + salt, shotIndex, 0x5eed) * 2 - 1;
