/**
 * A bot's memory (docs/plan M2.3): what it SAW and what it HEARD are different things, and it never mistakes one
 * for the other.
 *
 * - **Seen** (`SeenFact`: who, where, when): an enemy it had in its own sight, through the perception service
 *   (sim/perception/). The newest `MEMORY.seen` of them, the latest first. This is all a bot ever fires at, aims
 *   ahead at or suppresses: where it sees its foe now, or where it saw it a moment ago.
 * - **Heard** (`HeardFact`: where, when, what kind, how unsure — never who): the last sound it heard, or blow it
 *   felt. Only a place to go and look at, off the true spot by up to its `r` (the farther the sound, the less sure;
 *   a blow gives a direction and a guess). A newer sound replaces it.
 *
 * It is plain data in the brain (`BotBrain.memory`: hashed, saved), written by the senses (sim/bots.ts for sights,
 * sim/bot-senses.ts for sounds) and read by the brains through the functions below, never field by field:
 *
 * | What did I see of him?          | `seenOf(m, id)`                                         |
 * | Whom did I see last?            | `lastSeen(m)`                                           |
 * | Where was the one I fight/lost? | `foeSeen(brain)` (the soldier brain's `targetId`)       |
 * | What did I hear last?           | `lastHeard(m)` — its `kind` says what                   |
 * | How long ago?                   | `ageOf(fact, now)` (s; Infinity for none)               |
 * | How sure?                       | `doubtOf(fact, now)` (m it may be off by now)           |
 * | Where should I go and look?     | `leadOf(m)` — `isSight(lead)` says whether I saw it     |
 *
 * Facts are kept until replaced: a brain decides how old is too old (`ageOf`). A fact handed out is the memory's
 * own record — read it now; the next sight or sound may rewrite it. A new life starts with an empty memory
 * (sim/state.ts `createBotBrain`).
 *
 * Pure data and arithmetic: no randomness, no clock but the `at` the caller gives (the sim's time).
 */
import type { BotBrain } from "./state";

/** An enemy as a bot last saw it: who (a soldier's id — or a drone's: ids are unique across both), where, and when (sim time, s). */
export interface SeenFact {
  id: number;
  x: number;
  y: number;
  at: number;
}

/**
 * What a sound was (never who made it): gunfire, a running step, a blast, a blade screaming (a chainsaw), a beam's
 * hum, a noise something made (a noise maker, a door, a switch: sim/noise.ts), a drone's buzz, the bang of the
 * flash that blinded it — or `hit`: no sound at all, a blow it felt, which tells only which way it came from.
 */
export type HeardKind = "shot" | "step" | "blast" | "melee" | "beam" | "noise" | "drone" | "bang" | "hit";

/** A sound as a bot heard it: where it seemed to come from, when (sim time, s), what kind, and how unsure the place is (m: it was within about `r` of it). */
export interface HeardFact {
  x: number;
  y: number;
  at: number;
  kind: HeardKind;
  r: number;
}

/** A bot's memory: the enemies it saw, the latest first, and the last thing it heard (null: nothing yet). */
export interface BotMemory {
  seen: SeenFact[];
  heard: HeardFact | null;
}

export const MEMORY = {
  /** Enemies whose last sighting it keeps: one more pushes the oldest out. */
  seen: 4,
  /** How unsure a sound's place is: this share of how far off it was heard, at least `least` m. */
  blur: 0.12,
  least: 0.3,
  /** How fast a bot's hearing wanders (1/s): two sounds from one spot a moment apart seem to come from nearly the same place. */
  wander: 0.35,
  /** How far whoever it saw or heard may have got since (m/s): what `doubtOf` grows by. */
  drift: 4,
} as const;

/** An empty memory: a new life's (sim/state.ts `createBotBrain` writes the same out: that file is at its size limit). */
export const createMemory = (): BotMemory => ({ seen: [], heard: null });

// ------------------------------------------------------------------ writing (the senses)

/** A sight, through the perception service: enemy `id` is at (x, y) at time `at`. It becomes the latest. */
export function see(m: BotMemory, id: number, x: number, y: number, at: number): void {
  const list = m.seen;
  let i = 0;
  while (i < list.length && list[i]!.id !== id) i++;
  if (i !== 0 || list.length === 0) {
    // Not the latest already: its record goes first — its own, or for a new face the oldest one's (at the limit) or a new one.
    const from = i < list.length ? i : list.length >= MEMORY.seen ? list.length - 1 : -1;
    list.unshift(from >= 0 ? list.splice(from, 1)[0]! : { id, x, y, at });
  }
  const f = list[0]!;
  f.id = id;
  f.x = x;
  f.y = y;
  f.at = at;
}

/** A sound heard (or a blow felt) at time `at`, seeming to come from (x, y), off by up to `r` m: it replaces the last. */
export function hear(m: BotMemory, x: number, y: number, at: number, kind: HeardKind, r: number): Readonly<HeardFact> {
  const f = m.heard ?? (m.heard = { x, y, at, kind, r });
  f.x = x;
  f.y = y;
  f.at = at;
  f.kind = kind;
  f.r = r;
  return f;
}

/** How unsure the place of a sound heard `d` m off is (m). */
export const blurOf = (d: number): number => Math.max(MEMORY.least, MEMORY.blur * d);

// ------------------------------------------------------------------ reading (the brains)

/** What it last saw of enemy `id` (null: it has not, or the record has gone to newer faces). */
export function seenOf(m: Readonly<BotMemory>, id: number): Readonly<SeenFact> | null {
  for (const f of m.seen) if (f.id === id) return f;
  return null;
}

/** The latest sight: whom it saw last, where and when (null: nobody yet). */
export const lastSeen = (m: Readonly<BotMemory>): Readonly<SeenFact> | null => m.seen[0] ?? null;

/** The last sound it heard (null: none yet). */
export const lastHeard = (m: Readonly<BotMemory>): Readonly<HeardFact> | null => m.heard;

/**
 * Where a soldier-brained bot last saw the one it fights or has lost (its `targetId`; null: nobody, or it never saw
 * it). What it suppresses, sprays blind at or throws a grenade at — a sight, never a sound.
 */
export const foeSeen = (b: Readonly<Pick<BotBrain, "targetId" | "memory">>): Readonly<SeenFact> | null => (b.targetId >= 0 ? seenOf(b.memory, b.targetId) : null);

/** Seconds since a fact (Infinity for none). */
export const ageOf = (fact: { readonly at: number } | null, now: number): number => (fact ? now - fact.at : Number.POSITIVE_INFINITY);

/** A fact is a sight (it says who), not a sound. */
export const isSight = (fact: Readonly<SeenFact> | Readonly<HeardFact>): fact is Readonly<SeenFact> => "id" in fact;

/**
 * How far off (m) a fact's place may be by now: a sight was exact when made, a sound as unsure as it was heard
 * (`r`), and whoever it was has had time to move since (MEMORY.drift m/s). Infinity for no fact.
 */
export function doubtOf(fact: Readonly<SeenFact> | Readonly<HeardFact> | null, now: number): number {
  if (!fact) return Number.POSITIVE_INFINITY;
  return (isSight(fact) ? 0 : fact.r) + Math.max(0, now - fact.at) * MEMORY.drift;
}

/**
 * Where to go and look: the latest of what it saw and what it heard (null: neither yet). A sound leads only when it
 * came after the last sight — while a bot watches its foe, what it hears does not take its eyes off it.
 */
export function leadOf(m: Readonly<BotMemory>): Readonly<SeenFact> | Readonly<HeardFact> | null {
  const seen = m.seen[0] ?? null;
  const heard = m.heard;
  return heard !== null && (seen === null || heard.at > seen.at) ? heard : seen;
}
