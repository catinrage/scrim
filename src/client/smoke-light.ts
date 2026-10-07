/**
 * Light through smoke (smoke-lights round, docs/tracks/smoke-lights.md): a
 * flashlight, a lamp, a muzzle flash or burning debris whose light crosses a
 * smoke cloud is dimmed by the smoke on its way, and lights the smoke itself.
 *
 * The cloud is the veil's volume (client/smoke-veil.ts): across it the sim's
 * density with a soft rim (VEIL.inner … VEIL.outer), less the holes bullets
 * and blasts carved (the veil's soft edge, a tunnel dug from inside shut at
 * its root); up it full to VEIL.full, fading to nothing at VEIL.top. Light
 * crossing ℓ metres of full-density smoke keeps exp(−SMOKE_LIGHT.extinction·ℓ).
 *
 * The GPU does it per light, per angle, in the occlusion pass's smoke rows
 * (render/glsl/smoke-light.ts): for every light whose reach touches a cloud
 * (culled here, `smokeMask`), three RGBA texels per angle hold where the ray
 * first enters and last leaves the clouds it may meet (s0, s1) and how much
 * smoke it has crossed at ten steps between them (`smokeRow`). A reader
 * turns that into the smoke on the 3D path from the light to a point
 * (`rowDepth`): the part of the path in the full layer counts whole, the part
 * in the fading band above it half, what runs above it nothing — so a street
 * lamp over a cloud lights its top and a flashlight inside it dies within a
 * metre or two. Lights that touch no smoke carry no smoke rows and cost
 * nothing.
 *
 * This is the CPU twin of that GLSL (tests/smoke-light.test.ts, the
 * `smoke-lights` scenario compares the rows texel by texel), plus an exact
 * reference (`pathDepth`: the same volume, integrated finely along the 3D
 * path) the row reading is held to. Pure: no allocation per call beyond the
 * caller's buffers.
 */
import type { SmokeView } from "../render/frame";
import { SMOKE_ROW_TEXELS } from "../render/occlusion-layout";
import { smoothstep } from "../core/math";
import { VEIL } from "./smoke-veil";
import { floodSoft } from "./smoke-flood";

export const SMOKE_LIGHT = {
  /**
   * Extinction of light crossing the cloud's smoke at full density (per metre). Well under the view's
   * VEIL.extinction (7): smoke scatters most of the light it stops forward, on along the beam
   * (7 × (1 − albedo 0.9 × forward share 0.7) ≈ 2.6).
   */
  extinction: 2.5,
  /** Steps of the stored optical depth between where a ray enters and leaves the smoke (rowStep). */
  samples: 10,
  /** The steps lie at (k / samples)^spread of the way: short where the light enters the smoke, longer deep in it. */
  spread: 1.5,
  /** Midpoint sub-steps per step (the row pass's integration). */
  substeps: 2,
  /** The smoke's share of the light it scatters toward the camera (its albedo × the side-scatter phase). */
  glow: 0.7,
  /**
   * The smoke's own glow also takes the light scattered on inside it, many times over (it spreads the
   * glow deeper into the cloud, with a soft tail, where the unscattered beam has died): this share of
   * the light, dimming `diffuseReach` times slower than the beam.
   */
  diffuse: 0.45,
  diffuseReach: 4,
  /**
   * The most light the smoke shows (HDR), approached softly (glowKnee): a cloud by a lamp or a flash
   * glows, but does not flatten into a white plateau with a hard edge where the light falls off.
   */
  glowMax: 1.6,
  /** The fading band above VEIL.full counts this much of its smoke (the smoothstep's mean). */
  fade: 0.5,
} as const;

/** A light as the smoke rows see it (FrameView.lights: LightView). */
export interface SmokeLitLight {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  /** The cone's unit axis's x and y (their length the cosine of its pitch: core/light-cone.ts). */
  readonly coneX: number;
  readonly coneY: number;
  /** Cosine of the cone's outer half-angle (<= −1: an omni light). */
  readonly coneOuter: number;
}

/**
 * How far either side of its aim a cone reaches across the floor plan (rad): its edge's half-angle (cosine `cosOuter`)
 * widened by the pitch of its axis (whose x and y are given): asin(sin a / cos p) — or all round (π) once the cone
 * takes in the floor straight below it. A cull's bound (render/glsl/smoke-light.ts coneSpan is the same).
 */
function coneSpan(x: number, y: number, cosOuter: number): number {
  const lc = Math.sqrt(x * x + y * y);
  const sa = Math.sqrt(Math.max(1 - cosOuter * cosOuter, 0));
  return cosOuter * lc > Math.sqrt(Math.max(1 - lc * lc, 0)) * sa ? Math.asin(Math.min(sa / Math.max(lc, 1e-4), 1)) : Math.PI;
}

/**
 * Which of `smokes` (bit k: smokes[k]) light `l` can reach: its reach touches the cloud's disc and,
 * for a cone, the disc reaches into the cone's span across the floor plan (coneSpan). 0: the light touches
 * no smoke, and carries no smoke rows.
 */
export function smokeMask(l: SmokeLitLight, smokes: readonly SmokeView[]): number {
  let mask = 0;
  const cone = l.coneOuter > -1 ? coneSpan(l.coneX, l.coneY, l.coneOuter) : Math.PI;
  const level = Math.hypot(l.coneX, l.coneY) || 1;
  for (let k = 0; k < smokes.length && k < 31; k++) {
    const c = smokes[k]!;
    // (Darkness takes no light: a light's row is cut at it instead, glsl/occlusion.ts — no smoke rows, no glow.)
    if (c.density <= 0 || c.radius <= 0 || c.swallows) continue;
    const R = c.radius * VEIL.outer;
    const dx = c.x - l.x;
    const dy = c.y - l.y;
    const dist = Math.hypot(dx, dy);
    if (dist >= l.radius + R) continue;
    if (cone < Math.PI && dist > R) {
      const off = Math.acos(Math.min(1, Math.max(-1, (dx * l.coneX + dy * l.coneY) / (dist * level))));
      if (off - Math.asin(Math.min(1, R / dist)) > cone) continue;
    }
    mask |= 1 << k;
  }
  return mask;
}

/** How open cloud `c`'s holes leave it at (x, y): the veil's GLSL veilHoles (soft rim, a tunnel dug from inside shut at its root). */
export function holesOpen(c: Readonly<SmokeView>, x: number, y: number): number {
  let open = 0;
  for (const k of c.carves ?? []) {
    if (k.radius <= 0) continue;
    const wx = k.bx - k.ax;
    const wy = k.by - k.ay;
    const l2 = wx * wx + wy * wy;
    const t = Math.min(1, Math.max(0, ((x - k.ax) * wx + (y - k.ay) * wy) / Math.max(l2, 1e-10)));
    const d = Math.hypot(x - k.ax - wx * t, y - k.ay - wy * t);
    let o = Math.min(1, Math.max(0, (k.radius - d) / VEIL.carveEdge + 0.5));
    const l = Math.sqrt(l2);
    if (l >= 1e-3 && Math.hypot(k.ax - c.x, k.ay - c.y) < c.radius - 0.3) {
      o *= smoothstep(VEIL.root.in, VEIL.root.out, ((x - k.ax) * wx + (y - k.ay) * wy) / Math.max(l, 1e-3));
    }
    open = Math.max(open, o);
  }
  return open;
}

/** The smoke's density across the clouds in `mask` at (x, y): each cloud's profile × density, less its holes (0..~1 per cloud). */
export function rowDensity(smokes: readonly SmokeView[], mask: number, x: number, y: number): number {
  let d = 0;
  for (let k = 0; k < smokes.length; k++) {
    if ((mask & (1 << k)) === 0) continue;
    const c = smokes[k]!;
    const r = Math.hypot(x - c.x, y - c.y) / c.radius;
    if (r >= VEIL.outer) continue;
    // Only where the cloud floods (client/smoke-flood.ts: never past a wall).
    const rho = c.density * (1 - smoothstep(VEIL.inner, VEIL.outer, r)) * floodSoft(c.flood, x, y);
    if (rho > 0) d += rho * (1 - holesOpen(c, x, y));
  }
  return d;
}

/** Floats per angle of a smoke row (render/occlusion-layout.ts SMOKE_ROW_TEXELS texels): s0, s1, then τ1 … τ10. */
export const ROW_FLOATS = SMOKE_ROW_TEXELS * 4;

/**
 * Where step k (0..samples) of a smoke row lies, as a share of s0..s1: (k / samples)^spread, so the
 * steps are short where the light enters the smoke (the rim a beam lights up, the ball round a lamp
 * inside a cloud) and longer deep in it, where little light is left to get wrong.
 */
export const rowStep = (k: number): number => (k / SMOKE_LIGHT.samples) ** SMOKE_LIGHT.spread;

/**
 * One angle of light `l`'s smoke row, as the GPU writes it (glsl/smoke-light.ts smokeRowTexel): along
 * the unit direction (dx, dy) from the light, within its reach, where the ray first enters and last
 * leaves the discs of the clouds in `mask` (s0, s1, m), and the smoke crossed from s0 to each of the
 * steps up to s1 (m of full density; rowStep, the midpoint rule with SMOKE_LIGHT.substeps per step).
 * All zero when the ray meets none of them.
 */
export function smokeRow(l: SmokeLitLight, smokes: readonly SmokeView[], mask: number, dx: number, dy: number, out: Float32Array | number[] = new Float32Array(ROW_FLOATS)): Float32Array | number[] {
  let s0 = Infinity;
  let s1 = -Infinity;
  for (let k = 0; k < smokes.length; k++) {
    if ((mask & (1 << k)) === 0) continue;
    const c = smokes[k]!;
    const R = c.radius * VEIL.outer;
    const fx = l.x - c.x;
    const fy = l.y - c.y;
    const b = fx * dx + fy * dy;
    const disc = b * b - (fx * fx + fy * fy - R * R);
    if (disc <= 0) continue;
    const sq = Math.sqrt(disc);
    const a = Math.max(-b - sq, 0);
    const e = Math.min(-b + sq, l.radius);
    if (e <= a) continue;
    s0 = Math.min(s0, a);
    s1 = Math.max(s1, e);
  }
  for (let i = 0; i < ROW_FLOATS; i++) out[i] = 0;
  if (!(s1 > s0)) return out;
  const sub = SMOKE_LIGHT.substeps;
  const len = s1 - s0;
  let acc = 0;
  out[0] = s0;
  out[1] = s1;
  for (let k = 0; k < SMOKE_LIGHT.samples; k++) {
    const from = s0 + len * rowStep(k);
    const h = (len * (rowStep(k + 1) - rowStep(k))) / sub;
    for (let j = 0; j < sub; j++) {
      const s = from + (j + 0.5) * h;
      acc += rowDensity(smokes, mask, l.x + dx * s, l.y + dy * s) * h;
    }
    out[2 + k] = acc;
  }
  return out;
}

/** The smoke a row says the level ray has crossed by `s` m from the light (m of full density): linear between its steps. */
export function rowTau(row: ArrayLike<number>, s: number): number {
  const s0 = row[0]!;
  const s1 = row[1]!;
  if (!(s1 > s0 + 1e-4) || s <= s0) return 0;
  if (s >= s1) return row[ROW_FLOATS - 1]!;
  const n = SMOKE_LIGHT.samples;
  const f = (s - s0) / (s1 - s0);
  const k = Math.min(n - 1, Math.floor(f ** (1 / SMOKE_LIGHT.spread) * n));
  const a = k === 0 ? 0 : row[1 + k]!;
  const b = row[2 + k]!;
  const p0 = rowStep(k);
  return a + ((b - a) * (f - p0)) / (rowStep(k + 1) - p0);
}

/** Where along a segment from height h0 rising dz (t 0..1) it runs between heights lo and hi: [t0, t1] (empty: t0 >= t1). */
function band(h0: number, dz: number, lo: number, hi: number, out: { t0: number; t1: number }): void {
  if (Math.abs(dz) < 1e-4) {
    out.t0 = 0;
    out.t1 = h0 >= lo && h0 < hi ? 1 : 0;
    return;
  }
  const a = Math.min(1, Math.max(0, (lo - h0) / dz));
  const b = Math.min(1, Math.max(0, (hi - h0) / dz));
  out.t0 = Math.min(a, b);
  out.t1 = Math.max(a, b);
}

const FULL = { t0: 0, t1: 0 };
const FADE = { t0: 0, t1: 0 };

/**
 * The smoke on the 3D path from a light `hl` up to a point `d` m away along the row, `pz` up, over clouds
 * standing on `ground` (m of full density), read from the row: the stretch below ground + VEIL.full whole,
 * the fading band above it SMOKE_LIGHT.fade of it, nothing above VEIL.top; the level integral scaled by
 * the path's slope. The GLSL reader (glsl/smoke-light.ts smokeDepth) does exactly this.
 */
export function rowDepth(row: ArrayLike<number>, d: number, hl: number, pz: number, ground: number): number {
  if (d < 1e-3) return 0;
  const dz = pz - hl;
  band(hl, dz, -1e3, ground + VEIL.full, FULL);
  band(hl, dz, ground + VEIL.full, ground + VEIL.top, FADE);
  const full = FULL.t1 > FULL.t0 ? rowTau(row, FULL.t1 * d) - rowTau(row, FULL.t0 * d) : 0;
  const fade = FADE.t1 > FADE.t0 ? rowTau(row, FADE.t1 * d) - rowTau(row, FADE.t0 * d) : 0;
  return (full + SMOKE_LIGHT.fade * fade) * Math.sqrt(1 + (dz * dz) / (d * d));
}

/** The smoke's light `l` (HDR) with its knee (SMOKE_LIGHT.glowMax): itself when faint, glowMax / √2 at glowMax, never above it. */
export const glowKnee = (l: number): number => l / Math.sqrt(1 + (l / SMOKE_LIGHT.glowMax) ** 2);

/** Light kept after crossing `depth` m of full-density smoke (what reaches a surface: the floor, a wall, a body). */
export const transmit = (depth: number): number => Math.exp(-SMOKE_LIGHT.extinction * depth);

/**
 * The light that lights the smoke itself `depth` m of full-density smoke in: the beam that got there
 * unscattered, and the light scattered on and on inside the cloud (SMOKE_LIGHT.diffuse), which fades far
 * slower — the cloud glows deeper in and softly, not with a hard edge where the beam dies.
 */
export function glowTransmit(depth: number): number {
  const beam = transmit(depth);
  return beam + SMOKE_LIGHT.diffuse * (Math.exp((-SMOKE_LIGHT.extinction / SMOKE_LIGHT.diffuseReach) * depth) - beam);
}

const ROW = new Float32Array(ROW_FLOATS);

/**
 * How much of light `l`'s light reaches (x, y, z) through the clouds in `mask` (standing on `ground`),
 * as the GPU reads it: that angle's smoke row, then rowDepth. 1 in the clear.
 */
export function rowTransmit(l: SmokeLitLight, smokes: readonly SmokeView[], mask: number, ground: number, x: number, y: number, z: number): number {
  if (mask === 0) return 1;
  const d = Math.hypot(x - l.x, y - l.y);
  if (d < 1e-3) return 1;
  smokeRow(l, smokes, mask, (x - l.x) / d, (y - l.y) / d, ROW);
  return transmit(rowDepth(ROW, d, l.z, z, ground));
}

/** The vertical profile the rows model: full to VEIL.full over the ground, SMOKE_LIGHT.fade of it to VEIL.top, none above. */
function layer(z: number, ground: number): number {
  const zr = z - ground;
  return zr < VEIL.full ? 1 : zr < VEIL.top ? SMOKE_LIGHT.fade : 0;
}

/**
 * The exact reference: the smoke on the straight 3D path from the light to (x, y, z) through the clouds in
 * `mask` (m of full density), integrated in `steps` midpoints with the rows' vertical profile. The row
 * reading (rowTransmit) is held to it.
 */
export function pathDepth(l: SmokeLitLight, smokes: readonly SmokeView[], mask: number, ground: number, x: number, y: number, z: number, steps = 2000): number {
  const dx = x - l.x;
  const dy = y - l.y;
  const dz = z - l.z;
  const len = Math.hypot(dx, dy, dz);
  let acc = 0;
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) / steps;
    acc += rowDensity(smokes, mask, l.x + dx * t, l.y + dy * t) * layer(l.z + dz * t, ground);
  }
  return (acc * len) / steps;
}

/** A light in the frame, as the FrameBuilder marks it: the clouds it touches (bits of FrameView.smokes) and the ground they stand on. */
export interface SmokeMarked {
  smokeMask?: number;
  smokeGround?: number;
}

/** The ground under a point (GameMap.groundAt: a cloud on a crate top stands 0.95 m up). */
export interface SmokeGround {
  groundAt(x: number, y: number): number;
}

/**
 * Mark every light that touches smoke (smokeMask, smokeGround: the highest ground its clouds stand on)
 * and return how many do.
 */
export function markSmokeLights(lights: readonly (SmokeLitLight & SmokeMarked)[], smokes: readonly SmokeView[], map: SmokeGround): number {
  let lit = 0;
  for (const l of lights) {
    const mask = smokes.length > 0 ? smokeMask(l, smokes) : 0;
    l.smokeMask = mask;
    let ground = 0;
    if (mask !== 0) {
      lit++;
      ground = -Infinity;
      for (let k = 0; k < smokes.length; k++) if (mask & (1 << k)) ground = Math.max(ground, map.groundAt(smokes[k]!.x, smokes[k]!.y));
    }
    l.smokeGround = ground;
  }
  return lit;
}
