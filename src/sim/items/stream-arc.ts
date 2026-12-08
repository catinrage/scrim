/**
 * The path of a stream of burning fuel (sim/items/stream.ts; the flamethrower's look follows the same path:
 * client/systems/stream-fx.ts): from the nozzle along its direction, coming down `land` m out on flat ground, bowed
 * up over the straight line from the nozzle's height to the floor there — a parabola in the vertical plane,
 * `arcAt(action, land)` m over that line at its middle (a short stream arcs less).
 *
 * `castStream` flies one ray of it through the world, a few straight segments at a time: the first thing it meets —
 * a wall's face, the floor or a block's top it comes down on, a post (a palm's trunk, a barrel), a roof, or a body
 * (a soldier from the floor to its top, a standing dummy: sim/world/bodies.ts), reached within the stream's width
 * there. Read-only: the client casts it too (its own blobs of flame, between the sim's pulses).
 */
import * as smath from "../../core/smath";
import type { SimRead } from "../context";
import { sweepHit, sweepWorld, type SweepHit } from "../projectiles/sweep";
import { bodyTop } from "../stance";
import { friendly, type Side } from "../teams/teams";
import { segmentEnters, type BodyHit } from "../world/bodies";
import { LAYER } from "../world/entity";
import { kindOf } from "../world/kind-registry";
import type { StreamAction } from "./types";

/** Segments a ray is flown in (its bow is a parabola: eight straight runs follow it within a few centimetres). */
export const STREAM_SEGMENTS = 8;

/** What a ray ended on. */
export type StreamEnd = "ground" | "wall" | "post" | "roof" | "ceiling" | "body";

/** Where one ray of a stream ended: the point, how far it flew (m, along the floor), on what, and the normal there. */
export interface StreamRay {
  x: number;
  y: number;
  z: number;
  /** Metres from the nozzle, along the floor. */
  d: number;
  end: StreamEnd;
  /** The body it reached (-1: none). */
  body: number;
  nx: number;
  ny: number;
  nz: number;
}

/** A fresh ray record (callers keep theirs and reuse it). */
export const streamRay = (): StreamRay => ({ x: 0, y: 0, z: 0, d: 0, end: "ground", body: -1, nx: 0, ny: 0, nz: 1 });

/** How far a stream aimed `aimDist` m out (from the nozzle) comes down: between its `near` and its `range`. */
export const landOf = (action: StreamAction, aimDist: number): number =>
  Math.min(action.range, Math.max(action.near ?? 0, Number.isFinite(aimDist) ? aimDist : action.range));

/** How far a stream coming down `land` m out bows up over its straight line (m): its `arc` at full range, less closer. */
export const arcAt = (action: StreamAction, land: number): number => (action.arc ?? 0) * Math.min(1, land / action.range);

/** The stream's height `d` m out, leaving at `z0` and coming down to the floor `land` m out, bowed up `arc` m. */
export function streamZ(z0: number, d: number, land: number, arc: number): number {
  const u = land > 1e-6 ? d / land : 1;
  return z0 * (1 - u) + 4 * arc * u * (1 - u);
}

/** Its half width `d` m out (what it reaches either side of its line). */
export function streamWidth(action: StreamAction, d: number): number {
  const [w0, w1] = action.width ?? [0.05, 0.3];
  return w0 + (w1 - w0) * Math.min(1, Math.max(0, d / action.range));
}

/** Whose stream it is: the soldier credited and its team — and, poured from a mount, the entity that carries it (-1 or absent: a soldier's own hands). */
export type Poured = Side & { readonly mountId?: number };

const wall: SweepHit = sweepHit();
const hitBody: BodyHit = { id: -1, f: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0 };
const probe: BodyHit = { id: -1, f: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0 };
const soldierShape = { shape: "circle" as const, r: 0, hw: 0, z0: 0, z1: 0, profile: "soldier" };
const ids: number[] = [];

/**
 * The first body the segment from p to q, thickened by `pad`, enters that the stream of `side` reaches — a living
 * soldier other than its wielder (its friends only with friendly fire on: as a round passes them), or a standing
 * body entity (a dummy) — into `hitBody`; false if none.
 */
function firstBody(ctx: SimRead, side: Readonly<Poured>, px: number, py: number, pz: number, qx: number, qy: number, qz: number, pad: number): boolean {
  const st = ctx.state;
  const ff = st.rules.friendlyFire;
  let found = false;
  hitBody.f = Infinity;
  for (const id of ctx.world.along(px, py, qx, qy, pad, LAYER.Body, ids)) {
    const s = ctx.world.soldier(id);
    let entered = false;
    if (s) {
      if (!s.alive || s.id === side.id || (!ff && friendly(st, side, s))) continue;
      soldierShape.r = s.radius;
      soldierShape.z1 = bodyTop(s);
      entered = segmentEnters(soldierShape, s.x, s.y, 0, px, py, pz, qx, qy, qz, pad, probe);
    } else {
      // (Never what its nozzle is mounted on: a sentry's own building.)
      if (id === side.mountId) continue;
      const e = ctx.world.get(id);
      const shape = e ? kindOf(e).body?.(e) : null;
      if (!e || !shape) continue;
      entered = segmentEnters(shape, e.x, e.y, e.angle, px, py, pz, qx, qy, qz, pad, probe);
    }
    if (!entered || probe.f >= hitBody.f) continue;
    Object.assign(hitBody, probe);
    hitBody.id = id;
    found = true;
  }
  return found;
}

/**
 * Fly one ray of `action`'s stream, poured by `side` (null: bodies never stop it), from the nozzle (x0, y0, z0)
 * along `angle`, coming down `land` m out: where it ends, into `out`.
 */
export function castStream(ctx: SimRead, side: Readonly<Poured> | null, x0: number, y0: number, z0: number, angle: number, land: number, action: StreamAction, out: StreamRay): StreamRay {
  const c = smath.cos(angle);
  const s = smath.sin(angle);
  const arc = arcAt(action, land);
  let d0 = 0;
  let px = x0;
  let py = y0;
  let pz = z0;
  for (let k = 1; k <= STREAM_SEGMENTS; k++) {
    const d1 = (land * k) / STREAM_SEGMENTS;
    const qx = x0 + c * d1;
    const qy = y0 + s * d1;
    // The last point is on the floor: a hair under it, so a ray over open floor ends on it.
    const qz = k === STREAM_SEGMENTS ? -0.01 : streamZ(z0, d1, land, arc);
    const struck = sweepWorld(ctx.map, px, py, pz, qx, qy, qz, wall);
    const limit = struck ? wall.f : 1;
    const pad = streamWidth(action, (d0 + d1) / 2);
    if (side && firstBody(ctx, side, px, py, pz, qx, qy, qz, pad) && hitBody.f <= limit) {
      return put(out, hitBody.x, hitBody.y, hitBody.z, d0 + (d1 - d0) * hitBody.f, "body", hitBody.id, hitBody.nx, hitBody.ny, hitBody.nz);
    }
    if (struck) return put(out, wall.x, wall.y, Math.max(0, wall.z), d0 + (d1 - d0) * wall.f, wall.what, -1, wall.nx, wall.ny, wall.nz);
    d0 = d1;
    px = qx;
    py = qy;
    pz = qz;
  }
  return put(out, px, py, 0, land, "ground", -1, 0, 0, 1);
}

function put(out: StreamRay, x: number, y: number, z: number, d: number, end: StreamEnd, body: number, nx: number, ny: number, nz: number): StreamRay {
  out.x = x;
  out.y = y;
  out.z = z;
  out.d = d;
  out.end = end;
  out.body = body;
  out.nx = nx;
  out.ny = ny;
  out.nz = nz;
  return out;
}
