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
 *   beam's line, its band of heights round the beam's.
 */
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import { carriedWeight } from "../items/weight";
import { bodyTop } from "../stance";
import type { Soldier } from "../state";
import { hostile, type Side } from "../teams/teams";
import { LAYER, type BodyShape, type Entity } from "../world/entity";
import { kindOf } from "../world/kinds";
import { obb, obbNearest, rayObb, type Obb } from "../world/obb";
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
 * circle and stance). A box (appended, Phase 8: a vehicle's hull) is met as its point nearest the mine, of radius 0 —
 * and `box` is handed on for a test along a line (a tripwire's beam).
 */
function firstHostile(ctx: SimContext, m: MineEntity, found: readonly number[], meets: (x: number, y: number, r: number, z0: number, z1: number, body: Soldier | Entity, box?: Obb) => boolean): number {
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
      if (meets(nearest.x, nearest.y, 0, shape.z0, shape.z1, e, hull)) return e.id;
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

/** A body across the beam: its circle over the line from the lens to the beam's end, its band round the beam's height. */
const beam: Trigger<BeamTrigger> = (ctx, m) => {
  if (m.beam <= 0) return -1;
  const x1 = m.x + m.nx * m.beam;
  const y1 = m.y + m.ny * m.beam;
  const found = ctx.world.along(m.x, m.y, x1, y1, BODY_PAD, LAYER.Body, ids);
  return firstHostile(ctx, m, found, (x, y, r, z0, z1, _body, box) => m.z >= z0 && m.z <= z1 && (box ? acrossBox(box, m.x, m.y, x1, y1) : crosses(m.x, m.y, x1, y1, x, y, r)));
};

const span = { enter: 0, exit: 0 };

/** Does the segment (ax, ay)–(bx, by) cross box `b` (a hull across a tripwire's beam)? */
function acrossBox(b: Obb, ax: number, ay: number, bx: number, by: number): boolean {
  const len = smath.hypot(bx - ax, by - ay);
  if (len < 1e-9) return false;
  return rayObb(b, ax, ay, (bx - ax) / len, (by - ay) / len, span) && span.enter <= len;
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
