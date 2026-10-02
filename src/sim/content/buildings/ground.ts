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
 * - **Team Gate**: a steel gate for a doorway in your wall, 5 s to build. Shut, it is 2.2 m of wall to everyone:
 *   no sight, no rounds, both ways. It slides open (0.35 s) for a friend within 1.4 m of it and shut half a second
 *   after the last has gone — and open, its doorway still stops whoever is not of its side, while rounds and eyes
 *   pass both ways. Rounds do nothing to it: two rockets, three grenades or a satchel blow it open. Two a player.
 *
 * - **Barbed Wire**: a coil of concertina wire a tile, laid in a line, 1.2 s each. Whoever pushes through — friend
 *   or foe — slows to a quarter of its pace and is cut as it goes: a third of a wound as it steps in and every half
 *   metre it pushes on (about a wound a tile: 1.5 a second for 10 s, up to three). Rounds and eyes pass over it.
 *   Anyone with a wrench cuts it (1.2 s); a grenade blows away what lies within some three metres. Twelve a player.
 *
 * The balance rules: each can be destroyed from any side, with what its armour says; each is built kneeling, in
 * the open, by a builder who cannot shoot — and a line staked out is nothing until somebody has knelt at every
 * tile of it.
 */
import type { BuildingDef } from "../../build/types";
import type { ResistanceProfile, StatusDef } from "../../damage/types";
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

/** What a gate's plate takes: rounds and blades nothing, a blast a little more than concrete does. */
const PLATE: ResistanceProfile = {
  id: "gate-plate",
  scale: { bullet: 0, pellet: 0, explosive: 1.2, fire: 0, melee: 0, blade: 0, laser: 0.3, gas: 0, bleed: 0, shock: 0, cold: 0 },
};

export const TEAM_GATE: BuildingDef = {
  id: "team-gate",
  name: "Team Gate",
  blurb: "A gate for your wall: it slides open for your side only. Shut, nobody sees through it.",
  geometry: { kind: "tile", length: 1, width: 1, height: 2.2, wall: "metal" },
  hp: 300,
  profile: PLATE.id,
  buildTime: 5,
  dismantle: 2,
  cap: 2,
  price: 700,
  turns: 4,
  spacing: 0,
  works: [{ kind: "gate", reach: 1.4, slide: 0.35, linger: 0.5, noise: 7 }],
  damaged: 0.6,
  wreck: { life: 60, burn: 0 },
};

/** What a coil of wire takes: rounds pass through it; a blast tears it away, a heavy blade hacks at it. */
const WIRE: ResistanceProfile = {
  id: "wire",
  scale: { bullet: 0, pellet: 0, explosive: 2, fire: 0, melee: 0.4, blade: 0.6, laser: 0.5, gas: 0, bleed: 0, shock: 0, cold: 0 },
};

/** Caught in wire: a crawl, for as long as it is in it and a moment after. */
const SNARED: StatusDef = { id: "snared", stack: "max", maxAmount: 1, hold: 0.3, decay: 0, mods: { speed: 0.25, turn: 0.8 }, keepOnDeath: false, cleansedBy: [], blockedBy: [] };

export const BARBED_WIRE: BuildingDef = {
  id: "barbed-wire",
  name: "Barbed Wire",
  blurb: "Whoever pushes through crawls and bleeds — your side too. Rounds and eyes pass over it.",
  geometry: { kind: "object", length: 1, width: 1, height: 0.9, open: true },
  hp: 60,
  profile: WIRE.id,
  buildTime: 1.2,
  dismantle: 1.2,
  cap: 12,
  price: 100,
  turns: 4,
  spacing: 0,
  works: [{ kind: "snare", slow: SNARED.id, hold: 0.3, wound: "bleeding", dose: 0.34, pitch: 0.5, avoid: 6 }],
  damaged: 0.5,
  wreck: { life: 30, burn: 0 },
  line: 8,
  cut: true,
};

/** Batch 3: walls and ground. */
export const GROUND: BuildingBatch = {
  id: "ground",
  profiles: [CONCRETE, PLATE, WIRE],
  statuses: [SNARED],
  buildings: [SANDBAGS, BLAST_WALL, TEAM_GATE, BARBED_WIRE],
};
