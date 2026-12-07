/**
 * Native WebGL2 drawing helpers for custom 3D VFX beams/ribbons and ground decals/runes (Track 3).
 * Feeds Scrim's existing particle pools (`GLOW_KIND.Beam`, `LIT_KIND.Beam`, `GLOW_KIND.Ring`,
 * `GLOW_KIND.Front`, `GLOW_KIND.Star`, `LIT_KIND.Shade`, `LIT_KIND.Wire`), dynamic line/point lights,
 * and permanent floor `DecalStamp`s.
 */
import type { RGB } from "../core/math";
import type { VfxDecalStyle } from "../packages/vfx";
import { DECAL_KIND } from "../render/decal-layout";
import type { DecalStamp } from "../render/frame";
import type { LightList } from "./frame-builder";
import { GLOW_KIND, LIT_KIND } from "./particles";
import type { ClientContext } from "./system";
import { PRIORITY } from "./systems/effects-core";
import { lerpRgb, scaleRgb } from "./vfx-recipes";

const MAX_BEAM_SEGMENTS = 24;

export interface BeamDrawSpec {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly tx: number;
  readonly ty: number;
  readonly tz: number;
  readonly width: number;
  readonly color: RGB;
  readonly colorEnd: RGB;
  readonly glow: number;
  readonly jitter: number;
  readonly seed: number;
}

export interface DecalDrawSpec {
  readonly x: number;
  readonly y: number;
  readonly style: VfxDecalStyle;
  readonly radius: number;
  readonly color: RGB;
  readonly angle: number;
  readonly seed: number;
}

/** Build a permanent floor `DecalStamp` for scorch/crack/splat styles (null for rune/ring). */
export function decalStampOf(
  x: number,
  y: number,
  z: number,
  style: VfxDecalStyle,
  radius: number,
  color: RGB,
  angle: number,
  seed: number,
): DecalStamp | null {
  if (style === "scorch") {
    return { x, y, z, radius, rot: angle, kind: DECAL_KIND.Scorch, color, alpha: 0.85, seed };
  }
  if (style === "crack") {
    return { x, y, z, radius, rot: angle, kind: DECAL_KIND.Crater, color, alpha: 0.9, seed, p: [radius * 0.55] };
  }
  if (style === "splat") {
    return { x, y, z, radius, rot: angle, kind: DECAL_KIND.Blood, color, alpha: 0.88, seed };
  }
  return null;
}

/**
 * Draw a segmented 3D beam/tether with optional lightning jitter, color gradient, bloom glow,
 * emissive core, fog-of-war visibility check per segment, and optional line light.
 */
export function drawBeamRibbon(
  ctx: ClientContext,
  lights: LightList,
  b: BeamDrawSpec,
  fade: number,
  time: number,
  day: number,
): number {
  const dx = b.tx - b.x;
  const dy = b.ty - b.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-3 || fade <= 0) return 0;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;
  const pieceLen = b.jitter > 0.01 ? 0.75 : 2.0;
  const n = Math.min(MAX_BEAM_SEGMENTS, Math.max(1, Math.ceil(len / pieceLen)));
  const dayBoost = 1 + 0.45 * day;
  const jitterStep = Math.floor(time * 24);
  const offsetAt = (idx: number): number => {
    if (idx <= 0 || idx >= n || b.jitter <= 0.001) return 0;
    const phase = idx * 17.31 + jitterStep * 11.7 + b.seed * 53.1;
    return Math.sin(phase) * Math.cos(phase * 0.47 + idx) * b.jitter;
  };
  let drawn = 0;
  let prevX = b.x;
  let prevY = b.y;
  let prevZ = b.z;
  for (let j = 1; j <= n; j++) {
    const t1 = j / n;
    const mid = (j - 0.5) / n;
    const off = offsetAt(j);
    const nx = b.x + dx * t1 + px * off;
    const ny = b.y + dy * t1 + py * off;
    const nz = b.z + (b.tz - b.z) * t1;
    const sx = nx - prevX;
    const sy = ny - prevY;
    const segLen = Math.hypot(sx, sy);
    if (segLen > 1e-4) {
      const mx = (prevX + nx) * 0.5;
      const my = (prevY + ny) * 0.5;
      const mz = (prevZ + nz) * 0.5;
      if (!ctx.visibility.enabled || ctx.visibility.canSee(mx, my, mz)) {
        const segUx = sx / segLen;
        const segUy = sy / segLen;
        const col = lerpRgb(b.color, b.colorEnd, mid);
        const coreCol: RGB = [
          (col[0] * 0.55 + 0.45) * 1.4,
          (col[1] * 0.55 + 0.45) * 1.4,
          (col[2] * 0.55 + 0.45) * 1.4,
        ];
        const seed = (b.seed + j * 0.618) % 1;
        if (b.glow > 0.01) {
          ctx.glow.emit({
            x: nx,
            y: ny,
            z: mz,
            size: b.width * (1.8 + b.glow * 1.3),
            color: scaleRgb(col, (0.9 + b.glow * 0.55) * dayBoost),
            alpha: fade,
            kind: GLOW_KIND.Beam,
            dirX: segUx,
            dirY: segUy,
            stretch: segLen,
            seed,
          });
        }
        ctx.lit.emit({
          x: nx,
          y: ny,
          z: mz,
          size: b.width,
          color: coreCol,
          alpha: Math.min(1, fade * 1.1),
          kind: LIT_KIND.Beam,
          dirX: segUx,
          dirY: segUy,
          stretch: segLen,
          seed,
        });
        drawn++;
      }
    }
    prevX = nx;
    prevY = ny;
    prevZ = nz;
  }
  if (drawn > 0 && b.glow > 0.1) {
    const midCol = lerpRgb(b.color, b.colorEnd, 0.5);
    const hx = dx * 0.5;
    const hy = dy * 0.5;
    const hz = (b.tz - b.z) * 0.5;
    lights.add({
      x: b.x + hx,
      y: b.y + hy,
      z: b.z + hz,
      line: { x: hx, y: hy, z: hz },
      color: scaleRgb(midCol, b.glow * 0.65 * fade),
      radius: Math.max(2.5, Math.min(9, b.width * 18 + b.glow * 2.4)),
      shadows: false,
      priority: PRIORITY.embers,
    });
  }
  return drawn;
}

/** Draw a ground mark/rune/ring/scorch/crack/splat using native WebGL2 ground-plane particles and optional rune glow light. */
export function drawGroundMark(
  ctx: ClientContext,
  lights: LightList,
  d: DecalDrawSpec,
  fade: number,
  time: number,
  day: number,
): void {
  if (fade <= 0) return;
  const ground = ctx.sim.map.groundAt(d.x, d.y);
  const z = ground + 0.04;
  const dayBoost = 1 + 0.5 * day;
  if (d.style === "ring") {
    const glowCol = scaleRgb(d.color, 1.35 * dayBoost);
    ctx.glow.emit({ x: d.x, y: d.y, z, size: d.radius, color: glowCol, alpha: 0.9 * fade, kind: GLOW_KIND.Ring, seed: d.seed });
    ctx.glow.emit({ x: d.x, y: d.y, z: z + 0.01, size: d.radius, color: glowCol, alpha: 0.55 * fade, kind: GLOW_KIND.Front, stretch: Math.max(0.03, d.radius * 0.045), seed: d.seed });
    ctx.lit.emit({ x: d.x, y: d.y, z: ground + 0.02, size: d.radius * 0.92, color: scaleRgb(d.color, 0.35), alpha: 0.22 * fade, kind: LIT_KIND.Shade, seed: d.seed });
    return;
  }
  if (d.style === "rune") {
    const pulse = 0.85 + 0.15 * Math.sin(time * 3.2 + d.seed * 6.2832);
    const glowCol = scaleRgb(d.color, 1.45 * pulse * dayBoost);
    ctx.glow.emit({ x: d.x, y: d.y, z, size: d.radius, color: glowCol, alpha: 0.92 * fade, kind: GLOW_KIND.Ring, seed: d.seed });
    ctx.lit.emit({ x: d.x, y: d.y, z: ground + 0.02, size: d.radius * 0.85, color: scaleRgb(d.color, 0.32), alpha: 0.28 * fade, kind: LIT_KIND.Shade, seed: d.seed });
    const r = d.radius * 0.78;
    const strokeW = Math.max(0.02, d.radius * 0.035);
    for (let tri = 0; tri < 2; tri++) {
      const base = d.angle + tri * (Math.PI / 3);
      for (let e = 0; e < 3; e++) {
        const a0 = base + (e * Math.PI * 2) / 3;
        const a1 = base + ((e + 1) * Math.PI * 2) / 3;
        const x0 = d.x + Math.cos(a0) * r;
        const y0 = d.y + Math.sin(a0) * r;
        const x1 = d.x + Math.cos(a1) * r;
        const y1 = d.y + Math.sin(a1) * r;
        const sx = x1 - x0;
        const sy = y1 - y0;
        const len = Math.hypot(sx, sy);
        if (len < 1e-3) continue;
        const seed = (d.seed + e * 0.21) % 1;
        ctx.glow.emit({ x: x1, y: y1, z: z + 0.01, size: strokeW * 2.2, color: glowCol, alpha: 0.85 * fade, kind: GLOW_KIND.Beam, dirX: sx / len, dirY: sy / len, stretch: len, seed });
        ctx.lit.emit({ x: x1, y: y1, z: z + 0.01, size: strokeW, color: scaleRgb(d.color, 1.3), alpha: 0.75 * fade, kind: LIT_KIND.Beam, dirX: sx / len, dirY: sy / len, stretch: len, seed });
      }
    }
    ctx.glow.emit({ x: d.x, y: d.y, z: z + 0.02, size: d.radius * 0.3, color: scaleRgb(d.color, 1.8 * pulse), alpha: 0.85 * fade, kind: GLOW_KIND.Star, seed: d.seed });
    lights.add({ x: d.x, y: d.y, z: ground + 0.45, color: scaleRgb(d.color, 0.75 * pulse * fade), radius: Math.max(1.5, d.radius * 1.8), shadows: false, priority: PRIORITY.embers });
    return;
  }
  if (d.style === "scorch") {
    ctx.lit.emit({ x: d.x, y: d.y, z: ground + 0.02, size: d.radius, color: scaleRgb(d.color, 0.35), alpha: 0.72 * fade, kind: LIT_KIND.Shade, seed: d.seed });
    ctx.glow.emit({ x: d.x, y: d.y, z, size: d.radius * 0.88, color: scaleRgb(d.color, 0.45), alpha: 0.35 * fade, kind: GLOW_KIND.Ring, seed: d.seed });
    return;
  }
  if (d.style === "crack") {
    ctx.lit.emit({ x: d.x, y: d.y, z: ground + 0.02, size: d.radius * 0.8, color: scaleRgb(d.color, 0.45), alpha: 0.6 * fade, kind: LIT_KIND.Shade, seed: d.seed });
    const rays = 5;
    const strokeW = Math.max(0.018, d.radius * 0.03);
    for (let i = 0; i < rays; i++) {
      const a = d.angle + (i * Math.PI * 2) / rays + Math.sin(d.seed * 41 + i * 7) * 0.28;
      const len = d.radius * (0.65 + 0.35 * ((i * 0.37 + d.seed) % 1));
      const ux = Math.cos(a);
      const uy = Math.sin(a);
      ctx.lit.emit({ x: d.x + ux * len, y: d.y + uy * len, z: ground + 0.03, size: strokeW, color: scaleRgb(d.color, 0.35), alpha: 0.85 * fade, kind: LIT_KIND.Wire, dirX: ux, dirY: uy, stretch: len, seed: (d.seed + i * 0.19) % 1 });
    }
    return;
  }
  ctx.lit.emit({ x: d.x, y: d.y, z: ground + 0.02, size: d.radius * 0.85, color: d.color, alpha: 0.78 * fade, kind: LIT_KIND.Shade, seed: d.seed });
  for (let i = 0; i < 4; i++) {
    const a = d.angle + i * 1.57 + Math.sin(d.seed * 29 + i * 5) * 0.45;
    const dist = d.radius * (0.55 + 0.35 * ((d.seed * 7 + i * 0.29) % 1));
    ctx.lit.emit({
      x: d.x + Math.cos(a) * dist,
      y: d.y + Math.sin(a) * dist,
      z: ground + 0.02,
      size: d.radius * 0.26,
      color: d.color,
      alpha: 0.65 * fade,
      kind: LIT_KIND.Shade,
      seed: (d.seed + i * 0.31) % 1,
    });
  }
}
