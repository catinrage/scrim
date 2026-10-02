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
 *
 * APPEND-ONLY, like every content list.
 */
import type { AreaDef } from "../../areas/types";
import type { ItemDef } from "../../items/types";
import type { ProjectileDef } from "../../projectiles/types";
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

/** What the batch adds to the registries, each list in its registry's order. */
export const LIGHT: ArcanaBatch = {
  id: "light",
  items: [DUSK_LANTERN],
  projectiles: [DUSK_LANTERN_PROJECTILE],
  areas: [DUSK],
};
