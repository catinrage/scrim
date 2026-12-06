/**
 * What hangs overhead, as the client draws it (overhead round, docs/tracks/overhead.md): the canopies that cover
 * what flies under them (a palm's crown, an awning, a lantern under a roof — drawn after the particles below them,
 * render/renderer.ts drawWorld), and the roof layer: every covered tile's roof at COVERED_ROOF_HEIGHT, which stops
 * the rain and throws a shadow, drawn as a faint layer (render/glsl/entity-roof.ts) so a player knows something is
 * there. Pure: which tiles carry it, as rectangles and their regions, and which of them the view needs.
 */
import { COVERED_ROOF_HEIGHT, FLOOR, TILE_FLAG, type FloorName } from "../sim/map-types";
import type { EntityDraw } from "../render/frame";
import type { ViewRect } from "./world-props";

/** The overhead layer on (the default) or off: off, no roof layer and every canopy drawn with the ground props, as before (perf A/B). */
export const OVERHEAD = { enabled: true };

/** Draw order inside the overhead layer, lowest first: a lantern under the roof, the roof, an awning, a palm's crown. */
export const OVERHEAD_ORDER = { lantern: 70, roof: 71, awning: 72, crown: 73 } as const;

/** What a roof is made of (the roof layer's skin and frame, glsl/entity-roof.ts). APPEND-ONLY: the ids are baked into the shader. */
export const ROOF_MATERIAL = { tiles: 0, planks: 1, tin: 2, canvas: 3 } as const;
export type RoofMaterialName = keyof typeof ROOF_MATERIAL;

/**
 * A roof's material by the floor it covers (data, not a rule per map): paved arcades and halls under clay tiles,
 * stone passages under timber, concrete and asphalt under corrugated tin, earth and sand under canvas (stalls).
 */
export const ROOF_OF_FLOOR: Readonly<Record<FloorName, RoofMaterialName>> = {
  sand: "canvas",
  earth: "canvas",
  paving: "tiles",
  stone: "planks",
  planks: "planks",
  asphalt: "tin",
  concrete: "tin",
  gravel: "tin",
  grass: "canvas",
  mud: "canvas",
  metal: "tin",
  brick: "tiles",
  shallow: "canvas",
  deep: "canvas",
};

const FLOOR_NAMES = Object.keys(FLOOR) as FloorName[];

/** The tile layers the roof layer is read from (GameMap.tiles satisfies it). */
export interface RoofSource {
  readonly w: number;
  readonly h: number;
  readonly height: Float32Array;
  readonly floor: Uint8Array;
  readonly flags: Uint8Array;
}

/** A rectangle of roof tiles (x1, y1 exclusive), its region's material and the way its beams run. */
export interface RoofRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** ROOF_MATERIAL id: its region's (the floor most of it covers). */
  material: number;
  /** Its region's long side runs along x (the beams are lines of constant x, spaced along it), else along y. */
  alongX: boolean;
  /** Its region's origin (tiles): the beams are laid from there, so they run on across the rects' seams. */
  rx0: number;
  ry0: number;
  /**
   * The roof's outline along this rect: segments of its sides with no roof beyond them (open floor, a wall, an
   * awning, a pillar outside the roof), x0, y0, x1, y1 each, at most MAX_EDGES (the longest kept).
   */
  edges: number[];
}

/** Outline segments a rect carries at most (the roof shader's uExtra: one vec4 each). */
export const MAX_EDGES = 16;

/**
 * Which tiles carry the roof layer (1): covered ones no taller than the roof (open floor, a crate or a pillar
 * under it), except where an awning hangs — the awning is that tile's cover, drawn by itself.
 */
export function roofTiles(src: RoofSource, awnings: readonly { readonly x: number; readonly y: number }[]): Uint8Array {
  const { w, h } = src;
  const out = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = (src.flags[i]! & TILE_FLAG.Covered) !== 0 && src.height[i]! <= COVERED_ROOF_HEIGHT + 0.01 ? 1 : 0;
  for (const a of awnings) {
    const tx = Math.floor(a.x);
    const ty = Math.floor(a.y);
    if (tx >= 0 && ty >= 0 && tx < w && ty < h) out[ty * w + tx] = 0;
  }
  return out;
}

/**
 * The roof tiles as rectangles that never overlap (a row's runs, grown down while the next row has the same run),
 * each with its region's material, beam direction and origin (regions: roof tiles joined side by side).
 */
export function roofRects(src: RoofSource, awnings: readonly { readonly x: number; readonly y: number }[]): RoofRect[] {
  const { w, h } = src;
  const roof = roofTiles(src, awnings);
  const region = regionsOf(roof, w, h);
  const looks = region.looks.map((r, k) => regionLook(src, region.id, k, r));
  const rects: RoofRect[] = [];
  /** Rects still growing, by their run's "x0,x1". */
  let open = new Map<string, RoofRect>();
  for (let y = 0; y <= h; y++) {
    const next = new Map<string, RoofRect>();
    let x = 0;
    while (y < h && x < w) {
      if (!roof[y * w + x]) {
        x++;
        continue;
      }
      const x0 = x;
      while (x < w && roof[y * w + x]) x++;
      const key = `${x0},${x}`;
      const r = open.get(key);
      if (r) {
        r.y1 = y + 1;
        open.delete(key);
        next.set(key, r);
      } else {
        const look = looks[region.id[y * w + x0]!]!;
        const made: RoofRect = { x0, y0: y, x1: x, y1: y + 1, material: look.material, alongX: look.alongX, rx0: look.x0, ry0: look.y0, edges: [] };
        rects.push(made);
        next.set(key, made);
      }
    }
    open = next;
  }
  for (const r of rects) r.edges = outline(roof, w, h, r);
  return rects;
}

/**
 * The sides of `r` with no roof tile beyond them, as segments: its left and right sides whole (a row's run ends
 * where the roof does), its top and bottom where the row beyond is not roof. The longest MAX_EDGES.
 */
function outline(roof: Uint8Array, w: number, h: number, r: RoofRect): number[] {
  const segs: [number, number, number, number][] = [
    [r.x0, r.y0, r.x0, r.y1],
    [r.x1, r.y0, r.x1, r.y1],
  ];
  const isRoof = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && roof[y * w + x] === 1;
  for (const [y, beyond] of [[r.y0, r.y0 - 1], [r.y1, r.y1]] as const) {
    let start = -1;
    for (let x = r.x0; x <= r.x1; x++) {
      const bare = x < r.x1 && !isRoof(x, beyond);
      if (bare && start < 0) start = x;
      if (!bare && start >= 0) {
        segs.push([start, y, x, y]);
        start = -1;
      }
    }
  }
  const len = (s: readonly number[]) => Math.abs(s[2]! - s[0]!) + Math.abs(s[3]! - s[1]!);
  if (segs.length > MAX_EDGES) segs.sort((a, b) => len(b) - len(a)).length = MAX_EDGES;
  return segs.flat();
}

/** The rects that can show in the view (the floor's view rectangle, grown a little: a roof leans out from the centre). */
export function roofsInView(rects: readonly RoofRect[], view: ViewRect, out: RoofRect[]): RoofRect[] {
  out.length = 0;
  for (const r of rects) if (r.x1 > view.x0 && r.x0 < view.x1 && r.y1 > view.y0 && r.y0 < view.y1) out.push(r);
  return out;
}

/** Mark an entity as part of the overhead layer, `top` m high at most (the particles above it go over it). */
export function overheadDraw(d: EntityDraw, top: number, out: { overheadTop: number }): EntityDraw {
  d.overhead = true;
  if (top > out.overheadTop) out.overheadTop = top;
  return d;
}

interface RegionBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Label the roof tiles' regions (4-neighbours): per tile its region's index, and each region's box and floors. */
function regionsOf(roof: Uint8Array, w: number, h: number): { id: Int32Array; looks: RegionBox[] } {
  const id = new Int32Array(w * h).fill(-1);
  const looks: RegionBox[] = [];
  const stack: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (!roof[i] || id[i]! >= 0) continue;
    const k = looks.length;
    const box: RegionBox = { x0: w, y0: h, x1: 0, y1: 0 };
    looks.push(box);
    id[i] = k;
    stack.push(i);
    while (stack.length > 0) {
      const j = stack.pop()!;
      const x = j % w;
      const y = (j - x) / w;
      box.x0 = Math.min(box.x0, x);
      box.y0 = Math.min(box.y0, y);
      box.x1 = Math.max(box.x1, x + 1);
      box.y1 = Math.max(box.y1, y + 1);
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as const) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const n = ny * w + nx;
        if (!roof[n] || id[n]! >= 0) continue;
        id[n] = k;
        stack.push(n);
      }
    }
  }
  return { id, looks };
}

/** A region's material (the floor most of its tiles cover), the way its beams run and where they start. */
function regionLook(src: RoofSource, id: Int32Array, k: number, box: RegionBox): { material: number; alongX: boolean; x0: number; y0: number } {
  const counts = new Map<number, number>();
  for (let y = box.y0; y < box.y1; y++) {
    for (let x = box.x0; x < box.x1; x++) {
      const i = y * src.w + x;
      if (id[i] !== k) continue;
      const f = src.floor[i]!;
      counts.set(f, (counts.get(f) ?? 0) + 1);
    }
  }
  let best = FLOOR.paving as number;
  let most = -1;
  for (const [f, n] of counts) if (n > most || (n === most && f < best)) [best, most] = [f, n];
  const name = FLOOR_NAMES[best] ?? "paving";
  return { material: ROOF_MATERIAL[ROOF_OF_FLOOR[name]], alongX: box.x1 - box.x0 >= box.y1 - box.y0, x0: box.x0, y0: box.y0 };
}
