/**
 * Fire drawn as a volume (the fire-look track): what the fire systems hand render/glsl/entity-fire.ts — a burning
 * pool (with its flood: never past a wall), a body on fire, a burning hull or wreck, a blast's fireball — and where
 * its quad goes: at the top of its flames, over the projection of the whole volume (seen from the camera above, its
 * base lies nearer the view's centre than its top, as a wall's foot does, and its lean carries its top downwind).
 *
 * One entity per fire: its fragments march the view ray through the flames, so a fire's cost is the pixels its
 * quad covers (FIRE_STEPS steps each), whatever its size; its flames, smoke crown and their light are its own.
 */
import { FIRE_MODES, FIRE_STEPS } from "../render/glsl/entity-fire";
import type { CameraView } from "../render/frame";
import type { Flood } from "../sim/areas/flood";
import type { EntityList } from "./frame-builder";

/** The volume's modes: how its flames are shaped (render/glsl/entity-fire.ts `fireAt`). */
export const FIRE_MODE = { Pool: FIRE_MODES.pool, Body: FIRE_MODES.body, Box: FIRE_MODES.box, Ball: FIRE_MODES.ball } as const;
export type FireMode = (typeof FIRE_MODE)[keyof typeof FIRE_MODE];

/** Fire is drawn after the soldiers and the grenades (rig/draw.ts ORDER): they stand in it, its flames lick over them. */
export const ORDER_FIRE = 8;
/** How far past the volume's projection its quad reaches (m): the ragged rim, the jitter. */
const MARGIN = 0.15;

export interface FireVolume {
  mode: FireMode;
  /** Its base's centre (m) and the ground there; a seed of its own (0..1). */
  x: number;
  y: number;
  ground: number;
  seed: number;
  /** How tall its flames stand (m): a pool's, a body's over its head, a hull's over its top. */
  height: number;
  /** A pool's radius; a box's half extents (m). */
  a: number;
  b: number;
  /** Brightness (HDR), heat at the root (0..1: a sooty red .. white-hot), soot (0..1: how dark its crown). */
  bright: number;
  heat: number;
  soot: number;
  /** How much of it shows (0..1): a fireball thinning away at its end. */
  fade: number;
  /** How far it leans as it rises (m per m of height: the wind, a body's run). */
  leanX: number;
  leanY: number;
  /** A box's rotation (rad); a ball's age (0..1). */
  turn: number;
  /** Its turbulence's grain (per m): finer for a small fire, coarser for a big one. */
  grain: number;
  /** The mode's own numbers (render/glsl/entity-fire.ts uExtra[5]). */
  m0: number;
  m1: number;
  m2: number;
  /** The volume's top and bottom (m over its ground) and how far it reaches round (x, y) on the floor (m). */
  top: number;
  bottom: number;
  reach: number;
  /** A pool's flood (never past a wall); absent: no cut. */
  flood?: Readonly<Flood> | null;
  /** A wall or a block stands within its reach: its rays end at their faces (each step tests the tile heights). */
  walls: boolean;
  /** Steps down each ray (at most FIRE_STEPS): fewer for a small fire, whose span is short. */
  steps: number;
}

/** A fire volume with its numbers at rest (fill the fields, then draw it). */
export const fireVolume = (mode: FireMode): FireVolume => ({
  mode,
  x: 0,
  y: 0,
  ground: 0,
  seed: 0,
  height: 1,
  a: 1,
  b: 1,
  bright: 2,
  heat: 0.7,
  soot: 0.5,
  fade: 1,
  leanX: 0,
  leanY: 0,
  turn: 0,
  grain: 2.4,
  m0: 0,
  m1: 0,
  m2: 0,
  top: 1,
  bottom: 0,
  reach: 1,
  flood: null,
  walls: true,
  steps: FIRE_STEPS,
});

/** The tile heights (GameMap has them). */
export interface SolidQuery {
  heightAt(tx: number, ty: number): number;
}

/** Does any tile within `reach` m of (x, y) stand above `ground` (a wall, a block): a fire there must test them. */
export function solidsNear(map: SolidQuery, x: number, y: number, reach: number, ground: number): boolean {
  for (let ty = Math.floor(y - reach); ty <= Math.floor(y + reach); ty++) {
    for (let tx = Math.floor(x - reach); tx <= Math.floor(x + reach); tx++) if (map.heightAt(tx, ty) > ground + 0.01) return true;
  }
  return false;
}

/** Where a volume's quad goes: its centre (x, y) and half side (m), at the height of its top. */
export interface FireQuad {
  x: number;
  y: number;
  half: number;
}

/**
 * The quad over volume `v` seen from camera `cam` (into `out`): on the plane of its top, the box round its top's
 * disc (leaned downwind) and its base's (drawn in toward the view's centre by the perspective).
 */
export function fireQuad(cam: Readonly<CameraView>, v: Readonly<FireVolume>, out: FireQuad): FireQuad {
  const zt = v.ground + v.top;
  const zb = v.ground + v.bottom;
  const k = Math.max(0.05, (cam.height - zt) / Math.max(cam.height - zb, 0.1));
  const bx = cam.x + (v.x - cam.x) * k;
  const by = cam.y + (v.y - cam.y) * k;
  const br = v.reach * k;
  const rise = Math.max(0, v.top - v.bottom);
  const tx = v.x + v.leanX * rise;
  const ty = v.y + v.leanY * rise;
  const x0 = Math.min(bx - br, tx - v.reach);
  const x1 = Math.max(bx + br, tx + v.reach);
  const y0 = Math.min(by - br, ty - v.reach);
  const y1 = Math.max(by + br, ty + v.reach);
  out.x = (x0 + x1) / 2;
  out.y = (y0 + y1) / 2;
  out.half = Math.max(x1 - x0, y1 - y0) / 2 + MARGIN;
  return out;
}

const P0 = [0, 0, 0, 0];
const P1 = [0, 0, 0, 0];
const P2 = [0, 0, 0, 0];
const P3 = [0, 0, 0, 0];
const quad: FireQuad = { x: 0, y: 0, half: 0 };

/** Fill a volume's uExtra (64 floats): its flood's window and rows, its mode's numbers, the march's span. */
export function fireExtra(v: Readonly<FireVolume>, out: Float32Array): Float32Array {
  out.fill(0);
  const f = v.flood;
  if (f && f.w > 0) {
    out[0] = f.x0;
    out[1] = f.y0;
    out[2] = f.w;
    out[3] = f.h;
    for (let j = 0; j < Math.min(16, f.h); j++) out[4 + j] = f.rows[j] ?? 0;
  }
  out[20] = v.m0;
  out[21] = v.m1;
  out[22] = v.m2;
  out[24] = v.ground + v.top;
  out[25] = v.ground + v.bottom;
  out[26] = 1;
  out[28] = v.reach;
  out[29] = v.walls ? 1 : 0;
  out[30] = Math.max(1, Math.min(FIRE_STEPS, Math.round(v.steps)));
  return out;
}

/** The widest view a fire is kept for (half its width over half its height: an ultrawide screen's). */
const WIDEST = 2.4;

/**
 * The fire volumes one system draws in a frame — at most `max` (the GPU's cost is bounded: each costs the pixels its
 * quad covers; those off the view are not drawn and do not count) — each its own uExtra buffer (the entity keeps a
 * reference until the frame is drawn), reused frame after frame.
 */
export class FireVolumes {
  private readonly extras: Float32Array[] = [];
  private used = 0;

  constructor(readonly max = 24) {}

  /** Volumes drawn since `begin`. */
  get count(): number {
    return this.used;
  }

  /** A new frame: the buffers handed out last frame are free again. */
  begin(): void {
    this.used = 0;
  }

  /** Draw volume `v` as camera `cam` sees it; false: it is off the view, or this frame's volumes are spent. */
  draw(entities: EntityList, cam: Readonly<CameraView>, v: Readonly<FireVolume>): boolean {
    fireQuad(cam, v, quad);
    const halfH = cam.viewHeight / 2;
    if (Math.abs(quad.x - cam.x) > halfH * WIDEST + quad.half || Math.abs(quad.y - cam.y) > halfH + quad.half) return false;
    if (this.used >= this.max) return false;
    const extra = (this.extras[this.used] ??= new Float32Array(64));
    this.used++;
    fireExtra(v, extra);
    P0[0] = v.x;
    P0[1] = v.y;
    P0[2] = v.ground;
    P0[3] = v.seed;
    P1[0] = v.mode;
    P1[1] = v.height;
    P1[2] = v.a;
    P1[3] = v.b;
    P2[0] = v.bright;
    P2[1] = v.heat;
    P2[2] = v.soot;
    P2[3] = v.fade;
    P3[0] = v.leanX;
    P3[1] = v.leanY;
    P3[2] = v.turn;
    P3[3] = v.grain;
    entities.add("fire", quad.x, quad.y, v.ground + v.top, 0, quad.half, quad.half, ORDER_FIRE, P0, P1, P2, P3, extra);
    return true;
  }
}
