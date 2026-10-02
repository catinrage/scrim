/**
 * A building's box (sim/build/types.ts): where it stands, how a plan snaps to the tile grid, the tiles under it, and
 * how far a point is from it. Pure geometry over definitions and positions: nothing here reads the world.
 *
 * Snapping: a plan's centre goes to the grid so that its box lies on whole tiles — on a tile's centre along an axis
 * where the box is an odd number of tiles long (a mast: one), on a tile's edge where it is even (a depot: two).
 */
import * as smath from "../../core/smath";
import { localU, localV, obb, obbDistance, obbNearest, type Obb } from "../world/obb";
import type { BuildingDef, BuildingEntity, BuildSpot } from "./types";

/** How much smaller than itself a box is taken for when it is tested against tiles (m): boxes that touch do not overlap. */
export const SNUG = 1e-4;

/** The way a plan turned `turn` steps faces (rad): its definition's `turns` to a full turn. */
export const turnAngle = (def: Pick<BuildingDef, "turns">, turn: number): number => (((turn % def.turns) + def.turns) % def.turns) * ((Math.PI * 2) / def.turns);

/** A building of `def` standing at (x, y) facing `angle`: its box in plan, into `out`. */
export function boxAt(def: Pick<BuildingDef, "geometry">, x: number, y: number, angle: number, out: Obb): Obb {
  out.x = x;
  out.y = y;
  out.angle = angle;
  out.hl = def.geometry.length / 2;
  out.hw = def.geometry.width / 2;
  return out;
}

/** Building `e`'s box in plan, into `out`. */
export const boxOf = (def: Pick<BuildingDef, "geometry">, e: Readonly<Pick<BuildingEntity, "x" | "y" | "angle">>, out: Obb): Obb => boxAt(def, e.x, e.y, e.angle, out);

/** How far its box reaches from its centre (m): half its diagonal. */
export const reachOf = (def: Pick<BuildingDef, "geometry">): number => smath.hypot(def.geometry.length, def.geometry.width) / 2;

/** A coordinate snapped for a box `extent` tiles long along that axis: a tile's centre when that is odd, an edge when even. */
function snapAxis(v: number, extent: number): number {
  const tiles = Math.max(1, Math.round(extent));
  return tiles % 2 === 1 ? Math.floor(v) + 0.5 : Math.round(v);
}

/** Where a plan of `def`, turned `turn` steps and held at (x, y), stands: on the grid, facing its turn. */
export function snapSpot(def: Pick<BuildingDef, "geometry" | "turns">, turn: number, x: number, y: number): BuildSpot {
  const angle = turnAngle(def, turn);
  const c = Math.abs(smath.cos(angle));
  const s = Math.abs(smath.sin(angle));
  const g = def.geometry;
  return { x: snapAxis(x, g.length * c + g.width * s), y: snapAxis(y, g.length * s + g.width * c), angle };
}

const scratch = obb();

/**
 * Every tile whose centre lies in `box`, in tile order (rows, then columns): what a tile building raises and a roof
 * covers. A box on whole tiles (snapped, by quarter turns) gets exactly its tiles.
 */
export function tilesIn(box: Readonly<Obb>, each: (tx: number, ty: number) => void): void {
  const reach = smath.hypot(box.hl, box.hw);
  for (let ty = Math.floor(box.y - reach); ty <= Math.floor(box.y + reach); ty++) {
    for (let tx = Math.floor(box.x - reach); tx <= Math.floor(box.x + reach); tx++) {
      if (Math.abs(localU(box, tx + 0.5, ty + 0.5)) <= box.hl + SNUG && Math.abs(localV(box, tx + 0.5, ty + 0.5)) <= box.hw + SNUG) each(tx, ty);
    }
  }
}

/** How far (x, y) is from building `e`'s box (m; 0 inside it). */
export function toBox(def: Pick<BuildingDef, "geometry">, e: Readonly<Pick<BuildingEntity, "x" | "y" | "angle">>, x: number, y: number): number {
  return obbDistance(boxOf(def, e, scratch), x, y);
}

/** Is (x, y) inside building `e`'s box? */
export function inBox(def: Pick<BuildingDef, "geometry">, e: Readonly<Pick<BuildingEntity, "x" | "y" | "angle">>, x: number, y: number): boolean {
  boxOf(def, e, scratch);
  return Math.abs(localU(scratch, x, y)) <= scratch.hl && Math.abs(localV(scratch, x, y)) <= scratch.hw;
}

/** The point of building `e`'s box nearest (x, y) — the point itself inside it — into `out`. */
export function nearestOn(def: Pick<BuildingDef, "geometry">, e: Readonly<Pick<BuildingEntity, "x" | "y" | "angle">>, x: number, y: number, out: { x: number; y: number }): { x: number; y: number } {
  return obbNearest(boxOf(def, e, scratch), x, y, out);
}
