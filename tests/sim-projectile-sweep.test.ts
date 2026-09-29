/**
 * What a projectile's path meets (foundation P4.2): the sweep of one straight
 * segment through the world (sim/projectiles/sweep.ts: walls by the one line
 * rule, a solid's top and the floor coming down, a covered roof from above
 * and its ceiling from below, thin stems and low props) and through bodies
 * (sim/world/bodies.ts: circles and boxes with their height bands), exactly,
 * whatever the segment's length.
 */
import { describe, expect, test } from "bun:test";
import { Rng } from "../src/core/rng";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";
import { COVERED_ROOF_HEIGHT, PROP_INFO } from "../src/sim/map-types";
import { sweepHit, sweepWorld } from "../src/sim/projectiles/sweep";
import { bodiesAlong, segmentEnters, type BodyHit } from "../src/sim/world/bodies";
import type { BodyShape } from "../src/sim/world/entity";
import { addAt, cmd, runTicks } from "./sim-fixtures";
import { DIAG_MAP, FIELD, PHYS_MAP } from "./sim-yards";
import { Sim } from "../src/sim/sim";
import { BUTTON } from "../src/sim/command";

const hit = sweepHit();
const sweep = (map: GameMap, a: readonly [number, number, number], b: readonly [number, number, number]) => (sweepWorld(map, a[0], a[1], a[2], b[0], b[1], b[2], hit) ? { ...hit } : null);

/** A yard with a palm (its trunk a stem) at (3.5, 2.5) and a barrel (a low prop, top 0.92 m) at (7.5, 2.5). */
const PROPS = new GameMap(parseMap({ id: "test-props", name: "Props", map: ["HHHHHHHHHHHH", "H.A........H", "H..P...o...H", "H.........BH", "HHHHHHHHHHHH"] }));

describe("the world along a segment", () => {
  test("a wall's face where it enters the tile below its top, with its normal and surface; off the map, at any height", () => {
    const wall = sweep(PHYS_MAP, [14.5, 6.5, 1], [17.5, 6.5, 1])!;
    expect(wall).toMatchObject({ what: "wall", nx: -1, ny: 0, nz: 0, x: 16, y: 6.5, z: 1 });
    expect(wall.f).toBeCloseTo(0.5, 12);
    // Above the tall wall (3 m) it flies on; the map's edge (past its border tiles, x 24) stops it however high.
    expect(sweep(PHYS_MAP, [14.5, 6.5, 3.5], [17.5, 6.5, 3.5])).toBeNull();
    expect(sweep(PHYS_MAP, [21.5, 6.5, 40], [30, 6.5, 40])).toMatchObject({ what: "wall", x: 24, nx: -1 });
  });

  test("over a low block at chest height, down onto its top, and down onto the floor", () => {
    expect(sweep(PHYS_MAP, [4.5, 4.5, 1.2], [10.5, 4.5, 1.2])).toBeNull();
    // The crate's top as the map stores it (heights are kept as float32).
    expect(sweep(PHYS_MAP, [7.5, 4.5, 2], [7.5, 4.5, 0.5])).toMatchObject({ what: "ground", z: PHYS_MAP.heightAt(7, 4), nz: 1, surface: "wood" });
    const floor = sweep(PHYS_MAP, [12.5, 12.5, 1], [13.5, 12.5, -1])!;
    expect(floor).toMatchObject({ what: "ground", z: 0, nz: 1, surface: "sand" });
    expect(floor.x).toBeCloseTo(13, 12);
    // A line coming down into the crate's side below its top meets the face, not the top.
    expect(sweep(PHYS_MAP, [4.5, 4.5, 0.8], [6.5, 4.5, 0.6])).toMatchObject({ what: "wall", x: 6, nx: -1 });
  });

  test("a covered roof from above, its ceiling from below, and over the arcade above it", () => {
    expect(sweep(PHYS_MAP, [5.5, 10.5, 3], [5.5, 10.5, 1])).toMatchObject({ what: "roof", z: COVERED_ROOF_HEIGHT, nz: 1 });
    expect(sweep(PHYS_MAP, [5.5, 10.5, 1], [5.5, 10.5, 3])).toMatchObject({ what: "ceiling", z: COVERED_ROOF_HEIGHT, nz: -1 });
    expect(sweep(PHYS_MAP, [12.5, 10.5, 2.6], [0.5, 10.5, 2.6])?.what).toBe("wall");
    expect(sweep(PHYS_MAP, [12.5, 10.5, 2.6], [2.5, 10.5, 2.6])).toBeNull();
  });

  test("a palm's trunk at any height; over a barrel at chest height, onto its top from above", () => {
    const trunk = sweep(PROPS, [1.5, 2.5, 1], [5.5, 2.5, 1])!;
    expect(trunk).toMatchObject({ what: "post", surface: "wood", nx: -1, ny: 0 });
    expect(trunk.x).toBeCloseTo(3.5 - PROP_INFO.palm.stem! * PROPS.data.props.find((p) => p.kind === "palm")!.scale, 9);
    expect(sweep(PROPS, [5.5, 2.5, 1.2], [9.5, 2.5, 1.2])).toBeNull();
    const barrel = PROPS.posts.find((p) => p.top < Infinity)!;
    expect(sweep(PROPS, [barrel.x, barrel.y, 2], [barrel.x, barrel.y, 0.2])).toMatchObject({ what: "post", z: barrel.top, nz: 1, surface: "metal" });
    // Into its side below the top.
    expect(sweep(PROPS, [5.5, 2.5, 0.5], [9.5, 2.5, 0.5])).toMatchObject({ what: "post", nx: -1, surface: "metal" });
  });

  test("never slips between two blocks that touch only at a corner, at any angle", () => {
    const starts: readonly (readonly [number, number])[] = [
      [3.5, 8.5],
      [2.3, 3.7],
      [8.02, 9.01],
    ];
    for (let i = 0; i < 360; i++) {
      const a = (i / 360) * Math.PI * 2;
      for (const [x, y] of starts) {
        const h = sweep(DIAG_MAP, [x, y, 1.2], [x + Math.cos(a) * 30, y + Math.sin(a) * 30, 1.2]);
        expect(h).not.toBeNull();
        // Just short of where it stopped, it is still in the start's half (y > x cells).
        const bx = h!.x - Math.cos(a) * 1e-6;
        const by = h!.y - Math.sin(a) * 1e-6;
        expect({ i, x, y, ok: Math.floor(by) > Math.floor(bx) }).toEqual({ i, x, y, ok: true });
      }
    }
  });

  test("a segment of any length meets the first wall it crosses (random segments against a tile walk)", () => {
    const rng = new Rng(0x5eed);
    for (let k = 0; k < 2000; k++) {
      const a: [number, number, number] = [rng.range(1, 23), rng.range(1, 13), rng.range(0.05, 3.2)];
      const b: [number, number, number] = [rng.range(-2, 26), rng.range(-2, 16), rng.range(-0.5, 3.5)];
      if (PHYS_MAP.heightAt(Math.floor(a[0]), Math.floor(a[1])) > a[2] || (PHYS_MAP.isCovered(Math.floor(a[0]), Math.floor(a[1])) && a[2] > COVERED_ROOF_HEIGHT)) continue;
      const h = sweep(PHYS_MAP, a, b);
      // Sampled finely, the segment before the hit is in the open everywhere: above every tile's top, on the map, and
      // never through a covered tile's roof inside that tile (over the arcade, entered from the side above it, is open).
      const end = h ? h.f : 1;
      let prev: { tx: number; ty: number; z: number } | null = null;
      for (let s = 0; s <= 400; s++) {
        const f = (end * s) / 400 - 1e-9;
        if (f < 0) continue;
        const x = a[0] + (b[0] - a[0]) * f;
        const y = a[1] + (b[1] - a[1]) * f;
        const z = a[2] + (b[2] - a[2]) * f;
        const tx = Math.floor(x);
        const ty = Math.floor(y);
        const roofed = prev !== null && prev.tx === tx && prev.ty === ty && PHYS_MAP.isCovered(tx, ty) && (prev.z - COVERED_ROOF_HEIGHT) * (z - COVERED_ROOF_HEIGHT) < -1e-12;
        const open = PHYS_MAP.inBounds(tx, ty) && z >= PHYS_MAP.heightAt(tx, ty) - 1e-6 && !roofed;
        if (!open) throw new Error(`segment ${k} passed a solid at f ${f} (${x}, ${y}, ${z}) before its hit ${JSON.stringify(h)}`);
        prev = { tx, ty, z };
      }
    }
  });
});

describe("bodies along a segment", () => {
  const out: BodyHit = { id: -1, f: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0 };
  const standing: BodyShape = { shape: "circle", r: 0.3, hw: 0, z0: 0, z1: 1.8, profile: "soldier" };

  test("a circle's side where the segment enters it within its band, with the normal; its top from above", () => {
    expect(segmentEnters(standing, 5, 5, 0, 2, 5, 1, 8, 5, 1, 0, out)).toBe(true);
    expect(out.f).toBeCloseTo(2.7 / 6, 12);
    expect(out).toMatchObject({ nx: -1, ny: 0, nz: 0, z: 1 });
    expect(segmentEnters(standing, 5, 5, 0, 5.1, 5, 4, 5.1, 5, 0, 0, out)).toBe(true);
    expect(out).toMatchObject({ nx: 0, ny: 0, nz: 1 });
    expect(out.z).toBeCloseTo(1.8, 12);
    // Over its head, and over a crouched body's (1.2 m) at 1.5 m.
    expect(segmentEnters(standing, 5, 5, 0, 2, 5, 2, 8, 5, 2, 0, out)).toBe(false);
    expect(segmentEnters({ ...standing, z1: 1.2 }, 5, 5, 0, 2, 5, 1.5, 8, 5, 1.5, 0, out)).toBe(false);
    // Padded by the projectile's radius: a graze 0.33 m off the centre strikes a 5 cm round.
    expect(segmentEnters(standing, 5, 5, 0, 2, 5.33, 1, 8, 5.33, 1, 0.05, out)).toBe(true);
  });

  test("not a body it starts inside of, nor one only past its end", () => {
    expect(segmentEnters(standing, 5, 5, 0, 5.1, 5, 1, 8, 5, 1, 0, out)).toBe(false);
    expect(segmentEnters(standing, 5, 5, 0, 2, 5, 1, 4, 5, 1, 0, out)).toBe(false);
  });

  test("a box turned by its heading: a face and its normal", () => {
    const hull: BodyShape = { shape: "box", r: 2, hw: 1, z0: 0, z1: 1.9, profile: "test" };
    // Heading north-east: from the south-east its right side.
    expect(segmentEnters(hull, 10, 10, Math.PI / 4, 12, 12 - 4, 1, 12 - 4, 12, 1, 0, out)).toBe(true);
    expect(out.nx).toBeCloseTo(Math.SQRT1_2, 9);
    expect(out.ny).toBeCloseTo(-Math.SQRT1_2, 9);
    expect(Math.hypot(out.x - 10, out.y - 10)).toBeGreaterThan(0.99);
    // From above onto its roof, and past its end.
    expect(segmentEnters(hull, 10, 10, 0.3, 10.5, 10, 5, 10.5, 10, 0, 0, out)).toBe(true);
    expect(out).toMatchObject({ nz: 1, z: 1.9 });
    expect(segmentEnters(hull, 10, 10, 0, 13, 10, 1, 14, 10, 1, 0, out)).toBe(false);
  });

  test("bodiesAlong: the first living soldier or standing body, through the hash; the fallen are passed", () => {
    const sim = new Sim(FIELD, { seed: 1 });
    const near = addAt(sim, 20.5, 10.5);
    const far = addAt(sim, 25.5, 10.5, { team: 1 });
    expect(bodiesAlong(sim, 10.5, 10.5, 1, 30.5, 10.5, 1, 0.02, out)).toBe(true);
    expect(out.id).toBe(near.id);
    near.alive = false;
    runTicks(sim, 1, () => new Map([[far.id, cmd({ buttons: BUTTON.Walk })]]));
    expect(bodiesAlong(sim, 10.5, 10.5, 1, 30.5, 10.5, 1, 0.02, out)).toBe(true);
    expect(out.id).toBe(far.id);
    expect(bodiesAlong(sim, 10.5, 12.5, 1, 30.5, 12.5, 1, 0.02, out)).toBe(false);
  });
});
