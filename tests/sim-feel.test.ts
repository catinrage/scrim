/**
 * Gun feel fixed after the final review (fix-sim): the Scattergun's kill
 * ranges, a semi-automatic click made during the cycle, the Sidearm's recoil
 * loop, and Q after a drop.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { falloffDamage } from "../src/sim/damage";
import { WEAPONS } from "../src/sim/weapons-data";
import { addAt, arm, cmd, of, rangeSim, runTicks } from "./sim-fixtures";

/** One still Scattergun shot from 3.5 m in, at an unarmoured soldier `d` m away (centre to centre): the damage it took. */
function scatterShot(d: number, shots = 1): { damage: number; pellets: number; dead: boolean } {
  const sim = rangeSim();
  const a = addAt(sim, 3.5, 4.5, { team: 0 });
  arm(a, "scattergun");
  const b = addAt(sim, 3.5 + d, 4.5, { team: 1, aim: Math.PI });
  const pump = Math.ceil((60 / WEAPONS.scattergun.rpm) * 64) + 1;
  const log = runTicks(sim, pump * shots, (i) => new Map([[a.id, cmd({ aimAngle: 0, buttons: i % pump === 0 ? BUTTON.Fire : 0 })]]));
  const hits = of(log, "hit");
  return { damage: hits.reduce((s, h) => s + h.damage, 0), pellets: hits.length, dead: !b.alive };
}

describe("the Scattergun: deadly close, useless far (PLAN §4)", () => {
  test("keeps 9 × 12 and full damage up to its falloff start", () => {
    const def = WEAPONS.scattergun;
    expect([def.damage, def.pellets]).toEqual([9, 12]);
    expect(falloffDamage(def, 0)).toBe(9);
    expect(falloffDamage(def, def.falloffStart!)).toBe(9);
    expect(falloffDamage(def, 10)).toBeLessThan(6);
    expect(falloffDamage(def, 20)).toBeLessThanOrEqual(2);
  });

  test("one still shot kills an unarmoured soldier at 1 to 4 m: all twelve pellets land", () => {
    for (const d of [1, 2, 3, 4]) {
      const r = scatterShot(d);
      expect({ d, pellets: r.pellets, dead: r.dead }).toEqual({ d, pellets: 12, dead: true });
    }
  });

  test("at 5–6 m it takes two pumps, and the second one kills", () => {
    for (const d of [5, 6]) {
      expect(scatterShot(d).dead).toBe(false);
      expect(scatterShot(d).damage).toBeGreaterThanOrEqual(50);
      expect(scatterShot(d, 2).dead).toBe(true);
    }
  });

  test("from 13 m (where bots stop firing it) a shot does next to nothing", () => {
    for (const d of [13, 16, 20]) expect(scatterShot(d).damage).toBeLessThanOrEqual(12);
  });
});
