/**
 * What soldiers (re)spawn with (sim/loadout.ts): the sandbox's kit — a
 * primary (`SoldierInit.primary`: the Carbine unless another, or none, is
 * asked for), a sidearm, a knife and one of each grenade. Data, so no code
 * names an item; the foundation's Sandbox mode (P6b) takes it over, since a
 * game mode owns its loadouts.
 */
import type { ItemId } from "../items/types";

export interface Kit {
  /** The primary a soldier gets when it asks for none in particular. */
  readonly primary: ItemId;
  /** Everything else, in the order it is carried (each in its category: sim/items/inventory.ts). */
  readonly rest: readonly ItemId[];
}

export const SANDBOX_KIT: Kit = { primary: "carbine", rest: ["sidearm", "knife", "he", "flash", "smoke"] };

/** What a weapon rack holds when the map names nothing, by rack order (sim/drops.ts). */
export const RACK_DEFAULTS: readonly ItemId[] = ["longshot", "scattergun", "carbine"];

/** The primaries the sandbox roster's bots carry, by team, dealt in turn (client/game.ts addBots; the ui's roster). */
export const BOT_PRIMARIES: readonly (readonly ItemId[])[] = [
  ["carbine", "scattergun", "longshot"],
  ["carbine", "longshot", "scattergun"],
];
