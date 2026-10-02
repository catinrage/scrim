/**
 * Blood pools under the fallen (effects track). A pool spreads smoothly under
 * each dead soldier: while it spreads it is drawn every frame as a `pool`
 * entity at its current size (glsl/entity-pool.ts draws exactly what the decal
 * map will hold), and when it stops it is baked into the decal map once, the
 * entity gone the same frame, so the hand-off shows nothing. When a blast
 * shoves the body (rig/corpse-push.ts), the pool stops where it is, blood is
 * smeared along the way it slid, drops fall while it flies, and a smaller
 * pool spreads where it comes to rest (client/blood-pool.ts). Where the local
 * eye cannot see the pool when the body falls, nothing is drawn live: its
 * marks wait in the decal queue until the eye sees them.
 */
import { actorLookOf } from "../looks/actor-looks";
import { TAU } from "../../core/math";
import { DECAL_KIND } from "../../render/decals";
import type { DecalStamp } from "../../render/frame";
import type { SimEventMap } from "../../sim/events";
import type { Side } from "../../sim/teams/teams";
import { Bleed, POOL, onFloor, type BleedOut, type PoolMark } from "../blood-pool";
import type { DrawLists } from "../frame-builder";
import { LIT_KIND } from "../particles";
import { bleedAlong } from "../rig/death";
import { layFall } from "../rig/fall-room";
import { fallenAt, fallenKey } from "../rig/fallen";
import { DRAW_SCALE } from "../rig/space";
import { TIER, type FxEnv } from "./effects-core";
import { BLOOD, BLOOD_POOL } from "./effects-palette";

/**
 * How far along the killing blow the pool gathers in the open (m): under the
 * upper body as the rig lays it down (rig/death.ts bleedAlong: between the
 * chest and the head, drawn DRAW_SCALE.xy across the floor). Short of a wall
 * the body falls turned along it or crumpled against it (rig/fall-room.ts),
 * and the pool gathers where that lays it.
 */
export const POOL_ALONG = DRAW_SCALE.xy * bleedAlong();
/** Bodies whose blood is followed at once (the oldest is let go, its pool baked as it is). */
export const MAX_BLEEDS = 16;
/** Entity order: under everything else lying on the floor (dropped guns 3, shadows 4, bodies 4.5). */
const ORDER_POOL = 1;
/** A smear's strength where the slide began, and where it ended (a share of that). */
const SMEAR_ALPHA = 0.85;
const SMEAR_FADE = 0.6;
/** The live entity's parameters (copied by the entity list: reused every frame). */
const P0 = [0, 0, 0, 0];
const P1 = [0, 1, 0, 0];
const P2 = [BLOOD_POOL[0], BLOOD_POOL[1], BLOOD_POOL[2], 0];

interface Tracked {
  bleed: Bleed;
  /** Whose body it is (the fog of war: a friend's pool always shows). */
  side: Side | null;
  /** The eye could not see where it fell: nothing live, its marks wait until seen. */
  hidden: boolean;
}

/** The pool stamp baked into the decal map for a pool that stopped spreading. */
export function poolStamp(p: PoolMark): DecalStamp {
  return { x: p.x, y: p.y, z: p.z, radius: p.radius, rot: p.rot, kind: DECAL_KIND.BloodPool, color: BLOOD_POOL, alpha: 1, seed: p.seed };
}

/** The smear stamps along a slide: one per piece, strongest where it began. */
export function smearStamps(pieces: BleedOut["smear"], z: number, seed: number): DecalStamp[] {
  const total = pieces.reduce((n, p) => n + Math.hypot(p.x1 - p.x0, p.y1 - p.y0), 0);
  const out: DecalStamp[] = [];
  let run = 0;
  pieces.forEach((p, i) => {
    const len = Math.hypot(p.x1 - p.x0, p.y1 - p.y0);
    if (len < 0.02) return;
    const k = total > 0 ? (run + len / 2) / total : 0;
    run += len;
    out.push({ x: (p.x0 + p.x1) / 2, y: (p.y0 + p.y1) / 2, z, radius: Math.max(0.13, len / 2 + 0.02), rot: Math.atan2(p.y1 - p.y0, p.x1 - p.x0), kind: DECAL_KIND.BloodSmear, color: BLOOD_POOL, alpha: SMEAR_ALPHA * (1 - SMEAR_FADE * k), seed: (seed + i * 0.137) % 1 });
  });
  return out;
}

export class Pools {
  private readonly list: Tracked[] = [];

  /** A soldier died: its blood gathers under its upper body (where the rig lays it down), on its floor, once its fall shows. */
  onDeath(fx: FxEnv, e: SimEventMap["death"]): void {
    if (e.victimKind !== "soldier") return;
    const { rng, ctx } = fx;
    // A body that does not bleed (its actor's look: a skeleton's bones) leaves no pool.
    const fallen = ctx.sim.soldier(e.victimId);
    if (fallen && actorLookOf(fallen.actor)?.chips) return;
    const map = ctx.sim.map;
    const lay = layFall(map, e.x, e.y, e.angle);
    const along = DRAW_SCALE.xy * bleedAlong(lay.room);
    const dir = along < 0 ? -1 : 1;
    const centre = onFloor(map, e.x, e.y, dir * Math.cos(lay.angle), dir * Math.sin(lay.angle), Math.abs(along));
    const side = fx.sideOf(e.victimId);
    const key = fallenKey(e.victimId, ctx.sim.soldier(e.victimId)?.deaths ?? 0);
    const full = POOL.radius * rng.range(0.85, 1.15);
    const rot = rng.range(0, TAU);
    const delay = fx.tracerDelay(e.killerId, e.source, e.x, e.y) + POOL.delay;
    this.list.push({ bleed: new Bleed(key, centre, rot, rng.next(), full, delay), side, hidden: fx.hidden(side, centre.x, centre.y, centre.z) });
    while (this.list.length > MAX_BLEEDS) this.letGo(fx, this.list.shift()!);
  }

  update(fx: FxEnv, dt: number): void {
    const map = fx.ctx.sim.map;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const t = this.list[i]!;
      const out = t.bleed.step(dt, fallenAt(t.bleed.key), map);
      for (const p of out.bake) fx.decals.add(poolStamp(p), t.hidden);
      if (out.smear.length > 0) for (const s of smearStamps(out.smear, map.groundAt(out.smear[0]!.x0, out.smear[0]!.y0), t.bleed.seed)) fx.decals.add(s, t.hidden);
      if (out.drop && !t.hidden) this.drops(fx, out.drop);
      if (out.done) this.list.splice(i, 1);
    }
  }

  /** The pools spreading now, drawn as the decal map will hold them. */
  draw(out: DrawLists): number {
    let n = 0;
    for (const t of this.list) {
      const p = t.bleed.live;
      if (t.hidden || !p || p.radius < 0.01) continue;
      const half = p.radius * 1.05 + 0.1;
      P0[0] = p.x;
      P0[1] = p.y;
      P0[2] = p.radius;
      P0[3] = p.seed;
      P1[0] = p.rot;
      P1[2] = p.z;
      out.entities.add("pool", p.x, p.y, p.z + 0.002, 0, half, half, ORDER_POOL, P0, P1, P2);
      n++;
    }
    return n;
  }

  reset(): void {
    this.list.length = 0;
  }

  /** Bodies followed, pools spreading, and where those are (debug: `__scrim.ext.effects.stats().bleeding`). */
  get counts(): { bleeding: number; spreading: number; pools: { x: number; y: number; radius: number }[] } {
    const pools = this.list.flatMap((t) => (t.bleed.live && t.bleed.live.radius > 0 ? [{ x: t.bleed.live.x, y: t.bleed.live.y, radius: t.bleed.live.radius }] : []));
    return { bleeding: this.list.length, spreading: pools.length, pools };
  }

  /** Stop following a body: its spreading pool is baked as it is. */
  private letGo(fx: FxEnv, t: Tracked): void {
    const p = t.bleed.stop();
    if (p) fx.decals.add(poolStamp(p), t.hidden);
  }

  /** A few drops shed by a flying body; they land as blood on whatever they fall on. */
  private drops(fx: FxEnv, at: { x: number; y: number; z: number }): void {
    const { ctx, rng } = fx;
    const n = fx.budget(ctx.lit, 2, TIER.Normal);
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, TAU);
      const v = rng.range(0.3, 1.4);
      ctx.lit.spawn({ x: at.x, y: at.y, z: at.z + 0.3, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(-0.5, 1), life: 3, size: rng.range(0.012, 0.022), color: BLOOD, gravity: 9.8, drag: 0.3, kind: LIT_KIND.Droplet, walls: true, stamp: true, fadeIn: 1e-4 });
    }
  }
}
