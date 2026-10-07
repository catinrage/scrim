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
 * - **Flame Sentry**: a flamethrower's nozzle on the Sentry's mount, for a doorway: 100° wide, it sees 6 m and pours
 *   the flamethrower's stream on what comes that near — 3 a pulse, sixteen pulses a second, and the burn on top —,
 *   leaving patches of burning fuel where it comes down. A tank of 240 units: 15 s of fire, restocked as a belt is.
 *   Rain takes up to 40 % of its reach (none under a roof) and puts its patches out sooner; smoke blinds it and
 *   smothers its fires. Wrecked whole, its tank bursts. One a player. *Counter:* stand off, smoke, rain, its tank.
 * - **Spotter Mortar** (sentry-mortar.ts beside this file): a tube that shells what its team's radar shows.
 * - **Interceptor** (sentry-sky.ts): a fast gun that shoots what flies out of the air.
 * - **Tesla Coil** (sentry-coil.ts): a bolt for whoever comes near, and the arcs that chain on from it.
 *
 * APPEND ONLY: a new sentry at the end of each list.
 */
import type { BuildingDef } from "../../build/types";
import type { ItemDef } from "../../items/types";
import type { BlastPayload } from "../../projectiles/types";
import type { BuildingBatch } from "./index";
import { DEG, TURRET, WRECK } from "./sentry-armour";
import { COIL_BOLT, COIL_CHARGE, TESLA_COIL } from "./sentry-coil";
import { SPOTTER_AMMO, SPOTTER_MORTAR, SPOTTER_SHELL, SPOTTER_TUBE } from "./sentry-mortar";
import { FLAK_AMMO, INTERCEPTOR, INTERCEPTOR_GUN } from "./sentry-sky";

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
        // (Its soft edge, core/light-cone.ts, lights a body out to about 15°, as its old hard one did.)
        { id: "spot", name: "Spotlight", time: 3, spot: { radius: 24, inner: 9 * DEG, outer: 18 * DEG, color: [1, 0.95, 0.84], power: 1.3 } },
      ],
    },
  ],
  damaged: 0.5,
  wreck: WRECK,
};

// ------------------------------------------------------------------ the Flame Sentry

/**
 * The Flame Sentry's nozzle: mounted only. The flamethrower's stream (sim/items/stream.ts), shorter and fanned
 * wider (25° across: it fills a doorway): sixteen pulses a second, 1.6 to 6.5 m out, bowed up a third of a metre;
 * 3 a pulse and the burning dose on whoever it reaches, a patch of burning fuel where a ray that went by its target
 * comes down. A tank of 240 units, a unit a pulse.
 */
export const FLAME_NOZZLE: ItemDef = {
  id: "flame-nozzle",
  name: "Flame sentry",
  category: "heavy",
  tags: ["mounted", "sentry", "flamethrower"],
  weight: 28,
  runSpeed: 1,
  drawTime: 0.3,
  stack: 1,
  droppable: false,
  aim: "floor",
  ammo: { types: ["napalm"], magazine: 240, reserve: 0, reload: { kind: "none" } },
  fire: {
    kind: "stream",
    trigger: { press: "hold", rpm: 960 },
    range: 6.5,
    // A wide fan: its middle rays are on its target, its outer ones go by it and light the floor either side.
    cone: 0.22,
    rays: 7,
    damage: 3,
    pulse: 1 / 16,
    status: "burning",
    patch: "fire-patch",
    usePerSecond: 16,
    dose: 3,
    hold: 1.5,
    arc: 0.35,
    near: 1.6,
    width: [0.06, 0.32],
  },
};

/** Its tank bursting as it is wrecked: a ball of burning fuel — less than a grenade at its heart, enough to clear the doorway. */
const TANK_BURST = {
  kind: "blast",
  damage: 70,
  radius: 3.4,
  lift: 0.5,
  bodyZ: 1.0,
  penetration: 0.3,
  push: true,
  carve: true,
  tiles: 0,
  bang: { near: 2.5, far: 14, throughWall: 0.5, min: 0.05, z: 1 },
} as const satisfies BlastPayload;

export const FLAME_SENTRY: BuildingDef = {
  id: "flame-sentry",
  name: "Flame Sentry",
  blurb: "A flamethrower for a doorway: it burns what comes within 6 m. Rain weakens it.",
  geometry: { kind: "object", length: 0.9, width: 0.9, height: 1.2 },
  hp: 240,
  profile: TURRET.id,
  buildTime: 7,
  dismantle: 2,
  cap: 1,
  price: 2200,
  turns: 16,
  spacing: 0.8,
  power: { needs: true },
  works: [
    {
      kind: "sentry",
      // (Its pivot is the pedestal's, a little ahead of the sled's middle: its bottles stand behind it.)
      mount: { item: FLAME_NOZZLE.id, at: { x: 0.06, y: 0, z: 0.95 }, arc: 50 * DEG, turn: 2.6, reach: 0.64 },
      sense: { kind: "eye", range: 6, z: 1.1 },
      react: 0.35,
      linger: 1,
      laid: 0.09,
      scan: { share: 0.6, period: 5 },
      rain: 0.4,
    },
  ],
  damaged: 0.5,
  wreck: { life: 75, burn: 16 },
  explosion: TANK_BURST,
};

/** Batch 2: the sentries' guns and what they fire, their armour, and the sentries. */
export const SENTRIES: BuildingBatch = {
  id: "sentries",
  items: [SENTRY_GUN, FLAME_NOZZLE, SPOTTER_TUBE, INTERCEPTOR_GUN, COIL_BOLT],
  ammo: [SPOTTER_AMMO, FLAK_AMMO, COIL_CHARGE],
  projectiles: [SPOTTER_SHELL],
  profiles: [TURRET],
  buildings: [SENTRY_TURRET, FLAME_SENTRY, SPOTTER_MORTAR, INTERCEPTOR, TESLA_COIL],
};
