/**
 * Where a deathmatch puts a soldier (the owner, 2026-10-16: "it should be random location on map, not predefined spawn
 * points like in other modes"): anywhere on the map a body can stand and walk from — a tile of the floor the bots walk
 * (sim/bot-nav.ts `botGrid`) that joins the map's own spawn points and patrol points (`spawnFloor`: a room shut off
 * from them is never chosen) —, drawn by the gameplay dice, where it has room and nothing burns or poisons it
 * (sim/bot-hazards.ts `hazardAt`: a molotov's pool, a gas cloud), no living enemy stands within
 * DM_SPAWN.gap, and none has the place on its screen with a clear line (sim/perception/sight.ts `canSeePoint`: walls,
 * smoke, the weather's reach — CS's deathmatch puts nobody in an enemy's view). The first of DM_SPAWN.tries draws that
 * is all of that; failing it, the draw with room farthest from every living enemy; with no room in any draw, null (the
 * mode falls back to its spawn points). Facing the map's middle.
 *
 * Read from the map and the state, drawn from the gameplay stream only: a replay puts everyone where it did.
 */
import * as smath from "../../core/smath";
import { hazardAt } from "../bot-hazards";
import { botGrid, patrolPoints } from "../bot-nav";
import type { SimContext } from "../context";
import type { GameMap } from "../game-map";
import { canSeePoint } from "../perception/sight";
import { nextRandom } from "../random";
import { roomFor, type SpawnSpot } from "../respawn";
import type { Soldier } from "../state";
import { EYE_HEIGHT } from "../types";
import { hostile, spawnGroupOf } from "./teams";

export const DM_SPAWN = {
  /** No living enemy nearer than this to a fresh spawn (m). */
  gap: 10,
  /** Places drawn at most for one spawn before the farthest of them is taken. */
  tries: 40,
} as const;

const floorCache = new WeakMap<GameMap, { readonly version: number; readonly floor: Uint32Array }>();

/** The four ways a body walks from a tile to the next, for the floor's flood. */
const STEPS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * The tiles a deathmatch may put a soldier on (`y * w + x`, in the map's order): the walkable floor reached, a step at a
 * time, from the map's spawn points and patrol points. Made once a map.
 */
export function spawnFloor(map: GameMap): Uint32Array {
  const cached = floorCache.get(map);
  if (cached && cached.version === map.version) return cached.floor;
  const grid = botGrid(map);
  const seen = new Uint8Array(map.w * map.h);
  const queue: number[] = [];
  const seeds = [...map.data.spawns, ...patrolPoints(map)];
  for (const p of seeds) {
    const tx = Math.floor(p.x);
    const ty = Math.floor(p.y);
    if (!map.inBounds(tx, ty) || !grid.isWalkable(tx, ty) || seen[ty * map.w + tx]) continue;
    seen[ty * map.w + tx] = 1;
    queue.push(ty * map.w + tx);
  }
  for (let head = 0; head < queue.length; head++) {
    const t = queue[head]!;
    const tx = t % map.w;
    const ty = (t - tx) / map.w;
    for (const [dx, dy] of STEPS) {
      const nx = tx + dx;
      const ny = ty + dy;
      if (!map.inBounds(nx, ny) || seen[ny * map.w + nx] || !grid.isWalkable(nx, ny)) continue;
      seen[ny * map.w + nx] = 1;
      queue.push(ny * map.w + nx);
    }
  }
  const floor = Uint32Array.from(queue.sort((a, b) => a - b));
  floorCache.set(map, { version: map.version, floor });
  return floor;
}

/** Soldier `s`'s spot at (x, y), facing the map's middle, in its team's spawn group. */
function spotAt(ctx: SimContext, s: Soldier, x: number, y: number): SpawnSpot {
  const { w, h } = ctx.map;
  return { index: s.spawnIndex, spawn: { x, y, angle: smath.atan2(h / 2 - y, w / 2 - x), team: spawnGroupOf(ctx.state, s.team) } };
}

/** Where soldier `s` comes into a deathmatch (see the header), or null: no place drawn had room for it. */
export function randomSpawn(ctx: SimContext, s: Soldier): SpawnSpot | null {
  const floor = spawnFloor(ctx.map);
  if (floor.length === 0) return null;
  const st = ctx.state;
  const foes = st.soldiers.filter((o) => o.alive && o.id !== s.id && hostile(st, s, o));
  const w = ctx.map.w;
  let bestX = 0;
  let bestY = 0;
  let bestAway = -1;
  for (let i = 0; i < DM_SPAWN.tries; i++) {
    const t = floor[Math.min(floor.length - 1, Math.floor(nextRandom(st) * floor.length))]!;
    const x = (t % w) + 0.5;
    const y = Math.floor(t / w) + 0.5;
    if (!roomFor(ctx, x, y, s.id, s) || hazardAt(ctx, s, x, y)) continue;
    let away = Number.POSITIVE_INFINITY;
    for (const o of foes) away = Math.min(away, smath.hypot(o.x - x, o.y - y));
    if (away >= DM_SPAWN.gap && !foes.some((o) => canSeePoint(ctx, o, x, y, EYE_HEIGHT))) return spotAt(ctx, s, x, y);
    if (away > bestAway) {
      bestAway = away;
      bestX = x;
      bestY = y;
    }
  }
  return bestAway >= 0 ? spotAt(ctx, s, bestX, bestY) : null;
}
