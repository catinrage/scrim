/**
 * The freeze grenade (ROADMAP Phase 5; the user: "add freeze grenade") — definitions only. What it does is the
 * frameworks': the throw and the bounce motion (sim/items/throw.ts, sim/projectiles/), the `burst` payload
 * (sim/projectiles/burst.ts) and the area it leaves (content/areas.ts `frost`), the statuses those dose (`frozen`,
 * `thawed` after it, `chilled`: content/statuses.ts) and the bots' lob (sim/bot-lobs.ts).
 *
 * - **Freeze grenade**: a cryo canister thrown as the HE is, at the cursor, going off 1.5 s after the throw. Its burst
 *   freezes whoever stands within 2 m of it that it reaches (its line, as a blast's): encased in ice for 2 s — no
 *   moving, turning, firing, throwing or using, 5 of cold through it —, then thawed 3 s (no second freeze takes). It
 *   leaves a freezing vapour (`frost`) rolling out to 4.5 m for 6 s that chills whoever it reaches — 40 % of its run
 *   speed, half its turn rate, 30 % slower fire, renewed while it stands in it and 3 s after —, puts out fire (pools,
 *   patches, a burning soldier) and is melted faster by heat. Bots throw it at groups, at a foe holding its spot.
 *
 * APPEND-ONLY, like every content list.
 */
import type { ItemDef } from "../items/types";
import type { BurstPayload, ProjectileDef } from "../projectiles/types";
import { PIN_TIME, REDRAW_TIME, THROW_TIME } from "./items-legacy";
import { GRENADE_BOUNCE } from "./projectiles";

/**
 * Its burst: `frozen` held 2 s on whoever stands within 2 m (to the body's edge) of where it went off and is reached
 * from 0.2 m over it at the body's middle (1 m); then its `frost`.
 */
export const FREEZE_BURST = {
  kind: "burst",
  status: "frozen",
  hold: 2,
  radius: 2,
  lift: 0.2,
  bodyZ: 1,
  area: "frost",
} as const satisfies BurstPayload;

/** The canister in flight: thrown and bouncing as the HE does, going off 1.5 s after the throw wherever it is. */
export const FREEZE_PROJECTILE: ProjectileDef = {
  id: "freeze-grenade",
  motion: "bounce",
  radius: 0.06,
  gravity: 9.8,
  drag: 0,
  bounce: GRENADE_BOUNCE,
  fuse: 1.5,
  trigger: "fuse",
  hitsBodies: false,
  tumble: 16,
  payload: FREEZE_BURST,
  // Shot in the air (sim/projectiles/intercept.ts), the canister is spent.
  intercept: "destroy",
};

export const CRYO_PROJECTILES: readonly ProjectileDef[] = [FREEZE_PROJECTILE];

/**
 * The freeze grenade on the grenade belt: its pin, the swing, the next one in hand (the grenades' times). Bots throw it
 * 6–18 m at two or more foes within 3.5 m of each other, or at a foe that has held its spot (within 1.5 m) for 3 s or
 * mans a gun.
 */
export const FREEZE_GRENADE: ItemDef = {
  id: "freeze-grenade",
  name: "Freeze grenade",
  category: "grenade",
  tags: ["grenade", "cryo"],
  weight: 0.5,
  runSpeed: 4.9,
  drawTime: 0.45,
  stack: 1,
  droppable: "hand",
  aim: "floor",
  fire: { kind: "throw", projectile: FREEZE_PROJECTILE.id, pin: PIN_TIME, swing: THROW_TIME, redraw: REDRAW_TIME },
  bot: { range: 12, fireRange: 18, minRange: 6, burst: [1, 1], role: "lob", lob: { group: 2, radius: 3.5, spot: 1.5, camp: 3 } },
};

/** The freeze grenade's items, in the registry's order. */
export const CRYO_ITEMS: readonly ItemDef[] = [FREEZE_GRENADE];
