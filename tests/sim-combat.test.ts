import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { falloffDamage } from "../src/sim/damage/damage";
import { MUZZLE_DISTANCE } from "../src/sim/items/wielder";
import { DUMMY_DOWN_TIME, DUMMY_HEAL_DELAY } from "../src/sim/dummies";
import type { Sim } from "../src/sim/sim";
import { AIM_HEIGHT } from "../src/sim/types";
import { WEAPONS } from "../src/sim/weapons-data";
import { addAt, cmd, DUMMY_RANGE, hold, holdSlot, type Logged, of, rangeSim, runTicks } from "./sim-fixtures";
import { dummies } from "./world-fixtures";
import { zoned } from "./damage-fixtures";

const taps = (sim: Sim, id: number, n: number, aimAngle = 0): Logged[] =>
  runTicks(sim, n * 20, (i) => new Map([[id, cmd({ aimAngle, buttons: i % 20 === 0 ? BUTTON.Fire : 0 })]]));

describe("training dummies", () => {
  function range() {
    const sim = rangeSim({ map: DUMMY_RANGE });
    const s = addAt(sim, 5.5, 4.5);
    const [near, far] = dummies(sim);
    return { sim, s, near: near!, far: far! };
  }

  test("take hits and report the damage number, distance and hp left", () => {
    const { sim, s, near } = range();
    const h = of(taps(sim, s.id, 1), "hit")[0]!;
    expect(h).toMatchObject({ targetId: near.id, targetKind: "dummy", attackerId: s.id, source: "carbine" });
    expect(h.distance!).toBeCloseTo(6.7, 1);
    // The falloff damage in the zone the round struck (sim/damage/profiles.ts BODY_ZONES).
    expect(h.damage).toBe(zoned(falloffDamage(WEAPONS.carbine, h.distance!), h.zone));
    expect(h.hpLeft).toBe(near.maxHp - h.damage);
    expect(near.hp).toBe(h.hpLeft);
    expect(h.z).toBe(AIM_HEIGHT);
  });

  test("fall over at zero hp, let bullets through, then stand back up", () => {
    const { sim, s, near, far } = range();
    const log = taps(sim, s.id, 6);
    const deaths = of(log, "death").filter((d) => d.victimId === near.id);
    expect(deaths).toHaveLength(1);
    expect(deaths[0]).toMatchObject({ victimId: near.id, victimKind: "dummy", killerId: s.id });
    expect(near.resetTimer).toBeGreaterThan(0);
    expect(of(log, "hit").filter((e) => e.targetId === far.id).length).toBeGreaterThan(0);
    expect(s.kills).toBe(0);
    const after = runTicks(sim, Math.round((DUMMY_DOWN_TIME + 0.1) * 64));
    expect(of(after, "dummyReset").filter((e) => e.dummyId === near.id)).toHaveLength(1);
    expect(near.resetTimer).toBe(0);
    expect(near.hp).toBe(near.maxHp);
  });

  test("heal back to full when left alone", () => {
    const { sim, s, near } = range();
    taps(sim, s.id, 1);
    expect(near.hp).toBeLessThan(near.maxHp);
    runTicks(sim, Math.round((DUMMY_HEAL_DELAY + 0.1) * 64));
    expect(near.hp).toBe(near.maxHp);
  });
});

describe("bullets in the world", () => {
  test("a wall hit is an impact with its surface and normal, and the bullet ray ends there", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    const log = taps(sim, s.id, 1, -Math.PI / 2);
    const shot = of(log, "shot")[0]!;
    expect(shot).toMatchObject({ soldierId: s.id, weapon: "carbine", z: AIM_HEIGHT, burst: 0, mag: 29, tracer: true });
    expect(Math.hypot(shot.x - s.x, shot.y - s.y)).toBeGreaterThan(s.radius);
    const bullet = of(log, "bullet")[0]!;
    expect(bullet.end).toBe("wall");
    expect(Math.hypot(bullet.x0 - s.x, bullet.y0 - s.y)).toBeCloseTo(MUZZLE_DISTANCE, 9);
    expect(Math.hypot(bullet.x0 - shot.x, bullet.y0 - shot.y)).toBeLessThan(0.01);
    expect(bullet.y1).toBeCloseTo(1, 9);
    const imp = of(log, "impact")[0]!;
    expect(imp).toMatchObject({ soldierId: s.id, weapon: "carbine", surface: "stone", nx: 0, ny: 1, nz: 0 });
    expect(imp.x).toBeCloseTo(bullet.x1, 9);
    expect(imp.y).toBeCloseTo(1, 9);
    expect(imp.z).toBeGreaterThan(0);
    expect(imp.z).toBeLessThanOrEqual(AIM_HEIGHT);
  });

  test("a bullet passing close to a soldier makes them hear it whizz by", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    const near = addAt(sim, 15.5, 5.2, { team: 1 });
    const far = addAt(sim, 20.5, 7, { team: 1 });
    const log = taps(sim, s.id, 1);
    const w = of(log, "whizz");
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ soldierId: near.id, shooterId: s.id });
    expect(Math.abs(w[0]!.distance - 0.7)).toBeLessThan(0.1);
    expect(w[0]!.x).toBeCloseTo(15.5, 1);
    expect(near.hp).toBe(100);
    expect(far.hp).toBe(100);
  });

  test("the soldier who is hit does not also hear a whizz", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    addAt(sim, 12.5, 4.5, { team: 1 });
    const log = taps(sim, s.id, 1);
    expect(of(log, "hit")).toHaveLength(1);
    expect(of(log, "whizz")).toHaveLength(0);
  });
});

describe("knife", () => {
  function knifer(targetDx: number, targetDy = 0) {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    holdSlot(s, 2);
    const t = addAt(sim, 10.5 + targetDx, 4.5 + targetDy, { team: 1 });
    return { sim, s, t };
  }

  test("slash (fire) hits for 45 in front, stab (alt) for 65", () => {
    const a = knifer(0.9);
    const log = runTicks(a.sim, 1, () => new Map([[a.s.id, cmd({ buttons: BUTTON.Fire })]]));
    expect(of(log, "melee")[0]).toMatchObject({ soldierId: a.s.id, heavy: false, angle: 0 });
    expect(of(log, "hit")[0]).toMatchObject({ targetId: a.t.id, source: "knife", damage: 45 });
    const b = knifer(0.9);
    const log2 = runTicks(b.sim, 1, () => new Map([[b.s.id, cmd({ buttons: BUTTON.Alt })]]));
    expect(of(log2, "melee")[0]!.heavy).toBe(true);
    expect(of(log2, "hit")[0]).toMatchObject({ damage: WEAPONS.knife.altDamage });
    expect(b.t.hp).toBe(100 - 65);
  });

  test("misses behind, beside and out of reach", () => {
    for (const [dx, dy] of [[-0.9, 0], [0, 0.9], [1.6, 0]] as const) {
      const k = knifer(dx, dy);
      const log = runTicks(k.sim, 1, () => new Map([[k.s.id, cmd({ buttons: BUTTON.Fire })]]));
      expect(of(log, "melee")).toHaveLength(1);
      expect(of(log, "hit")).toHaveLength(0);
    }
  });

  test("slashes 150 per minute while held; stabs are slower", () => {
    const a = knifer(5);
    expect(of(hold(a.sim, a.s.id, cmd({ buttons: BUTTON.Fire }), 1), "melee")).toHaveLength(3);
    const b = knifer(5);
    expect(of(hold(b.sim, b.s.id, cmd({ buttons: BUTTON.Alt }), 1.5), "melee")).toHaveLength(2);
  });

  test("a knife against a wall strikes it", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 1.6);
    holdSlot(s, 2);
    const log = runTicks(sim, 1, () => new Map([[s.id, cmd({ aimAngle: -Math.PI / 2, buttons: BUTTON.Fire })]]));
    expect(of(log, "impact")[0]).toMatchObject({ weapon: "knife", ny: 1, surface: "stone" });
    expect(of(log, "shot")).toHaveLength(0);
  });
});
