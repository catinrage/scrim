/** Pure balance data. Endless wave numbers, bounded populations and stat growth. */
import {INFECTED} from "../../src/sim/content/deadwatch-roster";
export const PREP_SECONDS = 45;
export const START_SECONDS = PREP_SECONDS;
export const MAX_SALVAGE = 999_999;
export const START_SALVAGE = 300;
export interface WavePlan { total: number; active: number; health: number; damage: number; interval: number; boss: boolean }
export function wavePlan(wave: number): WavePlan {
  const w = Math.max(1, Math.floor(wave));
  return { total: Math.min(160, 6 + w * 3), active: Math.min(28, 6 + Math.floor(w * 1.5)), health: 1 + Math.min(4, (w - 1) * 0.07), damage: 1 + Math.min(1.5, (w - 1) * 0.018), interval: Math.max(0.45, 1.5 - w * 0.04), boss: w % 10 === 0 };
}
export function infectedKind(wave: number, index: number, roll: number): string {
  if(wave%10===0&&index===0)return wave%20===0?"infected-revenant":"infected-reaper";
  const eligible=INFECTED.filter(d=>!d.boss&&d.wave<=wave);
  const introduced=eligible.filter(d=>d.wave===wave);
  if(index===0&&introduced.length)return introduced[0]!.id;
  const weights=eligible.map(d=>Math.max(1,7-Math.floor((wave-d.wave)/3)));
  let cursor=roll*weights.reduce((a,b)=>a+b,0);
  for(let i=0;i<eligible.length;i++){cursor-=weights[i]!;if(cursor<0)return eligible[i]!.id;}
  return eligible[eligible.length-1]!.id;
}
export const BOUNTY: Readonly<Record<string, number>> = Object.fromEntries(INFECTED.map(d=>[d.id,d.bounty]));
export const HEALTH: Readonly<Record<string, number>> = Object.fromEntries(INFECTED.map(d=>[d.id,d.hp]));
export const STARTER_GUNS = ["mp9", "mac10", "nova"] as const;
/** Deliberate low/mid-tier death drops. Advanced weapons, arcana, heavy suits and drone kits never enter this pool. */
export const DEATH_DROP_CHANCE = .05;
export const DEATH_DROPS = [
 "bandage","medkit","ammo-box","he","molotov","flare","smoke","flash","freeze-grenade",
 "p2000","glock-18","p250","five-seven","deagle","tec-9","cz75-auto",
 "mp9","mac10","mp7","mp5sd","ump45","bizon","nova","mag7","galil","ak47","garand",
 "vest-light","riot-gear","flashlight","night-vision","gas-mask",
] as const;
export const LOOT_POOLS = {
  Medical: ["medkit", "bandage", "bandage", "vest-light"],
  Munitions: ["ammo-box", "he", "molotov", "flare"],
  Workshop: ["ap-mine", "satchel", "riot-gear", "medic-drone"],
  Checkpoint: ["mp7", "nova", "deagle", "freeze-grenade"],
} as const;
