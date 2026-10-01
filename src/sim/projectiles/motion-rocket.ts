/**
 * The rocket motion's flight (foundation §3.6: an RPG's rocket): for its
 * motor's `burn` seconds it pushes along its heading at `accel`, up to `top`
 * m/s, the push wobbling a little either way (`wobble` radians, swinging at
 * `wobbleRate` Hz, in a phase of its own drawn from its id: one rocket's
 * wobble never shifts another's, and a replay repeats it); then it coasts
 * like a ballistic body (gravity and drag) — less the share of gravity its
 * fins hold it up against in flight (`lift`: an RPG's rocket flies true; a
 * dud, flown by the bounce motion, falls whole). Swept like a ballistic body
 * (sim/projectiles/flight.ts), so it strikes what its path crosses at any
 * speed.
 *
 * `thrustShare` is the hook the client draws its motor by: the flame and the
 * smoke trail while it burns.
 */
import * as smath from "../../core/smath";
import { fall, type FlightBody } from "./flight";
import type { ProjectileDef } from "./types";

const TAU = Math.PI * 2;
const GOLDEN_ANGLE = 2.399963229728653;
/** The wobble's pitch swings at this multiple of its yaw's rate, so the two never line up into a plain circle. */
const PITCH_RATE = 1.37;

/** A projectile's own wobble phase (rad), from its id. */
export const wobblePhase = (id: number): number => (id * GOLDEN_ANGLE) % TAU;

/** How hard its motor pushes now, 0..1: 1 while it burns (`age` s after launch), 0 once it is spent (or for a projectile without one). */
export function thrustShare(def: ProjectileDef, age: number): number {
  return def.thrust && age < def.thrust.burn ? 1 : 0;
}

/**
 * The rocket's flight for `dt` s from `t0` s after launch: its motor's push
 * (the part of `dt` it still burns, along its heading turned by the wobble,
 * never past `top`), then gravity and drag over the whole of `dt`.
 */
export function integrateRocket(def: ProjectileDef, b: FlightBody, t0: number, dt: number, phase: number): void {
  const th = def.thrust;
  if (th && t0 < th.burn) {
    const speed = smath.hypot3(b.vx, b.vy, b.vz);
    if (speed > 1e-9 && speed < th.top) {
      let ux = b.vx / speed;
      let uy = b.vy / speed;
      let uz = b.vz / speed;
      if (th.wobble > 0) {
        const yaw = th.wobble * smath.sin(TAU * th.wobbleRate * t0 + phase);
        const pitch = th.wobble * smath.sin(TAU * th.wobbleRate * PITCH_RATE * t0 + phase * 2);
        // Turn the heading by the yaw about the vertical, then tilt it by the pitch.
        const c = smath.cos(yaw);
        const s = smath.sin(yaw);
        const hx = ux * c - uy * s;
        const hy = ux * s + uy * c;
        const h = smath.hypot(hx, hy);
        if (h > 1e-9) {
          const up = smath.atan2(uz, h) + pitch;
          ux = (hx / h) * smath.cos(up);
          uy = (hy / h) * smath.cos(up);
          uz = smath.sin(up);
        }
      }
      const dv = Math.min(th.accel * Math.min(dt, th.burn - t0), th.top - speed);
      b.vx += ux * dv;
      b.vy += uy * dv;
      b.vz += uz * dv;
    }
  }
  fall(b, dt, def.drag, def.gravity * (1 - (th?.lift ?? 0)));
}
