/**
 * A cone's share (the backblast's cone — sim/items/backblast.ts —, a gust's, a push's): how much of what leaves a
 * point along a direction reaches a body standing somewhere in front of it. A leaf module: the forces ask it too
 * (sim/forces/forces.ts), and they are asked by half the sim.
 */
import * as smath from "../core/smath";

/** How much of its force the cone's edge keeps (its axis keeps all). */
const EDGE = 0.5;

/**
 * How hard a cone of half-angle `arc` and `length` m, from (x, y) along the unit (ux, uy), reaches a body of radius
 * `r` at (tx, ty): 1 at the end on its axis, falling off with the distance to the body's nearest point and toward the
 * cone's edge (to EDGE there); 0 outside it.
 */
export function coneShare(x: number, y: number, ux: number, uy: number, arc: number, length: number, tx: number, ty: number, r: number): number {
  const dx = tx - x;
  const dy = ty - y;
  const along = dx * ux + dy * uy;
  if (along <= -r) return 0;
  const dist = Math.max(0, smath.hypot(dx, dy) - r);
  if (dist >= length) return 0;
  // Off its axis: the angle to the body's nearest edge (0 when the axis passes through it).
  const perp = Math.abs(dx * uy - dy * ux);
  const off = smath.atan2(Math.max(0, perp - r), Math.max(along, 1e-3));
  if (off > arc) return 0;
  const across = off / arc;
  const edge = 1 - (1 - EDGE) * (across * across);
  return (1 - dist / length) * edge;
}
