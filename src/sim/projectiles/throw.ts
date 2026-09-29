/**
 * Throwing a grenade (PLAN §4 "Grenades"; user feedback: "only one mode, and
 * it should throw it where my mouse is ... the power is determined how far my
 * mouse is from the character").
 *
 * Every throw leaves the soldier's centre at THROW.height with the same low
 * pitch, along the aim; only its speed changes. The speed is solved with the
 * sim's own physics (`stepGrenadeBody`) on open flat ground — the map's floor
 * materials, without its walls, crates, roofs and props — so that the grenade
 * ENDS at the aim point (`Command.aimDist`, clamped to THROW.maxRange): it
 * comes to rest there, or, thrown far and still rolling when its fuse runs
 * out, goes off there. The real throw then flies the real map, so walls and
 * props deflect it naturally, and `predictArc` of the same launch (projectiles/projectile.ts
 * `throwArc`) is exactly the throw. The thrower's own motion is not added:
 * the aim point is the aim point, running or not.
 *
 * At full strength (THROW.maxSpeed) a throw peaks at 2.16 m: over crates and
 * low walls, never over a 2.2 m wall, so grenades still bank off walls
 * (PLAN §8 "Bank shot"). Pure functions; deterministic (a fixed number of
 * bisection steps).
 */
import { stepGrenadeBody, type GrenadeBody, type PhysicsMap } from "./motion-bounce";
import { TICK_DT } from "../types";

const DEG = Math.PI / 180;

export const THROW = {
  /** Launch pitch (rad) and release height (m): the one arc every throw flies. */
  pitch: 18 * DEG,
  height: 1.2,
  /** The strongest throw (m/s): it peaks at 2.16 m. */
  maxSpeed: 14,
  /** The farthest point a throw is aimed at (m); a cursor beyond it is pulled in. Every kind reaches it within its fuse. */
  maxRange: 16,
  /** Bisection steps of the speed solve (14: about 1 mm/s). */
  solveSteps: 14,
} as const;

/** Who throws, from where, and at what: the aim angle and the distance to the aim point (Command.aimDist). */
export interface Thrower {
  readonly x: number;
  readonly y: number;
  readonly aim: number;
  readonly aimDist: number;
  /** Release height (m; the crouch round): lower crouched (sim/stance.ts `throwHeight`); absent, THROW.height. */
  readonly z?: number;
}

/** Ticks until a grenade thrown now goes off: its fuse runs down one tick at a time and it goes off at 0. */
export const fuseTicks = (seconds: number): number => Math.max(0, Math.ceil(seconds / TICK_DT - 1e-9));

/** How far a throw is aimed (m): the aim distance, within [0, THROW.maxRange]. */
export const throwDistance = (aimDist: number): number => Math.min(THROW.maxRange, Math.max(0, Number.isFinite(aimDist) ? aimDist : 0));

/** The body leaving the hand at (x, y), `z` up (THROW.height), along `aim` at `speed` m/s (THROW's pitch). */
export function launchAt(x: number, y: number, aim: number, speed: number, z: number = THROW.height): GrenadeBody {
  const h = speed * Math.cos(THROW.pitch);
  return { x, y, z, vx: Math.cos(aim) * h, vy: Math.sin(aim) * h, vz: speed * Math.sin(THROW.pitch), resting: false };
}

/**
 * Where a throw at `speed` from (x, y) along `aim` ends on open flat ground
 * (m along the aim): at rest, or where it is once `seconds` (its fuse) run out.
 */
export function flatReach(map: PhysicsMap, x: number, y: number, aim: number, speed: number, seconds: number, z: number = THROW.height): number {
  return reachOn(flatGround(map), x, y, aim, speed, fuseTicks(seconds), z);
}

/**
 * The launch speed (m/s) that ends a throw `dist` m along the aim on open flat ground within `seconds`, released `z`
 * up (a crouched thrower's hand is lower: the throw is a little stronger to land in the same spot).
 */
export function throwSpeed(map: PhysicsMap, x: number, y: number, aim: number, dist: number, seconds: number, z: number = THROW.height): number {
  const flat = flatGround(map);
  const ticks = fuseTicks(seconds);
  const target = throwDistance(dist);
  if (reachOn(flat, x, y, aim, THROW.maxSpeed, ticks, z) <= target) return THROW.maxSpeed;
  let lo = 0;
  let hi: number = THROW.maxSpeed;
  for (let i = 0; i < THROW.solveSteps; i++) {
    const mid = (lo + hi) / 2;
    if (reachOn(flat, x, y, aim, mid, ticks, z) < target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** The launch of a grenade thrown at the thrower's aim point, `seconds` being its fuse, from its hand (`Thrower.z`). */
export function throwLaunch(map: PhysicsMap, t: Thrower, seconds: number): GrenadeBody {
  const z = t.z ?? THROW.height;
  return launchAt(t.x, t.y, t.aim, throwSpeed(map, t.x, t.y, t.aim, t.aimDist, seconds, z), z);
}

// ------------------------------------------------------------------ internals

function reachOn(flat: PhysicsMap, x: number, y: number, aim: number, speed: number, ticks: number, z: number): number {
  const b = launchAt(x, y, aim, speed, z);
  for (let i = 0; i < ticks && !b.resting; i++) stepGrenadeBody(flat, b);
  return (b.x - x) * Math.cos(aim) + (b.y - y) * Math.sin(aim);
}

/** The map as open flat ground: its floor materials (rolling friction), no walls, crates, roofs or props. */
function flatGround(map: PhysicsMap): PhysicsMap {
  return {
    inBounds: () => true,
    heightAt: () => 0,
    isCovered: () => false,
    wallSurface: () => "stone",
    floorSurface: (tx, ty) => map.floorSurface(tx, ty),
  };
}
