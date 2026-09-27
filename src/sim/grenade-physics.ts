/**
 * Grenade physics (PLAN §4 "they bounce off the walls"): a body with a
 * position (x, y, height z above the floor) and a velocity, pulled down by
 * gravity, moving through the tile height field in GRENADE.substeps steps
 * per tick. Pure functions: the sim, `predictArc()` (the arc the client draws
 * while a grenade is held) and the tests run exactly the same code.
 *
 * Each sub-step is solved exactly, event by event: the body flies its true
 * parabola to the first of (a) crossing into another tile, (b) reaching the
 * ground of its tile, (c) reaching a covered tile's roof — then responds and
 * flies on with the time left. Nothing is sampled, so it cannot tunnel
 * through a wall or slip between two blocks that touch at a corner, at any
 * speed. It is a ball of GRENADE.radius: after each sub-step it is pushed
 * out of any wall it overlaps and bounces off it (slow grenades meet walls
 * that way, a whisker before their centre would reach the face).
 *
 * - A tile it crosses into blocks it when the body is below the tile's top
 *   (or above a covered tile's roof, or off the map): a wall bounce. The
 *   normal speed reverses times `wallRestitution`; the sliding speed keeps
 *   (1 - wallFriction); the vertical speed is left to gravity. The corner
 *   rule is the hitscan's (a diagonal normal at tips and inside corners).
 * - Above a lower tile it simply flies on, so it lands on crates and low
 *   walls (their top is its ground there) and rolls off their edges.
 * - Floor (or top) bounce: vertical speed times `floorRestitution`; sliding
 *   speed loses Coulomb friction, floorFriction × (1 + e) × impact speed.
 *   Below `rollSpeed` it stops hopping and rolls, slowing by the surface's
 *   ROLL_FRICTION until it rests (`resting`, never moved again).
 *
 * `z` is the height of the body's lowest point: 0 on the floor, the tile's
 * top on a crate.
 */
import { COVERED_ROOF_HEIGHT, type Surface } from "./map-types";
import { TICK_DT } from "./types";

export const GRENADE = {
  /** m/s². */
  gravity: 9.8,
  /** Body radius (m): how far it keeps from wall faces. */
  radius: 0.06,
  /** Physics steps per sim tick. */
  substeps: 4,
  /** Wall bounce: share of the normal speed kept, and share of the sliding speed lost. */
  wallRestitution: 0.5,
  wallFriction: 0.15,
  /** Floor bounce: share of the vertical speed kept, and the Coulomb friction coefficient. */
  floorRestitution: 0.35,
  floorFriction: 0.45,
  /** A bounce slower than this (m/s, vertical) ends the hopping: it rolls. */
  rollSpeed: 1.0,
  /** Contacts softer than this (m/s into the surface) make no sound (no `bounce` event). */
  quietImpact: 0.4,
} as const;

/** Rolling deceleration by surface (m/s²): sand drags, stone lets it run. */
export const ROLL_FRICTION: Readonly<Record<Surface, number>> = {
  sand: 8,
  earth: 6.5,
  stone: 4.5,
  wood: 5,
  metal: 3.5,
  cloth: 7,
  flesh: 7,
};

const DEG = Math.PI / 180;

/**
 * Throws (PLAN §4): a full throw and a short underhand lob. Released at chest
 * height, a full throw peaks at 2.16 m: over crates and low walls, never over
 * a 2.2 m wall — grenades bank off walls (PLAN §8 "Bank shot").
 */
export const THROW = {
  full: { speed: 14, pitch: 18 * DEG, height: 1.2 },
  lob: { speed: 7, pitch: 35 * DEG, height: 1.0 },
  /** Share of the thrower's own velocity the grenade carries. */
  inherit: 1,
} as const;

export interface GrenadeBody {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  resting: boolean;
}

/** A bounce: where, the surface normal (out of it), how hard (m/s into it) and what it hit. */
export interface Contact {
  kind: "wall" | "floor" | "ceiling";
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  speed: number;
  surface: Surface;
}

/** What the physics needs from the map (GameMap has it all). */
export interface PhysicsMap {
  inBounds(tx: number, ty: number): boolean;
  heightAt(tx: number, ty: number): number;
  isCovered(tx: number, ty: number): boolean;
  wallSurface(tx: number, ty: number): Surface;
  floorSurface(tx: number, ty: number): Surface;
}

/** Contacts loud enough to announce (`bounce` events, the predicted arc's bounce marks). */
export const isAudible = (c: Contact): boolean => c.speed >= GRENADE.quietImpact;

const Z_EPS = 1e-9;
/** A tie between two crossing times closer than this is a corner. */
const CORNER_EPS = 1e-12;
/** How far a body is set back off a wall face after a bounce (m). */
const PULL_BACK = 1e-7;
/** Events handled in one sub-step at most (a corner can take a few). */
const MAX_EVENTS = 8;

/** The body's velocity as it leaves the hand: aim direction, the throw's speed and pitch, plus the thrower's velocity. */
export function throwLaunch(thrower: { x: number; y: number; vx: number; vy: number; aim: number }, lob: boolean): GrenadeBody {
  const p = lob ? THROW.lob : THROW.full;
  const h = p.speed * Math.cos(p.pitch);
  return {
    x: thrower.x,
    y: thrower.y,
    z: p.height,
    vx: Math.cos(thrower.aim) * h + thrower.vx * THROW.inherit,
    vy: Math.sin(thrower.aim) * h + thrower.vy * THROW.inherit,
    vz: p.speed * Math.sin(p.pitch),
    resting: false,
  };
}

/** Advance a body by `dt` (one tick by default), appending every contact to `contacts`. */
export function stepGrenadeBody(map: PhysicsMap, b: GrenadeBody, dt = TICK_DT, contacts?: Contact[]): void {
  const h = dt / GRENADE.substeps;
  for (let i = 0; i < GRENADE.substeps && !b.resting; i++) subStep(map, b, h, contacts);
}

export interface ArcPoint {
  x: number;
  y: number;
  z: number;
}

export interface ArcPrediction {
  /** The launch point, then the body after every tick (64 per second). */
  points: ArcPoint[];
  /** Audible contacts on the way (bounce marks). */
  bounces: Contact[];
  /** Where it is at the end (at rest, or where the time ran out). */
  end: ArcPoint;
  rested: boolean;
}

/**
 * The path a grenade leaving with `launch` will fly for `seconds` (its fuse,
 * say) or until it rests — exactly, since it runs the same physics. Pure: the
 * client calls it every frame while a grenade is held
 * (`predictArc(sim.map, throwLaunch(soldier, lob), FUSE[kind])`).
 */
export function predictArc(map: PhysicsMap, launch: Readonly<GrenadeBody>, seconds = 3): ArcPrediction {
  const b: GrenadeBody = { x: launch.x, y: launch.y, z: launch.z, vx: launch.vx, vy: launch.vy, vz: launch.vz, resting: launch.resting };
  const points: ArcPoint[] = [{ x: b.x, y: b.y, z: b.z }];
  const bounces: Contact[] = [];
  const contacts: Contact[] = [];
  const ticks = Math.round(seconds / TICK_DT);
  for (let i = 0; i < ticks && !b.resting; i++) {
    contacts.length = 0;
    stepGrenadeBody(map, b, TICK_DT, contacts);
    for (const c of contacts) if (isAudible(c)) bounces.push(c);
    points.push({ x: b.x, y: b.y, z: b.z });
  }
  return { points, bounces, end: points[points.length - 1]!, rested: b.resting };
}

// ------------------------------------------------------------------ internals

/** Tile a coordinate is in, for a body moving with velocity v (on a boundary it belongs to the tile ahead). */
const cellOf = (p: number, v: number): number => (v < 0 ? Math.ceil(p) - 1 : Math.floor(p));

/** A tile keeps the body out at height z: below its top, above a covered roof, or off the map. */
function blocks(map: PhysicsMap, tx: number, ty: number, z: number): boolean {
  if (!map.inBounds(tx, ty)) return true;
  if (z < map.heightAt(tx, ty) - Z_EPS) return true;
  return map.isCovered(tx, ty) && z > COVERED_ROOF_HEIGHT + Z_EPS;
}

/** What the ground of a tile is made of: a solid's top is its own material. */
const groundSurface = (map: PhysicsMap, tx: number, ty: number): Surface =>
  map.heightAt(tx, ty) > 0 ? map.wallSurface(tx, ty) : map.floorSurface(tx, ty);

const wallSurfaceOf = (map: PhysicsMap, tx: number, ty: number): Surface => (map.inBounds(tx, ty) ? map.wallSurface(tx, ty) : "stone");

function subStep(map: PhysicsMap, b: GrenadeBody, dt: number, out?: Contact[]): void {
  const cx = cellOf(b.x, b.vx);
  const cy = cellOf(b.y, b.vy);
  if (b.vz === 0 && b.z <= map.heightAt(cx, cy) + Z_EPS) {
    // Rolling: slow down by the surface's friction; rest when it runs out.
    const speed = Math.hypot(b.vx, b.vy);
    const next = speed - ROLL_FRICTION[groundSurface(map, cx, cy)] * dt;
    if (next <= 0) {
      b.vx = 0;
      b.vy = 0;
      b.z = map.heightAt(cx, cy);
      b.resting = true;
      return;
    }
    b.vx *= next / speed;
    b.vy *= next / speed;
  }
  let left = dt;
  for (let n = 0; n < MAX_EVENTS && left > 0; n++) left -= advance(map, b, left, out);
  touchWalls(map, b, out);
}

/** What ends a flight segment. */
const NONE = 0;
const CROSS = 1;
const FLOOR = 2;
const CEILING = 3;

/** Fly to the first event within `limit` seconds and respond to it. Returns the time used. */
function advance(map: PhysicsMap, b: GrenadeBody, limit: number, out?: Contact[]): number {
  const cx = cellOf(b.x, b.vx);
  const cy = cellOf(b.y, b.vy);
  const ground = map.heightAt(cx, cy);
  const rolling = b.vz === 0 && b.z <= ground + Z_EPS;
  if (rolling) b.z = ground;
  const g = rolling ? 0 : GRENADE.gravity;
  let t = limit;
  let event = NONE;
  const tx = b.vx > 0 ? (cx + 1 - b.x) / b.vx : b.vx < 0 ? (cx - b.x) / b.vx : Infinity;
  const ty = b.vy > 0 ? (cy + 1 - b.y) / b.vy : b.vy < 0 ? (cy - b.y) / b.vy : Infinity;
  const tc = Math.min(tx, ty);
  if (tc <= t) {
    t = tc;
    event = CROSS;
  }
  if (!rolling) {
    const tf = timeToFall(Math.max(0, b.z - ground), b.vz, g);
    if (tf < t) {
      t = tf;
      event = FLOOR;
    }
    if (map.isCovered(cx, cy) && b.vz > 0) {
      const tr = timeToRise(Math.max(0, COVERED_ROOF_HEIGHT - b.z), b.vz, g);
      if (tr < t) {
        t = tr;
        event = CEILING;
      }
    }
  }
  b.x += b.vx * t;
  b.y += b.vy * t;
  b.z += b.vz * t - 0.5 * g * t * t;
  b.vz -= g * t;
  switch (event) {
    case FLOOR:
      bounceFloor(map, b, cx, cy, ground, out);
      break;
    case CEILING:
      out?.push({ kind: "ceiling", x: b.x, y: b.y, z: COVERED_ROOF_HEIGHT, nx: 0, ny: 0, nz: -1, speed: b.vz, surface: "stone" });
      b.z = COVERED_ROOF_HEIGHT;
      b.vz = -b.vz * GRENADE.wallRestitution;
      break;
    case CROSS:
      cross(map, b, cx, cy, tx <= ty + CORNER_EPS, ty <= tx + CORNER_EPS, out);
      break;
  }
  return t;
}

/** Seconds until a body `h` above the ground, rising at vz under gravity g, gets down to it. */
function timeToFall(h: number, vz: number, g: number): number {
  if (g <= 0) return Infinity;
  const root = Math.sqrt(vz * vz + 2 * g * h);
  // Two stable forms of the same root.
  if (vz > 0) return (vz + root) / g;
  const den = root - vz;
  return den > 0 ? (2 * h) / den : 0;
}

/** Seconds until a body rising at vz climbs `h`, or Infinity if gravity turns it first. */
function timeToRise(h: number, vz: number, g: number): number {
  const disc = vz * vz - 2 * g * h;
  if (vz <= 0 || disc < 0) return Infinity;
  return (2 * h) / (vz + Math.sqrt(disc));
}

function bounceFloor(map: PhysicsMap, b: GrenadeBody, cx: number, cy: number, ground: number, out?: Contact[]): void {
  const vin = Math.max(0, -b.vz);
  b.z = ground;
  out?.push({ kind: "floor", x: b.x, y: b.y, z: ground, nx: 0, ny: 0, nz: 1, speed: vin, surface: groundSurface(map, cx, cy) });
  const slide = Math.hypot(b.vx, b.vy);
  if (slide > 0) {
    const k = Math.max(0, slide - GRENADE.floorFriction * (1 + GRENADE.floorRestitution) * vin) / slide;
    b.vx *= k;
    b.vy *= k;
  }
  const up = vin * GRENADE.floorRestitution;
  b.vz = up < GRENADE.rollSpeed ? 0 : up;
}

/** On a tile boundary (x, y or both at a corner): fly on into the next tile, or bounce off it. */
function cross(map: PhysicsMap, b: GrenadeBody, cx: number, cy: number, onX: boolean, onY: boolean, out?: Contact[]): void {
  const sx = Math.sign(b.vx);
  const sy = Math.sign(b.vy);
  // Snap exactly onto the boundary, so the next tile is found without rounding doubt.
  if (onX) b.x = sx > 0 ? cx + 1 : cx;
  if (onY) b.y = sy > 0 ? cy + 1 : cy;
  const nx = cx + sx;
  const ny = cy + sy;
  if (onX && onY) {
    const sideX = blocks(map, nx, cy, b.z);
    const sideY = blocks(map, cx, ny, b.z);
    if (sideX && !sideY) crossHit(b, -sx, 0, wallSurfaceOf(map, nx, cy), out);
    else if (sideY && !sideX) crossHit(b, 0, -sy, wallSurfaceOf(map, cx, ny), out);
    else if (sideX || sideY || blocks(map, nx, ny, b.z)) {
      // An inside corner, or the tip of a block: the normal points back along the diagonal.
      const surface = sideX ? wallSurfaceOf(map, nx, cy) : sideY ? wallSurfaceOf(map, cx, ny) : wallSurfaceOf(map, nx, ny);
      crossHit(b, -sx * Math.SQRT1_2, -sy * Math.SQRT1_2, surface, out);
    }
    return;
  }
  if (onX && blocks(map, nx, cy, b.z)) crossHit(b, -sx, 0, wallSurfaceOf(map, nx, cy), out);
  else if (onY && blocks(map, cx, ny, b.z)) crossHit(b, 0, -sy, wallSurfaceOf(map, cx, ny), out);
}

/** A fast body's centre reached a wall face: bounce, and step back off the face into its own tile. */
function crossHit(b: GrenadeBody, nx: number, ny: number, surface: Surface, out?: Contact[]): void {
  if (!bounceWall(b, nx, ny, b.x, b.y, surface, out)) return;
  b.x += nx * PULL_BACK;
  b.y += ny * PULL_BACK;
}

/**
 * Reflect off a wall with outward normal (nx, ny), touched at (px, py):
 * restitution on the normal speed, friction on the sliding speed. False if
 * the body was already moving away.
 */
function bounceWall(b: GrenadeBody, nx: number, ny: number, px: number, py: number, surface: Surface, out?: Contact[]): boolean {
  const vn = b.vx * nx + b.vy * ny;
  if (vn >= 0) return false;
  out?.push({ kind: "wall", x: px, y: py, z: b.z, nx, ny, nz: 0, speed: -vn, surface });
  const tx = b.vx - vn * nx;
  const ty = b.vy - vn * ny;
  const keep = 1 - GRENADE.wallFriction;
  b.vx = tx * keep - GRENADE.wallRestitution * vn * nx;
  b.vy = ty * keep - GRENADE.wallRestitution * vn * ny;
  return true;
}

/**
 * The body is a ball of GRENADE.radius. Where it overlaps a wall taller than
 * it is high (a face, or a block's corner), push it out along the normal
 * from the closest point and bounce off that normal. Slow grenades meet walls
 * here; fast ones are caught exactly by `cross` first, so none gets through.
 */
function touchWalls(map: PhysicsMap, b: GrenadeBody, out?: Contact[]): void {
  const r = GRENADE.radius;
  for (let iter = 0; iter < 3; iter++) {
    let moved = false;
    const tx0 = Math.floor(b.x - r);
    const tx1 = Math.floor(b.x + r);
    const ty0 = Math.floor(b.y - r);
    const ty1 = Math.floor(b.y + r);
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (!blocks(map, tx, ty, b.z)) continue;
        const px = Math.min(tx + 1, Math.max(tx, b.x));
        const py = Math.min(ty + 1, Math.max(ty, b.y));
        let nx = b.x - px;
        let ny = b.y - py;
        const d = Math.hypot(nx, ny);
        if (d >= r) continue;
        if (d > 1e-12) {
          nx /= d;
          ny /= d;
        } else {
          [nx, ny] = exitAxis(b.x, b.y, tx, ty);
        }
        b.x = px + nx * r;
        b.y = py + ny * r;
        bounceWall(b, nx, ny, px, py, wallSurfaceOf(map, tx, ty), out);
        moved = true;
      }
    }
    if (!moved) break;
  }
}

/** Outward normal of the tile face nearest to a point on (or in) the tile. */
function exitAxis(x: number, y: number, tx: number, ty: number): [number, number] {
  const left = x - tx;
  const right = tx + 1 - x;
  const up = y - ty;
  const down = ty + 1 - y;
  const m = Math.min(left, right, up, down);
  if (m === left) return [-1, 0];
  if (m === right) return [1, 0];
  return m === up ? [0, -1] : [0, 1];
}
