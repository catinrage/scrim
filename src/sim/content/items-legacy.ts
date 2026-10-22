/**
 * Dust Yard's arsenal as item definitions (docs/design/foundation.md §3.5
 * "Today's eight items, as data"): the sandbox's five weapons and three
 * grenades with every number the weapon table had:
 * tests/sim-items-legacy.test.ts compares a view of them (tests/weapons-view.ts)
 * field by field with a frozen copy of the table they replaced. Their looks
 * are client/looks/item-looks-legacy.ts.
 */
import type { BotHints, ItemDef, ItemId, ProjectileId } from "../items/types";

/**
 * A grenade in hand (s): pulling the pin before it can leave the hand, the
 * throwing swing, and fetching the next one. The three grenades share them;
 * the soldier rig keys its arms to them (client/rig/actions.ts).
 */
export const PIN_TIME = 0.2;
export const THROW_TIME = 0.35;
export const REDRAW_TIME = 0.6;

export const CARBINE: ItemDef = {
  id: "carbine",
  name: "Carbine",
  category: "primary",
  tags: ["rifle", "automatic"],
  weight: 3.3,
  runSpeed: 4.7,
  drawTime: 0.9,
  stack: 1,
  droppable: true,
  aim: "chest",
  ammo: { types: ["556"], magazine: 30, reserve: 90, reload: { kind: "mag", time: 2.4 } },
  fire: {
    kind: "hitscan",
    trigger: { press: "hold", rpm: 600 },
    damage: 34,
    damageType: "bullet",
    pellets: 1,
    range: 60,
    falloff: 0.96,
    falloffStart: 0,
    spread: { base: 0.004, moving: 0.09, perShot: 0.012, max: 0.09, recovery: 0.28 },
    recoil: [0, 0.01, 0.022, 0.034, 0.042, 0.048, 0.05, 0.046, 0.052, 0.058, 0.05, 0.044, 0.054],
    recoilJitter: 0.004,
    tracerEvery: 3,
  },
  // Bots fight with it at 22 m, open fire from 60 m, in bursts of 3–6.
  bot: { range: 22, fireRange: 60, burst: [3, 6], role: "fight" },
};

export const SCATTERGUN: ItemDef = {
  id: "scattergun",
  name: "Scattergun",
  category: "primary",
  tags: ["shotgun"],
  weight: 3.6,
  runSpeed: 4.6,
  drawTime: 0.9,
  stack: 1,
  droppable: true,
  aim: "chest",
  // A tube loaded a shell at a time; a fresh press with a shell in it cuts the reload short (sim/items/reload.ts).
  ammo: { types: ["12g"], magazine: 7, reserve: 28, reload: { kind: "shell", perShell: 0.5 } },
  fire: {
    kind: "hitscan",
    // Fires while held: the pump between rounds is its cycle.
    trigger: { press: "hold", rpm: 70 },
    damage: 9,
    damageType: "pellet",
    pellets: 12,
    range: 22,
    // Deadly close, useless far (PLAN §4): full damage to 4 m, where all twelve pellets of a still shot land on a
    // body (9 × 12 = 108, a kill), then it falls away fast (tests/sim-weapons.test.ts pins the kill ranges).
    falloff: 0.35,
    falloffStart: 4,
    spread: { base: 0.065, moving: 0.05, perShot: 0.02, max: 0.1, recovery: 0.3 },
    recoil: [0],
    recoilJitter: 0.01,
    tracerEvery: 1,
  },
  // Close in to 4 m; beyond 13 m its pellets do next to nothing (a bot draws its sidearm out there: sim/bots.ts).
  bot: { range: 4, fireRange: 13, burst: [1, 1], role: "fight" },
};

export const LONGSHOT: ItemDef = {
  id: "longshot",
  name: "Longshot",
  category: "primary",
  tags: ["sniper"],
  weight: 4.5,
  runSpeed: 4.4,
  drawTime: 1.1,
  stack: 1,
  droppable: true,
  aim: "chest",
  ammo: { types: ["338"], magazine: 5, reserve: 20, reload: { kind: "mag", time: 3.2 } },
  fire: {
    kind: "hitscan",
    // A bolt-action: a press a round, and the spread settles while the bolt is worked.
    trigger: { press: "press", rpm: 40, settles: true },
    damage: 110,
    damageType: "bullet",
    pellets: 1,
    range: 120,
    falloff: 0.99,
    falloffStart: 0,
    // Unscoped a gamble (the playtest round): its spread grows with the pointer's distance, as every sniper's does.
    spread: { base: 0.09, scoped: 0, moving: 0.16, perShot: 0.08, max: 0.2, recovery: 0.35, hip: { perMetre: 0.005, max: 0.22 } },
    recoil: [0],
    recoilJitter: 0,
    tracerEvery: 1,
  },
  alt: { kind: "zoom", levels: 2 },
  bot: { range: 45, fireRange: 90, burst: [1, 1], role: "fight" },
};

export const SIDEARM: ItemDef = {
  id: "sidearm",
  name: "Sidearm",
  category: "secondary",
  tags: ["pistol"],
  weight: 0.9,
  runSpeed: 4.9,
  drawTime: 0.4,
  stack: 1,
  droppable: true,
  aim: "chest",
  ammo: { types: ["9mm"], magazine: 12, reserve: 36, reload: { kind: "mag", time: 1.8 } },
  fire: {
    kind: "hitscan",
    trigger: { press: "press", rpm: 400 },
    damage: 26,
    damageType: "bullet",
    pellets: 1,
    range: 45,
    falloff: 0.9,
    falloffStart: 0,
    spread: { base: 0.006, moving: 0.05, perShot: 0.03, max: 0.12, recovery: 0.4 },
    recoil: [0, 0.02, 0.03, 0.035],
    recoilJitter: 0.006,
    tracerEvery: 3,
  },
  bot: { range: 14, fireRange: 30, burst: [2, 3], role: "fight" },
};

/** The knife's blade: 1.1 m past the body's edge, a 0.7 rad half-arc either side of the aim, swung level at 1.1 m. */
const BLADE = { damageType: "melee", reach: 1.1, arc: 0.7, height: 1.1 } as const;

export const KNIFE: ItemDef = {
  id: "knife",
  name: "Knife",
  category: "melee",
  tags: ["blade", "backup-melee"],
  weight: 0.3,
  runSpeed: 5.0,
  drawTime: 0.3,
  stack: 1,
  droppable: "hand",
  aim: "chest",
  // Fire slashes; Alt stabs, harder and slower.
  fire: { kind: "melee", trigger: { press: "hold", rpm: 150 }, damage: 45, ...BLADE, heavy: false },
  alt: { kind: "melee", trigger: { press: "hold", rpm: 60 }, damage: 65, ...BLADE, heavy: true },
  // It strikes from 1.25 m, centre to centre (a bot's lunge; a little short of the blade's 1.4 m to a body's edge).
  bot: { range: 0, fireRange: 60, burst: [1, 1], role: "fight", reach: 1.25 },
};

/** A grenade: pinned on Fire, thrown at the cursor on its release; `projectile` is what flies. */
const grenade = (id: ItemId, name: string, projectile: ProjectileId): ItemDef => ({
  id,
  name,
  category: "grenade",
  tags: ["grenade"],
  weight: 0.4,
  runSpeed: 4.9,
  drawTime: 0.45,
  stack: 1,
  droppable: "hand",
  aim: "floor",
  fire: { kind: "throw", projectile, pin: PIN_TIME, swing: THROW_TIME, redraw: REDRAW_TIME },
});

/**
 * What bots make of a grenade that hurts (role "grenade": sim/bot-lobs.ts): thrown at the foe it fights when it has
 * nothing else to fight with — clear of its own blast (4.5 m), within a lob's reach. It likes 11 m.
 */
export const GRENADE_HINTS: BotHints = { range: 11, fireRange: 18, burst: [1, 1], role: "grenade", minRange: 6 };

export const HE_GRENADE: ItemDef = { ...grenade("he", "HE grenade", "he"), bot: GRENADE_HINTS };
export const FLASHBANG = grenade("flash", "Flashbang", "flash");
export const SMOKE_GRENADE = grenade("smoke", "Smoke", "smoke");

/** Today's eight, in the weapon table's order. */
export const LEGACY_ITEMS: readonly ItemDef[] = [CARBINE, SCATTERGUN, LONGSHOT, SIDEARM, KNIFE, HE_GRENADE, FLASHBANG, SMOKE_GRENADE];
