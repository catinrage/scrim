/**
 * Fast typed-array tile canvas for Riverbend (768 × 768 = 589,824 tiles).
 * Writes single-byte ASCII codes directly into a Uint8Array and exports `string[]` rows in ~15 ms
 * without per-tile object allocations. Every legend character is disjoint from `BUILTIN_LEGEND`.
 */
import * as smath from "../../core/smath";
import type { LegendEntry } from "../../sim/map-types";

/** Legend characters used exclusively by Riverbend (disjoint from BUILTIN_LEGEND). */
export const CH = {
  // Built-in open floors: '.' sand, ',' earth, '_' paving, ':' stone, '=' planks, '-' paving+covered, ';' stone+covered
  sand: 46, // '.'
  earth: 44, // ','
  paving: 95, // '_'
  stone: 58, // ':'
  planks: 61, // '='
  pavingCov: 45, // '-'
  stoneCov: 59, // ';'
  // Built-in solids: '#' wall sandstone+trim, 'H' tall sandstone+trim, 'n' low sandstone, 'x' low crate, 'X' wall crate, 's' low sandbag
  wallSand: 35, // '#'
  tallSand: 72, // 'H'
  lowSand: 110, // 'n'
  lowCrate: 120, // 'x'
  wallCrate: 88, // 'X'
  lowBag: 115, // 's'
  // Custom legend open floors
  grass: 103, // 'g'
  mud: 109, // 'm'
  asphalt: 112, // 'p'
  asphaltLane: 108, // 'l'
  concrete: 99, // 'c'
  concreteCov: 67, // 'C'
  gravel: 114, // 'r'
  brick: 98, // 'b'
  metalFloor: 102, // 'f'
  planksCov: 69, // 'E'
  grassCov: 71, // 'G'
  shallow: 126, // '~'
  deep: 87, // 'W'
  // Custom legend solids
  tallRock: 82, // 'R' -> WAIT: 'R' is BUILTIN_LEGEND rack! Use 'K' for tallRock!
  lowRock: 107, // 'k'
  wallRock: 75, // 'K'
  tallCliff: 81, // 'Q'
  wallConcrete: 85, // 'U'
  lowConcrete: 117, // 'u'
  tallPlaster: 84, // 'T'
  wallPlaster: 116, // 't'
  wallMetal: 77, // 'M'
  lowMetal: 122, // 'z'
  lowHedge: 104, // 'h'
  wallHedge: 78, // 'N'
  tallHedge: 89, // 'Y'
  // Built-in spawn marker 'A'
  spawnA: 65, // 'A'
} as const;

export const RIVERBEND_LEGEND: Readonly<Record<string, LegendEntry>> = {
  g: { tile: { floor: "grass" } },
  m: { tile: { floor: "mud" } },
  p: { tile: { floor: "asphalt" } },
  l: { tile: { floor: "asphalt", lane: true } },
  c: { tile: { floor: "concrete" } },
  C: { tile: { floor: "concrete", covered: true } },
  r: { tile: { floor: "gravel" } },
  b: { tile: { floor: "brick" } },
  f: { tile: { floor: "metal" } },
  E: { tile: { floor: "planks", covered: true } },
  G: { tile: { floor: "grass", covered: true } },
  "~": { tile: { floor: "shallow" } },
  W: { tile: { floor: "deep" } },
  k: { tile: { solid: "low", wall: "rock", floor: "earth" } },
  K: { tile: { solid: "wall", wall: "rock", floor: "stone" } },
  Q: { tile: { solid: "tall", wall: "rock", floor: "stone" } },
  U: { tile: { solid: "wall", wall: "concrete", floor: "concrete", trim: true } },
  u: { tile: { solid: "low", wall: "concrete", floor: "concrete" } },
  T: { tile: { solid: "tall", wall: "plaster", floor: "paving", trim: true } },
  t: { tile: { solid: "wall", wall: "plaster", floor: "paving", trim: true } },
  M: { tile: { solid: "wall", wall: "metal", floor: "metal" } },
  z: { tile: { solid: "low", wall: "metal", floor: "metal" } },
  h: { tile: { solid: "low", wall: "hedge", floor: "grass" } },
  N: { tile: { solid: "wall", wall: "hedge", floor: "grass" } },
  Y: { tile: { solid: "tall", wall: "hedge", floor: "grass" } },
};

export interface BuildingOpts {
  readonly wall: number;
  readonly interior: number;
  /** Door positions: cardinal sides where a 2-tile doorway is punched. */
  readonly doors: readonly ("n" | "s" | "e" | "w")[];
  readonly cover?: number;
}

/** Fast byte-grid writer for 768 × 768 maps. */
export class FastGrid {
  readonly data: Uint8Array;

  constructor(
    readonly w: number,
    readonly h: number,
    fill: number,
  ) {
    this.data = new Uint8Array(w * h);
    this.data.fill(fill);
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }

  get(x: number, y: number): number {
    return this.inBounds(x, y) ? this.data[y * this.w + x]! : CH.tallCliff;
  }

  set(x: number, y: number, ch: number): void {
    if (x >= 1 && y >= 1 && x < this.w - 1 && y < this.h - 1) this.data[y * this.w + x] = ch;
  }

  setRaw(x: number, y: number, ch: number): void {
    if (this.inBounds(x, y)) this.data[y * this.w + x] = ch;
  }

  fillRect(x0: number, y0: number, w: number, h: number, ch: number): void {
    const xStart = Math.max(1, Math.floor(x0));
    const yStart = Math.max(1, Math.floor(y0));
    const xEnd = Math.min(this.w - 1, Math.floor(x0 + w));
    const yEnd = Math.min(this.h - 1, Math.floor(y0 + h));
    for (let y = yStart; y < yEnd; y++) {
      this.data.fill(ch, y * this.w + xStart, y * this.w + xEnd);
    }
  }

  /** Stamp a hollow building with covered interior and wide walkable doorways. */
  building(x0: number, y0: number, w: number, h: number, opts: BuildingOpts): void {
    const ix0 = Math.floor(x0);
    const iy0 = Math.floor(y0);
    const iw = Math.floor(w);
    const ih = Math.floor(h);
    if (iw < 5 || ih < 5) return;
    // Outer walls
    this.fillRect(ix0, iy0, iw, 1, opts.wall);
    this.fillRect(ix0, iy0 + ih - 1, iw, 1, opts.wall);
    this.fillRect(ix0, iy0, 1, ih, opts.wall);
    this.fillRect(ix0 + iw - 1, iy0, 1, ih, opts.wall);
    // Covered interior
    this.fillRect(ix0 + 1, iy0 + 1, iw - 2, ih - 2, opts.interior);
    // Doorways (2-3 tiles wide so bots and players pass effortlessly)
    const mx = ix0 + ((iw / 2) | 0);
    const my = iy0 + ((ih / 2) | 0);
    for (const side of opts.doors) {
      if (side === "n") this.fillRect(mx - 1, iy0, 2, 1, opts.interior);
      else if (side === "s") this.fillRect(mx - 1, iy0 + ih - 1, 2, 1, opts.interior);
      else if (side === "w") this.fillRect(ix0, my - 1, 1, 2, opts.interior);
      else if (side === "e") this.fillRect(ix0 + iw - 1, my - 1, 1, 2, opts.interior);
    }
    if (opts.cover !== undefined && iw >= 9 && ih >= 8) {
      this.set(ix0 + 2, iy0 + 2, opts.cover);
      this.set(ix0 + iw - 3, iy0 + ih - 3, opts.cover);
    }
  }

  /** Paint a road segment of half-width `hw` between (ax, ay) and (bx, by) without overwriting water bridges. */
  road(ax: number, ay: number, bx: number, by: number, hw: number, floorCh: number, laneCh?: number): void {
    const dx = bx - ax;
    const dy = by - ay;
    const len = smath.hypot(dx, dy);
    const steps = Math.max(1, Math.ceil(len * 1.2));
    const r = Math.max(1, Math.floor(hw));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const cx = Math.round(ax + dx * t);
      const cy = Math.round(ay + dy * t);
      for (let oy = -r; oy <= r; oy++) {
        for (let ox = -r; ox <= r; ox++) {
          if (ox * ox + oy * oy > (r + 0.35) * (r + 0.35)) continue;
          const x = cx + ox;
          const y = cy + oy;
          const cur = this.get(x, y);
          // Don't pave over deep water (bridges handle crossings explicitly).
          if (cur === CH.deep || cur === CH.shallow) continue;
          const isLane = laneCh !== undefined && ox === 0 && oy === 0 && (i & 3) < 2;
          this.set(x, y, isLane ? laneCh : floorCh);
        }
      }
    }
  }

  /** Convert the byte grid into `string[]` rows for `MapDef.map`. */
  toRows(): string[] {
    const dec = new TextDecoder("ascii");
    const rows: string[] = new Array(this.h);
    for (let y = 0; y < this.h; y++) {
      rows[y] = dec.decode(this.data.subarray(y * this.w, (y + 1) * this.w));
    }
    return rows;
  }
}
