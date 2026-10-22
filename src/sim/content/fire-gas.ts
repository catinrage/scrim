/**
 * Fire and gas (ROADMAP Phases 4–5; foundation P5's recipes): the Molotov, the gas grenade and the flamethrower —
 * definitions only. What they do is the frameworks': the throw and the bounce motion (sim/items/throw.ts,
 * sim/projectiles/), the areas they start (sim/areas/: content/areas.ts's `fire`, `gas`, `fire-patch`), the
 * statuses those dose (`burning`, `gassed`), and the stream behaviour (sim/items/stream.ts).
 *
 * - **Molotov**: a bottle of fuel with a burning rag, thrown like the grenades at the cursor; it breaks at its
 *   first contact (a wall, the floor, a crate, a body: an `impact` trigger — the throw is solved to that contact,
 *   so it lands on the cursor on open ground) and spills a burning pool (`fire`).
 * - **Gas grenade**: a canister that vents a toxic cloud (`gas`) once it rests, or 1.5 s after the throw at the
 *   latest; the cloud drifts on the wind and doses `gassed` (a gas mask keeps it off).
 * - **Flamethrower**: a heavy weapon, its tank on the back. Fire held pours a stream of burning fuel sixteen pulses
 *   a second, 3 to 9.5 m out (where the aim point is on the floor), bowed up half a metre and stopped by walls:
 *   whoever it reaches takes 3 a pulse and burns (a dose of 3 held 1.5 s: 24 a second on top), and where it comes
 *   down the fuel burns on as small patches (`fire-patch`). A 160-unit tank, one unit a pulse — 10 s of fire —
 *   and one spare, a long refill. 17 kg: very slow to move. Bots use it close in.
 *
 * APPEND-ONLY, like every content list.
 */
import type { AmmoDef, ItemDef } from "../items/types";
import type { ProjectileDef } from "../projectiles/types";
import { GRENADE_HINTS, PIN_TIME, REDRAW_TIME, THROW_TIME } from "./items-legacy";
import { GRENADE_BOUNCE } from "./projectiles";

/** The flamethrower's fuel: thickened petrol, pumped out by pressure (a unit a pulse). */
export const FIRE_GAS_AMMO: readonly AmmoDef[] = [{ id: "napalm", name: "Thickened fuel", penetration: 0 }];

/**
 * The Molotov's bottle in flight: a 5 cm body thrown as a grenade is, tumbling a little slower (a bottle's weight is
 * in its fuel); it breaks at its first contact — no fuse — and spills a burning pool there.
 */
export const MOLOTOV_PROJECTILE: ProjectileDef = {
  id: "molotov",
  motion: "bounce",
  radius: 0.05,
  gravity: 9.8,
  drag: 0,
  bounce: GRENADE_BOUNCE,
  fuse: -1,
  trigger: "impact",
  hitsBodies: false,
  tumble: 11,
  payload: { kind: "area", area: "fire" },
  // Shot in the air (sim/projectiles/intercept.ts), the bottle is gone: its fuel never pools.
  intercept: "destroy",
};

/** The gas grenade: a canister thrown as a smoke grenade is; it vents its cloud once it rests, or 1.5 s after the throw. */
export const GAS_PROJECTILE: ProjectileDef = {
  id: "gas-grenade",
  motion: "bounce",
  radius: 0.06,
  gravity: 9.8,
  drag: 0,
  bounce: GRENADE_BOUNCE,
  fuse: 1.5,
  trigger: "rest-or-fuse",
  hitsBodies: false,
  tumble: 16,
  payload: { kind: "area", area: "gas" },
  intercept: "destroy",
};

export const FIRE_GAS_PROJECTILES: readonly ProjectileDef[] = [MOLOTOV_PROJECTILE, GAS_PROJECTILE];

/** A throwable on the grenade belt: its pin (the Molotov: its rag lit), the swing, the next one in hand. */
function throwable(id: string, name: string, projectile: string, tags: readonly string[], weight: number): ItemDef {
  return {
    id,
    name,
    category: "grenade",
    tags: ["grenade", ...tags],
    weight,
    runSpeed: 4.9,
    drawTime: 0.45,
    stack: 1,
    droppable: "hand",
    aim: "floor",
    fire: { kind: "throw", projectile, pin: PIN_TIME, swing: THROW_TIME, redraw: REDRAW_TIME },
    // It hurts: a bot with nothing else to fight with throws it at its foe (sim/bot-lobs.ts).
    bot: GRENADE_HINTS,
  };
}

export const MOLOTOV = throwable("molotov", "Molotov", "molotov", ["incendiary"], 0.7);
export const GAS_GRENADE = throwable("gas-grenade", "Gas grenade", "gas-grenade", ["gas"], 0.45);

/** The flamethrower: a pulse every 4 ticks, 1 unit of fuel each. */
export const FLAMETHROWER: ItemDef = {
  id: "flamethrower",
  name: "M2 Flamethrower",
  category: "heavy",
  tags: ["heavy", "flamethrower", "two-handed"],
  weight: 17,
  runSpeed: 4.3,
  drawTime: 1.3,
  stack: 1,
  droppable: true,
  // The stream comes down where the cursor is on the floor.
  aim: "floor",
  // A tank is 160 units (10 s of fire); one spare. The refill: the empty tank's valve shut, the hose off, the full one on.
  ammo: {
    types: ["napalm"],
    magazine: 160,
    reserve: 160,
    reload: { kind: "mag", time: 5.5, stages: [["start", 0.12], ["magOut", 0.3], ["magIn", 0.4], ["bolt", 0.18]] },
  },
  fire: {
    kind: "stream",
    trigger: { press: "hold", rpm: 960 },
    range: 9.5,
    cone: 0.075,
    rays: 5,
    damage: 3,
    pulse: 1 / 16,
    status: "burning",
    patch: "fire-patch",
    usePerSecond: 16,
    dose: 3,
    hold: 1.5,
    arc: 0.55,
    near: 3,
    width: [0.06, 0.34],
  },
  // It likes 5 m; it opens up from 8.5; a burst of 1.5–3 s; within 7 m a bot takes it up over its rifle.
  bot: { range: 5, fireRange: 8.5, burst: [24, 48], role: "fight", close: 7 },
};

/** Phase 4–5's fire and gas, in the registry's order. */
export const FIRE_GAS_ITEMS: readonly ItemDef[] = [MOLOTOV, GAS_GRENADE, FLAMETHROWER];
