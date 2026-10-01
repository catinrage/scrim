/**
 * Aim punch (the playtest round, docs/ROADMAP.md Phase 0b; CS2's tagging of
 * the aim): a round that hits a soldier jolts its aim — an angle
 * (`Soldier.punch`) added to the aim wherever its hands use it
 * (sim/items/wielder.ts `wielderOf`: its rounds, swings and throws), so the
 * next shots stray, a bot's as much as a player's. Nothing else turns with
 * it: not the facing its eyes and a flash judge by, not its movement.
 *
 * - Its size is the round's (`AmmoDef.punch`, per point of damage: a pistol's
 *   or an SMG's round the least, a rifle's more, a sniper's the most) times
 *   the damage the blow did (its hit zone included), halved while the soldier
 *   wears armour (CS2).
 * - Its way is away from the side the round came from: the way the round
 *   crosses the soldier's facing. A round from dead ahead (or behind) pushes
 *   the way the aim is already punched, or from rest a side seeded by the
 *   soldier and the tick.
 * - Hits add up, to PUNCH.max either way; a critically damped spring
 *   (`settlePunch`) eases it back to nothing in ~0.3 s, with no overshoot.
 *
 * Pure and deterministic (no Math.random, no clock); the client replays the
 * same spring from the `hit` events' `punch` (client/shown-punch.ts).
 */
import * as smath from "../core/smath";
import { shotJitter } from "./random";

const deg = (d: number): number => (d * Math.PI) / 180;

/** A round's punch given in degrees per point of damage (the ammunition's data), in radians per point. */
export const punchDeg = (degreesPerPoint: number): number => deg(degreesPerPoint);

export const PUNCH = {
  /** Rad per point of damage of a round whose ammunition names none (`AmmoDef.punch`): a rifle's 0.07°. */
  perPoint: deg(0.07),
  /** The most it adds up to, either way (rad): 6°. */
  max: deg(6),
  /** What of it is left while the soldier wears armour of a kind the round's damage type meets (CS2: half). */
  armour: 0.5,
  /** The spring's angular frequency (1/s): 46 % of a punch left after 0.1 s, 13 % after 0.2 s, 3 % after 0.3 s. */
  omega: 18,
  /** A round crossing the facing by less than this (|sin| of the angle between them: 3°) came from dead ahead or behind. */
  ahead: smath.sin(deg(3)),
  /** Below both (rad, rad/s) it is at rest: exactly 0 again. */
  restAngle: 1e-5,
  restRate: 1e-4,
} as const;

/** `shotJitter`'s salt for the side a round from dead ahead pushes (clear of the spread's: sim/items/spread.ts). */
export const PUNCH_SALT = 64;

/** A soldier's punch: the angle and how fast it moves (`Soldier.punch`, `punchVel`; the client's replay). */
export interface PunchSpring {
  punch: number;
  punchVel: number;
}

/**
 * The way (+1 or −1: + turns the aim from +x toward +y) a round travelling
 * along `angle` punches the aim of a soldier facing `facing` whose punch is
 * `current` now: the way it crosses the facing; from dead ahead or behind,
 * the way the punch already goes, else seeded by the soldier and the tick.
 */
export function punchSide(angle: number, facing: number, current: number, id: number, tick: number): 1 | -1 {
  const across = smath.sin(angle - facing);
  if (Math.abs(across) >= PUNCH.ahead) return across > 0 ? 1 : -1;
  if (current !== 0) return current > 0 ? 1 : -1;
  return shotJitter(id, tick, PUNCH_SALT) >= 0 ? 1 : -1;
}

/**
 * Jolt soldier `s`'s aim by a round that did `damage` travelling along
 * `angle`, `perPoint` rad per point (its ammunition's), halved when `armoured`:
 * its punch moves that much its way (`punchSide`), held to PUNCH.max. Returns
 * the change it made (rad, signed: 0 at the cap or for no damage).
 */
export function kickPunch(
  s: PunchSpring & { readonly id: number; readonly aim: number },
  perPoint: number,
  damage: number,
  angle: number,
  armoured: boolean,
  tick: number,
): number {
  const size = Math.max(0, perPoint) * Math.max(0, damage) * (armoured ? PUNCH.armour : 1);
  if (!(size > 0)) return 0;
  const before = s.punch;
  const side = punchSide(angle, s.aim, before, s.id, tick);
  s.punch = Math.max(-PUNCH.max, Math.min(PUNCH.max, before + side * size));
  return s.punch - before;
}

/**
 * `dt` seconds of the critically damped spring pulling the punch back to 0
 * (the exact solution, so any step is stable and a tick is a tick): at rest
 * it is exactly 0.
 */
export function settlePunch(p: PunchSpring, dt: number): void {
  if (p.punch === 0 && p.punchVel === 0) return;
  const w = PUNCH.omega;
  const e = smath.exp(-w * dt);
  const k = (p.punchVel + w * p.punch) * dt;
  p.punch = (p.punch + k) * e;
  p.punchVel = (p.punchVel - w * k) * e;
  if (Math.abs(p.punch) < PUNCH.restAngle && Math.abs(p.punchVel) < PUNCH.restRate) {
    p.punch = 0;
    p.punchVel = 0;
  }
}

/**
 * Add to `p` what a punch of `delta` given `age` seconds ago (on a spring at
 * rest) is now: the spring is linear, so blows add up — the client's replay
 * of a blow whose tracer has just landed (client/shown-punch.ts).
 */
export function addPunch(p: PunchSpring, delta: number, age: number): void {
  const w = PUNCH.omega;
  const t = Math.max(0, age);
  const e = smath.exp(-w * t);
  p.punch += delta * (1 + w * t) * e;
  p.punchVel -= delta * w * w * t * e;
}
