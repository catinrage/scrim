/**
 * Occlusion-row semantics on the CPU (PLAN §3 "Light" and "Line of sight").
 * glsl/occlusion.ts computes exactly this per texel on the GPU; this module is
 * the reference: the tests check the two readings of a row agree (the
 * `occlusion` shot scenario compares it with the GPU rows), and that the eye's
 * row follows the sim's line of sight (sim/los.ts lineOfSight), which is what
 * Visibility.canSee() asks for the client systems.
 *
 * From an origin, a ray is walked tile by tile (a DDA). It stops at the first
 * solid that is at least `hardHeight` tall (the eye: every solid, PLAN §3 —
 * all solids block sight; a lamp: solids at least as tall as the lamp). A
 * lower solid before that (a crate under a lantern) is remembered as a
 * "partial" blocker — where its run starts and ends and how tall it is — so
 * the light passes over it but still throws its shadow beyond. For the eye,
 * dense smoke also stops sight a little way into the cloud, and the same
 * low-run bookkeeping says how far the eye sees across the tops of the low
 * solids that block its view of the floor (sightAlong).
 */
import { SMOKE_BLOCKS_SIGHT } from "../sim/smoke";
import { carvedReach, type CarveCapsule } from "./sight-carve";
import { EYE_SIGHT_MAX, LOW_TOP_PASS, OCC_ANGLES, OCC_FAR, OCC_ROWS, SIGHT_STEPS, SMOKE_SEE_INTO } from "../render/occlusion-layout";

export { EYE_SIGHT_MAX, LOW_TOP_PASS, SIGHT_STEPS, SMOKE_SEE_INTO } from "../render/occlusion-layout";

/** Tiles as sight sees them (GameMap satisfies it): heights in metres, outside the map is tall. */
export interface HeightGrid {
  readonly w: number;
  readonly h: number;
  heightAt(tx: number, ty: number): number;
}

/** A smoke cloud as sight sees it (FrameView.smokes / smokeExtent; `smokeDisc` in sight-carve.ts builds one). */
export interface SmokeDisc {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly density: number;
  /** Holes carved through it now (bullet tunnels, blast discs): sight sees down them (sight-carve.ts). */
  readonly carves?: readonly CarveCapsule[];
}

/** How far a ray travels (metres) and the first lower solid it passed over. */
export interface Reach {
  /** Distance to the first solid at least `hardHeight` tall (or the march length). */
  hard: number;
  /** Where the first lower-solid run starts and ends along the ray (= hard when there is none). */
  near: number;
  far: number;
  /** Tallest solid in that run (0 when there is none). */
  height: number;
}

/** Slack when comparing a distance with a reach (m). */
export const SIGHT_EPS = 0.05;

/**
 * Walk from (ox, oy) along the unit direction (dx, dy) for at most `maxDist`
 * metres, from a light (or the eye) `hardHeight` above the floor: the one
 * 2.5D line rule per angle (sim/hitscan.ts traceLine).
 *
 * - Solids at least that tall stop the ray (0: every solid) — all but the
 *   origin's own tile (a lamp hung on a wall lights the room).
 * - A lower solid is a low run the light passes over but that shadows what
 *   lies beyond it, the origin's own tile included (a flashlight held over
 *   a crate: the crate still shadows the floor behind it).
 * - A later low run that starts inside the first one's shadow on the floor
 *   (before far · h / (h − height), where the line from the light to the
 *   floor clears the run's far edge) joins it: one longer run, so a sandbag
 *   line behind a crate shadows the floor behind both. One that starts
 *   beyond it is not kept (one run per angle).
 */
export function marchReach(
  grid: HeightGrid,
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  maxDist: number,
  hardHeight: number,
  out: Reach = { hard: 0, near: 0, far: 0, height: 0 },
): Reach {
  let tx = Math.floor(ox);
  let ty = Math.floor(oy);
  const sx = dx > 0 ? 1 : -1;
  const sy = dy > 0 ? 1 : -1;
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  const tdx = adx > 1e-7 ? 1 / adx : 1e9;
  const tdy = ady > 1e-7 ? 1 / ady : 1e9;
  let tmx = adx > 1e-7 ? (dx > 0 ? tx + 1 - ox : ox - tx) * tdx : 1e9;
  let tmy = ady > 1e-7 ? (dy > 0 ? ty + 1 - oy : oy - ty) * tdy : 1e9;
  let s = 0;
  let hard = maxDist;
  let near = -1;
  let far = -1;
  let height = 0;
  let open = false;
  for (let i = 0; i < SIGHT_STEPS; i++) {
    const exit = Math.min(tmx, tmy);
    const h = grid.heightAt(tx, ty);
    if (h > 0 && h >= hardHeight) {
      if (i > 0) {
        hard = s;
        break;
      }
    } else if (h > 0) {
      if (near < 0) {
        near = s;
        open = true;
      } else if (!open && s < (far * hardHeight) / (hardHeight - height)) {
        open = true;
      }
      if (open) {
        far = Math.min(exit, maxDist);
        height = Math.max(height, h);
      }
    } else {
      open = false;
    }
    if (exit >= maxDist) break;
    if (tmx < tmy) {
      s = tmx;
      tmx += tdx;
      tx += sx;
    } else {
      s = tmy;
      tmy += tdy;
      ty += sy;
    }
  }
  out.hard = Math.min(hard, maxDist);
  if (near < 0 || near >= out.hard) {
    out.near = out.hard;
    out.far = out.hard;
    out.height = 0;
  } else {
    out.near = near;
    out.far = Math.min(far, out.hard);
    out.height = height;
  }
  return out;
}

/** A point on a low run counts as on its top (lit, seen) from this far below the run's height (m): rowShadow's midpoint. */
export const LOW_TOP_SLACK = 0.07;

/**
 * The row's verdict for one texel, without the soft edges (the CPU twin of
 * rowShadow() in glsl/lighting.ts): does the light (or eye) `z` above the
 * floor reach a point `dist` along the ray, `pz` above the floor? Past the
 * hard reach, no. On the low run, its top and anything above it. Beyond it,
 * only where the line from the origin to the point clears the run's far
 * edge: the floor right behind a crate is in its shadow, the floor further
 * back and anything tall enough behind it are not.
 */
export function rowSees(r: Readonly<Reach>, dist: number, z: number, pz: number): boolean {
  if (dist > r.hard + SIGHT_EPS) return false;
  if (r.height <= 0 || dist <= r.near) return true;
  if (dist <= r.far) return pz >= r.height - LOW_TOP_SLACK;
  return z + (pz - z) * (r.far / dist) >= r.height;
}

/** Where a low run's shadow on the floor ends (m along the ray), seen from `z` above the floor: far · z / (z − height). */
export function shadowEnd(r: Readonly<Reach>, z: number): number {
  return r.height > 0 && r.height < z ? (r.far * z) / (z - r.height) : r.near;
}

/**
 * Shorten `reach` where the ray crosses a dense smoke cloud (the eye row
 * only), by the sim's rule (`smokeClear` / `smokeSeeReach` in sim/los.ts): a
 * cloud hides what lies more than SMOKE_SEE_INTO into it along the line. So
 * the reach ends that far past where the ray enters the cloud (from inside
 * it, that far from the eye), and a chord through the cloud no longer than
 * that (a ray grazing its edge) hides nothing. Holes carved through the
 * cloud are not dense: only the smoke between them counts (carvedReach).
 */
export function smokeCut(ox: number, oy: number, dx: number, dy: number, smokes: readonly SmokeDisc[], reach: number): number {
  let r = reach;
  for (const c of smokes) {
    if (c.density < SMOKE_BLOCKS_SIGHT || c.radius <= 0) continue;
    const fx = ox - c.x;
    const fy = oy - c.y;
    const b = fx * dx + fy * dy;
    const k = fx * fx + fy * fy - c.radius * c.radius;
    const disc = b * b - k;
    if (disc <= 0) continue;
    const sq = Math.sqrt(disc);
    const enter = Math.max(-b - sq, 0);
    if (-b + sq - enter <= SMOKE_SEE_INTO) continue;
    if (c.carves && c.carves.length > 0) {
      if (enter < r) r = Math.min(r, carvedReach(c.carves, ox, oy, dx, dy, enter, Math.min(-b + sq, r)));
      continue;
    }
    r = Math.min(r, enter + SMOKE_SEE_INTO);
  }
  return r;
}

/** What the eye sees along one direction (occlusion row 0). */
export interface Sight {
  /** Floor reach: to the first solid of any height (or into dense smoke). What canSee() tests. */
  floor: number;
  /**
   * Low-top reach: when that first solid is low (a crate, sandbags, a low
   * wall), the far edge of its run, since the eye looks down onto its top;
   * otherwise the floor reach. Smoke cuts it too.
   */
  top: number;
}

/**
 * What the eye at (ox, oy) sees along the unit direction (dx, dy): the
 * march lets low solids pass as a "low run" so the eye knows where their
 * tops end, but sight on the floor still stops at the first of them.
 */
export function sightAlong(grid: HeightGrid, ox: number, oy: number, dx: number, dy: number, smokes: readonly SmokeDisc[], out: Sight = { floor: 0, top: 0 }): Sight {
  const r = marchReach(grid, ox, oy, dx, dy, EYE_SIGHT_MAX, LOW_TOP_PASS, SCRATCH);
  const low = r.height > 0;
  out.floor = smokeCut(ox, oy, dx, dy, smokes, low ? r.near : r.hard);
  out.top = smokeCut(ox, oy, dx, dy, smokes, low ? r.far : r.hard);
  return out;
}

/** How far the eye at (ox, oy) sees the floor along the unit direction (dx, dy): solids, then smoke. */
export function sightReach(grid: HeightGrid, ox: number, oy: number, dx: number, dy: number, smokes: readonly SmokeDisc[]): number {
  return sightAlong(grid, ox, oy, dx, dy, smokes, SIGHT_SCRATCH).floor;
}

const SCRATCH: Reach = { hard: 0, near: 0, far: 0, height: 0 };
const SIGHT_SCRATCH: Sight = { floor: 0, top: 0 };

/** True when the eye at (ex, ey) sees the floor point (x, y). */
export function canSeePoint(grid: HeightGrid, ex: number, ey: number, x: number, y: number, smokes: readonly SmokeDisc[]): boolean {
  const dx = x - ex;
  const dy = y - ey;
  const d = Math.hypot(dx, dy);
  if (d < 1e-6) return true;
  return d <= sightReach(grid, ex, ey, dx / d, dy / d, smokes) + SIGHT_EPS;
}

/** World angle of texel `i` of a row with `angles` texels (texel centres; matches occReach() in lighting.ts). */
export function rowAngle(i: number, angles: number): number {
  return ((i + 0.5) / angles) * Math.PI * 2 - Math.PI;
}

/** Fractional texel coordinate of a world angle (inverse of rowAngle, before the half-texel shift). */
export function angleTexel(angle: number, angles: number): number {
  return ((angle / (Math.PI * 2) + 0.5) * angles) - 0.5;
}

/**
 * The eye's row on the CPU: the floor reach per texel angle (tests compare it
 * with canSee and with the GPU row); `tops` (optional) gets the low-top reach.
 */
export function eyeRow(
  grid: HeightGrid,
  ex: number,
  ey: number,
  smokes: readonly SmokeDisc[],
  angles: number,
  out = new Float32Array(angles),
  tops?: Float32Array,
): Float32Array {
  const s: Sight = { floor: 0, top: 0 };
  for (let i = 0; i < angles; i++) {
    const a = rowAngle(i, angles);
    sightAlong(grid, ex, ey, Math.cos(a), Math.sin(a), smokes, s);
    out[i] = s.floor;
    if (tops) tops[i] = s.top;
  }
  return out;
}

/** Read a row the way the shader does: linear between the two nearest texels, wrapping round at ±π (REPEAT). */
export function sampleRow(row: Float32Array, angle: number): number {
  const n = row.length;
  const f = angleTexel(angle, n);
  const f0 = Math.floor(f);
  const t = f - f0;
  const i = ((f0 % n) + n) % n;
  const j = (i + 1) % n;
  return row[i]! * (1 - t) + row[j]! * t;
}

/** A light as its occlusion row sees it (FrameView.lights[i]). */
export interface RowLight {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly shadowRow: number;
}

/** A prop as a light's row sees it: an upright cylinder (FrameView.sky.casters, CasterView). */
export interface RowCaster {
  readonly x: number;
  readonly y: number;
  /** Height of its top (m). */
  readonly top: number;
  readonly radius: number;
}

/**
 * Props cut a light's reach as solids do (glsl/occlusion.ts does exactly
 * this per texel): a prop at least as tall as the light (a palm's trunk, a
 * pole) stops the ray where it meets it; a lower one (a barrel, the well)
 * becomes the row's low run when it comes before the one the tiles gave.
 * A light inside a prop's circle ignores it.
 */
export function casterCut(reach: Reach, ox: number, oy: number, dx: number, dy: number, lightZ: number, casters: readonly RowCaster[]): Reach {
  for (const c of casters) {
    const fx = ox - c.x;
    const fy = oy - c.y;
    const k = fx * fx + fy * fy - c.radius * c.radius;
    const b = fx * dx + fy * dy;
    if (k <= 0 || b >= 0) continue;
    const disc = b * b - k;
    if (disc <= 0) continue;
    const sq = Math.sqrt(disc);
    const enter = -b - sq;
    if (enter >= reach.hard) continue;
    if (c.top >= lightZ) {
      reach.hard = enter;
      if (reach.height <= 0 || reach.near >= enter) {
        reach.near = reach.far = enter;
        reach.height = 0;
      } else reach.far = Math.min(reach.far, enter);
    } else if (reach.height <= 0 || enter < reach.near) {
      reach.near = enter;
      reach.far = Math.min(-b + sq, reach.hard);
      reach.height = c.top;
    }
  }
  return reach;
}

/**
 * The whole occlusion texture on the CPU, laid out as the GPU writes it
 * (OCC_ANGLES × OCC_ROWS × RGBA, row 0 first): the reference the `occlusion`
 * shot scenario compares the GPU rows with. `casters` (the frame's props)
 * cut the light rows (casterCut); the eye's row is the sim's line of sight,
 * which props never block.
 */
export function occlusionRows(
  grid: HeightGrid,
  eye: { x: number; y: number } | null,
  smokes: readonly SmokeDisc[],
  lights: readonly RowLight[],
  casters: readonly RowCaster[] = [],
): Float32Array {
  const out = new Float32Array(OCC_ANGLES * OCC_ROWS * 4).fill(OCC_FAR);
  for (let r = 0; r < OCC_ROWS; r++) for (let i = 0; i < OCC_ANGLES; i++) out[(r * OCC_ANGLES + i) * 4 + 3] = 0;
  const reach: Reach = { hard: 0, near: 0, far: 0, height: 0 };
  const sight: Sight = { floor: 0, top: 0 };
  for (let i = 0; i < OCC_ANGLES; i++) {
    const a = rowAngle(i, OCC_ANGLES);
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    if (eye) {
      sightAlong(grid, eye.x, eye.y, dx, dy, smokes, sight);
      out.set([sight.floor, sight.top, sight.floor, 0], i * 4);
    }
    lights.forEach((l, k) => {
      if (l.shadowRow !== k + 1) return;
      marchReach(grid, l.x, l.y, dx, dy, Math.max(l.radius, 0.1), l.z, reach);
      casterCut(reach, l.x, l.y, dx, dy, l.z, casters);
      out.set([reach.hard, reach.near, reach.far, reach.height], ((k + 1) * OCC_ANGLES + i) * 4);
    });
  }
  return out;
}
