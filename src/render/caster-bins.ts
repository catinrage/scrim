/**
 * The sun-shadow casters binned over the view (frame block uCasterGrid, uCasterBins): the floor the camera shows is
 * cut into CASTER_GRID_W × CASTER_GRID_H cells, and each cell lists the casters whose shadow can fall in it, so a
 * shaded point loops over the few its cell names (glsl/lighting-sun.ts casterShadow) instead of over all of them.
 * The grid is the view's own, so a view zoomed out (a spectator) bins every caster it shows, not the ones near its
 * centre: the frame carries up to MAX_CASTERS of them and a point still reads at most CASTER_BIN_SLOTS.
 *
 * A cell is one vec4 of three indices a float (a + 128 b + 16384 c: whole numbers, exact in float32), CASTER_NONE
 * where the list ends. A caster's shadow is the shader's quick reject: the capsule from its base to the tip of its
 * shadow on the floor (−top · sun.xy / sun.z), as wide as its body (a palm: its crown and a metre), 0.3 m and the
 * penumbra. A cell that more casters reach than it has room for keeps the ones standing nearest it.
 */
import type { CameraView, CasterView } from "./frame";

export const CASTER_GRID_W = 16;
export const CASTER_GRID_H = 9;
export const CASTER_BINS = CASTER_GRID_W * CASTER_GRID_H;
/** Casters a cell names at most: three to a float, four floats. */
export const CASTER_BIN_SLOTS = 12;
/** The end of a cell's list (an index no caster has: MAX_CASTERS ≤ CASTER_NONE). */
export const CASTER_NONE = 127;
/** Room round the view the grid covers (m): what the floor rect leaves out at its edge. */
const GRID_MARGIN = 0.5;
/** The sun's least height the shader shades props by (glsl/lighting-sun.ts: below it, no caster shadows). */
const SUN_LOW = 0.02;

/** The grid of a view: its corner (m) and its cells' size (m), as uCasterGrid holds them. */
export function casterGrid(cam: CameraView, aspect: number): [number, number, number, number] {
  const hh = cam.viewHeight / 2 + GRID_MARGIN;
  const hw = (cam.viewHeight * aspect) / 2 + GRID_MARGIN;
  return [cam.x - hw, cam.y - hh, (2 * hw) / CASTER_GRID_W, (2 * hh) / CASTER_GRID_H];
}

const cellLists: number[][] = Array.from({ length: CASTER_BINS }, () => []);

/**
 * Bin `casters` (the first `count`) over `grid` for the sun toward `sun` with penumbra `softness`, writing
 * CASTER_BINS vec4s at `d[at]`.
 */
export function packCasterBins(d: Float32Array, at: number, casters: readonly CasterView[], count: number, grid: readonly [number, number, number, number], sun: readonly [number, number, number], softness: number): void {
  for (const l of cellLists) l.length = 0;
  const [gx, gy, cw, ch] = grid;
  if (sun[2] >= SUN_LOW && cw > 0 && ch > 0) {
    const lhx = sun[0] / sun[2];
    const lhy = sun[1] / sun[2];
    const pen = Math.max(softness, 0.005) * Math.hypot(lhx, lhy);
    for (let i = 0; i < count; i++) {
      const c = casters[i]!;
      const reach = (c.kind === 1 ? c.crown + 1 : c.radius) + 0.3 + pen * c.top;
      const tx = c.x - lhx * c.top;
      const ty = c.y - lhy * c.top;
      const i0 = Math.max(0, Math.floor((Math.min(c.x, tx) - reach - gx) / cw));
      const i1 = Math.min(CASTER_GRID_W - 1, Math.floor((Math.max(c.x, tx) + reach - gx) / cw));
      const j0 = Math.max(0, Math.floor((Math.min(c.y, ty) - reach - gy) / ch));
      const j1 = Math.min(CASTER_GRID_H - 1, Math.floor((Math.max(c.y, ty) + reach - gy) / ch));
      for (let j = j0; j <= j1; j++) {
        for (let k = i0; k <= i1; k++) {
          // Only the cells the capsule itself reaches (a long shadow across the grid's diagonal skips the corners).
          if (capsuleMissesCell(c.x, c.y, tx, ty, reach, gx + k * cw, gy + j * ch, cw, ch)) continue;
          cellLists[j * CASTER_GRID_W + k]!.push(i);
        }
      }
    }
  }
  for (let cell = 0; cell < CASTER_BINS; cell++) {
    const list = cellLists[cell]!;
    if (list.length > CASTER_BIN_SLOTS) {
      const mx = gx + ((cell % CASTER_GRID_W) + 0.5) * cw;
      const my = gy + (Math.floor(cell / CASTER_GRID_W) + 0.5) * ch;
      const near = (i: number) => Math.hypot(casters[i]!.x - mx, casters[i]!.y - my);
      list.sort((a, b) => near(a) - near(b));
      list.length = CASTER_BIN_SLOTS;
    }
    for (let f = 0; f < 4; f++) {
      const slot = (s: number): number => list[f * 3 + s] ?? CASTER_NONE;
      d[at + cell * 4 + f] = slot(0) + 128 * slot(1) + 16384 * slot(2);
    }
  }
}

/** The capsule (a, b, radius r) leaves the cell (x, y, w × h) alone: the segment passes further than r from it. */
function capsuleMissesCell(ax: number, ay: number, bx: number, by: number, r: number, x: number, y: number, w: number, h: number): boolean {
  // The distance from the box's centre to the segment, less the box's half diagonal, is a lower bound on the gap.
  const cx = x + w / 2;
  const cy = y + h / 2;
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 1e-9 ? Math.max(0, Math.min(1, ((cx - ax) * dx + (cy - ay) * dy) / len2)) : 0;
  return Math.hypot(ax + dx * t - cx, ay + dy * t - cy) > r + Math.hypot(w, h) / 2;
}
