/**
 * Where a night puts its people (Nightfall: sim/teams/mode-nightfall.ts `spawnAt`):
 *
 * - **the survivors** at their team's spawn points, in turn (the sandbox's way);
 * - **a risen survivor** where it fell (`placeNear`: the spot itself, else the nearest free spot round it — a body
 *   standing over the corpse is not stood inside);
 * - **a Hollow** — one that comes back after its wait, one that joins a night under way — at the dark edge of the map
 *   (`darkEdge`): of every place the map gives (its spawn points of any side, its patrol points), those with room for
 *   it, out of every lamp's bright pool that burns, at least AWAY_SHARE as far from the living survivors as the farthest (DM's rule),
 *   dealt by its id and its deaths among them (no dice drawn). With no survivor alive, its team's spawn points in turn.
 *
 * Read only from the map and the state; nothing random, nothing written.
 */
import * as smath from "../../core/smath";
import { patrolPoints } from "../bot-nav";
import type { SimContext } from "../context";
import { DARK_SIGHT } from "../dark-sight";
import { lampLit, mapLamps } from "../lamps/lamps";
import { roomFor, spawnInTurn, type SpawnSpot } from "../respawn";
import type { Soldier } from "../state";
import { spawnGroupOf } from "../teams/teams";
import { crowdOf } from "../teams/actors";
import { isSurvivor } from "./state";

/** Spare spots round a spot that is taken: two rings, eight ways each, a body's spacing and two out. */
const RINGS = [1, 2] as const;
const WAYS = 8;
/** Room kept between two bodies put down beside each other beyond their spacing (m). */
const GAP = 0.05;
/** A place counts as far enough from the survivors at this share of the farthest's distance (DM's rule: sim/teams/mode-dm.ts). */
const AWAY_SHARE = 0.6;

/** Does a lamp that burns light (x, y) with its bright pool (the dark rule's: sim/dark-sight.ts)? */
function inLampPool(ctx: SimContext, x: number, y: number): boolean {
  const lamps = mapLamps(ctx.map);
  for (let i = 0; i < lamps.length; i++) {
    if (!lampLit(ctx.state, i)) continue;
    const l = lamps[i]!;
    const reach = l.radius * DARK_SIGHT.lamp;
    if ((x - l.x) * (x - l.x) + (y - l.y) * (y - l.y) <= reach * reach) return true;
  }
  return false;
}

/** The spot `s` is put at, at (x, y) facing `angle`, in the spawn group of its team. */
const spotAt = (ctx: SimContext, s: Soldier, x: number, y: number, angle: number, index = s.spawnIndex): SpawnSpot => ({ index, spawn: { x, y, angle, team: spawnGroupOf(ctx.state, s.team) } });

/** Where `s` stands up near (x, y): there if it fits, else the nearest free spot round it, else there all the same. */
export function placeNear(ctx: SimContext, s: Soldier, x: number, y: number, angle: number): SpawnSpot {
  if (roomFor(ctx, x, y, s.id, s)) return spotAt(ctx, s, x, y, angle);
  const step = 2 * crowdOf(s) + GAP;
  for (const ring of RINGS) {
    for (let d = 0; d < WAYS; d++) {
      const a = angle + (d * 2 * Math.PI) / WAYS;
      const px = x + smath.cos(a) * ring * step;
      const py = y + smath.sin(a) * ring * step;
      if (roomFor(ctx, px, py, s.id, s)) return spotAt(ctx, s, px, py, angle);
    }
  }
  return spotAt(ctx, s, x, y, angle);
}

/** Where a Hollow comes back, or comes in: the dark edge (see the header). */
export function darkEdge(ctx: SimContext, s: Soldier, joining: boolean): SpawnSpot | null {
  const prey = ctx.state.soldiers.filter((o) => o.alive && o.summon === null && isSurvivor(o));
  if (prey.length === 0) return spawnInTurn(ctx, s, joining);
  const points = patrolPoints(ctx.map);
  const far: number[] = [];
  const dark: boolean[] = [];
  let best = -1;
  for (const p of points) {
    const fits = roomFor(ctx, p.x, p.y, s.id, s);
    let d = fits ? Infinity : -1;
    if (fits) for (const o of prey) d = Math.min(d, smath.hypot(o.x - p.x, o.y - p.y));
    far.push(d);
    dark.push(fits && !inLampPool(ctx, p.x, p.y));
    if (d > best) best = d;
  }
  if (best < 0) return spawnInTurn(ctx, s, joining);
  const away = far.flatMap((d, i) => (d >= best * AWAY_SHARE ? [i] : []));
  const shaded = away.filter((i) => dark[i]);
  const good = shaded.length > 0 ? shaded : away;
  const index = good[(s.id * 7 + s.deaths * 3) % good.length]!;
  const p = points[index]!;
  // Facing the nearest survivor: it comes out of the dark toward them.
  let near = prey[0]!;
  for (const o of prey) if (smath.hypot(o.x - p.x, o.y - p.y) < smath.hypot(near.x - p.x, near.y - p.y)) near = o;
  return spotAt(ctx, s, p.x, p.y, smath.atan2(near.y - p.y, near.x - p.x), index);
}
