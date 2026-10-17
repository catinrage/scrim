/**
 * A soldier tuned by a script (M10 SC3, layer 1: every number, per player): `Soldier.tune`, absent on every soldier
 * no script has tuned — so the sim reads exactly what it always has. Each field is a multiplier (1: as it is), but
 * `hp` (its most hit points) and `cloak` / `stealth` (hidden from its enemies beyond `cloak` m, see-through by
 * `stealth`). Read where the sim reads the same thing of a status or a body:
 *
 * - `speed`, `accuracy`, `fireRate`, `draw`, `swing`, `reload` — as a status's mods are (sim/damage/status.ts
 *   `statusMod`: one product more);
 * - `hp` — where its body's hit points are (spawn, healing, regeneration: `hpMax`);
 * - `dealt`, `taken` — where the rules scale a blow (sim/damage/ruled.ts);
 * - `cloak`, `stealth` — where body armour hides its bearer (sim/armour/conceal.ts).
 *
 * Presence (sim/field-groups.ts): whoever sees the body knows how it is tuned — its own client predicts its moves by it.
 */
import { actorOf } from "../teams/actors";
import type { HasActor } from "../teams/actors";

export interface SoldierTune {
  speed?: number;
  accuracy?: number;
  fireRate?: number;
  draw?: number;
  swing?: number;
  reload?: number;
  hp?: number;
  dealt?: number;
  taken?: number;
  cloak?: number;
  stealth?: number;
}

/** The fields a tune has, and the range each is held to. */
export const TUNE_RANGES: Readonly<Record<keyof SoldierTune, readonly [number, number]>> = {
  speed: [0, 10],
  accuracy: [0, 10],
  fireRate: [0.05, 20],
  draw: [0.05, 20],
  swing: [0, 100],
  reload: [0.05, 20],
  hp: [1, 100_000],
  dealt: [0, 1000],
  taken: [0, 1000],
  cloak: [0, 1000],
  stealth: [0, 1],
};

/** What may be tuned (`Soldier.tune`). */
export interface Tunable {
  readonly tune?: Readonly<SoldierTune>;
}

/** Its most hit points: its tune's, else its body's. */
export const hpMax = (s: Readonly<Tunable & HasActor>): number => s.tune?.hp ?? actorOf(s).hp;
