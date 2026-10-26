/**
 * How a unit walks (sim/units/README.md). Its lane's goal (sim/units/lane.ts `laneGoal`: the end, the rally point or
 * the start, by stance) lies on one of the lane's legs; the unit walks the lane's points toward it one by one (`wp`,
 * forward or back), each leg downhill on the flow field of the point it heads for (sim/units/flow.ts), and stands once
 * it is at the goal. An enemy in sight but out of range draws it straight at it (not when falling back); one in range
 * holds it where it is, firing.
 *
 * It walks as one of a pack (sim/units/pack.ts): its own line beside the lane's, weaving, room kept from its friends,
 * its squad's pace, its heading turning over a few ticks.
 *
 * Its body slides along walls and round the bodies near it — soldiers, other units on foot (but a friend of another
 * lane's), hulls and buildings' boxes (sim/collision.ts `moveCircle`), as a soldier's does; a flyer goes straight
 * over everything. Its way round the buildings is the flow fields' (sim/units/blockers.ts).
 */
import * as smath from "../../core/smath";
import { moveCircle, type BoxObstacle, type CircleObstacle } from "../collision";
import type { SimContext } from "../context";
import { friendly } from "../teams/teams";
import { TICK_DT } from "../types";
import { solidBox } from "../world/blockers";
import { LAYER } from "../world/entity";
import { obb, type Obb } from "../world/obb";
import { syncBlockers } from "./blockers";
import { flowField, flowStep, goalTile } from "./flow";
import { laneGoal, nearestOn, type LaneGoal } from "./lane";
import { lineClear } from "./routes";
import { stanceOf, targetNow } from "./fight";
import { holdLine, keepRoom, packPace, turnToward } from "./pack";
import { STANCE, UNIT_KIND, type LaneEntity, type UnitDef, type UnitEntity } from "./types";
import { UNITS } from "../content";

/** A unit this close to the point it heads for (m) heads for the next one. */
export const WAYPOINT_REACH = 2.5;
/** A unit this close to its lane's goal (m) stands there. */
export const GOAL_REACH = 3;
/** Within this (m) of its lane's goal a unit draws in from its line toward the goal itself. */
const GATHER = 8;

const goal: LaneGoal = { leg: 0, x: 0, y: 0 };
const point = { x: 0, y: 0 };
const dir = { x: 0, y: 0 };
const ids: number[] = [];
const circles: CircleObstacle[] = [];
/** Of `circles`, the friendly units on foot (kept apart from), as `friendCount` of `friends`. */
const friends: CircleObstacle[] = [];
const circlePool: CircleObstacle[] = [];
const boxes: BoxObstacle[] = [];
const boxPool: Obb[] = [];

/** One tick of unit `e`'s walk (`firing`: it is engaging something in range). */
export function stepMove(ctx: SimContext, e: UnitEntity, def: UnitDef, firing: boolean): void {
  const stance = stanceOf(ctx, e);
  const m = e.mounts[0];
  if (!heading(ctx, e, def, stance, firing)) {
    e.vx = 0;
    e.vy = 0;
    if (m && e.target >= 0) e.angle = m.yaw;
    return;
  }
  if (!def.flies) {
    gatherNear(ctx, e, def);
    keepRoom(e, def.radius, friends, friends.length, dir);
  }
  if (!turnToward(e, def.speed, dir)) {
    e.vx = 0;
    e.vy = 0;
    return;
  }
  const step = def.speed * packPace(ctx, e, dir) * TICK_DT;
  const dx = dir.x * step;
  const dy = dir.y * step;
  const x0 = e.x;
  const y0 = e.y;
  if (def.flies) {
    e.x += dx;
    e.y += dy;
  } else {
    const to = moveCircle(ctx.map, circles, e.x, e.y, def.radius, dx, dy, boxes);
    e.x = to.x;
    e.y = to.y;
  }
  e.vx = (e.x - x0) / TICK_DT;
  e.vy = (e.y - y0) / TICK_DT;
  e.angle = m && e.target >= 0 ? m.yaw : smath.atan2(dir.y, dir.x);
}

/** The points unit `e` walks this tick, flat: its lane's own, or the route of the lane it takes. */
let way: readonly number[] = [];
/** It walks one of its lane's other ways: corner to corner, straight where the line is clear. */
let onRoute = false;

/** Which way unit `e` walks this tick, into `dir`; false: it stands. */
function heading(ctx: SimContext, e: UnitEntity, def: UnitDef, stance: string, firing: boolean): boolean {
  if (stance !== STANCE.Fallback) {
    if (firing) return false;
    // An enemy in sight and out of range: it closes in.
    const t = targetNow(ctx, e, def);
    if (t) return toward(t.x - e.x, t.y - e.y);
  }
  const lane = e.lane >= 0 ? (ctx.world.get(e.lane) as LaneEntity | undefined) : undefined;
  if (!lane) return false;
  const route = e.route >= 0 ? lane.routes[e.route] : undefined;
  if (route && stance === STANCE.Attack) {
    // The goal is the route's end (the lane's own end, by another way).
    way = route;
    onRoute = true;
    goal.leg = (route.length >> 1) - 2;
    goal.x = route[route.length - 2]!;
    goal.y = route[route.length - 1]!;
  } else {
    // Told to hold or fall back (or its route gone), it is back on the lane's own way from its point nearest.
    if (e.route >= 0) {
      e.route = -1;
      e.wp = nearestOn(lane.path, e.x, e.y);
    }
    way = lane.path;
    onRoute = false;
    laneGoal(lane, goal);
  }
  const n = way.length >> 1;
  if (e.wp < 0) e.wp = 0;
  if (e.wp > n - 1) e.wp = n - 1;
  // Forward to the goal's leg, then to the goal itself; past it, back point by point.
  for (let i = 0; i < n + 1; i++) {
    if (e.wp <= goal.leg) {
      if (passed(e, e.wp, e.wp + 1)) {
        e.wp++;
        continue;
      }
      wayPoint(e.wp, point);
      if (!walkTo(ctx, e, def, point.x, point.y)) return false;
      // Its leg: from the point before (the first leg, from its start toward the next).
      wayPoint(Math.max(0, e.wp - 1), from);
      if (e.wp === 0) wayPoint(1, point);
      holdLine(ctx, e, from.x, from.y, point.x, point.y, 1, dir);
      return true;
    }
    if (e.wp === goal.leg + 1) {
      if (arrived(ctx, e, def)) return false;
      if (!walkTo(ctx, e, def, goal.x, goal.y)) return false;
      wayPoint(goal.leg, from);
      const d = smath.hypot(goal.x - e.x, goal.y - e.y);
      holdLine(ctx, e, from.x, from.y, goal.x, goal.y, Math.min(1, d / GATHER), dir);
      return true;
    }
    if (passed(e, e.wp - 1, e.wp - 2)) {
      e.wp--;
      continue;
    }
    wayPoint(e.wp - 1, point);
    if (!walkTo(ctx, e, def, point.x, point.y)) return false;
    // The leg as the lane runs it (base to enemy), so its line stays on the same side going back.
    wayPoint(e.wp, from);
    holdLine(ctx, e, point.x, point.y, from.x, from.y, 1, dir);
    return true;
  }
  return false;
}

/** Point `i` of the way walked, into `out`. */
function wayPoint(i: number, out: { x: number; y: number }): { x: number; y: number } {
  out.x = way[i * 2]!;
  out.y = way[i * 2 + 1]!;
  return out;
}

const after = { x: 0, y: 0 };
const from = { x: 0, y: 0 };

/**
 * Is unit `e` done with point `i` of the way it walks on its way on to point `next`: within WAYPOINT_REACH of it, or
 * nearer to the next point than it is (a crowd at a point goes on past it, not round and round it)? A last point (no
 * `next`) is passed only within reach.
 */
function passed(e: UnitEntity, i: number, next: number): boolean {
  wayPoint(i, point);
  const d = smath.hypot(point.x - e.x, point.y - e.y);
  if (d <= WAYPOINT_REACH) return true;
  if (next < 0 || next >= way.length >> 1) return false;
  wayPoint(next, after);
  return smath.hypot(after.x - e.x, after.y - e.y) < smath.hypot(after.x - point.x, after.y - point.y);
}

/** How near (m) a unit must be to a friend standing at the goal ahead of it to stand too: its body and a little. */
const QUEUE_GAP = 0.5;
/** Within this (m) of its goal a unit queues behind friends standing there. */
const QUEUE_REACH = 20;

/**
 * Is unit `e` at its lane's goal: within GOAL_REACH, or near enough that it has a friend standing still in front of
 * it, nearer the goal — the lane's crowd forms up behind the first there, rather than pushing through.
 */
function arrived(ctx: SimContext, e: UnitEntity, def: UnitDef): boolean {
  const d = smath.hypot(goal.x - e.x, goal.y - e.y);
  if (d <= GOAL_REACH) return true;
  if (d > QUEUE_REACH || def.flies) return false;
  for (const id of ctx.world.near(e.x, e.y, def.radius * 2 + QUEUE_GAP + 1, LAYER.Body, ids)) {
    if (id === e.id) continue;
    const o = ctx.world.get(id);
    if (!o || o.kind !== UNIT_KIND || !friendly(ctx.state, e, o) || o.vx !== 0 || o.vy !== 0) continue;
    const od = UNITS.get((o as UnitEntity).def);
    if (od.flies || smath.hypot(o.x - e.x, o.y - e.y) > def.radius + od.radius + QUEUE_GAP) continue;
    if (smath.hypot(goal.x - o.x, goal.y - o.y) < d) return true;
  }
  return false;
}

/**
 * Walk toward (x, y): straight for a flyer, and for one on a route whose line there is clear (a route's corners see
 * each other: no field of its own is made for it); else down the flow field of its tile.
 */
function walkTo(ctx: SimContext, e: UnitEntity, def: UnitDef, x: number, y: number): boolean {
  if (def.flies) return toward(x - e.x, y - e.y);
  syncBlockers(ctx);
  if (onRoute && lineClear(ctx.map, e.x, e.y, x, y, def.radius)) return toward(x - e.x, y - e.y);
  const tile = goalTile(ctx.map, x, y);
  if (tile < 0) return toward(x - e.x, y - e.y);
  flowStep(ctx.map, flowField(ctx.map, tile), e.x, e.y, x, y, dir);
  return dir.x !== 0 || dir.y !== 0;
}

function toward(dx: number, dy: number): boolean {
  const l = smath.hypot(dx, dy);
  if (l < 1e-6) return false;
  dir.x = dx / l;
  dir.y = dy / l;
  return true;
}

/** The bodies near unit `e` that it walks round, into `circles` and `boxes`: soldiers, units on foot, solid boxes. */
function gatherNear(ctx: SimContext, e: UnitEntity, def: UnitDef): void {
  circles.length = 0;
  friends.length = 0;
  boxes.length = 0;
  for (const id of ctx.world.near(e.x, e.y, def.radius + 1.5, LAYER.Body | LAYER.Blocker, ids)) {
    if (id === e.id) continue;
    const s = ctx.world.soldier(id);
    if (s) {
      if (s.alive && !s.hidden) push(s.x, s.y, s.radius);
      continue;
    }
    const o = ctx.world.get(id);
    if (!o || o.dead) continue;
    if (o.kind === UNIT_KIND) {
      const u = o as UnitEntity;
      const od = UNITS.get(u.def);
      // A friend bound down another lane walks through: two of a side's streams crossing in its base would
      // otherwise wedge head on and stand there for good. One of its own lane it keeps room from (the pack).
      if (!od.flies && !(u.lane !== e.lane && friendly(ctx.state, e, u))) {
        push(o.x, o.y, od.radius);
        if (friendly(ctx.state, e, u)) friends.push(circles[circles.length - 1]!);
      }
      continue;
    }
    const b = boxPool[boxes.length] ?? (boxPool[boxes.length] = obb());
    if (solidBox(o, b)) boxes.push(b);
  }
}

function push(x: number, y: number, r: number): void {
  const c = circlePool[circles.length] ?? (circlePool[circles.length] = { x: 0, y: 0, r: 0 });
  c.x = x;
  c.y = y;
  c.r = r;
  circles.push(c);
}
