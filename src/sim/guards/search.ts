/**
 * Where guards search once the alarm is on (docs/plan M14: "guards run to where you were last seen and search for
 * about a minute"; "rooms, behind doors").
 *
 * - **Search spots** are the map's: every route's stops and every guard post (where guards know to look), both
 *   sides of every doorway, and the floor in front of every safe — read once per map, on floor a guard can stand on.
 * - **The next one** (`nextSpot`) for a guard is the nearest it has not been to in this search, within
 *   SEARCH.radius of where the thief was last seen, that no other guard is on its way to: so the guards spread
 *   through the rooms round that place instead of all walking to the same corner.
 * - **None left**: it makes spots up (`madeSpot`) on widening rings round that place, and starts the list again.
 * - **Who answers** an alarm (`answers`): the guards nearest the place, as many as the difficulty says.
 *
 * Derived from the map and the state alone, never kept: the state holds which spots a guard has been to.
 */
import * as smath from "../../core/smath";
import { botGrid } from "../bot-nav";
import type { SimContext } from "../context";
import type { GameMap } from "../game-map";
import { nearestWalkable } from "../pathfinding";
import { friendly } from "../teams/teams";
import { POST_KIND, STOP_KIND } from "./route";
import type { GuardMind } from "./types";
import type { KnownSoldier } from "../known";

export const SEARCH = {
  /** Spots within this of where the thief was last seen are searched (m). */
  radius: 16,
  /** A doorway's two spots, and a safe's one, lie this far from its middle (m). */
  beside: 1.4,
  /** Made-up spots: the first ring's radius (m), what each next ring adds, how many rings, and the turn from one spot to the next (rad: the golden angle). */
  ring: 4,
  grow: 2.5,
  rings: 3,
  turn: 2.39996,
} as const;

/** `GuardMind.spot` while it heads for a spot it made up; and for none. */
export const MADE = -2;
export const NO_SPOT = -1;

interface Spot {
  readonly x: number;
  readonly y: number;
}

const SPOTS = new WeakMap<GameMap, { readonly version: number; readonly spots: readonly Spot[] }>();

/** The map's search spots, in the map's order (see the file's comment; rebuilt when tiles change). */
export function searchSpots(map: GameMap): readonly Spot[] {
  const cached = SPOTS.get(map);
  if (cached && cached.version === map.version) return cached.spots;
  const grid = botGrid(map);
  const out: Spot[] = [];
  const add = (x: number, y: number): void => {
    if (grid.isWalkable(Math.floor(x), Math.floor(y)) && !out.some((p) => smath.hypot(p.x - x, p.y - y) < 0.75)) out.push({ x, y });
  };
  for (const w of map.data.waypoints) add(w.x, w.y);
  for (const p of map.data.entities) {
    const ux = smath.cos(p.angle);
    const uy = smath.sin(p.angle);
    if (p.kind === STOP_KIND || p.kind === POST_KIND) add(p.x, p.y);
    else if (p.kind === "door") {
      const cx = Math.floor(p.x) + 0.5;
      const cy = Math.floor(p.y) + 0.5;
      add(cx + ux * SEARCH.beside, cy + uy * SEARCH.beside);
      add(cx - ux * SEARCH.beside, cy - uy * SEARCH.beside);
    } else if (p.kind === "safe") add(p.x + ux * SEARCH.beside, p.y + uy * SEARCH.beside);
  }
  SPOTS.set(map, { version: map.version, spots: out });
  return out;
}

/** Another living guard of `s`'s side heads for spot `i`. */
function taken(ctx: SimContext, s: Readonly<KnownSoldier>, i: number): boolean {
  for (const o of ctx.state.soldiers) if (o.id !== s.id && o.alive && o.bot?.guard?.spot === i && friendly(ctx.state, s, o)) return true;
  return false;
}

/** The search spot guard `s` goes to next (see the file's comment), or NO_SPOT: none is left. */
export function nextSpot(ctx: SimContext, s: Readonly<KnownSoldier>, g: Readonly<GuardMind>): number {
  const spots = searchSpots(ctx.map);
  let best = NO_SPOT;
  let bestD = Number.POSITIVE_INFINITY;
  for (let i = 0; i < spots.length; i++) {
    const p = spots[i]!;
    if (smath.hypot(p.x - g.x, p.y - g.y) > SEARCH.radius || g.searched.includes(i) || taken(ctx, s, i)) continue;
    const d = smath.hypot(p.x - s.x, p.y - s.y);
    if (d < bestD) {
      best = i;
      bestD = d;
    }
  }
  return best;
}

/**
 * The `n`-th spot guard `s` makes up round where the thief was last seen (`g.x`, `g.y`): on rings that widen, each
 * a golden angle on from the last and from another guard's, on the nearest floor it can stand on.
 */
export function madeSpot(ctx: SimContext, s: Readonly<KnownSoldier>, g: Readonly<GuardMind>, n: number, out: { x: number; y: number }): void {
  const r = SEARCH.ring + SEARCH.grow * (n % SEARCH.rings);
  const a = (n + s.id * 0.37) * SEARCH.turn;
  const x = Math.min(ctx.map.w - 1, Math.max(1, g.x + smath.cos(a) * r));
  const y = Math.min(ctx.map.h - 1, Math.max(1, g.y + smath.sin(a) * r));
  const tile = nearestWalkable(botGrid(ctx.map), Math.floor(x), Math.floor(y));
  out.x = tile ? tile.x + 0.5 : g.x;
  out.y = tile ? tile.y + 0.5 : g.y;
}

/** Guard `s` is one of the `n` guards of its side nearest (x, y): those who answer an alarm there (the lower id on a tie). */
export function answers(ctx: SimContext, s: Readonly<KnownSoldier>, x: number, y: number, n: number): boolean {
  const d = smath.hypot(s.x - x, s.y - y);
  let nearer = 0;
  for (const o of ctx.state.soldiers) {
    if (o.id === s.id || !o.alive || !o.bot || !friendly(ctx.state, s, o)) continue;
    const od = smath.hypot(o.x - x, o.y - y);
    if (od < d || (od === d && o.id < s.id)) nearer++;
  }
  return nearer < n;
}
