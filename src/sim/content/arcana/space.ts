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
 *
 * APPEND-ONLY, like every content list.
 */
import type { ItemDef } from "../../items/types";
import type { ProjectileDef, TeleportPayload } from "../../projectiles/types";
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
  droppable: false,
  aim: "floor",
  // The arm drawn back (0.12 s), the throw; caught again 0.3 s after it is back. Bound: the dagger itself flies.
  fire: { kind: "throw", projectile: RIFT_DAGGER_PROJECTILE.id, pin: 0.12, swing: 0.3, redraw: 0.3, bound: true },
  // A stab: 60, a little short of the knife's reach, and it bleeds; a swing every 0.6 s.
  alt: { kind: "melee", trigger: { press: "hold", rpm: 100 }, damage: 60, damageType: "blade", reach: 1.0, arc: 0.6, height: 1.1, heavy: true },
};

export const SPACE: ArcanaBatch = {
  id: "space",
  items: [RIFT_DAGGER],
  projectiles: [RIFT_DAGGER_PROJECTILE],
};
