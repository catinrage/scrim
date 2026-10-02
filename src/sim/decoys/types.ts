/**
 * Decoys as data (sim/decoys/decoy.ts): what a decoy plays, and its record in the world. Content fills a `DecoyDef`
 * — today a projectile's `decoy` payload (sim/projectiles/types.ts), later a building's —; code never names what
 * leaves one.
 */
import type { ItemId } from "../items/types";
import type { Entity } from "../world/entity";

/**
 * A beat of a decoy's script: what it sounds like for a while.
 *
 * - **steps**: running footsteps for `time` s, to and fro past the decoy, at a runner's stride;
 * - **shots**: up to `count` rounds of the gun it sounds as, at that gun's own rate, in `time` s at the most (a
 *   bolt-action gets off one);
 * - **reload**: that gun's reload, stage by stage at its own timings;
 * - **rest**: nothing for `time` s.
 *
 * A decoy with no gun to sound as plays its shots and reloads as rests.
 */
export type DecoyBeat =
  | { readonly kind: "steps"; readonly time: number }
  | { readonly kind: "shots"; readonly count: number; readonly time: number }
  | { readonly kind: "reload" }
  | { readonly kind: "rest"; readonly time: number };

/** What a decoy does (see sim/decoys/decoy.ts). */
export interface DecoyDef {
  /** s it goes on for; then it is gone. */
  readonly life: number;
  /** s it lies silent before its first beat. */
  readonly delay: number;
  /** m its footsteps range either side of it, where the floor is open that far. */
  readonly range: number;
  /** Its beats, played in order, round and round, for as long as it goes on. */
  readonly script: readonly DecoyBeat[];
}

/**
 * A decoy in the world: where it lies (the header), whose it is, and `item` — what left it there, which is all that
 * shows of it (its look: a stone on the floor). The rest is the server's alone (sim/field-groups.ts): what it plays
 * and where it is in it. A client that could read that would know which sounds are false.
 */
export interface DecoyEntity extends Entity {
  item: ItemId;
  /** s it has gone on, and goes on for. */
  age: number;
  life: number;
  /** Its script (its definition's beats), the beat it is in, what is left of that beat (steps, rounds, stages), and s to its next sound. */
  script: DecoyBeat[];
  beat: number;
  left: number;
  wait: number;
  /** The gun it sounds as ("": none), the mode that gun is in (-1: it has no modes), and the pace of its phantom's run (m/s). */
  gun: ItemId;
  mode: number;
  speed: number;
  /** Its phantom: the line it runs along (rad), from `lo` to `hi` m along it (the decoy at 0), where it is on it, which way it goes (±1) and its next foot. */
  axis: number;
  lo: number;
  hi: number;
  at: number;
  way: number;
  foot: 0 | 1;
}
