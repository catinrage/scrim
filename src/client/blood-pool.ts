/**
 * The blood a fallen body leaves on the floor (effects track; pure, no GL):
 * a pool that spreads smoothly under it, and what happens when a blast
 * shoves the body (rig/corpse-push.ts): the pool it was growing stops where
 * it is, blood is smeared along the way it slid, drops fall while it flies,
 * and a new, smaller pool spreads where it comes to rest.
 *
 * `Bleed.step` runs once a frame with the body as the soldier system
 * published it (rig/fallen.ts) and says what to do: the pool spreading now
 * (drawn live by client/systems/effects-pools.ts), pools to bake into the
 * decal map (once each, when they stop spreading), smears and drops. A pool
 * always lies on the floor the body lies on, short of any wall.
 */
import { TILES_ONLY, traceLine, type HeightQuery } from "../sim/hitscan";
import type { FallenBody } from "./rig/fallen";

export const POOL = {
  /** The first pool's full radius (m; its lobed edge lies at ~0.82 of it) and how long it spreads (s). */
  radius: 1.05,
  time: 4.6,
  /** It starts spreading this long after the killing round lands (s). */
  delay: 0.1,
  /** A body whose bleeding point a blast carries this far (m) leaves its pool and bleeds anew where it stops. */
  moveMin: 0.3,
  /** Each new pool: this share of the last one's size (it has bled less), and never smaller than `least` (m). */
  regrow: 0.6,
  least: 0.3,
  /** A pool keeps this far (m) from a solid standing in its way. */
  wall: 0.3,
  /** Drops a flying body sheds per move, at most, and how far it travels (m) between two. */
  drops: 12,
  dropEvery: 0.18,
} as const;

/**
 * How far a pool has spread `age` s after it started: 0..1 of its full
 * radius, fastest at first (about a centimetre a frame), easing out (cubic).
 */
export function poolGrowth(age: number, time: number = POOL.time): number {
  const u = Math.min(1, Math.max(0, age / time));
  return 1 - (1 - u) ** 3;
}

/**
 * The point `along` m from (x, y) along (dx, dy) on the floor at (x, y), kept
 * POOL.wall short of the first solid in the way (never inside one, where a
 * mark would take its height and paint its top). z: that floor's height.
 */
export function onFloor(map: HeightQuery, x: number, y: number, dx: number, dy: number, along: number): { x: number; y: number; z: number } {
  const z = map.heightAt(Math.floor(x), Math.floor(y));
  const len = Math.hypot(dx, dy);
  if (len < 1e-9 || along <= 0) return { x, y, z };
  const ux = dx / len;
  const uy = dy / len;
  const wall = traceLine(map, x, y, z + 0.02, ux, uy, 0, along + POOL.wall, TILES_ONLY);
  const reach = wall ? Math.max(0, Math.min(along, wall.t - POOL.wall)) : along;
  return { x: x + ux * reach, y: y + uy * reach, z };
}

/** Where a point of a fallen body, (x, y) as it first lay, is now that blasts have carried it. */
export function carried(x: number, y: number, b: FallenBody): { x: number; y: number } {
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  const ox = x - b.px;
  const oy = y - b.py;
  return { x: b.px + ox * c - oy * s + b.dx, y: b.py + ox * s + oy * c + b.dy };
}

/** A pool: centre on the floor, full radius, turn, shape seed; `radius` is how far it has spread. */
export interface PoolMark {
  x: number;
  y: number;
  z: number;
  full: number;
  radius: number;
  rot: number;
  seed: number;
}

/** What a step asks for. Lists are reused between steps: copy what you keep. */
export interface BleedOut {
  /** Pools that stopped spreading this step: bake each, at its radius, once. */
  bake: PoolMark[];
  /** The way the body slid on the floor (not where it flew), when it came to rest: smear blood along each piece. */
  smear: { x0: number; y0: number; x1: number; y1: number }[];
  /** Where drops fall from the flying body this step (at most one point a step). */
  drop: { x: number; y: number; z: number } | null;
  /** Nothing left to follow: the body is gone and no pool spreads. */
  done: boolean;
}

/** One fallen body's blood on the floor. */
export class Bleed {
  /** The pool spreading now (radius > 0 once it started), or null. */
  live: PoolMark | null;
  private age: number;
  /** The body's point it bleeds from, as it first lay (the pool's first centre). */
  private readonly ox: number;
  private readonly oy: number;
  /** Where the point it bleeds from was when the current pool started (moves are measured from it); null until first seen. */
  private ref: { x: number; y: number } | null = null;
  /** The latest pool's centre (spreading or baked): a slide starts there. */
  private cx: number;
  private cy: number;
  private seen = false;
  private path: { x: number; y: number; z: number }[] | null = null;
  private since = 0;
  private dropped = 0;
  private full: number;
  private readonly out: BleedOut = { bake: [], smear: [], drop: null, done: false };

  /** A body `key` bleeding from `centre` (on its floor), into a pool of `full` radius that starts after `delay` s. */
  constructor(
    readonly key: string,
    centre: { x: number; y: number; z: number },
    rot: number,
    readonly seed: number,
    full: number = POOL.radius,
    delay = 0,
  ) {
    this.ox = this.cx = centre.x;
    this.oy = this.cy = centre.y;
    this.full = full;
    this.live = { x: centre.x, y: centre.y, z: centre.z, full, radius: 0, rot, seed };
    this.age = -delay;
  }

  /** Stop here: the pool spreading now, as it is (null: none started); nothing more will come. */
  stop(): PoolMark | null {
    const p = this.live;
    this.live = null;
    this.path = null;
    return p && p.radius > 0 ? { ...p } : null;
  }

  /** Advance `dt` s with the body as published now (null: its fall has not shown yet, or it is gone). */
  step(dt: number, body: FallenBody | null, map: HeightQuery): BleedOut {
    const out = this.out;
    out.bake.length = 0;
    out.smear.length = 0;
    out.drop = null;
    out.done = false;
    this.spread(dt);
    if (!body) {
      out.done = this.seen && !this.live;
      return out;
    }
    this.seen = true;
    const at = carried(this.ox, this.oy, body);
    this.ref ??= at;
    // Moved (slid, flung or spun round): the point it bleeds from is no longer over its pool.
    if (!this.path && Math.hypot(at.x - this.ref.x, at.y - this.ref.y) > POOL.moveMin) this.startDrag();
    if (this.path) this.drag(body, at, map);
    return out;
  }

  private spread(dt: number): void {
    const p = this.live;
    if (!p) return;
    this.age += dt;
    p.radius = this.age > 0 ? p.full * poolGrowth(this.age) : 0;
    if (this.age >= POOL.time) {
      this.out.bake.push({ ...p, radius: p.full });
      this.live = null;
    }
  }

  /** Shoved: the pool it was growing stops as it is (one not started yet never shows); the slide begins at it. */
  private startDrag(): void {
    const p = this.live;
    if (p && p.radius > 0) this.out.bake.push({ ...p });
    this.live = null;
    this.path = [{ x: this.cx, y: this.cy, z: 0 }];
    this.since = 0;
    this.dropped = 0;
  }

  /** Follow the slide; when the body rests, smear the way it slid and start a smaller pool under it. */
  private drag(body: FallenBody, at: { x: number; y: number }, map: HeightQuery): void {
    const path = this.path!;
    const last = path[path.length - 1]!;
    const step = Math.hypot(at.x - last.x, at.y - last.y);
    if (step > 0.08) path.push({ x: at.x, y: at.y, z: body.z });
    this.since += step;
    if (body.z > 0.05 && this.since > POOL.dropEvery && this.dropped < POOL.drops) {
      this.out.drop = { x: at.x, y: at.y, z: body.z };
      this.since = 0;
      this.dropped++;
    }
    if (body.moving) return;
    if (Math.hypot(at.x - path[path.length - 1]!.x, at.y - path[path.length - 1]!.y) > 0.02) path.push({ x: at.x, y: at.y, z: body.z });
    // Smeared where it slid on the floor; where it flew, drops fell instead.
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]!;
      const b = path[i]!;
      if (a.z <= 0.05 && b.z <= 0.05) this.out.smear.push({ x0: a.x, y0: a.y, x1: b.x, y1: b.y });
    }
    this.path = null;
    this.ref = at;
    const pelvis = { x: body.px + body.dx, y: body.py + body.dy };
    const centre = onFloor(map, pelvis.x, pelvis.y, at.x - pelvis.x, at.y - pelvis.y, Math.hypot(at.x - pelvis.x, at.y - pelvis.y));
    this.full = Math.max(POOL.least, this.full * POOL.regrow);
    this.live = { ...centre, full: this.full, radius: 0, rot: this.seed * Math.PI * 2 + this.full, seed: (this.seed * 7.31 + this.full) % 1 };
    this.cx = centre.x;
    this.cy = centre.y;
    this.age = 0;
  }
}
