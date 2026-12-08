/**
 * What sets a mine off (MINE_TRIGGERS, code: by the `kind` of its
 * definition's `trigger`; sim/deployables/types.ts). Each looks, once a tick
 * while the mine is armed, for a body of its side's enemies (sim/teams/
 * teams.ts `hostile`: the owner and its friends walk over their own mines) and
 * returns the id of the first that does it — soldiers first, in roster order,
 * then entities that are bodies, in id order (the world's hash, sorted) — or
 * -1:
 *
 * - **proximity** (the bounding AP mine): a living soldier or a body standing
 *   on the ground within its radius (to the body's edge);
 * - **weight** (the AT mine): a body standing over it whose mass is at least
 *   its threshold — a soldier with everything it carries weighs a tenth of
 *   it, so only what the vehicles bring (and the tests' heavy body) sets one
 *   off;
 * - **beam** (the tripwire): a body crossing its laser — its circle over the
 *   beam's line, its band of heights round the beam's. The laser stops at the
 *   first body across it, of any side (`beamCut`): a friend standing in it
 *   shields whoever is behind, and the client draws it to there.
 */
import * as smath from "../../core/smath";
import type { SimContext, WorldRead } from "../context";
import { carriedWeight } from "../items/weight";
import { bodyTop } from "../stance";
import type { KnownEntity, KnownSoldier } from "../known";
import type { Soldier } from "../state";
import { hostile, type Side } from "../teams/teams";
import { LAYER, type BodyShape, type Entity } from "../world/entity";
import { kindOf } from "../world/kind-registry";
import { obb, obbNearest, rayObb } from "../world/obb";
import type { BeamTrigger, MineEntity, MineTrigger, MineTriggerKind, ProximityTrigger, WeightTrigger } from "./types";

/** A soldier's own mass (kg), before what it carries. */
export const SOLDIER_MASS = 80;
/** A body whose band starts higher than this over the mine's ground is not standing on the ground (a drone overhead). */
const ON_GROUND = 1;
/** How far past its trigger's reach a body's centre can be and still be met (m): the widest body. */
const BODY_PAD = 3;

/** How heavy a soldier or an entity is (kg): a soldier and its load; an entity its kind's `mass` (0 without one). */
export function massOf(thing: Soldier | Entity): number {
  if ("items" in thing) return SOLDIER_MASS + carriedWeight(thing);
  return kindOf(thing).mass?.(thing) ?? 0;
}

/** The side a mine fights for: its owner and its team. */
const sideOf = (m: MineEntity): Side => ({ id: m.owner, team: m.team });

type Trigger<T extends MineTrigger> = (ctx: SimContext, m: MineEntity, t: T) => number;

const ids: number[] = [];

const hull = obb();
const nearest = { x: 0, y: 0 };

/**
 * The first body of the mine's enemies, soldiers first, for which `meets` says yes (its shape: a soldier's is its
 * circle and stance). A box (appended, Phase 8: a vehicle's hull) is met as its point nearest the mine, of radius 0.
 */
function firstHostile(ctx: SimContext, m: MineEntity, found: readonly number[], meets: (x: number, y: number, r: number, z0: number, z1: number, body: Soldier | Entity) => boolean): number {
  const st = ctx.state;
  const side = sideOf(m);
  for (const id of found) {
    const s = ctx.world.soldier(id);
    if (s && s.alive && hostile(st, side, s) && meets(s.x, s.y, s.radius, s.lift, s.lift + bodyTop(s), s)) return s.id;
  }
  for (const id of found) {
    if (ctx.world.soldier(id) || id === m.id) continue;
    const e = ctx.world.get(id);
    if (!e) continue;
    const shape: BodyShape | null | undefined = kindOf(e).body?.(e);
    if (!shape || !hostile(st, side, { id: e.owner, team: e.team })) continue;
    if (shape.shape === "box") {
      hull.x = e.x;
      hull.y = e.y;
      hull.angle = e.angle;
      hull.hl = shape.r;
      hull.hw = shape.hw;
      obbNearest(hull, m.x, m.y, nearest);
      if (meets(nearest.x, nearest.y, 0, shape.z0, shape.z1, e)) return e.id;
    } else if (meets(e.x, e.y, shape.r, shape.z0, shape.z1, e)) return e.id;
  }
  return -1;
}

/** A body on the ground within the radius (to its edge). */
const proximity: Trigger<ProximityTrigger> = (ctx, m, t) => {
  const found = ctx.world.near(m.x, m.y, t.radius + BODY_PAD, LAYER.Body, ids);
  return firstHostile(ctx, m, found, (x, y, r, z0) => z0 <= m.z + ON_GROUND && smath.hypot(x - m.x, y - m.y) - r <= t.radius);
};

/** A heavy body over it: its footprint covers the mine, and it weighs at least the threshold. */
const weight: Trigger<WeightTrigger> = (ctx, m, t) => {
  const found = ctx.world.near(m.x, m.y, BODY_PAD, LAYER.Body, ids);
  return firstHostile(ctx, m, found, (x, y, r, z0, _z1, body) => z0 <= m.z + ON_GROUND && smath.hypot(x - m.x, y - m.y) <= r && massOf(body) >= t.mass);
};

/** The first body across the beam (any side's: one in front shields what is behind) — set it off if it is an enemy. */
const beam: Trigger<BeamTrigger> = (ctx, m) => {
  const id = beamCut(ctx.world, m, cut).id;
  if (id < 0) return -1;
  const s = ctx.world.soldier(id);
  const e = s ? undefined : ctx.world.get(id);
  return hostile(ctx.state, sideOf(m), s ?? { id: e!.owner, team: e!.team }) ? id : -1;
};

/** Where a tripwire's beam is cut: the body across it nearest its lens (id -1: none), and how far out (m; the whole beam when none). */
export interface BeamCut {
  id: number;
  t: number;
}

/** What `beamCut` needs of a mine: where its lens is, which way its beam runs (a unit vector) and how far. */
type BeamOf = Pick<MineEntity, "id" | "x" | "y" | "z" | "nx" | "ny" | "beam">;

/** Where a body is met: (x, y) and facing as the store has it; the client moves them to where its picture has the body. */
export type BodyPlace = { x: number; y: number; angle: number };

const cut: BeamCut = { id: -1, t: 0 };
const span = { enter: 0, exit: 0 };
const place: BodyPlace = { x: 0, y: 0, angle: 0 };

/**
 * Where `m`'s beam stops short of its wall: at the first body across it — a living soldier (its circle) or an entity
 * that is a body (its circle or box) — in its band of heights round the beam's, nearest the lens; on a tie a soldier
 * first, in roster order, then entities in id order. `at` (a client's) moves each body to where it is drawn.
 */
export function beamCut(world: Pick<WorldRead, "along" | "get" | "soldier">, m: BeamOf, out: BeamCut, at?: (body: KnownSoldier | KnownEntity, place: BodyPlace) => void): BeamCut {
  out.id = -1;
  out.t = Math.max(0, m.beam);
  if (m.beam <= 0) return out;
  const found = world.along(m.x, m.y, m.x + m.nx * m.beam, m.y + m.ny * m.beam, BODY_PAD, LAYER.Body, ids);
  let best = Infinity;
  for (const id of found) {
    const s = world.soldier(id);
    if (!s || !s.alive || m.z < s.lift || m.z > s.lift + bodyTop(s)) continue;
    placeAt(s, s.x, s.y, 0, at);
    const t = circleEntry(m, place.x, place.y, s.radius);
    if (t < best) {
      best = t;
      out.id = s.id;
    }
  }
  for (const id of found) {
    if (id === m.id || world.soldier(id)) continue;
    const e = world.get(id);
    if (!e) continue;
    const shape: BodyShape | null | undefined = kindOf(e).body?.(e);
    if (!shape || m.z < shape.z0 || m.z > shape.z1) continue;
    placeAt(e, e.x, e.y, e.angle, at);
    let t = Infinity;
    if (shape.shape === "box") {
      hull.x = place.x;
      hull.y = place.y;
      hull.angle = place.angle;
      hull.hl = shape.r;
      hull.hw = shape.hw;
      if (rayObb(hull, m.x, m.y, m.nx, m.ny, span)) t = span.enter;
    } else t = circleEntry(m, place.x, place.y, shape.r);
    if (t < best) {
      best = t;
      out.id = e.id;
    }
  }
  if (best > m.beam) out.id = -1;
  else out.t = best;
  return out;
}

function placeAt(body: KnownSoldier | KnownEntity, x: number, y: number, angle: number, at: ((body: KnownSoldier | KnownEntity, place: BodyPlace) => void) | undefined): void {
  place.x = x;
  place.y = y;
  place.angle = angle;
  at?.(body, place);
}

/** How far out along `m`'s beam (from its lens, never behind it) it enters the circle of radius `r` at (x, y); Infinity: it misses it. */
function circleEntry(m: BeamOf, x: number, y: number, r: number): number {
  const px = x - m.x;
  const py = y - m.y;
  const along = px * m.nx + py * m.ny;
  const off2 = px * px + py * py - along * along;
  if (off2 > r * r) return Infinity;
  const half = Math.sqrt(r * r - off2);
  return along + half < 0 ? Infinity : Math.max(0, along - half);
}

/** Does the segment (ax, ay)–(bx, by) pass within `r` of (x, y)? */
export function crosses(ax: number, ay: number, bx: number, by: number, x: number, y: number, r: number): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 1e-12 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
  return smath.hypot(ax + dx * t - x, ay + dy * t - y) <= r;
}

/** Every trigger, by kind. */
const MINE_TRIGGERS: { readonly [K in MineTriggerKind]: Trigger<Extract<MineTrigger, { kind: K }>> } = { proximity, weight, beam };

/** The id of the body that sets `m` off this tick by its trigger `t` (-1: none). */
export function triggeredBy(ctx: SimContext, m: MineEntity, t: MineTrigger): number {
  return (MINE_TRIGGERS[t.kind] as Trigger<MineTrigger>)(ctx, m, t);
}
