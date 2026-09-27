/**
 * Voice budget: how many sounds may ring at once, so a 3v3 firefight never
 * piles up into mush or clips. Each sound claims a voice of a kind; each kind
 * has its own limit and the whole mix a total. When a kind is full, its
 * oldest voice is stolen (faded out by the engine) — unless even the oldest
 * started only a moment ago, in which case the new sound is dropped: twelve
 * pellets striking at once make one crack, not twelve that cut each other off.
 * The local player's own sounds (priority) are never stolen by anyone else's.
 *
 * Pure logic over preallocated slots (no allocation per sound); the engine
 * passes its voice as the opaque handle, fades out what `stolen` names, and
 * lets `onRelease` disconnect a voice that has rung out. Tested without an
 * AudioContext.
 */

export type VoiceKind = "shot" | "blast" | "impact" | "body" | "foley" | "step" | "casing" | "grenade" | "whizz" | "ui";

/** Voices per kind. */
export const VOICE_LIMITS: Readonly<Record<VoiceKind, number>> = {
  shot: 12,
  blast: 4,
  impact: 8,
  body: 6,
  foley: 8,
  step: 8,
  casing: 6,
  grenade: 6,
  whizz: 3,
  ui: 4,
};

/** Voices in the whole mix. */
export const MAX_VOICES = 56;
/** A voice younger than this (s) is never stolen: the newcomer is dropped instead. */
export const MIN_STEAL_AGE = 0.03;

interface Slot<H> {
  used: boolean;
  kind: VoiceKind;
  /** When it was admitted and when it ends (context seconds). */
  start: number;
  end: number;
  priority: boolean;
  handle: H | null;
}

export interface BudgetStats {
  admitted: number;
  stolen: number;
  dropped: number;
}

export class VoiceBudget<H> {
  /** The handle the last `admit` took over (fade it out), or null. */
  stolen: H | null = null;
  readonly stats: BudgetStats = { admitted: 0, stolen: 0, dropped: 0 };
  /** Called once for each voice whose time ran out (not for stolen or drained ones: their owner fades them). */
  onRelease: ((handle: H) => void) | null = null;
  private readonly slots: Slot<H>[];

  constructor(
    readonly total = MAX_VOICES,
    private readonly limits: Readonly<Record<VoiceKind, number>> = VOICE_LIMITS,
    private readonly minStealAge = MIN_STEAL_AGE,
  ) {
    this.slots = Array.from({ length: total }, () => ({ used: false, kind: "ui" as VoiceKind, start: 0, end: 0, priority: false, handle: null }));
  }

  /**
   * Ask for a voice of `kind` at time `now` lasting until `end`. Returns false
   * when the sound should not play. On true, `stolen` holds the handle of a
   * voice that must be faded out to make room (or null).
   */
  admit(kind: VoiceKind, now: number, end: number, handle: H, priority = false): boolean {
    this.stolen = null;
    this.expire(now);
    let slot: Slot<H> | null = null;
    if (this.count(kind) >= this.limits[kind]) {
      slot = this.victim(now, priority, kind);
      if (!slot) return this.drop();
    } else {
      slot = this.free() ?? this.victim(now, priority, null);
      if (!slot) return this.drop();
    }
    if (slot.used) {
      this.stolen = slot.handle;
      this.stats.stolen++;
    }
    slot.used = true;
    slot.kind = kind;
    slot.start = now;
    slot.end = end;
    slot.priority = priority;
    slot.handle = handle;
    this.stats.admitted++;
    return true;
  }

  /** Voices still sounding at `now` (all kinds, or one). */
  active(now: number, kind?: VoiceKind): number {
    this.expire(now);
    if (kind) return this.count(kind);
    let n = 0;
    for (const s of this.slots) if (s.used) n++;
    return n;
  }

  /** Every voice still sounding (reset / leave): the engine fades them all. */
  drain(visit: (handle: H) => void): void {
    for (const s of this.slots) {
      if (s.used && s.handle !== null) visit(s.handle);
      s.used = false;
      s.handle = null;
    }
  }

  private drop(): false {
    this.stats.dropped++;
    return false;
  }

  private expire(now: number): void {
    for (const s of this.slots) {
      if (s.used && s.end <= now) {
        const h = s.handle;
        s.used = false;
        s.handle = null;
        if (h !== null && this.onRelease) this.onRelease(h);
      }
    }
  }

  private count(kind: VoiceKind): number {
    let n = 0;
    for (const s of this.slots) if (s.used && s.kind === kind) n++;
    return n;
  }

  private free(): Slot<H> | null {
    for (const s of this.slots) if (!s.used) return s;
    return null;
  }

  /**
   * The oldest voice (of `kind`, or any) old enough to steal. A priority
   * newcomer may take any voice; a normal one only non-priority voices.
   */
  private victim(now: number, priority: boolean, kind: VoiceKind | null): Slot<H> | null {
    let best: Slot<H> | null = null;
    for (const s of this.slots) {
      if (!s.used || (kind !== null && s.kind !== kind)) continue;
      if (s.priority && !priority) continue;
      if (now - s.start < this.minStealAge) continue;
      if (!best || s.start < best.start) best = s;
    }
    return best;
  }
}
