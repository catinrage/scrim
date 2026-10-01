import { clamp } from "../core/math";
import * as smath from "../core/smath";
import { circleOut, type Obb, type Push } from "./world/obb";

export interface BlockQuery {
  /** True when the tile blocks bodies of the given kind. */
  isBlocked(tx: number, ty: number): boolean;
}

export interface CircleObstacle {
  x: number;
  y: number;
  r: number;
}

export interface MoveResult {
  x: number;
  y: number;
  hit: boolean;
}

/** The most tiles across one body's tile loop spans, and the most steps one move takes: far more than any body is wide, or moves in a tick. */
const MAX_SPAN = 1024;
const MAX_STEPS = 256;

/**
 * [a0, a1] × [b0, b1] is a tile range a loop can walk to its end: whole numbers that count up, no wider than MAX_SPAN.
 * It is not when the position or the radius it came from was not finite, or absurd (past 2⁵³ a tile index no longer
 * counts up) — a `for` over such a range never ends (defect A10) — and then there is nothing there to visit.
 */
export const tileRange = (a0: number, a1: number, b0: number, b1: number): boolean =>
  Number.isSafeInteger(a0) && Number.isSafeInteger(b0) && a1 - a0 <= MAX_SPAN && b1 - b0 <= MAX_SPAN;

/** Push a circle out of any blocked tiles it overlaps. */
export function resolveTiles(q: BlockQuery, x: number, y: number, r: number): { x: number; y: number; hit: boolean } {
  let hit = false;
  for (let iter = 0; iter < 3; iter++) {
    let moved = false;
    const tx0 = Math.floor(x - r);
    const tx1 = Math.floor(x + r);
    const ty0 = Math.floor(y - r);
    const ty1 = Math.floor(y + r);
    // Nowhere a map could be (a position or a radius that is no number): nothing to be pushed out of.
    if (!tileRange(tx0, tx1, ty0, ty1)) break;
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (!q.isBlocked(tx, ty)) continue;
        const cx = clamp(x, tx, tx + 1);
        const cy = clamp(y, ty, ty + 1);
        const dx = x - cx;
        const dy = y - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 >= r * r) continue;
        if (d2 > 1e-10) {
          const d = Math.sqrt(d2);
          x += (dx / d) * (r - d);
          y += (dy / d) * (r - d);
        } else {
          // Center inside the tile: exit along the shortest axis.
          const left = x - tx;
          const right = tx + 1 - x;
          const up = y - ty;
          const down = ty + 1 - y;
          const m = Math.min(left, right, up, down);
          if (m === left) x = tx - r;
          else if (m === right) x = tx + 1 + r;
          else if (m === up) y = ty - r;
          else y = ty + 1 + r;
        }
        moved = true;
        hit = true;
      }
    }
    if (!moved) break;
  }
  return { x, y, hit };
}

/**
 * Push a circle out of the obstacles it overlaps. A few passes, so one pushed
 * out of a body into a prop behind it (squeezed between the two) is pushed
 * back out of that too, as resolveTiles does for tiles.
 */
function resolveCircles(obstacles: readonly CircleObstacle[], x: number, y: number, r: number): { x: number; y: number } {
  for (let iter = 0; iter < 4; iter++) {
    let moved = false;
    for (const o of obstacles) {
      const dx = x - o.x;
      const dy = y - o.y;
      const min = r + o.r;
      const d2 = dx * dx + dy * dy;
      if (d2 >= min * min * (1 - 1e-12)) continue;
      moved = true;
      if (d2 < 1e-12) {
        // Exactly on top of it (two soldiers spawned on one point): out along +x, the same way every time.
        x = o.x + min;
        continue;
      }
      const d = Math.sqrt(d2);
      x = o.x + (dx / d) * min;
      y = o.y + (dy / d) * min;
    }
    if (!moved) break;
  }
  return { x, y };
}

/**
 * A box obstacle (appended, the vehicles: a hull, a wreck — sim/world/obb.ts): a turned box in plan a body cannot
 * walk into; it slides along its sides and round its corners.
 */
export type BoxObstacle = Obb;

/** No boxes (the default: everything before the vehicles). */
export const NO_BOXES: readonly BoxObstacle[] = [];

const boxPush: Push = { nx: 0, ny: 0, depth: 0 };

/** Push a circle out of the boxes it overlaps (a few passes, as for circles). */
function resolveBoxes(boxes: readonly BoxObstacle[], x: number, y: number, r: number): { x: number; y: number } {
  for (let iter = 0; iter < 3; iter++) {
    let moved = false;
    for (const b of boxes) {
      if (!circleOut(b, x, y, r, boxPush)) continue;
      x += boxPush.nx * boxPush.depth;
      y += boxPush.ny * boxPush.depth;
      moved = true;
    }
    if (!moved) break;
  }
  return { x, y };
}

/**
 * Moves a circle by (dx, dy) with sub-stepping, sliding along walls and round obstacles (and boxes: hulls).
 * It always ends: see MAX_STEPS and `tileRange`.
 */
export function moveCircle(
  q: BlockQuery,
  obstacles: readonly CircleObstacle[],
  x: number,
  y: number,
  r: number,
  dx: number,
  dy: number,
  boxes: readonly BoxObstacle[] = NO_BOXES,
): MoveResult {
  const steps = Math.max(1, Math.ceil(smath.hypot(dx, dy) / (r * 0.45)));
  // A move no body makes — not a number, or hundreds of its own radii in one go (a body of no size: any) — goes
  // nowhere: it is stopped where it stands, as against a wall, rather than stepped for ever.
  if (!(steps <= MAX_STEPS)) return { x, y, hit: true };
  let hit = false;
  for (let i = 0; i < steps; i++) {
    x += dx / steps;
    y += dy / steps;
    const c0 = resolveCircles(obstacles, x, y, r);
    const c = boxes.length > 0 ? resolveBoxes(boxes, c0.x, c0.y, r) : c0;
    const t = resolveTiles(q, c.x, c.y, r);
    x = t.x;
    y = t.y;
    hit = hit || t.hit;
  }
  return { x, y, hit };
}
