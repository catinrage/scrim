/** One deck, twelve games. Rules and arenas are data so new cards need no engine changes. */
export interface Card {
  id: string; name: string; arena: string; detail: string; kit: string[];
  seconds: number; hp: number; speed: number; hour: number;
  throwOnly?: boolean; oneShot?: boolean; reload?: number;
  /** Prefer a compatible installed weapon by capabilities; kit remains the fallback if its package is absent. */
  prefers?: { fire: string; damageType: string; chain: boolean };
}
export const CARDS: readonly Card[] = [
  { id: "frag-factory", name: "Frag Factory", arena: "Demolition Works", detail: "Unlimited HE. Pull the pin, aim, release. Keep an escape route.", kit: ["he"], seconds: 85, hp: 100, speed: 1.05, hour: 15, throwOnly: true },
  { id: "blade-garden", name: "Blade Garden", arena: "Overgrown Courtyard", detail: "Machetes only. Faster feet, no backup gun. Close the distance.", kit: ["machete"], seconds: 70, hp: 100, speed: 1.2, hour: 16 },
  { id: "flashpoint", name: "Flashpoint", arena: "Refinery", detail: "Unlimited Molotovs. Cut off routes and drive the other team out.", kit: ["molotov"], seconds: 85, hp: 100, speed: 1.05, hour: 19, throwOnly: true },
  { id: "golden-shot", name: "Golden Shot", arena: "Old Mint", detail: "Desert Eagles. Any direct hit kills. Seven chances before a reload.", kit: ["deagle"], seconds: 75, hp: 100, speed: 1, hour: 15, oneShot: true },
  { id: "rocket-rumble", name: "Rocket Rumble", arena: "Launch Complex", detail: "RPGs with unlimited reserves. Watch your backblast and splash damage.", kit: ["rpg7"], seconds: 85, hp: 100, speed: 1, hour: 17, reload: 1.4 },
  { id: "boomtown", name: "Boomtown", arena: "Freight Terminal", detail: "Pump shotguns. Work the corners and make every close shot count.", kit: ["nova"], seconds: 75, hp: 100, speed: 1.05, hour: 14 },
  { id: "longshot", name: "Longshot", arena: "Switchyard", detail: "AWPs only. Long lanes, narrow windows. Aim before you peek.", kit: ["awp"], seconds: 85, hp: 100, speed: 1, hour: 16 },
  { id: "grindhouse", name: "Grindhouse", arena: "Timber Mill", detail: "Chainsaws and endless fuel. Listen for the engines. Keep moving.", kit: ["chainsaw"], seconds: 70, hp: 150, speed: 1.15, hour: 18 },
  { id: "afterburn", name: "Afterburn", arena: "Boiler House", detail: "Flamethrowers. Push through the pipework and turn corners into traps.", kit: ["flamethrower"], seconds: 75, hp: 125, speed: 1.05, hour: 20 },
  { id: "stormfront", name: "Stormfront", arena: "Induction Lab", detail: "Chain lightning punishes tightly packed squads. Spread out before you fire.", kit: ["laser-rifle"], prefers: { fire: "beam", damageType: "shock", chain: true }, seconds: 75, hp: 125, speed: 1, hour: 21 },
  { id: "laserworks", name: "Laserworks", arena: "Photon Array", detail: "Laser rifles. Trace a clean line and keep out of the beam.", kit: ["laser-rifle"], seconds: 75, hp: 100, speed: 1.05, hour: 22 },
  { id: "shield-clash", name: "Shield Clash", arena: "Checkpoint", detail: "Riot shields and USP-S pistols. Hold the front; watch your flanks.", kit: ["usp-s", "riot-shield"], seconds: 85, hp: 100, speed: 1.1, hour: 15 },
];
