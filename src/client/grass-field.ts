/**
 * The grass's bend (client/systems/grass.ts drives it, render/grass.ts draws the blades it bends): where the blades on
 * the grass tiles are pushed over, pressed flat or burnt, as a grid over the whole map, GRASS_RES cells a metre at
 * most. It is the picture's alone: the sim never reads it, and two clients may see their grass differently.
 *
 * Each cell holds:
 *  - `bend`: where the blades' tips lean (x, y; length 0 upright .. 1 lying flat), pushed by what moves through them —
 *    a body, a hull, a blast — and springing back once it has passed;
 *  - `crush`: how flat they were pressed (0..1): pressed blades spring back slowly, so a path walked or driven stays
 *    a while; it eases off over CRUSH_FADE s;
 *  - `burn`: how burnt (0..1): blackened stubble that grows back over BURN_FADE s.
 * The cells something touched are kept in a list, and only they are stepped: a quiet field costs nothing.
 *
 * `bytes` holds them as the renderer uploads them (RGBA8 a cell: bend x and y biased 128, crush, burn).
 */

/** Cells a metre at most (a map too big for MAX_CELLS a side has fewer). */
export const GRASS_RES = 4;
/** A side of the grid, at most (cells). */
const MAX_CELLS = 2048;
/** The bend's spring back (s): upright blades fast, pressed ones up to CRUSH_HOLD s longer. */
const SPRING = 0.35;
const CRUSH_HOLD = 3.5;
/** A press eased out over (s) and a burn grown back over (s). */
const CRUSH_FADE = 9;
const BURN_FADE = 50;
/** Below this, a cell is upright and whole again, and leaves the list. */
const REST = 0.004;
/** How fast a push takes the blades over (1/s). */
const TAKE = 24;

/** Is tile (tx, ty) grass, where blades grow (its floor grass, nothing standing on it)? */
export type GrassTiles = (tx: number, ty: number) => boolean;

export class GrassField {
  /** Cells a side, and a metre. */
  w = 0;
  h = 0;
  res = GRASS_RES;
  bend = new Float32Array(0);
  crush = new Float32Array(0);
  burn = new Float32Array(0);
  /** The cells as uploaded: RGBA8 each (see the header). */
  bytes = new Uint8Array(0);
  /** Bumped whenever the grid is made again or wiped: the renderer uploads all of it then. */
  version = 0;
  private live = new Int32Array(0);
  private liveCount = 0;
  private inLive = new Uint8Array(0);

  constructor(private grass: GrassTiles = () => true) {}

  /** Size the grid for a map of mapW × mapH m (wiped). */
  resize(mapW: number, mapH: number, grass?: GrassTiles): void {
    if (grass) this.grass = grass;
    this.res = Math.max(1, Math.min(GRASS_RES, Math.floor(MAX_CELLS / Math.max(1, mapW, mapH))));
    this.w = Math.max(1, Math.ceil(mapW * this.res));
    this.h = Math.max(1, Math.ceil(mapH * this.res));
    const n = this.w * this.h;
    this.bend = new Float32Array(n * 2);
    this.crush = new Float32Array(n);
    this.burn = new Float32Array(n);
    this.bytes = new Uint8Array(n * 4);
    this.live = new Int32Array(Math.min(n, 1 << 16));
    this.inLive = new Uint8Array(n);
    this.clear();
  }

  /** Every blade upright and whole again. */
  clear(): void {
    this.bend.fill(0);
    this.crush.fill(0);
    this.burn.fill(0);
    this.inLive.fill(0);
    this.liveCount = 0;
    for (let i = 0; i < this.bytes.length; i += 4) {
      this.bytes[i] = 128;
      this.bytes[i + 1] = 128;
      this.bytes[i + 2] = 0;
      this.bytes[i + 3] = 0;
    }
    this.version++;
  }

  /** Cells something has touched and that have not settled yet. */
  get active(): number {
    return this.liveCount;
  }

  /**
   * Something presses through the grass round (x, y), `r` m: the blades within lean away from its middle and along
   * (dirX, dirY) (a unit, or 0 0: straight out), `push` (0..1) of the way flat at its middle and less to its edge, and
   * are pressed down `crush` (0..1) there. Over `dt` s (a push is a frame's).
   */
  press(x: number, y: number, r: number, push: number, dirX: number, dirY: number, crush: number, dt: number): void {
    const take = 1 - Math.exp(-dt * TAKE);
    this.cells(x, y, r, (i, dx, dy, f) => {
      const d = Math.hypot(dx, dy);
      // Out from the middle, turned toward the way it moves: a body parts the grass and drags it along.
      let ux = d > 1e-4 ? dx / d : 0;
      let uy = d > 1e-4 ? dy / d : 0;
      ux = ux * 0.6 + dirX;
      uy = uy * 0.6 + dirY;
      const ul = Math.hypot(ux, uy);
      const k = push * f;
      const tx = ul > 1e-4 ? (ux / ul) * k : 0;
      const ty = ul > 1e-4 ? (uy / ul) * k : 0;
      const b = this.bend;
      // Only pushed further over, never lifted: what lies flat stays flat while it is pressed.
      if (tx * tx + ty * ty > b[i * 2]! ** 2 + b[i * 2 + 1]! ** 2) {
        b[i * 2] = b[i * 2]! + (tx - b[i * 2]!) * take;
        b[i * 2 + 1] = b[i * 2 + 1]! + (ty - b[i * 2 + 1]!) * take;
      }
      this.crush[i] = Math.max(this.crush[i]!, Math.min(1, this.crush[i]! + crush * f * take * 4));
    });
  }

  /** A blast at (x, y) reaching `radius` m: the grass is thrown flat outward, pressed, and burnt at its heart. */
  blast(x: number, y: number, radius: number): void {
    const R = Math.max(0.5, radius);
    this.cells(x, y, R * 1.15, (i, dx, dy, f) => {
      const d = Math.hypot(dx, dy);
      const k = Math.min(1, Math.sqrt(f) * 1.1);
      const ux = d > 1e-4 ? dx / d : 0;
      const uy = d > 1e-4 ? dy / d : 0;
      this.bend[i * 2] = ux * k;
      this.bend[i * 2 + 1] = uy * k;
      this.crush[i] = Math.max(this.crush[i]!, Math.min(1, f * 1.3));
      const heart = 1 - d / (R * 0.4);
      if (heart > 0) this.burn[i] = Math.max(this.burn[i]!, Math.min(1, heart * 1.6));
    });
  }

  /** Fire on the grass round (x, y), `r` m: burnt `rate` a second at its middle, less to its edge. */
  scorch(x: number, y: number, r: number, rate: number, dt: number): void {
    this.cells(x, y, r, (i, _dx, _dy, f) => {
      this.burn[i] = Math.min(1, this.burn[i]! + rate * f * dt);
    });
  }

  /** Spring back, ease off, grow again over `dt` s; the cells that settled leave the list. Writes their bytes. */
  step(dt: number): void {
    const { bend, crush, burn, bytes, live, inLive } = this;
    const crushFade = dt / CRUSH_FADE;
    const burnFade = dt / BURN_FADE;
    let n = 0;
    for (let k = 0; k < this.liveCount; k++) {
      const i = live[k]!;
      const c = crush[i]!;
      // (exp(-dt / tau) to first order over a step's dt: a division a cell rather than an exp.)
      const spring = 1 / (1 + dt / (SPRING + CRUSH_HOLD * c));
      const bx = bend[i * 2]! * spring;
      const by = bend[i * 2 + 1]! * spring;
      const c2 = Math.max(0, c - crushFade);
      const u = Math.max(0, burn[i]! - burnFade);
      bend[i * 2] = bx;
      bend[i * 2 + 1] = by;
      crush[i] = c2;
      burn[i] = u;
      const settled = Math.abs(bx) < REST && Math.abs(by) < REST && c2 < REST && u < REST;
      if (settled) {
        bend[i * 2] = 0;
        bend[i * 2 + 1] = 0;
        crush[i] = 0;
        burn[i] = 0;
        inLive[i] = 0;
      } else live[n++] = i;
      this.write(i);
    }
    this.liveCount = n;
  }

  /** The cell's bytes from its values. */
  private write(i: number): void {
    const o = i * 4;
    // (The Uint8Array clamps; | 0 after + 0.5 rounds the non-negative values.)
    this.bytes[o] = (128.5 + Math.max(-1, Math.min(1, this.bend[i * 2]!)) * 127) | 0;
    this.bytes[o + 1] = (128.5 + Math.max(-1, Math.min(1, this.bend[i * 2 + 1]!)) * 127) | 0;
    this.bytes[o + 2] = (this.crush[i]! * 255 + 0.5) | 0;
    this.bytes[o + 3] = (this.burn[i]! * 255 + 0.5) | 0;
  }

  /**
   * Each grass cell within `r` m of (x, y): its index, its middle less (x, y), and how near it is (1 at the middle ..
   * 0 at r, eased). The cells it visits join the list.
   */
  private cells(x: number, y: number, r: number, fn: (i: number, dx: number, dy: number, f: number) => void): void {
    const res = this.res;
    if (this.w === 0 || r <= 0) return;
    const i0 = Math.max(0, Math.floor((x - r) * res));
    const i1 = Math.min(this.w - 1, Math.floor((x + r) * res));
    const j0 = Math.max(0, Math.floor((y - r) * res));
    const j1 = Math.min(this.h - 1, Math.floor((y + r) * res));
    const r2 = r * r;
    for (let j = j0; j <= j1; j++) {
      const cy = (j + 0.5) / res;
      for (let i = i0; i <= i1; i++) {
        const cx = (i + 0.5) / res;
        const dx = cx - x;
        const dy = cy - y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= r2 || !this.grass(Math.floor(cx), Math.floor(cy))) continue;
        const idx = j * this.w + i;
        // (A cell that cannot join a full list is left alone: it would never settle.)
        if (this.inLive[idx] === 0) {
          if (this.liveCount >= this.live.length) continue;
          this.inLive[idx] = 1;
          this.live[this.liveCount++] = idx;
        }
        const u = 1 - d2 / r2;
        fn(idx, dx, dy, u * u * (3 - 2 * u));
      }
    }
  }
}
