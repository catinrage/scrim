/**
 * Body armour's item looks (sim/content/armour.ts): each piece's look — what lies on the floor (pickups.ts), its icon
 * (icons.ts), its chip's short name — and how a body wearing it is drawn (`armour`: the family files' looks, drawn by
 * client/rig/armour-draw.ts). Worn and never held: its hold and its draw sound are a kit item's, never used.
 *
 * In the items' order (APPEND ONLY).
 */
import type { ArmourLook } from "./types";
import type { ItemLook } from "../types";
import type { BlastExtra } from "../deployables/looks";
import { PROTECTION_LOOKS } from "./protection";
import { JUGGERNAUT_LOOK } from "./juggernaut";
import { STEALTH_LOOK } from "./stealth";
import { GHILLIE_LOOK } from "./ghillie";
import { EOD_LOOK } from "./eod";
import { RIOT_LOOK } from "./riot";
import { THORNS_LOOK } from "./thorns";
import { EXO_LOOK } from "./exo";
import { BLAST_LOOK } from "./blast";

export { ARMOUR_ICONS } from "./icons";

/** Each piece's body look, by the item's id. */
const BODY: Readonly<Record<string, ArmourLook>> = Object.fromEntries([...PROTECTION_LOOKS, JUGGERNAUT_LOOK, STEALTH_LOOK, GHILLIE_LOOK, EOD_LOOK, RIOT_LOOK, THORNS_LOOK, EXO_LOOK, BLAST_LOOK].map((l) => [l.id, l]));

/** The pieces, in the items' order, with the short name a chip prints and the model each lies as. */
const PIECES: readonly (readonly [id: string, short: string, model: string, plates?: boolean])[] = [
  ["vest-light", "Vest", "armour-pickup-vest-light"],
  ["plate-carrier", "Plates", "armour-pickup-plate-carrier", true],
  ["heavy-armour", "Heavy", "armour-pickup-heavy", true],
  ["juggernaut", "Jugg", "armour-pickup-juggernaut", true],
  ["stealth-suit", "Stealth", "armour-pickup-stealth"],
  ["ghillie-suit", "Ghillie", "armour-pickup-ghillie"],
  ["eod-suit", "EOD", "armour-pickup-eod", true],
  ["riot-gear", "Riot", "armour-pickup-riot", true],
  ["thorns-vest", "Thorns", "armour-pickup-thorns", true],
  ["exo-suit", "Exo", "armour-pickup-exo", true],
  ["blast-vest", "Blast", "armour-pickup-blast", true],
];

export const ARMOUR_LOOKS: readonly ItemLook[] = PIECES.map(([id, short, model, plates]) => ({
  id,
  model,
  hold: "grenade",
  reload: "none",
  fire: "none",
  sound: { draw: "grenade", clatter: 0.4, handling: plates ? "armour-heavy" : "armour-light" },
  icon: id,
  short,
  armour: BODY[id]!,
}));

/**
 * What a blast vest's blast adds to the stock one (client/systems/deployables-blasts.ts): the column of smoke and dust
 * every big charge throws — its widest ring, its heaviest debris, its scorch — and the fragments its charges were
 * packed with, raking the ground round it.
 */
export const ARMOUR_BLAST_EXTRAS: readonly BlastExtra[] = [{ id: "blast-vest", column: true, fragments: true }];
