/**
 * A guard's beat (docs/plan M14: the lamps are the guards' to keep burning): the lamps whose light falls where it
 * walks — its way from stop to stop of its route, round the loop, planned as it plans it on its rounds (sim/bot-nav.ts:
 * through the doors it opens, its keys a last resort) — or, with no route to walk, where it stands. A lamp gone dark
 * on its beat is its business (sim/guards/lamps.ts); one that lights only somebody else's is not.
 *
 * Judged once, as the guard begins to think, on the house as it is then (a shut door stops a lamp's light as a wall
 * does), and kept in its mind (`GuardMind.beat`): state, so a snapshot loaded later has the beat it was made with.
 */
import type { Vec2 } from "../../core/math";
import * as smath from "../../core/smath";
import { doorGrid } from "../bot-doors";
import { botGrid, NAV } from "../bot-nav";
import type { SimContext } from "../context";
import { DARK_SIGHT } from "../dark-sight";
import type { GameMap } from "../game-map";
import { coneToward } from "../lamps/cone";
import { mapLamps, type MapLamp } from "../lamps/lamps";
import { clearLine } from "../los";
import { findPath, nearestWalkable } from "../pathfinding";
import { eyeAt } from "../stance";
import type { Soldier } from "../state";
import type { Stop } from "./route";

export const BEAT = {
  /** A lamp lights a point within this share of its light's radius (a floodlight: inside its cone), a line from it reaching a standing eye there. */
  share: 1,
  /** Metres between the points asked along a way no path was found for (the straight line is asked instead). */
  step: 1,
} as const;

/** A route is walked when it has two stops or more; with fewer its guard keeps a post. */
export const walked = (stops: readonly Stop[]): boolean => stops.length > 1;

/** Lamp `l`'s light falls — burning, would fall — on a standing guard at (x, y). */
export function lampLights(map: GameMap, l: MapLamp, x: number, y: number): boolean {
  const dx = x - l.x;
  const dy = y - l.y;
  const d2 = dx * dx + dy * dy;
  const reach = l.radius * BEAT.share;
  if (d2 > reach * reach) return false;
  const eye = eyeAt(0);
  if (coneToward(l.cone, dx, dy, eye - l.z) < DARK_SIGHT.coneLit) return false;
  return clearLine(map, l.x, l.y, l.z, x, y, eye);
}

/** The tiles' middles guard `s` walks from `a` to `b` on its rounds (without a key if there is such a way), or null: no way. */
function way(ctx: SimContext, s: Soldier, a: Readonly<Vec2>, b: Readonly<Vec2>): Vec2[] | null {
  const base = botGrid(ctx.map);
  const most = Math.max(NAV.searchNodes, (ctx.map.w * ctx.map.h) >> 2);
  for (const locks of [false, true]) {
    const grid = doorGrid(ctx, s, base, locks);
    const from = nearestWalkable(grid, Math.floor(a.x), Math.floor(a.y));
    const to = nearestWalkable(grid, Math.floor(b.x), Math.floor(b.y));
    const tiles = from && to ? findPath(grid, from.x, from.y, to.x, to.y, most) : null;
    if (tiles) return tiles;
  }
  return null;
}

/**
 * The lamps on the beat of guard `s`, posted at (postX, postY), that walks `stops` (sim/guards/route.ts
 * `routeStops`), by index, ascending: see the file's comment.
 */
export function beatLamps(ctx: SimContext, s: Soldier, stops: readonly Stop[], postX: number, postY: number): number[] {
  const map = ctx.map;
  const lamps = mapLamps(map);
  if (lamps.length === 0) return [];
  const on = lamps.map(() => false);
  const ask = (x: number, y: number): void => {
    if (!map.isWalkable(Math.floor(x), Math.floor(y))) return;
    for (let i = 0; i < lamps.length; i++) if (!on[i] && lampLights(map, lamps[i]!, x, y)) on[i] = true;
  };
  if (!walked(stops)) ask(stops[0]?.x ?? postX, stops[0]?.y ?? postY);
  else {
    for (let k = 0; k < stops.length; k++) {
      const a = stops[k]!;
      const b = stops[(k + 1) % stops.length]!;
      ask(a.x, a.y);
      const tiles = way(ctx, s, a, b);
      if (tiles) for (const p of tiles) ask(p.x, p.y);
      else {
        const n = Math.max(1, Math.ceil(smath.hypot(b.x - a.x, b.y - a.y) / BEAT.step));
        for (let j = 1; j < n; j++) ask(a.x + ((b.x - a.x) * j) / n, a.y + ((b.y - a.y) * j) / n);
      }
    }
  }
  const out: number[] = [];
  on.forEach((lit, i) => {
    if (lit) out.push(i);
  });
  return out;
}
