/**
 * Buildings, batch 3 — walls and ground (docs/plan/milestones/buildings.md): definitions only. What each does is the
 * building system's (sim/build/): the tile buildings raise tiles of their own (sim/damage/owned-tiles.ts), the
 * rest are works (`gate`, `snare`, `platform`, `pad`).
 *
 * - **Sandbag Line**: 0.95 m of cover a tile, staked out in a line by dragging (eight at once) and built tile by
 *   tile, 1.8 s each. A round at chest height passes over it, eyes see over it, a crouched body behind it is covered.
 *   Rounds chip it (a rifle's some fifty to a tile), a blast wrecks it: a rocket blows a gap three tiles wide, two
 *   grenades against it the same; one grenade takes two thirds of the tiles it lands by. Sixteen a player.
 * - **Blast Wall**: 2.2 m of reinforced concrete a tile, 6 s each: it stops rounds, sight and light. Rounds do
 *   nothing to it; explosives break it tile by tile — two rockets, four grenades, one satchel (and the tiles either
 *   side of it). Eight a player.
 *
 * The balance rules: each can be destroyed from any side, with what its armour says; each is built kneeling, in
 * the open, by a builder who cannot shoot — and a line staked out is nothing until somebody has knelt at every
 * tile of it.
 */
import type { BuildingDef } from "../../build/types";
import type { ResistanceProfile } from "../../damage/types";
import type { BuildingBatch } from "./index";

/** What poured concrete takes: rounds, blades and fire nothing; a blast all of it. */
const CONCRETE: ResistanceProfile = {
  id: "concrete",
  scale: { bullet: 0, pellet: 0, explosive: 1, fire: 0, melee: 0, blade: 0, laser: 0.15, gas: 0, bleed: 0, shock: 0, cold: 0 },
};

export const SANDBAGS: BuildingDef = {
  id: "sandbags",
  name: "Sandbag Line",
  blurb: "Low cover, laid in a line: shoot over it, crouch behind it. Drag to stake it out.",
  geometry: { kind: "tile", length: 1, width: 1, height: 0.95, wall: "sandbag" },
  hp: 210,
  profile: "structure",
  buildTime: 1.8,
  dismantle: 0.8,
  cap: 16,
  price: 150,
  turns: 4,
  spacing: 0,
  works: [],
  damaged: 0.6,
  wreck: { life: 45, burn: 0 },
  line: 8,
};

export const BLAST_WALL: BuildingDef = {
  id: "blast-wall",
  name: "Blast Wall",
  blurb: "A wall of concrete: it stops rounds, sight and light. Only explosives break it.",
  geometry: { kind: "tile", length: 1, width: 1, height: 2.2, wall: "concrete" },
  hp: 280,
  profile: CONCRETE.id,
  buildTime: 6,
  dismantle: 2,
  cap: 8,
  price: 500,
  turns: 4,
  spacing: 0,
  works: [],
  damaged: 0.6,
  wreck: { life: 60, burn: 0 },
  line: 6,
};

/** Batch 3: walls and ground. */
export const GROUND: BuildingBatch = {
  id: "ground",
  profiles: [CONCRETE],
  buildings: [SANDBAGS, BLAST_WALL],
};
