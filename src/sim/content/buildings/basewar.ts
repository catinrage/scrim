/**
 * Buildings, base war's batch (sim/basewar/; the design: the base-war doc's "Buildings and branches"): the HQ and
 * the spawners — definitions only. A commander puts them up with an order (sim/basewar/orders.ts), not a kit: they
 * rise by themselves over their `buildTime`, paid for from the orderer's wallet (`price`).
 *
 * - **HQ**: a 6 × 6 m command post, 4.5 m tall, one a side, put on the map's `hq` spot as a match begins. Its shield
 *   (WORKS "shield") turns every blow while it is up: it drops only once its side holds no forward pad and has lost
 *   some of its buildings. Wrecked, its side has lost.
 * - **Spawners** (WORKS "spawner"): every few seconds a squad of their unit marches out of their front, down their
 *   lane. Tier 1 of each line is here; a tier up is one of two branches (`branches`), bought on the building itself.
 *   The Barracks' tier 2 is here too (Assault squad or Marksmen); the other lines' come with their units.
 * - The Airfield needs the HQ's second age.
 *
 * All of one line share one box, so an upgrade changes the building in place.
 */
import type { BuildingDef } from "../../build/types";
import type { BuildingBatch } from "./index";

/** A spawner's box: 3.6 m deep (its front is where squads come out), 2.8 m across, 2.6 m tall. */
const SPAWNER_BOX = { kind: "object", length: 3.6, width: 2.8, height: 2.6 } as const;
/** The Motor Pool and the Airfield are wider: a vehicle bay, a pad. */
const BAY_BOX = { kind: "object", length: 4.4, width: 3.6, height: 2.4 } as const;

/** What every spawner shares: steel and block, a slow build, no limit to how many, a long-lying wreck. */
const SPAWNER = {
  orders: true,
  profile: "structure",
  dismantle: 3,
  cap: 0,
  turns: 4,
  spacing: 1,
  damaged: 0.5,
  wreck: { life: 240, burn: 20 },
} as const;

export const BASEWAR_HQ: BuildingDef = {
  id: "basewar-hq",
  name: "HQ",
  blurb: "Your command post: shielded until your pads and some buildings fall. Lose it, you lose.",
  geometry: { kind: "object", length: 6, width: 6, height: 4.5 },
  hp: 6000,
  profile: "structure",
  buildTime: 1,
  dismantle: 999,
  cap: 1,
  price: 0,
  turns: 4,
  spacing: 2,
  works: [{ kind: "shield" }],
  damaged: 0.4,
  wreck: { life: 600, burn: 60 },
  orders: true,
};

export const BARRACKS: BuildingDef = {
  ...SPAWNER,
  id: "barracks",
  name: "Barracks",
  blurb: "Sends a squad of riflemen down its lane every 12 s.",
  geometry: SPAWNER_BOX,
  hp: 900,
  buildTime: 8,
  price: 250,
  works: [{ kind: "spawner", unit: "rifleman", every: 12, tier: 1, branches: ["barracks-assault", "barracks-marksmen"] }],
};

export const ROCKET_RANGE: BuildingDef = {
  ...SPAWNER,
  id: "rocket-range",
  name: "Rocket Range",
  blurb: "Sends rocket troops every 16 s: hard on vehicles and buildings.",
  geometry: SPAWNER_BOX,
  hp: 850,
  buildTime: 10,
  price: 320,
  works: [{ kind: "spawner", unit: "rocket-trooper", every: 16, tier: 1 }],
};

export const SNIPER_LODGE: BuildingDef = {
  ...SPAWNER,
  id: "sniper-lodge",
  name: "Sniper Lodge",
  blurb: "Sends snipers every 18 s: long reach, few of them.",
  geometry: SPAWNER_BOX,
  hp: 800,
  buildTime: 10,
  price: 300,
  works: [{ kind: "spawner", unit: "sniper", every: 18, tier: 1 }],
};

export const FIELD_HOSPITAL: BuildingDef = {
  ...SPAWNER,
  id: "field-hospital",
  name: "Field Hospital",
  blurb: "Sends medics every 18 s: they heal the squads round them.",
  geometry: SPAWNER_BOX,
  hp: 800,
  buildTime: 9,
  price: 280,
  works: [{ kind: "spawner", unit: "medic", every: 18, tier: 1 }],
};

export const MOTOR_POOL: BuildingDef = {
  ...SPAWNER,
  id: "motor-pool",
  name: "Motor Pool",
  blurb: "Sends a pickup with a gunner every 24 s.",
  geometry: BAY_BOX,
  hp: 1100,
  buildTime: 14,
  price: 450,
  works: [{ kind: "spawner", unit: "pickup-gunner", every: 24, tier: 1 }],
};

export const AIRFIELD: BuildingDef = {
  ...SPAWNER,
  id: "airfield",
  name: "Airfield",
  blurb: "Sends a recon drone every 20 s to mark targets. Needs the HQ's second age.",
  geometry: BAY_BOX,
  hp: 900,
  buildTime: 14,
  price: 500,
  works: [{ kind: "spawner", unit: "recon-drone", every: 20, tier: 1, age: 2 }],
};

export const BARRACKS_ASSAULT: BuildingDef = {
  ...BARRACKS,
  id: "barracks-assault",
  name: "Barracks: Assault",
  blurb: "Sends an assault squad (SMGs, grenades) every 12 s.",
  hp: 1100,
  price: 400,
  works: [{ kind: "spawner", unit: "assault", every: 12, tier: 2 }],
};

export const BARRACKS_MARKSMEN: BuildingDef = {
  ...BARRACKS,
  id: "barracks-marksmen",
  name: "Barracks: Marksmen",
  blurb: "Sends marksmen every 14 s: they pick off what riflemen cannot reach.",
  hp: 1100,
  price: 400,
  works: [{ kind: "spawner", unit: "marksman", every: 14, tier: 2 }],
};

/** Base war's batch: the HQ and the spawners. */
export const BASEWAR: BuildingBatch = {
  id: "basewar",
  buildings: [BASEWAR_HQ, BARRACKS, ROCKET_RANGE, SNIPER_LODGE, FIELD_HOSPITAL, MOTOR_POOL, AIRFIELD, BARRACKS_ASSAULT, BARRACKS_MARKSMEN],
};
