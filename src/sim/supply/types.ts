/**
 * Supplies (Phase 6: the ammo box): what a deployed crate hands out, as data
 * (content/items-equipment.ts `SUPPLY_DEFS`, the SUPPLIES registry), and its
 * entity's record (sim/supply/supply.ts, the `supply` kind).
 */
import type { Entity } from "../world/entity";

/** A crate's definition: how many soldiers it tops up, how close they come, what it restocks, how long it stands. */
export interface SupplyDef {
  readonly id: string;
  /** Soldiers it tops up before it is empty (a refill each: every gun they carry full again). */
  readonly uses: number;
  /** m from its centre to a soldier's centre (with a clear floor line to it). */
  readonly reach: number;
  /**
   * Share of a full load of rounds (every carried gun's magazine and spare rounds) a soldier must be short of before
   * the crate spends a use on it: one who fired a few rounds walks past, one who emptied a magazine is topped up.
   */
  readonly need: number;
  /** s it stands, used or not, before it goes (a map does not fill up with crates). */
  readonly life: number;
  /** s an empty one lies there, open, before it goes. */
  readonly linger: number;
  /**
   * What it restocks (RESTOCKS, sim/supply/supply.ts): "rounds" — a soldier's guns, magazines and reserves. Later a
   * mortar pit's shells, an emplacement's belts: a restock of its own each, nothing else to change.
   */
  readonly stocks: readonly string[];
}

/** A crate in the world: its definition, uses left, age, and how long it has lain empty. */
export interface SupplyEntity extends Entity {
  /** Its definition (SUPPLIES). */
  def: string;
  /** Uses left (0: empty — it lingers, open, then goes). */
  left: number;
  /** s since it was put down. */
  age: number;
  /** s since it ran out (0 while it has uses). */
  empty: number;
}
