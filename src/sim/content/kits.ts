/**
 * What soldiers (re)spawn with in the sandbox (its game mode's loadout,
 * sim/teams/mode-sandbox.ts; the match modes wear it too): a primary
 * (`SoldierInit.primary`: the Carbine unless another, or none, is asked
 * for), a sidearm, a knife, one of each grenade and a flashlight. Data, so no code names
 * an item; a mode owns its loadouts (sim/teams/modes.ts).
 */
import type { ItemId } from "../items/types";

export interface Kit {
  /** The primary a soldier gets when it asks for none in particular. */
  readonly primary: ItemId;
  /** Everything else, in the order it is carried (each in its category: sim/items/inventory.ts). */
  readonly rest: readonly ItemId[];
}

/** (The flashlight, last: a lamp on the shoulder strap that F switches — content/items-equipment.ts.) */
export const SANDBOX_KIT: Kit = { primary: "carbine", rest: ["sidearm", "knife", "he", "flash", "smoke", "flashlight"] };

/** What a weapon rack holds when the map names nothing, by rack order (sim/drops.ts). */
export const RACK_DEFAULTS: readonly ItemId[] = ["longshot", "scattergun", "carbine"];

// (The sandbox roster's bots — their names, the primaries they carry — are each team's: content/teams.ts `roster`.)
