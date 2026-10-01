/**
 * Grenades against round things (PLAN §4 "they bounce off the walls"): the
 * props that block movement (barrels, palms, the well, racks, floodlights)
 * and bodies (soldiers, training dummies). A prop is an upright cylinder: a
 * grenade bounces off its side, flies over a short one and can land on its
 * top; a body is as tall as its stance (defect A25, tests/sim-body-tops.test.ts):
 * a throw below its top bounces off it, one arcing over its head passes.
 */
import { describe, expect, test } from "bun:test";
import { Rng } from "../src/core/rng";
import { BUTTON } from "../src/sim/command";
import { GameMap } from "../src/sim/game-map";
import { predictArc, type GrenadeBody } from "../src/sim/projectiles/motion-bounce";
import { launchAt, THROW } from "../src/sim/projectiles/throw";
import { PROP_TOP } from "../src/sim/projectiles/posts";
import { parseMap } from "../src/sim/map-parser";
import { PROP_INFO } from "../src/sim/map-types";
import { Sim } from "../src/sim/sim";
import { bodyTop } from "../src/sim/stance";
import type { Soldier } from "../src/sim/state";
import { SOLDIER_RADIUS } from "../src/sim/types";
import { addAt, cmd, hold, holdSlot, of, runTicks } from "./sim-fixtures";
import { body, fly, GRENADE, HE_BODY } from "./sim-yards";
import { grenades } from "./world-fixtures";

/** 20 × 9 sand yard: a barrel at (5.5, 2.5), a palm at (5.5, 4.5), the well at (5.5, 6.5), a dummy at (15.5, 6.5). */
const PROPS = parseMap({
  id: "test-props",
  name: "Props",
  map: [
    "HHHHHHHHHHHHHHHHHHHH",
    "H..................H",
    "H....o.............H",
    "H..................H",
    "H....P.............H",
    "H..................H",
    "H....O.........D...H",
    "H.A..............B.H",
    "HHHHHHHHHHHHHHHHHHHH",
  ],
});
const MAP = new GameMap(PROPS);
const BARREL = { x: 5.5, y: 2.5, r: PROP_INFO.barrel.block, top: PROP_TOP.barrel! };
const PALM = { x: 5.5, y: 4.5, r: PROP_INFO.palm.block };
const WELL = { x: 5.5, y: 6.5, r: PROP_INFO.well.block, top: PROP_TOP.well! };
const REACH = GRENADE.radius;

/** How deep the body is inside a round thing below its top (m; 0 or less: outside). */
const depth = (b: GrenadeBody, o: { x: number; y: number; r: number; top?: number }): number =>
  b.z < (o.top ?? Infinity) - 1e-6 ? o.r + REACH - Math.hypot(b.x - o.x, b.y - o.y) : 0;

describe("props", () => {
  test("a grenade rolling into a barrel bounces back off its side", () => {
    const b = body({ x: 2.5, y: 2.5, vx: 9 });
    let deepest = 0;
    const walls = fly(MAP, b, 4, (g) => (deepest = Math.max(deepest, depth(g, BARREL)))).filter((c) => c.kind === "wall");
    expect(walls[0]).toBeDefined();
    expect(walls[0]!.nx).toBeCloseTo(-1, 9);
    expect(walls[0]!.surface).toBe("metal");
    expect(deepest).toBeLessThan(1e-6);
    expect(b.resting).toBe(true);
    expect(b.x).toBeLessThan(BARREL.x - BARREL.r);
  });

  test("above a barrel's top a grenade flies over it; dropped onto it, it lands on the top", () => {
    const over = body({ x: 2.5, y: 2.5, z: 1.5, vx: 12 });
    const contacts = fly(MAP, over, 4);
    expect(contacts.filter((c) => c.kind === "wall")).toHaveLength(0);
    expect(over.x).toBeGreaterThan(BARREL.x + 1);

    const onto = body({ x: 5.5, y: 2.5, z: 2, vx: 0.2 });
    const floors = fly(MAP, onto, 4).filter((c) => c.kind === "floor");
    expect(floors[0]!.z).toBeCloseTo(BARREL.top, 9);
    expect(floors[0]!.surface).toBe("metal");
    expect(onto.resting).toBe(true);
    expect(onto.z).toBeCloseTo(BARREL.top, 9);
  });

  test("a grenade rolling across the well's top rolls off its rim and drops to the sand", () => {
    const b = body({ x: 5.5, y: 6.5, z: WELL.top, vx: 3 });
    const floors = fly(MAP, b, 4).filter((c) => c.kind === "floor");
    expect(floors[0]).toMatchObject({ z: 0, surface: "sand" });
    expect(floors[0]!.x).toBeGreaterThan(WELL.x + WELL.r);
    expect(b.resting).toBe(true);
    expect(b.z).toBe(0);
  });

  test("a full throw at a palm's trunk bounces off it at chest height", () => {
    const launch = launchAt(2.5, 4.5, 0, THROW.maxSpeed);
    const b = { ...launch };
    let deepest = 0;
    const walls = fly(MAP, b, 3, (g) => (deepest = Math.max(deepest, depth(g, PALM)))).filter((c) => c.kind === "wall");
    expect(walls[0]).toMatchObject({ surface: "wood" });
    expect(walls[0]!.z).toBeGreaterThan(1.2);
    expect(deepest).toBeLessThan(1e-6);
    expect(b.x).toBeLessThan(PALM.x);
  });

  test("never passes through a prop, at any angle and speed", () => {
    const rng = new Rng(7);
    for (let n = 0; n < 300; n++) {
      const o = [BARREL, PALM, WELL][n % 3]!;
      const a = rng.range(-Math.PI, Math.PI);
      const speed = rng.range(2, 60);
      // From 2.2 m away, straight at a point of the prop (it may graze it or hit it square).
      const aimAt = { x: o.x + rng.range(-o.r, o.r), y: o.y + rng.range(-o.r, o.r) };
      const x = o.x + Math.cos(a) * 2.2;
      const y = o.y + Math.sin(a) * 2.2;
      const d = Math.hypot(aimAt.x - x, aimAt.y - y);
      const b = body({ x, y, z: rng.range(0, 0.8), vx: ((aimAt.x - x) / d) * speed, vy: ((aimAt.y - y) / d) * speed, vz: rng.range(-1, 3) });
      fly(MAP, b, 3, (g) => {
        for (const p of [BARREL, PALM, WELL]) expect(depth(g, p)).toBeLessThan(1e-6);
        expect([g.x, g.y, g.z, g.vx, g.vy, g.vz].every(Number.isFinite)).toBe(true);
      });
    }
  });

  test("the predicted arc bounces off props exactly as the grenade will", () => {
    // Off-centre at the palm, so it glances off its trunk.
    const launch = launchAt(2.5, 3.5, Math.atan2(1, 3) + 0.05, THROW.maxSpeed);
    const arc = predictArc(MAP, launch, HE_BODY, 3);
    const b = { ...launch };
    const real: { x: number; y: number; z: number }[] = [{ x: b.x, y: b.y, z: b.z }];
    const contacts = fly(MAP, b, 3, (g) => real.push({ x: g.x, y: g.y, z: g.z }));
    expect(contacts.some((c) => c.kind === "wall" && c.surface === "wood")).toBe(true);
    expect(arc.points).toEqual(real);
  });
});

describe("bodies", () => {
  const sim = (): Sim => new Sim(PROPS, { seed: 3, rules: { infiniteAmmo: true, botsAi: false } });

  /** A hard throw along `aim` (aimed as far as a throw goes), straight at whoever stands in the way. */
  function throwAt(s: Sim, thrower: Soldier, aim: number): void {
    holdSlot(thrower, 3);
    thrower.drawTimer = 0;
    hold(s, thrower.id, cmd({ aimAngle: aim, aimDist: THROW.maxRange, buttons: BUTTON.Fire }), 0.3);
    runTicks(s, 1, () => new Map([[thrower.id, cmd({ aimAngle: aim, aimDist: THROW.maxRange })]]));
  }

  test("a grenade thrown at a soldier bounces off them, not off the thrower's own hand", () => {
    const s = sim();
    const thrower = addAt(s, 9.5, 2.5);
    const enemy = addAt(s, 12.5, 2.5, { team: 1, aim: Math.PI });
    throwAt(s, thrower, 0);
    const g = grenades(s)[0]!;
    let deepest = 0;
    const log = runTicks(s, 40, () => {
      deepest = Math.max(deepest, SOLDIER_RADIUS + REACH - Math.hypot(g.x - enemy.x, g.y - enemy.y));
      return new Map();
    });
    const first = of(log, "bounce")[0]!;
    expect(first).toMatchObject({ surface: "flesh" });
    expect(first.x).toBeGreaterThan(enemy.x - SOLDIER_RADIUS - REACH - 1e-6);
    expect(first.nx).toBeLessThan(-0.9);
    expect(deepest).toBeLessThan(1e-6);
    expect(g.x).toBeLessThan(enemy.x);
  });

  test("a standing training dummy stops a grenade too", () => {
    const s = sim();
    // Two metres from it: the throw is still under the dummy's top there (from 4 m it arcs over its head).
    const thrower = addAt(s, 13.5, 6.5);
    throwAt(s, thrower, 0);
    const log = runTicks(s, 30);
    expect(of(log, "bounce")[0]).toMatchObject({ surface: "cloth" });
    expect(grenades(s)[0]!.x).toBeLessThan(15.5);
  });

  test("a grenade in flight never goes through the soldiers it passes: over one in plan only above its top", () => {
    const rng = new Rng(11);
    for (let n = 0; n < 40; n++) {
      const s = sim();
      const thrower = addAt(s, 9.5, 4.5);
      const others = [addAt(s, 12 + rng.range(0, 3), 2 + rng.range(0, 5), { team: 1 }), addAt(s, 12 + rng.range(0, 3), 2 + rng.range(0, 5))];
      throwAt(s, thrower, rng.range(-0.8, 0.8));
      const g = grenades(s)[0]!;
      for (let t = 0; t < 60; t++) {
        runTicks(s, 1);
        for (const o of others) if (Math.hypot(g.x - o.x, g.y - o.y) <= SOLDIER_RADIUS + REACH - 1e-6) expect(g.z).toBeGreaterThanOrEqual(bodyTop(o) - 1e-6);
      }
    }
  });
});
