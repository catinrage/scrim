/**
 * How a unit fights (sim/units/README.md): it looks for a target every LOOK_TICKS ticks (staggered by id, so 400
 * units look a few dozen a tick), turns its gun onto it at its definition's `turn`, and pulls the trigger once the
 * gun points at it. The gun is the unit's one mount, fired through the hand code (sim/build/sentry-gun.ts `stepGun`):
 * its spread, its rate of fire, its reloads, its rounds and their blows are the item's own.
 *
 * **A target** is an enemy in sight (`sight` m, no wall between at chest height): a living soldier, a unit, a building.
 * The best is the first of the definition's `priority` tags it has, then the nearest — the lane's stance shifts it:
 * Attack puts "building" first, Hold last. Only an "aa" shooter targets what is "air".
 */
import { angleDiff } from "../../core/math";
import * as smath from "../../core/smath";
import { BUILDING } from "../build/building";
import { stepGun } from "../build/sentry-gun";
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import { traceLine } from "../hitscan";
import { isReloading, startReload } from "../items/reload";
import type { MountDef } from "../seats/types";
import { traverse } from "../seats/mount";
import { gunWielder } from "../build/sentry-gun";
import { hostile } from "../teams/teams";
import { TICK_DT } from "../types";
import { LAYER } from "../world/entity";
import { kindOf } from "../world/kind-registry";
import { STANCE, UNIT_KIND, type Stance, type UnitDef, type UnitEntity } from "./types";
import { UNITS } from "../content";

/** Ticks between two looks for a target. */
export const LOOK_TICKS = 8;
/** Height a unit's eye and gun look from, above its lift (m): a standing soldier's chest. */
export const UNIT_EYE = 1.2;
/** The gun fires once it points this close to its target (rad), or within the target's own width. */
const ON_TARGET = 0.06;

const INFANTRY: readonly string[] = ["infantry"];
const BUILDING_TAGS: readonly string[] = ["building"];

/** Each definition's mount: its gun at its chest, all round. */
const MOUNTS = new Map<string, MountDef>();

export function mountOf(def: UnitDef): MountDef {
  let m = MOUNTS.get(def.id);
  if (!m) {
    m = Object.freeze({ item: def.item, at: Object.freeze({ x: 0, y: 0, z: def.lift + Math.min(UNIT_EYE, def.height * 0.75) }), arc: Math.PI, turn: def.turn, reach: def.radius + 0.15 });
    MOUNTS.set(def.id, m);
  }
  return m;
}

/** What a unit sees of a body it might shoot: where, how wide, what it is. */
interface Seen {
  id: number;
  x: number;
  y: number;
  r: number;
  z: number;
  tags: readonly string[];
}

const seen: Seen = { id: -1, x: 0, y: 0, r: 0, z: 0, tags: INFANTRY };
const ids: number[] = [];

/** Body `id` as unit `e` might shoot it (an enemy alive and whole), into `seen`; false: not a target of its. */
function asTarget(ctx: SimContext, e: UnitEntity, def: UnitDef, id: number): boolean {
  const s = ctx.world.soldier(id);
  if (s) {
    if (!s.alive || s.hidden || !hostile(ctx.state, e, s)) return false;
    seen.id = id;
    seen.x = s.x;
    seen.y = s.y;
    seen.r = s.radius;
    seen.z = UNIT_EYE;
    seen.tags = INFANTRY;
    return true;
  }
  const o = ctx.world.get(id);
  if (!o || o.dead || o.id === e.id || !hostile(ctx.state, e, o)) return false;
  if (o.kind === UNIT_KIND) {
    const od = UNITS.get((o as UnitEntity).def);
    if (od.tags.includes("air") && !def.tags.includes("aa")) return false;
    seen.id = id;
    seen.x = o.x;
    seen.y = o.y;
    seen.r = od.radius;
    seen.z = od.lift + Math.min(UNIT_EYE, od.height * 0.75);
    seen.tags = od.tags;
    return true;
  }
  if (o.kind === BUILDING.id && kindOf(o).body?.(o)) {
    seen.id = id;
    seen.x = o.x;
    seen.y = o.y;
    seen.r = kindOf(o).extent(o);
    seen.z = UNIT_EYE;
    seen.tags = BUILDING_TAGS;
    return true;
  }
  return false;
}

/** How good a target with `tags` is to a unit of `def` under `stance` (lower is better). */
function rankOf(def: UnitDef, stance: Stance, tags: readonly string[]): number {
  if (tags === BUILDING_TAGS) {
    if (stance === STANCE.Attack) return -1;
    if (stance === STANCE.Hold) return def.priority.length + 1;
  }
  for (let i = 0; i < def.priority.length; i++) if (tags.includes(def.priority[i]!)) return i;
  return def.priority.length;
}

/** Is there no wall between (x, y) and the body in `seen` at chest height? */
function inSight(ctx: SimContext, x: number, y: number, z: number, t: Seen): boolean {
  const dx = t.x - x;
  const dy = t.y - y;
  const d = smath.hypot(dx, dy);
  if (d < 1e-6) return true;
  const reach = Math.max(0, d - t.r);
  return traceLine(ctx.map, x, y, z, dx / d, dy / d, (t.z - z) / d, reach) === null;
}

/** Unit `e`'s best target now, or -1 (see the header). */
function pickTarget(ctx: SimContext, e: UnitEntity, def: UnitDef, stance: Stance, eyeZ: number): number {
  let best = -1;
  let bestRank = Infinity;
  let bestD = Infinity;
  for (const id of ctx.world.near(e.x, e.y, def.sight, LAYER.Body, ids)) {
    if (!asTarget(ctx, e, def, id)) continue;
    const d = smath.hypot(seen.x - e.x, seen.y - e.y) - seen.r;
    if (d > def.sight) continue;
    const rank = rankOf(def, stance, seen.tags);
    if (rank > bestRank || (rank === bestRank && d >= bestD)) continue;
    if (!inSight(ctx, e.x, e.y, eyeZ, seen)) continue;
    best = id;
    bestRank = rank;
    bestD = d;
  }
  return best;
}

/** The stance of unit `e`'s lane (one with none holds where it stands). */
export function stanceOf(ctx: SimContext, e: UnitEntity): Stance {
  const lane = e.lane >= 0 ? ctx.world.get(e.lane) : undefined;
  return lane ? (lane as unknown as { stance: Stance }).stance : STANCE.Hold;
}

/** Where unit `e`'s target is, as the last look found it, into `seen`; false: gone, or no longer a target. */
export function targetNow(ctx: SimContext, e: UnitEntity, def: UnitDef): Seen | null {
  if (e.target < 0) return null;
  return asTarget(ctx, e, def, e.target) ? seen : null;
}

/**
 * One tick of unit `e`'s fight: a look when it is due, the gun turned onto the target and fired once it points at it
 * within range. True when it is engaging something in range (it stands to fire, unless its lane falls back).
 */
export function stepFight(ctx: SimContext, e: UnitEntity, def: UnitDef): boolean {
  if (!def.item) return false;
  const mount = mountOf(def);
  const m = e.mounts[0]!;
  const stance = stanceOf(ctx, e);
  if (--e.look <= 0) {
    e.look = LOOK_TICKS;
    e.target = pickTarget(ctx, e, def, stance, mount.at.z);
  }
  const t = targetNow(ctx, e, def);
  if (!t) e.target = -1;
  let pull = false;
  let engaged = false;
  if (t) {
    const dx = t.x - e.x;
    const dy = t.y - e.y;
    const d = smath.hypot(dx, dy);
    const want = smath.atan2(dy, dx);
    m.yaw = traverse(m.yaw, want, mount.turn * TICK_DT);
    m.aimDist = Math.max(1, d);
    engaged = d - t.r <= def.range;
    const off = Math.abs(angleDiff(m.yaw, want));
    pull = engaged && (off <= ON_TARGET || off <= t.r / Math.max(1, d));
  } else {
    // Nothing to shoot: the gun comes round to the way it walks (its body's facing, sim/units/move.ts).
    m.yaw = traverse(m.yaw, e.angle, mount.turn * TICK_DT);
  }
  const item = ITEMS.get(m.item.def);
  // Dry, it reloads at once (its reserve never ends: a unit is fed by its building).
  if (item.ammo && m.item.mag <= 0 && !isReloading(m)) {
    m.item.reserve = Math.max(m.item.reserve, item.ammo.magazine);
    startReload(ctx, gunWielder(e, mount, 0, null), item, m.item);
  }
  stepGun(ctx, e, mount, 0, pull, null, true);
  return engaged;
}
