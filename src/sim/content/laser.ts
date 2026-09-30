/**
 * The laser rifle (ROADMAP Phase 4: "Laser rifle (beam, heat, burns, light)"): a heavy-category item (key 5) whose
 * Fire is a continuous beam (the `beam` behaviour, sim/items/beam.ts). Its numbers, at this game's tick:
 *
 * - **The beam**: a line under the one line rule every tick while Fire is held, 40 m, stopped by walls, the floor
 *   and the first body (a raised riot shield's plate too), on through linked portals. 6 a pulse, 16 pulses a
 *   second, to whatever it is on — 96 a second: held on an unarmoured body it kills in about a second (17 pulses,
 *   1.0 s), 1.2 s through kevlar (a quarter of each pulse is the vest's: 5 to health, 1 to the vest). It needs
 *   tracking, where a rifle needs three rounds (0.2 s): the price of a beam that does not miss while it is on.
 * - **Burns**: held on the same body 0.35 s, each pulse sets it burning (`burning` at 1, 1.2 s from the last): 8
 *   a second more, the fire on the body, the panic — and it burns on a moment after the beam leaves.
 * - **It goes where it is aimed** — no cone, no kick —, but wanders ±0.03 rad at a run (a third less crouched): walk
 *   or stand to hold it on a target at range.
 * - **Heat**: every tick heats it (224 ticks, 3.5 s of beam, lock it); what is not fired cools 0.32 a second.
 *   Locked (`overheat`: the fins glowing, the vent's steam) it fires nothing until it has cooled to 0.25, 2.3 s
 *   later. A second of beam puts 0.29 on it and a second's rest takes 0.32 off: bursts with rests as long never
 *   lock it.
 * - **The energy cell** is its magazine: 320 ticks of beam (5 s), three spare; a reload swaps the cell (2.6 s: the
 *   spent cell out of the stock's well, a fresh one in, the charge primed).
 * - 4.8 kg, a rifle's run speed (4.7 m/s: CS2's 225 units).
 * - **Bots** hold it on a target from 16 m (opening fire from 36 m), in bursts of 0.6–1.25 s, and let it cool
 *   from 0.7 to 0.3 before the next: they never let it lock (`BotHints.cool`).
 * - **Its colour**: right click turns the emitter's crystal to the next of six (its modes, LASER_MODES: emerald,
 *   crimson, cobalt, violet, amber, white-cyan), at once. A look only: the beam's glow, its light and burns take
 *   the colour (client/looks/laser/looks.ts); what it does is the same in every one.
 *
 * APPEND-ONLY, like every content list.
 */
import type { AmmoDef, ItemDef, ItemMode } from "../items/types";
import { speed } from "./arsenal/cs2";

/** The rifle's energy cell: a tick of beam a unit. Its penetration: what a beam beats of a hull's facing armour. */
export const LASER_AMMO: readonly AmmoDef[] = [{ id: "laser-cell", name: "Energy cell", penetration: 0.3 }];

/** Its colours (right click: the next one; the HUD names it). No mode changes what the beam does. */
export const LASER_MODES: readonly ItemMode[] = [
  { id: "emerald", tags: [], label: "Emerald" },
  { id: "crimson", tags: [], label: "Crimson" },
  { id: "cobalt", tags: [], label: "Cobalt" },
  { id: "violet", tags: [], label: "Violet" },
  { id: "amber", tags: [], label: "Amber" },
  { id: "white-cyan", tags: [], label: "White-cyan" },
];

export const LASER_RIFLE: ItemDef = {
  id: "laser-rifle",
  name: "Laser rifle",
  category: "heavy",
  tags: ["laser", "energy"],
  weight: 4.8,
  runSpeed: speed(225),
  drawTime: 0.9,
  stack: 1,
  droppable: true,
  aim: "chest",
  ammo: {
    types: ["laser-cell"],
    magazine: 320,
    reserve: 960,
    // The spent cell out of the stock's well (magOut), a fresh one in (magIn), the charge primed (bolt).
    reload: { kind: "mag", time: 2.6, stages: [["start", 0.2], ["magOut", 0.28], ["magIn", 0.34], ["bolt", 0.18]] },
  },
  // 224 ticks of beam (3.5 s) lock it; it frees at 0.25, 2.3 s later.
  heat: { perShot: 1 / 224, coolPerSecond: 0.32, lockAt: 1, unlockAt: 0.25 },
  fire: {
    kind: "beam",
    trigger: { press: "hold", rpm: 3840 },
    range: 40,
    damage: 6,
    pulse: 1 / 16,
    damageType: "laser",
    armourPierce: 0.75,
    burn: { after: 0.35, status: "burning", dose: 1, hold: 1.2 },
    wander: 0.03,
    heard: 20,
  },
  alt: { kind: "toggle", what: "mode", time: 0 },
  modes: LASER_MODES,
  bot: { range: 16, fireRange: 36, burst: [40, 80], role: "fight", cool: { from: 0.7, to: 0.3 } },
};

export const LASER_ITEMS: readonly ItemDef[] = [LASER_RIFLE];
