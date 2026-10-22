/** World coordinates are metres; tile coordinates are integer grid cells. Queries never mutate the world. */
import type { Vec } from "./types";
export interface RayPoint extends Vec { readonly z?: number; }
export interface RayHit extends RayPoint {
  readonly z: number;
  readonly distance: number;
  readonly tileX: number;
  readonly tileY: number;
  readonly normal: { readonly x: number; readonly y: number; readonly z: number };
}
export interface TileInfo {
  readonly x: number; readonly y: number; readonly solid: "floor" | "low" | "wall" | "tall";
  readonly height: number; readonly floor: string; readonly wall: string; readonly flags: number;
  readonly hp: number; readonly walkable: boolean;
}
export interface TileEdit {
  readonly solid?: TileInfo["solid"]; readonly height?: number; readonly floor?: string; readonly wall?: string;
  readonly flags?: number; readonly hp?: number;
}
export interface ProjectileOptions {
  readonly owner?: number; readonly item?: string; readonly z?: number;
  readonly vx?: number; readonly vy?: number; readonly vz?: number; readonly fuse?: number;
}
export interface BuildingOptions { readonly owner: number; readonly turn?: number; }
