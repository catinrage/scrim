/**
 * Swept flight (foundation §3.6): how the ballistic and rocket motions move a
 * projectile through a tick. Its motion integrates it through the air
 * (`Integrate`: gravity and drag, exactly, for the ballistic motion; the
 * rocket's motor on top); the straight path from where it was to where it
 * got is swept against the world (sim/projectiles/sweep.ts) and — when it
 * strikes bodies — the bodies in the way (sim/world/bodies.ts, through the
 * hash), so nothing tunnels at any speed. A shallow strike skips off (the
 * definition's `skip`, while its skips last) and flies on with the time left;
 * a plate that reflects throws it back (sim/melee/reflect.ts) and it flies on
 * too; the first other strike ends the tick's flight there (`FlightStop`).
 *
 * `predictFlight` runs the very same code over the map alone (no bodies): the
 * `incoming` announcement's when and where, and the arc a launcher's aim
 * would draw. Pure but for the world's bodies; deterministic.
 */
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import type { Surface } from "../map-types";
import { solidBlockersAlong } from "../world/blockers";
import { TICK_DT } from "../types";
import { bodiesAlong, type BodyHit } from "../world/bodies";
import { sweepHit, sweepWorld, type SweepMap, type SweepWhat } from "./sweep";
import type { Gate } from "./motion-bounce";
import type { Mirror } from "../melee/reflect";
import type { ProjectileDef } from "./types";

/** What swept flight moves: a point with a velocity, the skips it has made and how far it has flown (a projectile is one). */
export interface FlightBody {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Skips so far. */
  bounces: number;
  /** m flown (arming). */
  travelled: number;
}

/** How a motion moves a body through the air for `dt` s, from `t0` s after launch (`phase`: its own wobble's). */
export type Integrate = (def: ProjectileDef, b: FlightBody, t0: number, dt: number, phase: number) => void;

/** What ended a tick's flight: where, the surface's outward normal, what it was (a body: its id), and the time left. */
export interface FlightStop {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  what: SweepWhat | "body";
  surface: Surface;
  /** The body struck (-1: the world). */
  body: number;
  /** s of the tick still to fly when it struck. */
  left: number;
}

/** A skip it made on the way (for its `bounce` event): where, the normal, the surface and how hard. */
export interface FlightSkip {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  surface: Surface;
  speed: number;
}

/** A fresh stop record (callers keep one and reuse it). A function declaration: modules in an import cycle with this one make theirs as they load. */
export function flightStop(): FlightStop {
  return { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, what: "wall", surface: "stone", body: -1, left: 0 };
}

const HALF_PI = Math.PI / 2;
/** Skips in one tick at most (each is a strike; a skip needs a shallow one). */
const MAX_SKIPS = 4;
/** How far off a surface a skip sets the body (m), so the next stretch starts in the open. */
const SKIP_GAP = 1e-4;

/**
 * The ballistic motion's flight: gravity and linear drag (`def.drag` of the
 * speed lost per second), solved exactly over `dt` — so a tick or two half
 * ticks fly the same path, up to rounding.
 */
export function integrateBallistic(def: ProjectileDef, b: FlightBody, _t0: number, dt: number): void {
  fall(b, dt, def.drag, def.gravity);
}

/** Gravity `g` and linear drag `k` over `dt` s, solved exactly (the rocket motion flies with a share of gravity held off). */
export function fall(b: FlightBody, dt: number, k: number, g: number): void {
  if (k > 0) {
    const e = smath.exp(-k * dt);
    const f = (1 - e) / k;
    // Terminal speed of the fall.
    const vt = g / k;
    b.x += b.vx * f;
    b.y += b.vy * f;
    b.z += (b.vz + vt) * f - vt * dt;
    b.vx *= e;
    b.vy *= e;
    b.vz = (b.vz + vt) * e - vt;
    return;
  }
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  b.z += b.vz * dt - 0.5 * g * dt * dt;
  b.vz -= g * dt;
}

/** Armed: it has flown its arming distance and time (none: from launch). */
export const armedBy = (def: ProjectileDef, travelled: number, age: number): boolean => !def.arm || (travelled >= def.arm.distance && age >= def.arm.time);

const hit = sweepHit();
const body: BodyHit = { id: -1, f: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0 };
const start = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };

/**
 * One tick (`dt` s from `t0` s after launch) of swept flight of body `b`, a
 * projectile of `def`: it flies (`integrate`), each stretch swept against the
 * world and — with `ctx`, when it strikes bodies — the bodies in the way,
 * counting what it flies into `b.travelled`. A shallow strike skips off (into
 * `skips`) and it flies on; the first other strike stops it there: `b` at the
 * point with its velocity as it struck, and `stop` says what. Returns true
 * when it was stopped.
 */
export function sweptTick(
  map: SweepMap,
  def: ProjectileDef,
  b: FlightBody,
  t0: number,
  dt: number,
  phase: number,
  integrate: Integrate,
  ctx: SimContext | null,
  stop: FlightStop,
  skips: FlightSkip[] | null,
  gate: Gate | null = null,
  mirror: Mirror | null = null,
): boolean {
  let t = t0;
  let left = dt;
  for (let n = 0; n <= MAX_SKIPS && left > 0; n++) {
    start.x = b.x;
    start.y = b.y;
    start.z = b.z;
    start.vx = b.vx;
    start.vy = b.vy;
    start.vz = b.vz;
    integrate(def, b, t, left, phase);
    let f = 2;
    const world = sweepWorld(map, start.x, start.y, start.z, b.x, b.y, b.z, hit);
    if (world) f = hit.f;
    let struckBody = false;
    if (ctx !== null) {
      if (def.hitsBodies) {
        if (bodiesAlong(ctx, start.x, start.y, start.z, b.x, b.y, b.z, def.radius, body) && body.f < f) {
          f = body.f;
          struckBody = true;
        }
      } else if (solidBlockersAlong(ctx.world, start.x, start.y, start.z, b.x, b.y, b.z, def.radius, body) && body.f < f) {
        f = body.f;
        hit.f = body.f;
        hit.x = body.x;
        hit.y = body.y;
        hit.z = body.z;
        hit.nx = body.nx;
        hit.ny = body.ny;
        hit.nz = body.nz;
        hit.what = "post";
        hit.surface = "metal";
      }
    }
    // A plate that reflects, met before anything else on this stretch: it is thrown back off it, mirrored, and
    // flies on with the time left (sim/melee/reflect.ts).
    if (mirror !== null) {
      const fm = mirror.off(b, start, f, struckBody ? body.id : -1, def.radius);
      if (fm >= 0) {
        t += left * fm;
        left -= left * fm;
        continue;
      }
    }
    if (f > 1) {
      b.travelled += smath.hypot3(b.x - start.x, b.y - start.y, b.z - start.z);
      return false;
    }
    // Back to where it struck, with its velocity then.
    b.x = start.x + (b.x - start.x) * f;
    b.y = start.y + (b.y - start.y) * f;
    b.z = start.z + (b.z - start.z) * f;
    b.vx = start.vx + (b.vx - start.vx) * f;
    b.vy = start.vy + (b.vy - start.vy) * f;
    b.vz = start.vz + (b.vz - start.vz) * f;
    b.travelled += smath.hypot3(b.x - start.x, b.y - start.y, b.z - start.z);
    const nx = struckBody ? body.nx : hit.nx;
    const ny = struckBody ? body.ny : hit.ny;
    const nz = struckBody ? body.nz : hit.nz;
    t += left * f;
    left -= left * f;
    // A wall's face inside a linked portal's opening: it flies on out of the other end (sim/portals/transit.ts).
    if (gate !== null && !struckBody && hit.what === "wall" && nz === 0 && gate.pass(b, b.x, b.y, b.z, nx, ny, def.radius)) continue;
    const vn = b.vx * nx + b.vy * ny + b.vz * nz;
    const speed = smath.hypot3(b.vx, b.vy, b.vz);
    const skip = def.skip;
    // (An angle of a right angle or more: every strike skips — what never stops at a wall, a spirit's orb.)
    if (!struckBody && skip && b.bounces < skip.count && vn < 0 && (skip.angle >= HALF_PI || -vn < speed * smath.sin(skip.angle))) {
      // A shallow strike: it skips off, keeping `keep` of its speed, and flies on.
      skips?.push({ x: b.x, y: b.y, z: b.z, nx, ny, nz, surface: hit.surface, speed: -vn });
      b.vx = (b.vx - 2 * vn * nx) * skip.keep;
      b.vy = (b.vy - 2 * vn * ny) * skip.keep;
      b.vz = (b.vz - 2 * vn * nz) * skip.keep;
      b.x += nx * SKIP_GAP;
      b.y += ny * SKIP_GAP;
      b.z += nz * SKIP_GAP;
      b.bounces++;
      continue;
    }
    stop.x = b.x;
    stop.y = b.y;
    stop.z = b.z;
    stop.nx = nx;
    stop.ny = ny;
    stop.nz = nz;
    stop.what = struckBody ? "body" : hit.what;
    stop.surface = !struckBody ? hit.surface : ctx?.world.soldier(body.id) ? "flesh" : "cloth";
    stop.body = struckBody ? body.id : -1;
    stop.left = left;
    return true;
  }
  return false;
}

/** Where a predicted flight ends: after how long (s), where, and whether it struck (else the time ran out). */
export interface FlightPrediction {
  /** The launch point, then the body after every tick. */
  points: { x: number; y: number; z: number }[];
  t: number;
  x: number;
  y: number;
  z: number;
  struck: boolean;
}

/**
 * The flight of `def` leaving with `launch` (`age` s after its launch, its
 * wobble `phase`), for up to `seconds` or until it strikes something of the
 * map: exactly the flight (bodies, which move, are not in it). Pure.
 */
export function predictFlight(map: SweepMap, def: ProjectileDef, launch: Readonly<FlightBody>, integrate: Integrate, phase: number, seconds: number, age = 0): FlightPrediction {
  const b: FlightBody = { x: launch.x, y: launch.y, z: launch.z, vx: launch.vx, vy: launch.vy, vz: launch.vz, bounces: launch.bounces, travelled: launch.travelled };
  const points = [{ x: b.x, y: b.y, z: b.z }];
  const stop = flightStop();
  const ticks = Math.round(seconds / TICK_DT);
  for (let i = 0; i < ticks; i++) {
    const struck = sweptTick(map, def, b, age + i * TICK_DT, TICK_DT, phase, integrate, null, stop, null);
    points.push({ x: b.x, y: b.y, z: b.z });
    if (struck) return { points, t: (i + 1) * TICK_DT - stop.left, x: b.x, y: b.y, z: b.z, struck: true };
  }
  return { points, t: ticks * TICK_DT, x: b.x, y: b.y, z: b.z, struck: false };
}
