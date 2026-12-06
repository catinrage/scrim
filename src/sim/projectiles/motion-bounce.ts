/**
 * The bounce motion (foundation §3.6; today's grenade physics, PLAN §4 "they
 * bounce off the walls"): a body with a position (x, y, height z above the
 * floor) and a velocity, pulled down by gravity, moving through the tile
 * height field in `substeps` steps per tick. Its numbers are its projectile
 * definition's (a `BounceBody`: radius, gravity and `BounceDef`; today's
 * three grenades share GRENADE_BOUNCE, content/projectiles.ts). Pure
 * functions: the sim (sim/projectiles/motions.ts), `predictArc()` (the arc
 * the client draws while a grenade is held) and the tests run exactly the
 * same code.
 *
 * Each sub-step is solved exactly, event by event: the body flies its true
 * parabola to the first of (a) crossing into another tile, (b) reaching the
 * ground of its tile, (c) reaching the ceiling of a roof it is under — then
 * responds and flies on with the time left. Nothing is sampled, so it cannot
 * tunnel through a wall or slip between two blocks that touch at a corner,
 * at any speed. It is a ball of its radius: after each sub-step it is pushed
 * out of any wall it overlaps and bounces off it (slow grenades meet walls
 * that way, a whisker before their centre would reach the face).
 *
 * - A tile it crosses into blocks it when the body is below the tile's top
 *   (or off the map): a wall bounce. The normal speed reverses times
 *   `wallRestitution`; the sliding speed keeps (1 - wallFriction); the
 *   vertical speed is left to gravity. The corner rule is the hitscan's (a
 *   diagonal normal at tips and inside corners).
 * - Above a lower tile it simply flies on, so it lands on crates and low
 *   walls (their top is its ground there) and rolls off their edges.
 * - A covered tile's roof is a surface (the one roof query, sim/roofs.ts):
 *   at the roof's height or over it the body flies on over the roof, lands
 *   on it (its ground there), rolls on it and off its edge; lower, it is
 *   under the roof and bounces off its ceiling — set a hair under it, so it
 *   stays on its side. Never a solid block from the roof up. What is over
 *   a roof does not meet what stands under it (a soldier in an arcade).
 * - Floor (or top) bounce: vertical speed times `floorRestitution`; sliding
 *   speed loses Coulomb friction, floorFriction × (1 + e) × impact speed.
 *   Below `rollSpeed` it stops hopping and rolls, slowing by the surface's
 *   ROLL_FRICTION until it rests (`resting`, never moved again). Both
 *   frictions are scaled by what lies on that ground (`GroundGrip`: an ice
 *   pool leaves a fraction, so it skids and rolls on; nothing there: 1).
 * - Round props (the map's `posts`) and bodies (passed in by the sim) are
 *   upright cylinders (sim/projectiles/posts.ts), solved the same way: reaching
 *   one's rim below its top is a wall bounce off its side; above its top
 *   it flies over, lands on the top and rolls off the rim. A prop has a
 *   top, and so has a hull (its roof is ground and its sides an obstacle,
 *   like a prop's). A soldier or a dummy is as tall as its stance and
 *   gives way (`Post.yields`): one that walked into the body is let be
 *   until the body is out of it, and its top holds nothing — what comes
 *   down on it bounces there, then drops or rolls off to the ground.
 *
 * `z` is the height of the body's lowest point: 0 on the floor, the tile's
 * top on a crate.
 */
import * as smath from "../../core/smath";
import { tileRange } from "../collision";
import type { Surface } from "../map-types";
import { groundUnder, NO_ROOF, overRoof, roofAt, ROOF_SURFACE } from "../roofs";
import { TICK_DT } from "../types";
import { belowTop, insideRim, rimState, sideNormal, type Post } from "./posts";
import type { BounceDef, ProjectileDef } from "./types";

/**
 * What the bounce motion needs of a projectile (a `ProjectileDef` with its
 * `bounce` numbers is one): its radius (m: how far it keeps from wall faces),
 * gravity (m/s²) and how it bounces, rolls and rests.
 */
export interface BounceBody {
  readonly radius: number;
  readonly gravity: number;
  readonly bounce: BounceDef;
}

/**
 * How a projectile with no bounce numbers of its own tumbles once its flight
 * ends without going off (a rocket or a shell that struck before it armed: a
 * dud): heavy and dead — little bounce, much friction.
 */
export const DUD_BOUNCE: BounceDef = {
  substeps: 4,
  wallRestitution: 0.25,
  wallFriction: 0.35,
  floorRestitution: 0.2,
  floorFriction: 0.6,
  rollSpeed: 1.0,
  quietImpact: 0.4,
};

/** How far off the surface it struck a projectile goes off (m): in the open, so its blast is not inside the wall. */
export const STRIKE_GAP = 0.02;

/** Where a projectile that goes off at contact `c` is when it does: a hair off the surface (into `out`). */
export function strikePoint(c: Readonly<Pick<Contact, "x" | "y" | "z" | "nx" | "ny" | "nz">>, out: { x: number; y: number; z: number }): void {
  out.x = c.x + c.nx * STRIKE_GAP;
  out.y = c.y + c.ny * STRIKE_GAP;
  out.z = Math.max(0, c.z + c.nz * STRIKE_GAP);
}

/** The bodies made for definitions without bounce numbers (derived; the definitions are frozen and live for good). */
const duds = new WeakMap<ProjectileDef, BounceBody>();

/** A projectile as the bounce motion sees it: its own bounce numbers, or DUD_BOUNCE. */
export function bounceOf(def: ProjectileDef): BounceBody {
  if (def.bounce) return def as BounceBody;
  let body = duds.get(def);
  if (!body) {
    body = { radius: def.radius, gravity: def.gravity, bounce: DUD_BOUNCE };
    duds.set(def, body);
  }
  return body;
}

/** Rolling deceleration by surface (m/s²): sand drags, stone lets it run. */
export const ROLL_FRICTION: Readonly<Record<Surface, number>> = {
  sand: 8,
  earth: 6.5,
  stone: 4.5,
  wood: 5,
  metal: 3.5,
  cloth: 7,
  flesh: 7,
  water: 16,
};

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
  targetId?: number;
  corpse?: boolean;
}

/** What the physics needs from the map (GameMap has it all). */
export interface PhysicsMap {
  inBounds(tx: number, ty: number): boolean;
  heightAt(tx: number, ty: number): number;
  isCovered(tx: number, ty: number): boolean;
  wallSurface(tx: number, ty: number): Surface;
  floorSurface(tx: number, ty: number): Surface;
  /** Round props grenades bounce off (none when absent). */
  readonly posts?: readonly Post[];
}

/**
 * Linked portals a body may pass through (the portal gun: sim/portals/transit.ts `PortalGate`): where the body meets
 * a wall face — its centre `z` up, at (x, y) on the face's line — `pass` moves it out of a linked portal's other end
 * (its velocity turned) and says so: no bounce, it flies on with the time left.
 */
export interface Gate {
  pass(b: { x: number; y: number; vx: number; vy: number }, x: number, y: number, z: number, nx: number, ny: number, radius: number): boolean;
}

/**
 * What lies on the ground a body lands and rolls on (appended, surfaces: sim/areas/ground.ts — the sim's areas, an
 * ice pool): the share of a surface's friction left at (x, y), on ground `h` m up — a grenade skids on where it is
 * low. Absent (null): the floor's own everywhere, exactly as before.
 */
export interface GroundGrip {
  gripAt(x: number, y: number, h: number): number;
}

/** Everything a grenade can meet — the map, its props, and the bodies standing about this tick — and what it is. */
interface Scene {
  readonly map: PhysicsMap;
  readonly props: readonly Post[];
  readonly bodies: readonly Post[];
  readonly body: BounceBody;
  /** Linked portals it may pass through (null: none). */
  readonly gate: Gate | null;
  /** What lies on the ground (null: nothing: every surface grips as it does). */
  readonly grip: GroundGrip | null;
}

/** The share of its friction the ground `h` m up under `b` keeps (1: all of it). */
const gripUnder = (sc: Scene, b: Readonly<GrenadeBody>, h: number): number => (sc.grip ? sc.grip.gripAt(b.x, b.y, h) : 1);

const NO_POSTS: readonly Post[] = [];

/** Contacts loud enough to announce (`bounce` events, the predicted arc's bounce marks). */
export const isAudible = (c: Contact, bounce: BounceDef): boolean => c.speed >= bounce.quietImpact;

const Z_EPS = 1e-9;
/**
 * A top no more than this (m) over the body is level with it, no wall: the map keeps heights as float32, so the top
 * of a wall-height pillar stands 48 nm over the plane of the roof it reaches, and what rolls on the roof rolls on over it.
 */
const LEVEL_EPS = 1e-6;
/** A tie between two crossing times closer than this is a corner. */
const CORNER_EPS = 1e-12;
/** How far a body is set back off a wall face (or down off a ceiling) after a bounce (m). */
const PULL_BACK = 1e-7;
/** Events handled in one sub-step at most (a corner can take a few). */
const MAX_EVENTS = 8;

/**
 * Advance body `b` of projectile `body` by `dt` (one tick by default),
 * appending every contact to `contacts`. `bodies`: soldiers and dummies in the
 * way this tick (a body the grenade is inside of, such as its thrower's as it
 * leaves the hand, is ignored until the grenade is out of it). `grip`: what
 * lies on the ground it lands and rolls on (an ice pool: it skids on).
 */
export function stepGrenadeBody(map: PhysicsMap, b: GrenadeBody, body: BounceBody, dt = TICK_DT, contacts?: Contact[], bodies: readonly Post[] = NO_POSTS, gate: Gate | null = null, grip: GroundGrip | null = null): void {
  const scene: Scene = { map, props: map.posts ?? NO_POSTS, bodies, body, gate, grip };
  const substeps = body.bounce.substeps;
  const h = dt / substeps;
  for (let i = 0; i < substeps && !b.resting; i++) subStep(scene, b, h, contacts);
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
  /** Where it is at the end (at rest, where the time ran out, or — `struck` — where it went off). */
  end: ArcPoint;
  rested: boolean;
  /** It went off at its first contact (one that goes off on impact: `untilContact`), at `end`. */
  struck: boolean;
}

/**
 * The path projectile `body` leaving with `launch` will fly for `seconds` (its
 * fuse, say) or until it rests — or, `untilContact` (one that goes off on
 * impact: a bottle), until its first contact, where it goes off — exactly,
 * since it runs the same physics (props included; soldiers, who move, are
 * not). Pure: the client calls it every frame while a grenade is held
 * (sim/projectiles/throw.ts `throwArc`). With a `gate` (the portal gun's
 * linked pairs, a prediction's: sim/portals/transit.ts) it goes through
 * portals as the throw will; with a `grip` (the sim's ground) it skids over
 * ice as the throw will.
 */
export function predictArc(map: PhysicsMap, launch: Readonly<GrenadeBody>, body: BounceBody, seconds = 3, untilContact = false, gate: Gate | null = null, grip: GroundGrip | null = null): ArcPrediction {
  const b: GrenadeBody = { x: launch.x, y: launch.y, z: launch.z, vx: launch.vx, vy: launch.vy, vz: launch.vz, resting: launch.resting };
  const points: ArcPoint[] = [{ x: b.x, y: b.y, z: b.z }];
  const bounces: Contact[] = [];
  const contacts: Contact[] = [];
  const ticks = Math.round(seconds / TICK_DT);
  for (let i = 0; i < ticks && !b.resting; i++) {
    contacts.length = 0;
    stepGrenadeBody(map, b, body, TICK_DT, contacts, NO_POSTS, gate, grip);
    const first = contacts[0];
    if (untilContact && first) {
      const at = { x: 0, y: 0, z: 0 };
      strikePoint(first, at);
      points.push(at);
      return { points, bounces, end: at, rested: false, struck: true };
    }
    for (const c of contacts) if (isAudible(c, body.bounce)) bounces.push(c);
    points.push({ x: b.x, y: b.y, z: b.z });
  }
  return { points, bounces, end: points[points.length - 1]!, rested: b.resting, struck: false };
}

// ------------------------------------------------------------------ internals

/** Tile a coordinate is in, for a body moving with velocity v (on a boundary it belongs to the tile ahead). */
const cellOf = (p: number, v: number): number => (v < 0 ? Math.ceil(p) - 1 : Math.floor(p));

/** A tile keeps the body out at height z: below its top, or off the map (a roof is no block: the body flies on over it). */
const blocks = (map: PhysicsMap, tx: number, ty: number, z: number): boolean => !map.inBounds(tx, ty) || z < map.heightAt(tx, ty) - LEVEL_EPS;

/** What the ground of a tile is made of: a solid's top is its own material. */
const groundSurface = (map: PhysicsMap, tx: number, ty: number): Surface =>
  map.heightAt(tx, ty) > 0 ? map.wallSurface(tx, ty) : map.floorSurface(tx, ty);

interface Ground {
  h: number;
  surface: Surface;
  targetId?: number;
  corpse?: boolean;
}

/**
 * The tallest of `posts` whose top the body is over (inside its rim, at its top or above), taller than `h`; null: none.
 * The top of one that gives way (a soldier's head) is ground only to what moves up or down — it is landed on, and
 * bounced off — never to what would lie or roll there: that has nothing under it, and drops.
 */
function topUnder(posts: readonly Post[], b: Readonly<GrenadeBody>, radius: number, h: number): Post | null {
  let over: Post | null = null;
  for (const p of posts) {
    if (p.top <= h || p.top > b.z + Z_EPS || (p.yields && b.vz === 0) || !insideRim(p.x, p.y, p.r + radius, b.x, b.y, b.vx, b.vy)) continue;
    h = p.top;
    over = p;
  }
  return over;
}

/**
 * The ground under the body: its tile's (floor or top), the roof it is over (sim/roofs.ts), or the top of a prop or
 * of a body it is over (a hull's roof; a soldier's head, to what comes down on it).
 */
function groundOf(sc: Scene, b: Readonly<GrenadeBody>, cx: number, cy: number): Ground {
  const top = sc.map.heightAt(cx, cy);
  const h = groundUnder(sc.map, cx, cy, b.z);
  const prop = topUnder(sc.props, b, sc.body.radius, h);
  const over = topUnder(sc.bodies, b, sc.body.radius, prop ? prop.top : h) ?? prop;
  return over ? { h: over.top, surface: over.surface, targetId: over.targetId, corpse: over.corpse } : { h, surface: h !== top ? ROOF_SURFACE : groundSurface(sc.map, cx, cy) };
}

/**
 * Does body `b`, lying still, still have under it what it lies on — its tile's ground, a roof, a prop's top or a
 * body's (`bodies`: a hull's roof)? False once that is gone from under it (the hull drove off): it hangs in the air.
 */
export function supported(map: PhysicsMap, b: Readonly<GrenadeBody>, body: BounceBody, bodies: readonly Post[] = NO_POSTS): boolean {
  const sc: Scene = { map, props: map.posts ?? NO_POSTS, bodies, body, gate: null, grip: null };
  return b.z <= groundOf(sc, b, Math.floor(b.x), Math.floor(b.y)).h + Z_EPS;
}

const wallSurfaceOf = (map: PhysicsMap, tx: number, ty: number): Surface => (map.inBounds(tx, ty) ? map.wallSurface(tx, ty) : "stone");

function subStep(sc: Scene, b: GrenadeBody, dt: number, out?: Contact[]): void {
  const ground = groundOf(sc, b, cellOf(b.x, b.vx), cellOf(b.y, b.vy));
  if (b.vz === 0 && b.z <= ground.h + Z_EPS) {
    // Rolling: slow down by the surface's friction (as far as what lies on it lets it grip); rest when it runs out.
    const speed = smath.hypot(b.vx, b.vy);
    const next = speed - ROLL_FRICTION[ground.surface] * gripUnder(sc, b, ground.h) * dt;
    if (next <= 0) {
      b.vx = 0;
      b.vy = 0;
      b.z = ground.h;
      b.resting = true;
      return;
    }
    b.vx *= next / speed;
    b.vy *= next / speed;
  }
  let left = dt;
  for (let n = 0; n < MAX_EVENTS && left > 0; n++) left -= advance(sc, b, left, out);
  touchWalls(sc, b, out);
}

/** What ends a flight segment. */
const NONE = 0;
const CROSS = 1;
const FLOOR = 2;
const CEILING = 3;
const POST = 4;

/** Fly to the first event within `limit` seconds and respond to it. Returns the time used. */
function advance(sc: Scene, b: GrenadeBody, limit: number, out?: Contact[]): number {
  const map = sc.map;
  const cx = cellOf(b.x, b.vx);
  const cy = cellOf(b.y, b.vy);
  const floor = groundOf(sc, b, cx, cy);
  const ground = floor.h;
  const roof = roofAt(map, cx, cy);
  const rolling = b.vz === 0 && b.z <= ground + Z_EPS;
  if (rolling) b.z = ground;
  const g = rolling ? 0 : sc.body.gravity;
  let t = limit;
  let event = NONE;
  const tx = b.vx > 0 ? (cx + 1 - b.x) / b.vx : b.vx < 0 ? (cx - b.x) / b.vx : Infinity;
  const ty = b.vy > 0 ? (cy + 1 - b.y) / b.vy : b.vy < 0 ? (cy - b.y) / b.vy : Infinity;
  const tc = Math.min(tx, ty);
  if (tc <= t) {
    t = tc;
    event = CROSS;
  }
  const post = nextPost(sc, b, t);
  if (post) {
    t = post.t;
    event = POST;
  }
  if (!rolling) {
    const tf = timeToFall(Math.max(0, b.z - ground), b.vz, g);
    if (tf < t) {
      t = tf;
      event = FLOOR;
    }
    // Under a roof and rising: its ceiling.
    if (b.vz > 0 && roof !== NO_ROOF && !overRoof(roof, b.z)) {
      const tr = timeToRise(Math.max(0, roof - b.z), b.vz, g);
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
  const bounce = sc.body.bounce;
  switch (event) {
    case FLOOR:
      bounceFloor(b, bounce, floor, gripUnder(sc, b, floor.h), out);
      break;
    case POST:
      atPost(sc, b, bounce, post!.post, out);
      break;
    case CEILING:
      out?.push({ kind: "ceiling", x: b.x, y: b.y, z: roof, nx: 0, ny: 0, nz: -1, speed: b.vz, surface: ROOF_SURFACE });
      // A hair under the ceiling: still under the roof (at its height it would be over it).
      b.z = roof - PULL_BACK;
      b.vz = -b.vz * bounce.wallRestitution;
      break;
    case CROSS:
      cross(sc, b, cx, cy, tx <= ty + CORNER_EPS, ty <= tx + CORNER_EPS, out);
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

function bounceFloor(b: GrenadeBody, bounce: BounceDef, ground: Ground, grip: number, out?: Contact[]): void {
  const vin = Math.max(0, -b.vz);
  b.z = ground.h;
  out?.push({ kind: "floor", x: b.x, y: b.y, z: ground.h, nx: 0, ny: 0, nz: 1, speed: vin, surface: ground.surface, ...(ground.targetId === undefined ? {} : { targetId: ground.targetId }), ...(ground.corpse ? { corpse: true } : {}) });
  const slide = smath.hypot(b.vx, b.vy);
  if (slide > 0) {
    const k = Math.max(0, slide - bounce.floorFriction * grip * (1 + bounce.floorRestitution) * vin) / slide;
    b.vx *= k;
    b.vy *= k;
  }
  const up = vin * bounce.floorRestitution;
  b.vz = up < bounce.rollSpeed ? 0 : up;
}

/** Its centre reached a wall face with outward normal (nx, ny): through a linked portal there it passes (moved out of the other end). */
const through = (sc: Scene, b: GrenadeBody, nx: number, ny: number): boolean =>
  sc.gate !== null && sc.gate.pass(b, b.x, b.y, b.z + sc.body.radius, nx, ny, sc.body.radius);

/** On a tile boundary (x, y or both at a corner): fly on into the next tile, pass through a linked portal, or bounce off it. */
function cross(sc: Scene, b: GrenadeBody, cx: number, cy: number, onX: boolean, onY: boolean, out?: Contact[]): void {
  const map = sc.map;
  const bounce = sc.body.bounce;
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
    if (sideX && !sideY) {
      if (!through(sc, b, -sx, 0)) crossHit(b, bounce, -sx, 0, wallSurfaceOf(map, nx, cy), out);
    } else if (sideY && !sideX) {
      if (!through(sc, b, 0, -sy)) crossHit(b, bounce, 0, -sy, wallSurfaceOf(map, cx, ny), out);
    } else if (sideX || sideY || blocks(map, nx, ny, b.z)) {
      // An inside corner, or the tip of a block: the normal points back along the diagonal.
      const surface = sideX ? wallSurfaceOf(map, nx, cy) : sideY ? wallSurfaceOf(map, cx, ny) : wallSurfaceOf(map, nx, ny);
      crossHit(b, bounce, -sx * Math.SQRT1_2, -sy * Math.SQRT1_2, surface, out);
    }
    return;
  }
  if (onX && blocks(map, nx, cy, b.z)) {
    if (!through(sc, b, -sx, 0)) crossHit(b, bounce, -sx, 0, wallSurfaceOf(map, nx, cy), out);
  } else if (onY && blocks(map, cx, ny, b.z)) {
    if (!through(sc, b, 0, -sy)) crossHit(b, bounce, 0, -sy, wallSurfaceOf(map, cx, ny), out);
  }
}

/** The first rim of a prop or body the body reaches sooner than `limit` s (see projectiles/posts.ts). */
function nextPost(sc: Scene, b: GrenadeBody, limit: number): { post: Post; t: number } | null {
  const found: { post: Post | null; t: number } = { post: null, t: limit };
  const reach = smath.hypot(b.vx, b.vy) * limit + 1e-6;
  firstRim(sc, sc.props, b, reach, found);
  firstRim(sc, sc.bodies, b, reach, found);
  return found.post ? { post: found.post, t: found.t } : null;
}

const RIM = { inside: false, onRim: false, t: Infinity };

/**
 * Post `p`'s side is in the way of a body `z` up: the body is below its top — and not over a roof the post stands
 * under (sim/roofs.ts: what is over a roof does not meet what stands under it, however tall the post counts as).
 */
const sideInWay = (map: PhysicsMap, p: Post, z: number): boolean => belowTop(p, z) && !overRoof(roofAt(map, Math.floor(p.x), Math.floor(p.y)), z);

function firstRim(sc: Scene, posts: readonly Post[], b: GrenadeBody, reach: number, found: { post: Post | null; t: number }): void {
  for (const p of posts) {
    const rim = p.r + sc.body.radius;
    // Too far to reach its rim this segment (the common case): skip the quadratic.
    if (smath.hypot(b.x - p.x, b.y - p.y) - rim > reach) continue;
    rimState(p.x, p.y, rim, b.x, b.y, b.vx, b.vy, RIM);
    let at = RIM.t;
    if (RIM.inside && sideInWay(sc.map, p, b.z)) {
      // At its side moving in: now. Inside it (a body walked into the grenade): ignored until it is out.
      if (!RIM.onRim) continue;
      at = 0;
    }
    if (at < found.t) {
      found.t = at;
      found.post = p;
    }
  }
}

/** On a post's rim: below its top, bounce off its side; above it (or over the roof it stands under), fly on (over it, or off its rim). */
function atPost(sc: Scene, b: GrenadeBody, bounce: BounceDef, p: Post, out?: Contact[]): void {
  if (!sideInWay(sc.map, p, b.z)) return;
  const [nx, ny] = sideNormal(p, b.x, b.y);
  if (!bounceWall(b, bounce, nx, ny, p.x + nx * p.r, p.y + ny * p.r, p.surface, out, p.targetId, p.corpse)) return;
  b.x += nx * PULL_BACK;
  b.y += ny * PULL_BACK;
}

/** A fast body's centre reached a wall face: bounce, and step back off the face into its own tile. */
function crossHit(b: GrenadeBody, bounce: BounceDef, nx: number, ny: number, surface: Surface, out?: Contact[]): void {
  if (!bounceWall(b, bounce, nx, ny, b.x, b.y, surface, out)) return;
  b.x += nx * PULL_BACK;
  b.y += ny * PULL_BACK;
}

/**
 * Reflect off a wall with outward normal (nx, ny), touched at (px, py):
 * restitution on the normal speed, friction on the sliding speed. False if
 * the body was already moving away.
 */
function bounceWall(b: GrenadeBody, bounce: BounceDef, nx: number, ny: number, px: number, py: number, surface: Surface, out?: Contact[], targetId?: number, corpse?: boolean): boolean {
  const vn = b.vx * nx + b.vy * ny;
  if (vn >= 0) return false;
  out?.push({ kind: "wall", x: px, y: py, z: b.z, nx, ny, nz: 0, speed: -vn, surface, ...(targetId === undefined ? {} : { targetId }), ...(corpse ? { corpse: true } : {}) });
  const tx = b.vx - vn * nx;
  const ty = b.vy - vn * ny;
  const keep = 1 - bounce.wallFriction;
  b.vx = tx * keep - bounce.wallRestitution * vn * nx;
  b.vy = ty * keep - bounce.wallRestitution * vn * ny;
  return true;
}

/**
 * The body is a ball of its radius. Where it overlaps a wall taller than
 * it is high (a face, or a block's corner), push it out along the normal
 * from the closest point and bounce off that normal. Slow grenades meet walls
 * here; fast ones are caught exactly by `cross` first, so none gets through.
 */
function touchWalls(sc: Scene, b: GrenadeBody, out?: Contact[]): void {
  const map = sc.map;
  const r = sc.body.radius;
  for (let iter = 0; iter < 3; iter++) {
    let moved = touchProps(sc, b, out);
    const tx0 = Math.floor(b.x - r);
    const tx1 = Math.floor(b.x + r);
    const ty0 = Math.floor(b.y - r);
    const ty1 = Math.floor(b.y + r);
    // A body that is nowhere (its place no number) touches no wall: the loop over its tiles would never end.
    if (!tileRange(tx0, tx1, ty0, ty1)) return;
    tiles: for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (!blocks(map, tx, ty, b.z)) continue;
        const px = Math.min(tx + 1, Math.max(tx, b.x));
        const py = Math.min(ty + 1, Math.max(ty, b.y));
        let nx = b.x - px;
        let ny = b.y - py;
        const d = smath.hypot(nx, ny);
        if (d >= r) continue;
        if (d > 1e-12) {
          nx /= d;
          ny /= d;
        } else {
          [nx, ny] = exitAxis(b.x, b.y, tx, ty);
        }
        // Against a face (not a corner) where a linked portal is: it passes through, and the walls are looked at again there.
        if (sc.gate !== null && (nx === 0 || ny === 0) && sc.gate.pass(b, px, py, b.z + r, nx, ny, r)) {
          moved = true;
          break tiles;
        }
        b.x = px + nx * r;
        b.y = py + ny * r;
        bounceWall(b, sc.body.bounce, nx, ny, px, py, wallSurfaceOf(map, tx, ty), out);
        moved = true;
      }
    }
    if (!moved) break;
  }
}

/**
 * A wall push can put the ball into a prop standing close to it: push it back out off the prop's side. And out of a
 * hull (an obstacle as a prop is, whichever of the two moved into the other); a body that gives way (a soldier that
 * walked into it) is let be.
 */
function touchProps(sc: Scene, b: GrenadeBody, out?: Contact[]): boolean {
  const props = touchPosts(sc, sc.props, b, out);
  return touchPosts(sc, sc.bodies, b, out) || props;
}

function touchPosts(sc: Scene, posts: readonly Post[], b: GrenadeBody, out?: Contact[]): boolean {
  let moved = false;
  for (const p of posts) {
    if (p.yields) continue;
    const rim = p.r + sc.body.radius;
    if (smath.hypot(b.x - p.x, b.y - p.y) >= rim - 1e-9 || !sideInWay(sc.map, p, b.z)) continue;
    const [nx, ny] = sideNormal(p, b.x, b.y);
    b.x = p.x + nx * (rim + PULL_BACK);
    b.y = p.y + ny * (rim + PULL_BACK);
    bounceWall(b, sc.body.bounce, nx, ny, p.x + nx * p.r, p.y + ny * p.r, p.surface, out, p.targetId, p.corpse);
    moved = true;
  }
  return moved;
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
