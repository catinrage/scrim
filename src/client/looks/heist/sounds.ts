/**
 * How Heist's things sound, by what they are (docs/plan M14: the audio's cues, audio/cues-heist.ts, and its
 * followers, audio/work-sounds.ts, read these — no code names a safe, a bag or a lock): a safe's bolts and door, a
 * bag's canvas, and what the hands are heard doing while a channel runs (a lock picked, a safe's dial worked).
 *
 * APPEND ONLY.
 */
import { PICK_LOCK } from "../../../sim/doors/door";
import { UNCUFF } from "../../../sim/heist/cuffs";
import { CRACK_SAFE } from "../../../sim/heist/safe";

/** How a safe sounds as it gives (its `heist` "safe" event), by its definition's id (SAFES). */
export interface SafeSound {
  /** Its bolts are heard drawn back, and its door swung out this long after them (s). */
  readonly door: number;
}

export const SAFE_SOUNDS: Readonly<Record<string, SafeSound>> = {
  safe: { door: 0.28 },
};

/** How loot sounds, by its definition's id (LOOTS): taken up, put down, and riding on a running back (its `noise`). */
export interface LootSound {
  /** What it is made of: a canvas bag of bundles and coin (a box, a case and a crate are heard as one, for now). */
  readonly kind: "bag";
  /** How loud it jangles on a running back, against being heaved up (1). */
  readonly jangle: number;
}

export const LOOT_SOUNDS: Readonly<Record<string, LootSound>> = {
  "loot-bag": { kind: "bag", jangle: 0.7 },
  // appended (the loot about the depot): coins in a box, a case's trinkets, a crate's bars knocking
  "cash-box": { kind: "bag", jangle: 0.45 },
  "jewel-case": { kind: "bag", jangle: 0.3 },
  "gold-crate": { kind: "bag", jangle: 1 },
};

/**
 * What the hands are heard doing while a channel runs (`Soldier.busy.what`): small ticks at uneven gaps — the `lock`
 * cue's `rake` variant — and, as the work passes each of its `steps`, a step that tells how far it has come — its
 * `step` variant: a pin set, a wheel picked up.
 */
export interface WorkSound {
  readonly rake: string;
  readonly step: string;
  /** How many steps the work has from its start to its end (a lock's pins, a safe's wheels). */
  readonly steps: number;
  /** The least and the most (s) between two small ticks. */
  readonly every: readonly [number, number];
  /** How loud it is, against a door's lock (1). */
  readonly gain: number;
}

export const WORK_SOUNDS: Readonly<Record<string, WorkSound>> = {
  [PICK_LOCK]: { rake: "pick", step: "set", steps: 4, every: [0.2, 0.55], gain: 1 },
  [CRACK_SAFE]: { rake: "pick", step: "tumbler", steps: 5, every: [0.32, 0.8], gain: 1.15 },
  // appended: cuffs taken off a friend — a key worked in the lock (or a pick), the ratchet let go.
  [UNCUFF]: { rake: "pick", step: "set", steps: 2, every: [0.15, 0.4], gain: 0.8 },
};
