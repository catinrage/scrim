/**
 * The ground's colour under a body, for a ghillie's strips (an armour look's `ghillie`: client/armour-wear.ts): each
 * floor's and each wall top's albedo as the scene draws it, roughly (render/glsl/materials-*.ts: the colour it reads
 * as from overhead, its dust and its shade in it), averaged over a few spots round the body so it blends across the
 * line between two grounds, eased toward as it moves on. Snow lying over open ground (the weather's cover) whitens it.
 */
import { FLOOR, WALL } from "../../../sim/map-types";
import type { SimRead } from "../../../sim/context";
import type { Rgb } from "../../rig/skins";

/** Each floor material's colour from overhead (linear), by FLOOR's numbers. */
export const FLOOR_TINT: Readonly<Record<number, Rgb>> = {
  [FLOOR.sand]: [0.82, 0.64, 0.42],
  [FLOOR.earth]: [0.54, 0.4, 0.28],
  [FLOOR.paving]: [0.72, 0.62, 0.48],
  [FLOOR.stone]: [0.5, 0.45, 0.38],
  [FLOOR.planks]: [0.48, 0.33, 0.2],
  [FLOOR.asphalt]: [0.14, 0.13, 0.12],
  [FLOOR.concrete]: [0.6, 0.58, 0.54],
  [FLOOR.gravel]: [0.64, 0.58, 0.5],
  [FLOOR.grass]: [0.24, 0.34, 0.1],
  [FLOOR.mud]: [0.2, 0.14, 0.08],
  [FLOOR.metal]: [0.34, 0.38, 0.4],
  [FLOOR.brick]: [0.48, 0.26, 0.15],
  [FLOOR.shallow]: [0.22, 0.42, 0.46],
  [FLOOR.deep]: [0.08, 0.22, 0.3],
};

/** Each wall's top (a body standing on a low solid), by WALL's numbers: the hedge's leaves, the rock's, the sandbags' burlap. */
export const WALL_TINT: Readonly<Record<number, Rgb>> = {
  [WALL.sandstone]: [0.74, 0.6, 0.44],
  [WALL.crate]: [0.45, 0.32, 0.19],
  [WALL.sandbag]: [0.45, 0.375, 0.255],
  [WALL.plaster]: [0.72, 0.68, 0.6],
  [WALL.metal]: [0.36, 0.37, 0.38],
  [WALL.rock]: [0.55, 0.47, 0.37],
  [WALL.concrete]: [0.6, 0.58, 0.54],
  [WALL.hedge]: [0.14, 0.22, 0.08],
};

/** Lying snow's colour. */
export const SNOW_TINT: Rgb = [0.84, 0.87, 0.92];

/** The spots round the body the ground is read at (m): its feet, and a little round them. */
const SPOTS: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.45, 0],
  [-0.45, 0],
  [0, 0.45],
  [0, -0.45],
];

const at: [number, number, number] = [0, 0, 0];

/** The ground's colour at (x, y) (into `out`), mixed with `snow` of lying snow where the sky is open. */
export function groundAt(sim: Pick<SimRead, "map">, x: number, y: number, snow: number, out: [number, number, number]): [number, number, number] {
  const tiles = sim.map.tiles;
  out[0] = out[1] = out[2] = 0;
  for (const [dx, dy] of SPOTS) {
    const tx = Math.min(tiles.w - 1, Math.max(0, Math.floor(x + dx)));
    const ty = Math.min(tiles.h - 1, Math.max(0, Math.floor(y + dy)));
    const i = ty * tiles.w + tx;
    const c = tiles.height[i]! > 0 ? (WALL_TINT[tiles.wall[i]!] ?? WALL_TINT[WALL.sandstone]!) : (FLOOR_TINT[tiles.floor[i]!] ?? FLOOR_TINT[FLOOR.sand]!);
    out[0] += c[0] / SPOTS.length;
    out[1] += c[1] / SPOTS.length;
    out[2] += c[2] / SPOTS.length;
  }
  const k = Math.min(1, Math.max(0, snow)) * (sim.map.isCovered(Math.floor(x), Math.floor(y)) ? 0 : 1);
  for (let c = 0; c < 3; c++) out[c] = out[c]! + (SNOW_TINT[c]! - out[c]!) * k;
  return out;
}

/**
 * A ghillie's tint (into `out`): the ground under (x, y), `shade` of it (a little darker: the strips' own shadow),
 * eased toward over `settle` s (0: at once).
 */
export function groundTint(sim: Pick<SimRead, "map">, x: number, y: number, shade: number, out: [number, number, number], settle: number, dt: number, snow = 0): void {
  groundAt(sim, x, y, snow, at);
  const k = settle <= 0 ? 1 : 1 - Math.exp(-Math.max(0, dt) * (3 / settle));
  for (let c = 0; c < 3; c++) out[c] = out[c]! + (at[c]! * shade - out[c]!) * k;
}
