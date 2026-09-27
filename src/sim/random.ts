/**
 * Gameplay randomness that lives in the sim state (so snapshots carry it).
 * Same mulberry32 generator as core/rng.ts, but the state is a plain number
 * inside SimState. Stateless per-event jitter uses `hash2` from core/rng.
 */
import { hash2 } from "../core/rng";

export interface RngHolder {
  rng: number;
}

/** Next uniform number in [0, 1), advancing `holder.rng`. */
export function nextRandom(holder: RngHolder): number {
  holder.rng = (holder.rng + 0x6d2b79f5) >>> 0;
  let t = holder.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export const randomRange = (holder: RngHolder, min: number, max: number): number => min + (max - min) * nextRandom(holder);

/**
 * Reproducible jitter in [-1, 1) for one soldier's Nth shot (recoil, spread):
 * independent of everything else that happened, so tests can predict it.
 */
export const shotJitter = (soldierId: number, shotIndex: number, salt: number): number =>
  hash2(soldierId * 7919 + salt, shotIndex, 0x5eed) * 2 - 1;
