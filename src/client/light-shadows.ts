/**
 * Bodies' shadows from a light close by (light and shadow; render/glsl/entity-light-shadow.ts draws them): what a
 * system that puts a strong, low light in the world asks for every frame — a column of sunlight where it lands, a
 * spirit's orb. A light's own occlusion row carries the shadows of the walls and the props; a body is no part of it,
 * so each body the local eye sees within the light's reach gets a shadow of its own: its capsules (the sun shadow's:
 * client/rig/pack.ts, from the pose the soldiers' system published) thrown away from the light onto the floor.
 *
 * Nothing here knows what the light is. Cosmetic: a body nobody sees throws none (it would give it away).
 */
import type { CameraView } from "../render/frame";
import { LIGHT_SHADOW_THROW, LIGHT_SHADOW_WIDE } from "../render/glsl/entity-light-shadow";
import type { DrawLists } from "./frame-builder";
import { livePose } from "./rig/anchors";
import { ORDER } from "./rig/draw";
import { packShadow, QuadCover } from "./rig/pack";
import type { KnownSoldier } from "../sim/known";

/** A light that throws the bodies' shadows. */
export interface ShadowLight {
  readonly x: number;
  readonly y: number;
  /** Its height over the floor (m), how far it reaches (m), its brightness (luma, HDR) and its fall-off with distance². */
  readonly z: number;
  readonly reach: number;
  readonly luma: number;
  readonly falloff: number;
  /** How dark the shadows are at most (0..1), and their penumbra a metre of throw (m). */
  readonly dark: number;
  readonly penumbra: number;
  /** Nearer the light than this (m, across the floor) a body throws none: it stands in it (INSIDE when absent). */
  readonly inner?: number;
}

/** The most bodies that throw a shadow from one light in a frame (the nearest to it). */
export const MAX_LIGHT_SHADOWS = 12;
/** Nearer the light than this (m, across the floor) a body throws none: it stands in it. */
const INSIDE = 0.12;
/** Room round the shadow in its quad (m): its penumbra. */
const PAD = 0.25;

const quad = new QuadCover();
const P0 = [0, 0, 0, 0];
const P1 = [0, 0, 0, 0];
const P2 = [0, 0, 0, 0];

/** Where a capsule's end (x, y, `z` up, `r` wide) lands on the floor, thrown from `l`: the shader's `thrown`. */
export function thrownEnd(l: Pick<ShadowLight, "x" | "y" | "z">, x: number, y: number, z: number, r: number, out: { x: number; y: number; r: number }): { x: number; y: number; r: number } {
  const s = z >= l.z ? LIGHT_SHADOW_THROW : Math.min(l.z / Math.max(l.z - z, 1e-3), LIGHT_SHADOW_THROW);
  out.x = l.x + (x - l.x) * s;
  out.y = l.y + (y - l.y) * s;
  out.r = Math.min(r * s, LIGHT_SHADOW_WIDE);
  return out;
}

/**
 * Light-shadow draws for one frame, their capsules' buffers kept and reused (an entity draw holds its buffer until
 * the frame is drawn): `begin()` once a frame, then `cast()` for each light.
 */
export class LightShadows {
  private readonly bufs: Float32Array[] = [];
  private used = 0;
  private readonly near: { s: KnownSoldier; d: number }[] = [];
  private readonly end = { x: 0, y: 0, r: 0 };

  begin(): void {
    this.used = 0;
  }

  /**
   * The shadows light `l` throws from the living soldiers `seen` says the local eye makes out: into `out`, under the
   * bodies. How many.
   */
  cast(out: DrawLists, cam: CameraView, soldiers: readonly KnownSoldier[], l: ShadowLight, seen: (s: KnownSoldier) => boolean): number {
    if (!(l.dark > 0) || !(l.luma > 0) || !(l.z > 0.05)) return 0;
    const near = this.near;
    near.length = 0;
    for (const s of soldiers) {
      if (!s.alive || s.hidden) continue;
      const d = Math.hypot(s.x - l.x, s.y - l.y);
      if (d < (l.inner ?? INSIDE) || d > l.reach || !seen(s)) continue;
      near.push({ s, d });
    }
    if (near.length > MAX_LIGHT_SHADOWS) {
      near.sort((a, b) => a.d - b.d);
      near.length = MAX_LIGHT_SHADOWS;
    }
    let n = 0;
    for (const { s } of near) {
      const pose = livePose(s.id);
      if (!pose) continue;
      const buf = (this.bufs[this.used] ??= new Float32Array(64));
      const count = packShadow(pose, buf);
      // The quad: along the throw, from the feet to the furthest any capsule lands — no further than the light reaches.
      const rot = Math.atan2(s.y - l.y, s.x - l.x);
      quad.begin(rot, cam.x, cam.y, cam.height).point(s.x, s.y, 0, 0.45);
      for (let i = 0; i < count * 2; i++) {
        const k = i * 4;
        const e = thrownEnd(l, buf[k]!, buf[k + 1]!, buf[k + 2]!, buf[(i >> 1) * 8 + 3]!, this.end);
        const dx = e.x - l.x;
        const dy = e.y - l.y;
        const far = Math.hypot(dx, dy);
        const c = far > l.reach ? l.reach / far : 1;
        quad.point(l.x + dx * c, l.y + dy * c, 0, e.r + PAD);
      }
      quad.end();
      P0[0] = l.x;
      P0[1] = l.y;
      P0[2] = l.z;
      P0[3] = l.reach;
      P1[0] = count;
      P1[1] = 1;
      P1[2] = l.luma;
      P1[3] = l.falloff;
      P2[0] = s.x;
      P2[1] = s.y;
      P2[2] = l.penumbra;
      P2[3] = l.dark;
      out.entities.add("light-shadow", quad.cx, quad.cy, 0, quad.rot, quad.hw, quad.hh, ORDER.shadow + 0.2, P0, P1, P2, undefined, buf);
      this.used++;
      n++;
    }
    return n;
  }
}
