/**
 * GPU copies of the tile map (adapted from Sonic Sense):
 *  - tiles:    RGBA8 per tile. R: height in 1/HEIGHT_UNITS_PER_METRE m; G: cosmetic variant;
 *              B: floor material << 4 | wall material; A: TILE_FLAG bits.
 *  - wallDist: RGBA8 at WALLDIST_RES texels per tile, distances capped at WALLDIST_MAX tiles:
 *              R to any solid, G to solids at least wall height, B to tall solids (AO, sun
 *              penumbra); A the signed distance to the covered edge (0.5 on it, lower inside;
 *              solids count as neither side, so pillars inside an arcade leave it fully roofed).
 */
import { HEIGHT_UNITS_PER_METRE, SOLID, TILE_FLAG } from "../sim/map-types";
import { createTexture, type GL } from "./gl";

export const WALLDIST_RES = 8;
export const WALLDIST_MAX = 2;

/** Read-only view of the tiles the textures are built from (MapData satisfies it). */
export interface TileSource {
  readonly w: number;
  readonly h: number;
  readonly solid: Uint8Array;
  readonly height: Float32Array;
  readonly floor: Uint8Array;
  readonly wall: Uint8Array;
  readonly flags: Uint8Array;
  readonly variant: Uint8Array;
}

export class LevelTextures {
  readonly w: number;
  readonly h: number;
  readonly tiles: WebGLTexture;
  readonly wallDist: WebGLTexture;
  private readonly tileData: Uint8Array;
  private readonly distData: Uint8Array;
  private tilesDirty = true;
  private distDirty = true;

  constructor(
    gl: GL,
    private readonly src: TileSource,
  ) {
    this.w = src.w;
    this.h = src.h;
    this.tileData = new Uint8Array(src.w * src.h * 4);
    this.distData = new Uint8Array(src.w * WALLDIST_RES * src.h * WALLDIST_RES * 4);
    this.tiles = createTexture(gl, {
      width: src.w,
      height: src.h,
      internalFormat: gl.RGBA8,
      format: gl.RGBA,
      type: gl.UNSIGNED_BYTE,
      filter: gl.NEAREST,
    });
    this.wallDist = createTexture(gl, {
      width: src.w * WALLDIST_RES,
      height: src.h * WALLDIST_RES,
      internalFormat: gl.RGBA8,
      format: gl.RGBA,
      type: gl.UNSIGNED_BYTE,
    });
    packTiles(src, this.tileData);
    buildDistances(src, this.distData);
  }

  dispose(gl: GL): void {
    gl.deleteTexture(this.tiles);
    gl.deleteTexture(this.wallDist);
  }

  /** Tile heights or materials changed (a door, a destroyed wall): repack everything. */
  markDirty(): void {
    packTiles(this.src, this.tileData);
    buildDistances(this.src, this.distData);
    this.tilesDirty = true;
    this.distDirty = true;
  }

  sync(gl: GL): void {
    if (this.tilesDirty) {
      gl.bindTexture(gl.TEXTURE_2D, this.tiles);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.w, this.h, gl.RGBA, gl.UNSIGNED_BYTE, this.tileData);
      this.tilesDirty = false;
    }
    if (this.distDirty) {
      gl.bindTexture(gl.TEXTURE_2D, this.wallDist);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      const W = this.w * WALLDIST_RES;
      const H = this.h * WALLDIST_RES;
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, this.distData);
      this.distDirty = false;
    }
  }
}

/** Pack the tile texture (exported for tests). */
export function packTiles(src: TileSource, out: Uint8Array): void {
  for (let i = 0; i < src.w * src.h; i++) {
    const o = i * 4;
    out[o] = Math.min(255, Math.round(src.height[i]! * HEIGHT_UNITS_PER_METRE));
    out[o + 1] = src.variant[i]!;
    out[o + 2] = ((src.floor[i]! & 15) << 4) | (src.wall[i]! & 15);
    out[o + 3] = src.flags[i]!;
  }
}

/** Distance field texels for the whole map (exported for tests). */
export function buildDistances(src: TileSource, out: Uint8Array): void {
  const { w, h } = src;
  const n = w * h;
  const anySolid = new Uint8Array(n);
  const wallUp = new Uint8Array(n);
  const tall = new Uint8Array(n);
  const covered = new Uint8Array(n);
  const open = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const s = src.solid[i]!;
    anySolid[i] = s !== SOLID.Floor ? 1 : 0;
    wallUp[i] = s >= SOLID.Wall ? 1 : 0;
    tall[i] = s === SOLID.Tall ? 1 : 0;
    covered[i] = (src.flags[i]! & TILE_FLAG.Covered) !== 0 ? 1 : 0;
    // Open sky is uncovered FLOOR: a pillar beside the arcade floor lets no sun in under the roof.
    open[i] = covered[i] || anySolid[i] ? 0 : 1;
  }
  const R = WALLDIST_RES;
  const W = w * R;
  for (let ty = 0; ty < h; ty++) {
    for (let tx = 0; tx < w; tx++) {
      const inCover = covered[ty * w + tx] === 1;
      for (let sy = 0; sy < R; sy++) {
        for (let sx = 0; sx < R; sx++) {
          const x = tx + (sx + 0.5) / R;
          const y = ty + (sy + 0.5) / R;
          const o = ((ty * R + sy) * W + tx * R + sx) * 4;
          out[o] = encode(nearest(anySolid, w, h, x, y, tx, ty, 1));
          out[o + 1] = encode(nearest(wallUp, w, h, x, y, tx, ty, 1));
          out[o + 2] = encode(nearest(tall, w, h, x, y, tx, ty, 1));
          const edge = inCover ? -nearest(open, w, h, x, y, tx, ty, 0) : nearest(covered, w, h, x, y, tx, ty, 0);
          out[o + 3] = Math.round(Math.min(1, Math.max(0, 0.5 + edge / (2 * WALLDIST_MAX))) * 255);
        }
      }
    }
  }
}

const REACH = Math.ceil(WALLDIST_MAX);

/**
 * Distance from (x, y) to the nearest flagged tile near (tx, ty), capped at
 * WALLDIST_MAX. Out-of-bounds tiles count as `outside`.
 */
function nearest(mask: Uint8Array, w: number, h: number, x: number, y: number, tx: number, ty: number, outside: number): number {
  let best = WALLDIST_MAX;
  for (let dy = -REACH; dy <= REACH; dy++) {
    const ny = ty + dy;
    for (let dx = -REACH; dx <= REACH; dx++) {
      const nx = tx + dx;
      const flagged = nx < 0 || ny < 0 || nx >= w || ny >= h ? outside : mask[ny * w + nx];
      if (!flagged) continue;
      const qx = Math.max(Math.abs(x - (nx + 0.5)) - 0.5, 0);
      const qy = Math.max(Math.abs(y - (ny + 0.5)) - 0.5, 0);
      const d = Math.sqrt(qx * qx + qy * qy);
      if (d < best) best = d;
    }
  }
  return best;
}

const encode = (d: number): number => Math.round(Math.min(1, Math.max(0, d / WALLDIST_MAX)) * 255);
