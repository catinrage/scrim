/**
 * A soldier's ghosts: copies of it as it stood, left along a way it came (a rewind's way back: the sim's `warp` with
 * a `path`, sim/items/worn-use.ts) — translucent, without shadow or ring, more solid the nearer the soldier, each
 * fading in turn from the far end, so the trail runs in to where the soldier stands. How many, how solid and for how
 * long is the look's (`GhostLook`: an item's `WarpLook.ghosts`).
 *
 * Each ghost is the pose the soldier was drawn in when it went, carried to its spot of the way and turned as the way
 * turns there (rig/corpse-push.ts `movedPose`: a turn about the pelvis, then a move). The soldier system owns them
 * (client/systems/soldiers.ts): it says what the body looked like and which spots the local eye sees.
 */
import type { CameraView } from "../../render/frame";
import type { DrawLists } from "../frame-builder";
import type { GhostLook } from "../looks/types";
import type { RigPose } from "./body";
import { corpseMotion, movedPose } from "./corpse-push";
import { bodyBuffers, drawSoldier, ORDER, type BodyBuffers, type SoldierLook } from "./draw";
import { DRAW_SCALE } from "./space";

/** The nearest a ghost stands to where its soldier is now (m): the soldier itself is there. */
export const GHOST_CLEAR = 0.8;
/** The most ghosts at once (several trails): the oldest go first. */
const MAX_GHOSTS = 24;
/** How solid the trail's far end is, of its near end. */
const FAR = 0.5;

/** A spot of a trail: where a ghost stands (world m), the way's heading there (rad), and how far along it is (0 the far end .. 1 by the soldier). */
export interface GhostSpot {
  x: number;
  y: number;
  angle: number;
  along: number;
}

interface Ghost {
  pose: RigPose;
  look: SoldierLook;
  buf: BodyBuffers;
  /** How solid at first (0..1), when its fading starts (s) and how long it takes (s). */
  alpha: number;
  delay: number;
  fade: number;
  age: number;
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * The spots of a trail along `path` (world x, y by turns: from where the soldier is now to where it left): from where
 * it left back toward it, `G.gap` apart at least and `G.count` at most, the last GHOST_CLEAR short of the soldier.
 * A way shorter than that has none.
 */
export function ghostSpots(path: readonly number[], G: GhostLook): GhostSpot[] {
  const n = path.length >> 1;
  /** The length of the stretch from point k − 1 to point k. */
  const len = (k: number): number => Math.hypot(path[k * 2]! - path[k * 2 - 2]!, path[k * 2 + 1]! - path[k * 2 - 1]!);
  let total = 0;
  for (let k = 1; k < n; k++) total += len(k);
  const usable = total - GHOST_CLEAR;
  if (usable <= 0 || G.count <= 0) return [];
  const count = Math.min(G.count, Math.floor(usable / Math.max(G.gap, 1e-3)) + 1);
  const step = count > 1 ? usable / (count - 1) : 0;
  const out: GhostSpot[] = [];
  // Walking back from the far end: stretch k runs from point k − 1 to point k; `walked` is the way to point k.
  let k = n - 1;
  let walked = 0;
  for (let i = 0; i < count; i++) {
    const d = i * step;
    while (k > 1 && (len(k) < 1e-6 || walked + len(k) < d)) walked += len(k--);
    const l = len(k);
    const t = l > 1e-6 ? Math.min(1, Math.max(0, (d - walked) / l)) : 0;
    const x1 = path[k * 2]!;
    const y1 = path[k * 2 + 1]!;
    const x0 = path[k * 2 - 2]!;
    const y0 = path[k * 2 - 1]!;
    // The heading is the way the soldier went there: from the older point to the newer.
    out.push({ x: x1 + (x0 - x1) * t, y: y1 + (y0 - y1) * t, angle: Math.atan2(y1 - y0, x1 - x0), along: usable > 0 ? d / usable : 0 });
  }
  return out;
}

export class Ghosts {
  private readonly list: Ghost[] = [];
  private readonly pool: BodyBuffers[] = [];
  private readonly motion = corpseMotion();

  /**
   * Leave a trail: `pose` (body space: the soldier as it was drawn where it left — the trail's far end) copied to
   * each of `spots` that `shown` lets through, looking as `look` says (copied: the caller's is its own).
   */
  leave(pose: RigPose, look: Readonly<SoldierLook>, spots: readonly GhostSpot[], G: GhostLook, shown: (x: number, y: number) => boolean): void {
    if (spots.length === 0) return;
    const base = structuredClone(pose);
    const bx = base.x * DRAW_SCALE.xy;
    const by = base.y * DRAW_SCALE.xy;
    const m = this.motion;
    for (const spot of spots) {
      if (!shown(spot.x, spot.y)) continue;
      m.x = spot.x - bx;
      m.y = spot.y - by;
      m.yaw = wrap(spot.angle - spots[0]!.angle);
      this.list.push({
        pose: movedPose(base, m),
        look: { ...look, kit: look.kit ? [...look.kit] : null, lie: null, flashlight: false, alpha: 0 },
        buf: this.pool.pop() ?? bodyBuffers(),
        alpha: G.alpha * (FAR + (1 - FAR) * spot.along),
        delay: G.sweep * spot.along,
        fade: G.fade,
        age: 0,
      });
    }
    while (this.list.length > MAX_GHOSTS) this.pool.push(this.list.shift()!.buf);
  }

  update(dt: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const g = this.list[i]!;
      g.age += dt;
      if (g.age >= g.delay + g.fade) this.pool.push(this.list.splice(i, 1)[0]!.buf);
    }
  }

  /** How solid ghost `g` is now: whole until its turn comes, then eased out. */
  private alphaOf(g: Ghost): number {
    const t = Math.min(1, Math.max(0, (g.age - g.delay) / g.fade));
    return g.alpha * (1 - t * t * (3 - 2 * t));
  }

  draw(out: DrawLists, cam: CameraView, time: number): void {
    for (const g of this.list) {
      g.look.alpha = this.alphaOf(g);
      if (g.look.alpha > 0.004) drawSoldier(out, cam, g.pose, g.look, g.buf, time, ORDER.ghost, false);
    }
  }

  /** How many there are, and how solid each is now (tests, the debug hook). */
  get alphas(): number[] {
    return this.list.map((g) => this.alphaOf(g));
  }

  clear(): void {
    for (const g of this.list) this.pool.push(g.buf);
    this.list.length = 0;
  }
}
