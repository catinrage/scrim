/**
 * Roofs are surfaces (defects A2 and A12; plan M2.5: the one roof query, sim/roofs.ts): what is over a covered tile at
 * the roof's height or above comes down ON the roof — a grenade, a drone's bomb, a drone shot out of the sky — and what
 * is under it meets its ceiling. The projectile sweep, the bounce motion and the drone's fall ask the same query, so
 * they agree on where a roof is and what lands on it. (The mortar's rules — a shell bursts on a roof, nobody under it
 * is hurt — are tests/sim-mortar.test.ts.)
 */
import { describe, expect, test } from "bun:test";
import { Rng } from "../src/core/rng";
import { BUTTON } from "../src/sim/command";
import { DRONES } from "../src/sim/content";
import { bringDown, LEG } from "../src/sim/drone/drone";
import { dropArc } from "../src/sim/drone/drop";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";
import { COVERED_ROOF_HEIGHT } from "../src/sim/map-types";
import { stepGrenadeBody, type Contact } from "../src/sim/projectiles/motion-bounce";
import { bodyPost } from "../src/sim/projectiles/posts";
import { sweepHit, sweepWorld } from "../src/sim/projectiles/sweep";
import { groundUnder, NO_ROOF, overRoof, roofAt, ROOF_SURFACE } from "../src/sim/roofs";
import { ARCADE, droneSim, fly, flyFor, launchKit, pilotAt, WALL_X } from "./drone-fixtures";
import { addAt, of, runTicks } from "./sim-fixtures";
import { TICK_DT } from "../src/sim/types";
import { body, fly as flyBody, HE_BODY, PHYS_MAP } from "./sim-yards";

const ROOF = COVERED_ROOF_HEIGHT;
const QUAD = DRONES.get("quad");

/** The physics yard's covered strip (tiles x 1–9, y 9–11): is (x, y) over it? */
const overStrip = (x: number, y: number): boolean => PHYS_MAP.isCovered(Math.floor(x), Math.floor(y));

describe("the roof query", () => {
  test("a covered tile carries a roof at the roofs' height; an open tile, a tile off the map, none", () => {
    expect(roofAt(PHYS_MAP, 5, 10)).toBe(ROOF);
    expect(roofAt(PHYS_MAP, 12, 10)).toBe(NO_ROOF);
    expect(roofAt(PHYS_MAP, -3, 10)).toBe(NO_ROOF);
  });

  test("at the roof's height or above is over it; lower is under it; nothing is over no roof", () => {
    expect(overRoof(ROOF, ROOF)).toBe(true);
    expect(overRoof(ROOF, 9)).toBe(true);
    expect(overRoof(ROOF, ROOF - 1e-6)).toBe(false);
    expect(overRoof(ROOF, 0)).toBe(false);
    expect(overRoof(NO_ROOF, 9)).toBe(false);
  });

  test("what is over a roof comes down on it; what is under it, on the floor; a solid taller than the roof is its own ground", () => {
    expect(groundUnder(PHYS_MAP, 5, 10, 6)).toBe(ROOF);
    expect(groundUnder(PHYS_MAP, 5, 10, ROOF)).toBe(ROOF);
    expect(groundUnder(PHYS_MAP, 5, 10, 1.5)).toBe(0);
    // No roof: a crate's top, the floor.
    expect(groundUnder(PHYS_MAP, 7, 4, 6)).toBe(PHYS_MAP.heightAt(7, 4));
    expect(groundUnder(PHYS_MAP, 12, 10, 6)).toBe(0);
    // A covered tile whose own block stands taller than the roof (T: 3 m), and one under it (c: a crate).
    const map = new GameMap(parseMap({ id: "t", name: "t", map: ["HHHHH", "HATcH", "HHHHH"], legend: { T: { tile: { solid: "tall", covered: true } }, c: { tile: { solid: "low", wall: "crate", covered: true } } } }));
    expect(groundUnder(map, 2, 1, 6)).toBe(map.heightAt(2, 1));
    expect(groundUnder(map, 3, 1, 6)).toBe(ROOF);
    expect(groundUnder(map, 3, 1, 1.5)).toBe(map.heightAt(3, 1));
  });

  test("the sweep and the bounce motion come down on the same ground everywhere: the roof over a covered tile, the tile's own elsewhere", () => {
    const hit = sweepHit();
    let roofs = 0;
    for (let ty = 1; ty < PHYS_MAP.h - 1; ty++) {
      for (let tx = 1; tx < PHYS_MAP.w - 1; tx++) {
        const ground = groundUnder(PHYS_MAP, tx, ty, 8);
        expect(sweepWorld(PHYS_MAP, tx + 0.5, ty + 0.5, 8, tx + 0.5, ty + 0.5, -1, hit)).toBe(true);
        expect(hit.what).toBe(ground === ROOF ? "roof" : "ground");
        expect(hit.z).toBeCloseTo(ground, 12);
        const b = body({ x: tx + 0.5, y: ty + 0.5, z: 8 });
        const first = flyBody(PHYS_MAP, b, 3)[0]!;
        expect([tx, ty, first.kind, first.z]).toEqual([tx, ty, "floor", ground]);
        if (ground === ROOF) roofs++;
      }
    }
    expect(roofs).toBe(27);
  });
});

describe("the bounce motion and roofs", () => {
  test("a grenade coming down over a covered tile lands on the roof and comes to rest there", () => {
    const b = body({ x: 5.5, y: 10.5, z: 6 });
    const contacts = flyBody(PHYS_MAP, b, 5);
    expect(contacts[0]).toMatchObject({ kind: "floor", z: ROOF, nx: 0, ny: 0, nz: 1, surface: ROOF_SURFACE });
    expect(contacts.every((c) => c.kind === "floor")).toBe(true);
    expect(b.resting).toBe(true);
    expect([b.x, b.y, b.z]).toEqual([5.5, 10.5, ROOF]);
  });

  test("flying in over a roof's edge above its height, it flies on over the roof and lands on it (no wall in the air)", () => {
    const b = body({ x: 12.5, y: 10.5, z: 2.6, vx: -10 });
    const contacts = flyBody(PHYS_MAP, b, 5);
    expect(contacts[0]).toMatchObject({ kind: "floor", z: ROOF, nz: 1 });
    expect(contacts[0]!.x).toBeLessThan(10);
    expect(contacts.filter((c) => c.kind === "wall")).toEqual([]);
  });

  test("rolling off a roof's edge, it falls to the ground beyond and rests there", () => {
    const b = body({ x: 8.5, y: 10.5, z: ROOF, vx: 4 });
    let last = b.x;
    const contacts = flyBody(PHYS_MAP, b, 5, (g) => {
      // On the roof while it is over the strip, never under it.
      if (overStrip(g.x, g.y)) expect(g.z).toBe(ROOF);
      expect(g.x).toBeGreaterThanOrEqual(last);
      last = g.x;
    });
    expect(b.resting).toBe(true);
    expect(b.x).toBeGreaterThan(10);
    expect(b.z).toBe(0);
    expect(contacts.some((c) => c.kind === "floor" && c.z === 0 && c.surface === "sand")).toBe(true);
  });

  test("a wall-height pillar that reaches the roof is level with it: what rolls on the roof rolls on over the pillar", () => {
    // A covered strip (x 2–10) with a 2.2 m pillar in it (x 5), as an arcade's are; heights are stored as float32.
    const map = new GameMap(parseMap({ id: "t", name: "t", map: ["HHHHHHHHHHHH", "HA---#-----H", "H..........H", "HHHHHHHHHHHH"] }));
    expect(map.heightAt(5, 1)).not.toBe(ROOF);
    const b = body({ x: 2.5, y: 1.5, z: ROOF, vx: 6 });
    const contacts = flyBody(map, b, 5);
    expect(contacts.filter((c) => c.kind === "wall")).toEqual([]);
    expect(b.resting).toBe(true);
    expect(b.x).toBeGreaterThan(6);
    expect(b.z).toBe(ROOF);
  });

  test("under a roof it bounces off the ceiling and stays under it: it comes to rest on the floor, not on the roof", () => {
    const b = body({ x: 4.5, y: 10.5, z: 1.5, vx: 1, vz: 7 });
    let top = 0;
    const contacts = flyBody(PHYS_MAP, b, 5, (g) => (top = Math.max(top, g.z)));
    expect(contacts.some((c) => c.kind === "ceiling" && c.nz === -1 && c.z === ROOF)).toBe(true);
    expect(top).toBeLessThan(ROOF);
    expect(b.resting).toBe(true);
    expect(b.z).toBe(0);
  });

  test("what is over a roof does not meet what stands under it: a grenade rolling on the roof passes over a soldier in the arcade", () => {
    // A body under the strip's roof that stands taller than the roof (a gunner up in a hull's ring), in the grenade's way.
    const under = [bodyPost(6.5, 10.5, 0.29, 3, "flesh")];
    const roll = (z: number, vx: number) => {
      const b = body({ x: 3.5, y: 10.5, z, vx });
      const contacts: Contact[] = [];
      for (let i = 0; i < 64 * 4 && !b.resting; i++) stepGrenadeBody(PHYS_MAP, b, HE_BODY, TICK_DT, contacts, under);
      return { b, walls: contacts.filter((c) => c.kind === "wall") };
    };
    const over = roll(ROOF, 6.5);
    expect(over.walls).toEqual([]);
    expect(over.b.x).toBeGreaterThan(7);
    expect(over.b.z).toBe(ROOF);
    // Under the roof the same roll bounces back off the body.
    const below = roll(0, 6.5);
    expect(below.walls[0]).toMatchObject({ surface: "flesh" });
    expect(below.walls[0]!.nx).toBeCloseTo(-1, 9);
    expect(below.b.x).toBeLessThan(6.5);
  });

  test("a roof is never passed through, either way: launched from above it or from under it, at any angle and speed", () => {
    const rng = new Rng(20261001);
    for (let i = 0; i < 300; i++) {
      const under = i % 2 === 0;
      const a = rng.range(0, Math.PI * 2);
      const speed = rng.range(0, 25);
      const b = body({ x: rng.range(1.2, 9.8), y: rng.range(9.2, 11.8), z: under ? rng.range(0, ROOF - 0.01) : rng.range(ROOF, 8), vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, vz: rng.range(-12, 12) });
      // It left the strip's roof behind once it is out from over (or under) it: from then on it may be at any height.
      let left = false;
      flyBody(PHYS_MAP, b, 5, (g) => {
        left ||= !overStrip(g.x, g.y);
        if (left) return;
        if (under) expect(g.z).toBeLessThan(ROOF);
        else expect(g.z).toBeGreaterThanOrEqual(ROOF);
      });
      expect([i, Number.isFinite(b.x + b.y + b.z)]).toEqual([i, true]);
    }
  });
});

/** A drone flown up and held over (x, y), its pilot kneeling 6 m west of there in the open. */
function hoverAt(x: number, y: number) {
  const sim = droneSim({ rules: { botsAi: false } });
  const pilot = pilotAt(sim, x - 6, y, 0);
  const e = launchKit(sim, pilot);
  flyFor(sim, pilot, fly(pilot, 0, 0), 4);
  e.x = x;
  e.y = y;
  e.vx = 0;
  e.vy = 0;
  flyFor(sim, pilot, fly(pilot, 0, 0), 0.1);
  return { sim, pilot, e };
}

/** The middle of the arcade (tiles x 20–26, y 30–35). */
const MID = { x: (ARCADE.x0 + ARCADE.x1) / 2, y: (ARCADE.y0 + ARCADE.y1) / 2 } as const;
const overArcade = (x: number, y: number): boolean => x > ARCADE.x0 && x < ARCADE.x1 && y > ARCADE.y0 && y < ARCADE.y1;

describe("a drone's bomb over a roof (A2)", () => {
  test("let go over a covered tile, it lands on the roof and goes off there: the drone is unhurt, and so is whoever is under the roof", () => {
    const { sim, pilot, e } = hoverAt(MID.x, MID.y);
    const sheltered = [addAt(sim, MID.x, MID.y, { team: 1 }), addAt(sim, MID.x + 1.5, MID.y - 1, { team: 1 })];
    // The reticle: where it will strike.
    const arc = dropArc(sim.map, QUAD, e.x, e.y, e.z, e.vx, e.vy);
    expect(arc.struck).toBe(true);
    expect(arc.end.z).toBeCloseTo(ROOF, 1);
    const log = runTicks(sim, 64 * 3, (i) => new Map([[pilot.id, fly(pilot, 0, 0, i === 0 ? BUTTON.Fire : 0)]]));
    const booms = of(log, "explode");
    expect(booms).toHaveLength(1);
    const boom = booms[0]!;
    expect(overArcade(boom.x, boom.y)).toBe(true);
    expect(boom.z).toBeGreaterThanOrEqual(ROOF);
    expect(boom.z).toBeLessThan(ROOF + 0.05);
    expect([boom.x, boom.y, boom.z]).toEqual([arc.end.x, arc.end.y, arc.end.z]);
    // It fell from under the drone to the roof: about 1.2 s from 10 m.
    const drop = of(log, "drone").find((d) => d.what === "drop")!;
    expect((boom.at - drop.at) / 64).toBeGreaterThan(1);
    expect(e.mode).toBe("fly");
    expect(e.hp).toBe(QUAD.hp);
    for (const s of sheltered) expect([s.alive, s.hp]).toEqual([true, 100]);
  });

  test("let go while it drifts over the roof, it does not go off under the drone: it comes down on the roof further on", () => {
    const { sim, pilot, e } = hoverAt(ARCADE.x0 + 1.5, MID.y);
    e.vx = 2;
    const log = runTicks(sim, 64 * 3, (i) => new Map([[pilot.id, fly(pilot, 0, 0, i === 0 ? BUTTON.Fire : 0)]]));
    const [boom] = of(log, "explode");
    expect(boom).toBeDefined();
    expect(overArcade(boom!.x, boom!.y)).toBe(true);
    expect(boom!.x).toBeGreaterThan(ARCADE.x0 + 3);
    expect(boom!.z).toBeGreaterThanOrEqual(ROOF);
    expect(boom!.z).toBeLessThan(ROOF + 0.05);
    expect(e.mode).toBe("fly");
    expect(e.hp).toBe(QUAD.hp);
  });
});

describe("a drone's bomb over a roof with someone under it (A2)", () => {
  test("drifting over a soldier sheltering under the roof, it still comes down on the roof: it does not go off on him in mid-air", () => {
    const { sim, pilot, e } = hoverAt(ARCADE.x0 + 1.5, MID.y);
    // Right under its path, a metre and a half on.
    const sheltered = addAt(sim, ARCADE.x0 + 3, MID.y, { team: 1 });
    e.vx = 3;
    const log = runTicks(sim, 64 * 3, (i) => new Map([[pilot.id, fly(pilot, 0, 0, i === 0 ? BUTTON.Fire : 0)]]));
    const [boom] = of(log, "explode");
    expect(boom).toBeDefined();
    expect(boom!.x).toBeGreaterThan(sheltered.x + 1);
    expect(boom!.z).toBeGreaterThanOrEqual(ROOF);
    expect(boom!.z).toBeLessThan(ROOF + 0.05);
    expect([e.mode, e.hp]).toEqual(["fly", QUAD.hp]);
    expect([sheltered.alive, sheltered.hp]).toEqual([true, 100]);
  });
});

describe("a downed drone over a roof (A12)", () => {
  test("from whatever height it falls, it breaks on the arcade's roof and lies there: never through it", () => {
    for (let h = QUAD.minAlt; h <= QUAD.maxAlt; h += 0.37) {
      const { sim, e } = hoverAt(MID.x, MID.y);
      e.z = h;
      bringDown(sim, e, "down");
      expect(e.mode).toBe("fall");
      const log = runTicks(sim, 64 * 4);
      expect([h, e.mode, e.z]).toEqual([h, "wreck", ROOF + LEG * 0.5]);
      expect(of(log, "drone").filter((d) => d.what === "crash")).toHaveLength(1);
    }
  });

  test("beside the roof it falls to the floor; over a wall, onto the wall's top", () => {
    const open = hoverAt(ARCADE.x0 - 2.5, MID.y);
    bringDown(open.sim, open.e, "down");
    runTicks(open.sim, 64 * 4);
    expect([open.e.mode, open.e.z]).toEqual(["wreck", LEG * 0.5]);
    const wall = hoverAt(WALL_X + 1.5, MID.y);
    bringDown(wall.sim, wall.e, "down");
    runTicks(wall.sim, 64 * 4);
    expect([wall.e.mode, wall.e.z]).toEqual(["wreck", wall.sim.map.heightAt(WALL_X + 1, Math.floor(MID.y)) + LEG * 0.5]);
  });
});
