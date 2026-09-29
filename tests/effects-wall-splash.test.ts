/**
 * Blood on the wall behind a body (effects track): the pure geometry of the
 * spray (client/wall-splash.ts, wall-splash-marks.ts) — which wall and which
 * face it marks, where on it, how far behind the body still counts, the
 * one 2.5D height rule for low blocks, the pattern stretched by a slanting
 * shot, drips and the pool at the wall's foot — and the stamps it becomes
 * (client/systems/effects-wall-blood.ts).
 */
import { describe, expect, test } from "bun:test";
import { DRIED, DRY_STEPS, WALL_BLOOD, blowScale, splashStamps } from "../src/client/systems/effects-wall-blood";
import { SPLASH, arriving, exitPoint, planSplash, type SplashHit, type SplashLook, type SplashPattern } from "../src/client/wall-splash";
import { lookOf } from "../src/client/looks";
import { footOf, planDrips } from "../src/client/wall-splash-marks";
import { DECAL_KIND } from "../src/render/decals";
import { FACE_SIDE } from "../src/render/face-layout";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";
import { AIM_HEIGHT, SOLDIER_RADIUS } from "../src/sim/types";

/**
 * 20 × 16 yard: a wall (2.2 m, x 5–9, y 2), a low wall (0.95 m, x 5–9, y 6),
 * a tall block (3 m, x 11–14, y 8), a low wall (x 5–8, y 11) with a wall two
 * tiles behind it (x 5–8, y 13).
 */
const MAP = new GameMap(
  parseMap({
    id: "splash-test",
    name: "splash",
    map: [
      "HHHHHHHHHHHHHHHHHHHH",
      "H..................H",
      "H....#####.........H",
      "H..................H",
      "H..................H",
      "H..................H",
      "H....nnnnn.........H",
      "H..................H",
      "H..........HHHH....H",
      "H..A...........B...H",
      "H..................H",
      "H....nnnn..........H",
      "H..................H",
      "H....####..........H",
      "H..................H",
      "HHHHHHHHHHHHHHHHHHHH",
    ],
  }),
);

const NORTH = -Math.PI / 2;
const SOUTH = Math.PI / 2;
/** A gun's exit-wound spray, from its look. */
const splashLook = (gun: string): SplashLook => lookOf(gun)!.gun!.splash;
const carbine = splashLook("carbine");

/** A blow travelling along `angle` into a body standing at (x, y): it enters on the near side, at chest height. */
function hitAt(x: number, y: number, angle: number, z = AIM_HEIGHT): SplashHit {
  return { x: x - Math.cos(angle) * SOLDIER_RADIUS, y: y - Math.sin(angle) * SOLDIER_RADIUS, z, angle, bodyX: x, bodyY: y, bodyR: SOLDIER_RADIUS };
}

/** A fixed random sequence. */
function seq(): () => number {
  let i = 0;
  return () => ((i++ * 0.6180339887 + 0.13) % 1);
}

const main = (hit: SplashHit, reach?: number): SplashPattern => planSplash(MAP, hit, carbine, reach)!.patterns[0]!;

describe("where the spray leaves the body", () => {
  test("the far side of the body along the blow", () => {
    const e = exitPoint(hitAt(7.5, 3.45, NORTH));
    expect(e.x).toBeCloseTo(7.5, 6);
    expect(e.y).toBeCloseTo(3.45 - SOLDIER_RADIUS, 2);
    // Off centre, the chord is shorter.
    const graze = exitPoint({ x: 7.3, y: 3.45 + 0.2, z: 1.2, angle: NORTH, bodyX: 7.5, bodyY: 3.45, bodyR: SOLDIER_RADIUS });
    expect(graze.y).toBeGreaterThan(3.45 - 0.3);
  });
});

describe("which wall and which face", () => {
  test("a body shot against a wall: the face it faces, where the line meets it, at the line's height", () => {
    const p = main(hitAt(7.5, 3.45, NORTH));
    expect(p.side).toBe(FACE_SIDE.PosY);
    expect(p.plane).toBe(3);
    expect(p.cu).toBeCloseTo(7.5, 6);
    // Chest height, a hair lower: the spray falls a little on its way.
    expect(p.cz).toBeLessThan(AIM_HEIGHT);
    expect(p.cz).toBeGreaterThan(AIM_HEIGHT - 0.05);
    expect(p.behind).toBeCloseTo(0.15, 2);
    expect(p.share).toBeGreaterThan(0.95);
    expect(p.zMin).toBe(-1);
    expect(p.faces.map((f) => [f.tx, f.ty, f.side])).toContainEqual([7, 2, FACE_SIDE.PosY]);
    for (const f of p.faces) {
      expect(f.bottom).toBe(0);
      expect(f.top).toBeCloseTo(2.2, 5);
      expect(f.z1).toBeLessThanOrEqual(f.top);
    }
  });

  test("a tall block takes it the same way, and no wall's top ever does", () => {
    const plan = planSplash(MAP, hitAt(12.5, 7.55, SOUTH), carbine)!;
    expect(plan.patterns[0]!.side).toBe(FACE_SIDE.NegY);
    expect(plan.patterns[0]!.plane).toBe(8);
    expect(plan.patterns[0]!.faces.every((f) => f.top === 3)).toBe(true);
    expect(plan.tops).toHaveLength(0);
    expect(planSplash(MAP, hitAt(7.5, 3.45, NORTH), carbine)!.tops).toHaveLength(0);
  });

  test("a face is marked only where it shows: past the wall's end there is none", () => {
    // Shot square at the wall's west end: the pattern spills past it, where there is no face.
    const p = main(hitAt(5.2, 3.45, NORTH));
    expect(p.faces.every((f) => f.tx >= 5 && f.tx <= 9)).toBe(true);
  });

  test("a pattern over the join of two faces is stamped on both, continuous across it", () => {
    const hit = hitAt(8, 3.45, NORTH);
    const p = main(hit);
    const a = p.faces.find((f) => f.tx === 7)!;
    const b = p.faces.find((f) => f.tx === 8)!;
    expect(a.u1).toBe(1);
    expect(b.u0).toBe(0);
    const stamps = splashStamps(MAP, hit, "carbine", 1, seq(), WALL_BLOOD)!.now.filter((s) => s.kind === DECAL_KIND.FaceSpatter);
    const cu = (tx: number) => stamps.find((s) => s.face!.tx === tx)!.face!.p[0]!;
    // Each face gets the same pattern in its own coordinates: one face over, its centre one metre across.
    expect(cu(7) - cu(8)).toBeCloseTo(1, 9);
  });
});

describe("how far behind the body counts", () => {
  test("a wall right behind takes it all; one beyond reach nothing", () => {
    expect(planSplash(MAP, hitAt(7.5, 5.4, NORTH), carbine)).toBeNull();
    const near = main(hitAt(7.5, 3.45, NORTH));
    const far = main(hitAt(7.5, 4.8, NORTH));
    expect(far.behind).toBeGreaterThan(1.3);
    expect(arriving(near.behind)).toBe(1);
    expect(arriving(far.behind)).toBeGreaterThan(0);
    expect(arriving(far.behind)).toBeLessThan(0.6);
    expect(arriving(SPLASH.reach)).toBe(0);
    // Farther, the spray has spread wider.
    expect(far.radius).toBeGreaterThan(near.radius * 2);
  });

  test("a farther wall gets fewer drops, no core and less mist", () => {
    const at = (y: number) => splashStamps(MAP, hitAt(7.5, y, NORTH), "carbine", 1, seq(), WALL_BLOOD)!.now.find((s) => s.kind === DECAL_KIND.FaceSpatter)!.face!.p;
    const near = at(3.45);
    const far = at(4.6);
    expect(far[6]!).toBeLessThan(near[6]!);
    expect(far[9]!).toBeLessThan(near[9]! * 0.2);
    expect(far[8]!).toBeLessThan(near[8]!);
  });
});

describe("the height rule for low blocks", () => {
  test("chest-high spray passes over a low wall's face and comes down on its top", () => {
    const plan = planSplash(MAP, hitAt(7.5, 5.62, SOUTH), carbine)!;
    expect(plan.patterns.some((p) => p.plane === 6)).toBe(false);
    expect(plan.tops.length).toBeGreaterThan(3);
    for (const t of plan.tops) {
      expect(t.z).toBeCloseTo(0.95, 5);
      expect(Math.floor(t.y)).toBe(6);
    }
    // Stamped on that top, never on the floor under it or on a wall's top.
    const floor = splashStamps(MAP, hitAt(7.5, 5.62, SOUTH), "carbine", 1, seq(), WALL_BLOOD)!.now.filter((s) => !s.face);
    expect(floor.length).toBeGreaterThan(0);
    for (const s of floor) expect(s.z).toBeCloseTo(0.95, 5);
  });

  test("a line below a low block's top marks its face", () => {
    const p = main(hitAt(7.5, 5.62, SOUTH, 0.7));
    expect(p.side).toBe(FACE_SIDE.NegY);
    expect(p.plane).toBe(6);
    expect(p.cz).toBeLessThan(0.95);
    expect(p.faces.every((f) => f.top < 1)).toBe(true);
  });

  test("a nearer low wall shadows the foot of the wall behind it", () => {
    // Beyond the usual reach so the wall two tiles behind the low wall is met.
    const plan = planSplash(MAP, hitAt(6.5, 10.62, SOUTH), carbine, 3)!;
    const wall = plan.patterns.find((p) => p.plane === 13)!;
    expect(wall).toBeDefined();
    // The line from the spray over the low wall's far edge (y 12, 0.95 m) meets the wall (y 13) higher up.
    const shadow = 1.2 + (0.95 - 1.2) * ((13 - 10.92) / (12 - 10.92));
    expect(wall.zMin).toBeGreaterThan(shadow - 0.3);
    expect(wall.zMin).toBeLessThan(shadow + 0.3);
    expect(plan.tops.length).toBeGreaterThan(0);
  });
});

describe("the pattern's shape", () => {
  test("a slanting shot stretches it along the way it flew", () => {
    const square = main(hitAt(7.5, 3.45, NORTH));
    const slant = main(hitAt(7.5, 3.45, NORTH + 0.7));
    expect(Math.abs(square.cu - square.fu)).toBeLessThan(1e-6);
    // It flew east: its centre lies east of the foot of its source, the stretch E = travel / distance > 1.
    expect(slant.cu).toBeGreaterThan(slant.fu + 0.05);
    expect(Math.hypot(slant.dist, slant.cu - slant.fu) / slant.dist).toBeGreaterThan(1.1);
  });

  test("the Longshot tears out more than the carbine, a pellet only a fine spray", () => {
    const at = (gun: "carbine" | "longshot" | "scattergun") => splashStamps(MAP, hitAt(7.5, 3.45, NORTH), gun, 1, seq(), WALL_BLOOD)!;
    const [carbineStamp, longshot, pellet] = [at("carbine"), at("longshot"), at("scattergun")];
    const spatter = (s: typeof carbineStamp) => s.now.find((x) => x.kind === DECAL_KIND.FaceSpatter)!.face!.p;
    expect(spatter(longshot)[6]!).toBeGreaterThan(spatter(carbineStamp)[6]! * 1.5);
    expect(spatter(longshot)[5]!).toBeGreaterThan(spatter(carbineStamp)[5]!);
    expect(spatter(pellet)[6]!).toBeLessThan(spatter(carbineStamp)[6]! / 4);
    expect(spatter(pellet)[9]!).toBeLessThan(spatter(carbineStamp)[9]!);
    expect(longshot.drips.length).toBeGreaterThan(carbineStamp.drips.length);
  });

  test("the blow's force scales it: falloff at range lessens it, god mode's zero counts as full", () => {
    expect(blowScale("carbine", 34, 0)).toBe(1);
    expect(blowScale("carbine", 17, 0)).toBe(0.5);
    expect(blowScale("carbine", 17, 17)).toBe(1);
    expect(blowScale("carbine", 0, 0)).toBe(1);
    expect(blowScale("longshot", 400, 0)).toBe(1.25);
  });
});

describe("drips and the pool at the wall's foot", () => {
  test("drips start on the pattern's faces and run down to the face's bottom at most", () => {
    const p = main(hitAt(7.5, 3.45, NORTH));
    const drips = planDrips(p, splashLook("longshot"), 1, seq());
    expect(drips.length).toBeGreaterThanOrEqual(splashLook("longshot").drips[0]);
    for (const d of drips) {
      expect(p.faces).toContain(d.face);
      expect(d.u).toBeGreaterThanOrEqual(0);
      expect(d.u).toBeLessThanOrEqual(1);
      expect(d.top).toBeLessThan(d.face.top);
      expect(d.top).toBeGreaterThan(d.face.bottom);
      expect(d.bottom).toBe(d.face.bottom);
      expect(d.length).toBeGreaterThan(0);
    }
  });

  test("the pool lies on the floor at the wall's foot, under the pattern", () => {
    const p = main(hitAt(7.5, 3.45, NORTH));
    const foot = footOf(p)!;
    expect(foot.z).toBe(0);
    expect(foot.x).toBeCloseTo(7.5, 6);
    expect(foot.y).toBeGreaterThan(3);
    expect(foot.y).toBeLessThan(3.05);
    expect(MAP.groundAt(foot.x, foot.y)).toBe(0);
    const s = splashStamps(MAP, hitAt(7.5, 3.45, NORTH), "carbine", 1, seq(), WALL_BLOOD)!;
    expect(s.foot?.kind).toBe(DECAL_KIND.BloodFoot);
    expect(s.foot?.z).toBe(0);
  });
});

describe("drying", () => {
  test("blood dries to about half its red, browner, and marks made out of sight show dry", () => {
    const by = DRY_STEPS.reduce((k, s) => k * s.by[0], 1);
    expect(by).toBeGreaterThan(0.4);
    expect(by).toBeLessThan(0.6);
    expect(DRIED[0]).toBeCloseTo(WALL_BLOOD[0] * by, 9);
    // Browner: red falls further than green.
    expect(DRIED[1] / DRIED[0]).toBeGreaterThan(WALL_BLOOD[1] / WALL_BLOOD[0]);
    for (let i = 1; i < DRY_STEPS.length; i++) expect(DRY_STEPS[i]!.at).toBeGreaterThan(DRY_STEPS[i - 1]!.at);
  });
});
