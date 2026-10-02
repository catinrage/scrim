/**
 * Forces as data (sim/forces/forces.ts; FORCES, by `kind`): what something that holds one does to what is round it,
 * for as long as it holds it. Content fills these shapes — a projectile's `field` (sim/projectiles/types.ts) —; code
 * never names what exerts one.
 */

/**
 * A pull toward a point: the blast push (sim/projectiles/blast-push.ts) turned round and held. It draws everything
 * within `radius` that the point reaches (the blast's rule: open lines and a little round an edge — a wall stops it, a
 * crate shields what lies behind it), whole at the point and nothing at `radius`.
 */
export interface PullForce {
  readonly kind: "pull";
  /** m: nothing farther than this from its point is drawn. */
  readonly radius: number;
  /** m/s a soldier right at it is carried toward it, on top of its own step (less with distance: a runner gets away). */
  readonly drift: number;
  /** m/s² a loose thing right at it gains toward it: a projectile of any motion, a weapon on the floor — and what only the client has: casings, chips, bodies. */
  readonly accel: number;
  /** m: inside this of its point the pull eases off to nothing (things come to it, they are not flung through it) and what is loose is slowed. */
  readonly core: number;
  /** 1/s: the share of its speed a loose thing inside the core loses a second. */
  readonly hold: number;
  /** m/s²: what lies at rest is taken up only where the pull on it beats this (the floor's grip on it), and not inside the core. */
  readonly wake: number;
  /** m: its point above what holds it (a pearl lying on the floor draws to a point a little over it). */
  readonly rise: number;
}

export type ForceDef = PullForce;
export type ForceKind = ForceDef["kind"];
