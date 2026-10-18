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
 * - **Stormcaller Staff** (heavy, key 5): Fire calls a bolt of lightning — a beam of one tick a press (the `beam`
 *   behaviour): the one line rule from the staff's head to the first body, wall or floor within 28 m, a raised shield's
 *   plate stopping it, on through linked portals. The body it strikes takes 60 of shock (no kevlar stops it) and a
 *   soldier is stunned 0.75 s; then the current arcs on (`chain`): to the nearest body not yet struck within 4 m of
 *   the last, edge to edge — 7 m across wet ground —, with a clear line between them, up to three times, each arc 60 %
 *   of the one before (36, 22, 13) and a 0.75 s stun. Never its wielder, its friends only with friendly fire on. A
 *   soaked body takes double: the bolt kills it outright. Three charges; one gathers every 2.5 s it is not fired, and
 *   1.33 s between bolts. Its thunder is heard by bots 45 m off.
 * - **Gale Fan** (sidearm, key 2): Fire beats the fan — a gust of wind (the `gust` behaviour): a cone 0.6 rad either
 *   side of the aim and 8 m long, stopped by walls as a blast is, 75 beats a minute while held; nothing is spent.
 *   Soldiers in it are shoved away — up to 15 m/s at its mouth: two metres on dry ground, less further out, and
 *   right across a sheet of ice —, friend or foe, unhurt. Grenades and weapons lying loose are thrown along it (up to
 *   10 m/s: a grenade on the floor goes back where it came from). Clouds are blown along the aim — smoke, gas and a
 *   freezing vapour 2.6 m a beat at its mouth, on top of the wind they drift on —, and a burning pool is fanned: it
 *   leans downwind (0.9 m a beat), flares up, spreads out to its reach and burns 0.6 s longer for each beat.
 *
 * APPEND-ONLY, like every content list.
 */
import type { AreaDef } from "../../areas/types";
import type { StatusDef } from "../../damage/types";
import type { AmmoDef, ChainDef, GustAction, ItemDef } from "../../items/types";
import type { BurstPayload, ProjectileDef } from "../../projectiles/types";
import { TICK_DT } from "../../types";
import { speed } from "../arsenal/cs2";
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
  droppable: "hand",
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
  droppable: "hand",
  aim: "floor",
  fire: { kind: "throw", projectile: TIDE_ORB_PROJECTILE.id, pin: PIN_TIME, swing: THROW_TIME, redraw: REDRAW_TIME },
};

// ------------------------------------------------------------------ the Stormcaller Staff

/** What the staff holds: a charge a bolt. It beats no armour (a current goes round a hull). */
export const STORM_CHARGE: AmmoDef = { id: "storm-charge", name: "Storm charge", penetration: 0 };

/**
 * Its chain: three arcs, each to the nearest body not yet struck within 4 m of the last (7 m across wet ground: × 1.75)
 * that a clear line reaches; each 60 % of the one before, and a 0.75 s stun.
 */
export const STORM_CHAIN = { jumps: 3, range: 4, wet: 1.75, keep: 0.6, stun: 0.75 } as const satisfies ChainDef;

/**
 * The staff: a bolt a press, 45 a minute; 60 of shock and a 0.75 s stun to what it strikes within 28 m, then its
 * chain. Three charges, one back every 2.5 s it rests. 3.4 kg, a rifle's run speed (CS2's 225 units: 4.7 m/s).
 */
export const STORMCALLER_STAFF: ItemDef = {
  id: "stormcaller-staff",
  name: "Stormcaller Staff",
  category: "heavy",
  tags: ["energy", ARCANA],
  weight: 3.4,
  runSpeed: speed(225),
  drawTime: 0.9,
  stack: 1,
  droppable: true,
  aim: "chest",
  bot: { range: 16, fireRange: 27, burst: [1, 1], role: "fight" },
  ammo: { types: [STORM_CHARGE.id], magazine: 3, reserve: 0, reload: { kind: "none" }, regen: 0.4 },
  fire: {
    kind: "beam",
    trigger: { press: "press", rpm: 45 },
    range: 28,
    damage: 60,
    // A bolt: its one tick is its one pulse.
    pulse: TICK_DT,
    damageType: "shock",
    stun: 0.75,
    chain: STORM_CHAIN,
    report: 45,
  },
};

// ------------------------------------------------------------------ the Gale Fan

/**
 * Its beat: a cone 0.6 rad (34°) either side of the aim, 8 m long; soldiers shoved up to 15 m/s at its mouth, loose
 * things 10 m/s, areas 5 m/s (what each makes of that is its definition's: sim/areas/push.ts); 75 a minute, held.
 */
export const GALE_BEAT = { kind: "gust", trigger: { press: "hold", rpm: 75 }, arc: 0.6, length: 8, push: 15, loose: 10, areas: 5 } as const satisfies GustAction;

/** The fan: a folding fan of lacquered ribs and paper, on the sidearm's key; half a kilo, a pistol's run speed (CS2's 240 units). */
export const GALE_FAN: ItemDef = {
  id: "gale-fan",
  name: "Gale Fan",
  category: "secondary",
  tags: ["fan", ARCANA],
  weight: 0.5,
  runSpeed: speed(240),
  drawTime: 0.35,
  stack: 1,
  droppable: true,
  aim: "chest",
  fire: GALE_BEAT,
};

/** What the batch adds to the registries, each list in its registry's order. */
export const ELEMENTS: ArcanaBatch = {
  id: "elements",
  ammo: [STORM_CHARGE],
  items: [RIME_FLASK, TIDE_ORB, STORMCALLER_STAFF, GALE_FAN],
  projectiles: [RIME_FLASK_PROJECTILE, TIDE_ORB_PROJECTILE],
  areas: [RIME_ICE, TIDE_POOL],
  statuses: [SOAKED],
};
