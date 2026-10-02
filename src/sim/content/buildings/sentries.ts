/**
 * Buildings, batch 2 (docs/plan/milestones/buildings.md): guns that think for themselves — definitions only. Each is
 * a `sentry` work (sim/build/sentry-types.ts): a mounted item on a pivot, and a brain in place of a seated gunner.
 * Every one needs power (the plan's Generator switches it off) and has its counter.
 *
 * - **Sentry Turret**: a belt-fed gun on a tripod, 1.35 m to the top of its head — a round at chest height strikes
 *   it, and its own leave over sandbags. It covers 120°, set as it is placed (sixteen steps a turn), and sees 18 m by
 *   the soldiers' rules: smoke and the dark blind it, and it sees nothing outside its arc. It turns at 2.2 rad/s,
 *   takes 0.55 s to react to a target, then fires bursts of four (660 a minute, a burst every 0.6 s) of 14 each from
 *   a belt of 160 that nobody reloads: a Supply Depot or an ammo box restocks it. It holds 2.5 s on where it lost a
 *   target, then goes back to sweeping its sector. Three modules a wrench fits, in order: a twin gun (bursts of
 *   eight, twice as fast through the belt), a thermal optic (smoke hides nothing from it), a spotlight (a 24 m beam
 *   along its gun: by night whoever is in it is lit, for both sides). 200 hit points under lighter armour than a
 *   mast's: twenty rifle rounds bring it down. Two a player. *Counter:* smoke, the dark, its blind side, its belt,
 *   or its end.
 *
 * APPEND ONLY: a new sentry at the end of each list.
 */
import type { BuildingDef } from "../../build/types";
import type { ResistanceProfile } from "../../damage/types";
import type { ItemDef } from "../../items/types";
import type { BuildingBatch } from "./index";

const DEG = Math.PI / 180;

/**
 * What a gun on a tripod takes: thinner than a mast's steel — a rifle round takes a third of itself off it, a
 * blast wrecks it; gas, blood, a current and the cold do nothing.
 */
const TURRET: ResistanceProfile = {
  id: "turret",
  scale: { bullet: 0.34, pellet: 0.3, explosive: 1.5, fire: 0.3, melee: 0.5, blade: 0.4, laser: 0.6, gas: 0, bleed: 0, shock: 0, cold: 0 },
};

/** A sentry's wreck: it lies a while, and burns briefly (its rounds cook off in the look, not in the sim). */
const WRECK = { life: 75, burn: 7 } as const;

// ------------------------------------------------------------------ the Sentry Turret

/**
 * The Sentry Turret's gun: mounted only. A burst of four at 660 a minute a press, a press every 0.6 s; 14 a round,
 * full to 10 m; a cone that opens through the burst and settles between. A belt of 160, never reloaded. Its second
 * mode is the twin gun's: both barrels, eight rounds in the same burst.
 */
export const SENTRY_GUN: ItemDef = {
  id: "sentry-gun",
  name: "Sentry gun",
  category: "heavy",
  tags: ["mounted", "sentry", "automatic"],
  weight: 24,
  runSpeed: 1,
  drawTime: 0.3,
  stack: 1,
  droppable: false,
  aim: "chest",
  ammo: { types: ["556"], magazine: 160, reserve: 0, reload: { kind: "none" } },
  fire: {
    kind: "hitscan",
    trigger: { press: "burst", rpm: 100, burst: { count: 4, rpm: 660 } },
    damage: 14,
    damageType: "bullet",
    pellets: 1,
    range: 30,
    falloff: 0.93,
    falloffStart: 10,
    spread: { base: 0.012, moving: 0, perShot: 0.005, max: 0.034, recovery: 0.16 },
    recoil: [0, 0.004, -0.003, 0.005, -0.004, 0.003, -0.005, 0.004],
    recoilJitter: 0.003,
    tracerEvery: 2,
  },
  modes: [
    { id: "single", tags: [], label: "One gun" },
    { id: "twin", tags: [], label: "Twin gun", fire: { trigger: { press: "burst", rpm: 100, burst: { count: 8, rpm: 1320 } } } },
  ],
};

export const SENTRY_TURRET: BuildingDef = {
  id: "sentry-turret",
  name: "Sentry Turret",
  blurb: "Covers 120° and fires bursts at what it sees. Smoke and the dark blind it.",
  geometry: { kind: "object", length: 0.9, width: 0.9, height: 1.35 },
  hp: 200,
  profile: TURRET.id,
  buildTime: 6,
  dismantle: 2,
  cap: 2,
  price: 1800,
  turns: 16,
  spacing: 0.8,
  power: { needs: true },
  works: [
    {
      kind: "sentry",
      mount: { item: SENTRY_GUN.id, at: { x: 0, y: 0, z: 1.12 }, arc: 60 * DEG, turn: 2.2, reach: 0.62 },
      sense: { kind: "eye", range: 18, z: 1.2 },
      react: 0.55,
      linger: 2.5,
      laid: 0.03,
      scan: { share: 0.72, period: 7 },
      modules: [
        { id: "twin", name: "Twin gun", time: 4, mode: 1 },
        { id: "thermal", name: "Thermal optic", time: 3, thermal: true },
        { id: "spot", name: "Spotlight", time: 3, spot: { radius: 24, inner: 9 * DEG, outer: 15 * DEG, color: [1, 0.95, 0.84], power: 1.3 } },
      ],
    },
  ],
  damaged: 0.5,
  wreck: WRECK,
};

/** Batch 2: the sentries' guns, their armour, and the sentries. */
export const SENTRIES: BuildingBatch = {
  id: "sentries",
  items: [SENTRY_GUN],
  profiles: [TURRET],
  buildings: [SENTRY_TURRET],
};
