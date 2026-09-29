/**
 * The deployables (ROADMAP Phase 5, "mines: anti-personnel and anti-tank ·
 * laser tripwire mines on walls · satchel charge (remote)", and the flare):
 * their items, the mines' definitions (MINES: sim/deployables/types.ts), what
 * the satchel and the flare fly as (PROJECTILES) and the flare's light
 * (AREAS). APPEND-ONLY, as every content list.
 *
 * - **AP mine** (key 6): planted in the dirt over 1.5 s, kneeling; armed 2.5 s
 *   later (a click, a blink). An enemy within a metre sets it off: its
 *   bounding charge pops out of the ground, leaps to waist height in 0.4 s and
 *   bursts there — deadly to ~2.5 m, wounding to 6 m. Hard to see: an enemy
 *   makes it out only within 4 m (then its whole team knows it). A round or a
 *   blast sets it off where it lies.
 * - **AT mine**: a heavy plate that only a vehicle's weight sets off (900 kg:
 *   a soldier with all it carries weighs about a tenth of that) — a huge blast
 *   that beats any armour (penetration 1) and breaks walls once they break.
 * - **Tripwire**: a claymore-like box stuck low on the wall in front (1.2 s),
 *   its red laser across the corridor to the far wall (9 m at most). An enemy
 *   crossing the beam sets it off: a fan of fragments along the beam and out
 *   of its wall (8 m in a 110° fan; 2.5 m behind and to the sides).
 * - **Satchel charge**: thrown (or dropped at your feet: aim close) — a canvas
 *   bag that sticks where it lands, and waits. Alt, or V whatever is in hand,
 *   sets off every one of yours: a big blast that hits walls hard.
 * - **Flare** (a grenade, key 4): thrown lit, it burns red for 40 s where it
 *   lands, lighting the place round it; at dusk and at night the enemies
 *   standing in its light (in its sight, within 10 m) are spotted for the
 *   thrower's team.
 */
import type { AreaDef } from "../areas/types";
import type { ResistanceProfile } from "../damage/types";
import type { MineDef } from "../deployables/types";
import type { ItemDef } from "../items/types";
import type { BangDef, BlastPayload, BounceDef, ProjectileDef } from "../projectiles/types";

/** A blast's bang, by how loud: whole within `near` m, gone by `far`, half through a wall. */
const bang = (near: number, far: number): BangDef => ({ near, far, throughWall: 0.5, min: 0.05, z: 1 });

/** The bounding charge's burst at waist height: steel balls all round — deadly within ~2.5 m, wounding to 6 m. */
export const AP_BLAST = {
  kind: "blast",
  damage: 190,
  radius: 6,
  lift: 0,
  bodyZ: 1.0,
  penetration: 0.3,
  push: true,
  carve: true,
  tiles: 0,
  bang: bang(3, 16),
} as const satisfies BlastPayload;

/** The AT mine: a huge charge that beats any armour and breaks walls (once they break). */
export const AT_BLAST = {
  kind: "blast",
  damage: 420,
  radius: 7,
  lift: 0.1,
  bodyZ: 1.0,
  penetration: 1,
  push: true,
  carve: true,
  tiles: 1,
  bang: bang(5, 30),
} as const satisfies BlastPayload;

/** The tripwire's claymore: a fan of fragments out of its wall (8 m within 55° of its face's normal), 2.5 m elsewhere. */
export const CLAYMORE_BLAST = {
  kind: "blast",
  damage: 175,
  radius: 2.5,
  lift: 0.05,
  bodyZ: 1.0,
  penetration: 0.4,
  push: true,
  carve: true,
  tiles: 0.25,
  bang: bang(3, 18),
  cone: { half: 0.96, reach: 8 },
} as const satisfies BlastPayload;

/** The satchel: a big charge that hits walls hard (breaching, once walls break). */
export const SATCHEL_BLAST = {
  kind: "blast",
  damage: 260,
  radius: 7.5,
  lift: 0.15,
  bodyZ: 1.0,
  penetration: 0.8,
  push: true,
  carve: true,
  tiles: 1.5,
  bang: bang(5, 30),
} as const satisfies BlastPayload;

export const AP_MINE: MineDef = {
  id: "ap-mine",
  mount: "floor",
  body: { r: 0.12, z0: 0, z1: 0.06, hp: 12, profile: "mine" },
  arm: 2.5,
  trigger: { kind: "proximity", radius: 1 },
  delay: 0.42,
  bound: { height: 0.95 },
  payload: AP_BLAST,
  hidden: { near: 4 },
  cookoff: 0.12,
};

export const AT_MINE: MineDef = {
  id: "at-mine",
  mount: "floor",
  body: { r: 0.17, z0: 0, z1: 0.08, hp: 45, profile: "mine" },
  arm: 3,
  trigger: { kind: "weight", mass: 900 },
  delay: 0.06,
  payload: AT_BLAST,
  hidden: { near: 3.5 },
  cookoff: 0.15,
};

/** The tripwire's box sits low on the wall (the deploy spot's height, sim/items/deploy.ts WALL_Z); its lens is on the beam. */
export const TRIPWIRE: MineDef = {
  id: "tripwire",
  mount: "wall",
  body: { r: 0.1, z0: -0.07, z1: 0.1, hp: 15, profile: "mine" },
  arm: 2,
  trigger: { kind: "beam", length: 9 },
  delay: 0.1,
  payload: CLAYMORE_BLAST,
  cookoff: 0.1,
};

export const MINE_DEFS: readonly MineDef[] = [AP_MINE, AT_MINE, TRIPWIRE];

/** A mine as a body: steel and explosive that a scratch does nothing to — every blow counts whole. */
export const DEPLOYABLE_PROFILES: readonly ResistanceProfile[] = [{ id: "mine" }];

/** A canvas bag lands dead: it stops where it lands, no bounce, no roll to speak of. */
export const SATCHEL_BOUNCE = {
  substeps: 4,
  wallRestitution: 0.06,
  wallFriction: 0.85,
  floorRestitution: 0.03,
  floorFriction: 2.2,
  rollSpeed: 2.5,
  quietImpact: 0.5,
} as const satisfies BounceDef;

/** A flare stick clatters, hops a little and rolls short. */
export const FLARE_BOUNCE = {
  substeps: 4,
  wallRestitution: 0.35,
  wallFriction: 0.3,
  floorRestitution: 0.22,
  floorFriction: 0.55,
  rollSpeed: 1.1,
  quietImpact: 0.4,
} as const satisfies BounceDef;

/** The satchel in flight and lying there: it never goes off by itself — its owner's detonator sets it off. */
export const SATCHEL_PROJECTILE: ProjectileDef = {
  id: "satchel",
  motion: "bounce",
  radius: 0.09,
  gravity: 9.8,
  drag: 0,
  bounce: SATCHEL_BOUNCE,
  hitsBodies: false,
  tumble: 6,
  fuse: -1,
  trigger: "command",
  payload: SATCHEL_BLAST,
};

/** The flare in flight, lit: where it comes to rest (or 3 s after the throw at the latest) its light starts. */
export const FLARE_PROJECTILE: ProjectileDef = {
  id: "flare",
  motion: "bounce",
  radius: 0.028,
  gravity: 9.8,
  drag: 0,
  bounce: FLARE_BOUNCE,
  hitsBodies: false,
  tumble: 12,
  fuse: 3,
  trigger: "rest-or-fuse",
  payload: { kind: "area", area: "flare" },
};

export const DEPLOYABLE_PROJECTILES: readonly ProjectileDef[] = [SATCHEL_PROJECTILE, FLARE_PROJECTILE];

/**
 * A burning flare (its look is the client's): 40 s of red light, fading out over its last 4; at dusk and at night
 * (the sim's `darkness` from 0.35) every half second it spots the thrower's enemies standing in its light — in its
 * sight, within 10 m — for the thrower's team (`spotted`: they show through the fog of war and on the radar).
 */
export const FLARE_AREA: AreaDef = {
  id: "flare",
  radius: 10,
  duration: 40,
  swell: 0.4,
  fade: 4,
  pool: false,
  apply: { status: "spotted", dose: 1, every: 0.5, z0: 0, z1: 2, walls: true, who: "hostile", dark: 0.35 },
  max: 12,
};

export const DEPLOYABLE_AREAS: readonly AreaDef[] = [FLARE_AREA];

/** What they all share: a deployable on key 6, not dropped, drawn quickly. */
const deployable = { category: "deployable", runSpeed: 4.9, droppable: false } as const;

export const AP_MINE_ITEM: ItemDef = {
  ...deployable,
  id: "ap-mine",
  name: "AP mine",
  tags: ["mine"],
  weight: 1.2,
  drawTime: 0.5,
  stack: 3,
  aim: "floor",
  fire: { kind: "deploy", entity: "mine", def: "ap-mine", place: "floor", reach: 1.6, time: 1.5, maxOwned: 3 },
  bot: { range: 0, fireRange: 0, burst: [1, 1], role: "mine" },
};

export const AT_MINE_ITEM: ItemDef = {
  ...deployable,
  id: "at-mine",
  name: "AT mine",
  tags: ["mine", "anti-tank"],
  weight: 3.5,
  drawTime: 0.7,
  stack: 2,
  aim: "floor",
  fire: { kind: "deploy", entity: "mine", def: "at-mine", place: "floor", reach: 1.6, time: 2, maxOwned: 2 },
};

export const TRIPWIRE_ITEM: ItemDef = {
  ...deployable,
  id: "tripwire",
  name: "Tripwire mine",
  tags: ["mine"],
  weight: 1.6,
  drawTime: 0.5,
  stack: 2,
  aim: "chest",
  fire: { kind: "deploy", entity: "mine", def: "tripwire", place: "wall", reach: 1.6, time: 1.2, maxOwned: 2 },
};

export const SATCHEL_ITEM: ItemDef = {
  ...deployable,
  id: "satchel",
  name: "Satchel charge",
  tags: ["explosive"],
  weight: 2.2,
  drawTime: 0.6,
  stack: 2,
  aim: "floor",
  fire: { kind: "throw", projectile: "satchel", pin: 0.1, swing: 0.45, redraw: 0.7, maxOwned: 2 },
  alt: { kind: "detonate", entity: "projectile" },
};

export const FLARE_ITEM: ItemDef = {
  id: "flare",
  name: "Flare",
  category: "grenade",
  tags: ["grenade", "flare"],
  weight: 0.3,
  runSpeed: 4.9,
  drawTime: 0.45,
  stack: 2,
  droppable: false,
  aim: "floor",
  // Struck to light it (the pin's time), then thrown.
  fire: { kind: "throw", projectile: "flare", pin: 0.35, swing: 0.35, redraw: 0.6 },
  bot: { range: 0, fireRange: 0, burst: [1, 1], role: "light" },
};

export const DEPLOYABLE_ITEMS: readonly ItemDef[] = [AP_MINE_ITEM, AT_MINE_ITEM, TRIPWIRE_ITEM, SATCHEL_ITEM, FLARE_ITEM];
