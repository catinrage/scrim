/**
 * Arcana, batch 2 — elements (docs/plan/milestones/arcana.md): the Rime Flask, the Stormcaller Staff, the Tide Orb and
 * the Gale Fan — definitions only; every number is here. What they do is the frameworks': the throw and the bounce
 * motion, the areas (their flood, what they make of their ground: sim/areas/ground.ts), the statuses and the damage
 * path, a beam's chain (sim/damage/chain.ts), a gust and the push areas obey (sim/items/gust.ts, sim/areas/push.ts).
 * They are meant to be played together: water puts fire out and carries a current, ice puts fire out and carries
 * whatever is shoved over it, and the wind moves fire and clouds.
 *
 * - **Rime Flask** (grenade): a flask of rime thrown as the grenades are; it breaks at its first contact (an `impact`
 *   trigger, as a Molotov's bottle) and freezes the ground there — a sheet of ice (`rime-ice`) that runs out to 3.2 m
 *   over 1.4 s, never through or over a wall or onto a crate, lies 14 s and thins away over its last 3. Its ground
 *   keeps 8 % of its grip: a soldier on it gets going and stops at a twelfth of the usual pace — a run slides on
 *   three metres, no counter-strafe, wide turns —, a grenade skids on, a weapon dropped slides away. A fire it reaches
 *   goes out (a Molotov's pool in a blink, a flamethrower's patches as they land); a blast in it breaks half of it up.
 *   It chills nobody: the freeze grenade freezes bodies, this freezes the ground.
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

// ------------------------------------------------------------------ the Rime Flask

/**
 * The ice it leaves: a pool — floor at the level it broke on, flooded from there —, 3.2 m once it has run out
 * (1.4 s), 14 s, thinning over its last 3 (its grip coming back with it); 8 % of the floor's grip; it puts out a
 * burning pool it reaches at 6 a second and a patch at 8; a blast that reaches it takes up to half of it. Six at once.
 */
export const RIME_ICE = {
  id: "rime-ice",
  radius: 3.2,
  duration: 14,
  swell: 1.4,
  fade: 3,
  pool: true,
  grip: 0.08,
  smothers: [
    { area: "fire", rate: 6 },
    { area: "fire-patch", rate: 8 },
  ],
  thaw: { blast: 0.5 },
  max: 6,
} as const satisfies AreaDef;

/** The flask in flight: a 5 cm body thrown as a grenade is; no fuse — it breaks at its first contact and freezes the ground there. */
export const RIME_FLASK_PROJECTILE: ProjectileDef = {
  id: "rime-flask",
  motion: "bounce",
  radius: 0.05,
  gravity: 9.8,
  drag: 0,
  bounce: GRENADE_BOUNCE,
  fuse: -1,
  trigger: "impact",
  hitsBodies: false,
  tumble: 12,
  payload: { kind: "area", area: RIME_ICE.id },
};

/** The flask on the grenade belt: its stopper thumbed loose (the pin's time), the swing, the next one in hand. */
export const RIME_FLASK: ItemDef = {
  id: "rime-flask",
  name: "Rime Flask",
  category: "grenade",
  tags: ["grenade", "cryo", ARCANA],
  weight: 0.6,
  runSpeed: 4.9,
  drawTime: 0.45,
  stack: 1,
  droppable: false,
  aim: "floor",
  fire: { kind: "throw", projectile: RIME_FLASK_PROJECTILE.id, pin: PIN_TIME, swing: THROW_TIME, redraw: REDRAW_TIME },
};

/** What the batch adds to the registries, each list in its registry's order. */
export const ELEMENTS: ArcanaBatch = {
  id: "elements",
  items: [RIME_FLASK],
  projectiles: [RIME_FLASK_PROJECTILE],
  areas: [RIME_ICE],
};
