/**
 * What Capture the Flag's bots read of a map (sim/ctf/bot-brain.ts): worked out once a map from its bases
 * (sim/ctf/map.ts), its ways (sim/ctf/ways.ts) and its named places — derived, never state, never a map by its id.
 *
 * - **Way points** for a run from one base to the other (`viasFor`): the map's bot waypoints and the middles of its
 *   callouts that lie well clear of both bases and on a way between them no more than `CTF_BOTS.viaDetour` longer than
 *   the straight one — the lanes, the courtyards, the tunnels a run may go by, so that runs differ.
 * - **Guard spots** round each base (`guardOf`): standing places 3–7 m from the stand, all round it, each with a clear
 *   sight of the stand at eye height, watching **the way in** — the place on the way from the stand toward the other
 *   base a few metres out, where an enemy coming for the flag shows first.
 */
import * as smath from "../../core/smath";
import { botGrid, roomFor } from "../bot-nav";
import type { GameMap } from "../game-map";
import { clearLine } from "../los";
import { regionsOf } from "../map-regions";
import { EYE_HEIGHT } from "../types";
import { CTF_BOTS } from "./bot-types";
import { basesOf } from "./map";
import { legToward, wayTo } from "./ways";

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A place to stand, and which way to watch from it (rad). */
export interface Spot extends Point {
  readonly face: number;
}

/** How a base is held: its guard spots (all round the stand), and the way in they watch. */
export interface Guard {
  readonly spots: readonly Spot[];
  readonly way: Point;
}

interface BotMap {
  readonly version: number;
  /** Way points by run: `vias[from][to]` (indices of bases). */
  readonly vias: (readonly Point[])[][];
  readonly guards: readonly Guard[];
}

const PLANS = new WeakMap<GameMap, BotMap>();

/** How far out from the stand the way in is watched (m, down the way toward the other base). */
const WAY_OUT = 9;

function planOf(map: GameMap): BotMap {
  let plan = PLANS.get(map);
  if (plan && plan.version === map.version) return plan;
  const bases = basesOf(map.data);
  const points: Point[] = [...map.data.waypoints.map((w) => ({ x: w.x, y: w.y })), ...regionsOf(map.data, "callout").map((r) => ({ x: r.x, y: r.y }))];
  const vias = bases.map((from, i) => bases.map((_to, j) => (i === j ? [] : viaPoints(map, points, i, j, from))));
  const guards = bases.map((base, i) => guardFor(map, base, i, bases.length > 1 ? (i + 1) % bases.length : -1));
  plan = { version: map.version, vias, guards };
  PLANS.set(map, plan);
  return plan;
}

/** The way points of a run from base `from` (its stand at `start`) to base `to` (see the header). */
function viaPoints(map: GameMap, points: readonly Point[], from: number, to: number, start: Point): Point[] {
  const straight = wayTo(map, to, start.x, start.y);
  if (!Number.isFinite(straight)) return [];
  const out: Point[] = [];
  for (const p of points) {
    const a = wayTo(map, from, p.x, p.y);
    const b = wayTo(map, to, p.x, p.y);
    if (!Number.isFinite(a) || !Number.isFinite(b) || a < CTF_BOTS.viaClear || b < CTF_BOTS.viaClear) continue;
    if (a + b > straight * (1 + CTF_BOTS.viaDetour)) continue;
    if (out.some((q) => smath.hypot(q.x - p.x, q.y - p.y) < CTF_BOTS.viaNear * 2)) continue;
    out.push(p);
  }
  return out;
}

/** Base `index`'s guard (see the header); `other`: the base its enemies come from (-1: none). */
function guardFor(map: GameMap, base: Point, index: number, other: number): Guard {
  const way = (other >= 0 ? legToward(map, other, base.x, base.y, WAY_OUT) : null) ?? { x: base.x + WAY_OUT, y: base.y };
  const grid = botGrid(map);
  const spots: Spot[] = [];
  for (let k = 0; k < CTF_BOTS.guardSpots; k++) {
    const a = (k / CTF_BOTS.guardSpots) * Math.PI * 2;
    for (let r = CTF_BOTS.guard[1]; r >= CTF_BOTS.guard[0]; r -= 0.5) {
      const x = Math.floor(base.x + smath.cos(a) * r) + 0.5;
      const y = Math.floor(base.y + smath.sin(a) * r) + 0.5;
      if (!grid.isWalkable(Math.floor(x), Math.floor(y)) || !roomFor(map, x, y)) continue;
      if (!clearLine(map, x, y, EYE_HEIGHT, base.x, base.y, EYE_HEIGHT) || !Number.isFinite(wayTo(map, index, x, y))) continue;
      if (spots.some((s) => smath.hypot(s.x - x, s.y - y) < 1.5)) continue;
      spots.push({ x, y, face: smath.atan2(way.y - y, way.x - x) });
      break;
    }
  }
  return { spots, way };
}

/** The way points of a run from base `from` to base `to` (indices among the map's bases). */
export const viasFor = (map: GameMap, from: number, to: number): readonly Point[] => planOf(map).vias[from]?.[to] ?? [];

/** How base `index` is held (none: no base). */
export const guardOf = (map: GameMap, index: number): Guard | undefined => planOf(map).guards[index];
