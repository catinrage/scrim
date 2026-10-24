/**
 * What the first loading screen builds while the game loads (ui/loading-build.ts draws it): a small map in wireframe,
 * put up piece by piece — the floor's grid drawn out from the middle, then the walls, each traced on the ground and
 * raised, then the crates set down among them. Once it stands it holds a moment, fades, and a new one is begun.
 *
 * Pure: a map from a seed (`buildMap`), and how far each piece has come at a time of the cycle (`pieceProgress`), so
 * the view only projects and strokes. A map is a tile grid's walls as runs (one box each) and crates (smaller boxes).
 */

/** A box on the floor: its footprint in tiles (x0 < x1, y0 < y1) and its height. */
export interface Piece {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly h: number;
  /** A wall is raised from its footprint; a crate is set down from above. */
  readonly kind: "wall" | "crate";
  /** When it starts in the cycle (s), and how long it takes. */
  readonly at: number;
  readonly takes: number;
}

export interface BuildMap {
  /** The floor's size in tiles; the map is centred on the origin. */
  readonly w: number;
  readonly h: number;
  readonly pieces: readonly Piece[];
}

export const BUILD = {
  /** The floor (tiles). */
  w: 18,
  h: 12,
  /** The grid is drawn out over this long (s). */
  grid: 1.2,
  /** The first piece starts at this (s), the last by `last`. */
  first: 0.7,
  last: 6.4,
  /** A wall takes this long; a crate this long. */
  wall: 0.75,
  crate: 0.55,
  /** Wall and crate heights (tiles). */
  wallHeight: 1.25,
  tallHeight: 2.2,
  crateHeight: 0.7,
  /** It stands until `hold`, fades out by `fade`, and the next begins at `cycle` (s). */
  hold: 9.2,
  fade: 10,
  cycle: 10.4,
} as const;

/** A small seeded generator (mulberry32): the same map from the same seed. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Run = { x0: number; y0: number; x1: number; y1: number; tall: boolean };

/** A room's outline as wall runs, with a doorway cut in two of its sides. */
function room(x: number, y: number, w: number, h: number, rand: () => number): Run[] {
  const runs: Run[] = [];
  const side = (ax: number, ay: number, len: number, horizontal: boolean, door: boolean): void => {
    // A doorway two tiles wide, somewhere along the side but not at its corners.
    const cut = door && len >= 5 ? 1 + Math.floor(rand() * (len - 4)) : -10;
    const part = (from: number, to: number): void => {
      if (to <= from) return;
      runs.push(horizontal ? { x0: ax + from, y0: ay, x1: ax + to, y1: ay + 1, tall: false } : { x0: ax, y0: ay + from, x1: ax + 1, y1: ay + to, tall: false });
    };
    part(0, cut < 0 ? len : cut);
    if (cut >= 0) part(cut + 2, len);
  };
  const doors = Math.floor(rand() * 4);
  side(x, y, w, true, doors === 0 || doors === 2);
  side(x, y + h - 1, w, true, doors === 1 || doors === 3);
  side(x, y + 1, h - 2, false, doors === 1 || doors === 2);
  side(x + w - 1, y + 1, h - 2, false, doors === 0 || doors === 3);
  // A pillar at one corner stands taller: the corner's tile, taken from the first side.
  const first = runs[0];
  if (first && first.x0 === x && rand() < 0.6) {
    first.x0 += 1;
    if (first.x0 >= first.x1) runs.shift();
    runs.push({ x0: x, y0: y, x1: x + 1, y1: y + 1, tall: true });
  }
  return runs;
}

/** A map from `seed`: two or three rooms, a few walls standing alone, and crates in the open. */
export function buildMap(seed: number): BuildMap {
  const rand = seeded(seed);
  const { w, h } = BUILD;
  const taken = new Uint8Array(w * h);
  const free = (x0: number, y0: number, x1: number, y1: number): boolean => {
    for (let y = Math.max(0, y0); y < Math.min(h, y1); y++) for (let x = Math.max(0, x0); x < Math.min(w, x1); x++) if (taken[y * w + x]) return false;
    return true;
  };
  const take = (x0: number, y0: number, x1: number, y1: number): void => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) taken[y * w + x] = 1;
  };
  const runs: Run[] = [];
  const rooms = 2 + Math.floor(rand() * 2);
  for (let i = 0, tries = 0; i < rooms && tries < 40; tries++) {
    const rw = 5 + Math.floor(rand() * 3);
    const rh = 4 + Math.floor(rand() * 3);
    const x = 1 + Math.floor(rand() * (w - rw - 1));
    const y = 1 + Math.floor(rand() * (h - rh - 1));
    // A tile's margin around each room, so two never share a wall.
    if (!free(x - 1, y - 1, x + rw + 1, y + rh + 1)) continue;
    take(x, y, x + rw, y + rh);
    runs.push(...room(x, y, rw, rh, rand));
    i++;
  }
  for (let i = 0, tries = 0; i < 4 && tries < 40; tries++) {
    const len = 2 + Math.floor(rand() * 4);
    const horizontal = rand() < 0.5;
    const x = Math.floor(rand() * (w - (horizontal ? len : 1)));
    const y = Math.floor(rand() * (h - (horizontal ? 1 : len)));
    const x1 = horizontal ? x + len : x + 1;
    const y1 = horizontal ? y + 1 : y + len;
    if (!free(x - 1, y - 1, x1 + 1, y1 + 1)) continue;
    take(x, y, x1, y1);
    runs.push({ x0: x, y0: y, x1, y1, tall: false });
    i++;
  }
  const crates: Run[] = [];
  for (let tries = 0; crates.length < 7 && tries < 80; tries++) {
    const x = Math.floor(rand() * w);
    const y = Math.floor(rand() * h);
    if (!free(x, y, x + 1, y + 1)) continue;
    take(x, y, x + 1, y + 1);
    crates.push({ x0: x, y0: y, x1: x + 1, y1: y + 1, tall: false });
  }
  // Built from the middle out, a little out of order, the crates after the walls near them.
  const cx = w / 2;
  const cy = h / 2;
  const reach = Math.hypot(cx, cy);
  const order = (r: Run, late: number): number => Math.hypot((r.x0 + r.x1) / 2 - cx, (r.y0 + r.y1) / 2 - cy) / reach + rand() * 0.35 + late;
  const ranked = [...runs.map((r) => ({ r, kind: "wall" as const, key: order(r, 0) })), ...crates.map((r) => ({ r, kind: "crate" as const, key: order(r, 0.3) }))].sort((a, b) => a.key - b.key);
  const span = BUILD.last - BUILD.first;
  const pieces = ranked.map(({ r, kind }, i): Piece => {
    const takes = kind === "wall" ? BUILD.wall : BUILD.crate;
    const at = BUILD.first + (ranked.length > 1 ? (i / (ranked.length - 1)) * (span - takes) : 0);
    const height = kind === "crate" ? BUILD.crateHeight : r.tall ? BUILD.tallHeight : BUILD.wallHeight;
    // A crate sits inset in its tile.
    const inset = kind === "crate" ? 0.14 : 0;
    return { x0: r.x0 - cx + inset, y0: r.y0 - cy + inset, x1: r.x1 - cx - inset, y1: r.y1 - cy - inset, h: height, kind, at, takes };
  });
  return { w, h, pieces };
}

/** How far a piece has come at `t` (s into the cycle): 0 not begun, 1 standing. */
export function pieceProgress(piece: Piece, t: number): number {
  return Math.min(1, Math.max(0, (t - piece.at) / piece.takes));
}

/** How much of the scene shows at `t`: all of it until it holds out, then fading to nothing. */
export function sceneAlpha(t: number): number {
  if (t <= BUILD.hold) return 1;
  return Math.max(0, 1 - (t - BUILD.hold) / (BUILD.fade - BUILD.hold));
}

/** Ease out, cubic. */
export const easeOut = (k: number): number => 1 - (1 - k) ** 3;
