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
 * - **Mirror Ward** (primary, key 1, carried as a riot shield is: the sidearm in the other hand, Alt swings it
 *   aside, V shoves with it, on the back when something else is in hand): its plate is a mirror
 *   (`PlateDef.reflect`: sim/melee/reflect.ts). A round or a rocket that meets its face is thrown back at the
 *   mirrored angle — about the way the ward faces: its bearer aims what comes back by turning —, its shooter's
 *   still: it flies on to whatever it meets, he among them. What has been thrown back three times already it
 *   stops. Each one it throws back costs it half that one's damage of its 400 hit points; blades and fists land on
 *   it, a blast from its side reaches its bearer at 40 %.
 * - **Bonecaller** (sidearm, key 2): Fire held 0.7 s with the aim on a body an enemy left where it fell — within
 *   2.2 m of the aim, no further than 14 m off, in sight, fallen in the last half minute — raises it (a `raise`:
 *   sim/items/raise.ts): a skeleton stands up there over 0.9 s, its caller's, a knife in its hand. It goes for the
 *   nearest enemy and stabs (the hunter brain: sim/summons/brain.ts) for 15 s in all, then falls apart; 70 hit
 *   points of bone (rounds do 60 % to it, a blast 125 %, a blunt blow 150 %; it neither bleeds nor chokes). What it
 *   kills is its caller's kill, by the Bonecaller. It is no player: in no score, never respawned (sim/summons/
 *   summon.ts). Two souls held, one back every 8 s; two skeletons a caller at most — a third, and the oldest falls.
 * - **Thornseed** (grenade): a seed thrown as the grenades are; where it first lands a hedge of thorn grows (an area
 *   that raises tiles: sim/areas/raise.ts) — the ring of tiles 1.6 to 2.6 m from it, twelve on open ground, each the
 *   hedge's own (sim/damage/owned-tiles.ts: never through a wall, a body or a prop), up over 1.2 s one after
 *   another, 0.95 m tall: low cover — nobody walks through it, a round or a look passes over it, a crouched body
 *   behind it is covered. Each tile takes 220 points of blows before it is cut down — a round does 30 % to a
 *   thicket, a blast 150 % —. It stands 15 s in all, sinking
 *   over its last 1.5; fire on a tile beside it burns the lot away in 1¼ s. Gone, every tile is exactly what it
 *   was. Three hedges at once.
 *
 * APPEND-ONLY, like every content list.
 */
import type { AreaDef } from "../../areas/types";
import type { ResistanceProfile } from "../../damage/types";
import type { AmmoDef, ItemDef, MeleeAction, PlateStance } from "../../items/types";
import type { PlateReflect } from "../../melee/reflect";
import type { BlastPayload, ProjectileDef } from "../../projectiles/types";
import type { SummonDef } from "../../summons/types";
import type { ActorDef } from "../../teams/types";
import { SOLDIER_RADIUS } from "../../types";
import { ACTOR_DEFS } from "../actors";
import { PIN_TIME, REDRAW_TIME, THROW_TIME } from "../items-legacy";
import { BODY_ZONES } from "../profiles";
import { GRENADE_BOUNCE } from "../projectiles";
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
  heard: 45,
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

// ------------------------------------------------------------------ the Mirror Ward

/** Its mirror: it throws back what has been thrown back fewer than three times, at half that one's damage off its own hit points. */
export const MIRROR_REFLECT = { bounces: 3, wear: 0.5 } as const satisfies PlateReflect;

/** Its shove: a little lighter than a riot shield's — 10, 1.05 m past the body's edge, a daze and a push. */
const WARD_BASH: MeleeAction = {
  kind: "melee",
  trigger: { press: "press", rpm: 60 },
  damage: 10,
  damageType: "melee",
  reach: 1.05,
  arc: 0.9,
  height: 1.1,
  heavy: true,
  cleave: true,
  daze: 0.6,
  push: 6.5,
};

/** In front: 103° in all, 0.45 m out, from 0.3 m (the shins) up; the sidearm behind it cannot fire; 85 % speed. */
const WARD_FRONT: PlateStance = { arc: 0.9, at: 0, reach: 0.45, low: 0.3, speed: 0.85, stopsFire: true };
/** Aside: swung down to the left flank, covering 48° of it; 95 % speed. */
const WARD_ASIDE: PlateStance = { arc: 0.42, at: -1.4, reach: 0.4, low: 0.3, speed: 0.95 };
/** On the back: behind its bearer (80° of it), from the hips up — a mirror there still. */
const WARD_BACK: PlateStance = { arc: 0.7, at: Math.PI, reach: 0.36, low: 0.55 };

export const MIRROR_WARD: ItemDef = {
  id: "mirror-ward",
  name: "Mirror Ward",
  category: "primary",
  tags: ["shield", ARCANA],
  weight: 4,
  runSpeed: 4.9,
  drawTime: 0.45,
  stack: 1,
  droppable: true,
  aim: "chest",
  // Alt: swung from one stance to the other over 0.3 s (a toggle's channel, the hands busy).
  alt: { kind: "toggle", what: "mode", time: 0.3 },
  modes: [
    { id: "front", label: "Ward up", tags: [], plate: WARD_FRONT },
    { id: "aside", label: "Ward aside", tags: [], plate: WARD_ASIDE },
  ],
  shield: {
    // 400 hit points; blades and fists land on it; a blast from its side at 40 %; rounds and rockets it throws back.
    plate: { types: ["melee", "blade"], scale: 0, hp: 400, blast: 0.4, reflect: MIRROR_REFLECT },
    pair: "secondary",
    back: WARD_BACK,
    bash: WARD_BASH,
  },
};

// ------------------------------------------------------------------ the Bonecaller

/** What it holds: souls. */
export const BONE_SOUL: AmmoDef = { id: "bone-soul", name: "Soul", penetration: 0 };

/**
 * Bone: rounds and pellets pass between the ribs (60 %), a blade finds less to cut (75 %); a blast shakes it apart
 * (125 %), a blunt blow or a crushing one breaks it (150 %); it neither bleeds nor chokes.
 */
export const BONE: ResistanceProfile = { id: "dry-bone", scale: { bullet: 0.6, pellet: 0.6, blade: 0.75, explosive: 1.25, melee: 1.5, crush: 1.5, gas: 0, bleed: 0 }, zones: BODY_ZONES };

/**
 * A skeleton: a soldier's frame without the flesh — as wide, as tall, 70 hit points of bone, a tenth faster on its
 * feet; it carries a blade and nothing else, and thinks as a hunter does (sim/summons/brain.ts).
 */
export const SKELETON: ActorDef = {
  id: "skeleton",
  name: "Skeleton",
  radius: SOLDIER_RADIUS,
  crowdRadius: 0.4,
  hp: 70,
  profile: BONE.id,
  speed: 1.1,
  stance: ACTOR_DEFS[0]!.stance,
  carries: ["melee"],
  brain: "hunter",
};

/** s a raised skeleton lasts, from the call to its fall. */
export const SKELETON_LIFE = 15;

/** What the Bonecaller raises: a skeleton with a knife, 15 s — the first 0.9 standing up —, its bones lying 6 s after; two a caller. */
export const BONECALLER_RAISES = { actor: SKELETON.id, name: "Skeleton", kit: ["knife"], life: SKELETON_LIFE, rise: 0.9, bones: 6, max: 2 } as const satisfies SummonDef;

export const BONECALLER: ItemDef = {
  id: "bonecaller",
  name: "Bonecaller",
  category: "secondary",
  tags: ["sidearm", ARCANA],
  weight: 0.7,
  runSpeed: 4.9,
  drawTime: 0.4,
  stack: 1,
  droppable: true,
  // Its hands aim at the floor: a body lies there.
  aim: "floor",
  // Two souls held, nothing spare: one gathers every 8 s it rests.
  ammo: { types: [BONE_SOUL.id], magazine: 2, reserve: 0, reload: { kind: "none" }, regen: 0.125 },
  // Fire held 0.7 s (a blow breaks it) on a body within 2.2 m of the aim and 14 m of the caller.
  fire: { kind: "raise", time: 0.7, range: 14, reach: 2.2, summon: BONECALLER_RAISES, breaks: { hurt: true } },
};

// ------------------------------------------------------------------ the Thornseed

/** s a hedge stands, from the seed's landing to its last tile gone. */
export const THORN_LIFE = 15;

/**
 * A thicket: most of a round goes between its canes (a bullet or a pellet takes 30 % off it), a blast tears it up
 * (150 %); nothing in it bleeds, chokes or takes a current.
 */
export const THICKET: ResistanceProfile = { id: "thicket", scale: { bullet: 0.3, pellet: 0.3, explosive: 1.5, gas: 0, bleed: 0, shock: 0, cold: 0 } };

/**
 * The hedge: the ring of tiles whose middles lie 1.6 to 2.6 m from where the seed landed (twelve on open ground: 5 m
 * across, the nine tiles inside it clear), each raised 0.95 m — a low solid: cover to crouch behind, to shoot and
 * see over, not to walk through — in five steps over 1.2 s, one tile after another round the ring; 220 hit points
 * of thicket a tile (some two dozen rifle rounds, or one HE grenade). It sinks the same way over its last 1.5 s,
 * 15 s after it began. Something hot on a tile beside it takes 0.8 of it a second. Three at once: a fourth, and the
 * oldest is gone.
 */
export const THORN_HEDGE = {
  id: "thorn-hedge",
  radius: 2.6,
  duration: THORN_LIFE,
  swell: 1.2,
  fade: 1.5,
  pool: true,
  raises: { inner: 1.6, outer: 2.6, height: 0.95, wall: "hedge", hp: 220, profile: THICKET.id, steps: 5, burn: 0.8 },
  max: 3,
} as const satisfies AreaDef;

/** The seed in flight: a 4 cm pod thrown as a grenade is; no fuse — it splits at its first contact, and the hedge grows there. */
export const THORNSEED_PROJECTILE: ProjectileDef = {
  id: "thornseed",
  motion: "bounce",
  radius: 0.04,
  gravity: 9.8,
  drag: 0,
  bounce: GRENADE_BOUNCE,
  fuse: -1,
  trigger: "impact",
  hitsBodies: false,
  tumble: 9,
  payload: { kind: "area", area: THORN_HEDGE.id },
};

/** The seed on the grenade belt: its husk thumbed open (the pin's time), the swing, the next one in hand. */
export const THORNSEED: ItemDef = {
  id: "thornseed",
  name: "Thornseed",
  category: "grenade",
  tags: ["grenade", ARCANA],
  weight: 0.3,
  runSpeed: 4.9,
  drawTime: 0.45,
  stack: 1,
  droppable: false,
  aim: "floor",
  fire: { kind: "throw", projectile: THORNSEED_PROJECTILE.id, pin: PIN_TIME, swing: THROW_TIME, redraw: REDRAW_TIME },
};

export const NATURE: ArcanaBatch = {
  id: "nature",
  ammo: [BONE_SOUL],
  items: [STARFALL_SCROLL, BLOODTHIRST_BLADE, MIRROR_WARD, BONECALLER, THORNSEED],
  projectiles: [STARFALL_METEOR, THORNSEED_PROJECTILE],
  areas: [STARFALL_FIRE, THORN_HEDGE],
  profiles: [BONE, THICKET],
  actors: [SKELETON],
};
