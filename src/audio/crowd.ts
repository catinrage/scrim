/**
 * Base war's fight as it is heard (sim/units/): hundreds of guns with no hands.
 *
 * - **Whose fire it is.** A unit's shots, rounds and blows are credited to the player whose building sent it, but they
 *   are the fight's: heard where the unit stands, from its own muzzle, never in that player's head — no hit marker's
 *   tick, no reload at its soldier (audio/cues.ts `shooterOf`). `UnitRounds` remembers which rounds a unit fired (a
 *   rocket's blast names the rocket, not the trooper).
 * - **How much of it.** Over a commander's view (an ear over the world: audio/spatial.ts `Spread`) a crowd of units
 *   would fire faster than any mix can ring: `CrowdThin` lets so many of a kind through a second (shots, impacts,
 *   bodies) and the rest are not made at all, so the fight stays a fight and not a hiss, and no voice is built to be
 *   stolen a moment later. A blast is always heard; so is anything of the player's own.
 *
 * Client-only: no sim state is written.
 */
import type { SimEventMap } from "../sim/events";
import { UNIT_KIND } from "../sim/units/types";
import type { Point } from "./cue-table";
import type { VoiceKind } from "./voices";

/** How many rounds a unit fired are remembered (the oldest forgotten first): far more than are ever in the air. */
const ROUNDS_KEPT = 256;

/** The rounds (projectile entities) base-war units fired: their blows are the units', not the credited player's. */
export class UnitRounds {
  private readonly ids = new Set<number>();

  /** A unit fired round `projectileId`. */
  add(projectileId: number): void {
    this.ids.add(projectileId);
    if (this.ids.size <= ROUNDS_KEPT) return;
    for (const id of this.ids) {
      this.ids.delete(id);
      break;
    }
  }

  has(id: number): boolean {
    return this.ids.has(id);
  }

  clear(): void {
    this.ids.clear();
  }
}

/**
 * Cues of each kind let through a second while the ear is over the world, and how many may come at once (a frame's
 * batch, a volley). A kind not named is never thinned.
 */
export const CROWD: Readonly<Partial<Record<VoiceKind, { readonly rate: number; readonly burst: number }>>> = {
  shot: { rate: 14, burst: 6 },
  impact: { rate: 6, burst: 3 },
  body: { rate: 6, burst: 3 },
  casing: { rate: 4, burst: 2 },
  foley: { rate: 6, burst: 3 },
};

/** Thins a crowd's cues to what a mix can carry: a bucket of tokens per voice kind, filled at its `rate`. */
export class CrowdThin {
  private readonly tokens = new Map<VoiceKind, number>();
  private readonly last = new Map<VoiceKind, number>();

  /** May a cue of `kind` sound at `now` (s, any clock that only goes on)? */
  pass(kind: VoiceKind, now: number): boolean {
    const c = CROWD[kind];
    if (!c) return true;
    const since = now - (this.last.get(kind) ?? now);
    this.last.set(kind, now);
    const left = Math.min(c.burst, (this.tokens.get(kind) ?? c.burst) + Math.max(0, since) * c.rate);
    if (left < 1) {
      this.tokens.set(kind, left);
      return false;
    }
    this.tokens.set(kind, left - 1);
    return true;
  }

  reset(): void {
    this.tokens.clear();
    this.last.clear();
  }
}

/** What the audio director knows of base war's units (the CueWorld's `byUnit`, `unitAt`), and the crowd's thinning. */
export class UnitSounds {
  readonly thin = new CrowdThin();
  private readonly rounds = new UnitRounds();

  /** `entity`: the replica's entity `id` (undefined: none). */
  constructor(private readonly entity: (id: number) => (Point & { readonly kind: string }) | undefined) {}

  /** Entity `id` is a base-war unit, or a round one fired. */
  byUnit(id: number): boolean {
    return this.gunOf(id) >= 0 || this.rounds.has(id);
  }

  /** Where unit `id` stands (null: not a unit, or gone). */
  unitAt(id: number): Point | null {
    const e = id >= 0 ? this.entity(id) : undefined;
    return e?.kind === UNIT_KIND ? e : null;
  }

  /** The unit that fired from mount `mountId` (-1: none — a pair of hands, or a mount a soldier works). */
  gunOf(mountId: number | undefined): number {
    return mountId !== undefined && this.unitAt(mountId) ? mountId : -1;
  }

  /** A launch: a round a unit fired is remembered — what it strikes is the unit's blow. */
  onLaunch(e: SimEventMap["launch"]): void {
    if (this.gunOf(e.mountId) >= 0) this.rounds.add(e.projectileId);
  }

  reset(): void {
    this.rounds.clear();
    this.thin.reset();
  }
}
