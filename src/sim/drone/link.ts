/**
 * A drone's radio link to its pilot (docs/tracks/drone.md): how far it reaches, how clear it is. In the open the
 * link reaches the definition's `range` from the pilot's controller; the weather takes its share off that (a storm, a
 * blizzard: about half — sim/weather-mix.ts RADIO, from the environment's mix; the owner's ask, 2026-10-07), and every
 * wall between the two (a run of solid tiles the line passes below the top of, or a roof over the pilot) `wallLoss`
 * more. The feed's quality falls from whole at 60 % of the reach to nothing at the reach (its static rises as it does,
 * and near the edge it drops out: client/systems/drone-view.ts); beyond the reach for `lostAfter` s, the link is lost.
 * Pure functions: the drone's step and the client's HUD read them — one rule for every pilot, a player or not.
 */
import { smoothstep } from "../../core/math";
import * as smath from "../../core/smath";
import type { GameMap } from "../game-map";
import type { EnvState } from "../environment";
import { COVERED_ROOF_HEIGHT } from "../map-types";
import { radioReachOf } from "../weather-mix";
import { roofOver } from "./sky";
import type { DroneDef } from "./types";

/** Walls counted at most (the reach stops shrinking past them). */
export const MAX_WALLS = 3;
/** Share of the reach from which the feed starts to break up. */
export const CLEAR_SHARE = 0.6;
/** Steps along the line per metre (a tile is 1 m: two samples a tile catch every wall a line crosses). */
const STEPS_PER_M = 2;

/** What a link looks like now: how far it reaches through the weather and what stands between, and how clear it is (0..1). */
export interface LinkView {
  reach: number;
  walls: number;
  distance: number;
  quality: number;
  /** The share of its reach the weather leaves (1: clear air). */
  weather: number;
}

/** The share of a link's reach the environment's weather leaves now (1: no environment — a bare sim — or clear air). */
export const radioReach = (env: Readonly<Pick<EnvState, "mix">> | null | undefined): number => (env ? radioReachOf(env.mix) : 1);

/**
 * The walls between the pilot's controller at (px, py, pz) and the drone at (dx, dy, dz): each run of solid tiles the
 * line passes below the top of counts once, and a roof over the pilot's end once more. At most MAX_WALLS.
 */
export function wallsBetween(map: GameMap, px: number, py: number, pz: number, dx: number, dy: number, dz: number): number {
  const len = smath.hypot(dx - px, dy - py);
  const n = Math.max(1, Math.ceil(len * STEPS_PER_M));
  let walls = 0;
  let inside = false;
  let roofed = false;
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const x = px + (dx - px) * t;
    const y = py + (dy - py) * t;
    const z = pz + (dz - pz) * t;
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    const solid = map.inBounds(tx, ty) && z < map.heightAt(tx, ty);
    if (solid && !inside) walls++;
    inside = solid;
    if (!roofed && z < COVERED_ROOF_HEIGHT && roofOver(map, x, y)) roofed = true;
    if (walls + (roofed ? 1 : 0) >= MAX_WALLS) return MAX_WALLS;
  }
  return walls + (roofed ? 1 : 0);
}

/**
 * The link of drone `def` from its pilot's controller (px, py, pz) to itself at (x, y, z), through weather that leaves
 * `weather` of its reach (`radioReach`), into `out`.
 */
export function linkOf(map: GameMap, def: DroneDef, px: number, py: number, pz: number, x: number, y: number, z: number, out: LinkView, weather = 1): LinkView {
  out.walls = wallsBetween(map, px, py, pz, x, y, z);
  out.weather = weather;
  out.reach = def.range * weather * smath.pow(1 - def.wallLoss, out.walls);
  out.distance = smath.hypot3(x - px, y - py, z - pz);
  out.quality = 1 - smoothstep(out.reach * CLEAR_SHARE, out.reach, out.distance);
  return out;
}

export const linkView = (): LinkView => ({ reach: 0, walls: 0, distance: 0, quality: 1, weather: 1 });
