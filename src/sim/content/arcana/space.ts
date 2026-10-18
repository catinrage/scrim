/**
 * Arcana, batch 1 — space and time (docs/plan/milestones/arcana.md): the Rift Dagger, the Changeling Bolt, the
 * Backstep Hourglass and the Void Pearl — definitions only; every number is here. What they do is the frameworks':
 *
 * - **Rift Dagger** (melee, key 3): Fire throws it — the pin's time is the arm drawn back, then it flies and bounces
 *   as a grenade does, to the cursor — and it lies where it comes to rest with its rift open for 4 s. Fire again in
 *   that time (or V, whatever is in hand) and its thrower is there: a jump to where it lies (sim/warp.ts: only with
 *   room for a body there, or within 0.9 m of it; else nothing happens and the dagger stays, to be tried again), the
 *   dagger back in the hand. Left alone, its rift closes and it is back in the hand all the same. While it is out the
 *   hand is empty. In the hand, Alt stabs: 60, and the wound bleeds. (The throw is bound: `ThrowAction.bound`; what
 *   flies carries the `teleport` payload and a `life`.)
 * - **Changeling Bolt** (sidearm, key 2): Fire looses a slow bolt of light — 18 m/s, straight and level from the
 *   chest, over low cover, 45 m at most — and whoever it strikes changes places with its shooter: friend or foe,
 *   each keeping its own pace and facing (the `swap` payload; sim/warp.ts: only with room for a body at both ends,
 *   else nothing moves). It strikes the first body in its way, flies through linked portals like anything else, and
 *   fizzles on a wall. One bolt held; the next gathers by itself, 2.75 s after the last. It hurts nobody.
 * - **Backstep Hourglass** (equipment, the arm slot: its own key, whatever is in hand): turned, its wearer is back
 *   where it stood 3 s ago with the health and the armour it had then (a worn use, `rewind`, over the wearer's
 *   recent past: sim/history.ts) — only where there is room for its body now; what is on it stays on it (statuses),
 *   its rounds stay fired, and it never goes back into a seat (sim/items/worn-use.ts says it all). The sand takes
 *   12 s to run back before it can be turned again.
 * - **Void Pearl** (grenade, key 4): thrown as a grenade is; 1.2 s after the throw it opens, wherever it is, and for
 *   3 s it draws in what is within 6 m and in its reach (a blast's rule: not through a wall) — soldiers carried at up
 *   to 4.2 m/s (a runner gets away, a walker does not), grenades, rockets, bolts and the weapons on the floor at up to
 *   28 m/s² (what lies at rest is taken up within about 4 m), and on the client the brass, the chips and the fallen
 *   (a projectile's `field`: sim/forces/forces.ts, a `pull`). Then it pops: a small blast — 45 at the body, nothing
 *   from 2.6 m — that throws what it gathered back out.
 *
 * APPEND-ONLY, like every content list.
 */
import type { AmmoDef, ItemDef, RewindUse } from "../../items/types";
import type { PullForce } from "../../forces/types";
import type { BlastPayload, ProjectileDef, SwapPayload, TeleportPayload } from "../../projectiles/types";
import { PIN_TIME, REDRAW_TIME, THROW_TIME } from "../items-legacy";
import { GRENADE_BOUNCE } from "../projectiles";
import type { ArcanaBatch } from "./index";

/** The tag every Arcana item carries (content/arcana/index.ts ARCANA_TAG: the index imports this file, so it is written out). */
const ARCANA = "arcana";

// ------------------------------------------------------------------ the Rift Dagger

/** Its jump: to where it lies, or — against a wall, on a crate — to room within 0.9 m of it. */
export const RIFT_JUMP = { kind: "teleport", nudge: 0.9 } as const satisfies TeleportPayload;

/** s its rift stays open once thrown: the time to press again. */
export const RIFT_WINDOW = 4;

/** The dagger in flight and lying there: a grenade's bounce, tumbling fast; it waits for its thrower's press, RIFT_WINDOW s at most. */
export const RIFT_DAGGER_PROJECTILE: ProjectileDef = {
  id: "rift-dagger",
  motion: "bounce",
  radius: 0.05,
  gravity: 9.8,
  drag: 0,
  bounce: GRENADE_BOUNCE,
  hitsBodies: false,
  tumble: 22,
  fuse: -1,
  trigger: "command",
  life: RIFT_WINDOW,
  payload: RIFT_JUMP,
};

export const RIFT_DAGGER: ItemDef = {
  id: "rift-dagger",
  name: "Rift Dagger",
  category: "melee",
  tags: ["blade", ARCANA],
  weight: 0.35,
  runSpeed: 5.0,
  drawTime: 0.3,
  stack: 1,
  droppable: "hand",
  aim: "floor",
  // The arm drawn back (0.12 s), the throw; caught again 0.3 s after it is back. Bound: the dagger itself flies.
  fire: { kind: "throw", projectile: RIFT_DAGGER_PROJECTILE.id, pin: 0.12, swing: 0.3, redraw: 0.3, bound: true },
  // A stab: 60, a little short of the knife's reach, and it bleeds; a swing every 0.6 s.
  alt: { kind: "melee", trigger: { press: "hold", rpm: 100 }, damage: 60, damageType: "blade", reach: 1.0, arc: 0.6, height: 1.1, heavy: true },
};

// ------------------------------------------------------------------ the Changeling Bolt

/** Its charge: what the bolt is made of — one held, the next gathering by itself. */
export const CHANGELING_CHARGE: AmmoDef = { id: "changeling-charge", name: "Changeling charge", penetration: 0, projectile: "changeling-bolt" };

/** The change of places: each lands where the other stood, or within 0.6 m of it. */
export const CHANGELING_SWAP = { kind: "swap", nudge: 0.6 } as const satisfies SwapPayload;

/** m/s the bolt flies at: slow enough to see coming and step out of. */
export const CHANGELING_SPEED = 18;

/** The bolt: a ball of light 12 cm round flying straight (no gravity, no drag) until it strikes something, or for 2.5 s. */
export const CHANGELING_BOLT_PROJECTILE: ProjectileDef = {
  id: "changeling-bolt",
  motion: "ballistic",
  radius: 0.12,
  gravity: 0,
  drag: 0,
  fuse: 2.5,
  trigger: "impact",
  hitsBodies: true,
  tumble: 0,
  payload: CHANGELING_SWAP,
};

export const CHANGELING_BOLT: ItemDef = {
  id: "changeling-bolt",
  name: "Changeling Bolt",
  category: "secondary",
  tags: ["sidearm", ARCANA],
  weight: 0.8,
  runSpeed: 4.9,
  drawTime: 0.4,
  stack: 1,
  droppable: true,
  aim: "chest",
  // One bolt held, nothing spare: the next gathers in 2.5 s (0.4 of one a second) once its cycle is over.
  ammo: { types: [CHANGELING_CHARGE.id], magazine: 1, reserve: 0, reload: { kind: "none" }, regen: 0.4 },
  // A press a bolt (a 0.25 s cycle), level from the chest; steady standing, a little wide on the run.
  fire: {
    kind: "projectile",
    trigger: { press: "press", rpm: 240 },
    projectile: CHANGELING_BOLT_PROJECTILE.id,
    speed: CHANGELING_SPEED,
    pitch: "level",
    spread: { base: 0.004, moving: 0.03, perShot: 0, max: 0.03, recovery: 1 },
    recoil: [0],
    recoilJitter: 0,
  },
};

// ------------------------------------------------------------------ the Backstep Hourglass

/** Its turn: back to where its wearer stood 3 s ago. */
export const BACKSTEP = { kind: "rewind", back: 3 } as const satisfies RewindUse;

/** s its sand takes to run back after a turn (its charge: a battery of that many seconds, a second back a second). */
export const BACKSTEP_RECHARGE = 12;

export const BACKSTEP_HOURGLASS: ItemDef = {
  id: "backstep-hourglass",
  name: "Backstep Hourglass",
  category: "equipment",
  tags: ["gear", ARCANA],
  weight: 0.5,
  runSpeed: 5.0,
  drawTime: 0,
  stack: 1,
  droppable: "hand",
  aim: "chest",
  // Worn at the arm's slot (its own key); turned at once, never switched on.
  worn: { slot: "arm", toggle: 0, passive: { battery: BACKSTEP_RECHARGE, recharge: 1 }, use: BACKSTEP },
};

// ------------------------------------------------------------------ the Void Pearl

/**
 * Its pull: everything within 6 m that it reaches — soldiers carried at up to 4.2 m/s, loose things drawn at up to
 * 28 m/s² (taken up off the floor where that beats 8.5: within about 4.2 m) —, easing to nothing within 0.7 m of a
 * point 15 cm over the pearl, where what arrives is slowed and lies.
 */
export const VOID_PULL = { kind: "pull", radius: 6, drift: 4.2, accel: 28, core: 0.7, hold: 5, wake: 8.5, rise: 0.15, consume: 0.4 } as const satisfies PullForce;

/** s after the throw it opens, and s it holds then. */
export const VOID_OPENS = 1.2;
export const VOID_HOLDS = 3;

/**
 * Its pop: a small blast — up to 45 at the body, nothing from 2.6 m, a third of facing armour beaten —, which throws
 * loose things back out and clears smoke; a bang that numbs the ears within a metre or so, nothing from 7 m.
 */
export const VOID_POP = {
  kind: "blast",
  damage: 45,
  radius: 2.6,
  lift: 0.2,
  bodyZ: 1.0,
  penetration: 0.3,
  push: true,
  carve: true,
  tiles: 0,
  bang: { near: 1.2, far: 7, throughWall: 0.5, min: 0.05, z: 1 },
} as const satisfies BlastPayload;

/** The pearl in flight: a grenade's body and bounce; armed — its field open — VOID_OPENS s after the throw, popping VOID_HOLDS s later. */
export const VOID_PEARL_PROJECTILE: ProjectileDef = {
  id: "void-pearl",
  motion: "bounce",
  radius: 0.06,
  gravity: 9.8,
  drag: 0,
  bounce: GRENADE_BOUNCE,
  hitsBodies: false,
  tumble: 12,
  arm: { distance: 0, time: VOID_OPENS },
  fuse: VOID_OPENS + VOID_HOLDS,
  trigger: "fuse",
  field: VOID_PULL,
  payload: VOID_POP,
};

export const VOID_PEARL: ItemDef = {
  id: "void-pearl",
  name: "Void Pearl",
  category: "grenade",
  tags: ["grenade", ARCANA],
  weight: 0.4,
  runSpeed: 4.9,
  drawTime: 0.45,
  stack: 1,
  droppable: "hand",
  aim: "floor",
  fire: { kind: "throw", projectile: VOID_PEARL_PROJECTILE.id, pin: PIN_TIME, swing: THROW_TIME, redraw: REDRAW_TIME },
};

export const SPACE: ArcanaBatch = {
  id: "space",
  ammo: [CHANGELING_CHARGE],
  items: [RIFT_DAGGER, CHANGELING_BOLT, BACKSTEP_HOURGLASS, VOID_PEARL],
  projectiles: [RIFT_DAGGER_PROJECTILE, CHANGELING_BOLT_PROJECTILE, VOID_PEARL_PROJECTILE],
};
