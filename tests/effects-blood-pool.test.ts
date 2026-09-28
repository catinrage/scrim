/**
 * The blood a fallen body leaves on the floor (effects track): the pool's
 * smooth growth and its one-time bake (client/blood-pool.ts), and what a
 * blast's shove does (the move rule): the pool stops as it is, blood is
 * smeared where the body slid (not where it flew), drops fall while it flies,
 * and a smaller pool spreads where it rests, always on its floor.
 */
import { describe, expect, test } from "bun:test";
import { Bleed, POOL, carried, onFloor, poolGrowth, type BleedOut, type PoolMark } from "../src/client/blood-pool";
import { smearStamps } from "../src/client/systems/effects-pools";
import type { FallenBody } from "../src/client/rig/fallen";
import { DECAL_KIND } from "../src/render/decals";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";

/** 16 × 10 yard: a wall (2.2 m) along x = 12, a low wall (0.95 m) at y = 2. */
const MAP = new GameMap(
  parseMap({
    id: "pool-test",
    name: "pool",
    map: [
      "HHHHHHHHHHHHHHHH",
      "H...........#..H",
      "H..nnnn.....#..H",
      "H...........#..H",
      "H.A.........#..H",
      "H...........#.BH",
      "H...........#..H",
      "H...........#..H",
      "H..............H",
      "HHHHHHHHHHHHHHHH",
    ],
  }),
);

const DT = 1 / 60;
const body = (over: Partial<FallenBody> = {}): FallenBody => ({ px: 5, py: 5, dx: 0, dy: 0, yaw: 0, z: 0, moving: false, ...over });

/** Step a bleed `seconds` with the body as `at(t)` gives it; everything it asked for, in order. */
function run(b: Bleed, seconds: number, at: (t: number) => FallenBody | null): { bakes: PoolMark[]; smears: BleedOut["smear"]; drops: number; done: boolean } {
  const bakes: PoolMark[] = [];
  const smears: BleedOut["smear"] = [];
  let drops = 0;
  let done = false;
  for (let t = 0; t < seconds; t += DT) {
    const out = b.step(DT, at(t), MAP);
    bakes.push(...out.bake.map((p) => ({ ...p })));
    smears.push(...out.smear.map((s) => ({ ...s })));
    if (out.drop) drops++;
    done ||= out.done;
  }
  return { bakes, smears, drops, done };
}

describe("the pool's growth", () => {
  test("from nothing to full over POOL.time, fastest at first, never a visible step", () => {
    expect(poolGrowth(0)).toBe(0);
    expect(poolGrowth(-1)).toBe(0);
    expect(poolGrowth(POOL.time)).toBe(1);
    expect(poolGrowth(POOL.time * 2)).toBe(1);
    let last = 0;
    let lastStep = Infinity;
    for (let t = DT; t <= POOL.time; t += DT) {
      const g = poolGrowth(t);
      const step = (g - last) * POOL.radius * 1.15;
      expect(step).toBeGreaterThanOrEqual(0);
      expect(step).toBeLessThan(0.015);
      // Easing out: each frame grows it a little less.
      expect(step).toBeLessThanOrEqual(lastStep + 1e-12);
      lastStep = step;
      last = g;
    }
    expect(poolGrowth(POOL.time / 2)).toBeGreaterThan(0.8);
  });

  test("it spreads live, then bakes once at its full size, and nothing is left to follow once the body is gone", () => {
    const b = new Bleed("k", { x: 5, y: 5, z: 0 }, 0.3, 0.5, 1, 0.2);
    expect(b.live!.radius).toBe(0);
    // Waiting for its start (the round's flight, the fall): nothing shows yet.
    b.step(0.1, null, MAP);
    expect(b.live!.radius).toBe(0);
    const r = run(b, POOL.time + 0.5, () => body());
    expect(r.bakes).toHaveLength(1);
    expect(r.bakes[0]!.radius).toBe(1);
    expect(r.bakes[0]!).toMatchObject({ x: 5, y: 5, z: 0, rot: 0.3, seed: 0.5 });
    expect(b.live).toBeNull();
    expect(r.done).toBe(false);
    expect(b.step(DT, null, MAP).done).toBe(true);
  });

  test("a body let go while its pool spreads: the pool stops as it is", () => {
    const b = new Bleed("k", { x: 5, y: 5, z: 0 }, 0, 0.5, 1);
    run(b, 1, () => body());
    const stopped = b.stop()!;
    expect(stopped.radius).toBeCloseTo(poolGrowth(1), 1);
    expect(b.live).toBeNull();
    expect(b.stop()).toBeNull();
  });
});

describe("where a pool lies", () => {
  test("on the floor the body lies on, short of the wall in the way", () => {
    const p = onFloor(MAP, 11, 5.5, 1, 0, 1.5);
    expect(p.z).toBe(0);
    expect(p.x).toBeCloseTo(12 - POOL.wall, 9);
    expect(MAP.groundAt(p.x, p.y)).toBe(0);
    expect(onFloor(MAP, 5, 6, 1, 0, 1.5).x).toBeCloseTo(6.5, 9);
    // Towards a low wall too: a mark never takes a solid's height.
    const low = onFloor(MAP, 4.5, 4.2, 0, -1, 1.5);
    expect(low.y).toBeCloseTo(3 + POOL.wall, 9);
  });

  test("a point of the body follows it: turned about its pelvis, then carried", () => {
    const b = body({ px: 5, py: 5, dx: 1, dy: 0.5, yaw: Math.PI / 2 });
    const p = carried(6, 5, b);
    expect(p.x).toBeCloseTo(6, 9);
    expect(p.y).toBeCloseTo(6.5, 9);
    expect(carried(6, 5, body())).toEqual({ x: 6, y: 5 });
  });
});

describe("a body shoved by a blast", () => {
  /** A body at rest, shoved at `t0`: it flies (for `fly` s) and slides east `dist` m over `slide` s, then rests. */
  const shove = (t0: number, dist: number, fly: number, slide: number) => (t: number): FallenBody => {
    if (t < t0) return body();
    const u = Math.min(1, (t - t0) / (fly + slide));
    const z = t - t0 < fly ? 0.3 * Math.sin(((t - t0) / fly) * Math.PI) : 0;
    return body({ dx: dist * u, z, moving: t - t0 < fly + slide });
  };

  test("spun round its pelvis, its bleeding point swept away from its pool: that counts as a move", () => {
    const b = new Bleed("k", { x: 6, y: 5, z: 0 }, 0, 0.5, 1);
    // The pelvis stays at (5, 5); the body turns half round: the chest (1 m out) ends at (4, 5).
    const r = run(b, 2, (t) => body({ yaw: Math.min(Math.PI, t * 4), moving: t < Math.PI / 4 }));
    expect(r.bakes).toHaveLength(1);
    expect(b.live!.x).toBeLessThan(5);
  });

  test("a nudge under POOL.moveMin changes nothing: the pool spreads on", () => {
    const b = new Bleed("k", { x: 6, y: 5, z: 0 }, 0, 0.5, 1);
    const r = run(b, 2, (t) => body({ dx: Math.min(0.2, t), moving: t < 0.2 }));
    expect(r.bakes).toHaveLength(0);
    expect(r.smears).toHaveLength(0);
    expect(b.live!.radius).toBeGreaterThan(0.5);
  });

  test("its pool stops as it is, blood smears where it slid (not where it flew), drops fall, a smaller pool spreads where it rests", () => {
    const b = new Bleed("k", { x: 6, y: 5, z: 0 }, 0, 0.5, 1);
    const r = run(b, 1.5, shove(0.5, 2.5, 0.3, 0.5));
    // The pool it was growing: baked at its size then, well short of full.
    expect(r.bakes).toHaveLength(1);
    expect(r.bakes[0]!.radius).toBeGreaterThan(0.1);
    expect(r.bakes[0]!.radius).toBeLessThan(0.6);
    expect(r.bakes[0]!.x).toBe(6);
    // Drops while it flew, a bounded few.
    expect(r.drops).toBeGreaterThan(0);
    expect(r.drops).toBeLessThanOrEqual(POOL.drops);
    // A smear along the floor part of the slide: from where it landed to where it rests, all east of the pool.
    expect(r.smears.length).toBeGreaterThan(0);
    const start = Math.min(...r.smears.map((s) => Math.min(s.x0, s.x1)));
    const end = Math.max(...r.smears.map((s) => Math.max(s.x0, s.x1)));
    expect(start).toBeGreaterThan(6.3);
    expect(end).toBeCloseTo(8.5, 1);
    for (const s of r.smears) expect(Math.abs(s.y0 - 5) + Math.abs(s.y1 - 5)).toBeLessThan(1e-9);
    // The new pool: under the body where it rests, on the floor, smaller, spreading from nothing.
    const p = b.live!;
    expect(p.x).toBeCloseTo(8.5, 1);
    expect(p.z).toBe(0);
    expect(p.full).toBeCloseTo(POOL.regrow, 9);
    expect(p.radius).toBeLessThan(0.2);
    const later = run(b, POOL.time + 0.2, () => body({ dx: 2.5 }));
    expect(later.bakes).toHaveLength(1);
    expect(later.bakes[0]!.radius).toBeCloseTo(POOL.regrow, 9);
    expect(later.smears).toHaveLength(0);
  });

  test("shoved long after its pool was baked: a smear from that pool and a new one, never smaller than POOL.least", () => {
    const b = new Bleed("k", { x: 6, y: 5, z: 0 }, 0, 0.5, 0.4);
    expect(run(b, POOL.time + 0.1, () => body()).bakes).toHaveLength(1);
    const r = run(b, 2, shove(0.2, 1.2, 0, 0.8));
    expect(r.bakes).toHaveLength(0);
    expect(Math.min(...r.smears.map((s) => s.x0))).toBeCloseTo(6, 6);
    expect(b.live!.full).toBe(POOL.least);
  });

  test("slid against a wall: the new pool stays on the floor, short of the wall", () => {
    const b = new Bleed("k", { x: 10, y: 5, z: 0 }, 0, 0.5, 1);
    const pushed = (t: number) => body({ px: 9.4, py: 5, dx: Math.min(2, t * 4), moving: t < 0.5 });
    run(b, 1, pushed);
    const p = b.live!;
    expect(p.x).toBeLessThanOrEqual(12 - POOL.wall + 1e-9);
    expect(MAP.groundAt(p.x, p.y)).toBe(0);
  });

  test("the smear's stamps: one per piece, on the floor, strongest where the slide began", () => {
    const stamps = smearStamps(
      [
        { x0: 6, y0: 5, x1: 7, y1: 5 },
        { x0: 7, y0: 5, x1: 7, y1: 6 },
      ],
      0,
      0.4,
    );
    expect(stamps).toHaveLength(2);
    expect(stamps.every((s) => s.kind === DECAL_KIND.BloodSmear && s.z === 0)).toBe(true);
    expect(stamps[0]!.alpha).toBeGreaterThan(stamps[1]!.alpha);
    expect(stamps[0]!.rot).toBeCloseTo(0, 9);
    expect(stamps[1]!.rot).toBeCloseTo(Math.PI / 2, 9);
    expect(stamps[0]!.radius).toBeGreaterThanOrEqual(0.5);
  });
});
