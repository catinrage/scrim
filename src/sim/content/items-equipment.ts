/**
 * Phase 6: equipment and consumables, as data (docs/design/foundation.md
 * §4 "Phase 6"). Every mechanic is P3c's — `consume` over a channel,
 * `deploy`, worn equipment toggled by `Command.equip` with its passive —
 * and the `supply` entity kind the ammo box puts down (sim/supply/).
 *
 * - Bandage: Fire held 2 s wraps it (a run or a blow breaks it): bleeding
 *   stops ("bandage" cleanses it) and 10 hp come back over 2 s.
 * - Medkit: Fire held 4 s: 50 hp over 6 s (the `mending` status), bleeding
 *   and burning end. Its stack is its charges.
 * - Ammo box: Fire held 1.2 s puts a crate down on the floor at the cursor;
 *   friends walking up to it are topped up — every gun's magazine and spare
 *   rounds — six times, then it is empty.
 * - Gas mask: worn on the face, 0.9 s to pull on or off; while on, `gassed`
 *   does not take (it lends "gas-mask", which the status's `blockedBy` names).
 * - Night vision: worn over the eyes, 0.5 s to flip down or up; a 150 s
 *   battery that recharges at a third of a second a second while off; while
 *   on, a flash's `blinded` dose × 1.6 (the client's green view).
 * - Thermal goggles: worn over the eyes too (the slot holds one of the two:
 *   taking one lets the other go), 0.5 s to flip down or up; a 120 s battery
 *   recharging as night vision's; while on, its wearer sees in the dark and
 *   through smoke (sim/thermal-sight.ts), and a flash's `blinded` dose × 0.5
 *   (a sensor that reads heat, not light: less than bare eyes, far less than
 *   night vision's).
 *
 * - Flashlight: a tactical lamp on the left shoulder strap (the worn slot
 *   "shoulder"): F switches its light (`Soldier.flashlight`, sim/lamp.ts),
 *   which shines from the lamp itself — 1.45 m up standing, lower crouched —
 *   along the facing, pitched a little down, so its pool starts ahead of the
 *   feet; its cone is soft (core/light-cone.ts). Without one, F does nothing.
 *   Taken off with K, picked up with E, given by the sandbox panel.
 * - Duty flashlight: a heist guard's, on the same strap: a stronger lamp
 *   with a tighter, brighter core (its beam reads on dark asphalt and in a
 *   dark room — thieves play by seeing it), the same soft edge; it shows a
 *   body as far into that edge as it is stronger (sim/dark-sight.ts).
 * - High-power torch: on the same strap, a big reflector head: three times
 *   the flashlight's strength in a narrower beam that throws far further
 *   down a dark street, the same soft edge (the cone of core/light-cone.ts).
 *
 * APPEND-ONLY: a new item goes at the end of EQUIPMENT_ITEMS, a new crate at
 * the end of SUPPLY_DEFS.
 */
import type { ChannelBreaks, ItemDef, LampDef } from "../items/types";
import type { SupplyDef } from "../supply/types";

/** A consumable's channel breaks on a run (a walk keeps it: half a soldier's 5 m/s) and when a blow lands. */
const STEADY: ChannelBreaks = { speed: 2.8, hurt: true };

export const BANDAGE: ItemDef = {
  id: "bandage",
  name: "Bandage",
  category: "consumable",
  tags: ["medical"],
  weight: 0.1,
  runSpeed: 5.0,
  drawTime: 0.35,
  stack: 3,
  droppable: "hand",
  aim: "chest",
  fire: { kind: "consume", time: 2, heal: 20, healOver: 2, cleanse: ["bandage"], refill: false, breaks: STEADY },
};

export const MEDKIT: ItemDef = {
  id: "medkit",
  name: "Medkit",
  category: "consumable",
  tags: ["medical"],
  weight: 0.8,
  runSpeed: 4.9,
  drawTime: 0.5,
  stack: 1,
  droppable: "hand",
  aim: "chest",
  fire: { kind: "consume", time: 4, heal: 50, healOver: 6, cleanse: ["medkit"], refill: false, breaks: STEADY },
};

export const AMMO_BOX: ItemDef = {
  id: "ammo-box",
  name: "Ammo box",
  category: "deployable",
  tags: ["supply"],
  weight: 2.2,
  runSpeed: 4.7,
  drawTime: 0.5,
  stack: 1,
  droppable: "hand",
  aim: "floor",
  fire: { kind: "deploy", entity: "supply", def: "ammo-box", place: "floor", reach: 0.6, time: 1.2, maxOwned: 1, breaks: { hurt: true } },
};

export const GAS_MASK: ItemDef = {
  id: "gas-mask",
  name: "Gas mask",
  category: "equipment",
  tags: ["gear"],
  weight: 0.7,
  runSpeed: 5.0,
  drawTime: 0,
  stack: 1,
  droppable: "hand",
  aim: "chest",
  worn: { slot: "face", toggle: 0.9, passive: { immune: ["gas-mask"] } },
};

export const NIGHT_VISION: ItemDef = {
  id: "night-vision",
  name: "Night vision",
  category: "equipment",
  tags: ["gear"],
  weight: 0.6,
  runSpeed: 5.0,
  drawTime: 0,
  stack: 1,
  droppable: "hand",
  aim: "chest",
  worn: { slot: "eyes", toggle: 0.5, passive: { doses: { blinded: 1.6 }, battery: 150, recharge: 1 / 3, darkSight: true } },
};

export const THERMAL_GOGGLES: ItemDef = {
  id: "thermal",
  name: "Thermal goggles",
  category: "equipment",
  tags: ["gear"],
  weight: 0.7,
  runSpeed: 5.0,
  drawTime: 0,
  stack: 1,
  droppable: "hand",
  aim: "chest",
  worn: { slot: "eyes", toggle: 0.5, passive: { doses: { blinded: 0.5 }, battery: 120, recharge: 1 / 3, darkSight: true, thermal: true } },
};

/**
 * The flashlight's lamp: on the front of the left shoulder strap (the rig's shoulder, client/looks/equipment/
 * flashlight.ts, drawn there), 1.45 m up standing and 0.68 m in a full crouch (under a low wall's top, as the eyes
 * are: D27), pitched 10° down — its pool on the floor starts about a metre and a half ahead, brightest four to ten out —;
 * its core 9° either side of the axis, its soft edge 34°; 14 m of reach, as the beam always had.
 */
export const FLASHLIGHT_LAMP: LampDef = {
  forward: 0.18,
  left: 0.2,
  below: { stand: 0.15, crouch: 0.07 },
  lean: 0.3,
  pitch: 0.17,
  range: 14,
  inner: 0.16,
  outer: 0.6,
};

export const FLASHLIGHT: ItemDef = {
  id: "flashlight",
  name: "Flashlight",
  category: "equipment",
  tags: ["gear", "light"],
  // Weightless: the light every soldier always had, now a thing of its own, slows nobody (sim/items/weight.ts).
  weight: 0,
  runSpeed: 5.0,
  drawTime: 0,
  stack: 1,
  droppable: "hand",
  aim: "chest",
  // Not switched by its slot's key: F is its switch (sim/soldier-step.ts), its light the soldier's `flashlight`.
  worn: { slot: "shoulder", toggle: 0, fixed: true, passive: {}, lamp: FLASHLIGHT_LAMP },
};

/** Phase 6's items, in the registry's order (the flashlight came later: content/index.ts adds it at the end). */
export const EQUIPMENT_ITEMS: readonly ItemDef[] = [BANDAGE, MEDKIT, AMMO_BOX, GAS_MASK, NIGHT_VISION, THERMAL_GOGGLES];

/**
 * The ammo box's crate: six top-ups within 1.4 m, for anyone a fifth short of a full load — and for an emplacement
 * within reach (its belts, its shells: "mounts") —; 3 minutes, 8 s empty.
 */
export const AMMO_CRATE: SupplyDef = { id: "ammo-box", uses: 6, reach: 1.4, need: 0.2, life: 180, linger: 8, stocks: ["rounds", "mounts"] };

/** Every crate, in the registry's order. */
export const SUPPLY_DEFS: readonly SupplyDef[] = [AMMO_CRATE];

/**
 * A heist guard's duty flashlight (HEIST_KITS.guards): the flashlight's lamp, its core tighter (6° either side of the
 * axis), the whole of it twice as strong — drawn so, and so it shows a body out to about 23° off its axis, as the
 * flashlight does at 26° —, its soft edge 30°, and a beam that throws further down a dark yard or room (it thins with
 * distance less than a flashlight's): the thieves play by reading it.
 */
export const DUTY_LAMP: LampDef = { ...FLASHLIGHT_LAMP, inner: 0.1, outer: 0.52, power: 2, falloff: 0.05 };

export const DUTY_FLASHLIGHT: ItemDef = {
  ...FLASHLIGHT,
  id: "duty-flashlight",
  name: "Duty flashlight",
  worn: { slot: "shoulder", toggle: 0, fixed: true, passive: {}, lamp: DUTY_LAMP },
};

/**
 * The high-power torch's lamp (the sandbox's Give panel; not in any kit): the flashlight's place on the strap, its
 * lens a little further out on the bigger head; three times the flashlight's strength (the duty flashlight's is
 * twice), in a narrower beam — its core 3.4° either side of the axis, its soft edge out to 18° — held flatter (5°
 * down, the flashlight's 10°: its hot spot lies out on the floor, not at the feet) that throws 24 m (the others 14),
 * thinning with distance half as fast as the flashlight's (its falloff 0.06: as little and its spill, three times as
 * strong, would light the whole yard round it). It shows a body out to about 16° off its axis (the flashlight 26°, the
 * duty flashlight 24°), as far out as its light reaches.
 */
export const POWER_TORCH_LAMP: LampDef = { ...FLASHLIGHT_LAMP, forward: 0.2, pitch: 0.09, range: 24, inner: 0.06, outer: 0.32, power: 3, falloff: 0.06 };

export const POWER_TORCH: ItemDef = {
  ...FLASHLIGHT,
  id: "power-torch",
  name: "High-power torch",
  // A big head and its battery: half a kilo, inside any load's allowance (sim/items/weight.ts).
  weight: 0.45,
  worn: { slot: "shoulder", toggle: 0, fixed: true, passive: {}, lamp: POWER_TORCH_LAMP },
};
