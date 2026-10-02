/**
 * A soldier's recent past (`Soldier.history`): where it stood, how it stood and the health it had, sampled on a fixed
 * beat and kept for a few seconds — plain numbers in the state, so the hash, a snapshot and a replay carry it, and two
 * sims given the same inputs hold the same past bit for bit.
 *
 * Only a soldier that needs one keeps one (`historyNeed`: it carries something that goes back along it — an item
 * whose worn use rewinds, sim/items/worn-use.ts); for everyone else the field is null and nothing is recorded. Lag
 * compensation will need the same thing for every soldier — where each stood a few ticks ago, to judge a shot as its
 * shooter saw it: it asks for it the same way (a need: how far back, on what beat — every tick, over a shorter span)
 * and reads it with `sampleBack`; the buffer's beat and span are its own (`every`, `size`), not constants.
 *
 * - **Recorded** (`recordHistories`, once a tick after everything has moved: sim/sim.ts): on ticks that are a multiple
 *   of its beat, the living soldier's sample is appended and the oldest beyond its span dropped. A dead soldier's past
 *   is emptied (a new life starts with none: sim/respawn.ts empties it too, for one a new match brings back alive);
 *   a soldier that no longer needs one loses it.
 * - **Read** (`samples`, `sampleAt`, `sampleBack`): by index, oldest first, or the newest one at least so many
 *   seconds old.
 * - **Restarted** (`restartHistory`): emptied where it is — after a rewind, its past begins again at where it came
 *   back to.
 *
 * A sample is HISTORY_STRIDE numbers: x, y (m), crouch (0 standing .. 1 down: sim/stance.ts), hp, armour.
 */
import { ITEMS } from "./content";
import type { SimContext } from "./context";
import type { Soldier } from "./state";
import { TICK_DT } from "./types";
import type { KnownSoldier } from "./known";

/** Numbers a sample takes: x, y, crouch, hp, armour. */
export const HISTORY_STRIDE = 5;
/** Ticks between two samples of a past kept for a rewind: 16 a second. */
export const HISTORY_EVERY = 4;

/** A soldier's recent past: plain data in the state. */
export interface History {
  /** Ticks between two samples. */
  every: number;
  /** The most samples kept: its span on its beat, and the one that starts it. */
  size: number;
  /** The tick of its newest sample (-1: none yet). */
  tick: number;
  /** The samples, oldest first, HISTORY_STRIDE numbers each. */
  samples: number[];
}

/** One sample, read out. */
export interface HistorySample {
  /** The tick it was taken at. */
  tick: number;
  x: number;
  y: number;
  crouch: number;
  hp: number;
  armour: number;
}

/** An empty past that will span `seconds` on a beat of `every` ticks. */
export function createHistory(seconds: number, every = HISTORY_EVERY): History {
  return { every, size: Math.ceil(seconds / (every * TICK_DT) - 1e-9) + 1, tick: -1, samples: [] };
}

/** How many samples it holds. */
export const samples = (h: Readonly<History>): number => h.samples.length / HISTORY_STRIDE;

/** Sample `i` of `h` (0 the oldest) into `out`. */
export function sampleAt(h: Readonly<History>, i: number, out: HistorySample): HistorySample {
  const o = i * HISTORY_STRIDE;
  const s = h.samples;
  out.tick = h.tick - (samples(h) - 1 - i) * h.every;
  out.x = s[o]!;
  out.y = s[o + 1]!;
  out.crouch = s[o + 2]!;
  out.hp = s[o + 3]!;
  out.armour = s[o + 4]!;
  return out;
}

/**
 * The index of the newest sample of `h` at least `seconds` old at tick `now` — the oldest it has when none is that
 * old yet; -1 with none at all.
 */
export function sampleBack(h: Readonly<History>, now: number, seconds: number): number {
  const n = samples(h);
  if (n === 0) return -1;
  const ticks = seconds / TICK_DT - 1e-9;
  // Sample i was taken at h.tick − (n − 1 − i) × every.
  const i = n - 1 - Math.ceil((ticks - (now - h.tick)) / h.every);
  return Math.max(0, Math.min(n - 1, i));
}

/** Empty `h` where it is: its past begins again from the next beat. */
export function restartHistory(h: History): void {
  h.samples.length = 0;
  h.tick = -1;
}

/** Append `s`'s sample at tick `tick`, dropping the oldest beyond its span. */
function record(h: History, tick: number, s: Readonly<Soldier>): void {
  const list = h.samples;
  if (list.length >= h.size * HISTORY_STRIDE) list.splice(0, list.length - (h.size - 1) * HISTORY_STRIDE);
  list.push(s.x, s.y, s.crouch, s.hp, s.armour);
  h.tick = tick;
}

/**
 * How far back (s) soldier `s` needs its past kept: the longest any item it carries goes back along it (a worn use
 * that rewinds); 0: none.
 */
export function historyNeed(s: Readonly<Pick<KnownSoldier, "items">>): number {
  let need = 0;
  for (const it of s.items) {
    const use = ITEMS.find(it.def)?.worn?.use;
    if (use?.kind === "rewind" && use.back > need) need = use.back;
  }
  return need;
}

/** Once a tick, after everything has moved: each soldier's past as it needs it (roster order). */
export function recordHistories(ctx: SimContext): void {
  const tick = ctx.state.tick;
  for (const s of ctx.state.soldiers) {
    const need = historyNeed(s);
    if (need <= 0) {
      if (s.history !== null) s.history = null;
      continue;
    }
    let h = s.history;
    // None yet, or one too short for what it carries now: a fresh one.
    if (h === null || h.size < createHistory(need, h.every).size) h = s.history = createHistory(need);
    if (!s.alive) {
      if (h.samples.length > 0) restartHistory(h);
      continue;
    }
    if (tick % h.every === 0) record(h, tick, s);
  }
}
