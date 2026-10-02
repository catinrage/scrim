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
 * - **Watchtower**: a timber tower, 2 × 2 m, 9 s to build: a deck 1.2 m up behind a plank parapet (2.1 m), its ladder
 *   at the back. E held 0.8 s at the ladder climbs it — anyone's E: a ladder is a ladder — and up there your eyes are
 *   at 2.8 m and your muzzle at 2.4: over a 2.2 m wall you see whoever stands at least as far behind it as it is
 *   from you, and shoot whoever stands five times as far. The rule works both ways: they see you, and their rounds
 *   come back along the same lines. Crouched on the deck you are behind the parapet for whoever is close below.
 *   Two stand on it. Rounds chip it; two rockets or three grenades bring it down, and whoever stood on it with it.
 *   One a player.
 *
 * - **Teleporter Pads**: an entrance and an exit, a pad a tile each (4 s to build), one pair a player. Stand
 *   on the entrance for a second and you are on the exit — whoever you are: an enemy who finds the entrance uses
 *   it too. One at a time, and the pad rests 1.5 s after each. No room on the exit, no jump. Rounds pass over
 *   them; a grenade on one wrecks it.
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

export const WATCHTOWER: BuildingDef = {
  id: "watchtower",
  name: "Watchtower",
  blurb: "Climb it and see — and shoot — over walls. Whoever is behind them sees you too.",
  geometry: { kind: "object", length: 2, width: 2, height: 2.1 },
  hp: 400,
  profile: "structure",
  buildTime: 9,
  dismantle: 3,
  cap: 1,
  price: 1500,
  turns: 4,
  spacing: 0.8,
  ground: { sky: true },
  works: [{ kind: "platform", z: 1.2, climb: 0.8, down: 0.45, ladder: 1, room: 2, margin: 0.35, reach: 24 }],
  damaged: 0.5,
  wreck: { life: 75, burn: 7 },
};

const PAD = { geometry: { kind: "object", length: 1, width: 1, height: 0.14, open: true }, hp: 110, profile: "structure", buildTime: 4, dismantle: 1.5, cap: 1, price: 900, turns: 4, spacing: 0.4, damaged: 0.5, wreck: { life: 45, burn: 3 } } as const;

export const PAD_ENTRANCE: BuildingDef = {
  ...PAD,
  id: "pad-entrance",
  name: "Teleporter Entrance",
  blurb: "Stand on it for a second and you are on your exit pad. So is an enemy who finds it.",
  works: [{ kind: "pad", role: "in", radius: 0.45, dwell: 1, rest: 1.5, nudge: 0.7 }],
};

export const PAD_EXIT: BuildingDef = {
  ...PAD,
  id: "pad-exit",
  name: "Teleporter Exit",
  blurb: "Where your entrance pad sends whoever stands on it. It needs room to arrive.",
  works: [{ kind: "pad", role: "out", radius: 0.45, dwell: 1, rest: 1.5, nudge: 0.7 }],
};

/** Batch 3: walls and ground. */
export const GROUND: BuildingBatch = {
  id: "ground",
  profiles: [CONCRETE, PLATE, WIRE],
  statuses: [SNARED],
  buildings: [SANDBAGS, BLAST_WALL, TEAM_GATE, BARBED_WIRE, WATCHTOWER, PAD_ENTRANCE, PAD_EXIT],
};
