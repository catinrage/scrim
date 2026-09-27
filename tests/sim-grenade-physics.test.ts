import { describe, expect, test } from "bun:test";
import { Rng } from "../src/core/rng";
import { TEST_YARD } from "../src/maps/test-yard";
import { GameMap } from "../src/sim/game-map";
import { GRENADE, predictArc, stepGrenadeBody, THROW, throwLaunch, type Contact, type GrenadeBody } from "../src/sim/grenade-physics";
import { parseMap } from "../src/sim/map-parser";
import { COVERED_ROOF_HEIGHT } from "../src/sim/map-types";
import { TICK_DT } from "../src/sim/types";
import { body, DIAG_MAP, fly, insideSolid, PHYS_MAP } from "./sim-yards";

const G = GRENADE.gravity;
const CRATE_TOP = PHYS_MAP.heightAt(7, 4);

/**
 * Step tick by tick until a contact of `kind` happens. Returns it with the
 * body as it was before that tick; `b` is left as it is after that tick.
 */
function stepUntil(map: GameMap, b: GrenadeBody, kind: Contact["kind"], seconds = 5): { contact: Contact; before: GrenadeBody } | null {
  for (let tick = 0; tick < seconds * 64; tick++) {
    const before = { ...b };
    const contacts: Contact[] = [];
    stepGrenadeBody(map, b, TICK_DT, contacts);
    const contact = contacts.find((c) => c.kind === kind);
    if (contact) return { contact, before };
  }
  return null;
}

describe("grenade flight", () => {
  test("free flight follows the exact parabola", () => {
    const b = body({ x: 12.5, y: 2.5, z: 1.5, vx: 3, vy: 0.5, vz: 4 });
    expect(fly(PHYS_MAP, b, 0.5)).toHaveLength(0);
    const t = 0.5;
    expect(b.x).toBeCloseTo(12.5 + 3 * t, 9);
    expect(b.y).toBeCloseTo(2.5 + 0.5 * t, 9);
    expect(b.z).toBeCloseTo(1.5 + 4 * t - (G * t * t) / 2, 9);
    expect(b.vz).toBeCloseTo(4 - G * t, 9);
  });

  test("a throw leaves at the plan's speeds and angles, plus the thrower's velocity", () => {
    const still = throwLaunch({ x: 5, y: 5, vx: 0, vy: 0, aim: 0.3 }, false);
    expect(Math.hypot(still.vx, still.vy, still.vz)).toBeCloseTo(14, 9);
    expect((Math.atan2(still.vz, Math.hypot(still.vx, still.vy)) * 180) / Math.PI).toBeCloseTo(18, 9);
    expect(Math.atan2(still.vy, still.vx)).toBeCloseTo(0.3, 9);
    expect(still).toMatchObject({ x: 5, y: 5, z: THROW.full.height, resting: false });
    const lob = throwLaunch({ x: 5, y: 5, vx: 0, vy: 0, aim: 0 }, true);
    expect(Math.hypot(lob.vx, lob.vy, lob.vz)).toBeCloseTo(7, 9);
    expect((Math.atan2(lob.vz, lob.vx) * 180) / Math.PI).toBeCloseTo(35, 9);
    expect(lob.z).toBeLessThan(still.z);
    // A full throw clears low walls but never a 2.2 m wall.
    const peak = still.z + still.vz ** 2 / (2 * G);
    expect(peak).toBeGreaterThan(0.95 + 1);
    expect(peak).toBeLessThan(PHYS_MAP.heightAt(16, 5) - 0.8);
    expect(peak).toBeLessThan(2.2);
    const running = throwLaunch({ x: 5, y: 5, vx: 4, vy: -1, aim: 0.3 }, false);
    expect(running.vx - still.vx).toBeCloseTo(4 * THROW.inherit, 9);
    expect(running.vy - still.vy).toBeCloseTo(-1 * THROW.inherit, 9);
    expect(running.vz).toBe(still.vz);
  });
});

describe("wall bounces", () => {
  test("off a face the normal speed is reversed and halved, the sliding speed keeps (1 - friction)", () => {
    // Toward the west wall (face at x = 1) at 10 m/s, sliding south at 4 m/s.
    const b = body({ x: 3, y: 2.5, z: 1.2, vx: -10, vy: 4 });
    const hit = stepUntil(PHYS_MAP, b, "wall")!;
    expect(hit.contact).toMatchObject({ kind: "wall", nx: 1, ny: 0, nz: 0, surface: "stone" });
    expect(hit.contact.x).toBeCloseTo(1, 9);
    expect(hit.contact.speed).toBeCloseTo(10, 9);
    expect(b.vx).toBeCloseTo(10 * GRENADE.wallRestitution, 9);
    expect(b.vy).toBeCloseTo(4 * (1 - GRENADE.wallFriction), 9);
    expect(GRENADE.wallRestitution).toBeCloseTo(0.5, 1);
  });

  test("the angle out follows tan(out) = (1 - friction) / restitution × tan(in), at any angle in", () => {
    for (const deg of [5, 20, 35, 50, 65, 80]) {
      const a = (deg * Math.PI) / 180;
      // Reach the west face within 0.08 s; `a` is measured from the face's normal.
      const b = body({ x: 1 + 8 * Math.cos(a) * 0.08, y: 6.5, z: 1.5, vx: -8 * Math.cos(a), vy: -8 * Math.sin(a) });
      expect(stepUntil(PHYS_MAP, b, "wall")).not.toBeNull();
      const out = Math.atan2(-b.vy, b.vx);
      expect(out).toBeCloseTo(Math.atan(((1 - GRENADE.wallFriction) / GRENADE.wallRestitution) * Math.tan(a)), 9);
    }
  });

  test("a wall bounce leaves the vertical speed to gravity alone", () => {
    const b = body({ x: 3, y: 6.5, z: 1.8, vx: -12, vz: 1 });
    const hit = stepUntil(PHYS_MAP, b, "wall")!;
    expect(b.vz).toBeCloseTo(hit.before.vz - G * TICK_DT, 9);
  });

  test("crate faces bounce, with the crate's surface; above its top a grenade flies over", () => {
    const low = body({ x: 3.5, y: 4.5, z: 0.5, vx: 9 });
    const hit = stepUntil(PHYS_MAP, low, "wall")!;
    expect(hit.contact).toMatchObject({ nx: -1, ny: 0, surface: "wood" });
    expect(hit.contact.x).toBeCloseTo(6, 9);
    expect(low.vx).toBeLessThan(0);
    const high = body({ x: 3.5, y: 4.5, z: 2, vx: 12, vz: 1 });
    expect(fly(PHYS_MAP, high, 0.5)).toHaveLength(0);
    expect(high.x).toBeGreaterThan(9);
  });
});

describe("floor bounces", () => {
  test("a dropped grenade hops back to drop × restitution², each impact softer, then rests", () => {
    const b = body({ x: 12.5, y: 2.5, z: 2 });
    const heights: number[] = [];
    const floors = fly(PHYS_MAP, b, 5, (g) => heights.push(g.z)).filter((c) => c.kind === "floor");
    expect(floors[0]).toMatchObject({ kind: "floor", nx: 0, ny: 0, nz: 1, z: 0, surface: "sand" });
    expect(floors[0]!.speed).toBeCloseTo(Math.sqrt(2 * G * 2), 9);
    expect(GRENADE.floorRestitution).toBeCloseTo(0.35, 2);
    const hop = Math.max(...heights.slice(floors[0]!.tick, floors[1]!.tick - 1));
    expect(hop).toBeCloseTo(2 * GRENADE.floorRestitution ** 2, 3);
    for (let i = 1; i < floors.length; i++) expect(floors[i]!.speed).toBeLessThan(floors[i - 1]!.speed);
    expect(b.resting).toBe(true);
    expect(b.z).toBe(0);
    expect([b.vx, b.vy, b.vz]).toEqual([0, 0, 0]);
  });

  test("the floor takes sliding speed by Coulomb friction: μ(1 + e) × impact speed", () => {
    const b = body({ x: 4.5, y: 1.5, z: 1, vx: 6 });
    const hit = stepUntil(PHYS_MAP, b, "floor")!;
    const vin = Math.sqrt(2 * G * 1);
    expect(hit.contact.speed).toBeCloseTo(vin, 9);
    expect(b.vx).toBeCloseTo(6 - GRENADE.floorFriction * (1 + GRENADE.floorRestitution) * vin, 9);
  });

  test("friction never turns a grenade around", () => {
    const b = body({ x: 12.5, y: 1.5, z: 2, vx: 0.4 });
    stepUntil(PHYS_MAP, b, "floor");
    expect(b.vx).toBeGreaterThanOrEqual(0);
  });
});

describe("crates and low walls", () => {
  test("a grenade dropped on a crate lands on its top (wood) and rests there", () => {
    const b = body({ x: 7.5, y: 4.5, z: 2.2, vx: 0.3 });
    const floors = fly(PHYS_MAP, b, 6).filter((c) => c.kind === "floor");
    expect(floors[0]!.z).toBeCloseTo(CRATE_TOP, 9);
    expect(floors[0]!.surface).toBe("wood");
    expect(b.resting).toBe(true);
    expect(b.z).toBeCloseTo(CRATE_TOP, 9);
    expect(Math.floor(b.x)).toBe(7);
  });

  test("a grenade rolling off a crate's edge falls, lands on the sand beyond and rests there", () => {
    const b = body({ x: 6.5, y: 4.5, z: CRATE_TOP, vx: 6 });
    const floors = fly(PHYS_MAP, b, 8).filter((c) => c.kind === "floor");
    expect(floors[0]).toMatchObject({ z: 0, surface: "sand" });
    expect(floors[0]!.x).toBeGreaterThan(9);
    expect(b.resting).toBe(true);
    expect(b.z).toBe(0);
    expect(b.x).toBeGreaterThan(9);
  });

  test("a grenade rolling along the floor into a crate bounces back off its face", () => {
    const b = body({ x: 3.5, y: 4.5, z: 0, vx: 9 });
    const walls = fly(PHYS_MAP, b, 4).filter((c) => c.kind === "wall");
    expect(walls[0]).toMatchObject({ nx: -1, surface: "wood" });
    expect(b.resting).toBe(true);
    expect(b.x).toBeLessThan(6);
    expect(b.z).toBe(0);
  });
});

describe("covered roofs", () => {
  test("under a roof a grenade bounces off the ceiling instead of flying through it", () => {
    const b = body({ x: 4.5, y: 10.5, z: 1.5, vx: 1, vz: 7 });
    let top = 0;
    const contacts = fly(PHYS_MAP, b, 3, (g) => (top = Math.max(top, g.z)));
    expect(contacts.some((c) => c.kind === "ceiling" && c.nz === -1)).toBe(true);
    expect(top).toBeLessThanOrEqual(COVERED_ROOF_HEIGHT + 1e-9);
  });

  test("flying into a covered strip above its roof hits the roof's edge", () => {
    const b = body({ x: 12.5, y: 10.5, z: 2.6, vx: -10 });
    const hit = stepUntil(PHYS_MAP, b, "wall")!;
    expect(hit.contact).toMatchObject({ nx: 1, ny: 0 });
    expect(hit.contact.x).toBeCloseTo(10, 9);
  });
});

describe("no tunnelling", () => {
  /** Far above any throw (14 m/s plus a running thrower). */
  const FAST = 60;

  test("never passes a one-tile wall", () => {
    for (let i = 0; i <= 40; i++) {
      const a = -0.85 + (1.7 * i) / 40;
      for (const z of [0.4, 1.4, 2.5]) {
        const b = body({ x: 14.5, y: 6.5, z, vx: FAST * Math.cos(a), vy: FAST * Math.sin(a) });
        let prevX = b.x;
        fly(PHYS_MAP, b, 0.08, (g) => {
          expect(insideSolid(PHYS_MAP, g)).toBe(false);
          // East of the wall only by going round its ends (y < 4 or y > 10).
          if (g.x > 16 && prevX < 16) expect(g.y < 4 || g.y > 10).toBe(true);
          prevX = g.x;
        });
      }
    }
  });

  test("never slips between two blocks that touch only at a corner", () => {
    const starts: readonly (readonly [number, number])[] = [
      [3.5, 8.5],
      [2.3, 3.7],
      [8.02, 9.01],
    ];
    for (let i = 0; i < 90; i++) {
      const a = (i / 90) * Math.PI * 2;
      for (const [x, y] of starts) {
        const b = body({ x, y, z: 1.2, vx: FAST * Math.cos(a), vy: FAST * Math.sin(a), vz: 2 });
        fly(DIAG_MAP, b, 3, (g) => {
          expect(insideSolid(DIAG_MAP, g)).toBe(false);
          expect(Math.floor(g.y)).toBeGreaterThan(Math.floor(g.x));
        });
      }
    }
  });

  test("at speed, exactly through a corner: the tip of a block, an inside corner, a face beside the corner", () => {
    // 60 m/s per axis moves 0.234375 m per sub-step: the centre crosses the corner point exactly, far from it before.
    const tip = body({ x: 2 - 0.234375 * 0.5, y: 5 + 0.234375 * 0.5, z: 1, vx: FAST, vy: -FAST });
    const t = stepUntil(DIAG_MAP, tip, "wall")!;
    expect([t.contact.x, t.contact.y]).toEqual([3, 4]);
    expect(t.contact.nx).toBeCloseTo(-Math.SQRT1_2, 12);
    expect(t.contact.ny).toBeCloseTo(Math.SQRT1_2, 12);
    expect(tip.vx).toBeLessThan(0);
    expect(tip.vy).toBeGreaterThan(0);
    // Cell (3, 4) of the diagonal room has blocks right of it and above it: straight back out.
    const inside = body({ x: 3.53125, y: 4.46875, z: 1, vx: FAST, vy: -FAST });
    const i = stepUntil(DIAG_MAP, inside, "wall")!;
    expect([i.contact.x, i.contact.y]).toEqual([4, 4]);
    expect(inside.vx).toBeLessThan(0);
    expect(inside.vy).toBeGreaterThan(0);
    // The corner (16, 5) of the tall wall: the wall is on the x side only, so it is its west face.
    const face = body({ x: 15.53125, y: 4.53125, z: 1, vx: FAST, vy: FAST });
    const f = stepUntil(PHYS_MAP, face, "wall")!;
    expect(f.contact).toMatchObject({ x: 16, y: 5, nx: -1, ny: 0 });
    expect(face.vx).toBeLessThan(0);
    expect(face.vy).toBeGreaterThan(0);
  });

  test("a grenade aimed exactly at the tip of a block bounces back", () => {
    // From (2, 5) along (1, -1): exactly through (3, 4), the corner of block (3, 3).
    const b = body({ x: 2, y: 5, z: 1, vx: 10, vy: -10 });
    const hit = stepUntil(DIAG_MAP, b, "wall")!;
    expect(hit.contact.x).toBeCloseTo(3, 12);
    expect(hit.contact.y).toBeCloseTo(4, 12);
    expect(b.vx * hit.contact.nx + b.vy * hit.contact.ny).toBeGreaterThan(0);
    expect(Math.floor(b.y)).toBeGreaterThan(Math.floor(b.x));
  });
});

describe("coming to rest", () => {
  const yard = new GameMap(parseMap(TEST_YARD));

  const clearOfSolids = (x: number, y: number): boolean => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (yard.isSolid(Math.floor(x + dx * 0.35), Math.floor(y + dy * 0.35))) return false;
    return true;
  };

  test("every throw in the test yard comes to rest, never inside a wall, with finite numbers", () => {
    const rng = new Rng(99);
    for (let n = 0; n < 160; n++) {
      let x = 0;
      let y = 0;
      do {
        x = rng.range(1.4, yard.w - 1.4);
        y = rng.range(1.4, yard.h - 1.4);
      } while (!clearOfSolids(x, y));
      const b = throwLaunch({ x, y, vx: rng.range(-5, 5), vy: rng.range(-5, 5), aim: rng.range(-Math.PI, Math.PI) }, rng.chance(0.4));
      fly(yard, b, 20, (g) => {
        expect(insideSolid(yard, g)).toBe(false);
        expect([g.x, g.y, g.z, g.vx, g.vy, g.vz].every(Number.isFinite)).toBe(true);
      });
      expect(b.resting).toBe(true);
      expect(b.z).toBeCloseTo(yard.heightAt(Math.floor(b.x), Math.floor(b.y)), 6);
    }
  });

  test("a resting grenade stays put", () => {
    const b = body({ x: 12.5, y: 2.5, z: 0.5 });
    fly(PHYS_MAP, b, 3);
    expect(b.resting).toBe(true);
    const snapshot = { ...b };
    stepGrenadeBody(PHYS_MAP, b, TICK_DT, []);
    expect(b).toEqual(snapshot);
  });
});

describe("predictArc", () => {
  test("is exactly the path the grenade will fly, bounces included", () => {
    const launch = throwLaunch({ x: 3.5, y: 7.5, vx: 0, vy: 0, aim: -0.55 }, false);
    const arc = predictArc(PHYS_MAP, launch, 4);
    const b = { ...launch };
    const real: { x: number; y: number; z: number }[] = [{ x: b.x, y: b.y, z: b.z }];
    const contacts = fly(PHYS_MAP, b, 4, (g) => real.push({ x: g.x, y: g.y, z: g.z }));
    expect(arc.points).toEqual(real);
    expect(arc.bounces.length).toBeGreaterThan(0);
    expect(arc.bounces).toEqual(contacts.filter((c) => c.speed >= GRENADE.quietImpact).map(({ tick: _tick, ...c }) => c));
    expect(arc.rested).toBe(b.resting);
    expect(arc.end).toEqual(real[real.length - 1]!);
  });

  test("stops once the grenade rests, and leaves the launch body alone", () => {
    const launch = throwLaunch({ x: 12.5, y: 2.5, vx: 0, vy: 0, aim: 0 }, true);
    const copy = { ...launch };
    const arc = predictArc(PHYS_MAP, launch, 30);
    expect(launch).toEqual(copy);
    expect(arc.rested).toBe(true);
    expect(arc.points.length).toBeLessThan(30 * 64);
  });
});
