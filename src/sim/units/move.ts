/**
 * How a unit walks (sim/units/README.md). Its lane's goal (sim/units/lane.ts `laneGoal`: the end, the rally point or
 * the start, by stance) lies on one of the lane's legs; the unit walks the lane's points toward it one by one (`wp`,
 * forward or back), each leg downhill on the flow field of the point it heads for (sim/units/flow.ts), and stands once
 * it is at the goal. An enemy in sight but out of range draws it straight at it (not when falling back); one in range
 * holds it where it is, firing.
 *
 * Its body slides along walls and round the bodies near it — soldiers, other units on foot, hulls and buildings'
 * boxes (sim/collision.ts `moveCircle`), as a soldier's does; a flyer goes straight over everything.
 */
import * as smath from "../../core/smath";
import { moveCircle, type BoxObstacle, type CircleObstacle } from "../collision";
import type { SimContext } from "../context";
import { TICK_DT } from "../types";
import { solidBox } from "../world/blockers";
import { LAYER } from "../world/entity";
import { obb, type Obb } from "../world/obb";
import { flowField, flowStep, goalTile } from "./flow";
import { laneGoal, pointOf, pointsOf, type LaneGoal } from "./lane";
import { stanceOf, targetNow } from "./fight";
import { STANCE, UNIT_KIND, type LaneEntity, type UnitDef, type UnitEntity } from "./types";
import { UNITS } from "../content";

/** A unit this close to the point it heads for (m) heads for the next one. */
export const WAYPOINT_REACH = 2.5;
/** A unit this close to its lane's goal (m) stands there. */
export const GOAL_REACH = 3;

const goal: LaneGoal = { leg: 0, x: 0, y: 0 };
const point = { x: 0, y: 0 };
const dir = { x: 0, y: 0 };
const ids: number[] = [];
const circles: CircleObstacle[] = [];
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
  const dx = dir.x * def.speed * TICK_DT;
  const dy = dir.y * def.speed * TICK_DT;
  const x0 = e.x;
  const y0 = e.y;
  if (def.flies) {
    e.x += dx;
    e.y += dy;
  } else {
    gatherNear(ctx, e, def);
    const to = moveCircle(ctx.map, circles, e.x, e.y, def.radius, dx, dy, boxes);
    e.x = to.x;
    e.y = to.y;
  }
  e.vx = (e.x - x0) / TICK_DT;
  e.vy = (e.y - y0) / TICK_DT;
  e.angle = m && e.target >= 0 ? m.yaw : smath.atan2(dir.y, dir.x);
}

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
  laneGoal(lane, goal);
  const n = pointsOf(lane);
  if (e.wp < 0) e.wp = 0;
  if (e.wp > n - 1) e.wp = n - 1;
  // Forward to the goal's leg, then to the goal itself; past it, back point by point.
  for (let i = 0; i < n + 1; i++) {
    if (e.wp <= goal.leg) {
      pointOf(lane, e.wp, point);
      if (smath.hypot(point.x - e.x, point.y - e.y) <= WAYPOINT_REACH) {
        e.wp++;
        continue;
      }
      return walkTo(ctx, e, def, point.x, point.y);
    }
    if (e.wp === goal.leg + 1) {
      if (smath.hypot(goal.x - e.x, goal.y - e.y) <= GOAL_REACH) return false;
      return walkTo(ctx, e, def, goal.x, goal.y);
    }
    pointOf(lane, e.wp - 1, point);
    if (smath.hypot(point.x - e.x, point.y - e.y) <= WAYPOINT_REACH) {
      e.wp--;
      continue;
    }
    return walkTo(ctx, e, def, point.x, point.y);
  }
  return false;
}

/** Walk toward (x, y): straight for a flyer, else down the flow field of its tile. */
function walkTo(ctx: SimContext, e: UnitEntity, def: UnitDef, x: number, y: number): boolean {
  if (def.flies) return toward(x - e.x, y - e.y);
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
      const od = UNITS.get((o as UnitEntity).def);
      if (!od.flies) push(o.x, o.y, od.radius);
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
