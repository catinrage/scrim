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
 * - **scripts** (`state.scripts.bags[id].rng`: `scriptRandom`): what a script draws (sim/scripts/env.ts) — a
 *   stream for each script, seeded from the sim's seed and the script's id, so that one script's draws move
 *   neither the others' nor the game's (appended, M10 SC2).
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
export const STREAM = { Gameplay: 0, Bots: 1, Cosmetic: 2, Scripts: 3 } as const;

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

// appended (M8b hardening: the spread's salt — the lead's decision of M8)

/**
 * A match's spread key (`SimState.salt`): words nobody but its server knows, drawn from its dice as the match is made
 * (server/match-server.ts), that every round's scatter is mixed with — so a client that counts the rounds a soldier has
 * fired can no longer work out where the next will go. Absent (a match in its player's own page, the tests, the golden
 * master: nothing rides on it there): the scatter is `shotJitter`'s, as it always was.
 */
export const SALT_WORDS = 4;

/** `raw` as a salt: SALT_WORDS whole numbers, 0 .. 2³² − 1 — or null: none. */
export function cleanSalt(raw: unknown): number[] | null {
  if (!Array.isArray(raw) || raw.length !== SALT_WORDS) return null;
  for (const w of raw) if (typeof w !== "number" || !Number.isInteger(w) || w < 0 || w > 0xffffffff) return null;
  return raw.slice() as number[];
}

/** A fresh salt from `dice` (each draw 0 .. 2³² − 1: a server's, the system's). */
export const freshSalt = (dice: () => number): number[] => Array.from({ length: SALT_WORDS }, () => dice() >>> 0);

/** A 32-bit finalizer (one round of the keyed mix below). */
function mix(x: number): number {
  let h = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * The jitter in [-1, 1) of the `shotIndex`th round of `jitterId` (`salt`: which draw of it), keyed by `key` (a match's
 * salt): four Feistel rounds over the pair, one word of the key each — a client without the key sees noise. No key:
 * `shotJitter`, the bits every match without a salt has had.
 */
export function spreadJitter(key: readonly number[] | undefined, jitterId: number, shotIndex: number, salt: number): number {
  if (!key || key.length !== SALT_WORDS) return shotJitter(jitterId, shotIndex, salt);
  let l = (Math.imul(jitterId | 0, 7919) + salt) | 0;
  let r = shotIndex | 0;
  for (let i = 0; i < SALT_WORDS; i++) {
    const t = l ^ mix((r ^ key[i]!) >>> 0);
    l = r;
    r = t;
  }
  return (mix((l ^ Math.imul(r, 0x9e3779b1)) >>> 0) / 4294967296) * 2 - 1;
}

// appended (M10 SC2: a script's own dice — sim/scripts/env.ts)

/** Who holds a script's stream (its bag in `state.scripts`). */
export interface ScriptDice {
  rng: number;
}

/** Next uniform number in [0, 1) of a script's stream, advancing `holder.rng`. */
export function scriptRandom(holder: ScriptDice): number {
  holder.rng = advance(holder.rng);
  return drawn;
}

/** A word of `text` (FNV-1a, 32 bits): what a script's id seeds its stream with, and a script's content is known by. */
export function textHash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** Where the stream of script `id` in a sim seeded `seed` starts: far from the game's streams and from every other script's. */
export const scriptSeed = (seed: number, id: string): number => Math.floor(hash2(streamSeed(seed, STREAM.Scripts), textHash(id), 0x5c41) * 4294967296) >>> 0;

/** Re-seed a script's dice stream (e.g. on match restart), keeping every `.rng` write inside `sim/random.ts`. */
export function resetScriptDice(holder: ScriptDice, seed: number, id: string): void {
  holder.rng = scriptSeed(seed, id);
}
