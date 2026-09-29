/**
 * Emplacements (docs/ROADMAP.md Phase 7; docs/tracks/emplacements.md): what the map's `mg` and `mortar` placements
 * stand for — each a definition of seats and mounts (sim/seats/types.ts) — and the mounted weapons they carry, which
 * are ordinary items (tagged "mounted": nobody carries one, the give picker leaves them out), with their rounds.
 * APPEND ONLY.
 *
 * The M2 nest: a Browning M2 (.50 BMG) on its tripod behind a sandbag ring, ±60° either side of where the nest faces,
 * traversing at 1.6 rad/s. A body round kills in two, a centre hit in one; through kevlar nearly all of it. 550 rounds a
 * minute from a 150-round belt, a 7 s box change; it walks off the aim as it fires (a learnable wander) and overheats
 * after ~7.5 s of continuous fire (70 rounds), then takes ~4 s to cool enough to fire again — bursts keep it cool.
 */
import type { AmmoDef, ItemDef } from "../items/types";
import { punchDeg } from "../punch";
import type { EmplacementDef } from "../seats/types";
import { sway } from "./arsenal/rifles";

const DEG = Math.PI / 180;

export const EMPLACEMENT_AMMO: readonly AmmoDef[] = [
  // A .50's round beats light hull armour; it knocks a soldier's aim hardest of any small arm.
  { id: "50bmg", name: ".50 BMG", penetration: 0.7, punch: punchDeg(0.09) },
];

/** The M2 on its tripod: mounted only (a nest's), never carried. */
export const M2: ItemDef = {
  id: "m2",
  name: "M2 .50",
  category: "heavy",
  tags: ["mounted", "hmg", "automatic"],
  weight: 38,
  runSpeed: 1,
  drawTime: 0.4,
  stack: 1,
  droppable: false,
  aim: "chest",
  ammo: {
    types: ["50bmg"],
    magazine: 150,
    reserve: 300,
    // Cover up, the old belt out, the new box on and the belt laid in, cover down and charged twice.
    reload: { kind: "mag", time: 7, stages: [["start", 0.14], ["magOut", 0.3], ["magIn", 0.34], ["bolt", 0.22]] },
  },
  fire: {
    kind: "hitscan",
    trigger: { press: "hold", rpm: 550 },
    damage: 85,
    damageType: "bullet",
    pellets: 1,
    range: 180,
    falloff: 0.99,
    falloffStart: 20,
    armourPierce: 0.9,
    // Steady on its tripod (a mount never moves), a cone that opens as a burst goes on.
    spread: { base: 0.008, moving: 0, perShot: 0.0022, max: 0.03, recovery: 0.1 },
    // It walks off the aim as a burst goes on: a slow wander either side, the same every burst, a little noise on it.
    recoil: sway(40, [
      [0, 0],
      [4, 0.006],
      [10, -0.005],
      [17, 0.009],
      [25, -0.004],
      [32, 0.008],
      [39, -0.002],
    ]),
    recoilJitter: 0.0025,
    tracerEvery: 4,
  },
  heat: { perShot: 0.0143, coolPerSecond: 0.15, lockAt: 1, unlockAt: 0.42 },
};

/** The mounted weapons, in the registry's order. */
export const EMPLACEMENT_ITEMS: readonly ItemDef[] = [M2];

/** A sandbagged MG nest: the M2's pivot over the front of the nest, its gunner behind the spade grips. */
export const MG_NEST: EmplacementDef = {
  id: "mg-nest",
  name: "M2 nest",
  placement: "mg",
  mounts: [{ item: M2.id, at: { x: 0.3, y: 0, z: 1.12 }, arc: 60 * DEG, turn: 1.6, reach: 1.4 }],
  seats: [{ name: "gunner", at: { x: -0.85, y: 0, z: 0 }, control: "aim", mounts: [0], stance: "stand" }],
  reach: 1.8,
  // The tripod's legs and the gun's body round the pivot.
  footprint: { x: 0.3, y: 0, r: 0.32 },
};

/** Every emplacement, in the registry's order. */
export const EMPLACEMENT_DEFS: readonly EmplacementDef[] = [MG_NEST];
