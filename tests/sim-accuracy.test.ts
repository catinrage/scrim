import { describe, expect, test } from "bun:test";
import { wrapAngle } from "../src/core/math";
import { BUTTON } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import { ACCURATE_SPEED_FRACTION, baseSpread, movingFactor, recoilAt, spreadCone } from "../src/sim/items/spread";
import type { HitscanAction } from "../src/sim/items/types";
import { WEAPONS } from "./weapons-view";
import { addAt, arm, cmd, hold, of, rangeSim, runTicks, type Logged } from "./sim-fixtures";

const fireOfItem = (id: string): HitscanAction => ITEMS.get(id).fire as HitscanAction;

const FIRE = cmd({ buttons: BUTTON.Fire });

function carbineSim(ids = 1) {
  const sim = rangeSim();
  const all = Array.from({ length: ids }, (_, i) => addAt(sim, 5.5, 2.5 + i * 2));
  for (const s of all) arm(sim, s, "carbine");
  return { sim, s: all[0]!, all };
}

/** Direction of each bullet ray. */
const bulletAngles = (log: readonly Logged[], id: number): number[] =>
  of(log, "bullet")
    .filter((e) => e.soldierId === id)
    .map((e) => Math.atan2(e.y1 - e.y0, e.x1 - e.x0));

describe("recoil patterns", () => {
  test("each shot follows the weapon's fixed pattern, plus a small seeded jitter", () => {
    const { sim, s } = carbineSim();
    const def = WEAPONS.carbine;
    const shots = of(hold(sim, s.id, FIRE, 3), "shot");
    expect(shots).toHaveLength(30);
    shots.forEach((e, k) => {
      expect(e.burst).toBe(k);
      const offset = wrapAngle(e.angle - 0);
      expect(Math.abs(offset - recoilAt(def, k))).toBeLessThanOrEqual(def.recoilJitter + 1e-12);
    });
    // The pattern climbs and the jitter is not zero.
    expect(recoilAt(def, 0)).toBe(0);
    expect(recoilAt(def, 8)).toBeGreaterThan(recoilAt(def, 2));
    expect(new Set(shots.map((e, k) => (e.angle - recoilAt(def, k)).toFixed(9))).size).toBeGreaterThan(1);
  });

  test("the pattern loops on its tail for long bursts", () => {
    const def = WEAPONS.carbine;
    const n = def.recoil.length;
    for (let k = n; k < 40; k++) expect(def.recoil).toContain(recoilAt(def, k));
    expect(recoilAt(def, 1000)).toBe(recoilAt(def, 1000));
  });

  test("shots are reproducible: same soldier and shot index give the same rays, whatever else happens", () => {
    const a = carbineSim();
    const b = carbineSim(2);
    const logA = hold(a.sim, a.s.id, FIRE, 2);
    const logB = runTicks(b.sim, 128, () => new Map(b.all.map((x) => [x.id, FIRE])));
    expect(bulletAngles(logB, b.s.id)).toEqual(bulletAngles(logA, a.s.id));
    // Another soldier's jitter is different.
    const other = bulletAngles(logB, b.all[1]!.id).map((x) => x.toFixed(9));
    expect(other).not.toEqual(bulletAngles(logA, a.s.id).map((x) => x.toFixed(9)));
  });

  test("a pause resets the burst: the next first shot is on target again", () => {
    const { sim, s } = carbineSim();
    hold(sim, s.id, FIRE, 0.5);
    expect(s.burst).toBeGreaterThan(3);
    hold(sim, s.id, cmd(), 0.6);
    expect(s.burst).toBe(0);
    const next = of(hold(sim, s.id, FIRE, 0.05), "shot");
    expect(next[0]!.burst).toBe(0);
    expect(Math.abs(next[0]!.angle)).toBeLessThanOrEqual(WEAPONS.carbine.recoilJitter);
  });
});

describe("spread", () => {
  test("grows by a fixed step per shot up to a cap, then recovers over time", () => {
    const { sim, s } = carbineSim();
    const def = WEAPONS.carbine;
    expect(spreadCone(s)).toBeCloseTo(def.spread.base, 12);
    // Shots land on ticks 1, 8, 14, 21, 27 at 600 rpm.
    expect(of(hold(sim, s.id, FIRE, 27 / 64), "shot")).toHaveLength(5);
    expect(s.spread).toBeCloseTo(5 * def.spread.perShot, 12);
    hold(sim, s.id, FIRE, 1);
    expect(s.spread).toBeCloseTo(def.spread.max, 12);
    hold(sim, s.id, cmd(), 0.25);
    expect(s.spread).toBeGreaterThan(0);
    expect(s.spread).toBeLessThan(def.spread.max);
    hold(sim, s.id, cmd(), 1);
    expect(s.spread).toBe(0);
    expect(spreadCone(s)).toBeCloseTo(def.spread.base, 12);
  });

  test("spamming the Sidearm costs accuracy; a steady rhythm keeps it", () => {
    const spam = rangeSim();
    const a = addAt(spam, 5.5, 4.5);
    arm(spam, a, "sidearm");
    runTicks(spam, 60, (i) => new Map([[a.id, cmd({ buttons: i % 10 === 0 ? BUTTON.Fire : 0 })]]));
    const calm = rangeSim();
    const b = addAt(calm, 5.5, 4.5);
    arm(calm, b, "sidearm");
    runTicks(calm, 60, (i) => new Map([[b.id, cmd({ buttons: i % 20 === 0 ? BUTTON.Fire : 0 })]]));
    expect(a.spread).toBeGreaterThan(b.spread + WEAPONS.sidearm.spread.perShot);
  });

  test("moving inaccuracy scales with speed: standing and walking are accurate, running is wild", () => {
    const { s } = carbineSim();
    const def = WEAPONS.carbine;
    const at = (speed: number) => {
      s.vx = speed;
      s.vy = 0;
      return spreadCone(s);
    };
    const run = def.runSpeed;
    expect(at(0)).toBeCloseTo(def.spread.base, 12);
    expect(at(run * 0.5)).toBeCloseTo(def.spread.base, 12);
    expect(at(run * ACCURATE_SPEED_FRACTION)).toBeCloseTo(def.spread.base, 12);
    const mid = at(run * 0.8);
    expect(mid).toBeGreaterThan(def.spread.base);
    expect(mid).toBeLessThan(def.spread.base + def.spread.moving);
    expect(at(run)).toBeCloseTo(def.spread.base + def.spread.moving, 12);
    expect(movingFactor(run * 0.9, run)).toBeGreaterThan(movingFactor(run * 0.7, run));
  });

  test("running and walking set the spread the next shot uses", () => {
    const { sim, s } = carbineSim();
    hold(sim, s.id, cmd({ moveX: 1 }), 0.4);
    expect(spreadCone(s)).toBeCloseTo(WEAPONS.carbine.spread.base + WEAPONS.carbine.spread.moving, 9);
    hold(sim, s.id, cmd({ moveX: -1, buttons: BUTTON.Walk }), 0.6);
    expect(spreadCone(s)).toBeCloseTo(WEAPONS.carbine.spread.base, 12);
  });

  test("bullets stay inside the spread cone around the shot direction", () => {
    const { sim, s } = carbineSim();
    hold(sim, s.id, cmd({ moveY: 1 }), 0.3);
    const cone = spreadCone(s);
    const log = runTicks(sim, 1, () => new Map([[s.id, cmd({ moveY: 1, buttons: BUTTON.Fire })]]));
    const shot = of(log, "shot")[0]!;
    const dev = Math.abs(wrapAngle(bulletAngles(log, s.id)[0]! - shot.angle));
    expect(dev).toBeLessThanOrEqual(cone);
    expect(dev).toBeGreaterThan(0);
  });

  test("the Longshot is perfect scoped and still, wild otherwise", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    arm(sim, s, "longshot");
    // Unscoped, its hip spread at the pointer's distance (the playtest round: a gamble, wider the farther it aims).
    expect(spreadCone(s)).toBeCloseTo(baseSpread(fireOfItem("longshot").spread, false, s.aimDist), 12);
    expect(spreadCone(s)).toBeGreaterThan(WEAPONS.longshot.spread.base);
    runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: BUTTON.Alt })]]));
    expect(s.scope).toBe(1);
    expect(spreadCone(s)).toBe(0);
    const log = runTicks(sim, 2, (i) => new Map([[s.id, cmd({ buttons: i === 1 ? BUTTON.Fire : 0 })]]));
    const shot = of(log, "shot")[0]!;
    expect(bulletAngles(log, s.id)[0]).toBeCloseTo(shot.angle, 12);
    s.vx = WEAPONS.longshot.runSpeed;
    expect(spreadCone(s)).toBeGreaterThan(0.1);
  });

  test("scoped and still, every Longshot shot at its full rate is perfect (the spread settles while the bolt cycles)", () => {
    const sim = rangeSim({ rules: { infiniteAmmo: true } });
    const s = addAt(sim, 5.5, 4.5);
    arm(sim, s, "longshot");
    runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: BUTTON.Alt })]]));
    // A fresh press every other tick: each shot leaves the moment the bolt allows.
    const log = runTicks(sim, 64 * 8, (i) => new Map([[s.id, cmd({ buttons: i % 2 === 1 ? BUTTON.Fire : 0 })]]));
    const shots = of(log, "shot");
    expect(shots.length).toBeGreaterThanOrEqual(5);
    for (const e of shots) {
      expect(e.spread).toBe(0);
      expect(e.angle).toBe(0);
    }
    for (const a of bulletAngles(log, s.id)) expect(a).toBeCloseTo(0, 12);
    // Unscoped, the same rhythm is still wild: at least the base spread on every shot.
    runTicks(sim, 2, (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Alt : 0 })]]));
    runTicks(sim, 2, (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Alt : 0 })]]));
    expect(s.scope).toBe(0);
    const wild = of(runTicks(sim, 64 * 4, (i) => new Map([[s.id, cmd({ buttons: i % 2 === 1 ? BUTTON.Fire : 0 })]])), "shot");
    for (const e of wild) expect(e.spread!).toBeGreaterThanOrEqual(WEAPONS.longshot.spread.base);
  });

  test("the Scattergun fans its 12 pellets across its cone", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    arm(sim, s, "scattergun");
    const cone = spreadCone(s);
    const log = runTicks(sim, 1, () => new Map([[s.id, FIRE]]));
    const shot = of(log, "shot")[0]!;
    const devs = bulletAngles(log, s.id).map((a) => wrapAngle(a - shot.angle));
    expect(devs).toHaveLength(12);
    for (const d of devs) expect(Math.abs(d)).toBeLessThanOrEqual(cone);
    expect(Math.max(...devs) - Math.min(...devs)).toBeGreaterThan(cone);
  });
});
