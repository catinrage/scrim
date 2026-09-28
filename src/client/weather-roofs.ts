/**
 * Where the roofs meet the open sky (weather round), for the rain's drips
 * (client/systems/weather-drips.ts) and its sound (audio/weather-sound.ts):
 * every metre of edge where a covered, open floor tile has an open,
 * uncovered neighbour — pushed out to the valance where an awning hangs past
 * it (the arcade's front) — and where the awnings are. Pure.
 */
import type { GameMap } from "../sim/game-map";
import { COVERED_ROOF_HEIGHT } from "../sim/map-types";

/** Where water runs off a roof: a metre of edge, centred at (x, y), along (ax, ay), at height z. */
export interface DripSource {
  x: number;
  y: number;
  z: number;
  ax: number;
  ay: number;
}

/** How far an awning's valance hangs out past its tile's edge (m), and how high (entity-props-roof.ts AWNING_FS). */
const VALANCE_OUT = 0.38;
const VALANCE_Z = 2.1;

/** Every metre of roof edge on the map: a covered, open floor tile beside an open, uncovered one (awnings push it out). */
export function dripSources(map: GameMap): DripSource[] {
  const awnings = new Set(map.data.props.filter((p) => p.kind === "awning").map((p) => `${Math.floor(p.x)},${Math.floor(p.y)}`));
  const out: DripSource[] = [];
  for (let ty = 0; ty < map.h; ty++) {
    for (let tx = 0; tx < map.w; tx++) {
      if (!map.isCovered(tx, ty) || map.isSolid(tx, ty)) continue;
      const awning = awnings.has(`${tx},${ty}`);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        if (map.isSolid(tx + dx, ty + dy) || map.isCovered(tx + dx, ty + dy)) continue;
        const out0 = awning ? VALANCE_OUT : 0.03;
        out.push({ x: tx + 0.5 + dx * (0.5 + out0), y: ty + 0.5 + dy * (0.5 + out0), z: awning ? VALANCE_Z : COVERED_ROOF_HEIGHT, ax: -dy, ay: dx });
      }
    }
  }
  return out;
}

/** Where the awnings hang (their tiles' centres). */
export function awningSpots(map: GameMap): { x: number; y: number }[] {
  return map.data.props.filter((p) => p.kind === "awning").map((p) => ({ x: p.x, y: p.y }));
}

/** Distance from (x, y) to the nearest of `points` (Infinity when there are none). */
export function nearest(points: readonly { readonly x: number; readonly y: number }[], x: number, y: number): number {
  let best = Infinity;
  for (const p of points) best = Math.min(best, (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y));
  return Math.sqrt(best);
}
