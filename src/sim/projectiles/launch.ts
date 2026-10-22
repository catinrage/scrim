/**
 * Launching (foundation §3.6 "Launching"): a launcher's round leaves its
 * muzzle at its action's speed (sim/items/projectile.ts), and
 * `launchProjectile` puts it into the world and announces it (`launch`).
 *
 * Its pitch is its action's (`ProjectileAction.pitch`):
 * - **level** — along the aim, rising or falling toward the command's aim
 *   height when it gave one (`Command.aimZ`: a drone overhead), level from the
 *   muzzle otherwise: an RPG.
 * - **solve-low** / **solve-high** — the pitch at which it comes down on the
 *   aim point (the ground under it), solved with its own motion's flight over
 *   open flat ground, the way the throw is solved (sim/projectiles/throw.ts):
 *   the low arc (a 40 mm round) or the high one (a mortar shell dropping from
 *   above). Beyond its reach it flies its farthest arc and falls short. The
 *   real flight then flies the real map: walls and roofs are in its way.
 *
 * `aimedLaunch` is that launch from a wielder; `predictLaunch` its flight —
 * what the client draws while a launcher is aimed. Pure; deterministic (a
 * fixed number of steps).
 */
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import { TICK_DT } from "../types";
import { predictFlight, type FlightBody, type FlightPrediction, type Integrate } from "./flight";
import { MOTIONS } from "./motions";
import { trySpawnProjectile as spawnProjectile, type ProjectileEntity, type ProjectileLaunch } from "./projectile";
import type { SweepMap } from "./sweep";
import type { ProjectileDef } from "./types";

const DEG = Math.PI / 180;

export const PITCH = {
  /** The lowest and highest pitch a solved launch takes (rad): straight down at the feet, and short of straight up. */
  min: -80 * DEG,
  max: 88 * DEG,
  /** Samples of the scan for the farthest arc, then golden-section and bisection steps. */
  scan: 32,
  refine: 30,
  solve: 24,
  /** The longest flight a solve follows (s). */
  maxFlight: 60,
} as const;

/** A launch from a launcher: who fired it (-1: nobody) and from which mount (-1 or absent: its own hands). */
export interface Launch extends ProjectileLaunch {
  readonly soldierId: number;
  readonly mountId?: number;
}

/** Put a launched projectile into the world and announce it (`launch`). */
export function launchProjectile(ctx: SimContext, l: Launch): ProjectileEntity | null {
  const { soldierId, mountId, ...fields } = l;
  const p = spawnProjectile(ctx, fields);
  if (!p) return null;
  const mount = mountId !== undefined && mountId >= 0 ? { mountId } : {};
  ctx.emit("launch", { soldierId, projectileId: p.id, def: p.def, item: p.item, x: p.x, y: p.y, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz, ...mount });
  return p;
}

/** How a projectile flies through the open air: its motion's (a rocket's motor; gravity and drag). */
export const integratorOf = (def: ProjectileDef): Integrate => MOTIONS[def.motion].integrate;

/**
 * How far along the ground `def`, launched at `speed` m/s and `pitch` from
 * `z` m up, comes down through height `tz` (its chord crossing it, as the
 * sweep meets the ground); -1 if it never does within PITCH.maxFlight.
 */
export function reachAt(def: ProjectileDef, speed: number, pitch: number, z: number, tz: number): number {
  const integrate = integratorOf(def);
  const b: FlightBody = { x: 0, y: 0, z, vx: speed * smath.cos(pitch), vy: 0, vz: speed * smath.sin(pitch), bounces: 0, travelled: 0 };
  const ticks = Math.round(PITCH.maxFlight / TICK_DT);
  for (let i = 0; i < ticks; i++) {
    const x0 = b.x;
    const z0 = b.z;
    integrate(def, b, i * TICK_DT, TICK_DT, 0);
    if (z0 >= tz && b.z < tz) return x0 + ((b.x - x0) * (z0 - tz)) / (z0 - b.z);
  }
  return -1;
}

/** The pitch of `def`'s farthest arc at `speed` from `z` down to `tz`: a scan, then golden-section search round its best sample. */
export function farthestPitch(def: ProjectileDef, speed: number, z: number, tz: number): number {
  const step = (PITCH.max - PITCH.min) / PITCH.scan;
  let best = PITCH.min;
  let far = -Infinity;
  for (let i = 0; i <= PITCH.scan; i++) {
    const p = PITCH.min + i * step;
    const r = reachAt(def, speed, p, z, tz);
    if (r > far) {
      far = r;
      best = p;
    }
  }
  let lo = Math.max(PITCH.min, best - step);
  let hi = Math.min(PITCH.max, best + step);
  const g = (Math.sqrt(5) - 1) / 2;
  for (let i = 0; i < PITCH.refine; i++) {
    const a = hi - g * (hi - lo);
    const b = lo + g * (hi - lo);
    if (reachAt(def, speed, a, z, tz) >= reachAt(def, speed, b, z, tz)) hi = b;
    else lo = a;
  }
  return (lo + hi) / 2;
}

/**
 * The pitch at which `def`, launched at `speed` m/s from `z` m up, comes down
 * through height `tz` `dist` m along the ground: on the low arc or the high
 * one; beyond its reach, its farthest arc.
 */
export function solvePitch(def: ProjectileDef, speed: number, z: number, dist: number, tz: number, arc: "low" | "high"): number {
  const top = farthestPitch(def, speed, z, tz);
  if (reachAt(def, speed, top, z, tz) <= dist) return top;
  // Below the farthest arc the reach grows with the pitch, above it it shrinks.
  let lo: number = arc === "low" ? PITCH.min : top;
  let hi: number = arc === "low" ? top : PITCH.max;
  for (let i = 0; i < PITCH.solve; i++) {
    const mid = (lo + hi) / 2;
    const short = reachAt(def, speed, mid, z, tz) < dist;
    if (short === (arc === "low")) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Where a launcher aims from: its muzzle (x, y, z), its aim, the aim point's distance and — given — height. */
export interface LaunchAim {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly aim: number;
  readonly aimDist: number;
  /** The command's aim height (m; null: none — level from the muzzle). */
  readonly aimZ: number | null;
}

/** A launch body leaving the muzzle: where, how fast (the velocity carries the pitch). */
export interface LaunchBody {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
}

/** The pitch a launch of `def` at `speed` takes from `a` (its action's `pitch` rule, above); the ground under the aim point from `map`. */
export function launchPitch(map: SweepMap, def: ProjectileDef, speed: number, pitch: "level" | "solve-low" | "solve-high", a: LaunchAim): number {
  if (pitch === "level") return a.aimZ === null ? 0 : smath.atan2(a.aimZ - a.z, Math.max(a.aimDist, 0.5));
  const tx = a.x + smath.cos(a.aim) * a.aimDist;
  const ty = a.y + smath.sin(a.aim) * a.aimDist;
  const tz = map.inBounds(Math.floor(tx), Math.floor(ty)) ? map.heightAt(Math.floor(tx), Math.floor(ty)) : 0;
  return solvePitch(def, speed, a.z, a.aimDist, tz, pitch === "solve-low" ? "low" : "high");
}

/** The launch of `def` at `speed` from `a` along its aim, at its pitch rule's pitch. */
export function aimedLaunch(map: SweepMap, def: ProjectileDef, speed: number, pitch: "level" | "solve-low" | "solve-high", a: LaunchAim): LaunchBody {
  const p = launchPitch(map, def, speed, pitch, a);
  const h = speed * smath.cos(p);
  return { x: a.x, y: a.y, z: a.z, vx: smath.cos(a.aim) * h, vy: smath.sin(a.aim) * h, vz: speed * smath.sin(p) };
}

/**
 * The flight of `def` leaving with `launch` until it strikes the map (or
 * `seconds` run out): what a launcher's arc shows. A rocket's wobble is its
 * own once it flies (its id's), so its drawn path is the unwobbled one.
 */
export function predictLaunch(map: SweepMap, def: ProjectileDef, launch: LaunchBody, seconds = 8): FlightPrediction {
  return predictFlight(map, def, { ...launch, bounces: 0, travelled: 0 }, integratorOf(def), 0, seconds);
}
