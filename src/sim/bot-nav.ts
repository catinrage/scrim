/**
 * How bots get about (PLAN §4 "patrol: walk between points using A*"): an A*
 * path over the tiles (sim/pathfinding.ts, from Sonic Sense) to a goal,
 * followed point by point, cutting corners where the straight line is clear
 * for a body; the patrol points of a map. Getting round the soldiers in the
 * way — steering, getting unstuck, giving way — is sim/bot-traffic.ts.
 *
 * Bots walk the tiles a soldier can stand on: floor, minus the tiles taken by
 * a blocking prop (a barrel, a palm's trunk, the well) or a training dummy —
 * and, at a cost, the shut doors they can open (sim/bot-doors.ts); nor the tiles beside a building a body cannot
 * stand on (sim/bot-buildings.ts).
 * A bot stuck NAV.giveUp times on the way to one goal gives the goal up
 * (`navigate` fails: patrol picks another point, search ends).
 */
import type { Vec2 } from "../core/math";
import * as smath from "../core/smath";
import type { SimContext } from "./context";
import type { GameMap } from "./game-map";
import { traceTiles } from "./hitscan";
import { findPath, lastPathExpanded, nearestWalkable, type WalkGrid } from "./pathfinding";
import { tileRange, type CircleObstacle } from "./collision";
import { hazardGrid } from "./bot-hazards";
import { doorGrid, KEYS, keysOf } from "./bot-doors";
import { buildingGrid, buildingsClear, pathBlocked, tilesBlock } from "./bot-buildings";
import { crossesDeepWater, waterGrid } from "./bot-water";
import { findHpaPath, needsHpa } from "./br/hpa";
import type { BotBrain, Soldier } from "./state";
import { SOLDIER_RADIUS } from "./types";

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
  /** A soldier this far ahead (m, centre to centre), closing, and within their spacing (plus `avoidMargin`) of its line, is steered round. */
  avoidAhead: 1.5,
  avoidMargin: 0.15,
  /** Closing slower than this (m/s), it is followed, not passed. */
  avoidClosing: 0.4,
  /** The side step's share of the step at the closest and most head-on (tapering off with distance and offset). */
  avoidTurn: 1.2,
  /** A side step needs room for a body this far along it (m). */
  avoidRoom: 0.5,
  // appended (solid soldiers' spacing: right of way by passing places, sim/bot-traffic.ts)
  /** How far back (tiles) a bot looks for a passing place when two push against each other. */
  passLook: 12,
  /** A soldier that held a bot up and is moving off out of its way within this (m, beyond their spacing and `touch`): the way is opening. */
  clearing: 1,
  /** Giving way: back off NAV.yieldTime for every this many tiles to the passing place, up to this many times as long. */
  yieldTiles: 4,
  yieldMost: 3,
  /** A step back or aside that has not got this far (m) in this long (s) has run into a wall: it ends. */
  stallDist: 0.1,
  stallTime: 0.2,
  // appended (Buildings: sim/bot-buildings.ts)
  /** A leg of its path longer than this (m) is checked against what has been built since it was planned. */
  recheck: 1.6,
  /** Every this many ticks a bot looks whether a tile raised since stands across its way (sim/bot-buildings.ts `tilesBlock`). */
  retile: 12,
  // appended (bot scaling: per-tick A* planning budget for large rosters)
  /** Rosters up to this size plan freely every tick (5v5 and small matches behave identically). */
  budgetRoster: 12,
  /** Low-latency A* plans per tick available to any bot on large rosters. */
  freePlansPerTick: 4,
  /** Fair round-robin A* plans per tick reserved for `(tick + id) % slices === 0` so no bot starves. */
  turnPlansPerTick: 4,
  /** Total A* node expansions per tick across bots on large rosters (at least one plan always runs). */
  nodesPerTick: 24_000,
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
const WAITING: Steer = { mx: 0, my: 0, arrived: false, failed: false };
/** Clearance kept from walls when cutting corners (m). */
const CLEARANCE = SOLDIER_RADIUS + 0.05;

interface NavBudget {
  active: boolean;
  tick: number;
  freeLeft: number;
  turnLeft: number;
  nodesLeft: number;
  plansDone: number;
  slices: number;
}

const budget: NavBudget = { active: false, tick: -1, freeLeft: 0, turnLeft: 0, nodesLeft: 0, plansDone: 0, slices: 1 };

/** Reset the per-tick A* planning budget for `botCommands` (inactive on rosters <= NAV.budgetRoster). */
export function beginNavTick(ctx: SimContext): void {
  const n = ctx.state.soldiers.length;
  if (n <= NAV.budgetRoster) {
    budget.active = false;
    return;
  }
  budget.active = true;
  budget.tick = ctx.state.tick;
  budget.freeLeft = NAV.freePlansPerTick;
  budget.turnLeft = NAV.turnPlansPerTick;
  budget.nodesLeft = NAV.nodesPerTick;
  budget.plansDone = 0;
  budget.slices = Math.max(1, Math.ceil(n / NAV.turnPlansPerTick));
}

/** Close the per-tick A* planning budget once `botCommands` finishes. */
export function endNavTick(): void {
  budget.active = false;
}

/** Claim a per-tick A* planning slot for `s`, or return false to defer planning until a later tick. */
function takePlanSlot(s: Soldier): boolean {
  if (!budget.active) return true;
  if (budget.plansDone > 0 && budget.nodesLeft <= 0) return false;
  if ((budget.tick + s.id) % budget.slices === 0 && budget.turnLeft > 0) {
    budget.turnLeft--;
    budget.plansDone++;
    return true;
  }
  if (budget.freeLeft > 0) {
    budget.freeLeft--;
    budget.plansDone++;
    return true;
  }
  return false;
}

const pointCache = new WeakMap<GameMap, readonly Vec2[]>();
const gridCache = new WeakMap<GameMap, WalkGrid>();
const obstacleCache = new WeakMap<GameMap, readonly CircleObstacle[]>();
const OBS_CELL = 16;
const obsHashCache = new WeakMap<GameMap, { cw: number; ch: number; cells: Map<number, CircleObstacle[]> }>();

/** Spatial bucket lookup for static nav obstacles on maps with many props. */
function obstacleBuckets(map: GameMap): { cw: number; ch: number; cells: Map<number, CircleObstacle[]> } | null {
  const list = navObstacles(map);
  if (list.length <= 64) return null;
  let cached = obsHashCache.get(map);
  if (!cached) {
    const cw = Math.ceil(map.w / OBS_CELL);
    const ch = Math.ceil(map.h / OBS_CELL);
    const cells = new Map<number, CircleObstacle[]>();
    for (const o of list) {
      const r = o.r + CLEARANCE;
      const x0 = Math.max(0, Math.floor((o.x - r) / OBS_CELL));
      const x1 = Math.min(cw - 1, Math.floor((o.x + r) / OBS_CELL));
      const y0 = Math.max(0, Math.floor((o.y - r) / OBS_CELL));
      const y1 = Math.min(ch - 1, Math.floor((o.y + r) / OBS_CELL));
      for (let cy = y0; cy <= y1; cy++) {
        for (let cx = x0; cx <= x1; cx++) {
          const k = cy * cw + cx;
          let bucket = cells.get(k);
          if (!bucket) { bucket = []; cells.set(k, bucket); }
          bucket.push(o);
        }
      }
    }
    cached = { cw, ch, cells };
    obsHashCache.set(map, cached);
  }
  return cached;
}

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
          if (map.inBounds(tx, ty) && smath.hypot(tx + 0.5 - o.x, ty + 0.5 - o.y) < reach) taken[ty * map.w + tx] = 1;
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
  if (b.goalX < 0 || smath.hypot(gx - b.goalX, gy - b.goalY) > NAV.repath) setGoal(b, gx, gy);
  if (smath.hypot(b.goalX - s.x, b.goalY - s.y) <= NAV.arrive) return ARRIVED;
  if (b.stuckCount >= NAV.giveUp) {
    b.stuckCount = 0;
    return FAILED;
  }
  if (b.path.length === 0) {
    if (!takePlanSlot(s)) return WAITING;
    if (!plan(ctx, s, b)) return FAILED;
  }
  // A building has gone up across the way since the path was planned (sim/bot-buildings.ts): planned again, round it.
  // (Only a leg long enough to have been a short cut: a step to the next tile is the grid's own, clear when it was made.)
  const next = b.path[b.pathIndex];
  if (next && dist(s, next) > NAV.recheck && pathBlocked(ctx, s, next.x, next.y)) {
    if (!takePlanSlot(s)) return WAITING;
    if (!plan(ctx, s, b)) return FAILED;
  }
  // A tile raised across it (sandbags, a wall: sim/damage/owned-tiles.ts) — on its next point or over the leg to it.
  // (Looked at a few times a second, each bot on its own tick: a path is planned again at most that often.)
  const ahead = b.path[b.pathIndex];
  if (ahead && (ctx.state.tick + s.id) % NAV.retile === 0 && tilesBlock(ctx, s, ahead.x, ahead.y)) {
    if (!takePlanSlot(s)) return WAITING;
    if (!plan(ctx, s, b)) return FAILED;
  }
  // On large maps (HPA*), a coarse portal waypoint beyond local refinement may have walls in between: refine locally when reached.
  const portalAhead = b.path[b.pathIndex];
  if (portalAhead && needsHpa(ctx.map) && dist(s, portalAhead) > 4 && !walkClear(ctx.map, s.x, s.y, portalAhead.x, portalAhead.y)) {
    if (!takePlanSlot(s)) return WAITING;
    if (!plan(ctx, s, b)) return FAILED;
  }
  const path = b.path;
  while (b.pathIndex < path.length - 1 && dist(s, path[b.pathIndex]!) <= NAV.reach) b.pathIndex++;
  for (let k = 0; k < NAV.shortcuts && b.pathIndex < path.length - 1; k++) {
    const p = path[b.pathIndex + 1]!;
    if (dist(s, p) > NAV.lookAhead || !walkClear(ctx.map, s.x, s.y, p.x, p.y) || !buildingsClear(ctx, s.x, s.y, p.x, p.y) || crossesDeepWater(ctx.map, s.x, s.y, p.x, p.y)) break;
    b.pathIndex++;
  }
  const p = path[b.pathIndex]!;
  const d = dist(s, p);
  if (d <= NAV.arrive && b.pathIndex === path.length - 1) return ARRIVED;
  return { mx: (p.x - s.x) / d, my: (p.y - s.y) / d, arrived: false, failed: false };
}

const dist = (s: Soldier, p: Vec2): number => smath.hypot(p.x - s.x, p.y - s.y);

/** Plan an A* path to the brain's goal (or the nearest tile a bot can stand on), round what would hurt it (sim/bot-hazards.ts). */
function plan(ctx: SimContext, s: Soldier, b: BotBrain): boolean {
  // Round what is built, too (sim/bot-buildings.ts: the grid itself where nothing is), and water traversal costs.
  const base = waterGrid(ctx.map, buildingGrid(ctx, hazardGrid(ctx, s, botGrid(ctx.map)), s));
  // Through the shut doors it can open, at a cost (sim/bot-doors.ts: the grid itself on a map without doors). A guard
  // on its rounds keeps its keys for where there is no other way: the way without unlocking anything first.
  if (keysOf(s) === KEYS.LastResort && planOn(ctx, s, b, doorGrid(ctx, s, base, false))) return true;
  return planOn(ctx, s, b, doorGrid(ctx, s, base));
}

/** Plan the brain's path over `grid` (false: no way). */
function planOn(ctx: SimContext, s: Soldier, b: BotBrain, grid: WalkGrid): boolean {
  const map = ctx.map;
  const start = nearestWalkable(grid, Math.floor(s.x), Math.floor(s.y));
  const end = nearestWalkable(grid, Math.floor(b.goalX), Math.floor(b.goalY));
  if (!start || !end) return false;
  const tiles = needsHpa(map)
    ? findHpaPath(map, grid, start.x, start.y, end.x, end.y)
    : findPath(grid, start.x, start.y, end.x, end.y, Math.max(NAV.searchNodes, (map.w * map.h) >> 2));
  if (budget.active) budget.nodesLeft -= lastPathExpanded();
  if (!tiles) return false;
  const inTile = Math.floor(b.goalX) === end.x && Math.floor(b.goalY) === end.y;
  const last = inTile ? { x: b.goalX, y: b.goalY } : { x: end.x + 0.5, y: end.y + 0.5 };
  b.path = [...tiles.slice(0, -1), last];
  b.pathIndex = 0;
  return true;
}

/** A body could walk straight from a to b: no solid within CLEARANCE of the line, no blocking prop or dummy. */
export function walkClear(map: GameMap, ax: number, ay: number, bx: number, by: number): boolean {
  const len = smath.hypot(bx - ax, by - ay);
  if (len < 1e-6) return true;
  const ux = (bx - ax) / len;
  const uy = (by - ay) / len;
  for (const off of [-CLEARANCE, 0, CLEARANCE]) {
    if (traceTiles(map, ax - uy * off, ay + ux * off, ux, uy, len)) return false;
  }
  const hash = obstacleBuckets(map);
  if (!hash) {
    for (const o of navObstacles(map)) {
      const along = Math.max(0, Math.min(len, (o.x - ax) * ux + (o.y - ay) * uy));
      if (smath.hypot(ax + ux * along - o.x, ay + uy * along - o.y) < o.r + CLEARANCE) return false;
    }
    return true;
  }
  const minX = Math.max(0, Math.floor((Math.min(ax, bx) - CLEARANCE) / OBS_CELL));
  const maxX = Math.min(hash.cw - 1, Math.floor((Math.max(ax, bx) + CLEARANCE) / OBS_CELL));
  const minY = Math.max(0, Math.floor((Math.min(ay, by) - CLEARANCE) / OBS_CELL));
  const maxY = Math.min(hash.ch - 1, Math.floor((Math.max(ay, by) + CLEARANCE) / OBS_CELL));
  for (let cy = minY; cy <= maxY; cy++) {
    for (let cx = minX; cx <= maxX; cx++) {
      const bucket = hash.cells.get(cy * hash.cw + cx);
      if (!bucket) continue;
      for (const o of bucket) {
        const along = Math.max(0, Math.min(len, (o.x - ax) * ux + (o.y - ay) * uy));
        if (smath.hypot(ax + ux * along - o.x, ay + uy * along - o.y) < o.r + CLEARANCE) return false;
      }
    }
  }
  return true;
}

/** A body could stand at (x, y): no solid tile, blocking prop or dummy overlapping it (touching is fine). */
export function roomFor(map: GameMap, x: number, y: number): boolean {
  const r = SOLDIER_RADIUS - 0.02;
  const tx0 = Math.floor(x - r);
  const tx1 = Math.floor(x + r);
  const ty0 = Math.floor(y - r);
  const ty1 = Math.floor(y + r);
  // No body stands at a place that is none (a position that is no number: sim/collision.ts `tileRange`).
  if (!tileRange(tx0, tx1, ty0, ty1)) return false;
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      if (!map.isSolid(tx, ty)) continue;
      const cx = Math.min(tx + 1, Math.max(tx, x));
      const cy = Math.min(ty + 1, Math.max(ty, y));
      if (smath.hypot(x - cx, y - cy) < r) return false;
    }
  }
  const hash = obstacleBuckets(map);
  if (!hash) {
    for (const o of navObstacles(map)) if (smath.hypot(x - o.x, y - o.y) < o.r + r) return false;
    return true;
  }
  const cx = Math.max(0, Math.min(hash.cw - 1, Math.floor(x / OBS_CELL)));
  const cy = Math.max(0, Math.min(hash.ch - 1, Math.floor(y / OBS_CELL)));
  const bucket = hash.cells.get(cy * hash.cw + cx);
  if (bucket) {
    for (const o of bucket) if (smath.hypot(x - o.x, y - o.y) < o.r + r) return false;
  }
  return true;
}
