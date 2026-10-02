/**
 * Arcana, batch 5 — sound (docs/plan/milestones/arcana.md): the Echo Bell and the Whisper Stone — definitions only;
 * every number is here. What they do is the frameworks': the trigger gate, a wave and what it marks
 * (sim/items/pulse.ts, sim/pulse.ts), the hearing rule and the noise that goes through it
 * (sim/perception/hearing.ts, sim/noise.ts), the `spotted` status and the teams' sight (sim/team-sight.ts); the
 * throw and the bounce motion, a decoy and the sounds with no body to them that it makes (sim/decoys/decoy.ts,
 * sim/sounds.ts). A nod to the game's old name, and to its sister game, where sound is sight.
 *
 * - **Echo Bell** (a gadget, key 6): Fire rings it. A wave of sound leaves the ringer and its front sweeps out at
 *   12 m/s to 15 m — a second and a quarter —, **through walls**: every living enemy it passes is `spotted` for 2 s
 *   (the ringer's side sees him on its radar, a ping can ride him) and leaves an echo where he stood. The catch: the
 *   toll is a noise heard 30 m away that no wall cuts — every enemy bot that near goes to look where it was rung,
 *   every player that near sees its ring. One toll held; the next gathers in 8 s once the ring's own second is over.
 *   It hurts nobody.
 *
 * - **Whisper Stone** (a throwable, key 4): thrown as the grenades are, it comes to rest and speaks — the sounds of
 *   someone who is not there, for 12 s (a `decoy`: sim/decoys/decoy.ts): running footsteps to and fro past it, its
 *   thrower's own gun firing in bursts and being reloaded, in the rhythm of a man in a fight. Each is heard exactly
 *   as the real thing is — by the hearing rule, so less through a wall than in the open; through the gun's suppressor
 *   if it wears one — : enemy bots and guards go to look, enemy players see the rings of sounds they cannot put a
 *   body to. The thrower's side sees them marked as false. It hurts nobody. Two on the belt.
 *
 * APPEND-ONLY, like every content list.
 */
import type { AmmoDef, ItemDef, PulseAction, PulseDef } from "../../items/types";
import type { DecoyPayload, ProjectileDef } from "../../projectiles/types";
import { PIN_TIME, REDRAW_TIME, THROW_TIME } from "../items-legacy";
import { GRENADE_BOUNCE } from "../projectiles";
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

// ------------------------------------------------------------------ the Whisper Stone

/**
 * What it plays, for 12 s from half a second after it comes to rest, its footsteps ranging 3 m either side of it:
 * a run up, a burst, a breath, another burst, a reload, a run, a longer burst, a pause — and round again. A fight
 * as it sounds from the next room.
 */
export const WHISPER_VOICE = {
  kind: "decoy",
  life: 12,
  delay: 0.5,
  range: 3,
  script: [
    { kind: "steps", time: 1.2 },
    { kind: "shots", count: 4, time: 0.7 },
    { kind: "rest", time: 0.45 },
    { kind: "shots", count: 3, time: 0.5 },
    { kind: "reload" },
    { kind: "steps", time: 0.9 },
    { kind: "shots", count: 5, time: 0.9 },
    { kind: "rest", time: 0.7 },
  ],
} as const satisfies DecoyPayload;

/** The stone in flight: a 5 cm pebble thrown and bouncing as a grenade does; it speaks where it comes to rest (4 s after the throw at the latest). */
export const WHISPER_STONE_PROJECTILE: ProjectileDef = {
  id: "whisper-stone",
  motion: "bounce",
  radius: 0.05,
  gravity: 9.8,
  drag: 0,
  bounce: GRENADE_BOUNCE,
  fuse: 4,
  trigger: "rest-or-fuse",
  hitsBodies: false,
  tumble: 9,
  payload: WHISPER_VOICE,
};

/** The stone on the grenade belt: warmed in the palm (its pin's time), thrown, the next in hand. */
export const WHISPER_STONE: ItemDef = {
  id: "whisper-stone",
  name: "Whisper Stone",
  category: "grenade",
  tags: ["grenade", "noise", ARCANA],
  weight: 0.35,
  runSpeed: 4.9,
  drawTime: 0.4,
  stack: 2,
  droppable: false,
  aim: "floor",
  fire: { kind: "throw", projectile: WHISPER_STONE_PROJECTILE.id, pin: PIN_TIME, swing: THROW_TIME, redraw: REDRAW_TIME },
};

/** What the batch adds to the registries, each list in its registry's order. */
export const SOUND: ArcanaBatch = {
  id: "sound",
  ammo: [BELL_TOLL],
  items: [ECHO_BELL, WHISPER_STONE],
  projectiles: [WHISPER_STONE_PROJECTILE],
};
