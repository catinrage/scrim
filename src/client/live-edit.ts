/**
 * Live Map Editor mutation helpers for a running `Game`: update tiles in place
 * (syncing GPU `LevelTextures` via `markTile` / `markDirty` and clearing stale
 * decals) and move/rotate props or lamps in place at 60+ FPS.
 */
import type { LevelTextures } from "../render/level-textures";
import type { GameMap } from "../sim/game-map";
import { SOLID_HEIGHT, type FloorMaterial, type SolidKind, type WallMaterial } from "../sim/map-types";

export interface LiveTilePatch {
  readonly tx: number;
  readonly ty: number;
  readonly solid: SolidKind;
  readonly floor: FloorMaterial;
  readonly wall: WallMaterial;
  readonly flags: number;
}

export interface LiveTileGrid {
  readonly w: number;
  readonly h: number;
  readonly solid: Uint8Array;
  readonly floor: Uint8Array;
  readonly wall: Uint8Array;
  readonly flags: Uint8Array;
}

export interface LiveEditTarget {
  readonly map: GameMap;
  readonly authorityMap?: GameMap;
  readonly textures: LevelTextures;
  clearDecals(): void;
}

function writeTile(map: GameMap, t: LiveTilePatch): boolean {
  const i = map.index(t.tx, t.ty);
  const height = SOLID_HEIGHT[t.solid] ?? 0;
  const d = map.data;
  d.solid[i] = t.solid;
  d.height[i] = height;
  d.floor[i] = t.floor;
  d.wall[i] = t.wall;
  d.flags[i] = t.flags;
  return map.setTile({ i, hp: 0, solid: t.solid, height, wall: t.wall, flags: t.flags, floor: t.floor });
}

/** Update a batch of tiles in place and upload only the affected GPU texture patches (`markDirty` for large fills). */
export function applyLiveTiles(target: LiveEditTarget, tiles: readonly LiveTilePatch[]): number {
  if (tiles.length === 0) return 0;
  let changed = 0;
  const bulk = tiles.length > 64;
  for (const t of tiles) {
    if (!target.map.inBounds(t.tx, t.ty)) continue;
    const hit = writeTile(target.map, t);
    if (target.authorityMap) writeTile(target.authorityMap, t);
    if (!hit) continue;
    changed++;
    if (!bulk) target.textures.markTile(t.tx, t.ty);
  }
  if (changed > 0) {
    if (bulk) target.textures.markDirty();
    target.clearDecals();
  }
  return changed;
}

/** Replace whole same-size tile layers (e.g. tile-only undo/redo) with a single GPU repack. */
export function syncLiveTileGrid(target: LiveEditTarget, grid: LiveTileGrid): boolean {
  if (target.map.w !== grid.w || target.map.h !== grid.h) return false;
  const n = grid.w * grid.h;
  const syncMap = (map: GameMap): void => {
    const d = map.data;
    d.solid.set(grid.solid);
    d.floor.set(grid.floor);
    d.wall.set(grid.wall);
    d.flags.set(grid.flags);
    for (let i = 0; i < n; i++) d.height[i] = SOLID_HEIGHT[grid.solid[i]!] ?? 0;
    map.applyTiles([]);
  };
  syncMap(target.map);
  if (target.authorityMap) syncMap(target.authorityMap);
  target.textures.markDirty();
  target.clearDecals();
  return true;
}

/** Move/rotate a prop or lamp placement in place so 3D SDF models and dynamic shadows sweep live at 60+ FPS. */
export function moveLivePropOn(target: Pick<LiveEditTarget, "map" | "authorityMap">, propIndex: number, x: number, y: number, rot?: number): boolean {
  const moveOn = (map: GameMap): boolean => {
    const p = map.data.props[propIndex] as { x: number; y: number; rot: number } | undefined;
    if (!p) return false;
    p.x = x;
    p.y = y;
    if (rot !== undefined) p.rot = rot;
    return true;
  };
  const ok = moveOn(target.map);
  if (ok && target.authorityMap) moveOn(target.authorityMap);
  return ok;
}
