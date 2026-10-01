/**
 * A guard's post and its patrol route, as the map says them (docs/plan M14: "patrol routes drawn on the map").
 *
 * - **A post** is a `guard-post` placement (sim/map-placements.ts): where a guard starts, the way it faces, and — its
 *   `params.route` — the route it walks.
 * - **A route** is every stop that names it: the legend's `waypoint` markers with that `route`, and the `waypoint`
 *   placements with that `params.route`. Its stops are walked in ascending `params.order`; stops with the same order,
 *   or with none (a marker has none: they come last), nearest next — from the post for the first. At a stop the guard
 *   stands `params.wait` seconds (when it says nothing, he walks on) looking along `params.look` (rad; `true`: the
 *   placement's own angle; absent: as he came). Then the next, and after the last the first again: a loop.
 *
 * Read from the map alone and kept per map (derived, never state): the state holds only which stop a guard heads for.
 */
import type { GameMap } from "../game-map";
import type { EntityPlacement } from "../map-placements";

export const ROUTE = {
  /** Seconds a guard stands at a stop that says nothing: he walks on. */
  wait: 0,
  /** A guard this near a post (m) as it begins to think has that post: its route is the post's. */
  post: 0.8,
} as const;

/** The placement kinds a route is read from. */
export const POST_KIND = "guard-post";
export const STOP_KIND = "waypoint";

/** A stop of a route. */
export interface Stop {
  readonly x: number;
  readonly y: number;
  /** Seconds a guard stands here. */
  readonly wait: number;
  /** The way it looks meanwhile (rad), or null: as it came. */
  readonly look: number | null;
}

/** A stop as the map gives it: with its order (Infinity: none). */
interface Raw extends Stop {
  readonly order: number;
}

/** A waypoint placement as a stop. */
function placed(p: EntityPlacement): Raw {
  const order = p.params?.order;
  const wait = p.params?.wait;
  const look = p.params?.look;
  return {
    x: p.x,
    y: p.y,
    order: typeof order === "number" && Number.isFinite(order) ? order : Number.POSITIVE_INFINITY,
    wait: typeof wait === "number" && wait >= 0 ? wait : ROUTE.wait,
    look: typeof look === "number" && Number.isFinite(look) ? look : look === true ? p.angle : null,
  };
}

/** Every stop that names route `name`, in the map's order: its markers, then its placements. */
function stopsOf(map: GameMap, name: string): Raw[] {
  const out: Raw[] = [];
  for (const w of map.data.waypoints) if (w.route === name) out.push({ x: w.x, y: w.y, order: Number.POSITIVE_INFINITY, wait: ROUTE.wait, look: null });
  for (const p of map.data.entities) if (p.kind === STOP_KIND && p.params?.route === name) out.push(placed(p));
  return out;
}

/**
 * The stops in the order they are walked from (fromX, fromY): ascending order; among those of one order (or of
 * none), the nearest to the stop before — the first of the map's on a tie.
 */
function inOrder(stops: readonly Raw[], fromX: number, fromY: number): Stop[] {
  const left = [...stops];
  const out: Stop[] = [];
  let x = fromX;
  let y = fromY;
  while (left.length > 0) {
    let least = Number.POSITIVE_INFINITY;
    for (const s of left) least = Math.min(least, s.order);
    let best = -1;
    let bestD = Number.POSITIVE_INFINITY;
    for (let i = 0; i < left.length; i++) {
      const s = left[i]!;
      if (s.order !== least) continue;
      const d = (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y);
      if (d < bestD) {
        best = i;
        bestD = d;
      }
    }
    const next = left.splice(best, 1)[0]!;
    out.push({ x: next.x, y: next.y, wait: next.wait, look: next.look });
    x = next.x;
    y = next.y;
  }
  return out;
}

/** Each map's routes as walked from a post, by "name@x,y" (the map's stops never move). */
const ROUTES = new WeakMap<GameMap, Map<string, readonly Stop[]>>();

/** The stops of route `name` in the order a guard posted at (fromX, fromY) walks them (none for no name, or a name no stop has). */
export function routeStops(map: GameMap, name: string, fromX: number, fromY: number): readonly Stop[] {
  if (name === "") return NO_STOPS;
  let routes = ROUTES.get(map);
  if (!routes) {
    routes = new Map();
    ROUTES.set(map, routes);
  }
  const key = `${name}@${fromX},${fromY}`;
  let stops = routes.get(key);
  if (!stops) {
    stops = inOrder(stopsOf(map, name), fromX, fromY);
    routes.set(key, stops);
  }
  return stops;
}

const NO_STOPS: readonly Stop[] = [];

/** The map's guard post at (x, y) — within ROUTE.post of it; the nearest, the first of the map's on a tie —, or null. */
export function postAt(map: GameMap, x: number, y: number): EntityPlacement | null {
  let best: EntityPlacement | null = null;
  let bestD = ROUTE.post * ROUTE.post;
  for (const p of map.data.entities) {
    if (p.kind !== POST_KIND) continue;
    const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
    if (d < bestD || (best === null && d === bestD)) {
      best = p;
      bestD = d;
    }
  }
  return best;
}

/** The route a post names ("": none). */
export function routeOf(post: EntityPlacement | null): string {
  const route = post?.params?.route;
  return typeof route === "string" ? route : "";
}
