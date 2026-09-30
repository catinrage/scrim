/**
 * The Phase 3 arsenal (docs/ROADMAP.md): Shotguns: Nova, XM1014, Sawed-Off, MAG-7.
 * One ItemDef per gun, in this family's own file so the family's agent never
 * shares a line with another's; its look, icon and model live in
 * client/looks/arsenal/shotguns.ts and shotguns-models.ts. APPEND ONLY.
 *
 * Modelled on CS2 in the Scattergun's terms (items-legacy.ts): pellets fan
 * evenly across the cone (sim/items/spread.ts), so how many land is how far
 * the target is, and each keeps its full damage to `falloffStart` and then
 * falls away fast — deadly close, useless far (their own falloff model, not
 * CS2's range modifiers). CS2's pellet counts, its fire rates, magazines and
 * speeds (through the families' one conversion, ./cs2.ts); the damage per
 * pellet is sized so a still shot kills an unarmoured soldier out to
 * (tests/arsenal-shotguns):
 *
 * | gun       | pellets      | one shot kills | two shots kill | a shot does ≤ 20 from |
 * | --------- | ------------ | -------------- | -------------- | --------------------- |
 * | Nova      | 9 × 13 (117) | 5 m            | 8 m            | 12 m                  |
 * | XM1014    | 6 × 16 (96)  | 3.5 m          | 6 m (0.35 s)   | 13 m                  |
 * | Sawed-Off | 8 × 18 (144) | 3.5 m          | 5 m            | 8 m (none past 12 m)  |
 * | MAG-7     | 8 × 15 (120) | 5.5 m          | 8 m            | 13 m                  |
 *
 * (The Scattergun: one shot to 4 m, two to 6 m, ≤ 16 from 13 m.) Pellets
 * through a body's centre deal ×1.25 like any round, so the XM1014's 96 still
 * kills close up. Against kevlar, CS2's armour penetration (`armourPierce`):
 * the XM1014's pellets go through 80 %, the Sawed-Off's and the MAG-7's 75 %,
 * the Nova's only half.
 *
 * The Nova and the Sawed-Off load shell by shell and pump; the XM1014 loads
 * shell by shell and fires as fast as it is held (171 rpm); the MAG-7 pumps a
 * five-round box that goes in whole (2.5 s). The Sawed-Off's cone is the
 * widest by far (a man-wide fan at 3 m), the MAG-7's the tightest.
 */
import type { ItemDef } from "../../items/types";
import { speed } from "./cs2";

/** Every shotgun loads 12 gauge (content/ammo.ts: buckshot barely scratches a hull). */
const BUCKSHOT = ["12g"];

export const NOVA: ItemDef = {
  id: "nova",
  name: "Nova",
  category: "primary",
  tags: ["shotgun", "pump"],
  weight: 3.5,
  runSpeed: speed(220),
  drawTime: 0.9,
  stack: 1,
  droppable: true,
  aim: "chest",
  ammo: { types: BUCKSHOT, magazine: 8, reserve: 32, reload: { kind: "shell", perShell: 0.5, start: 0.3 } },
  fire: {
    kind: "hitscan",
    // Fires while held: the pump between rounds is its cycle.
    trigger: { press: "hold", rpm: 68 },
    damage: 13,
    damageType: "pellet",
    pellets: 9,
    range: 24,
    falloff: 0.4,
    falloffStart: 4.5,
    spread: { base: 0.062, moving: 0.05, perShot: 0.02, max: 0.1, recovery: 0.3 },
    recoil: [0],
    recoilJitter: 0.01,
    tracerEvery: 1,
    // CS2's armour penetration: the share of each pellet that goes through kevlar to health.
    armourPierce: 0.5,
  },
  bot: { range: 4, fireRange: 13, burst: [1, 1], role: "fight" },
};

export const XM1014: ItemDef = {
  id: "xm1014",
  name: "XM1014",
  category: "primary",
  tags: ["shotgun", "automatic"],
  weight: 3.8,
  runSpeed: speed(215),
  drawTime: 1.0,
  stack: 1,
  droppable: true,
  aim: "chest",
  ammo: { types: BUCKSHOT, magazine: 7, reserve: 32, reload: { kind: "shell", perShell: 0.45, start: 0.3 } },
  fire: {
    kind: "hitscan",
    // Gas-operated: it fires as fast as the trigger is held, the kick climbing shot by shot.
    trigger: { press: "hold", rpm: 171 },
    damage: 16,
    damageType: "pellet",
    pellets: 6,
    range: 24,
    falloff: 0.4,
    falloffStart: 3,
    spread: { base: 0.058, moving: 0.055, perShot: 0.022, max: 0.1, recovery: 0.32 },
    recoil: [0, 0.012, 0.022, 0.03, 0.034, 0.036],
    recoilJitter: 0.012,
    tracerEvery: 1,
    armourPierce: 0.8,
  },
  bot: { range: 4, fireRange: 13, burst: [2, 3], role: "fight" },
};

export const SAWED_OFF: ItemDef = {
  id: "sawedoff",
  name: "Sawed-Off",
  category: "primary",
  tags: ["shotgun", "pump"],
  weight: 2.8,
  runSpeed: speed(210),
  drawTime: 0.8,
  stack: 1,
  droppable: true,
  aim: "chest",
  ammo: { types: BUCKSHOT, magazine: 7, reserve: 32, reload: { kind: "shell", perShell: 0.55, start: 0.3 } },
  fire: {
    kind: "hitscan",
    trigger: { press: "hold", rpm: 71 },
    damage: 18,
    damageType: "pellet",
    pellets: 8,
    range: 12,
    falloff: 0.22,
    falloffStart: 3,
    // The widest cone of any gun: what is in front of it at arm's length is gone, what is further mostly is not.
    spread: { base: 0.11, moving: 0.06, perShot: 0.02, max: 0.15, recovery: 0.3 },
    recoil: [0],
    recoilJitter: 0.015,
    tracerEvery: 1,
    armourPierce: 0.75,
  },
  bot: { range: 3, fireRange: 8, burst: [1, 1], role: "fight" },
};

export const MAG7: ItemDef = {
  id: "mag7",
  name: "MAG-7",
  category: "primary",
  tags: ["shotgun", "pump"],
  weight: 4.0,
  runSpeed: speed(225),
  drawTime: 0.95,
  stack: 1,
  droppable: true,
  aim: "chest",
  // A box magazine in the grip: the whole of it at once, then the pump racked.
  ammo: { types: BUCKSHOT, magazine: 5, reserve: 32, reload: { kind: "mag", time: 2.5 } },
  fire: {
    kind: "hitscan",
    trigger: { press: "hold", rpm: 71 },
    damage: 15,
    damageType: "pellet",
    pellets: 8,
    range: 18,
    falloff: 0.28,
    falloffStart: 4.5,
    // The tightest pattern of the four.
    spread: { base: 0.05, moving: 0.045, perShot: 0.018, max: 0.09, recovery: 0.3 },
    recoil: [0],
    recoilJitter: 0.012,
    tracerEvery: 1,
    armourPierce: 0.75,
  },
  bot: { range: 5, fireRange: 13, burst: [1, 1], role: "fight" },
};

export const SHOTGUNS: readonly ItemDef[] = [NOVA, XM1014, SAWED_OFF, MAG7];
