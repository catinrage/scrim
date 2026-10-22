/** One deck, twenty-two games. Rules and arenas are data so new cards need no engine changes; a game that plays by more
 * than its kit has its rules in the script (examples/wildcard/games.ts), under its card's id. */
export interface Card {
  id: string; name: string; arena: string; detail: string; kit: string[];
  seconds: number; hp: number; speed: number; hour: number;
  throwOnly?: boolean; oneShot?: boolean; reload?: number;
  /** Prefer a compatible installed weapon by capabilities; kit remains the fallback if its package is absent. */
  prefers?: { fire: string; damageType: string; chain: boolean };
  /** The match rules this game plays by, over Wildcard's own (fog of war for Phantoms, counted rounds for One in the Chamber). */
  rules?: { readonly fogOfWar?: boolean; readonly infiniteAmmo?: boolean };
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
  { id: "arms-race", name: "Arms Race", arena: "Proving Ground", detail: "Start with a Glock. Every kill trades your gun up a rung: MP9, Nova, AK-47, Scout, Negev.", kit: ["glock-18"], seconds: 80, hp: 100, speed: 1.05, hour: 13 },
  { id: "king-of-the-hill", name: "King of the Hill", arena: "Summit Plaza", detail: "FAMAS rifles and 125 HP. Hold the ring with no enemy on it: the more of you up there, the sooner it is yours.", kit: ["famas"], seconds: 90, hp: 125, speed: 1.05, hour: 12 },
  { id: "kingpin", name: "Kingpin", arena: "Penthouse", detail: "One of you is the Kingpin: 350 HP and a Negev. Drop their Kingpin to win; keep yours standing.", kit: ["mp5sd"], seconds: 85, hp: 100, speed: 1.05, hour: 18 },
  { id: "bloodlust", name: "Bloodlust", arena: "Crypt", detail: "MAC-10s. Your blood drains every second; every hit you land heals you as much as it deals.", kit: ["mac10"], seconds: 75, hp: 125, speed: 1.1, hour: 23 },
  { id: "phantoms", name: "Phantoms", arena: "Hedge Maze", detail: "Silenced pistols in a moonlit maze. Nobody can be seen beyond 5 m, and every shot gives you away.", kit: ["usp-s"], seconds: 85, hp: 100, speed: 1.05, hour: 21.5, rules: { fogOfWar: true } },
  { id: "roulette", name: "Roulette", arena: "Casino Floor", detail: "The wheel spins every 8 seconds: everyone's gun changes to the same random weapon.", kit: ["deagle"], seconds: 80, hp: 100, speed: 1.05, hour: 21 },
  { id: "jailbreak", name: "Jailbreak", arena: "Cell Block", detail: "Silenced M4s. Every kill breaks your longest-held teammate out of jail and back into the fight.", kit: ["m4a1s"], seconds: 90, hp: 100, speed: 1.05, hour: 16 },
  { id: "one-chamber", name: "One in the Chamber", arena: "Saloon Street", detail: "One bullet that kills on any hit. Miss and it is your knife; every kill loads one more round.", kit: ["deagle"], seconds: 80, hp: 100, speed: 1.1, hour: 17, oneShot: true, rules: { infiniteAmmo: false } },
  { id: "hot-potato", name: "Hot Potato", arena: "Fireworks Yard", detail: "Knives deal no damage. Each team starts with a lit bomb: stab an enemy to hand it over before it blows.", kit: [], seconds: 80, hp: 100, speed: 1.15, hour: 19 },
  { id: "turncoat", name: "Turncoat", arena: "Embassy", detail: "AK-47s. Whoever you kill gets back up on your side. The last team with anyone left takes it.", kit: ["ak47"], seconds: 80, hp: 100, speed: 1.05, hour: 15 },
];
