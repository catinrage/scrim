/**
 * Burn strokes (the burn paths round, client/burn-strokes.ts): the path a laser's end sweeps, closed into segments
 * that join end to end (each carrying the one before it for the union), follow a curve, close where the path turns
 * back, end on a new surface or a jump, burn deeper the slower they were swept — and stay few; and their stamps
 * (client/burn-stamps.ts): where a stroke is drawn, a floor segment in its own frame, a face segment on each face.
 */
import { describe, expect, test } from "bun:test";
import { burnReach, burnSurface, faceBurnStamps, floorBurnStamp } from "../src/client/burn-stamps";
import { STROKE, StrokeBuilder, burnStrength, type StrokeSegment } from "../src/client/burn-strokes";
import { lookOf } from "../src/client/looks";
import type { Particles } from "../src/client/particles";
import { BeamTrail, TRAIL } from "../src/client/systems/beam-trail";
import { BURN_SIZE, DECAL_KIND } from "../src/render/decal-layout";
import { FACE_SIDE } from "../src/render/face-layout";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";

const seeds = () => {
  let n = 0;
  return () => (n += 0.125) % 1;
};

/** Drive a builder along `path` (t → point) for `seconds` at 60 frames a second on `key`; end it. */
function sweep(path: (t: number) => [number, number], seconds: number, key = "floor:0"): StrokeSegment[] {
  const b = new StrokeBuilder(seeds());
  const out: StrokeSegment[] = [];
  const frames = Math.round(seconds * 60);
  for (let i = 0; i <= frames; i++) {
    const [x, y] = path(i / 60);
    b.step(key, x, y, 1 / 60, out);
  }
  b.end(out);
  return out;
}

describe("burn strokes", () => {
  test("a straight sweep: a few segments, end to end, each carrying the one before it", () => {
    const segs = sweep((t) => [2 + 1.5 * t, 3], 1);
    expect(segs.length).toBeGreaterThanOrEqual(3);
    expect(segs.length).toBeLessThanOrEqual(5);
    expect(segs[0]!.prev).toBe(0);
    for (let i = 1; i < segs.length; i++) {
      const [a, b] = [segs[i - 1]!, segs[i]!];
      expect([b.ax, b.ay]).toEqual([a.bx, a.by]);
      expect([b.px, b.py, b.prev]).toEqual([a.ax, a.ay, a.strength]);
      expect(b.seed).toBe(segs[0]!.seed);
    }
    for (const s of segs) expect(Math.hypot(s.bx - s.ax, s.by - s.ay)).toBeLessThanOrEqual(STROKE.long + 1.5 / 60);
    const reach = segs[segs.length - 1]!.bx - segs[0]!.ax;
    expect(reach).toBeCloseTo(1.5, 5);
  });

  test("a curve is followed within a few millimetres", () => {
    const R = 1;
    const segs = sweep((t) => [5 + R * Math.cos(t * 1.6), 5 + R * Math.sin(t * 1.6)], 1);
    expect(segs.length).toBeGreaterThan(4);
    for (const s of segs) {
      const mx = (s.ax + s.bx) / 2 - 5;
      const my = (s.ay + s.by) / 2 - 5;
      expect(Math.abs(Math.hypot(mx, my) - R)).toBeLessThan(0.006);
    }
  });

  test("a sweep that turns back closes a segment where it turned", () => {
    const segs = sweep((t) => [t < 0.5 ? 1 + t : 2 - t, 1], 1);
    const ends = segs.map((s) => s.bx);
    expect(Math.max(...ends)).toBeCloseTo(1.5, 1);
    expect(segs[segs.length - 1]!.bx).toBeCloseTo(1, 1);
  });

  test("a new surface or a jump ends the stroke: the next starts afresh", () => {
    const b = new StrokeBuilder(seeds());
    const out: StrokeSegment[] = [];
    for (let i = 0; i <= 20; i++) b.step("floor:0", 1 + i * 0.02, 1, 1 / 60, out);
    b.step("face:1:4", 0.3, 1.2, 1 / 60, out);
    expect(out).toHaveLength(1);
    expect(out[0]!.key).toBe("floor:0");
    for (let i = 1; i <= 20; i++) b.step("face:1:4", 0.3 + i * 0.02, 1.2, 1 / 60, out);
    b.step("face:1:4", 7, 1.2, 1 / 60, out);
    expect(out).toHaveLength(2);
    expect(out[1]).toMatchObject({ key: "face:1:4", prev: 0 });
    expect(out[1]!.seed).not.toBe(out[0]!.seed);
    b.end(out);
    expect(out).toHaveLength(2);
    expect(b.active).toBe(false);
  });

  test("the slower the sweep, the deeper the burn; a jittery path closes a segment a frame at most", () => {
    expect(burnStrength(0, 0.3)).toBe(1);
    expect(burnStrength(STROKE.speed, 1)).toBeCloseTo(0.35 + 0.65 / 2, 9);
    expect(burnStrength(1, 0.05)).toBeLessThan(0.45);
    const slow = sweep((t) => [1 + 0.3 * t, 1], 1);
    const fast = sweep((t) => [1 + 8 * t, 1], 0.2);
    expect(Math.min(...slow.map((s) => s.strength))).toBeGreaterThan(Math.max(...fast.map((s) => s.strength)));
    const jitter = sweep((t) => [1 + 0.5 * t + (Math.round(t * 60) % 2) * 0.05, 1 + (Math.round(t * 60) % 3) * 0.04], 1);
    expect(jitter.length).toBeLessThanOrEqual(61);
  });
});

describe("burn stamps", () => {
  /** 16 × 10: a wall (2.2 m) along y = 2 from x = 4 to 9. */
  const map = new GameMap(
    parseMap({
      id: "burn-test",
      name: "burn",
      map: ["HHHHHHHHHHHHHHHH", "H..............H", "H...######.....H", "H..............H", "H..............H", "H..............H", "H.A............H", "H..............H", "H.............BH", "HHHHHHHHHHHHHHHH"],
    }),
  );

  test("the floor, a wall's face, or nothing (a body, a slanted face) is where a stroke is drawn", () => {
    expect(burnSurface(map, 6.2, 6.4, 0, 0, 0, 1)).toMatchObject({ kind: "floor", z: 0, u: 6.2, v: 6.4 });
    const face = burnSurface(map, 6.5, 3, 1.2, 0, 1, 0)!;
    expect(face).toMatchObject({ kind: "face", side: FACE_SIDE.PosY, plane: 3, u: 6.5, v: 1.2 });
    expect(burnSurface(map, 6.5, 3.2, 1.2, 0.7, 0.7, 0)).toBeNull();
    expect(burnSurface(map, 6.5, 6, 1.2, 0, 1, 0)).toBeNull();
  });

  test("a floor segment: its middle, direction and half length, the one before it in its own frame", () => {
    const seg: StrokeSegment = { key: "f:0", ax: 2, ay: 2, bx: 2, by: 3, px: 1, py: 2, prev: 0.7, strength: 0.9, seed: 0.5 };
    const s = floorBurnStamp(seg, 0);
    expect(s).toMatchObject({ x: 2, y: 2.5, kind: DECAL_KIND.BurnLine, alpha: 0.9, seed: 0.5, z: 0 });
    expect(s.rot).toBeCloseTo(Math.PI / 2, 9);
    const [half, px, py, prev] = s.p!;
    expect(half).toBeCloseTo(0.5, 9);
    // (1, 2) is half a metre back along the segment and a metre to its right (-y in its frame).
    expect(px).toBeCloseTo(-0.5, 9);
    expect(py).toBeCloseTo(1, 9);
    expect(prev).toBe(0.7);
    expect(s.radius).toBeCloseTo(0.5 + burnReach(BURN_SIZE.floor, false), 9);
  });

  test("a face segment: a stamp on every face it covers, its points from each face's start", () => {
    const seg: StrokeSegment = { key: "w:3:3", ax: 5.8, ay: 1.1, bx: 6.3, by: 1.3, px: 5.5, py: 1, prev: 0.5, strength: 0.8, seed: 0.25 };
    const stamps = faceBurnStamps(map, seg, FACE_SIDE.PosY, 3);
    expect(stamps.map((s) => s.face!.tx)).toEqual([5, 6]);
    for (const s of stamps) {
      const start = s.face!.tx;
      expect(s.kind).toBe(DECAL_KIND.FaceBurnLine);
      expect(s.face!.p.slice(0, 9)).toEqual([5.8 - start, 1.1, 6.3 - start, 1.3, 5.5 - start, 1, 0.8, 0.5, start]);
      expect(s.face!.p[9]).toBe(1);
    }
  });
});

describe("the hot line", () => {
  const look = lookOf("laser-rifle")!.beam!;
  const glowKinds = () => {
    const drawn: { kind: number; alpha: number }[] = [];
    return { drawn, glow: { emit: (p: { kind: number; alpha: number }) => void drawn.push({ ...p }) } as unknown as Particles };
  };

  test("a straight sweep is a few long segments, a curve many short ones; a face's and the floor's points keep their own side", () => {
    const t = new BeamTrail();
    for (let i = 0; i <= 60; i++) t.add(1, look, "f:0", 2 + i * 0.03, 3, 0, 0, 0, 1.8);
    const straight = t.count;
    expect(straight).toBeLessThanOrEqual(8);
    for (let i = 0; i <= 60; i++) t.add(2, look, "f:0", 5 + Math.cos(i * 0.05), 5 + Math.sin(i * 0.05), 0, 0, 0, 1.8);
    expect(t.count - straight).toBeGreaterThan(20);
    // Off the floor onto a wall: the line breaks there, its new points carry the face.
    for (let i = 0; i <= 10; i++) t.add(1, look, "w:3:4", 3.9 + i * 0.05, 4, 1.2, 0, 1, 1.8);
    const { drawn, glow } = glowKinds();
    expect(t.draw(glow, () => true)).toBeGreaterThan(0);
    expect(drawn.every((p) => p.alpha > 0)).toBe(true);
  });

  test("it cools, breaks up and goes out over the look's cool time; at most TRAIL.points a beam", () => {
    const t = new BeamTrail();
    const lit = { spawn: () => {}, count: 0, capacity: 1e9 } as unknown as Particles;
    for (let i = 0; i <= 40; i++) t.add(1, look, "f:0", 2 + i * 0.05, 3 + (i % 2) * 0.02, 0, 0, 0, 0.5);
    const fresh = glowKinds();
    const n0 = t.draw(fresh.glow, () => true);
    for (let k = 0; k < 60; k++) t.update(lit, look.cool * 0.45 / 60);
    const cooling = glowKinds();
    const n1 = t.draw(cooling.glow, () => true);
    expect(n1).toBeLessThan(n0);
    t.forget(1);
    for (let k = 0; k < 60; k++) t.update(lit, look.cool / 60);
    expect(t.count).toBe(0);
    for (let i = 0; i < TRAIL.points * 2; i++) t.add(3, look, "f:0", 2 + (i % 2) * 0.3, 3 + i * 0.001, 0, 0, 0, 1);
    expect(t.count).toBeLessThanOrEqual(TRAIL.points);
  });
});
