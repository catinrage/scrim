/**
 * Buildings, batch 2 (sim/content/buildings/sentries.ts): the Tesla Coil — definitions only.
 *
 * A coil that lets go at whoever comes near: the nearest enemy within 6 m of it, all round, in a clear line —
 * smoke and the dark hide nobody from it: it has no eyes to blind —, takes a bolt 0.3 s after it is made out: 16 of
 * shock (no kevlar stops it) and the taser's stun for 1.2 s. Then the current arcs on (the Stormcaller's chain:
 * sim/damage/chain.ts): to the nearest body not yet struck within 4 m of the last, with a clear line between them,
 * up to three times, each arc 60 % of the one before and a 0.75 s stun. A bolt takes its whole charge; the next
 * gathers in 2.5 s — its top glows as it does —, and whoever was stunned is numb to the next one.
 *
 * Wet ground carries a current: across rain-wet ground or a pool of water its bolt reaches up to 10.5 m and each
 * arc of its chain up to 7 m (× 1.75, by how wet the ground between them is), and a soaked body takes double.
 * Nothing restocks it and nothing empties it: it needs only its power. One a player. *Counter:* stay six metres
 * off and shoot it; dry ground; a raised shield's plate takes the bolt; come in one at a time, in the 2.5 s it gathers.
 *
 * APPEND ONLY.
 */
import type { BuildingDef } from "../../build/types";
import type { AmmoDef, ChainDef, ItemDef } from "../../items/types";
import { TICK_DT } from "../../types";
import { TURRET, WRECK } from "./sentry-armour";

/** What the coil holds: one charge, a bolt. It beats no armour (a current goes round a hull). */
export const COIL_CHARGE: AmmoDef = { id: "coil-charge", name: "Coil charge", penetration: 0 };

/** How much further its bolt and its arcs reach across wet ground (× their dry reach, where the ground is wet through). */
const WET = 1.75;
/** How far its bolt reaches over dry ground (m). */
const REACH = 6;

/** Its chain: the Stormcaller's (content/arcana/elements.ts STORM_CHAIN) — three arcs, 4 m, 60 % each, a 0.75 s stun. */
export const COIL_CHAIN = { jumps: 3, range: 4, wet: WET, keep: 0.6, stun: 0.75 } as const satisfies ChainDef;

/**
 * The coil's discharge: mounted only. A bolt a pull — a beam of one tick (sim/items/beam.ts) from its top to the body
 * it is laid on —, 16 of shock and a 1.2 s stun, then its chain. One charge, back in 2.5 s.
 */
export const COIL_BOLT: ItemDef = {
  id: "coil-bolt",
  name: "Tesla Coil",
  category: "heavy",
  tags: ["mounted", "sentry", "energy"],
  weight: 40,
  runSpeed: 1,
  drawTime: 0.3,
  stack: 1,
  droppable: false,
  aim: "chest",
  ammo: { types: [COIL_CHARGE.id], magazine: 1, reserve: 0, reload: { kind: "none" }, regen: 1 / 2.4 },
  fire: {
    kind: "beam",
    // (A bolt a pull, and no sooner than its charge is back: 0.1 s of its cycle, then 2.4 s gathering.)
    trigger: { press: "press", rpm: 600 },
    // (As far as wet ground can carry it: what it is laid on is within what the ground between them lets it reach.)
    range: REACH * WET,
    damage: 16,
    pulse: TICK_DT,
    damageType: "shock",
    stun: 1.2,
    chain: COIL_CHAIN,
    report: 18,
  },
};

export const TESLA_COIL: BuildingDef = {
  id: "tesla-coil",
  name: "Tesla Coil",
  blurb: "Its bolt stuns the nearest enemy within 6 m and arcs on. Wet ground carries it further.",
  geometry: { kind: "object", length: 0.9, width: 0.9, height: 2.1 },
  hp: 210,
  profile: TURRET.id,
  buildTime: 7,
  dismantle: 2,
  cap: 1,
  price: 2500,
  turns: 4,
  spacing: 0.8,
  power: { needs: true },
  works: [
    {
      kind: "sentry",
      // All round, and at once: its bolt leaves its top the way its target stands.
      // (`z`, `reach`: its toroid's middle and its rim.)
      mount: { item: COIL_BOLT.id, at: { x: 0, y: 0, z: 1.8 }, arc: Math.PI, turn: 60, reach: 0.32 },
      sense: { kind: "eye", range: REACH, z: 1.6, thermal: true, night: true, wet: WET },
      react: 0.3,
      linger: 0.5,
      laid: 0.08,
    },
  ],
  damaged: 0.5,
  wreck: WRECK,
};
