/**
 * Strike bot buy-preference data and utility lists (content data: sim/strike/bot-buy.ts & bot-brain.ts read here so
 * no item IDs are hardcoded outside `src/sim/content/`).
 */

export const STRIKE_BOT_LOADOUTS = {
  attackerRifles: ["ak47", "galil"] as readonly string[],
  attackerScoped: ["ak47", "sg553", "galil"] as readonly string[],
  defenderRifles: ["m4a1s", "m4a4", "famas"] as readonly string[],
  defenderScoped: ["m4a1s", "m4a4", "aug", "famas"] as readonly string[],
  forceSmgsAtt: ["mac10", "ump45", "mp7", "bizon"] as readonly string[],
  forceSmgsDef: ["mp9", "ump45", "mp7", "mag7", "nova"] as readonly string[],
  ecoPistolsAtt: ["tec-9", "p250", "deagle"] as readonly string[],
  ecoPistolsDef: ["five-seven", "p250", "deagle"] as readonly string[],
  forcePistolsAtt: ["deagle", "tec-9", "p250"] as readonly string[],
  forcePistolsDef: ["deagle", "five-seven", "p250"] as readonly string[],
  pistolRoundUpgrade: "p250",
  sniper: "awp",
  kevlar: "kevlar",
  kevlarHelmet: "kevlar-helmet",
  smoke: "smoke",
  flash: "flash",
  he: "he",
  molotov: "molotov",
  incendiary: "incendiary",
  utilityAtt: ["smoke", "flash", "he", "molotov", "flash"] as readonly string[],
  utilityDef: ["smoke", "flash", "he", "incendiary", "flash"] as readonly string[],
  throwableOrder: ["he", "flash", "smoke", "molotov"] as readonly string[],
  nonLethalUtility: new Set<string>(["flash", "smoke"]),
} as const;
