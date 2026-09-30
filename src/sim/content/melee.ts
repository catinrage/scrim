/**
 * The melee family (ROADMAP Phase 4): the machete, the chainsaw and the riot
 * shield — definitions only; what they do is the melee behaviour's
 * (sim/items/melee.ts, sim/melee/) and the shield's (sim/melee/shield.ts).
 *
 * - **Machete**: a long blade, slower and heavier than the knife, whose slash
 *   sweeps a wider, longer arc and cleaves (every body in it); its cuts bleed
 *   (the `blade` damage type). Alt: an overhead chop after a short wind-up —
 *   harder, narrower, and it dazes.
 * - **Chainsaw**: continuous. Fire opens the throttle: it revs up (its spin)
 *   and then cuts everything in front of it every pulse while held, a tank of
 *   fuel running down as it screams (its magazine: a reload refuels it). Heavy
 *   (7 kg) and slow to swing round (its turn rate), and loud: bots hear it far.
 * - **Riot shield**: worn on the arm and up while a pistol, a blade or nothing
 *   is in hand (both hands on a chainsaw lower it, as a rifle does). A plate in
 *   front covering 110°, from the shins to the top of the head (all of a
 *   crouched body): rounds stop on it, blades from the front land on it, a
 *   blast from the front reaches the body at 40 %. It takes 650 before it
 *   breaks. V — or Alt, the off hand on it — bashes: a shove and a daze. Up,
 *   its bearer moves at 80 %.
 *
 * APPEND-ONLY, like every content list.
 */
import type { AmmoDef, ItemDef, MeleeAction } from "../items/types";

/** The chainsaw's tank: two-stroke petrol, a unit a pulse of cutting. */
export const MELEE_AMMO: readonly AmmoDef[] = [{ id: "fuel", name: "Two-stroke fuel", penetration: 0 }];

/** The machete's blade: 1.35 m past the body's edge, a 1.05 rad half-arc (120° in all), swung at 1.15 m. */
const MACHETE_BLADE = { damageType: "blade", reach: 1.35, height: 1.15 } as const;

export const MACHETE: ItemDef = {
  id: "machete",
  name: "Machete",
  category: "melee",
  tags: ["blade", "machete"],
  weight: 0.9,
  runSpeed: 4.9,
  drawTime: 0.45,
  stack: 1,
  droppable: true,
  aim: "chest",
  // A wide slash that cleaves: 55 to every body in the arc (two kill an unarmoured soldier, the wounds bleed).
  fire: { kind: "melee", trigger: { press: "hold", rpm: 95 }, damage: 55, ...MACHETE_BLADE, arc: 1.05, heavy: false, cleave: true },
  // An overhead chop: 0.3 s up, then 90 straight ahead (narrower), a daze; a second to the next.
  alt: { kind: "melee", trigger: { press: "hold", rpm: 45 }, damage: 90, ...MACHETE_BLADE, arc: 0.55, heavy: true, windup: 0.3, daze: 0.55 },
  // A bot closes in and strikes from 1.5 m, centre to centre.
  bot: { range: 0, fireRange: 60, burst: [1, 1], role: "fight", reach: 1.5 },
};

/** The chainsaw's cut: the bar's teeth 0.9 m past the body's edge (1.2 m centre to centre), 0.6 rad either side, at 1 m. */
const CUT: MeleeAction = {
  kind: "melee",
  // 16 pulses a second at full revs (it will not cut short of them), 6 each: 96 a second to everything on the bar.
  trigger: { press: "hold", rpm: 960, needsSpin: true },
  damage: 6,
  damageType: "blade",
  reach: 0.9,
  arc: 0.6,
  height: 1.0,
  heavy: false,
  pulse: 1 / 16,
  cleave: true,
  // Screaming under load: bots hear it from 55 m (a gunshot 30).
  heard: 55,
};

export const CHAINSAW: ItemDef = {
  id: "chainsaw",
  name: "Chainsaw",
  category: "melee",
  tags: ["blade", "saw", "two-handed"],
  weight: 7,
  runSpeed: 4.35,
  drawTime: 0.9,
  stack: 1,
  droppable: true,
  aim: "chest",
  // A tank of fuel is its magazine: a unit a pulse, 6 s of cutting; two more tanks with it; a gas can refuels it.
  ammo: {
    types: ["fuel"],
    magazine: 100,
    reserve: 200,
    reload: { kind: "mag", time: 3.2, stages: [["start", 0.18], ["magOut", 0.22], ["magIn", 0.45], ["bolt", 0.15]] },
  },
  // Fire opens the throttle: 0.35 s to a scream, 0.7 s back to its idle; dry, the engine will not rev.
  spin: { up: 0.35, down: 0.7, by: "fire", fuel: true },
  fire: CUT,
  // 3.2 rad/s: a heavy half turn takes a second.
  turnRate: 3.2,
  // Within 7 m a bot takes it up over its guns and charges, the throttle open; it cuts from 1.35 m.
  bot: { range: 0, fireRange: 60, burst: [40, 80], role: "fight", reach: 1.35, charge: 7 },
};

/** The shield's bash: a shove with the plate, 1.1 m past the body's edge, 0.9 rad either side, a second apart. */
const BASH: MeleeAction = {
  kind: "melee",
  trigger: { press: "press", rpm: 60 },
  damage: 12,
  damageType: "melee",
  reach: 1.1,
  arc: 0.9,
  height: 1.1,
  heavy: true,
  cleave: true,
  daze: 0.8,
  push: 7.5,
};

export const RIOT_SHIELD: ItemDef = {
  id: "riot-shield",
  name: "Riot shield",
  category: "equipment",
  tags: ["shield"],
  weight: 6,
  runSpeed: 5,
  drawTime: 0,
  stack: 1,
  droppable: false,
  aim: "chest",
  worn: {
    slot: "arm",
    // 0.4 s to bring it up (V, when it is down).
    toggle: 0.4,
    passive: {
      // 110° in all, 0.45 m out, from 0.3 m (the shins) up; 650 hit points; a blast from the front at 40 %; 80 % speed.
      block: { arc: 0.96, types: ["melee", "blade"], scale: 0, hp: 650, blast: 0.4, low: 0.3, reach: 0.45, speed: 0.8 },
    },
    raisedWith: ["secondary", "melee"],
    on: true,
    lowers: ["two-handed"],
    gadget: BASH,
  },
};

export const MELEE_ITEMS: readonly ItemDef[] = [MACHETE, CHAINSAW, RIOT_SHIELD];
