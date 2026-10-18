/**
 * Throwing a grenade (PLAN §4 "Grenades"; user feedback: "only one mode, and
 * it should throw it where my mouse is ... the power is determined how far my
 * mouse is from the character"), or anything else thrown: whatever the throw
 * sends flying is a projectile definition (content/projectiles.ts) whose
 * bounce numbers and fuse the solve uses.
 *
 * Every throw leaves the soldier's centre at THROW.height along the aim.
 * Ordinary throws share a low pitch; stronger throws add horizontal speed
 * while keeping the same ceiling. The speed is solved with the
 * sim's own physics (`stepGrenadeBody`, the bounce motion) on open flat
 * ground — the map's floor materials, without its walls, crates, roofs and
 * props — so that the grenade ENDS at the aim point (`Command.aimDist`,
 * clamped to THROW.maxRange): it comes to rest there, or, thrown far and
 * still rolling when its fuse runs out, goes off there — or, one that goes
 * off on impact (a bottle), lands there. The real throw then
 * flies the real map, so walls and props deflect it naturally, and
 * `predictArc` of the same launch (`throwArc`) is exactly the throw. The
 * thrower's own motion is not added: the aim point is the aim point, running
 * or not.
 *
 * At full strength (THROW.maxSpeed) a throw peaks at 2.16 m: over crates and
 * low walls, never over a 2.2 m wall, so grenades still bank off walls
 * (PLAN §8 "Bank shot"). Pure functions; deterministic (a fixed number of
 * bisection steps).
 */
import * as smath from "../../core/smath";
import { PROJECTILES } from "../content";
import type { ProjectileId } from "../items/types";
import { TICK_DT } from "../types";
import { bounceOf, predictArc, stepGrenadeBody, strikePoint, type ArcPrediction, type BounceBody, type Contact, type Gate, type GrenadeBody, type GroundGrip, type PhysicsMap } from "./motion-bounce";
import type { ProjectileDef } from "./types";

const DEG = Math.PI / 180;

export const THROW = {
  /** Ordinary launch pitch (rad) and release height (m). */
  pitch: 18 * DEG,
  height: 1.2,
  /** The strongest throw (m/s): it peaks at 2.16 m. */
  maxSpeed: 20,
  /** The ordinary arc and solve interval; stronger throws add horizontal speed without clearing tall walls. */
  normalSpeed: 14,
  /** The farthest point a throw is aimed at (m); a cursor beyond it is pulled in. Every kind reaches it within its fuse. */
  maxRange: 24,
  /** Bisection steps of the speed solve (14: about 1 mm/s). */
  solveSteps: 14,
  /** How long a throw with no fuse is followed (s): an impact or command throwable (it ends where it rests before then). */
  maxFlight: 4,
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

/** Ticks a throw of `def` is followed: until its fuse runs out (with none, THROW.maxFlight). */
export const throwTicks = (def: ProjectileDef): number => fuseTicks(def.fuse >= 0 ? def.fuse : THROW.maxFlight);

/** A throw of `def` ends at its first contact: it goes off on impact (a bottle; thrown, it is armed as it lands). */
const endsAtContact = (def: ProjectileDef): boolean => def.trigger === "impact";

/** How far a throw is aimed (m): the aim distance, within [0, THROW.maxRange]. */
export const throwDistance = (aimDist: number): number => Math.min(THROW.maxRange, Math.max(0, Number.isFinite(aimDist) ? aimDist : 0));

/** The body leaving the hand at (x, y), `z` up (THROW.height), along `aim` at `speed` m/s, with a capped vertical launch. */
export function launchAt(x: number, y: number, aim: number, speed: number, z: number = THROW.height): GrenadeBody {
  const vz = Math.min(speed, THROW.normalSpeed) * smath.sin(THROW.pitch);
  const h = speed <= THROW.normalSpeed ? speed * smath.cos(THROW.pitch) : Math.sqrt(speed * speed - vz * vz);
  return { x, y, z, vx: smath.cos(aim) * h, vy: smath.sin(aim) * h, vz, resting: false };
}

/**
 * Where a throw of `def` at `speed` from (x, y) along `aim` ends on open flat
 * ground (m along the aim): at rest, or where it is once its fuse runs out.
 */
export function flatReach(map: PhysicsMap, x: number, y: number, aim: number, speed: number, def: ProjectileDef, z: number = THROW.height): number {
  return reachOn(flatGround(map), bounceOf(def), x, y, aim, speed, throwTicks(def), z, endsAtContact(def));
}

/**
 * The launch speed (m/s) that ends a throw of `def` `dist` m along the aim on open flat ground within its fuse,
 * released `z` up (a crouched thrower's hand is lower: the throw is a little stronger to land in the same spot).
 */
export function throwSpeed(map: PhysicsMap, x: number, y: number, aim: number, dist: number, def: ProjectileDef, z: number = THROW.height): number {
  const flat = flatGround(map);
  const body = bounceOf(def);
  const ticks = throwTicks(def);
  const contact = endsAtContact(def);
  const target = throwDistance(dist);
  if (reachOn(flat, body, x, y, aim, THROW.maxSpeed, ticks, z, contact) <= target) return THROW.maxSpeed;
  let lo = 0;
  // Preserve the ordinary arc and its solve precision; only a target beyond its reach needs the stronger interval.
  let hi: number = reachOn(flat, body, x, y, aim, THROW.normalSpeed, ticks, z, contact) >= target ? THROW.normalSpeed : THROW.maxSpeed;
  for (let i = 0; i < THROW.solveSteps; i++) {
    const mid = (lo + hi) / 2;
    if (reachOn(flat, body, x, y, aim, mid, ticks, z, contact) < target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * The launch of `def` thrown at the thrower's aim point, from its hand (`Thrower.z`). What flies by itself (its
 * `homing`: a spirit's orb) is not thrown at a point: it is let go level along the aim, at its own `launch` speed.
 */
export function throwLaunch(map: PhysicsMap, t: Thrower, def: ProjectileDef): GrenadeBody {
  const z = t.z ?? THROW.height;
  if (def.homing) return { x: t.x, y: t.y, z, vx: smath.cos(t.aim) * def.homing.launch, vy: smath.sin(t.aim) * def.homing.launch, vz: 0, resting: false };
  return launchAt(t.x, t.y, t.aim, throwSpeed(map, t.x, t.y, t.aim, t.aimDist, def, z), z);
}

/** How long the way a homing throw leaves the hand is shown (s): where it goes from there is its own to choose. */
export const HOMING_LEAD = 0.7;

/**
 * The path `projectile`, thrown now by `t` at its aim point, would fly (the
 * throw, its bounces, and where it rests or goes off — one that goes off on
 * impact, at its first contact): exactly the throw, props included
 * (soldiers, who move, are not); with a `gate` (the portal gun's linked
 * pairs) through portals too, and with a `grip` (the sim's ground:
 * sim/areas/ground.ts `groundGrip`) skidding over ice too. What the client
 * draws while one is held. (The throw itself is solved on open, dry ground:
 * ice between here and there carries it past the aim point.) What homes has
 * no arc to show: the way it leaves the hand, and no more.
 */
export function throwArc(map: PhysicsMap, t: Thrower, projectile: ProjectileId, gate: Gate | null = null, grip: GroundGrip | null = null): ArcPrediction {
  const def = PROJECTILES.get(projectile);
  // What flies by itself: only the way it leaves the hand (HOMING_LEAD s of it, straight and level).
  if (def.homing) {
    const b = throwLaunch(map, t, def);
    const points = [{ x: b.x, y: b.y, z: b.z }];
    for (let i = 1; i <= Math.round(HOMING_LEAD / TICK_DT); i++) points.push({ x: b.x + b.vx * i * TICK_DT, y: b.y + b.vy * i * TICK_DT, z: b.z });
    return { points, bounces: [], end: points[points.length - 1]!, rested: false, struck: false };
  }
  return predictArc(map, throwLaunch(map, t, def), bounceOf(def), throwTicks(def) * TICK_DT, endsAtContact(def), gate, grip);
}

// ------------------------------------------------------------------ internals

const contacts: Contact[] = [];
const struck = { x: 0, y: 0, z: 0 };

/** How far along the aim a throw ends on open ground: at rest, when its ticks run out, or (`atContact`) where it lands. */
function reachOn(flat: PhysicsMap, body: BounceBody, x: number, y: number, aim: number, speed: number, ticks: number, z: number, atContact: boolean): number {
  const b = launchAt(x, y, aim, speed, z);
  for (let i = 0; i < ticks && !b.resting; i++) {
    if (!atContact) {
      stepGrenadeBody(flat, b, body);
      continue;
    }
    contacts.length = 0;
    stepGrenadeBody(flat, b, body, TICK_DT, contacts);
    const first = contacts[0];
    if (first) {
      strikePoint(first, struck);
      return (struck.x - x) * smath.cos(aim) + (struck.y - y) * smath.sin(aim);
    }
  }
  return (b.x - x) * smath.cos(aim) + (b.y - y) * smath.sin(aim);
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
