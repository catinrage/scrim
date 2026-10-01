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
 * - **Tide Orb** (grenade): an orb of water thrown as the grenades are; it bursts at its first contact (the `burst`
 *   payload, as the freeze grenade's cold) and soaks whoever stands within 3 m that it reaches — `soaked` for 10 s,
 *   wearing off over 4 more —, then leaves a pool of water (`tide-pool`) that runs out to 3.4 m in 0.6 s, stands 8 s
 *   and drains over 12 more. The pool's ground is wet as rain wets it (a fire on it is damped, a current arcs further
 *   across it), whoever stands in it is soaked again twice a second, and a fire it reaches goes out (a Molotov's pool
 *   in under half a second, hissing; a patch sooner). **Soaked**: every shock it takes is doubled (a taser's, a storm's), a
 *   fire on it is put out; it hurts nobody by itself.
 *
 * APPEND-ONLY, like every content list.
 */
import type { AreaDef } from "../../areas/types";
import type { StatusDef } from "../../damage/types";
import type { ItemDef } from "../../items/types";
import type { BurstPayload, ProjectileDef } from "../../projectiles/types";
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

// ------------------------------------------------------------------ the Tide Orb

/**
 * Soaked: wet through. A current goes through it twice as hard (`scale`: every shock it takes × 2 at a full dose,
 * less as it dries), and each dose puts out a fire on its bearer (it cleanses "water": `burning` is cleansed by it).
 * 8 s at full from a dose that names no hold, then drying over 4.
 */
export const SOAKED: StatusDef = {
  id: "soaked",
  stack: "max",
  maxAmount: 1,
  hold: 8,
  decay: 0.25,
  scale: { shock: 2 },
  keepOnDeath: false,
  cleansedBy: [],
  blockedBy: [],
  cleanses: "water",
};

/**
 * The pool it leaves: floor at the level it burst on, flooded from there — 3.4 m once it has run out (0.6 s), 20 s,
 * draining over its last 12 (its wet going with it). Its ground is wet (whole: as a downpour's); whoever stands in it
 * is soaked twice a second (as deep as the pool is); it puts out a burning pool it reaches at 2.5 a second and a
 * patch at 5. Six at once.
 */
export const TIDE_POOL = {
  id: "tide-pool",
  radius: 3.4,
  duration: 20,
  swell: 0.6,
  fade: 12,
  pool: true,
  wet: 1,
  apply: { status: SOAKED.id, dose: 1, every: 0.5, z0: 0, z1: 1.2, who: "all" },
  smothers: [
    { area: "fire", rate: 2.5 },
    { area: "fire-patch", rate: 5 },
  ],
  max: 6,
} as const satisfies AreaDef;

/**
 * Its burst: `soaked` held 10 s on whoever stands within 3 m (to the body's edge) of where it broke and is reached
 * from 0.2 m over it at the body's middle (1 m: the blast's one line rule — never past a wall); then its pool.
 */
export const TIDE_BURST = {
  kind: "burst",
  status: SOAKED.id,
  hold: 10,
  radius: 3,
  lift: 0.2,
  bodyZ: 1,
  area: TIDE_POOL.id,
} as const satisfies BurstPayload;

/** The orb in flight: a 7 cm ball of water in its skin, thrown as a grenade is; no fuse — it bursts at its first contact. */
export const TIDE_ORB_PROJECTILE: ProjectileDef = {
  id: "tide-orb",
  motion: "bounce",
  radius: 0.07,
  gravity: 9.8,
  drag: 0,
  bounce: GRENADE_BOUNCE,
  fuse: -1,
  trigger: "impact",
  hitsBodies: false,
  tumble: 5,
  payload: TIDE_BURST,
};

/** The orb on the grenade belt: lifted off its net (the pin's time), the swing, the next one in hand. */
export const TIDE_ORB: ItemDef = {
  id: "tide-orb",
  name: "Tide Orb",
  category: "grenade",
  tags: ["grenade", ARCANA],
  weight: 0.7,
  runSpeed: 4.9,
  drawTime: 0.45,
  stack: 1,
  droppable: false,
  aim: "floor",
  fire: { kind: "throw", projectile: TIDE_ORB_PROJECTILE.id, pin: PIN_TIME, swing: THROW_TIME, redraw: REDRAW_TIME },
};

/** What the batch adds to the registries, each list in its registry's order. */
export const ELEMENTS: ArcanaBatch = {
  id: "elements",
  items: [RIME_FLASK, TIDE_ORB],
  projectiles: [RIME_FLASK_PROJECTILE, TIDE_ORB_PROJECTILE],
  areas: [RIME_ICE, TIDE_POOL],
  statuses: [SOAKED],
};
