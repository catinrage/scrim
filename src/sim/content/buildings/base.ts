/**
 * Buildings, batch 1 (docs/plan/milestones/buildings.md): the builder's kit that puts every building up, how
 * structures resist blows, and the first three — definitions only.
 *
 * - **Builder's kit**: a wrench and a roll of plans, carried with the deployables (key 6). Fire puts the plan in hand
 *   up where it is held — a site — and, held, builds it; held on a site or a damaged building of its side it builds
 *   or mends. E held with the kit in hand takes a building of its side down. It is never used up.
 * - **Floodlight Tower**: a 3.6 m mast, its lamp aimed where the builder turned the plan (sixteen steps a turn). A
 *   26 m cone, 48° across, warming up over 2.4 s: by night anyone in it is lit, for both sides. Its head is glass:
 *   three rifle rounds put the lamp out, and the mast stands dark until a wrench mends it. Two a player.
 * - **Supply Depot**: crates under a tarp, 1.9 × 0.95 m and 1.3 m high — a round at chest height strikes it, eyes
 *   see over it: cover to crouch behind. Every 10 s the friends within 4.5 m who are short of rounds or grenades
 *   are topped up, and so are the guns of a nest or a pit in reach. Wrecked, what it held cooks off. One a player.
 * - **Med Tent**: a canvas tent, 4 × 3 m, open at the sides. Friends inside mend at 5 hit points a second and stop
 *   bleeding; its roof covers its twelve tiles while it stands. Canvas stops no round and no round hurts it: what
 *   brings it down is a blast. One a player.
 *
 * How long each takes: 5, 7 and 8 s of one builder's work; every helper adds three quarters of that again.
 */
import type { BlastPayload } from "../../projectiles/types";
import type { ResistanceProfile } from "../../damage/types";
import type { ItemDef } from "../../items/types";
import type { BuildingDef } from "../../build/types";
import type { BuildingBatch } from "./index";

const DEG = Math.PI / 180;

/** What steel, timber and sandbags take: a round chips them, a blast wrecks them; gas, blood and a current do nothing. */
const STRUCTURE: ResistanceProfile = {
  id: "structure",
  scale: { bullet: 0.12, pellet: 0.1, explosive: 1.6, fire: 0.25, melee: 0.3, blade: 0.3, laser: 0.4, gas: 0, bleed: 0, shock: 0, cold: 0 },
};

/** What canvas on poles takes: rounds leave holes, a blast tears it down and fire eats it. */
const CANVAS: ResistanceProfile = {
  id: "canvas",
  scale: { bullet: 0.1, pellet: 0.1, explosive: 2.2, fire: 2, melee: 1, blade: 1.5, laser: 0.6, gas: 0, bleed: 0, shock: 0, cold: 0 },
};

/** The kit: a wrench in the hand, the plans rolled under the arm. */
export const BUILDER_KIT: ItemDef = {
  id: "builder-kit",
  name: "Builder's kit",
  category: "deployable",
  tags: ["builder", "wrench"],
  weight: 2.4,
  runSpeed: 4.7,
  drawTime: 0.45,
  stack: 1,
  droppable: "hand",
  aim: "floor",
  fire: { kind: "build", hold: 1 },
};

export const FLOODLIGHT: BuildingDef = {
  id: "floodlight",
  name: "Floodlight Tower",
  blurb: "A lamp you aim. By night it lights everyone in its beam.",
  geometry: { kind: "object", length: 0.7, width: 0.7, height: 3.6 },
  hp: 220,
  profile: STRUCTURE.id,
  buildTime: 5,
  dismantle: 2,
  cap: 2,
  price: 800,
  turns: 16,
  spacing: 0.8,
  ground: { sky: true },
  // Pitched down onto the ground it covers; its soft edge (core/light-cone.ts) lights a body out to about 24°, as its old hard one did.
  works: [{ kind: "light", radius: 26, inner: 15 * DEG, outer: 29 * DEG, z: 3.3, warm: 2.4, cool: 0.45, head: { z0: 2.9, hp: 12 }, color: [1, 0.92, 0.78], power: 1.5, pitch: 0.2 }],
  damaged: 0.5,
  wreck: { life: 75, burn: 5 },
};

/** A depot's ammunition cooking off: a short, sharp blast — less than a grenade's at its heart, enough to clear the corner. */
const COOK_OFF = {
  kind: "blast",
  damage: 80,
  radius: 4,
  lift: 0.4,
  bodyZ: 1.0,
  penetration: 0.4,
  push: true,
  carve: true,
  tiles: 0,
  bang: { near: 3, far: 18, throughWall: 0.5, min: 0.05, z: 1 },
} as const satisfies BlastPayload;

export const SUPPLY_DEPOT: BuildingDef = {
  id: "supply-depot",
  name: "Supply Depot",
  blurb: "Every 10 s it tops up rounds and grenades nearby, and restocks nests.",
  geometry: { kind: "object", length: 1.9, width: 0.95, height: 1.3 },
  hp: 320,
  profile: STRUCTURE.id,
  buildTime: 7,
  dismantle: 2.5,
  cap: 1,
  price: 1200,
  turns: 4,
  spacing: 0.8,
  works: [{ kind: "supply", every: 10, reach: 4.5, need: 0.001, stocks: ["rounds", "grenades", "mounts"] }],
  damaged: 0.5,
  wreck: { life: 75, burn: 22 },
  explosion: COOK_OFF,
};

export const MED_TENT: BuildingDef = {
  id: "med-tent",
  name: "Med Tent",
  blurb: "Friends inside mend at 5 hp a second and stop bleeding. Its roof hides them from the sky.",
  geometry: { kind: "object", length: 4, width: 3, height: 2.4, open: true, roof: true },
  hp: 240,
  profile: CANVAS.id,
  buildTime: 8,
  dismantle: 2.5,
  cap: 1,
  price: 1500,
  turns: 4,
  spacing: 0.8,
  ground: { sky: true },
  works: [{ kind: "shelter", heal: 5, cleanse: ["bandage"] }],
  damaged: 0.5,
  wreck: { life: 75, burn: 9 },
};

/** Batch 1: the system's own content, and the first three buildings. */
export const BASE: BuildingBatch = {
  id: "base",
  items: [BUILDER_KIT],
  profiles: [STRUCTURE, CANVAS],
  buildings: [FLOODLIGHT, SUPPLY_DEPOT, MED_TENT],
};
