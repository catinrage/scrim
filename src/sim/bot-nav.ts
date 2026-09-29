/**
 * How bots get about (PLAN §4 "patrol: walk between points using A*"): an A*
 * path over the tiles (sim/pathfinding.ts, from Sonic Sense) to a goal,
 * followed point by point, cutting corners where the straight line is clear
 * for a body; the patrol points of a map; and getting unstuck — a bot that
 * wants to move but has not made progress for NAV.stuckTime sidesteps and
 * plans again.
 *
 * Bots walk the tiles a soldier can stand on: floor, minus the tiles taken by
 * a blocking prop (a barrel, a palm's trunk, the well) or a training dummy.
 *
 * Bodies that move are not in the plan, so two soldiers can meet where only
 * one fits. Soldiers are solid (`rules.solidSoldiers`, sim/separate.ts), so
 * a bot finding its way steers round a soldier it is closing on before they
 * touch (`avoid`: past the side it is already on, keeping right of one dead
 * ahead, so two meeting head-on pass each other). A stuck bot with a body in
 * front gives way — backs off the way it came, or wherever there is room away
 * from that body (at the elbow of a corridor straight back is a wall) —
 * unless that body is a bot of higher id that is pushing too (the lower id
 * goes first, so two bots never both back off for ever). A bot stuck
 * NAV.giveUp times on the way to one goal gives the goal up (`navigate`
 * fails: patrol picks another point, search ends).
 */
import type { Vec2 } from "../core/math";
import type { SimContext } from "./context";
import type { GameMap } from "./game-map";
import { traceTiles } from "./hitscan";
import { findPath, nearestWalkable, type WalkGrid } from "./pathfinding";
import { nextRandom } from "./random";
import type { CircleObstacle } from "./collision";
import type { BotBrain, Soldier } from "./state";
import { SOLDIER_RADIUS, TICK_DT } from "./types";

export const NAV = {
  /** Within this of its goal a bot has arrived (m). */
  arrive: 0.5,
  /** Within this of a path point it heads for the next (m). */
  reach: 0.35,
  /** A goal that moved farther than this is planned for afresh (m). */
  repath: 1.5,
  /** Shortcuts: how far ahead, and how many points per tick at most. */
  lookAhead: 8,
  shortcuts: 3,
  /** Stuck: less than stuckDist of progress in stuckTime s while trying to move. */
  stuckTime: 0.9,
  stuckDist: 0.35,
  /** Seconds of a sidestep. */
  dodgeTime: 0.5,
  /** Seconds of backing off from a body in the way. */
  yieldTime: 1.0,
  /** A body this close (m, beyond touching) and ahead is what blocks the way. */
  touch: 0.15,
  /** Stuck this long with a body in front: act sooner than for a wall (s). */
  bodyStuckTime: 0.4,
  /** How long a bot waits for a pushing bot of higher id to give way before it gives way itself (s). */
  patience: 2,
  /** Times stuck on the way to one goal before giving it up. */
  giveUp: 3,
  /** Giving way: how far ahead (m) a direction must have room for a body. */
  yieldRoom: 0.5,
  /** A* gives up after expanding this many tiles, or a quarter of a bigger map's (Dust Valley: 6,144). */
  searchNodes: 4000,
  // appended (solid soldiers: local avoidance, `avoid`)
  /** A soldier this far ahead (m, centre to centre), closing, and within touching (plus `avoidMargin`) of its line, is steered round. */
  avoidAhead: 1.5,
  avoidMargin: 0.15,
  /** Closing slower than this (m/s), it is followed, not passed. */
  avoidClosing: 0.4,
  /** The side step's share of the step at the closest and most head-on (tapering off with distance and offset). */
  avoidTurn: 1.2,
  /** A side step needs room for a body this far along it (m). */
  avoidRoom: 0.5,
} as const;

/** Where to go this tick (a unit direction, or zero), or that the goal is reached, or cannot be. */
export interface Steer {
  mx: number;
  my: number;
  arrived: boolean;
  failed: boolean;
}

const ARRIVED: Steer = { mx: 0, my: 0, arrived: true, failed: false };
const FAILED: Steer = { mx: 0, my: 0, arrived: false, failed: true };
/** Clearance kept from walls when cutting corners (m). */
const CLEARANCE = SOLDIER_RADIUS + 0.05;

const pointCache = new WeakMap<GameMap, readonly Vec2[]>();
const gridCache = new WeakMap<GameMap, WalkGrid>();
const obstacleCache = new WeakMap<GameMap, readonly CircleObstacle[]>();

/** What never moves and blocks a body: blocking props, and training dummies (they stand back up where they fell). */
export function navObstacles(map: GameMap): readonly CircleObstacle[] {
  let list = obstacleCache.get(map);
  if (!list) {
    list = [...map.obstacles, ...map.data.dummies.map((d) => ({ x: d.x, y: d.y, r: SOLDIER_RADIUS }))];
    obstacleCache.set(map, list);
  }
  return list;
}

/** Places bots patrol between: the map's waypoints, then its spawn points. */
export function patrolPoints(map: GameMap): readonly Vec2[] {
  let points = pointCache.get(map);
  if (!points) {
    const out: Vec2[] = map.data.waypoints.map((w) => ({ x: w.x, y: w.y }));
    for (const s of map.data.spawns) if (!out.some((p) => p.x === s.x && p.y === s.y)) out.push({ x: s.x, y: s.y });
    points = out;
    pointCache.set(map, points);
  }
  return points;
}

/** The tiles a bot walks: floor not taken by a blocking prop or a dummy. */
export function botGrid(map: GameMap): WalkGrid {
  let grid = gridCache.get(map);
  if (!grid) {
    const taken = new Uint8Array(map.w * map.h);
    for (const o of navObstacles(map)) {
      const reach = o.r + SOLDIER_RADIUS;
      for (let ty = Math.floor(o.y - reach); ty <= Math.floor(o.y + reach); ty++) {
        for (let tx = Math.floor(o.x - reach); tx <= Math.floor(o.x + reach); tx++) {
          if (map.inBounds(tx, ty) && Math.hypot(tx + 0.5 - o.x, ty + 0.5 - o.y) < reach) taken[ty * map.w + tx] = 1;
        }
      }
    }
    grid = { w: map.w, h: map.h, isWalkable: (tx, ty) => map.isWalkable(tx, ty) && taken[ty * map.w + tx] === 0 };
    gridCache.set(map, grid);
  }
  return grid;
}

/** Head somewhere new (the path is planned on the next `navigate`). */
export function setGoal(b: BotBrain, x: number, y: number): void {
  b.goalX = x;
  b.goalY = y;
  b.path = [];
  b.pathIndex = 0;
  b.stuckCount = 0;
}

/** Forget the path (keep the goal): the next `navigate` plans again from where the bot is. */
export function replan(b: BotBrain): void {
  b.path = [];
  b.pathIndex = 0;
}

/** Steer toward (gx, gy) along an A* path, planning it when the goal is new or moved. */
export function navigate(ctx: SimContext, s: Soldier, b: BotBrain, gx: number, gy: number): Steer {
  if (b.goalX < 0 || Math.hypot(gx - b.goalX, gy - b.goalY) > NAV.repath) setGoal(b, gx, gy);
  if (Math.hypot(b.goalX - s.x, b.goalY - s.y) <= NAV.arrive) return ARRIVED;
  if (b.stuckCount >= NAV.giveUp) {
    b.stuckCount = 0;
    return FAILED;
  }
  if (b.path.length === 0 && !plan(ctx.map, s, b)) return FAILED;
  const path = b.path;
  while (b.pathIndex < path.length - 1 && dist(s, path[b.pathIndex]!) <= NAV.reach) b.pathIndex++;
  for (let k = 0; k < NAV.shortcuts && b.pathIndex < path.length - 1; k++) {
    const p = path[b.pathIndex + 1]!;
    if (dist(s, p) > NAV.lookAhead || !walkClear(ctx.map, s.x, s.y, p.x, p.y)) break;
    b.pathIndex++;
  }
  const p = path[b.pathIndex]!;
  const d = dist(s, p);
  if (d <= NAV.arrive && b.pathIndex === path.length - 1) return ARRIVED;
  return { mx: (p.x - s.x) / d, my: (p.y - s.y) / d, arrived: false, failed: false };
}

const dist = (s: Soldier, p: Vec2): number => Math.hypot(p.x - s.x, p.y - s.y);

/** Plan an A* path to the brain's goal (or the nearest tile a bot can stand on). */
function plan(map: GameMap, s: Soldier, b: BotBrain): boolean {
  const grid = botGrid(map);
  const start = nearestWalkable(grid, Math.floor(s.x), Math.floor(s.y));
  const end = nearestWalkable(grid, Math.floor(b.goalX), Math.floor(b.goalY));
  if (!start || !end) return false;
  const tiles = findPath(grid, start.x, start.y, end.x, end.y, Math.max(NAV.searchNodes, (map.w * map.h) >> 2));
  if (!tiles) return false;
  const inTile = Math.floor(b.goalX) === end.x && Math.floor(b.goalY) === end.y;
  const last = inTile ? { x: b.goalX, y: b.goalY } : { x: end.x + 0.5, y: end.y + 0.5 };
  b.path = [...tiles.slice(0, -1), last];
  b.pathIndex = 0;
  return true;
}

/** A body could walk straight from a to b: no solid within CLEARANCE of the line, no blocking prop or dummy. */
export function walkClear(map: GameMap, ax: number, ay: number, bx: number, by: number): boolean {
  const len = Math.hypot(bx - ax, by - ay);
  if (len < 1e-6) return true;
  const ux = (bx - ax) / len;
  const uy = (by - ay) / len;
  for (const off of [-CLEARANCE, 0, CLEARANCE]) {
    if (traceTiles(map, ax - uy * off, ay + ux * off, ux, uy, len)) return false;
  }
  for (const o of navObstacles(map)) {
    const along = Math.max(0, Math.min(len, (o.x - ax) * ux + (o.y - ay) * uy));
    if (Math.hypot(ax + ux * along - o.x, ay + uy * along - o.y) < o.r + CLEARANCE) return false;
  }
  return true;
}

/**
 * The move a bot makes this tick given the one it wants: a sidestep (or
 * backing off) while one is running; otherwise, if it has tried to move
 * without progress for too long, get out of the way — give way to a body in
 * front (`giveWay`: back the way it came, where there is room), or sidestep a
 * wall (half back, half to a random side) — and plan again.
 *
 * Right of way: a bot pinned against a bot of higher id that pushes too
 * keeps going (for up to NAV.patience), since the other gives way — unless
 * that bot is backing off into it, giving way to someone else: then it
 * gives way too, so a queue in a narrow passage unwinds. Being stuck counts
 * toward giving the goal up, except when giving way to a bot that is on its
 * way (it will clear the passage).
 */
export function unstick(ctx: SimContext, s: Soldier, b: BotBrain, mx: number, my: number): Vec2 {
  if (b.dodgeTimer > 0) {
    b.dodgeTimer = Math.max(0, b.dodgeTimer - TICK_DT);
    return { x: b.dodgeX, y: b.dodgeY };
  }
  // Finding its way (not fighting, not blind), it steers round a soldier it is about to walk into.
  const want = b.mode === "patrol" || b.mode === "search" ? avoid(ctx, s, mx, my) : { x: mx, y: my };
  if ((mx === 0 && my === 0) || Math.hypot(s.x - b.anchorX, s.y - b.anchorY) > NAV.stuckDist) {
    b.anchorX = s.x;
    b.anchorY = s.y;
    b.stuckTimer = 0;
    return want;
  }
  b.stuckTimer += TICK_DT;
  if (b.stuckTimer < NAV.bodyStuckTime) return want;
  const o = blockerAhead(ctx, s, mx, my);
  const ob = o?.bot ?? null;
  const pushing = ob !== null && (ob.stuckTimer > 0 || ob.dodgeTimer > 0);
  // A bot backing off into this one (giving way to someone else) needs room: pass it on down the line.
  const backingIn = ob !== null && ob.dodgeTimer > 0 && ob.dodgeX * -mx + ob.dodgeY * -my > 0;
  if (o && pushing && !backingIn && o.id > s.id && b.stuckTimer < NAV.patience) return want;
  if (!o && b.stuckTimer < NAV.stuckTime) return want;
  b.stuckTimer = 0;
  if (!pushing) b.stuckCount++;
  let dx: number;
  let dy: number;
  if (o) {
    [dx, dy] = giveWay(ctx.map, s, o, mx, my);
    b.dodgeTimer = NAV.yieldTime;
  } else {
    const side = nextRandom(ctx.state) < 0.5 ? 1 : -1;
    dx = -0.5 * mx - my * side;
    dy = -0.5 * my + mx * side;
    b.dodgeTimer = NAV.dodgeTime;
  }
  const len = Math.hypot(dx, dy) || 1;
  b.dodgeX = dx / len;
  b.dodgeY = dy / len;
  b.strafe = b.strafe === 1 ? -1 : 1;
  replan(b);
  return { x: b.dodgeX, y: b.dodgeY };
}

/**
 * Local avoidance (solid soldiers): the move (mx, my), bent round the nearest living soldier ahead that the bot is
 * closing on and would brush — to the side it is already offset to, or right of one dead ahead (two meeting head-on
 * both keep right) — harder the nearer and the more head-on, if there is room that way; as it was otherwise.
 */
export function avoid(ctx: SimContext, s: Soldier, mx: number, my: number): Vec2 {
  const len = Math.hypot(mx, my);
  if (len < 1e-9 || !ctx.state.rules.solidSoldiers) return { x: mx, y: my };
  const ux = mx / len;
  const uy = my / len;
  // Its right hand (x right, y down): the way u turns clockwise on the screen.
  const rx = -uy;
  const ry = ux;
  let push = 0;
  let nearest = Infinity;
  for (const o of ctx.state.soldiers) {
    if (o === s || !o.alive) continue;
    const dx = o.x - s.x;
    const dy = o.y - s.y;
    const ahead = dx * ux + dy * uy;
    if (ahead <= 0 || ahead > NAV.avoidAhead || ahead >= nearest) continue;
    const side = dx * rx + dy * ry;
    const clear = s.radius + o.radius + NAV.avoidMargin;
    if (Math.abs(side) >= clear) continue;
    if ((s.vx - o.vx) * ux + (s.vy - o.vy) * uy < NAV.avoidClosing) continue;
    nearest = ahead;
    // Away from the side it is on (dead ahead: to the right), harder the nearer and the more in the way.
    const away = side > 1e-6 ? -1 : 1;
    push = away * NAV.avoidTurn * (1 - ahead / NAV.avoidAhead) * (1 - Math.abs(side) / clear);
  }
  if (push === 0) return { x: mx, y: my };
  const vx = ux + rx * push;
  const vy = uy + ry * push;
  const v = Math.hypot(vx, vy);
  const sx = Math.sign(push) * rx;
  const sy = Math.sign(push) * ry;
  if (!roomFor(ctx.map, s.x + sx * NAV.avoidRoom, s.y + sy * NAV.avoidRoom)) return { x: mx, y: my };
  return { x: (vx / v) * len, y: (vy / v) * len };
}

/** Turns tried when giving way, from straight back: 45°, 90° and 135° either side. */
const YIELD_TURNS = [0, 1, 2, 3].map((k) => (k * Math.PI) / 4);

/**
 * Which way to give way to the body `o` in front: straight back the way the
 * bot was heading (-m: along a corridor, out of a doorway) if a body has room
 * there, else the nearest turn from it that has room and does not lead
 * toward `o`, turning away from `o` first (at a corridor's elbow straight
 * back is a wall; back along the other leg is the way out). Straight back if
 * nothing has room.
 */
function giveWay(map: GameMap, s: Soldier, o: Soldier, mx: number, my: number): [number, number] {
  const ox = o.x - s.x;
  const oy = o.y - s.y;
  const od = Math.hypot(ox, oy) || 1;
  // Turn first to the side away from the body: the sign of (−m) × (o − s).
  const away = mx * oy - my * ox > 0 ? 1 : -1;
  for (const turn of YIELD_TURNS) {
    for (const side of turn === 0 ? [1] : [away, -away]) {
      const a = Math.atan2(-my, -mx) + side * turn;
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      if ((dx * ox + dy * oy) / od > 0.5) continue;
      if (roomFor(map, s.x + dx * NAV.yieldRoom * 0.5, s.y + dy * NAV.yieldRoom * 0.5) && roomFor(map, s.x + dx * NAV.yieldRoom, s.y + dy * NAV.yieldRoom)) {
        return [dx, dy];
      }
    }
  }
  return [-mx, -my];
}

/** A body could stand at (x, y): no solid tile, blocking prop or dummy overlapping it (touching is fine). */
export function roomFor(map: GameMap, x: number, y: number): boolean {
  const r = SOLDIER_RADIUS - 0.02;
  for (let ty = Math.floor(y - r); ty <= Math.floor(y + r); ty++) {
    for (let tx = Math.floor(x - r); tx <= Math.floor(x + r); tx++) {
      if (!map.isSolid(tx, ty)) continue;
      const cx = Math.min(tx + 1, Math.max(tx, x));
      const cy = Math.min(ty + 1, Math.max(ty, y));
      if (Math.hypot(x - cx, y - cy) < r) return false;
    }
  }
  for (const o of navObstacles(map)) if (Math.hypot(x - o.x, y - o.y) < o.r + r) return false;
  return true;
}

/** The nearest living soldier touching `s` and ahead of the way it wants to go (none when soldiers pass through each other). */
function blockerAhead(ctx: SimContext, s: Soldier, mx: number, my: number): Soldier | null {
  if (!ctx.state.rules.solidSoldiers) return null;
  let best: Soldier | null = null;
  let bestD = Infinity;
  for (const o of ctx.state.soldiers) {
    if (o === s || !o.alive) continue;
    const dx = o.x - s.x;
    const dy = o.y - s.y;
    const d = Math.hypot(dx, dy);
    if (d > s.radius + o.radius + NAV.touch || d >= bestD || dx * mx + dy * my <= 0) continue;
    best = o;
    bestD = d;
  }
  return best;
}
