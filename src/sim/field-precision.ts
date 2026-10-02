/**
 * How exactly a field need be known by those who only watch (docs/plan M8a:
 * the wire's budget): beside its group (sim/field-groups.ts) and its step
 * (sim/field-steps.ts), a field may declare a **precision** — the binary
 * places it is kept to for a client that is sent it at one (net/state-plan.ts
 * `precise`). 8 places is 1⁄256: a body's place to four millimetres.
 *
 * Nothing in the sim reads these, and nothing the sim holds is rounded: the
 * state, its hash and a replay are the server's, to the bit. A precision is
 * what a server may leave out when it tells a client of **another's** body or
 * of a thing in the world: the client's copy is then within half a step of
 * the truth, and a value that moved less than that is not sent at all.
 *
 * - A player's **own soldier** is never rounded, whatever is declared here:
 *   its prediction is reconciled against the server's state, and a rounded
 *   state would read as an error every tick.
 * - Declare one only for what is drawn or heard, never for what a rule the
 *   client runs must agree with the server on to the bit.
 * - What is whole numbers, names and switches needs none: only fractions
 *   that change all the time are worth it (a place, a speed, an aim).
 */
import type { Sighting } from "./state-parts";
import type { Soldier } from "./state";
import type { Entity } from "./world/entity";

/** Binary places for fields of `T`: any of them, none required. */
type Places<T> = { readonly [K in keyof T]?: number };

/**
 * A soldier's, as another sees it: where it stands to 4 mm and how fast to 6 cm/s (the picture draws it between two
 * ticks from both); its aim to a twentieth of a degree (a beam's end is 2 cm off at 20 m); how far it aims to 6 cm;
 * its stride, its crouch and the light on it to a sixty-fourth (a walk cycle's phase, a pose, a glow).
 */
export const SOLDIER_PRECISION: Places<Soldier> = {
  x: 8,
  y: 8,
  vx: 4,
  vy: 4,
  aim: 10,
  aimDist: 4,
  aimZ: 6,
  stride: 6,
  crouch: 6,
  lift: 8,
  exposure: 6,
  notice: 6,
  veil: 6,
};

/** Every entity's header: a thing's place to 4 mm, its speed to 6 cm/s, its turn to a quarter of a degree. */
export const ENTITY_PRECISION: Places<Entity> = { x: 8, y: 8, z: 8, vx: 4, vy: 4, vz: 4, angle: 8 };

/** Each entity kind's own, by the kind's id. */
export const KIND_PRECISION: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  pickup: { spin: 6 },
  projectile: { travelled: 6 },
};

/** A team's sighting of an enemy: the radar's dot, to 6 cm. */
export const SIGHTING_PRECISION: Places<Sighting> = { x: 4, y: 4 };

/**
 * An event's fields (sim/events.ts), by their name whatever the event: a place, a direction, a speed mean the same in
 * each. What an event says is drawn and heard once and steers nothing, so every client is told at these — its own
 * player's shot too. A field that is a whole number (an id, a tile, a count) is that number whatever is declared.
 */
export const EVENT_PRECISION: Readonly<Record<string, number>> = {
  x: 8,
  y: 8,
  z: 8,
  x0: 8,
  y0: 8,
  z0: 8,
  x1: 8,
  y1: 8,
  z1: 8,
  x2: 8,
  y2: 8,
  z2: 8,
  fromX: 8,
  fromY: 8,
  nx: 6,
  ny: 6,
  nz: 6,
  vx: 4,
  vy: 4,
  vz: 4,
  angle: 10,
  spread: 12,
  speed: 4,
  distance: 6,
};
