/**
 * The particle pool (effects track): casings and chips bouncing on the floor
 * and off walls, landing on crate tops, resting; landings reported for
 * decals; tracer segments; per-frame particles; the fade the world's motes
 * rely on.
 */
import { describe, expect, test } from "bun:test";
import { GLOW_KIND, LIT_KIND, MAX_FRAME_PARTICLES, PARTICLE_ROOF, Particles, type ParticleWorld } from "../src/client/particles";

/** A 10 × 10 yard: a wall (2.2 m) along x = 6, a crate (0.95 m) at (2, 2), covered tiles at y = 8. Outside is tall. */
const yard: ParticleWorld = {
  heightAt(tx, ty) {
    if (tx < 0 || ty < 0 || tx >= 10 || ty >= 10) return 3;
    if (tx === 6) return 2.2;
    if (tx === 2 && ty === 2) return 0.95;
    return 0;
  },
  isCovered: (_tx, ty) => ty === 8,
};

const BRASS = [0.9, 0.65, 0.3] as const;

function casing(p: Particles, x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
  p.spawn({ x, y, z, vx, vy, vz, life: 30, size: 0.03, color: BRASS, gravity: 9.8, kind: LIT_KIND.Casing, walls: true, restitution: 0.45, friction: 0.7, slide: 5, angle: 0, spin: 20 });
}

/** Step until `done` or `seconds` pass; collect every state along the way. */
function run(p: Particles, seconds: number, dt = 1 / 60): { x: number; y: number; z: number; vz: number; resting: boolean }[] {
  const out = [];
  for (let t = 0; t < seconds; t += dt) {
    p.update(dt);
    const s = p.peek(0);
    if (!s) break;
    out.push(s);
  }
  return out;
}

describe("colliding particles (casings, chips, debris)", () => {
  test("a casing dropped on the floor hops lower each time, then slides and rests on the floor", () => {
    const p = new Particles(8);
    p.setWorld(yard);
    casing(p, 4.2, 4.5, 1.1, 1.5, 0.3, 2);
    const path = run(p, 6);
    const last = path[path.length - 1]!;
    expect(last.resting).toBe(true);
    expect(last.z).toBe(0);
    // Peaks between floor contacts get lower.
    const peaks: number[] = [];
    let rising = false;
    for (let i = 1; i < path.length; i++) {
      if (path[i]!.z > path[i - 1]!.z) rising = true;
      else if (rising) {
        peaks.push(path[i - 1]!.z);
        rising = false;
      }
    }
    expect(peaks.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < peaks.length; i++) expect(peaks[i]!).toBeLessThan(peaks[i - 1]!);
    for (const s of path) {
      expect(s.z).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(s.x + s.y + s.z)).toBe(true);
    }
  });

  test("thrown at a wall it bounces back off the face and never enters the wall", () => {
    const p = new Particles(8);
    p.setWorld(yard);
    casing(p, 5.2, 4.5, 1.0, 6, 0, 0.5);
    const path = run(p, 5);
    for (const s of path) expect(s.x).toBeLessThan(6);
    const last = path[path.length - 1]!;
    expect(last.x).toBeLessThan(5.99);
    expect(last.resting).toBe(true);
  });

  test("fast debris never tunnels through a one-tile wall, even with a long frame", () => {
    for (let k = 0; k < 40; k++) {
      const p = new Particles(4);
      p.setWorld(yard);
      const a = (k / 40) * 1.2 - 0.6;
      casing(p, 5.5, 5, 0.6, Math.cos(a) * 30, Math.sin(a) * 30, 3);
      for (let i = 0; i < 20; i++) {
        p.update(0.1);
        const s = p.peek(0)!;
        expect(Math.floor(s.x) !== 6 || s.z >= 2.2).toBe(true);
        expect(s.x).toBeLessThan(7);
      }
    }
  });

  test("falling onto a crate it lands on the top and rests there", () => {
    const p = new Particles(8);
    p.setWorld(yard);
    casing(p, 2.5, 2.5, 2, 0, 0, 0);
    const path = run(p, 4);
    const last = path[path.length - 1]!;
    expect(last.z).toBeCloseTo(0.95, 6);
    expect(last.resting).toBe(true);
  });

  test("hitting a crate's side low down, it bounces off instead of climbing it", () => {
    const p = new Particles(8);
    p.setWorld(yard);
    casing(p, 1.5, 2.5, 0.3, 4, 0, 0);
    const path = run(p, 3);
    for (const s of path) expect(Math.floor(s.x) === 2 && Math.floor(s.y) === 2 && s.z < 0.95).toBe(false);
  });

  test("under a covered roof it does not fly up through the roof", () => {
    const p = new Particles(8);
    p.setWorld(yard);
    casing(p, 4.5, 8.5, 1.5, 0, 0, 9);
    const path = run(p, 3);
    for (const s of path) expect(s.z).toBeLessThanOrEqual(PARTICLE_ROOF + 1e-6);
  });

  test("stamped particles report where they land, then die", () => {
    const p = new Particles(8);
    p.setWorld(yard);
    p.spawn({ x: 4.5, y: 4.5, z: 1.2, vx: 2, vy: 0, vz: 1, life: 5, size: 0.02, color: [0.3, 0, 0], gravity: 9.8, kind: LIT_KIND.Droplet, walls: true, stamp: true });
    run(p, 2);
    expect(p.count).toBe(0);
    const landed = p.takeLanded();
    expect(landed).toHaveLength(1);
    expect(landed[0]!.x).toBeGreaterThan(4.5);
    expect(landed[0]!.z).toBe(0);
    expect(p.takeLanded()).toHaveLength(0);
  });

  test("without a world, legacy floor bounces still work (sparks)", () => {
    const p = new Particles(8);
    p.spawn({ x: 1, y: 1, z: 0.5, vz: -3, life: 2, size: 0.02, color: [1, 1, 1], gravity: 6, bounce: true });
    run(p, 1);
    const s = p.peek(0)!;
    expect(s.z).toBeGreaterThanOrEqual(0.0099);
  });
});

describe("tracers and per-frame particles", () => {
  test("a tracer's head flies at its speed, stops at the end of the path, and the tail comes in", () => {
    const p = new Particles(8);
    p.spawnTracer({ x0: 0, y0: 0, z0: 1.2, x1: 8, y1: 0, z1: 0.8, speed: 80, tail: 2.4, width: 0.05, color: [3, 2, 1] });
    p.update(0.05);
    let b = p.batch();
    expect(b.count).toBe(1);
    expect(b.data[0]).toBeCloseTo(4, 5); // head at 80 m/s × 0.05 s
    expect(b.data[2]).toBeCloseTo(1.0, 5); // halfway down from the muzzle's height to the impact's
    expect(b.data[10]).toBeCloseTo(2.4, 5); // full tail behind it
    expect(b.data[11]! | 0).toBe(GLOW_KIND.Tracer);
    p.update(0.06);
    b = p.batch();
    expect(b.data[0]).toBeCloseTo(8, 5); // waits at the end
    expect(b.data[2]).toBeCloseTo(0.8, 5);
    expect(b.data[10]!).toBeLessThan(2.4);
    p.update(0.03);
    expect(p.count).toBe(0);
  });

  test("per-frame particles are drawn once, after the pool's", () => {
    const p = new Particles(4);
    p.spawn({ x: 1, y: 1, life: 1, size: 0.1, color: [1, 1, 1] });
    p.emit({ x: 5, y: 6, z: 0.5, size: 0.2, color: [1, 0.5, 0], alpha: 0.8, kind: GLOW_KIND.Glow });
    let b = p.batch();
    expect(b.count).toBe(2);
    expect(b.data[12]).toBe(5);
    expect(b.data[13]).toBe(6);
    b = p.batch();
    expect(b.count).toBe(1);
    for (let i = 0; i < MAX_FRAME_PARTICLES + 10; i++) p.emit({ x: 0, y: 0, z: 0, size: 1, color: [1, 1, 1], alpha: 1, kind: 0 });
    expect(p.batch().count).toBe(1 + MAX_FRAME_PARTICLES);
  });

  test("a plain particle fades in over a twelfth of its life and out over the last third (the motes' look)", () => {
    const p = new Particles(4);
    p.spawn({ x: 0, y: 0, life: 1.2, size: 0.1, color: [1, 1, 1], alpha: 1 });
    p.update(0.05);
    expect(p.batch().data[7]).toBeCloseTo(0.5, 4);
    p.update(0.75);
    expect(p.batch().data[7]).toBeCloseTo(1, 4);
    p.update(0.2);
    expect(p.batch().data[7]).toBeCloseTo(0.5, 4);
  });

  test("the kind survives the seed packed with it", () => {
    const p = new Particles(64);
    for (let i = 0; i < 50; i++) p.spawn({ x: 0, y: 0, life: 1, size: 0.1, color: [1, 1, 1], kind: LIT_KIND.Smoke });
    const b = p.batch();
    for (let i = 0; i < 50; i++) expect(Math.floor(b.data[i * 12 + 11]! + 0.001)).toBe(LIT_KIND.Smoke);
  });
});
