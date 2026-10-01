/**
 * A tent's canvas over its frame (Buildings: the `tent` entity shader, render/glsl/entity-tent.ts; its look:
 * client/looks/buildings/ `CanvasLook`): the quad that covers it as the camera sees it — its eaves and its ridge,
 * higher points projected further from the view's centre — and its parameters; and the lantern under its ridge.
 * Part of the overhead layer, as an awning is: drawn after what moves under it.
 */
import type { CameraView } from "../../render/frame";
import type { DrawLists } from "../frame-builder";
import type { CanvasLook } from "../looks/buildings/types";
import { OVERHEAD, OVERHEAD_ORDER, overheadDraw } from "../overhead";
import { QuadCover } from "../rig/pack";

/** Its draw order where the overhead layer is off (the awnings': over the ground props). */
const ORDER = 62;
/** The frame's poles stand this far inside the building's box (m): the eaves lie on them. */
const INSET = { length: 0.04, width: 0.06 } as const;
/** The lantern under the ridge: its colour (HDR, at full night) and how far it carries (m). */
const LANTERN = { color: [2.3, 1.35, 0.55] as const, radius: 4.4 } as const;

export interface CanvasState {
  /** How much of it is there (1 whole .. 0: seen through). */
  there: number;
  /** How far along the ridge it is drawn over the frame (0..1), how torn it is (0..1). */
  unrolled: number;
  torn: number;
  /** A plan held up: 1 it may stand (green), 2 it may not (red); 0 the cloth itself. */
  plan: number;
  seed: number;
}

const quad = new QuadCover();
const P0 = [0, 0, 0, 0];
const P1 = [0, 0, 0, 0];
const P2 = [0, 0, 0, 0];
const P3 = [0, 0, 0, 0];
/** Each look's mark as the shader reads it (uExtra[0]): its colour, its disc's radius. */
const marks = new WeakMap<CanvasLook, Float32Array>();

function markOf(look: CanvasLook, hw: number): Float32Array {
  let m = marks.get(look);
  if (!m) {
    m = new Float32Array([look.mark[0], look.mark[1], look.mark[2], Math.min(0.56, hw * 0.4)]);
    marks.set(look, m);
  }
  return m;
}

/** Draw the canvas of a building `length` × `width` (its box) at (x, y) facing `angle`. */
export function drawCanvas(out: DrawLists, cam: CameraView, look: CanvasLook, x: number, y: number, angle: number, length: number, width: number, s: Readonly<CanvasState>): void {
  const hl = length / 2 - INSET.length;
  const hw = width / 2 - INSET.width;
  const c = Math.cos(angle);
  const n = Math.sin(angle);
  const el = hl + look.overhang;
  const ew = hw + look.overhang + 0.1;
  quad.begin(angle, cam.x, cam.y, cam.height);
  for (const sx of [-1, 1]) {
    quad.point(x + c * sx * el, y + n * sx * el, look.ridge + 0.1, 0.06);
    for (const sy of [-1, 1]) quad.point(x + c * sx * el - n * sy * ew, y + n * sx * el + c * sy * ew, look.eave, 0.06);
  }
  quad.end();
  P0[0] = x;
  P0[1] = y;
  P0[2] = angle;
  P0[3] = s.there;
  P1[0] = hl;
  P1[1] = hw;
  P1[2] = look.eave;
  P1[3] = look.ridge;
  P2[0] = s.seed;
  P2[1] = s.unrolled;
  P2[2] = s.torn;
  P2[3] = s.plan;
  P3[0] = look.color[0];
  P3[1] = look.color[1];
  P3[2] = look.color[2];
  P3[3] = look.overhang;
  const d = out.entities.add("tent", quad.cx, quad.cy, 0, quad.rot, quad.hw, quad.hh, OVERHEAD.enabled ? OVERHEAD_ORDER.awning : ORDER, P0, P1, P2, P3, markOf(look, hw));
  if (OVERHEAD.enabled) overheadDraw(d, look.ridge + 0.1, out);
}

/** The lantern under the ridge, by night (`dark`: 0 day .. 1 night): a small warm light the cloth glows over. */
export function drawLantern(out: DrawLists, look: CanvasLook, x: number, y: number, dark: number): void {
  if (dark <= 0.05) return;
  out.lights.add({ x, y, z: look.lantern, color: [LANTERN.color[0] * dark, LANTERN.color[1] * dark, LANTERN.color[2] * dark], radius: LANTERN.radius });
}
