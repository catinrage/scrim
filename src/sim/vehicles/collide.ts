/**
 * A hull meeting the world (docs/tracks/vehicles.md "Collisions"), after its drive moved it, in one tick:
 *
 *  - **Solids**: every tile taller than its clearance (every solid: a low wall too) and the map's edge. The hull is
 *    pushed out of each through the tile's open faces (never along a seam inside a wall: it slides along a wall
 *    smoothly) or along its own axes, deepest first; what it drove into it loses (bouncing back `bounce` of it), and a
 *    hit at a corner turns it a little — it stops, or glances off.
 *  - **Props** (barrels, palms, lamp posts: the map's circles) and emplacements' tripods: circles it cannot pass.
 *  - **Other hulls**: pushed apart by their masses (the lighter gives more), their speeds along the push shared as
 *    two bodies of those masses do; a wreck does not move.
 *  - **Soldiers**: shoved out of its way; hit faster than `runOver.speed` they are run over (crush damage by the
 *    speed; friendly fire decides for friends); one pinned against a wall stops it. Running one over is ONE blow per
 *    contact: judged by how fast the hull gains on the soldier (its speed at the contact, less what the soldier
 *    already moves away from it at), and not again until the two have come apart (`VehicleEntity.struck`, APART) — a
 *    hull pushing a soldier along does not strike it every tick.
 *
 * A crash harder than `crash.speed` hurts the hull (a `crush` blow of the speed past it), and those inside past
 * theirs; each is a `vehicleCrash` event (the client's bang, sparks and dust).
 */
import * as smath from "../../core/smath";
import { moveCircle, tileRange } from "../collision";
import type { SimContext } from "../context";
import { applyDamage } from "../damage/damage";
import { EMPLACEMENT, footprintOf } from "../seats/emplacement";
import type { EmplacementEntity } from "../seats/types";
import type { Soldier } from "../state";
import { friendly } from "../teams/teams";
import { solidBoxesNear } from "../world/blockers";
import { LAYER, type Entity } from "../world/entity";
import { kindOf } from "../world/kind-registry";
import { circleOut, FACE, obb, obbDistance, obbNearest, obbOverlap, tileOut, type Obb, type Push } from "../world/obb";
import type { VehicleDef, VehicleEntity } from "./types";
import type { Known } from "../known";

/** Passes over the solids each tick: a hull in a corner meets two faces. */
const TILE_PASSES = 4;
/** A tile push shallower than this is touching (m). */
const SLOP = 1e-6;
/** How far past touching a shoved soldier is set (m), and how deep one must still be to count as pinned. */
const CLEAR = 1e-4;
const PINNED = 0.01;
/** A scrape's friction: the sliding speed lost, a share of the speed the hit took off (Coulomb's μ). */
const SCRAPE = 0.5;
/** How much of a hit's turning push the hull takes (a hull is no billiard ball: its tyres hold it). */
const TWIST = 0.45;
/** How far clear of the hull (m) a soldier it ran over must get before it can be run over again: they have come apart. */
const APART = 0.5;

const box = obb();
const other = obb();
const p = { nx: 0, ny: 0, depth: 0 } as Push;
const near: number[] = [];
const at = { x: 0, y: 0 };
const shovePool: Obb[] = [];
const shoveBoxes: Obb[] = [];

/** The hull of vehicle `e` (of `def`) as a box, into `out`. */
export function hullOf(e: Readonly<Entity>, def: VehicleDef, out: Obb = obb()): Obb {
  out.x = e.x;
  out.y = e.y;
  out.angle = e.angle;
  out.hl = def.hull.length / 2;
  out.hw = def.hull.width / 2;
  return out;
}

/** What one tick of collisions found: the hardest crash (m/s into it) and what it was. */
export interface Crash {
  speed: number;
  x: number;
  y: number;
  what: "wall" | "prop" | "vehicle" | "soldier";
  /** The other body (a hull or a soldier), -1 a wall or a prop. */
  with: number;
}

const crash: Crash = { speed: 0, x: 0, y: 0, what: "wall", with: -1 };

/** Every collision of `e` this tick (its drive has moved it). */
export function collide(ctx: SimContext, e: VehicleEntity, def: VehicleDef): Crash {
  crash.speed = 0;
  crash.with = -1;
  hullOf(e, def, box);
  solids(ctx, e, def);
  props(ctx, e, def);
  hulls(ctx, e, def);
  soldiers(ctx, e, def);
  return crash;
}

/** A crash harder than any this tick so far: remember where and into what. */
function note(speed: number, x: number, y: number, what: Crash["what"], with_: number): void {
  if (speed <= crash.speed) return;
  crash.speed = speed;
  crash.x = x;
  crash.y = y;
  crash.what = what;
  crash.with = with_;
}

/**
 * The hull pushed out along (nx, ny) by `depth`, touching at (cx, cy): the part of its velocity into what it met goes
 * (a little of it bounces back), a scrape slows the rest, and a hit off its centre line turns it. The speed it hit at.
 */
function bounceOff(e: VehicleEntity, def: VehicleDef, nx: number, ny: number, depth: number, cx: number, cy: number): number {
  e.x += nx * depth;
  e.y += ny * depth;
  box.x = e.x;
  box.y = e.y;
  // The velocity of the hull at the contact: its own plus its turn's.
  const rx = cx - e.x;
  const ry = cy - e.y;
  const vx = e.vx - e.spin * ry;
  const vy = e.vy + e.spin * rx;
  const vn = vx * nx + vy * ny;
  if (vn >= 0) return 0;
  const impact = -vn;
  const k = (1 + def.crash.bounce) * impact;
  e.vx += nx * k;
  e.vy += ny * k;
  // A scrape along it slows the rest, as hard as it was pressed against it.
  const tx = e.vx - nx * (e.vx * nx + e.vy * ny);
  const ty = e.vy - ny * (e.vx * nx + e.vy * ny);
  const slide = smath.hypot(tx, ty);
  if (slide > 1e-9) {
    const lose = Math.min(slide, SCRAPE * k) / slide;
    e.vx -= tx * lose;
    e.vy -= ty * lose;
  }
  // Off its centre line, the push turns it (a box's inertia: m (L² + W²) / 12).
  const inertia = (def.hull.length * def.hull.length + def.hull.width * def.hull.width) / 12;
  e.spin += ((rx * ny - ry * nx) * k * TWIST) / inertia;
  return impact;
}

/** Does tile (tx, ty) stop a hull that clears `clearance`? The map's edge always does. */
const blocks = (ctx: SimContext, tx: number, ty: number, clearance: number): boolean => ctx.map.heightAt(tx, ty) > clearance;

/** Out of the solids, deepest first, a few passes (a corner has two faces). */
function solids(ctx: SimContext, e: VehicleEntity, def: VehicleDef): void {
  const cl = def.hull.clearance;
  for (let pass = 0; pass < TILE_PASSES; pass++) {
    const reach = smath.hypot(box.hl, box.hw);
    const tx0 = Math.floor(box.x - reach);
    const tx1 = Math.floor(box.x + reach);
    const ty0 = Math.floor(box.y - reach);
    const ty1 = Math.floor(box.y + reach);
    // A hull that is nowhere (its place no number) meets no solid: the loop over its tiles would never end.
    if (!tileRange(tx0, tx1, ty0, ty1)) return;
    let best = SLOP;
    let bx = 0;
    let by = 0;
    let hx = 0;
    let hy = 0;
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (!blocks(ctx, tx, ty, cl)) continue;
        const open =
          (blocks(ctx, tx - 1, ty, cl) ? 0 : FACE.W) | (blocks(ctx, tx + 1, ty, cl) ? 0 : FACE.E) | (blocks(ctx, tx, ty - 1, cl) ? 0 : FACE.N) | (blocks(ctx, tx, ty + 1, cl) ? 0 : FACE.S);
        if (!tileOut(box, tx, ty, open, p) || p.depth <= best) continue;
        best = p.depth;
        bx = p.nx;
        by = p.ny;
        // Where it touches: the hull's point nearest the tile's point nearest its centre.
        obbNearest(box, Math.min(tx + 1, Math.max(tx, box.x)), Math.min(ty + 1, Math.max(ty, box.y)), at);
        hx = at.x;
        hy = at.y;
      }
    }
    if (best <= SLOP) return;
    note(bounceOff(e, def, bx, by, best, hx, hy), hx, hy, "wall", -1);
  }
}

/** Out of the props' circles and the emplacements' tripods. */
function props(ctx: SimContext, e: VehicleEntity, def: VehicleDef): void {
  const reach = smath.hypot(box.hl, box.hw);
  for (const o of ctx.map.obstacles) {
    if (Math.abs(o.x - box.x) > reach + o.r || Math.abs(o.y - box.y) > reach + o.r) continue;
    if (!circleOut(box, o.x, o.y, o.r, p)) continue;
    // The circle's way out, turned round: the hull's.
    note(bounceOff(e, def, -p.nx, -p.ny, p.depth, o.x - p.nx * o.r, o.y - p.ny * o.r), o.x, o.y, "prop", -1);
  }
  if (ctx.world.all(EMPLACEMENT).length === 0) return;
  for (const id of ctx.world.near(box.x, box.y, reach, LAYER.Interact, near)) {
    const m = ctx.world.get(id);
    if (m?.kind !== EMPLACEMENT.id) continue;
    const f = footprintOf(m as EmplacementEntity);
    if (!circleOut(box, f.x, f.y, f.r, p)) continue;
    note(bounceOff(e, def, -p.nx, -p.ny, p.depth, f.x - p.nx * f.r, f.y - p.ny * f.r), f.x, f.y, "prop", -1);
  }
}

/** A solid box of another entity (a hull, a wreck), into `out`; false when it is none now. */
function solidOf(t: Entity, out: Obb): boolean {
  const shape = kindOf(t).body?.(t);
  if (!shape || shape.shape !== "box" || shape.open) return false;
  out.x = t.x;
  out.y = t.y;
  out.angle = t.angle;
  out.hl = shape.r;
  out.hw = shape.hw;
  return true;
}

/** Apart from the other hulls (shared by their masses) and wrecks (which do not move). */
function hulls(ctx: SimContext, e: VehicleEntity, def: VehicleDef): void {
  const reach = smath.hypot(box.hl, box.hw);
  for (const id of ctx.world.near(box.x, box.y, reach, LAYER.Blocker, near)) {
    if (id === e.id) continue;
    const t = ctx.world.get(id);
    if (!t || !solidOf(t, other) || !obbOverlap(other, box, p)) continue;
    const mass = kindOf(t).mass?.(t) ?? 0;
    const moving = t.kind === e.kind && mass > 0;
    obbNearest(box, other.x, other.y, at);
    if (!moving) {
      note(bounceOff(e, def, p.nx, p.ny, p.depth, at.x, at.y), at.x, at.y, "vehicle", t.id);
      continue;
    }
    // Two hulls: each gives by the other's share of their mass, and they share their speeds along the push.
    const share = mass / (mass + def.mass);
    e.x += p.nx * p.depth * share;
    e.y += p.ny * p.depth * share;
    t.x -= p.nx * p.depth * (1 - share);
    t.y -= p.ny * p.depth * (1 - share);
    box.x = e.x;
    box.y = e.y;
    const closing = (t.vx - e.vx) * p.nx + (t.vy - e.vy) * p.ny;
    if (closing <= 0) continue;
    // An inelastic knock (a little bounce): the momentum along the push shared.
    const j = ((1 + def.crash.bounce) * closing * def.mass * mass) / (def.mass + mass);
    e.vx += (p.nx * j) / def.mass;
    e.vy += (p.ny * j) / def.mass;
    t.vx -= (p.nx * j) / mass;
    t.vy -= (p.ny * j) / mass;
    note(closing, at.x, at.y, "vehicle", t.id);
  }
}

/** Does the vehicle's crew (its driver, else anyone in it) count `s` a friend? Nobody aboard: nobody's friend. */
function friendOf(ctx: SimContext, e: VehicleEntity, s: Soldier): boolean {
  const by = crewOrOwner(e);
  if (by < 0) return false;
  const driver = ctx.world.soldier(by);
  return driver !== undefined && driver.id !== s.id && friendly(ctx.state, driver, s);
}

/** Who drives it (else the first of its crew; -1 nobody): credited with what it hits. */
export function crewOrOwner(e: Readonly<Known<VehicleEntity>>): number {
  for (const id of e.seats) if (id >= 0) return id;
  return -1;
}

/** The soldiers it ran over that have come apart from it since (APART clear of its hull), or are dead, gone or aboard: forgotten. */
function comeApart(ctx: SimContext, e: VehicleEntity): void {
  let kept = 0;
  for (const id of e.struck) {
    const s = ctx.world.soldier(id);
    if (s && s.alive && s.seat !== e.id && obbDistance(box, s.x, s.y) - s.radius <= APART) e.struck[kept++] = id;
  }
  e.struck.length = kept;
}

/** Soldiers in its way: shoved out; run over when hit hard enough (once a contact); one pinned against a wall stops it. */
function soldiers(ctx: SimContext, e: VehicleEntity, def: VehicleDef): void {
  const reach = smath.hypot(box.hl, box.hw);
  const map = ctx.map;
  if (e.struck.length > 0) comeApart(ctx, e);
  for (const id of ctx.world.near(box.x, box.y, reach, LAYER.Body, near)) {
    const s = ctx.world.soldier(id);
    if (!s || !s.alive || s.seat === e.id) continue;
    if (!circleOut(box, s.x, s.y, s.radius, p)) continue;
    // How fast the hull comes at it where they touch.
    const cx = s.x - p.nx * s.radius;
    const cy = s.y - p.ny * s.radius;
    const closing = (e.vx - e.spin * (cy - e.y)) * p.nx + (e.vy + e.spin * (cx - e.x)) * p.ny;
    // How fast it gains on the soldier: less what the soldier already moves away from it at (carried along by the
    // hull, or running from it). The soldier's own speed toward the hull adds nothing: it is the hull that runs it over.
    const gaining = closing - Math.max(0, s.vx * p.nx + s.vy * p.ny);
    // Shoved out, carried along at the hull's speed; resolved against walls, props, other hulls, buildings, and enemy gates.
    const dx = p.nx * (p.depth + CLEAR);
    const dy = p.ny * (p.depth + CLEAR);
    if (closing > 0) {
      s.vx = e.vx;
      s.vy = e.vy;
    }
    const boxes = ctx.world.hasBlockers() ? solidBoxesNear(ctx, s.x + dx * 0.5, s.y + dy * 0.5, s.radius + p.depth + 0.5, shovePool, shoveBoxes, e.id, s) : undefined;
    const out = moveCircle(map, map.obstacles, s.x, s.y, s.radius, dx, dy, boxes);
    s.x = out.x;
    s.y = out.y;
    ctx.world.touch(s);
    // Run over: one blow a contact (not again until they have come apart), by how fast the hull gained on it.
    if (gaining > def.crash.runOver.speed && !e.struck.includes(s.id) && !(friendOf(ctx, e, s) && !ctx.state.rules.friendlyFire) && runOver(ctx, e, def, s, gaining, cx, cy)) e.struck.push(s.id);
    // Pinned against a wall (still inside the hull): the hull stops against it.
    if (s.alive && circleOut(box, s.x, s.y, s.radius, p) && p.depth > PINNED) note(bounceOff(e, def, -p.nx, -p.ny, p.depth, cx, cy), cx, cy, "soldier", s.id);
    else if (closing > 0.5) note(closing * 0.3, cx, cy, "soldier", s.id);
  }
}

/** Soldier `s` run over at `speed` m/s: a crush blow by the speed past the threshold, the driver credited. True when a blow was struck (whatever came of it). */
function runOver(ctx: SimContext, e: VehicleEntity, def: VehicleDef, s: Soldier, speed: number, x: number, y: number): boolean {
  const damage = Math.round((speed - def.crash.runOver.speed) * def.crash.runOver.perSpeed);
  if (damage <= 0) return false;
  applyDamage(ctx, s.id, {
    attackerId: crewOrOwner(e),
    source: def.id,
    damage,
    angle: smath.atan2(e.vy, e.vx),
    x,
    y,
    z: 0.9,
    distance: 0,
    type: "crush",
    penetration: 1,
    byId: e.id,
    fromAbove: false,
  });
  return true;
}
