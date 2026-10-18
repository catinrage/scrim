/**
 * What is raised (sim/summons/), as state: the body a soldier left where it fell (`Soldier.fell`), the bond of a
 * soldier that was summoned (`Soldier.summon`), and what an item says of what it raises (`SummonDef`) — plain data,
 * beside the soldiers' own (sim/state.ts names the first two).
 */
import type { ItemId } from "../items/types";

/**
 * The body a soldier left where it last fell (sim/summons/remains.ts): what something may raise, for a while. Written
 * at each of its deaths — a later one takes its place —, kept through its respawn, and marked once raised.
 */
export interface Fallen {
  /** Where it stood as it fell, and the way the blow that killed it travelled (rad): its body lies along it from there. */
  x: number;
  y: number;
  angle: number;
  /** Which of its lives ended there (its `deaths` after that death): what a client knows its body by. */
  life: number;
  /** When (sim time, s): too long ago, and nothing raises it. */
  at: number;
  /** It has been raised: there is no body there any more. */
  raised: boolean;
  /** A consuming force destroyed these remains; the player is unaffected. */
  consumed?: boolean;
}

/**
 * A summoned soldier's bond (sim/summons/summon.ts). A soldier with one is **not a player**: it is in no score, it
 * never respawns, no mode counts it, and nobody takes control of it; it is its master's side's, for as long as it
 * lasts.
 */
export interface Summon {
  /** Who raised it (a soldier's id): what it kills is that one's kill. */
  master: number;
  /** The item it was raised with: what its kills are credited to (the kill feed's icon). */
  item: ItemId;
  /** s of life left: at 0 it falls. */
  left: number;
  /** s since it was raised, and how many of them it takes to stand up (it does nothing meanwhile). */
  age: number;
  rise: number;
  /** s its remains lie once it has fallen (counted down from then): at 0 it is gone from the match. */
  bones: number;
}

/** What an item raises (a `RaiseAction`'s `summon`: sim/items/types-summon.ts). */
export interface SummonDef {
  /** The body it fights in (ACTORS: its hit points, its speed, how it resists, how it thinks), and what it is called. */
  readonly actor: string;
  readonly name: string;
  /** What it carries (ITEMS ids), the best of them in hand. */
  readonly kit: readonly ItemId[];
  /** s it lasts, of which the first `rise` standing up; s its remains lie after it falls. */
  readonly life: number;
  readonly rise: number;
  readonly bones: number;
  /** How many of one master's, raised with one item, stand at once: one more, and the oldest falls. */
  readonly max: number;
}
