/**
 * A flag's cloth as drawn (the `flag-cloth` look: render/glsl/entity-flag.ts): where it hangs — its top corner at the
 * pole —, the way it flies, how far it leans toward flat, its waves; the quad that covers it as the camera sees it
 * (higher points projected further from the view's centre), and the draw. It writes its depth, as a model does: what
 * lies under it is covered, what stands over it covers it.
 */
import type { CameraView, EntityDraw } from "../../render/frame";
import type { DrawLists } from "../frame-builder";
import type { FlagLook } from "../looks/ctf/looks";
import { QuadCover } from "../rig/pack";

type Rgb = readonly [number, number, number];

/** A cloth where it is this frame. */
export interface Cloth {
  /** Its top corner at the pole (m, world). */
  x: number;
  y: number;
  z: number;
  /** The way it flies from the pole (rad); its size (m). */
  heading: number;
  length: number;
  height: number;
  /** How far it leans from hanging (0) toward flat (π/2), to the left of its heading (negative: the right). */
  lean: number;
  /** Its waves: their phase (rad), their height at the free end (m), how many the fly holds. */
  phase: number;
  amplitude: number;
  waves: number;
  /** Where the fog of war judges it (its stand, its carrier, where it lies). */
  baseX: number;
  baseY: number;
}

export const cloth = (): Cloth => ({ x: 0, y: 0, z: 0, heading: 0, length: 1, height: 0.6, lean: 0, phase: 0, amplitude: 0, waves: 1, baseX: 0, baseY: 0 });

/** The cloth's four corners on its plane (x, y, z each, into `out`): top at the pole, top at the fly, bottom at the fly, bottom at the pole. */
export function clothCorners(c: Readonly<Cloth>, out: number[] = []): number[] {
  const fx = Math.cos(c.heading);
  const fy = Math.sin(c.heading);
  const s = Math.sin(c.lean) * c.height;
  // Down its height: to the left of its heading as it leans, and down as it hangs.
  const dx = -fy * s;
  const dy = fx * s;
  const dz = -Math.cos(c.lean) * c.height;
  const L = c.length;
  out.length = 0;
  out.push(c.x, c.y, c.z, c.x + fx * L, c.y + fy * L, c.z, c.x + fx * L + dx, c.y + fy * L + dy, c.z + dz, c.x + dx, c.y + dy, c.z + dz);
  return out;
}

const quad = new QuadCover();
const corners: number[] = [];
const P0 = [0, 0, 0, 0];
const P1 = [0, 0, 0, 0];
const P2 = [0, 0, 0, 0];
const P3 = [0, 0, 0, 0];
/** Each look's stripe as the shader reads it (uExtra[0]): its colour, its width. */
const stripes = new WeakMap<FlagLook, Float32Array>();

function stripeOf(look: FlagLook): Float32Array {
  let s = stripes.get(look);
  if (!s) {
    s = new Float32Array([look.stripe.color[0], look.stripe.color[1], look.stripe.color[2], look.stripe.width]);
    stripes.set(look, s);
  }
  return s;
}

/** Draw cloth `c` of a flag of `look`, dyed `dye`, at draw order `order`. */
export function drawCloth(out: DrawLists, cam: CameraView, look: FlagLook, c: Readonly<Cloth>, dye: Rgb, order: number): EntityDraw {
  clothCorners(c, corners);
  // (Grown by its waves, either side of its plane.)
  const pad = c.amplitude + 0.05;
  quad.begin(c.heading, cam.x, cam.y, cam.height);
  for (let i = 0; i < 12; i += 3) quad.point(corners[i]!, corners[i + 1]!, corners[i + 2]!, pad);
  quad.end();
  P0[0] = c.x;
  P0[1] = c.y;
  P0[2] = c.z;
  P0[3] = c.heading;
  P1[0] = c.length;
  P1[1] = c.height;
  P1[2] = c.lean;
  P1[3] = c.phase;
  P2[0] = c.amplitude;
  P2[1] = c.waves;
  P2[2] = c.baseX;
  P2[3] = c.baseY;
  P3[0] = dye[0];
  P3[1] = dye[1];
  P3[2] = dye[2];
  P3[3] = look.notch;
  const d = out.entities.add("flag-cloth", quad.cx, quad.cy, 0, quad.rot, quad.hw, quad.hh, order, P0, P1, P2, P3, stripeOf(look));
  d.depth = true;
  return d;
}
