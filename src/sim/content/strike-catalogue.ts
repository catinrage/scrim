/**
 * Strike's catalogue (docs/plan M6.3; sim/strike/buy.ts judges a purchase by
 * it): what is sold, to which side, for how much. The existing arsenal on
 * CS2's prices:
 *
 * - a CS2 weapon the arsenal has no counterpart of is left out (the Dual
 *   Berettas, the decoy; the Zeus — ours is a sidearm, and would take the
 *   pistol's place);
 * - a weapon of ours that CS2 never priced takes its family's price (the FN
 *   F2000 the M4s', the M134 the M249's); the launchers have no family there
 *   and are not sold;
 * - the incendiary grenade is the Molotov at the defenders' price (one item,
 *   two entries);
 * - kevlar, and kevlar with a helmet — a helmet alone (`helmetOnly`) for one
 *   whose kevlar is whole —, and the defenders' defuse kit: an entry whose
 *   item is the bomb's to add ("defuse-kit": until ITEMS has it, the entry
 *   is listed and cannot be bought).
 *
 * A kill with what an entry sells pays its class's reward (content/strike.ts
 * STRIKE_ECONOMY.kill), or the entry's own (`reward`: the AWP's 100).
 *
 * APPEND-ONLY, like every content list: a new entry at the end.
 */
import { KEVLAR } from "./strike";

/** What an entry is, for the buy list's groups and the kill's pay. */
export type BuyClass = "pistol" | "smg" | "rifle" | "sniper" | "shotgun" | "heavy" | "grenade" | "gear";

/** Either side may buy it (`BuyDef.side`). */
export const BOTH_SIDES = -1;

/** Something sold (BUYS). */
export interface BuyDef {
  /** Its id: the item's where it sells one ("ak47"), its own otherwise ("kevlar", "incendiary"). */
  readonly id: string;
  /** As the buy list prints it. */
  readonly name: string;
  readonly class: BuyClass;
  readonly price: number;
  /** The side that may buy it (sim/strike/map.ts STRIKE_SIDE: 0 the attackers, 1 the defenders; BOTH_SIDES: either). */
  readonly side: number;
  /** The item it puts in its buyer's hands (ITEMS; one the content does not have yet: the entry cannot be bought). Absent: none — armour. */
  readonly item?: string;
  /** The armour it brings its buyer's up to, and whether a helmet comes with it. */
  readonly armour?: number;
  readonly helmet?: boolean;
  /** What it costs one whose armour is whole already: the helmet alone. Absent: its price. */
  readonly helmetOnly?: number;
  /** How many of it are carried at the most (a belt's kind; absent: one). */
  readonly carry?: number;
  /** What a kill with it pays, over its class's. */
  readonly reward?: number;
}

const ATTACKERS = 0;
const DEFENDERS = 1;

const gun = (cls: BuyClass, id: string, name: string, price: number, side = BOTH_SIDES, reward?: number): BuyDef => ({ id, name, class: cls, price, side, item: id, ...(reward !== undefined ? { reward } : {}) });
const grenade = (id: string, name: string, price: number, side = BOTH_SIDES, item = id, carry = 1): BuyDef => ({ id, name, class: "grenade", price, side, item, carry });

export const BUY_DEFS: readonly BuyDef[] = [
  // Pistols.
  gun("pistol", "glock-18", "Glock-18", 200, ATTACKERS),
  gun("pistol", "usp-s", "USP-S", 200, DEFENDERS),
  gun("pistol", "p2000", "P2000", 200, DEFENDERS),
  gun("pistol", "p250", "P250", 300),
  gun("pistol", "tec-9", "Tec-9", 500, ATTACKERS),
  gun("pistol", "five-seven", "Five-SeveN", 500, DEFENDERS),
  gun("pistol", "cz75-auto", "CZ75-Auto", 500, BOTH_SIDES, 100),
  gun("pistol", "r8-revolver", "R8 Revolver", 600),
  gun("pistol", "deagle", "Desert Eagle", 700),
  // Sub-machine guns.
  gun("smg", "mac10", "MAC-10", 1050, ATTACKERS),
  gun("smg", "mp9", "MP9", 1250, DEFENDERS),
  gun("smg", "ump45", "UMP-45", 1200),
  gun("smg", "bizon", "PP-Bizon", 1400),
  gun("smg", "mp7", "MP7", 1500),
  gun("smg", "mp5sd", "MP5-SD", 1500),
  gun("smg", "p90", "P90", 2350, BOTH_SIDES, 300),
  // Rifles.
  gun("rifle", "galil", "Galil AR", 1800, ATTACKERS),
  gun("rifle", "famas", "FAMAS", 1950, DEFENDERS),
  gun("rifle", "ak47", "AK-47", 2700, ATTACKERS),
  gun("rifle", "m4a4", "M4A4", 2900, DEFENDERS),
  gun("rifle", "m4a1s", "M4A1-S", 2900, DEFENDERS),
  gun("rifle", "f2000", "FN F2000", 2900),
  gun("rifle", "sg553", "SG 553", 3000, ATTACKERS),
  gun("rifle", "aug", "AUG", 3300, DEFENDERS),
  // Snipers.
  gun("sniper", "ssg08", "SSG 08", 1700),
  gun("sniper", "awp", "AWP", 4750, BOTH_SIDES, 100),
  gun("sniper", "g3sg1", "G3SG1", 5000, ATTACKERS),
  gun("sniper", "scar20", "SCAR-20", 5000, DEFENDERS),
  // Shotguns.
  gun("shotgun", "nova", "Nova", 1050),
  gun("shotgun", "sawedoff", "Sawed-Off", 1100, ATTACKERS),
  gun("shotgun", "mag7", "MAG-7", 1300, DEFENDERS),
  gun("shotgun", "xm1014", "XM1014", 2000),
  // Machine guns.
  gun("heavy", "negev", "Negev", 1700),
  gun("heavy", "m249", "M249", 5200),
  gun("heavy", "m134", "M134 Minigun", 5200),
  // Grenades: four in all (content/strike.ts), two flashbangs, one of each other kind.
  grenade("flash", "Flashbang", 200, BOTH_SIDES, "flash", 2),
  grenade("smoke", "Smoke", 300),
  grenade("he", "HE grenade", 300),
  grenade("molotov", "Molotov", 400, ATTACKERS),
  grenade("incendiary", "Incendiary", 500, DEFENDERS, "molotov"),
  // Gear.
  { id: "kevlar", name: "Kevlar", class: "gear", price: 650, side: BOTH_SIDES, armour: KEVLAR },
  { id: "kevlar-helmet", name: "Kevlar + helmet", class: "gear", price: 1000, side: BOTH_SIDES, armour: KEVLAR, helmet: true, helmetOnly: 350 },
  // The bomb's to fill: its item is not in ITEMS until the bomb adds it.
  { id: "defuse-kit", name: "Defuse kit", class: "gear", price: 400, side: DEFENDERS, item: "defuse-kit" },
];
