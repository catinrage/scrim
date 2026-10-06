/**
 * The noise maker (docs/plan M14: "throw something noisy: the sound pulls guards to where it lands") — definitions
 * only. What it does is the frameworks': the throw and the bounce motion (sim/items/throw.ts, sim/projectiles/) and
 * the `noise` payload (sim/noise.ts).
 *
 * - **Noise maker**: a wind-up tin clacker, thrown as a grenade is, at the cursor. Where it comes to rest (or 2.5 s
 *   after the throw at the latest) it goes off: a loud rattle heard 14 m away — further than running feet (9 m) —
 *   that hurts nobody. Bots that hear it go and look where it lies. Three on the belt.
 *
 * APPEND-ONLY, like every content list.
 */
import type { ItemDef } from "../items/types";
import type { NoisePayload, ProjectileDef } from "../projectiles/types";
import { PIN_TIME, REDRAW_TIME, THROW_TIME } from "./items-legacy";
import { GRENADE_BOUNCE } from "./projectiles";

/** Its rattle: heard 14 m from where it lies by a bot — and made out by an ear as far as the audio carries it (its `rattle` cue: 70 m). */
export const NOISE_MAKER_RATTLE = { kind: "noise", reach: 14, audible: 70 } as const satisfies NoisePayload;

/** The clacker in flight: a small tin thrown and bouncing as a grenade does, going off where it rests (2.5 s at the latest). */
export const NOISE_MAKER_PROJECTILE: ProjectileDef = {
  id: "noise-maker",
  motion: "bounce",
  radius: 0.05,
  gravity: 9.8,
  drag: 0,
  bounce: GRENADE_BOUNCE,
  fuse: 2.5,
  trigger: "rest-or-fuse",
  hitsBodies: false,
  tumble: 14,
  payload: NOISE_MAKER_RATTLE,
};

export const NOISE_PROJECTILES: readonly ProjectileDef[] = [NOISE_MAKER_PROJECTILE];

/** The noise maker on the grenade belt: wound (its pin's time), thrown, the next in hand. Bots do not throw it. */
export const NOISE_MAKER: ItemDef = {
  id: "noise-maker",
  name: "Noise maker",
  category: "grenade",
  tags: ["grenade", "noise"],
  weight: 0.25,
  runSpeed: 4.9,
  drawTime: 0.4,
  stack: 3,
  droppable: "hand",
  aim: "floor",
  fire: { kind: "throw", projectile: NOISE_MAKER_PROJECTILE.id, pin: PIN_TIME, swing: THROW_TIME, redraw: REDRAW_TIME },
};

/** The noise maker's items, in the registry's order. */
export const NOISE_ITEMS: readonly ItemDef[] = [NOISE_MAKER];
