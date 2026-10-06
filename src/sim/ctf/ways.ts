/**
 * The ways about a map of Capture the Flag (derived, never state, never a map by its id): for each flag base, the way
 * to its stand from every tile a bot walks (sim/bot-nav.ts `botGrid`; the field is sim/strike/bot-field.ts's walk
 * along the grid, as A* walks it). Worked out once a map, on first use.
 *
 * - **Reach** (`reachable`): a dropped flag lying where no way leads back to its stand — on a solid, beyond what any
 *   body can walk to — is out of reach, and goes home at once (sim/ctf/flag.ts).
 * - **Legs** (`legToward`): the bots' long walks — a base 150 m off on Dust Valley — go a leg at a time down the
 *   field, so the A* of each leg stays short (sim/bot-nav.ts gives a search up after so many tiles).
 * - **How far** (`wayTo`): the way to a stand from a point, in metres.
 */
import { botGrid } from "../bot-nav";
import type { GameMap } from "../game-map";
import { nearestWalkable, type WalkGrid } from "../pathfinding";
import { descend, field, type Point } from "../strike/bot-field";
import { basesOf } from "./map";

/** A base's field: the way to its stand from every tile (m; -1: no way), by the base's index among the map's. */
interface MapWays {
  readonly grid: WalkGrid;
  readonly fields: readonly Float64Array[];
}

const WAYS = new WeakMap<GameMap, MapWays>();

function waysOf(map: GameMap): MapWays {
  let ways = WAYS.get(map);
  if (ways) return ways;
  const grid = botGrid(map);
  const fields = basesOf(map.data).map((r) => {
    const at = nearestWalkable(grid, Math.floor(r.x), Math.floor(r.y));
    return at ? field(grid, [at.y * grid.w + at.x]) : new Float64Array(grid.w * grid.h).fill(-1);
  });
  ways = { grid, fields };
  WAYS.set(map, ways);
  return ways;
}

/** The tile a body at (x, y) stands on for the field, or -1: none near (within a tile). */
function tileAt(grid: WalkGrid, x: number, y: number): number {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (tx >= 0 && ty >= 0 && tx < grid.w && ty < grid.h && grid.isWalkable(tx, ty)) return ty * grid.w + tx;
  const near = nearestWalkable(grid, tx, ty, 1);
  return near ? near.y * grid.w + near.x : -1;
}

/** The way (m) from (x, y) to the stand of base `base` (an index among the map's bases); Infinity: none. */
export function wayTo(map: GameMap, base: number, x: number, y: number): number {
  const ways = waysOf(map);
  const f = ways.fields[base];
  const i = tileAt(ways.grid, x, y);
  if (!f || i < 0 || f[i]! < 0) return Number.POSITIVE_INFINITY;
  return f[i]!;
}

/** Can a body walk from (x, y) to the stand of base `base`: is the place within reach? */
export const reachable = (map: GameMap, base: number, x: number, y: number): boolean => Number.isFinite(wayTo(map, base, x, y));

/**
 * Where a walker at (x, y) heads next on its way to the stand of base `base`: the point `leg` m down the way (the
 * stand itself, when it is nearer), or null: no way leads there.
 */
export function legToward(map: GameMap, base: number, x: number, y: number, leg: number): Point | null {
  const ways = waysOf(map);
  const f = ways.fields[base];
  const i = tileAt(ways.grid, x, y);
  if (!f || i < 0 || f[i]! < 0) return null;
  const path = descend(ways.grid, f, i);
  const w = ways.grid.w;
  let pick = path[path.length - 1] ?? i;
  for (const j of path) {
    if (f[i]! - f[j]! >= leg) {
      pick = j;
      break;
    }
  }
  return { x: (pick % w) + 0.5, y: Math.floor(pick / w) + 0.5 };
}
