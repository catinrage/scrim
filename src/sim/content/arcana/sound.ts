/**
 * Arcana, batch 5 — sound (docs/plan/milestones/arcana.md): the Echo Bell — definitions only; every number is here.
 * What it does is the frameworks': the trigger gate, a wave and what it marks (sim/items/pulse.ts, sim/pulse.ts), the
 * hearing rule and the noise that goes through it (sim/perception/hearing.ts, sim/noise.ts), the `spotted` status and
 * the teams' sight (sim/team-sight.ts). A nod to the game's old name, and to its sister game, where sound is sight.
 *
 * - **Echo Bell** (a gadget, key 6): Fire rings it. A wave of sound leaves the ringer and its front sweeps out at
 *   12 m/s to 15 m — a second and a quarter —, **through walls**: every living enemy it passes is `spotted` for 2 s
 *   (the ringer's side sees him on its radar, a ping can ride him) and leaves an echo where he stood. The catch: the
 *   toll is a noise heard 30 m away that no wall cuts — every enemy bot that near goes to look where it was rung,
 *   every player that near sees its ring. One toll held; the next gathers in 8 s once the ring's own second is over.
 *   It hurts nobody.
 *
 * APPEND-ONLY, like every content list.
 */
import type { AmmoDef, ItemDef, PulseAction, PulseDef } from "../../items/types";
import type { ArcanaBatch } from "./index";

/** The tag every Arcana item carries (content/arcana/index.ts ARCANA_TAG; written out: that file imports this one). */
const ARCANA = "arcana";

// ------------------------------------------------------------------ the Echo Bell

/** What the bell holds: a toll a ring. It beats no armour: it is a sound. */
export const BELL_TOLL: AmmoDef = { id: "bell-toll", name: "Toll", penetration: 0 };

/** Its wave: 12 m/s out to 15 m; whoever of the ringer's enemies it passes is spotted for 2 s. */
export const ECHO_WAVE = { speed: 12, reach: 15, status: "spotted", hold: 2 } as const satisfies PulseDef;

/** m its toll is heard, walls or none: twice as far as its wave finds anyone. */
export const ECHO_HEARD = 30;

/** s a toll takes to gather again (its magazine refills by itself: an eighth of a toll a second). */
export const ECHO_GATHERS = 8;

/** A ring a press, a second apart at the least. */
export const ECHO_RING = { kind: "pulse", trigger: { press: "press", rpm: 60 }, wave: ECHO_WAVE, heard: ECHO_HEARD } as const satisfies PulseAction;

/** The bell on the gadgets' belt: a bronze hand bell, under a kilo, raised in under half a second. */
export const ECHO_BELL: ItemDef = {
  id: "echo-bell",
  name: "Echo Bell",
  category: "deployable",
  tags: ["gadget", ARCANA],
  weight: 0.9,
  runSpeed: 4.9,
  drawTime: 0.4,
  stack: 1,
  droppable: false,
  aim: "chest",
  ammo: { types: [BELL_TOLL.id], magazine: 1, reserve: 0, reload: { kind: "none" }, regen: 1 / ECHO_GATHERS },
  fire: ECHO_RING,
};

/** What the batch adds to the registries, each list in its registry's order. */
export const SOUND: ArcanaBatch = {
  id: "sound",
  ammo: [BELL_TOLL],
  items: [ECHO_BELL],
};
