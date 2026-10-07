/**
 * Body armour's looks, at their functional least (sim/content/armour.ts): every piece has a look, so the Give list, the
 * kill feed and a piece lying on the floor show something — one icon for all of them (a vest, front on) and a pouch's
 * model where one lies. Its real looks (each piece's model, its icon, how it is drawn on a body, the stealth suit's
 * see-through picture, the ghillie's colours) are the armour looks' track's: this file is theirs to replace.
 */
import type { IconDef, ItemLook } from "../types";

/** The pieces, by id, with the short name a chip prints. */
const PIECES: readonly (readonly [id: string, short: string])[] = [
  ["vest-light", "Vest"],
  ["plate-carrier", "Plates"],
  ["heavy-armour", "Heavy"],
  ["juggernaut", "Jugg"],
  ["stealth-suit", "Stealth"],
  ["ghillie-suit", "Ghillie"],
  ["eod-suit", "EOD"],
  ["riot-gear", "Riot"],
  ["thorns-vest", "Thorns"],
  ["exo-suit", "Exo"],
  ["blast-vest", "Blast"],
];

/** The one icon they share (64 × 20): a vest front on — its shoulders, its neck cut, its plate. */
export const ARMOUR_ICONS: readonly IconDef[] = [{ id: "armour", path: "M24 2H29Q32 6 35 2H40L46 6V18H18V6ZM27 8H37V15H27Z" }];

export const ARMOUR_LOOKS: readonly ItemLook[] = PIECES.map(([id, short]) => ({
  id,
  model: "defuse-kit",
  hold: "grenade",
  reload: "none",
  fire: "none",
  sound: { draw: "grenade", clatter: 0.4 },
  icon: "armour",
  short,
}));
