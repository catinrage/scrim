/**
 * The Phase 3 arsenal (docs/ROADMAP.md): Snipers: SSG 08, AWP, G3SG1, SCAR-20.
 * One ItemDef per gun, in this family's own file so the family's agent never
 * shares a line with another's; its look, icon and model live in
 * client/looks/arsenal/snipers.ts and snipers-models.ts. APPEND ONLY.
 *
 * Modelled on CS2, in this game's units (the Longshot, items-legacy.ts, is
 * the family's old reference):
 * - **Damage** is CS2's base damage: the game's scale is CS2's (the Carbine's
 *   34 is an M4's 33), and a round through a body's centre deals ×1.25, as
 *   CS2's stomach does. So the AWP (115) kills an unarmoured soldier through
 *   the centre and the body (a graze, 86, does not); the SSG 08 (88) and the
 *   auto-snipers (80) only through the centre, the SSG out to ~35 m, the
 *   auto-snipers only point-blank (their falloff takes the 80 under it): two
 *   taps, as in CS2. Against kevlar, CS2's armour penetration (`armourPierce`,
 *   the share that goes through to health): the AWP's 97.5 % still kills
 *   through the body; the SSG 08's 85 % and the auto-snipers' 82.5 % lose a
 *   little to it.
 * - **Falloff**: CS2's range modifier through the families' one conversion
 *   (./cs2.ts: ^1.34 per 10 m, the rifles' scale: 0.99 → 0.987, 0.98 →
 *   0.973).
 * - **Speed**: CS2's movement speed through the same conversion (./cs2.ts:
 *   the knife's 250 is 5 m/s, 0.012 m/s a unit): the SSG 08 is the fast one
 *   (230 → 4.76), the AWP the slow one (200 → 4.4, and at 6.5 kg a whole kit
 *   is just past the 8 kg allowance). Scoped, the AWP keeps half its speed
 *   and the auto-snipers 0.56 (CS2's 100 and 120); the SSG 08 runs scoped as
 *   fast as not.
 * - **Accuracy**: scoped and still, the bolt-actions are perfect; the
 *   auto-snipers nearly so, their spread and kick growing with every quick
 *   shot (tap them). Unscoped, a sniper is a gamble: its spread starts at
 *   `base` and grows with the pointer's distance (`hip`: per metre, capped) —
 *   the AWP's the wildest, the SSG 08's the most forgiving (it also forgives
 *   moving far more), the auto-snipers' between. Walking pace is accurate for
 *   everything (sim/items/spread.ts).
 * - **Calibres**: the SSG 08 a .308, the AWP the .338 Lapua, the auto-snipers
 *   7.62 × 51 (their penetration: content/arsenal/ammo.ts).
 */
import type { ItemDef } from "../../items/types";
import { falloff, speed } from "./cs2";

/** A scope with two levels on Alt (the Longshot's): 1, 2, off — and running scoped as fast as not (the SSG 08). */
const SCOPE = { kind: "zoom", levels: 2 } as const;
/**
 * A heavy rifle's scope slows the soldier looking through it (CS2: the AWP scoped moves at 100 of its 200, the
 * auto-snipers at 120 of 215): the share of the run speed kept, scoped (sim/items/scoped-speed.ts).
 */
const HEAVY_SCOPE = { kind: "zoom", levels: 2, speed: 0.5 } as const;
const AUTO_SCOPE = { kind: "zoom", levels: 2, speed: 0.56 } as const;

export const SSG08: ItemDef = {
  id: "ssg08",
  name: "SSG 08",
  category: "primary",
  tags: ["sniper", "bolt"],
  weight: 3.9,
  runSpeed: speed(230),
  drawTime: 1.0,
  stack: 1,
  droppable: true,
  aim: "chest",
  ammo: { types: ["308"], magazine: 10, reserve: 90, reload: { kind: "mag", time: 3.7 } },
  fire: {
    kind: "hitscan",
    // A light bolt: 48 rpm, and the spread settles while the bolt is worked.
    trigger: { press: "press", rpm: 48, settles: true },
    damage: 88,
    damageType: "bullet",
    pellets: 1,
    range: 140,
    falloff: falloff(0.98),
    falloffStart: 0,
    // The scout you can run and gun with: the most forgiving from the hip, half the AWP's moving penalty.
    spread: { base: 0.02, scoped: 0, moving: 0.07, perShot: 0.06, max: 0.16, recovery: 0.45, hip: { perMetre: 0.003, max: 0.12 } },
    recoil: [0],
    recoilJitter: 0,
    tracerEvery: 1,
    // CS2's armour penetration: the share of a round that goes through kevlar to health.
    armourPierce: 0.85,
  },
  alt: SCOPE,
  bot: { range: 32, fireRange: 80, burst: [1, 1], role: "fight" },
};

export const AWP: ItemDef = {
  id: "awp",
  name: "AWP",
  category: "primary",
  tags: ["sniper", "bolt"],
  weight: 6.5,
  runSpeed: speed(200),
  drawTime: 1.3,
  stack: 1,
  droppable: true,
  aim: "chest",
  ammo: { types: ["338"], magazine: 5, reserve: 30, reload: { kind: "mag", time: 3.7 } },
  fire: {
    kind: "hitscan",
    // A heavy bolt: 41 rpm.
    trigger: { press: "press", rpm: 41, settles: true },
    damage: 115,
    damageType: "bullet",
    pellets: 1,
    range: 150,
    falloff: falloff(0.99),
    falloffStart: 0,
    // The wildest from the hip (a close shot may land, a far one hardly ever) and on the move; scoped and still, dead on.
    spread: { base: 0.05, scoped: 0, moving: 0.2, perShot: 0.09, max: 0.22, recovery: 0.3, hip: { perMetre: 0.007, max: 0.25 } },
    recoil: [0],
    recoilJitter: 0,
    tracerEvery: 1,
    // Through kevlar almost whole (CS2's 97.5 %): the one-shot body kill stands against armour too.
    armourPierce: 0.975,
  },
  alt: HEAVY_SCOPE,
  bot: { range: 45, fireRange: 100, burst: [1, 1], role: "fight" },
};

/** The auto-snipers' shared kick: each quick shot throws the aim a little further (it settles once they rest). */
const AUTO_KICK = [0, 0.008, 0.015, 0.021, 0.025, 0.028, 0.03] as const;

export const G3SG1: ItemDef = {
  id: "g3sg1",
  name: "G3SG1",
  category: "primary",
  tags: ["sniper", "semi-auto"],
  weight: 5.5,
  runSpeed: speed(215),
  drawTime: 1.2,
  stack: 1,
  droppable: true,
  aim: "chest",
  // The long HK reload: the slap at the end of it.
  ammo: { types: ["762x51"], magazine: 20, reserve: 90, reload: { kind: "mag", time: 4.7 } },
  fire: {
    kind: "hitscan",
    trigger: { press: "press", rpm: 240 },
    damage: 80,
    damageType: "bullet",
    pellets: 1,
    range: 130,
    falloff: falloff(0.98),
    falloffStart: 0,
    spread: { base: 0.035, scoped: 0.001, moving: 0.14, perShot: 0.022, max: 0.08, recovery: 0.28, hip: { perMetre: 0.005, max: 0.18 } },
    // The heavier roller-delayed action kicks a touch less than the SCAR's gas piston.
    recoil: AUTO_KICK.map((r) => r * 0.9),
    recoilJitter: 0.0015,
    tracerEvery: 2,
    armourPierce: 0.825,
  },
  alt: AUTO_SCOPE,
  bot: { range: 30, fireRange: 75, burst: [2, 3], role: "fight" },
};

export const SCAR20: ItemDef = {
  id: "scar20",
  name: "SCAR-20",
  category: "primary",
  tags: ["sniper", "semi-auto"],
  weight: 5.2,
  runSpeed: speed(215),
  drawTime: 1.1,
  stack: 1,
  droppable: true,
  aim: "chest",
  ammo: { types: ["762x51"], magazine: 20, reserve: 90, reload: { kind: "mag", time: 3.1 } },
  fire: {
    kind: "hitscan",
    trigger: { press: "press", rpm: 240 },
    damage: 80,
    damageType: "bullet",
    pellets: 1,
    range: 130,
    falloff: falloff(0.98),
    falloffStart: 0,
    spread: { base: 0.035, scoped: 0.001, moving: 0.14, perShot: 0.02, max: 0.075, recovery: 0.3, hip: { perMetre: 0.005, max: 0.18 } },
    recoil: [...AUTO_KICK],
    recoilJitter: 0.002,
    tracerEvery: 2,
    armourPierce: 0.825,
  },
  alt: AUTO_SCOPE,
  bot: { range: 30, fireRange: 75, burst: [2, 3], role: "fight" },
};

export const SNIPERS: readonly ItemDef[] = [SSG08, AWP, G3SG1, SCAR20];
