/**
 * The frame's lights binned over the view (frame block uLightBins, on the casters' grid uCasterGrid: render/
 * caster-bins.ts): each cell of the floor the camera shows lists the lights whose reach touches it, so a shaded point
 * loops over the few its cell names (glsl/common.ts lightBin) instead of over every light of the frame.
 * A wide view (a spectator zoomed out) can so carry MAX_LIGHTS lights, every lamp it shows, while a point still
 * reads at most LIGHT_BIN_SLOTS.
 *
 * A cell is one vec4 of four indices a float (a + 64 b + 4096 c + 262144 d: whole numbers below 2²⁴, exact in
 * float32), LIGHT_NONE where its list ends. A light's footprint is the disc of its radius round its position (a line
 * light's radius takes in its half length: LightView.radius); a cell that more lights reach than it has room for
 * keeps the first, the most important (the light budget's order: client/light-budget.ts).
 */
import { CASTER_BINS, CASTER_GRID_H, CASTER_GRID_W } from "./caster-bins";
import type { LightView } from "./frame";

/** Lights a cell names at most: four to a float, four floats. */
export const LIGHT_BIN_SLOTS = 16;
/** The end of a cell's list (an index no light has: MAX_LIGHTS ≤ LIGHT_NONE). */
export const LIGHT_NONE = 63;
export const LIGHT_BINS = CASTER_BINS;

const cellLists: number[][] = Array.from({ length: LIGHT_BINS }, () => []);

/** Bin `lights` (the first `count`) over `grid` (casterGrid's: corner, cell size), writing LIGHT_BINS vec4s at `d[at]`. */
export function packLightBins(d: Float32Array, at: number, lights: readonly LightView[], count: number, grid: readonly [number, number, number, number]): void {
  for (const l of cellLists) l.length = 0;
  const [gx, gy, cw, ch] = grid;
  if (cw > 0 && ch > 0) {
    for (let i = 0; i < count; i++) {
      const l = lights[i]!;
      const r = l.radius;
      const i0 = Math.max(0, Math.floor((l.x - r - gx) / cw));
      const i1 = Math.min(CASTER_GRID_W - 1, Math.floor((l.x + r - gx) / cw));
      const j0 = Math.max(0, Math.floor((l.y - r - gy) / ch));
      const j1 = Math.min(CASTER_GRID_H - 1, Math.floor((l.y + r - gy) / ch));
      for (let j = j0; j <= j1; j++) {
        // The disc's reach into the row, then the cells of it that the disc touches.
        const y0 = gy + j * ch;
        const dy = Math.max(y0 - l.y, 0, l.y - (y0 + ch));
        for (let k = i0; k <= i1; k++) {
          const x0 = gx + k * cw;
          const dx = Math.max(x0 - l.x, 0, l.x - (x0 + cw));
          if (dx * dx + dy * dy > r * r) continue;
          const list = cellLists[j * CASTER_GRID_W + k]!;
          if (list.length < LIGHT_BIN_SLOTS) list.push(i);
        }
      }
    }
  }
  for (let cell = 0; cell < LIGHT_BINS; cell++) {
    const list = cellLists[cell]!;
    for (let f = 0; f < 4; f++) {
      const slot = (s: number): number => list[f * 4 + s] ?? LIGHT_NONE;
      d[at + cell * 4 + f] = slot(0) + 64 * slot(1) + 4096 * slot(2) + 262144 * slot(3);
    }
  }
}
