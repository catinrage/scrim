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
import { createTexture, fitMapRes, maxTextureSize, type GL } from "./gl";

export const WALLDIST_RES = 8;
export const WALLDIST_MAX = 2;
/** Hard VRAM/RAM cap for the wall-distance field: max side and max texels (RGBA8 = 4 B/texel GPU + 4 B CPU). */
export const WALLDIST_MAX_SIDE = 2048;
export const WALLDIST_MAX_TEXELS = 4 * 1024 * 1024;
/** Rows of tiles the distance field is built by at a time, when deferred (load performance: a few ms a band). */
const DIST_BAND = 4;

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

/** How a level's textures are made. */
export interface LevelOptions {
  /** Build the distance field later, a band of rows at a time (`buildSome`: the page stays responsive while it loads). */
  readonly deferDistances?: boolean;
}

export class LevelTextures {
  readonly w: number;
  readonly h: number;
  /** Effective texels per tile for `wallDist` (WALLDIST_RES on normal maps; scaled down on big worlds). */
  readonly distRes: number;
  readonly distW: number;
  readonly distH: number;
  private tilesTex: WebGLTexture;
  private wallDistTex: WebGLTexture;
  private readonly tileData: Uint8Array;
  private readonly distData: Uint8Array;
  /** What of each texture is still to upload (texels, both corners included; null: nothing): the whole of it at first. */
  private tilesDirty: TileRect | null;
  private distDirty: TileRect | null;
  /** The next row of tiles whose distances are still to build (h: all built). */
  private distRow = 0;
  /** The texels of a part upload, copied out of the whole (reused; it grows to the largest part asked). */
  private part = new Uint8Array(0);
  /** Each tile's solid class and whether it is roofed, as the distance field has them: all a distance is measured from. */
  private readonly shape: Uint8Array;

  /**
   * `deferDistances` (load performance): the distance field is built later, a band of rows at a time (`buildSome`),
   * so the page stays responsive; it is uploaded once complete.
   */
  constructor(
    gl: GL,
    private src: TileSource,
    options: LevelOptions = {},
  ) {
    this.w = src.w;
    this.h = src.h;
    const maxSide = Math.min(maxTextureSize(gl), WALLDIST_MAX_SIDE);
    this.distRes = fitMapRes(src.w, src.h, WALLDIST_RES, maxSide, WALLDIST_MAX_TEXELS);
    this.distW = src.w * this.distRes;
    this.distH = src.h * this.distRes;
    this.tileData = new Uint8Array(src.w * src.h * 4);
    this.distData = new Uint8Array(this.distW * this.distH * 4);
    this.tilesTex = this.makeTilesTex(gl);
    this.wallDistTex = this.makeWallDistTex(gl);
    packTiles(src, this.tileData);
    this.shape = new Uint8Array(src.w * src.h);
    for (let i = 0; i < this.shape.length; i++) this.shape[i] = shapeOf(src, i);
    this.tilesDirty = this.allTiles();
    this.distDirty = null;
    if (options.deferDistances) return;
    buildDistances(src, this.distData, undefined, this.distRes);
    this.distRow = src.h;
    this.distDirty = this.allDistances();
  }

  get tiles(): WebGLTexture {
    return this.tilesTex;
  }

  get wallDist(): WebGLTexture {
    return this.wallDistTex;
  }

  private makeTilesTex(gl: GL): WebGLTexture {
    return createTexture(gl, {
      width: this.w,
      height: this.h,
      internalFormat: gl.RGBA8,
      format: gl.RGBA,
      type: gl.UNSIGNED_BYTE,
      filter: gl.NEAREST,
    });
  }

  private makeWallDistTex(gl: GL): WebGLTexture {
    return createTexture(gl, {
      width: this.distW,
      height: this.distH,
      internalFormat: gl.RGBA8,
      format: gl.RGBA,
      type: gl.UNSIGNED_BYTE,
    });
  }

  /** Recreate GPU textures on a restored WebGL context and schedule full re-upload of preserved CPU data. */
  restore(gl: GL): void {
    this.tilesTex = this.makeTilesTex(gl);
    this.wallDistTex = this.makeWallDistTex(gl);
    this.tilesDirty = this.allTiles();
    this.distDirty = this.complete ? this.allDistances() : null;
  }

  private allTiles(): TileRect {
    return { x0: 0, y0: 0, x1: this.w - 1, y1: this.h - 1 };
  }

  private allDistances(): TileRect {
    return { x0: 0, y0: 0, x1: this.distW - 1, y1: this.distH - 1 };
  }

  /** Is the distance field complete (not still being built a band at a time)? */
  get complete(): boolean {
    return this.distRow >= this.h;
  }

  /**
   * Build the deferred distance field, a band of rows at a time, until `deadline` (performance.now() ms) passes (at
   * least one band); true once complete. The same texels as the whole build: each band reads the whole map.
   */
  buildSome(deadline: number, now: () => number = () => performance.now()): boolean {
    while (this.distRow < this.h) {
      const y1 = Math.min(this.h - 1, this.distRow + DIST_BAND - 1);
      buildDistances(this.src, this.distData, { x0: 0, y0: this.distRow, x1: this.w - 1, y1 }, this.distRes);
      this.distRow = y1 + 1;
      if (this.distRow >= this.h) this.distDirty = this.allDistances();
      if (now() >= deadline) break;
    }
    return this.complete;
  }

  dispose(gl: GL): void {
    gl.deleteTexture(this.tilesTex);
    gl.deleteTexture(this.wallDistTex);
  }

  /**
   * Can these textures serve `src` as they are: tiles of the same size that pack to the same texels, with the same
   * solids (the next match on the same map, when the last one left its tiles as they were)? Then they are `src`'s
   * from now on — its changes are marked on them — and nothing is built or sent again. False: another map, or this
   * one changed (a door left open): the caller makes new ones.
   */
  adopt(src: TileSource): boolean {
    if (src.w !== this.w || src.h !== this.h) return false;
    const was = this.src;
    for (let i = 0; i < src.solid.length; i++) if (src.solid[i] !== was.solid[i]) return false;
    const packed = new Uint8Array(this.tileData.length);
    packTiles(src, packed);
    for (let i = 0; i < packed.length; i++) if (packed[i] !== this.tileData[i]) return false;
    this.src = src;
    return true;
  }

  /** How much of the distance field is built, 0..1 (1: complete): the loading screen's honest share of a big map. */
  get built(): number {
    return this.h > 0 ? Math.min(1, this.distRow / this.h) : 1;
  }

  /** Tile heights or materials changed (a door, a destroyed wall): repack everything. */
  markDirty(): void {
    packTiles(this.src, this.tileData);
    for (let i = 0; i < this.shape.length; i++) this.shape[i] = shapeOf(this.src, i);
    buildDistances(this.src, this.distData, undefined, this.distRes);
    this.distRow = this.h;
    this.tilesDirty = this.allTiles();
    this.distDirty = this.allDistances();
  }

  /**
   * One tile changed (the sim's `tile` event: a door opened or shut, a wall
   * rose a course or broke: sim/damage/tiles.ts): repack it, and rebuild the
   * distance field only round it — the tiles within WALLDIST_MAX of it, the
   * only ones whose distances it can move. Only those texels are uploaded
   * (`sync`): one texel of the tile texture and a 5 × 5 tile patch of the
   * distance field, the same on Dust Valley as on a yard. (While the field is
   * still being built a band at a time, the patch waits: the whole field is
   * uploaded when it is done.)
   *
   * Only what moved (defect E8): a change of its hit points alone uploads
   * nothing, and one of its height within its solid class (a wall going up a
   * course at a time) uploads its one texel — the distances are measured from
   * solid classes and roofs, which stand.
   */
  markTile(tx: number, ty: number): void {
    if (tx < 0 || ty < 0 || tx >= this.w || ty >= this.h) return;
    const i = ty * this.w + tx;
    const d = this.tileData;
    const o = i * 4;
    const r = d[o];
    const g = d[o + 1];
    const b = d[o + 2];
    const a = d[o + 3];
    packTile(this.src, d, i);
    if (d[o] !== r || d[o + 1] !== g || d[o + 2] !== b || d[o + 3] !== a) this.tilesDirty = union(this.tilesDirty, tx, ty, tx, ty);
    const shape = shapeOf(this.src, i);
    if (shape === this.shape[i]) return;
    this.shape[i] = shape;
    const x0 = Math.max(0, tx - REACH);
    const y0 = Math.max(0, ty - REACH);
    const x1 = Math.min(this.w - 1, tx + REACH);
    const y1 = Math.min(this.h - 1, ty + REACH);
    // (Rows a deferred build has not reached yet are built from the tiles as they are now when it gets there.)
    buildDistances(this.src, this.distData, { x0, y0, x1, y1: Math.min(y1, this.distRow - 1) }, this.distRes);
    if (!this.complete) return;
    const R = this.distRes;
    this.distDirty = union(this.distDirty, x0 * R, y0 * R, (x1 + 1) * R - 1, (y1 + 1) * R - 1);
  }

  sync(gl: GL): void {
    if (this.tilesDirty) {
      gl.bindTexture(gl.TEXTURE_2D, this.tilesTex);
      this.upload(gl, this.tileData, this.w, this.h, this.tilesDirty);
      this.tilesDirty = null;
    }
    if (this.distDirty) {
      gl.bindTexture(gl.TEXTURE_2D, this.wallDistTex);
      this.upload(gl, this.distData, this.distW, this.distH, this.distDirty);
      this.distDirty = null;
    }
  }

  /** Upload the texels of `rect` from `data` (a `width` × `height` RGBA8 image) to the bound texture: the whole image at once, a part copied out. */
  private upload(gl: GL, data: Uint8Array, width: number, height: number, rect: TileRect): void {
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const w = rect.x1 - rect.x0 + 1;
    const h = rect.y1 - rect.y0 + 1;
    if (w >= width && h >= height) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
      return;
    }
    if (this.part.length < w * h * 4) this.part = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      const from = ((rect.y0 + y) * width + rect.x0) * 4;
      this.part.set(data.subarray(from, from + w * 4), y * w * 4);
    }
    gl.texSubImage2D(gl.TEXTURE_2D, 0, rect.x0, rect.y0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, this.part, 0);
  }
}

/**
 * The textures for a match's tiles, given the ones of the match before (`old`: null at the first). Those serve when
 * the map is the same and its tiles stand as they did (`adopt`: nothing is built or sent again); another map's are
 * freed and new ones made.
 */
export function levelFor(gl: GL, old: LevelTextures | null, tiles: TileSource, options: LevelOptions = {}): LevelTextures {
  if (old?.adopt(tiles)) return old;
  old?.dispose(gl);
  return new LevelTextures(gl, tiles, options);
}

/** `rect` grown to hold (x0, y0)–(x1, y1) too (null: nothing yet). */
function union(rect: TileRect | null, x0: number, y0: number, x1: number, y1: number): TileRect {
  if (!rect) return { x0, y0, x1, y1 };
  return { x0: Math.min(rect.x0, x0), y0: Math.min(rect.y0, y0), x1: Math.max(rect.x1, x1), y1: Math.max(rect.y1, y1) };
}

/** Pack the tile texture (exported for tests). */
export function packTiles(src: TileSource, out: Uint8Array): void {
  for (let i = 0; i < src.w * src.h; i++) packTile(src, out, i);
}

/** What the distance field measures a tile by: its solid class, and whether it is roofed. */
const shapeOf = (src: TileSource, i: number): number => src.solid[i]! | ((src.flags[i]! & TILE_FLAG.Covered) !== 0 ? 4 : 0);

/** Pack one tile's texel. */
function packTile(src: TileSource, out: Uint8Array, i: number): void {
  const o = i * 4;
  out[o] = Math.min(255, Math.round(src.height[i]! * HEIGHT_UNITS_PER_METRE));
  out[o + 1] = src.variant[i]!;
  out[o + 2] = ((src.floor[i]! & 15) << 4) | (src.wall[i]! & 15);
  out[o + 3] = src.flags[i]!;
}

/** A rectangle of tiles, both corners included. */
export interface TileRect {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** The masks a build measures from, kept between builds (as large as the largest map built). */
let masks = { n: 0, anySolid: new Uint8Array(0), wallUp: new Uint8Array(0), tall: new Uint8Array(0), covered: new Uint8Array(0), open: new Uint8Array(0) };

/**
 * Distance field texels for the whole map, or only the tiles of `only` (exported for tests). A part reads the tiles
 * within REACH of it and no others: its cost is the part's, whatever the map's size.
 */
export function buildDistances(src: TileSource, out: Uint8Array, only?: TileRect, res = WALLDIST_RES): void {
  const { w, h } = src;
  const n = w * h;
  if (masks.n < n) masks = { n, anySolid: new Uint8Array(n), wallUp: new Uint8Array(n), tall: new Uint8Array(n), covered: new Uint8Array(n), open: new Uint8Array(n) };
  const { anySolid, wallUp, tall, covered, open } = masks;
  const [tx0, ty0] = only ? [Math.max(0, only.x0), Math.max(0, only.y0)] : [0, 0];
  const [tx1, ty1] = only ? [Math.min(w - 1, only.x1), Math.min(h - 1, only.y1)] : [w - 1, h - 1];
  // The masks of the tiles this build reads: those of its part and within REACH of it.
  for (let y = Math.max(0, ty0 - REACH); y <= Math.min(h - 1, ty1 + REACH); y++) {
    for (let x = Math.max(0, tx0 - REACH); x <= Math.min(w - 1, tx1 + REACH); x++) {
      const i = y * w + x;
      const s = src.solid[i]!;
      anySolid[i] = s !== SOLID.Floor ? 1 : 0;
      wallUp[i] = s >= SOLID.Wall ? 1 : 0;
      tall[i] = s === SOLID.Tall ? 1 : 0;
      covered[i] = (src.flags[i]! & TILE_FLAG.Covered) !== 0 ? 1 : 0;
      // Open sky is uncovered FLOOR: a pillar beside the arcade floor lets no sun in under the roof.
      open[i] = covered[i] || anySolid[i] ? 0 : 1;
    }
  }
  const R = Math.max(1, res);
  const W = w * R;
  // Open desert on a big map: a tile with nothing within reach has the same texels throughout (the capped distances,
  // "far outside any roof"), so it is filled at once instead of measured texel by texel.
  const far = encode(WALLDIST_MAX);
  const near = [0, 1, 2, 3].map(() => new Float64Array((2 * REACH + 1) ** 2 * 2));
  const farEdge = Math.round(Math.min(1, Math.max(0, 0.5 + WALLDIST_MAX / (2 * WALLDIST_MAX))) * 255);
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const inCover = covered[ty * w + tx] === 1;
      if (!inCover && nothingNear(anySolid, covered, w, h, tx, ty)) {
        for (let sy = 0; sy < R; sy++) {
          for (let sx = 0; sx < R; sx++) {
            const o = ((ty * R + sy) * W + tx * R + sx) * 4;
            out[o] = far;
            out[o + 1] = far;
            out[o + 2] = far;
            out[o + 3] = farEdge;
          }
        }
        continue;
      }
      // The flagged tiles round this one, per layer, measured from every texel inside it.
      const nSolid = gather(anySolid, 1, w, h, tx, ty, near[0]!);
      const nWall = gather(wallUp, 1, w, h, tx, ty, near[1]!);
      const nTall = gather(tall, 1, w, h, tx, ty, near[2]!);
      const nEdge = inCover ? gather(open, 0, w, h, tx, ty, near[3]!) : gather(covered, 0, w, h, tx, ty, near[3]!);
      for (let sy = 0; sy < R; sy++) {
        for (let sx = 0; sx < R; sx++) {
          const x = tx + (sx + 0.5) / R;
          const y = ty + (sy + 0.5) / R;
          const o = ((ty * R + sy) * W + tx * R + sx) * 4;
          out[o] = encode(nearestOf(near[0]!, nSolid, x, y));
          out[o + 1] = encode(nearestOf(near[1]!, nWall, x, y));
          out[o + 2] = encode(nearestOf(near[2]!, nTall, x, y));
          const d = nearestOf(near[3]!, nEdge, x, y);
          const edge = inCover ? -d : d;
          out[o + 3] = Math.round(Math.min(1, Math.max(0, 0.5 + edge / (2 * WALLDIST_MAX))) * 255);
        }
      }
    }
  }
}

const REACH = Math.ceil(WALLDIST_MAX);

/**
 * No solid and no covered tile within REACH tiles of (tx, ty), and the map's
 * edge (which counts as solid) no nearer either: every distance from inside
 * the tile is capped.
 */
function nothingNear(anySolid: Uint8Array, covered: Uint8Array, w: number, h: number, tx: number, ty: number): boolean {
  if (tx < REACH || ty < REACH || tx >= w - REACH || ty >= h - REACH) return false;
  for (let dy = -REACH; dy <= REACH; dy++) {
    const row = (ty + dy) * w;
    for (let dx = -REACH; dx <= REACH; dx++) if (anySolid[row + tx + dx] || covered[row + tx + dx]) return false;
  }
  return true;
}

/**
 * The centres of the flagged tiles within REACH of (tx, ty) (out-of-bounds
 * tiles count as `outside`), written as x, y pairs; returns how many.
 */
function gather(mask: Uint8Array, outside: number, w: number, h: number, tx: number, ty: number, out: Float64Array): number {
  let n = 0;
  for (let dy = -REACH; dy <= REACH; dy++) {
    const ny = ty + dy;
    for (let dx = -REACH; dx <= REACH; dx++) {
      const nx = tx + dx;
      const flagged = nx < 0 || ny < 0 || nx >= w || ny >= h ? outside : mask[ny * w + nx];
      if (!flagged) continue;
      out[n * 2] = nx + 0.5;
      out[n * 2 + 1] = ny + 0.5;
      n++;
    }
  }
  return n;
}

/** Distance from (x, y) to the nearest of `n` gathered tiles (their squares), capped at WALLDIST_MAX. */
function nearestOf(tiles: Float64Array, n: number, x: number, y: number): number {
  let best = WALLDIST_MAX;
  for (let k = 0; k < n; k++) {
    const qx = Math.max(Math.abs(x - tiles[k * 2]!) - 0.5, 0);
    const qy = Math.max(Math.abs(y - tiles[k * 2 + 1]!) - 0.5, 0);
    const d = Math.sqrt(qx * qx + qy * qy);
    if (d < best) best = d;
  }
  return best;
}

const encode = (d: number): number => Math.round(Math.min(1, Math.max(0, d / WALLDIST_MAX)) * 255);
