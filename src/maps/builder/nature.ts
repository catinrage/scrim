/**
 * Natural shapes for the map builder, all deterministic from the builder's
 * seed: value noise over the tiles, rocky ridges along the map's edges, rock
 * outcrops (a tall core stepping down to a low fringe, loose stones round
 * them), organic patches of a floor material, and scattering things with a
 * minimum spacing where a test allows.
 */
import { hash2, type Rng } from "../../core/rng";
import * as smath from "../../core/smath";
import { TILE_FLAG, WALL, type FloorName, type WallName } from "../../sim/map-types";
import type { MapBuilder, Rect } from "./map-builder";

/** Smooth value noise in [0, 1) at (x, y) with features `scale` tiles apart. */
export function noise2(x: number, y: number, scale: number, seed: number): number {
  const fx = x / scale;
  const fy = y / scale;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = fx - ix;
  const ty = fy - iy;
  const u = tx * tx * (3 - 2 * tx);
  const v = ty * ty * (3 - 2 * ty);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Two octaves of noise2 (features `scale` and scale / 2.7 apart), in [0, 1). */
export function fbm2(x: number, y: number, scale: number, seed: number): number {
  return noise2(x, y, scale, seed) * 0.68 + noise2(x, y, scale / 2.7, seed + 101) * 0.32;
}

/** How deep (tiles) the ridge runs along each side of the map. */
export interface RidgeDepths {
  readonly n: number;
  readonly s: number;
  readonly w: number;
  readonly e: number;
}

/**
 * The valley's walls: along every edge of the map a band of rock `depth`
 * tiles deep (± `wobble` by noise) — a tall cliff face stepping down through
 * wall-height and low ledges to loose stones on the sand at its foot.
 */
export function ridges(b: MapBuilder, depth: RidgeDepths, wobble: number, salt: number, wall: WallName = "sandstone"): void {
  for (let y = 0; y < b.h; y++) {
    for (let x = 0; x < b.w; x++) {
      const edge = Math.min(x, y, b.w - 1 - x, b.h - 1 - y);
      // The deepest of the sides' reaches here (each side's depth counted from its own edge).
      const n = (fbm2(x, y, 9, b.seed + salt) - 0.5) * 2 * wobble;
      const into = Math.max(depth.n - y, depth.s - (b.h - 1 - y), depth.w - x, depth.e - (b.w - 1 - x)) + n;
      if (edge === 0 || into > 2.2) b.block({ x0: x, y0: y, x1: x + 1, y1: y + 1 }, "tall", { wall });
      else if (into > 1.2) b.block({ x0: x, y0: y, x1: x + 1, y1: y + 1 }, "wall", { wall });
      else if (into > 0.4) b.block({ x0: x, y0: y, x1: x + 1, y1: y + 1 }, "low", { wall });
      else if (into > -1.2 && b.isOpen(x, y)) b.flag({ x0: x, y0: y, x1: x + 1, y1: y + 1 }, TILE_FLAG.Rubble);
    }
  }
}

export interface OutcropOpts {
  /** Radius (tiles) of the whole outcrop, fringe included. */
  readonly radius: number;
  /** Share of the radius that is a tall core (0: no core), and that is wall-height. */
  readonly tall?: number;
  readonly wall?: number;
  /** How ragged the edge is (0..1). */
  readonly ragged?: number;
  /** Stretch along x (> 1) or y (< 1). */
  readonly aspect?: number;
  /** What it is made of (default sandstone; natural rock: "rock"). */
  readonly material?: WallName;
  /**
   * How many rounded masses it is made of (default 1): more lobes, each
   * with its own centre and size, make one ragged outcrop out of several
   * humps instead of a single stepped cone.
   */
  readonly lobes?: number;
}

/**
 * A rock outcrop at (cx, cy): heights fall from a tall core through a wall-
 * height ring to a low fringe, with a ragged, noisy outline and loose stones
 * on the sand round it. Only open tiles `where` allows (default: off the
 * roads) are turned to rock.
 */
export function outcrop(b: MapBuilder, cx: number, cy: number, o: OutcropOpts, salt: number, where: (x: number, y: number) => boolean = (x, y) => !b.isRoad(x, y)): void {
  const R = o.radius;
  const ragged = o.ragged ?? 0.45;
  const aspect = o.aspect ?? 1;
  const tall = o.tall ?? 0.35;
  const wall = o.wall ?? 0.65;
  // The masses: the first at the centre, the others round it, smaller.
  const rng = b.rng(salt * 7 + 3);
  const lobes: { x: number; y: number; r: number }[] = [{ x: cx, y: cy, r: R }];
  for (let k = 1; k < (o.lobes ?? 1); k++) {
    const a = rng.range(0, Math.PI * 2);
    const d = rng.range(0.35, 0.75) * R;
    lobes.push({ x: cx + smath.cos(a) * d * aspect, y: cy + (smath.sin(a) * d) / Math.max(aspect, 1e-3), r: R * rng.range(0.45, 0.75) });
  }
  const reach = R * 1.8 + 2;
  const x0 = Math.floor(cx - reach * Math.max(1, aspect));
  const x1 = Math.ceil(cx + reach * Math.max(1, aspect));
  const y0 = Math.floor(cy - reach / Math.min(1, aspect));
  const y1 = Math.ceil(cy + reach / Math.min(1, aspect));
  const stone = { wall: o.material ?? "sandstone" } as const;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!b.inside(x, y) || !b.isOpen(x, y) || !where(x, y)) continue;
      let d = Infinity;
      for (const l of lobes) {
        const dx = (x + 0.5 - l.x) / aspect;
        const dy = (y + 0.5 - l.y) * Math.min(1, aspect);
        d = Math.min(d, smath.hypot(dx, dy) / l.r);
      }
      d += (fbm2(x, y, 3.2, b.seed + salt) - 0.5) * 2 * ragged * 0.55;
      const t = { x0: x, y0: y, x1: x + 1, y1: y + 1 };
      if (d < tall) b.block(t, "tall", stone);
      else if (d < wall) b.block(t, "wall", stone);
      else if (d < 1) b.block(t, "low", stone);
      else if (d < 1.35) b.flag(t, TILE_FLAG.Rubble);
    }
  }
}

/**
 * An organic patch of a floor material round (cx, cy), radius `r` ± noise,
 * painted only on open tiles `where` allows (default: any open tile).
 */
export function patch(b: MapBuilder, cx: number, cy: number, r: number, floor: FloorName, salt: number, where?: (x: number, y: number) => boolean, aspect = 1): void {
  for (let y = Math.floor(cy - r / Math.min(1, aspect) - 2); y <= cy + r / Math.min(1, aspect) + 2; y++) {
    for (let x = Math.floor(cx - r * Math.max(1, aspect) - 2); x <= cx + r * Math.max(1, aspect) + 2; x++) {
      if (!b.inside(x, y) || !b.isOpen(x, y) || (where && !where(x, y))) continue;
      const d = smath.hypot((x + 0.5 - cx) / aspect, (y + 0.5 - cy) * Math.min(1, aspect)) / r + (fbm2(x, y, 2.6, b.seed + salt) - 0.5) * 0.7;
      if (d < 1) b.paint({ x0: x, y0: y, x1: x + 1, y1: y + 1 }, floor);
    }
  }
}

/**
 * Up to `count` points in `area` at least `spacing` apart where `ok` allows,
 * tried in a fixed order from `rng` (so the same seed gives the same points).
 */
export function scatter(area: Rect, count: number, spacing: number, rng: Rng, ok: (x: number, y: number) => boolean, tries = 30): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let k = 0; k < count * tries && out.length < count; k++) {
    const x = rng.range(area.x0, area.x1);
    const y = rng.range(area.y0, area.y1);
    if (out.some((p) => smath.hypot(p.x - x, p.y - y) < spacing)) continue;
    if (ok(x, y)) out.push({ x, y });
  }
  return out;
}

/** Every open tile within `r` of (x, y) (their centres), for "is there room for a prop here". */
export function clearAround(b: MapBuilder, x: number, y: number, r: number): boolean {
  for (let ty = Math.floor(y - r); ty <= Math.floor(y + r); ty++) {
    for (let tx = Math.floor(x - r); tx <= Math.floor(x + r); tx++) {
      if (!b.isOpen(tx, ty)) {
        const qx = Math.max(tx, Math.min(x, tx + 1));
        const qy = Math.max(ty, Math.min(y, ty + 1));
        if (smath.hypot(x - qx, y - qy) < r) return false;
      }
    }
  }
  return true;
}

/** A road tile within `r` of (x, y) (their centres' squares, as clearAround). */
export function nearRoad(b: MapBuilder, x: number, y: number, r: number): boolean {
  for (let ty = Math.floor(y - r); ty <= Math.floor(y + r); ty++) {
    for (let tx = Math.floor(x - r); tx <= Math.floor(x + r); tx++) {
      if (!b.isRoad(tx, ty)) continue;
      const qx = Math.max(tx, Math.min(x, tx + 1));
      const qy = Math.max(ty, Math.min(y, ty + 1));
      if (smath.hypot(x - qx, y - qy) < r) return true;
    }
  }
  return false;
}

/**
 * Where the ridges meet what was built at their foot, fill with rock what no
 * one could use: open tiles within `margin` of the map's edge that are cut
 * off from (x, y) or squeezed to a tile's width between two solids. Repeats
 * until nothing changes (filling can squeeze a neighbour).
 */
export function sealBorder(b: MapBuilder, margin: number, x: number, y: number, wall: WallName = "sandstone"): number {
  let filled = 0;
  for (let pass = 0; pass < 20; pass++) {
    const seen = new Uint8Array(b.w * b.h);
    const stack = [b.index(x, y)];
    seen[stack[0]!] = 1;
    while (stack.length > 0) {
      const i = stack.pop()!;
      const tx = i % b.w;
      const ty = Math.floor(i / b.w);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = tx + dx;
        const ny = ty + dy;
        if (!b.isOpen(nx, ny) || seen[b.index(nx, ny)]) continue;
        seen[b.index(nx, ny)] = 1;
        stack.push(b.index(nx, ny));
      }
    }
    let changed = 0;
    for (let ty = 0; ty < b.h; ty++) {
      for (let tx = 0; tx < b.w; tx++) {
        if (!b.isOpen(tx, ty) || Math.min(tx, ty, b.w - 1 - tx, b.h - 1 - ty) > margin) continue;
        const squeezed = (b.isSolid(tx - 1, ty) && b.isSolid(tx + 1, ty)) || (b.isSolid(tx, ty - 1) && b.isSolid(tx, ty + 1));
        if (!seen[b.index(tx, ty)] || squeezed) {
          b.block({ x0: tx, y0: ty, x1: tx + 1, y1: ty + 1 }, "low", { wall });
          changed++;
        }
      }
    }
    filled += changed;
    if (changed === 0) break;
  }
  return filled;
}

/**
 * Join every open pocket inside `area` that cannot be walked to from (x, y):
 * the shortest way through the solids round it (inside `area`) is cut two
 * tiles wide as a covered passage of `floor` — a way under the houses.
 * Returns how many passages were cut.
 */
export function connectPockets(b: MapBuilder, x: number, y: number, area: Rect, floor: FloorName): number {
  let cut = 0;
  for (let guard = 0; guard < 64; guard++) {
    const reached = flood(b, x, y);
    let pocket = -1;
    b.each(area, (tx, ty, i) => {
      if (pocket < 0 && b.isOpen(tx, ty) && !reached[i]) pocket = i;
    });
    if (pocket < 0) return cut;
    // Breadth-first from the whole pocket through any tile of the area, to the nearest reached open tile.
    const inPocket = flood(b, pocket % b.w, Math.floor(pocket / b.w));
    const from = new Int32Array(b.w * b.h).fill(-1);
    const queue: number[] = [];
    b.each(area, (_tx, _ty, i) => {
      if (inPocket[i]) {
        from[i] = i;
        queue.push(i);
      }
    });
    let goal = -1;
    for (let q = 0; q < queue.length && goal < 0; q++) {
      const i = queue[q]!;
      const tx = i % b.w;
      const ty = Math.floor(i / b.w);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = tx + dx;
        const ny = ty + dy;
        if (nx < area.x0 || ny < area.y0 || nx >= area.x1 - 1 || ny >= area.y1 - 1) continue;
        const n = b.index(nx, ny);
        if (from[n]! >= 0) continue;
        from[n] = i;
        if (reached[n] && b.isOpen(nx, ny)) {
          goal = n;
          break;
        }
        queue.push(n);
      }
    }
    if (goal < 0) return cut;
    for (let i = goal; from[i] !== i; i = from[i]!) {
      const tx = i % b.w;
      const ty = Math.floor(i / b.w);
      b.each({ x0: tx, y0: ty, x1: tx + 2, y1: ty + 2 }, (px, py) => {
        if (b.isSolid(px, py)) b.ground({ x0: px, y0: py, x1: px + 1, y1: py + 1 }, floor, { covered: true });
      });
    }
    cut++;
  }
  return cut;
}

/** Open tiles reachable from (x, y), 4-way. */
function flood(b: MapBuilder, x: number, y: number): Uint8Array {
  const seen = new Uint8Array(b.w * b.h);
  if (!b.isOpen(x, y)) return seen;
  const stack = [b.index(x, y)];
  seen[stack[0]!] = 1;
  while (stack.length > 0) {
    const i = stack.pop()!;
    const tx = i % b.w;
    const ty = Math.floor(i / b.w);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = tx + dx;
      const ny = ty + dy;
      if (!b.isOpen(nx, ny) || seen[b.index(nx, ny)]) continue;
      seen[b.index(nx, ny)] = 1;
      stack.push(b.index(nx, ny));
    }
  }
  return seen;
}

/**
 * Fill with low rock every open tile squeezed to a tile's width between two
 * solids of `wall` (a crack between two humps of an outcrop), until none is
 * left. Returns how many were filled.
 */
export function fillCracks(b: MapBuilder, wall: WallName): number {
  const id = WALL[wall];
  const of = (x: number, y: number) => b.inside(x, y) && b.isSolid(x, y) && b.wall[b.index(x, y)] === id;
  let filled = 0;
  for (let pass = 0; pass < 10; pass++) {
    let changed = 0;
    for (let y = 1; y < b.h - 1; y++) {
      for (let x = 1; x < b.w - 1; x++) {
        if (!b.isOpen(x, y)) continue;
        if ((of(x - 1, y) && of(x + 1, y)) || (of(x, y - 1) && of(x, y + 1))) {
          b.block({ x0: x, y0: y, x1: x + 1, y1: y + 1 }, "low", { wall });
          changed++;
        }
      }
    }
    filled += changed;
    if (changed === 0) break;
  }
  return filled;
}
