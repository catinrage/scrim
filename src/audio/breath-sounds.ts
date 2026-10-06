/**
 * What breathes, heard close by (Nightfall: the Hollow — sim/content/nightfall.ts): driven once a frame by the audio
 * director (audio/director.ts), a living body of an actor that breathes (`BREATHERS`, by its actor) is heard breathing
 * while it is within that breath's earshot of the listener: its cue now and then, each body on its own clock, placed
 * round the head (the cue's `around`: something breathing behind you). Never the local player's own.
 *
 * Only the bodies the client knows of breathe — a server sends each player the bodies it perceives (sim/interest/
 * roster.ts) —: a breath says no more of where one is than its body on the screen or its step would.
 *
 * Its clocks are real seconds (the director's frame). Allocates nothing but the cues it plays.
 *
 * APPEND ONLY: the breathers.
 */
import type { KnownSoldier } from "../sim/known";
import { makeCue, type Cue, type CueName } from "./cue-table";
import { between } from "./synth-kit";

/** How an actor breathes: its cue and variant, the least and the most seconds between two breaths, how near it is heard (m), from what height. */
export interface Breather {
  readonly cue: CueName;
  readonly variant: string;
  readonly every: readonly [number, number];
  readonly earshot: number;
  readonly z: number;
}

/** Every actor that breathes, by its actor id (sim/teams/actors.ts). */
export const BREATHERS: Readonly<Record<string, Breather>> = {
  // A Hollow's slow, wet rasp: heard a room's width away, no further.
  hollow: { cue: "hollow", variant: "breath", every: [2.6, 4.2], earshot: 11, z: 1.4 },
};

type Play = (cue: Cue) => void;

export class BreathSounds {
  /** Each body's next breath (real s from now), by soldier id: only while it is in earshot. */
  private readonly next = new Map<number, number>();

  /** Forget everything (a reset). */
  clear(): void {
    this.next.clear();
  }

  /** One frame of `dt` real s: `me` the local soldier (null: none), the listener at (lx, ly). */
  follow(soldiers: readonly KnownSoldier[], me: KnownSoldier | null, lx: number, ly: number, dt: number, play: Play): void {
    for (const s of soldiers) {
      const b = BREATHERS[s.actor];
      if (!b) continue;
      if (!s.alive || s === me || Math.hypot(s.x - lx, s.y - ly) > b.earshot) {
        this.next.delete(s.id);
        continue;
      }
      // Come into earshot: somewhere in its breath, not on the beat of every other.
      const left = (this.next.get(s.id) ?? between(0.2, b.every[0])) - dt;
      if (left > 0) {
        this.next.set(s.id, left);
        continue;
      }
      this.next.set(s.id, between(b.every[0], b.every[1]));
      play(makeCue(b.cue, s.x, s.y, { z: b.z, variant: b.variant, source: s.id }));
    }
  }
}
