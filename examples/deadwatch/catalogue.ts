/** The quartermaster's authored catalogue. Prices are salvage, unrelated to Strike's economy. */
export interface Offer {
  readonly id: string; readonly name: string; readonly detail: string; readonly group: string;
  readonly price: number; readonly wave: number; readonly item?: string;
  readonly upgrade?: "vitality" | "handling" | "damage"; readonly service?: "heal" | "ammo";
}
export const OFFERS: readonly Offer[] = [
  { id: "ammo", name: "Ammunition resupply", detail: "Refill all carried magazines and reserves.", group: "Supplies", price: 140, wave: 0, service: "ammo" },
  { id: "heal", name: "Field treatment", detail: "Restore health and stop bleeding.", group: "Supplies", price: 100, wave: 0, service: "heal" },
  { id: "medkit", name: "Medkit", detail: "Carry emergency healing into the next breach.", group: "Supplies", price: 110, wave: 0, item: "medkit" },
  { id: "he", name: "HE grenade", detail: "Clear a cluster. Mind the blast radius.", group: "Supplies", price: 130, wave: 0, item: "he" },
  { id: "molotov", name: "Molotov", detail: "Deny a lane with fire. Infected flesh burns well.", group: "Supplies", price: 160, wave: 1, item: "molotov" },
  { id: "nova", name: "Nova", detail: "Pump shotgun. Devastating at close range.", group: "Weapons", price: 400, wave: 0, item: "nova" },
  { id: "mp7", name: "MP7", detail: "Light automatic. Keep moving while thinning the horde.", group: "Weapons", price: 650, wave: 1, item: "mp7" },
  { id: "ak47", name: "AK-47", detail: "Hard-hitting rifle. Control your bursts.", group: "Weapons", price: 1100, wave: 3, item: "ak47" },
  { id: "xm1014", name: "XM1014", detail: "Automatic shotgun for sustained crowd control.", group: "Weapons", price: 1550, wave: 4, item: "xm1014" },
  { id: "m249", name: "M249", detail: "A deep magazine for the longest waves.", group: "Weapons", price: 2300, wave: 6, item: "m249" },
  { id: "flamethrower", name: "Flamethrower", detail: "Sweep a wall of fire across the breach.", group: "Weapons", price: 2800, wave: 7, item: "flamethrower" },
  { id: "riot-gear", name: "Riot gear", detail: "Strong protection from claws. Replaces worn armour.", group: "Equipment", price: 550, wave: 1, item: "riot-gear" },
  { id: "ap-mine", name: "Proximity mine", detail: "Prepare a trap before the next wave.", group: "Equipment", price: 180, wave: 2, item: "ap-mine" },
  { id: "medic-drone", name: "Medic drone", detail: "A companion that follows and heals you.", group: "Equipment", price: 1800, wave: 5, item: "medic-drone" },
  { id: "assault-drone", name: "Assault drone", detail: "Mobile covering fire against approaching targets.", group: "Equipment", price: 2200, wave: 6, item: "assault-drone" },
  { id: "shield-drone", name: "Shield drone", detail: "Defensive support for a crowded lane.", group: "Equipment", price: 2400, wave: 7, item: "shield-drone" },
  { id: "vitality", name: "Vitality", detail: "+25 maximum health per level. Also heals 25. Five levels.", group: "Upgrades", price: 450, wave: 0, upgrade: "vitality" },
  { id: "handling", name: "Quick hands", detail: "Faster reloads and weapon draws. Five levels.", group: "Upgrades", price: 400, wave: 1, upgrade: "handling" },
  { id: "damage", name: "Stopping power", detail: "+12% damage per level. Five levels.", group: "Upgrades", price: 650, wave: 2, upgrade: "damage" },
];
export function offerPrice(offer: Offer, level: number): number { return offer.price * (offer.upgrade ? level + 1 : 1); }
