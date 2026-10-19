/** Frozen draws, including material, pose and armour, contracted about their original centre into the field. */
import type { CameraView, EntityDraw } from "../../../render/frame";
import type { DrawLists } from "../../frame-builder";
import { QuadCover } from "../../rig/pack";
import { DRAW_SCALE } from "../../rig/space";

export interface Point { x: number; y: number; z: number }
export interface FrozenDraw {
  source: EntityDraw;
  params: Float32Array;
  extra?: Float32Array;
}

export function freezeDraw(e: EntityDraw): FrozenDraw {
  const source = { ...e, params: e.params.slice(), extra: e.extra?.slice() };
  return { source, params: source.params.slice(), extra: source.extra?.slice() };
}

const quad = new QuadCover();
const point: Point = { x: 0, y: 0, z: 0 };

/** Draw one frozen call at `at`, scaled about `from`. Rig joints remain in their own scaled body space. */
export function drawDevoured(out: DrawLists, cam: CameraView, kept: FrozenDraw, from: Point, at: Point, scale: number, alpha: number, turn: number): void {
  const e = kept.source, p = kept.params, ex = kept.extra;
  p.set(e.params);
  if (ex && e.extra) ex.set(e.extra);
  const c = Math.cos(turn), s = Math.sin(turn);
  const warp = (x: number, y: number, z: number): Point => {
    const dx = x - from.x, dy = y - from.y;
    point.x = at.x + (dx * c - dy * s) * scale;
    point.y = at.y + (dx * s + dy * c) * scale;
    point.z = at.z + (z - from.z) * scale;
    return point;
  };
  const model = e.shader.startsWith("model");
  const body = e.shader === "soldier" || e.shader === "soldier-custom";
  const shadow = e.shader === "soldier-shadow" || (e.shader === "grenade" && p[3] === 1);
  if (model) {
    warp(p[0]!, p[1]!, p[2]!);
    p[0] = point.x; p[1] = point.y; p[2] = point.z; p[3]! += turn;
    warp(p[12]!, p[13]!, p[14]!);
    p[12] = point.x; p[13] = point.y; p[14] = point.z;
    p[15] = 0; // A rising afterimage casts no detached contact shadow.
  } else if (body && ex) {
    for (let i = 0; i < 15; i++) {
      const j = i * 4;
      if (i === 3) { // The chest's forward vector is a direction, not a position.
        const x = ex[j]!, y = ex[j + 1]!;
        ex[j] = x * c - y * s; ex[j + 1] = x * s + y * c;
        continue;
      }
      warp(ex[j]! * DRAW_SCALE.xy, ex[j + 1]! * DRAW_SCALE.xy, ex[j + 2]! * DRAW_SCALE.z);
      ex[j] = point.x / (DRAW_SCALE.xy * scale);
      ex[j + 1] = point.y / (DRAW_SCALE.xy * scale);
      ex[j + 2] = point.z / (DRAW_SCALE.z * scale);
    }
    for (const j of [3, 11, 19, 23, 59]) ex[j]! += turn;
    warp(p[0]!, p[1]!, from.z);
    p[0] = point.x; p[1] = point.y;
  } else if (e.shader === "soldier-shadow" && ex) {
    for (let i = 0; i < p[4]!; i++) {
      for (const j of [i * 8, i * 8 + 4]) {
        warp(ex[j]!, ex[j + 1]!, ex[j + 2]!);
        ex[j] = point.x; ex[j + 1] = point.y; ex[j + 2] = point.z;
      }
      ex[i * 8 + 3]! *= scale;
    }
    p[0] = at.x; p[1] = at.y; p[2]! *= scale; p[5]! *= alpha;
  } else if (e.shader === "grenade") {
    p[4]! *= scale; p[5]! *= scale;
    if (shadow) p[6]! *= alpha;
  }
  // Conservative perspective cover for the shrinking body and its projected shadow.
  const r = Math.hypot(e.hw, e.hh) * scale + (shadow ? Math.abs(at.z) * 3 : 0.05);
  warp(e.x, e.y, e.z);
  const x = shadow ? at.x : point.x, y = shadow ? at.y : point.y, z = shadow ? 0 : point.z;
  quad.begin(e.rot + turn, cam.x, cam.y, cam.height).point(x, y, z, r).end();
  const d = out.entities.add(e.shader, quad.cx, quad.cy, 0, quad.rot, quad.hw, quad.hh, e.order, p.subarray(0, 4), p.subarray(4, 8), p.subarray(8, 12), p.subarray(12, 16), ex, e.additive);
  d.depth = e.depth; d.aloft = e.aloft; d.overhead = e.overhead;
  d.visualScale = model || body ? scale : 1;
  d.opacity = model || body ? alpha : 1;
}
