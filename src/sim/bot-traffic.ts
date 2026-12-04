/**
 * Bots and the soldiers in their way (split from sim/bot-nav.ts; solid
 * soldiers, sim/separate.ts). Bodies that move are not in the A* plan, so two
 * soldiers can meet where only one fits.
 *
 * - **Steering round** (`avoid`): a bot finding its way steers round a
 *   soldier it is closing on before they touch — past the side it is
 *   already on, keeping right of one dead ahead, so two meeting head-on
 *   pass each other where there is room for their personal spaces.
 * - **Getting unstuck** (`unstick`): a bot that wants to move but has not
 *   made progress for NAV.stuckTime sidesteps a wall and plans again; with a
 *   soldier in front (`blockerAhead`) it acts sooner and gives way
 *   (`giveWay`: backs off the way it came, or wherever there is room away
 *   from that soldier; at the elbow of a corridor straight back is a wall).
 * - **Right of way** (`rightOfWay`): of two bots pushing against each other,
 *   the one with a passing place nearer behind it — a tile where one can
 *   stand aside, `passingPlace` — backs off to it; the other keeps going
 *   (for up to NAV.patience). Even, the lower id goes first. So a bot in a
 *   one-tile dead end is never the one sent deeper into it, and two bots
 *   never both back off for ever.
 * A bot stuck NAV.giveUp times on the way to one goal gives the goal up
 * (`navigate` fails: patrol picks another point, search ends).
 */
import type { Vec2 } from "../core/math";
import * as smath from "../core/smath";
import { botGrid, NAV, replan, roomFor } from "./bot-nav";
import { ACTORS } from "./content";
import type { SimContext } from "./context";
import type { GameMap } from "./game-map";
import { botRandom } from "./random";
import type { BotBrain, Soldier } from "./state";
import { crowdOf, spacing } from "./teams/actors";
import { TICK_DT } from "./types";
import { LAYER } from "./world/entity";

const nearIds: number[] = [];

/** Largest crowdRadius among registered actors, for tight spatial-hash bounds without scanning the roster. */
function maxCrowd(): number {
  let r = 0;
  for (const a of ACTORS.all) if (a.crowdRadius > r) r = a.crowdRadius;
  return r;
}

/**
 * The move a bot makes this tick given the one it wants: a sidestep (or
 * backing off) while one is running; otherwise, if it has tried to move
 * without progress for too long, get out of the way — give way to a body in
 * front (`giveWay`: back the way it came, where there is room), or sidestep a
 * wall (half back, half to a random side) — and plan again.
 *
 * Right of way: a bot pinned against a bot that pushes too keeps going (for
 * up to NAV.patience) if it has the right of way (`rightOfWay`: the other
 * has a passing place nearer behind it), since the other gives way — unless
 * that bot is backing off into it, giving way to someone else: then it
 * gives way too, so a queue in a narrow passage unwinds. Being stuck counts
 * toward giving the goal up, except when giving way to a bot that is on its
 * way (it will clear the passage).
 */
export function unstick(ctx: SimContext, s: Soldier, b: BotBrain, mx: number, my: number): Vec2 {
  if (b.dodgeTimer > 0) {
    b.dodgeTimer = Math.max(0, b.dodgeTimer - TICK_DT);
    // Giving way, a step back that has run into a wall (a corridor's bend) ends early: the next give-way turns the way
    // there is room. (A sidestep round a wall runs its time: it slides along it.)
    if (smath.hypot(s.x - b.anchorX, s.y - b.anchorY) > NAV.stallDist) {
      b.anchorX = s.x;
      b.anchorY = s.y;
      b.stuckTimer = 0;
    } else if ((b.stuckTimer += TICK_DT) >= NAV.stallTime && soldierNear(ctx, s)) {
      // Still held up: it gives way again at once (and, stuck, it still counts as pushing to the other).
      b.dodgeTimer = 0;
      b.stuckTimer = NAV.bodyStuckTime;
    }
    // Over: it plans its way again from where the step took it (a path planned before could lead through a wall now).
    if (b.dodgeTimer === 0) replan(b);
    return { x: b.dodgeX, y: b.dodgeY };
  }
  // Finding its way (not fighting, not blind), it steers round a soldier it is about to walk into.
  const want = b.mode === "patrol" || b.mode === "search" ? avoid(ctx, s, mx, my) : { x: mx, y: my };
  if ((mx === 0 && my === 0) || smath.hypot(s.x - b.anchorX, s.y - b.anchorY) > NAV.stuckDist) {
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
  // A bot backing off into this one (giving way to someone else: its step back heads within 60° of this one) needs room:
  // pass it on down the line.
  const backingIn = o !== null && ob !== null && ob.dodgeTimer > 0 && backsToward(o, ob, s);
  if (o && pushing && !backingIn && rightOfWay(ctx, s, o) && b.stuckTimer < NAV.patience) return want;
  // The soldier that held it up is moving off out of its way (giving way): the way is opening, no wall to step round.
  if (!o && clearing(ctx, s, mx, my)) {
    b.stuckTimer = Math.min(b.stuckTimer, NAV.bodyStuckTime);
    return want;
  }
  if (!o && b.stuckTimer < NAV.stuckTime) return want;
  b.stuckTimer = 0;
  if (!pushing) b.stuckCount++;
  let dx: number;
  let dy: number;
  if (o) {
    // Back off to the nearest passing place, along the way there, for as long as that takes; else the way there is room.
    const pass = passingPlace(ctx.map, s, o);
    [dx, dy] = pass.first ? [pass.first[0] + 0.5 - s.x, pass.first[1] + 0.5 - s.y] : giveWay(ctx.map, s, o, mx, my);
    b.dodgeTimer = NAV.yieldTime * Math.min(NAV.yieldMost, Math.max(1, pass.depth / NAV.yieldTiles));
  } else {
    const side = botRandom(ctx.state) < 0.5 ? 1 : -1;
    dx = -0.5 * mx - my * side;
    dy = -0.5 * my + mx * side;
    b.dodgeTimer = NAV.dodgeTime;
  }
  const len = smath.hypot(dx, dy) || 1;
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
  const len = smath.hypot(mx, my);
  if (len < 1e-9 || !ctx.state.rules.solidSoldiers) return { x: mx, y: my };
  const ux = mx / len;
  const uy = my / len;
  // Its right hand (x right, y down): the way u turns clockwise on the screen.
  const rx = -uy;
  const ry = ux;
  let push = 0;
  let nearest = Infinity;
  const reach = smath.hypot(NAV.avoidAhead, crowdOf(s) + maxCrowd() + NAV.avoidMargin);
  for (const id of ctx.world.near(s.x, s.y, reach, LAYER.Body, nearIds)) {
    const o = ctx.world.soldier(id);
    if (!o || o === s || !o.alive || o.hidden) continue;
    const dx = o.x - s.x;
    const dy = o.y - s.y;
    const ahead = dx * ux + dy * uy;
    if (ahead <= 0 || ahead > NAV.avoidAhead || ahead >= nearest) continue;
    const side = dx * rx + dy * ry;
    // Past it with room for their personal spaces (sim/separate.ts `spacing`) and a little more.
    const clear = spacing(s, o) + NAV.avoidMargin;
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
  const v = smath.hypot(vx, vy);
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
  const od = smath.hypot(ox, oy) || 1;
  // Turn first to the side away from the body: the sign of (−m) × (o − s).
  const away = mx * oy - my * ox > 0 ? 1 : -1;
  for (const turn of YIELD_TURNS) {
    for (const side of turn === 0 ? [1] : [away, -away]) {
      const a = smath.atan2(-my, -mx) + side * turn;
      const dx = smath.cos(a);
      const dy = smath.sin(a);
      if ((dx * ox + dy * oy) / od > 0.5) continue;
      if (roomFor(map, s.x + dx * NAV.yieldRoom * 0.5, s.y + dy * NAV.yieldRoom * 0.5) && roomFor(map, s.x + dx * NAV.yieldRoom, s.y + dy * NAV.yieldRoom)) {
        return [dx, dy];
      }
    }
  }
  return [-mx, -my];
}

/** The nearest living soldier touching `s` and ahead of the way it wants to go (none when soldiers pass through each other). */
function blockerAhead(ctx: SimContext, s: Soldier, mx: number, my: number): Soldier | null {
  if (!ctx.state.rules.solidSoldiers) return null;
  let best: Soldier | null = null;
  let bestD = Infinity;
  const reach = crowdOf(s) + maxCrowd() + NAV.touch;
  for (const id of ctx.world.near(s.x, s.y, reach, LAYER.Body, nearIds)) {
    const o = ctx.world.soldier(id);
    if (!o || o === s || !o.alive || o.hidden) continue;
    const dx = o.x - s.x;
    const dy = o.y - s.y;
    const d = smath.hypot(dx, dy);
    if (d > spacing(s, o) + NAV.touch || d >= bestD || dx * mx + dy * my <= 0) continue;
    best = o;
    bestD = d;
  }
  return best;
}

/** A living soldier near enough to be the one `s` is giving way to (within their spacing, NAV.touch and NAV.clearing). */
function soldierNear(ctx: SimContext, s: Soldier): boolean {
  const reach = crowdOf(s) + maxCrowd() + NAV.touch + NAV.clearing;
  for (const id of ctx.world.near(s.x, s.y, reach, LAYER.Body, nearIds)) {
    const o = ctx.world.soldier(id);
    if (o && o !== s && o.alive && !o.hidden && smath.hypot(o.x - s.x, o.y - s.y) <= spacing(s, o) + NAV.touch + NAV.clearing) return true;
  }
  return false;
}

/** `o` (its brain `ob`) is stepping back toward `s`: its dodge within 60° of the way from it to `s`. */
function backsToward(o: Soldier, ob: BotBrain, s: Soldier): boolean {
  const dx = s.x - o.x;
  const dy = s.y - o.y;
  const d = smath.hypot(dx, dy);
  return d > 1e-9 && (ob.dodgeX * dx + ob.dodgeY * dy) / d > 0.5;
}

/** A living soldier just ahead of the way (mx, my) — within their spacing and NAV.clearing — moving on along it. */
function clearing(ctx: SimContext, s: Soldier, mx: number, my: number): boolean {
  const len = smath.hypot(mx, my);
  if (len < 1e-9) return false;
  const ux = mx / len;
  const uy = my / len;
  const reach = crowdOf(s) + maxCrowd() + NAV.touch + NAV.clearing;
  for (const id of ctx.world.near(s.x, s.y, reach, LAYER.Body, nearIds)) {
    const o = ctx.world.soldier(id);
    if (!o || o === s || !o.alive || o.hidden) continue;
    const dx = o.x - s.x;
    const dy = o.y - s.y;
    if (dx * ux + dy * uy <= 0 || smath.hypot(dx, dy) > spacing(s, o) + NAV.touch + NAV.clearing) continue;
    if (o.vx * ux + o.vy * uy > NAV.avoidClosing) return true;
  }
  return false;
}

/**
 * Whether `s` keeps going against `o` (both pushing): the one with a passing place nearer behind it backs off to it,
 * so the other keeps going; even, the lower id goes first.
 */
function rightOfWay(ctx: SimContext, s: Soldier, o: Soldier): boolean {
  const mine = passingPlace(ctx.map, s, o).depth;
  const theirs = passingPlace(ctx.map, o, s).depth;
  return mine !== theirs ? mine > theirs : s.id < o.id;
}

/** 4-neighbour steps on the bots' grid. */
const STEPS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** How far a bot is from a passing place (tiles; Infinity: none in reach), and the first tile on the way there (null: it is on one). */
interface Passing {
  depth: number;
  first: readonly [number, number] | null;
}

/**
 * How many tiles `s` has to back off, away from `o`, to a passing place — a tile of the bots' grid where one can
 * stand aside (`wideAt`) — never through the tiles `o` takes up (within their spacing); Infinity when none is within
 * NAV.passLook (a one-tile dead end). Its own tile counts (0): it can step aside where it is.
 */
function passingPlace(map: GameMap, s: Soldier, o: Soldier): Passing {
  const grid = botGrid(map);
  const sx = Math.floor(s.x);
  const sy = Math.floor(s.y);
  const keep = spacing(s, o);
  const seen = new Set<number>([sy * map.w + sx]);
  // Each tile of the search with the first step taken toward it.
  let ring: [number, number, number, number][] = [[sx, sy, -1, -1]];
  for (let depth = 0; depth <= NAV.passLook && ring.length > 0; depth++) {
    const next: [number, number, number, number][] = [];
    for (const [tx, ty, fx, fy] of ring) {
      if (wideAt(map, tx, ty)) return { depth, first: depth === 0 ? null : [fx, fy] };
      for (const [dx, dy] of STEPS) {
        const nx = tx + dx;
        const ny = ty + dy;
        const key = ny * map.w + nx;
        if (seen.has(key) || !map.inBounds(nx, ny) || !grid.isWalkable(nx, ny)) continue;
        seen.add(key);
        if (smath.hypot(nx + 0.5 - o.x, ny + 0.5 - o.y) < keep) continue;
        next.push(depth === 0 ? [nx, ny, nx, ny] : [nx, ny, fx, fy]);
      }
    }
    ring = next;
  }
  return NO_PASSING;
}

const NO_PASSING: Passing = { depth: Infinity, first: null };

/**
 * A tile where one soldier can stand aside for another: part of a 2 × 2 block of walkable tiles (two abreast fit) —
 * a room, a two-tile corridor; not a one-tile corridor, its elbow, its mouth or a doorway.
 */
function wideAt(map: GameMap, tx: number, ty: number): boolean {
  const grid = botGrid(map);
  const open = (x: number, y: number): boolean => map.inBounds(x, y) && grid.isWalkable(x, y);
  for (const [bx, by] of BLOCKS) {
    const x0 = tx + bx;
    const y0 = ty + by;
    if (open(x0, y0) && open(x0 + 1, y0) && open(x0, y0 + 1) && open(x0 + 1, y0 + 1)) return true;
  }
  return false;
}

/** The corners of the four 2 × 2 blocks a tile is in, from the tile. */
const BLOCKS: readonly (readonly [number, number])[] = [
  [-1, -1],
  [0, -1],
  [-1, 0],
  [0, 0],
];
