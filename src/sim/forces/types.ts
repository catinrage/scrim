/**
 * Forces as data (sim/forces/forces.ts; FORCES, by `kind`): what something that holds one does to what is round it,
 * for as long as it holds it. Content fills these shapes — a projectile's `field` (sim/projectiles/types.ts), an
 * action that leaves one standing for a moment (sim/forces/held.ts) —; code never names what exerts one.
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
  /** Loose items, projectiles and fallen bodies vanish inside this radius (m); never living players or vehicles. */
  readonly consume?: number;
}

/**
 * A push down a cone (appended, sound: a horn's scream): from its mouth along the way it faces, `arc` rad either side
 * and `radius` m long — the backblast's cone (sim/cone.ts `coneShare`: whole at the mouth on its axis, less with
 * distance and toward its edge), reaching what the mouth reaches by the blast's rule (a wall stops it). It drives
 * everything in the cone away from the mouth:
 */
export interface PushForce {
  readonly kind: "push";
  /** m its cone reaches from its mouth. */
  readonly radius: number;
  /** Half the cone's angle (rad). */
  readonly arc: number;
  /** m/s a soldier at its mouth on its axis is carried away from it, on top of its own step (less further out: a share of it). */
  readonly drift: number;
  /** m/s² a loose thing there gains away from it: a projectile of any motion, a weapon on the floor — and what only the client has loose. */
  readonly accel: number;
  /** m/s a thing on the floor at its mouth is thrown upward as the push takes it up (less further out: a share of it): it is thrown, not rolled. */
  readonly lift: number;
  /**
   * What flies into it is batted back: the speed it had toward the mouth is thrown back out, this share of it kept —
   * a grenade goes back where it came from, a rocket turns round on its own motor. 0: nothing is turned, only pushed.
   */
  readonly bat: number;
}

export type ForceDef = PullForce | PushForce;
export type ForceKind = ForceDef["kind"];
