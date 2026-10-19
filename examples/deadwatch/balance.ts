/** Pure balance data. Endless wave numbers, bounded populations and stat growth. */
export const PREP_SECONDS = 24;
export const START_SECONDS = 20;
export const MAX_SALVAGE = 999_999;
export const START_SALVAGE = 300;
export interface WavePlan { total: number; active: number; health: number; damage: number; interval: number; boss: boolean }
export function wavePlan(wave: number): WavePlan {
  const w = Math.max(1, Math.floor(wave));
  return { total: Math.min(160, 6 + w * 3), active: Math.min(28, 6 + Math.floor(w * 1.5)), health: 1 + Math.min(4, (w - 1) * 0.07), damage: 1 + Math.min(1.5, (w - 1) * 0.018), interval: Math.max(0.45, 1.5 - w * 0.04), boss: w % 10 === 0 };
}
export function infectedKind(wave: number, index: number, roll: number): string {
  if (wave % 10 === 0 && index === 0) return "infected-reaper";
  if (wave >= 5 && index === 0) return "infected-brute";
  if (wave >= 4 && roll < Math.min(0.22, wave * 0.015)) return "infected-plated";
  if (wave >= 3 && roll < 0.3) return "infected-brute";
  if (wave >= 2 && roll < 0.58) return "infected-runner";
  return "infected-shambler";
}
export const BOUNTY: Readonly<Record<string, number>> = { "infected-shambler": 25, "infected-runner": 35, "infected-brute": 85, "infected-plated": 65, "infected-reaper": 450 };
export const HEALTH: Readonly<Record<string, number>> = { "infected-shambler": 80, "infected-runner": 55, "infected-brute": 320, "infected-plated": 180, "infected-reaper": 1100 };
export const STARTER_GUNS = ["mp9", "mac10", "nova"] as const;
export const LOOT_POOLS = {
  Medical: ["medkit", "bandage", "bandage", "vest-light"],
  Munitions: ["ammo-box", "he", "molotov", "flare"],
  Workshop: ["ap-mine", "satchel", "riot-gear", "medic-drone"],
  Checkpoint: ["mp7", "nova", "deagle", "freeze-grenade"],
} as const;
