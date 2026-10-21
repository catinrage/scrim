/** Authored counterplay for the shared infected roster. Facts here describe the mechanics in deadwatch-roster. */
export interface InfectedGuide {traits:readonly string[];strengths:readonly string[];weaknesses:readonly string[]}
const entry=(traits:string[],strengths:string[],weaknesses:string[]):InfectedGuide=>({traits,strengths,weaknesses});
export const INFECTED_GUIDE:Readonly<Record<string,InfectedGuide>>={
 "infected-shambler":entry(["Melee hunter","Unarmoured"],["Closes escape routes in groups","Attacks nearby defences"],["Slow pursuit","Fire deals extra damage to infected flesh"]),
 "infected-runner":entry(["Fast red pursuer","Light body"],["Punishes reloads and isolated survivors","Quickly joins a mother's brood"],["Low health","Stuns, slows and shotguns stop its rush"]),
 "infected-brute":entry(["Heavy body","Melee hunter"],["Absorbs sustained fire","Can wear down installations"],["Very slow","Exploit open routes and focus headshots"]),
 "infected-plated":entry(["Ballistic plates","Armoured flesh"],["Bullet and pellet damage reduced","Holds the front of a mixed horde"],["Takes extra explosive damage","Flank while controlling faster threats"]),
 "infected-crawler":entry(["Low silhouette","Small body"],["Easy to miss below cover","Surrounds feet in groups"],["Very low health","Keep space and sweep close approaches"]),
 "infected-bloater":entry(["Death explosion","4 m blast radius"],["Its corpse still threatens you","Punishes point-blank kills"],["Slow pursuit","Shoot from beyond the blast radius; solid cover blocks it"]),
 "infected-stalker":entry(["Stealth armour","Radar concealment"],["Faint optical silhouette","Can approach without a radar warning"],["Thermal optics reveal its heat","Close observation and crowd control"]),
 "infected-gunner":entry(["Automatic pistol","Ranged fighter"],["Harasses from a distance","Returns fire against installations"],["Low health","Use solid cover and close from another angle"]),
 "infected-bomber":entry(["Proximity fuse","4.8 m death blast"],["Arms inside 2.6 m","Explodes on death too"],["0.9-second visible warning","Retreat immediately; kill it at range"]),
 "infected-reaper":entry(["Boss","Heavy melee hunter"],["Large health pool","Relentless pursuit"],["No ranged attack","Keep an escape circuit and use concentrated damage"]),
 "infected-scorched":entry(["Flamethrower","Ranged fighter"],["Denies close approaches with fire","Threatens clustered survivors"],["Short effective range","Break sightlines and attack from outside its cone"]),
 "infected-herald":entry(["Healing aura","Haste aura"],["Heals nearby infected each second","Accelerates nearby pursuit"],["Limited aura reach","Prioritise the herald before clearing its escort"]),
 "infected-parasite":entry(["Life steal","Fast melee hunter"],["Heals from damage dealt","Sustains itself in close combat"],["Cannot heal without landing hits","Stun or slow it before contact"]),
 "infected-marksman":entry(["Scoped rifle","Ranged fighter"],["Punishes open lanes","Reaches beyond the melee horde"],["Slow and lightly built","Move between solid cover and flank it"]),
 "infected-wraith":entry(["Deep camouflage","Radar concealment","Very fast"],["Almost invisible optical silhouette","Rapidly closes exposed flanks"],["Thermal optics reveal its heat","Keep distance and interrupt its advance"]),
 "infected-juggernaut":entry(["Machine gun","Ballistic plates","Riot armour"],["Sustained ranged pressure","High health and strong bullet resistance"],["Extremely slow","Explosive builds, critical hits and flanking routes"]),
 "infected-broodmother":entry(["Toxic aura","Death brood"],["Gasses survivors within 5 m","Leaves three crawlers when killed"],["Slow pursuit","Keep outside the aura and prepare for the crawlers"]),
 "infected-revenant":entry(["Boss","Regeneration","Electrical pulse"],["Recovers health over time","Close pulse damages and stuns"],["Pulse has a visible one-second warning","Leave its radius; sustain damage to beat regeneration"]),
 "infected-mother":entry(["Living brood","Red runner spawns"],["Spawns two runners every eight seconds","Maintains up to six living daughters"],["Very slow","Kill the mother first; killing it stops future births"]),
};
