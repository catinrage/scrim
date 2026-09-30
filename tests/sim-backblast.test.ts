/**
 * The RPG's backblast (sim/items/backblast.ts): a cone of hot gas behind the
 * tube hurts and shoves whoever stands in it — enemies always, teammates as
 * friendly fire allows — but not what is in front, beside it, or behind a wall;
 * and a wall close behind the shooter throws it back at them (none from low
 * cover under the tube, or a wall past its reach).
 */
import { describe, expect, test } from "bun:test";
import { RPG7 } from "../src/sim/content/arsenal/launchers";
import { BUTTON } from "../src/sim/command";
import { deafness } from "../src/sim/damage/status";
import { coneShare } from "../src/sim/items/backblast";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { addAt, arm, cmd, of, runTicks, type Logged } from "./sim-fixtures";

/**
 * 60 × 24 yard: a tall block (x 10–11, y 3–6) to put your back to, a low crate row (x 30, y 3–6) under the tube, and
 * a tall wall (x 17, y 14–17) to hide behind. Open sand elsewhere.
 */
const YARD = parseMap({
  id: "test-backblast",
  name: "Backblast Yard",
  map: Array.from({ length: 24 }, (_, y) =>
    Array.from({ length: 60 }, (_, x) => {
      if (x === 0 || y === 0 || x === 59 || y === 23) return "H";
      if (x >= 10 && x <= 11 && y >= 3 && y <= 6) return "H";
      if (x === 30 && y >= 3 && y <= 6) return "x";
      if (x === 17 && y >= 14 && y <= 17) return "H";
      if (x === 2 && y === 20) return "A";
      if (x === 57 && y === 20) return "B";
      return ".";
    }).join(""),
  ),
});

function yard(friendlyFire = false): Sim {
  return new Sim(YARD, { seed: 3, rules: { infiniteAmmo: false, friendlyFire } });
}

/** `s` fires the RPG east (a fresh press) and the world runs a few ticks: every event. */
function fireEast(sim: Sim, s: Soldier, ticks = 3): Logged[] {
  arm(sim, s, RPG7.id);
  return runTicks(sim, ticks, (i) => new Map([[s.id, cmd({ aimAngle: 0, aimDist: 30, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
}

const hurt = (log: readonly Logged[], id: number): number => of(log, "hit").filter((e) => e.targetId === id).reduce((n, e) => n + e.damage, 0);

describe("the backblast cone", () => {
  test("hurts, shoves and deafens an enemy right behind the tube, less the further back, nothing past its length", () => {
    const sim = yard();
    const s = addAt(sim, 40.5, 12.5);
    const near = addAt(sim, 38.5, 12.5, { team: 1 });
    const mid = addAt(sim, 36.5, 12.6, { team: 1 });
    const far = addAt(sim, 32.5, 12.4, { team: 1 });
    const log = fireEast(sim, s);
    const bb = of(log, "backblast")[0]!;
    expect(bb).toMatchObject({ soldierId: s.id, item: RPG7.id, wall: -1, reflected: 0 });
    // Out of the back of the tube, as the rocket left it (its jitter included).
    expect(bb.angle).toBeCloseTo(Math.PI, 2);
    expect(hurt(log, near.id)).toBeGreaterThan(40);
    expect(hurt(log, mid.id)).toBeGreaterThan(10);
    expect(hurt(log, mid.id)).toBeLessThan(hurt(log, near.id));
    expect(hurt(log, far.id)).toBe(0);
    // Shoved back, away from the shooter (what is left of it two ticks of braking later); deafened.
    expect(near.vx).toBeLessThan(-2);
    expect(deafness(near)).toBeGreaterThan(0.2);
    // The shooter in the open: untouched.
    expect(hurt(log, s.id)).toBe(0);
    expect(s.hp).toBe(100);
  });

  test("nothing in front of the tube, beside it or outside the cone", () => {
    const sim = yard();
    const s = addAt(sim, 40.5, 12.5);
    const front = addAt(sim, 42.5, 14.5, { team: 1 });
    const beside = addAt(sim, 40.5, 14.5, { team: 1 });
    const wide = addAt(sim, 38.5, 15.5, { team: 1 });
    const log = fireEast(sim, s);
    for (const t of [front, beside, wide]) {
      expect(hurt(log, t.id)).toBe(0);
      expect(Math.hypot(t.vx, t.vy)).toBe(0);
    }
  });

  test("a teammate behind is shoved and deafened, hurt only with friendly fire", () => {
    for (const ff of [false, true]) {
      const sim = yard(ff);
      const s = addAt(sim, 40.5, 12.5);
      const mate = addAt(sim, 38.5, 12.5, { team: 0 });
      const log = fireEast(sim, s);
      expect({ ff, hurt: hurt(log, mate.id) > 30 }).toEqual({ ff, hurt: ff });
      expect(mate.vx).toBeLessThan(-2);
      expect(deafness(mate)).toBeGreaterThan(0.2);
    }
  });

  test("a wall between the tube and a soldier shields him", () => {
    const sim = yard();
    // The wall at x 17 (y 14–17) lies between the tube's end (~20.2) and the soldier at 16.2.
    const s = addAt(sim, 20.5, 15.5);
    const hidden = addAt(sim, 16.2, 15.5, { team: 1 });
    const log = fireEast(sim, s);
    expect(hurt(log, hidden.id)).toBe(0);
    expect(hidden.vx).toBe(0);
  });

  test("the cone's share: whole at its end on its axis, falling off along it and toward its edge", () => {
    expect(coneShare(0, 0, -1, 0, 0.4, 6, -0.3, 0, 0.3)).toBeCloseTo(1, 9);
    expect(coneShare(0, 0, -1, 0, 0.4, 6, -3.3, 0, 0.3)).toBeCloseTo(0.5, 9);
    expect(coneShare(0, 0, -1, 0, 0.4, 6, -6.4, 0, 0.3)).toBe(0);
    const axis = coneShare(0, 0, -1, 0, 0.4, 6, -3, 0, 0.3);
    const side = coneShare(0, 0, -1, 0, 0.4, 6, -3, 1.3, 0.3);
    expect(side).toBeGreaterThan(0);
    expect(side).toBeLessThan(axis);
    expect(coneShare(0, 0, -1, 0, 0.4, 6, 1, 0, 0.3)).toBe(0);
  });
});

describe("a wall behind the shooter", () => {
  test("right behind it throws the blast back: the shooter hurt, shoved forward and deafened", () => {
    const sim = yard();
    // Its back to the block's east face (x 12).
    const s = addAt(sim, 12.35, 4.5);
    const log = fireEast(sim, s);
    const bb = of(log, "backblast")[0]!;
    expect(bb.reflected).toBeGreaterThan(0.9);
    expect(bb.wall).toBeLessThan(0.1);
    expect(hurt(log, s.id)).toBeGreaterThan(45);
    expect(s.vx).toBeGreaterThan(3);
    expect(deafness(s)).toBeGreaterThan(0.5);
    // Its own RPG is the source: the kill feed shows it.
    expect(of(log, "hit").find((e) => e.targetId === s.id)).toMatchObject({ attackerId: s.id, source: RPG7.id, damageType: "explosive" });
  });

  test("two metres back throws a little of it back; four, none", () => {
    const two = yard();
    const s2 = addAt(two, 14.35, 4.5);
    const log2 = fireEast(two, s2);
    const r2 = of(log2, "backblast")[0]!.reflected;
    expect(r2).toBeGreaterThan(0.15);
    expect(r2).toBeLessThan(0.45);
    expect(hurt(log2, s2.id)).toBeGreaterThan(5);
    expect(hurt(log2, s2.id)).toBeLessThan(25);
    const four = yard();
    const s4 = addAt(four, 16.35, 4.5);
    const log4 = fireEast(four, s4);
    expect(of(log4, "backblast")[0]!.reflected).toBe(0);
    expect(hurt(log4, s4.id)).toBe(0);
    // The gas still reaches the wall along its axis (the client's cloud splashes off it).
    expect(of(log4, "backblast")[0]!.wall).toBeCloseTo(4, 1);
  });

  test("low cover under the tube does not throw it back (the gas goes over)", () => {
    const sim = yard();
    // Its back to the crate row at x 30 (0.95 m, under the tube at 1.2 m).
    const s = addAt(sim, 31.35, 4.5);
    const log = fireEast(sim, s);
    expect(of(log, "backblast")[0]!.reflected).toBe(0);
    expect(hurt(log, s.id)).toBe(0);
  });

  test("a bang every time: the backblast is announced with the launch, in that order", () => {
    const sim = yard();
    const s = addAt(sim, 40.5, 12.5);
    const log = fireEast(sim, s, 1);
    expect(log.filter((e) => ["shot", "launch", "backblast"].includes(e.type)).map((e) => e.type)).toEqual(["shot", "launch", "backblast"]);
    expect(of(log, "backblast")[0]!.x).toBeCloseTo(40.5 - 0.35, 6);
    expect(TICK_DT).toBeGreaterThan(0);
  });
});
