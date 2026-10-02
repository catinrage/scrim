/**
 * Arcana, batch 3 — nature and death (docs/plan/milestones/arcana.md): the Starfall Scroll, the Bloodthirst Blade,
 * the Mirror Ward, the Bonecaller and the Thornseed — definitions only; every number is here. What they do is the
 * frameworks':
 *
 * - **Starfall Scroll** (consumable, key 7): Fire held 0.8 s reads it — on a point its reader sees, within 45 m —
 *   and a meteor is in the sky over that point (a `call`: sim/items/call.ts): 60 m up and 16 m back along the aim,
 *   coming straight down the slant, there in 2.5 s; its whistle builds all the way (`incoming`). It strikes what is
 *   in its way as a mortar shell does — a roof over the point takes it, and spares those under it (sim/roofs.ts) —
 *   and goes off: a blast of 240 at the heart, nothing from 9 m, that beats most armour, takes its share off the
 *   walls it reaches and deafens far off; and it leaves seven patches of fire round where it struck (`leaves`:
 *   sim/projectiles/blast-leaves.ts), each 1.2 m wide and burning 9 s. The scroll is used up; a blow breaks the
 *   reading.
 * - **Bloodthirst Blade** (melee, key 3): a slash every 0.55 s — 50, 1.25 m past the body's edge, and the wound
 *   bleeds —, or with Alt a thrust: 80, narrower, one every 1.1 s. Every blow gives its wielder back half of the
 *   health it took (a melee blow's `leech`: sim/melee/leech.ts — what the damage path let through, no more than
 *   the body had, through the heal path: never over full).
 *
 * APPEND-ONLY, like every content list.
 */
import type { AreaDef } from "../../areas/types";
import type { ItemDef } from "../../items/types";
import type { BlastPayload, ProjectileDef } from "../../projectiles/types";
import type { ArcanaBatch } from "./index";

/** The tag every Arcana item carries (content/arcana/index.ts ARCANA_TAG: the index imports this file, so it is written out). */
const ARCANA = "arcana";

// ------------------------------------------------------------------ the Starfall Scroll

/** s from the call until the meteor strikes the ground it was called on: how long its shadow grows and its whistle builds. */
export const STARFALL_FALL = 2.5;

/**
 * The fire a meteor leaves: a patch 1.2 m wide burning 9 s, dying down over its last 2.5 — `burning` at 3 (24 a
 * second) to whoever stands in it; smoke and frost put it out, rain soon; at most three meteors' worth at once.
 */
export const STARFALL_FIRE = {
  id: "starfall-fire",
  radius: 1.2,
  duration: 9,
  swell: 0.3,
  fade: 2.5,
  pool: true,
  apply: { status: "burning", dose: 3, hold: 0.5, every: 0.25, z0: 0, z1: 1.1, who: "all" },
  smotheredBy: [
    { area: "smoke", rate: 5 },
    { area: "frost", rate: 7 },
  ],
  damp: { life: 1.8, strength: 0.65 },
  max: 21,
  light: 3.5,
  heat: 1.35,
} as const satisfies AreaDef;

/**
 * A meteor's strike: 240 at the heart, nothing from 9 m (a mortar's HE: 160 to 7.5 m), its centre 0.4 m up, reaching
 * for the torso; it beats most armour, shoves loose things, clears smoke, and takes all of that off the wall tiles
 * it reaches. Its bang deafens whole within 7 m, fading out by 40 m. Round its crater it leaves seven fires, the
 * outermost 4.2 m off.
 */
export const STARFALL_BLAST = {
  kind: "blast",
  damage: 240,
  radius: 9,
  lift: 0.4,
  bodyZ: 1.0,
  penetration: 0.8,
  push: true,
  carve: true,
  tiles: 1,
  bang: { near: 7, far: 40, throughWall: 0.5, min: 0.05, z: 1 },
  leaves: { area: STARFALL_FIRE.id, count: 7, reach: 4.2 },
} as const satisfies BlastPayload;

/**
 * The meteor: a rock coming straight down its slant (no gravity, no drag: the call gives it its speed), armed from
 * the first, going off on whatever it strikes — the ground, a roof, a wall's top, a body in its way —, announced the
 * whole way down (`incoming`: longer than its fall). It meets a body within 30 cm of its line: no wider, or it
 * would reach whoever stands under a roof through the roof (a body's top and that much more stays under 2.2 m).
 */
export const STARFALL_METEOR: ProjectileDef = {
  id: "starfall-meteor",
  motion: "ballistic",
  radius: 0.3,
  gravity: 0,
  drag: 0,
  fuse: -1,
  trigger: "impact",
  hitsBodies: true,
  tumble: 3,
  payload: STARFALL_BLAST,
  incoming: STARFALL_FALL + 1,
};

export const STARFALL_SCROLL: ItemDef = {
  id: "starfall-scroll",
  name: "Starfall Scroll",
  category: "consumable",
  tags: ["scroll", ARCANA],
  weight: 0.2,
  runSpeed: 5.0,
  drawTime: 0.4,
  stack: 1,
  droppable: false,
  aim: "floor",
  // Read over 0.8 s (a blow breaks it): the meteor from 60 m up and 16 m back, there 2.5 s later.
  fire: { kind: "call", projectile: STARFALL_METEOR.id, time: 0.8, range: 45, fall: STARFALL_FALL, height: 60, slant: 16, breaks: { hurt: true } },
};

// ------------------------------------------------------------------ the Bloodthirst Blade

/** The share of the health its blows take that its wielder gets back. */
export const BLOODTHIRST_LEECH = 0.5;

/** Its edge: a blade's wound (it bleeds), 1.25 m past the body's edge, swung at 1.1 m; half of what it takes comes back. */
const BLOODTHIRST_EDGE = { damageType: "blade", reach: 1.25, height: 1.1, leech: BLOODTHIRST_LEECH } as const;

export const BLOODTHIRST_BLADE: ItemDef = {
  id: "bloodthirst-blade",
  name: "Bloodthirst Blade",
  category: "melee",
  tags: ["blade", ARCANA],
  weight: 0.9,
  runSpeed: 5.0,
  drawTime: 0.4,
  stack: 1,
  droppable: true,
  aim: "chest",
  // A slash: 50 (25 back to the hand that swung it), a wide arc, one every 0.55 s.
  fire: { kind: "melee", trigger: { press: "hold", rpm: 110 }, damage: 50, ...BLOODTHIRST_EDGE, arc: 0.8, heavy: false },
  // A thrust: 80 (40 back), straight ahead, one every 1.1 s.
  alt: { kind: "melee", trigger: { press: "hold", rpm: 55 }, damage: 80, ...BLOODTHIRST_EDGE, arc: 0.5, heavy: true },
};

export const NATURE: ArcanaBatch = {
  id: "nature",
  items: [STARFALL_SCROLL, BLOODTHIRST_BLADE],
  projectiles: [STARFALL_METEOR],
  areas: [STARFALL_FIRE],
};
