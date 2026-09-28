/**
 * The wall-face decal layer's layout (effects track): what render/face-decals.ts
 * builds, the scene shader reads (glsl/face-decals.ts) and the effects stamp
 * (client/wall-splash.ts). The world decal map (render/decals.ts) covers floors
 * and roofs; a wall face — one side of a solid tile, 1 m across and as tall as
 * the tile — gets a slot of the face atlas only once something marks it, and a
 * lookup texture (a texel per tile, a channel per side) says which slot.
 */
import { MAX_TILE_HEIGHT } from "../sim/map-types";

/** Texels per metre across a face (along the wall) and up it. */
export const FACE_RES_U = 64;
export const FACE_RES_Z = 48;
/** One slot: a face 1 m across and MAX_TILE_HEIGHT tall. */
export const FACE_SLOT_W = FACE_RES_U;
export const FACE_SLOT_H = Math.ceil(MAX_TILE_HEIGHT * FACE_RES_Z);
/** Slots across and down the atlas; the lookup stores slot + 1 in a byte, so at most 255. */
export const FACE_COLS = 32;
export const FACE_ROWS = 6;
export const FACE_SLOTS = FACE_COLS * FACE_ROWS;
export const FACE_ATLAS_W = FACE_COLS * FACE_SLOT_W;
export const FACE_ATLAS_H = FACE_ROWS * FACE_SLOT_H;

/**
 * Which face of a tile, by its outward normal: −x, +x, −y, +y. The lookup
 * texture keeps them in r, g, b, a.
 */
export const FACE_SIDE = { NegX: 0, PosX: 1, NegY: 2, PosY: 3 } as const;

/** The side a face normal (pointing out of the tile) names, or −1 for one that is not along an axis. */
export function faceSide(nx: number, ny: number): number {
  if (nx < -0.9) return FACE_SIDE.NegX;
  if (nx > 0.9) return FACE_SIDE.PosX;
  if (ny < -0.9) return FACE_SIDE.NegY;
  if (ny > 0.9) return FACE_SIDE.PosY;
  return -1;
}

/** The outward normal of a side. */
export function sideNormal(side: number): readonly [number, number] {
  return side === FACE_SIDE.NegX ? [-1, 0] : side === FACE_SIDE.PosX ? [1, 0] : side === FACE_SIDE.NegY ? [0, -1] : [0, 1];
}

/** True for the faces that run along y (their normal is along x). */
export const runsAlongY = (side: number): boolean => side === FACE_SIDE.NegX || side === FACE_SIDE.PosX;

/** Where a world point lies along a face's run (m): y for faces that run along y, x for the others. */
export const alongOf = (side: number, x: number, y: number): number => (runsAlongY(side) ? y : x);

/** Where along its run a face starts: its tile's y (or x). */
export const faceStart = (side: number, tx: number, ty: number): number => (runsAlongY(side) ? ty : tx);

/** The world coordinate (x for faces running along y, else y) of the plane a tile's face lies in. */
export function facePlane(side: number, tx: number, ty: number): number {
  if (side === FACE_SIDE.NegX) return tx;
  if (side === FACE_SIDE.PosX) return tx + 1;
  if (side === FACE_SIDE.NegY) return ty;
  return ty + 1;
}

/** The solid tile whose face `side` lies in `plane` at `index` along the run. */
export function faceTile(side: number, plane: number, index: number): readonly [number, number] {
  if (side === FACE_SIDE.NegX) return [plane, index];
  if (side === FACE_SIDE.PosX) return [plane - 1, index];
  if (side === FACE_SIDE.NegY) return [index, plane];
  return [index, plane - 1];
}

/** Texel origin (x, y) of a slot in the atlas; y grows up the face. */
export function slotOrigin(slot: number): readonly [number, number] {
  return [(slot % FACE_COLS) * FACE_SLOT_W, Math.floor(slot / FACE_COLS) * FACE_SLOT_H];
}
