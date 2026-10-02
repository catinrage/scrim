/**
 * Arcana, batch 4 — light and shadow (docs/plan/milestones/arcana.md): the Dusk Lantern, the Sunlance, the Nightveil
 * and the Will-o'-Wisp — definitions only; every number is here. What they do is the frameworks': the areas (darkness
 * that swallows light and the light that burns it: sim/areas/swallow.ts; an area that follows its owner's aim:
 * sim/areas/follow.ts), the dark rule and the exposure (sim/dark-sight.ts), the sight rule (sim/perception/, the veil:
 * sim/veil.ts), a projectile that homes (sim/projectiles/homing.ts). They are meant to be played against each other:
 * darkness hides, a veil hides better in it, and the two lights undo both.
 *
 * - **Dusk Lantern** (grenade): a lantern of black glass thrown as the grenades are; it shatters at its first contact
 *   (an `impact` trigger) and its darkness pours out — a sphere 5 m in radius once it has spread (1.1 s), filling the
 *   space it is in as smoke does (never through a wall), 12 s, thinning over 2 more, leaning on the wind as smoke
 *   leans. It blocks sight as smoke does (0.75 m into it and no further) and it **swallows light**: whoever stands in
 *   it is unlit — no lamp, beam, flare, fire or flash shows it, nor its own light: its exposure is 0, by day too —
 *   and no light shines through it. Eyes that see heat see through it (thermal goggles). A searing light burns holes
 *   through it that close again in 2.5 s, and wears it away, the faster the more of it the light covers: a column of
 *   sunlight standing at its heart is the end of it in a second and a half. Three at once.
 * - **Sunlance** (heavy, key 5): Fire held calls a column of sunlight down on the aim point (the `sustain` behaviour:
 *   its area stands for as long as Fire is held, a tick of its cell and of its heat a tick) — a disc 1.5 m in radius
 *   that takes 0.8 s to come down whole, within 22 m of its wielder — and from then on it goes after the aim at a
 *   walk, 2.4 m/s (the area's `follow`), over walls and roofs alike. It comes from the sky (`sky`): it stands on both
 *   sides of a wall, and under a roof it stops at the roof — nobody below is touched. Whoever stands in it burns
 *   (`burning` at 6, 48 a second, dosed eight times a second, 0.6 s past the last: its wielder too, its friends only
 *   where friends can hurt each other) and is spotted for its wielder's team (1.5 s past the last); it is light
 *   (bodies within 6.5 m of it that a line from it reaches are lit on a dark night: a searchlight), it melts the
 *   lying snow, and its light sears: it burns holes through a darkness and wears it away. Let go, it fades in 0.4 s.
 *   Its cell holds 7 s of it (two spare; a reload 2.8 s), and 6 s on end overheat it (it frees at a quarter, 2.5 s
 *   later).
 * - **Nightveil** (equipment, the arm's slot — it and an hourglass take each other's place): a hooded mantle that is
 *   worn, never switched. While its wearer is crouched in the dark — out of doors on a dark night away from every
 *   light (an exposure of 0.3 or less), anywhere in a darkness that swallows light, or under a roof with no light on
 *   it at all, by day too —, creeping (2.2 m/s at most) and quiet (1.2 s since its last shot, swing or throw), its
 *   veil gathers over 0.9 s; whole, nobody makes it out from more than 2 m (closer than that it is seen as ever:
 *   while it gathers, from 2 m / how far it has gathered). Standing up, a run, a shot or a light on it — a lamp's
 *   pool, a beam, a flare, a fire, its own torch — ends it at once. It is the sight rule's (sim/veil.ts, sim/
 *   perception/sight.ts): bots, guards, a team's sight, pings and the fog of war all obey it; it is heard, hit and
 *   bumped into as ever, and what a device spotted stays spotted.
 *
 * APPEND-ONLY, like every content list.
 */
import type { AreaDef } from "../../areas/types";
import type { AmmoDef, ItemDef, SustainAction, VeilDef } from "../../items/types";
import type { ProjectileDef } from "../../projectiles/types";
import { speed } from "../arsenal/cs2";
import { PIN_TIME, REDRAW_TIME, THROW_TIME } from "../items-legacy";
import { GRENADE_BOUNCE } from "../projectiles";
import type { ArcanaBatch } from "./index";

/** The tag every Arcana item carries (content/arcana/index.ts ARCANA_TAG; written out: that file imports this one). */
const ARCANA = "arcana";

// ------------------------------------------------------------------ the Dusk Lantern

/** s the lantern's darkness blocks sight and swallows light, and s it then takes to thin away. */
export const DUSK_HOLDS = 12;
export const DUSK_FADES = 2;

/**
 * Its darkness: a cloud — it fills the space it is in to the height smoke does, never through a wall —, 5 m once it has
 * spread (1.1 s), dense for 12 s, thinning over 2 more; it leans downwind as smoke does (5 % of the wind, ≤ 0.3 m/s),
 * and a gust carries it whole. Dense, it hides what is more than 0.75 m into it (smoke's own rule) and swallows a
 * light that crosses more than that of it. No bullet and no blast carves it; a searing light does (its holes close in
 * 2.5 s) and wears it away, 3 of its strength a second at a sear covering all of it: gone once an eighth is left.
 */
export const DUSK = {
  id: "dusk",
  radius: 5,
  duration: DUSK_HOLDS + DUSK_FADES * 0.5,
  swell: 1.1,
  fade: DUSK_FADES,
  pool: false,
  drift: { share: 0.05, max: 0.3 },
  sight: { blocks: 0.5, depth: 0.75 },
  carve: { light: { radius: 1, refill: 2.5 }, max: 16 },
  swallows: { depth: 0.75, burn: 3, least: 0.125 },
  max: 3,
} as const satisfies AreaDef;

/** The lantern in flight: a 6 cm body thrown as a grenade is; no fuse — it shatters at its first contact and its darkness pours out there. */
export const DUSK_LANTERN_PROJECTILE: ProjectileDef = {
  id: "dusk-lantern",
  motion: "bounce",
  radius: 0.06,
  gravity: 9.8,
  drag: 0,
  bounce: GRENADE_BOUNCE,
  fuse: -1,
  trigger: "impact",
  hitsBodies: false,
  tumble: 7,
  payload: { kind: "area", area: DUSK.id },
};

/** The lantern on the grenade belt: its shutter thumbed open (the pin's time), the swing, the next one in hand. */
export const DUSK_LANTERN: ItemDef = {
  id: "dusk-lantern",
  name: "Dusk Lantern",
  category: "grenade",
  tags: ["grenade", ARCANA],
  weight: 0.6,
  runSpeed: 4.9,
  drawTime: 0.45,
  stack: 1,
  droppable: false,
  aim: "floor",
  fire: { kind: "throw", projectile: DUSK_LANTERN_PROJECTILE.id, pin: PIN_TIME, swing: THROW_TIME, redraw: REDRAW_TIME },
};

// ------------------------------------------------------------------ the Sunlance

/** What the lance holds: a tick of its column a unit. */
export const SUN_CELL: AmmoDef = { id: "sun-cell", name: "Sun cell", penetration: 0 };

/** s the column takes to come down whole, and s it takes to fade once it is let go. */
export const SUNBEAM_CALL = 0.8;
export const SUNBEAM_FADE = 0.4;

/**
 * Its column: a disc 1.5 m in radius from the sky — on both sides of a wall, never under a roof —, whole 0.8 s after
 * it is called, gone 0.4 s after it is let go (its life is held short of its fade while its wielder keeps it up). It
 * goes after its owner's aim at 2.4 m/s, never further than 22 m from it. In it: `burning` at 6 (48 a second) eight
 * times a second, held 0.6 s, to everyone — and `spotted`, held 1.5 s, to its owner's enemies. It lights what stands
 * within 6.5 m of it, melts the snow out to 1.6 of its radius, and sears a darkness at full power, a hole every
 * quarter second. Four at once.
 */
export const SUNBEAM = {
  id: "sunbeam",
  radius: 1.5,
  duration: SUNBEAM_CALL + SUNBEAM_FADE + 0.05,
  swell: SUNBEAM_CALL,
  fade: SUNBEAM_FADE,
  pool: false,
  sky: true,
  follow: { speed: 2.4, range: 22 },
  apply: { status: "burning", dose: 6, hold: 0.6, every: 0.125, z0: 0, z1: 4, who: "all" },
  also: { status: "spotted", dose: 1, hold: 1.5, z0: 0, z1: 4, who: "hostile" },
  sears: { power: 1, every: 0.25 },
  light: 6.5,
  heat: 1.6,
  max: 4,
} as const satisfies AreaDef;

/** Its call: the column kept up a tick a tick while Fire is held. */
export const SUNLANCE_CALL = { kind: "sustain", trigger: { press: "hold", rpm: 3840 }, area: SUNBEAM.id } as const satisfies SustainAction;

/**
 * The lance: 448 ticks of column in its cell (7 s), two cells spare, a reload 2.8 s; 384 ticks on end (6 s) overheat
 * it, and it frees at a quarter of that, 2.5 s later. 4.2 kg, a rifle's run speed (CS2's 225 units: 4.7 m/s).
 */
export const SUNLANCE: ItemDef = {
  id: "sunlance",
  name: "Sunlance",
  category: "heavy",
  tags: ["energy", ARCANA],
  weight: 4.2,
  runSpeed: speed(225),
  drawTime: 0.9,
  stack: 1,
  droppable: true,
  aim: "floor",
  ammo: { types: [SUN_CELL.id], magazine: 448, reserve: 896, reload: { kind: "mag", time: 2.8 } },
  heat: { perShot: 1 / 384, coolPerSecond: 0.3, lockAt: 1, unlockAt: 0.25 },
  fire: SUNLANCE_CALL,
};

// ------------------------------------------------------------------ the Nightveil

/**
 * Its veil: whole, its wearer is made out only within 2 m; it gathers in 0.9 s while it is down at least 0.6 of a
 * crouch, exposed 0.3 or less (or under a roof with no light on it), moving 2.2 m/s at most, 1.2 s past its last shot.
 */
export const NIGHTVEIL_VEIL = { within: 2, crouch: 0.6, exposure: 0.3, speed: 2.2, quiet: 1.2, settle: 0.9 } as const satisfies VeilDef;

/** The mantle: worn at the arm's slot (the slot holds one thing: it and an hourglass take each other's place), never switched. */
export const NIGHTVEIL: ItemDef = {
  id: "nightveil",
  name: "Nightveil",
  category: "equipment",
  tags: ["gear", ARCANA],
  weight: 0.4,
  runSpeed: 5.0,
  drawTime: 0,
  stack: 1,
  droppable: false,
  aim: "chest",
  worn: { slot: "arm", toggle: 0, fixed: true, passive: { veil: NIGHTVEIL_VEIL } },
};

/** What the batch adds to the registries, each list in its registry's order. */
export const LIGHT: ArcanaBatch = {
  id: "light",
  ammo: [SUN_CELL],
  items: [DUSK_LANTERN, SUNLANCE, NIGHTVEIL],
  projectiles: [DUSK_LANTERN_PROJECTILE],
  areas: [DUSK, SUNBEAM],
};
