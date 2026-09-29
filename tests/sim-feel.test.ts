/**
 * Gun feel fixed after the final review (fix-sim): the Scattergun's kill
 * ranges, a semi-automatic click made during the cycle, the Sidearm's recoil
 * loop, and Q after a drop.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { falloffDamage } from "../src/sim/damage/damage";
import { RECOIL_TAIL, recoilAt } from "../src/sim/items/spread";
import { WEAPONS } from "../src/sim/weapons-data";
import { addAt, arm, cmd, handSlot, lastSlot, of, rangeSim, runTicks, setBelt, setLastSlot, slotItem } from "./sim-fixtures";

/** One still Scattergun shot from 3.5 m in, at an unarmoured soldier `d` m away (centre to centre): the damage it took. */
function scatterShot(d: number, shots = 1): { damage: number; pellets: number; dead: boolean } {
  const sim = rangeSim();
  const a = addAt(sim, 3.5, 4.5, { team: 0 });
  arm(sim, a, "scattergun");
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

  test("one still shot kills an unarmoured soldier at 1 to 4 m: the pellets land (the last pass the body once it falls)", () => {
    for (const d of [1, 2, 3, 4]) {
      const r = scatterShot(d);
      expect({ d, landed: r.pellets >= 9, dead: r.dead }).toEqual({ d, landed: true, dead: true });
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
    // A sixth of a life at most, pellets through the centre (×1.25) included.
    for (const d of [13, 16, 20]) expect(scatterShot(d).damage).toBeLessThanOrEqual(16);
  });
});

/** Shots of a soldier clicking Fire: held `holdTicks` of every `period` ticks, for `ticks` ticks. */
function clicking(gun: "sidearm" | "longshot", period: number, holdTicks: number, ticks: number): number[] {
  const sim = rangeSim({ rules: { infiniteAmmo: true } });
  const s = addAt(sim, 5.5, 4.5, { aim: -Math.PI / 2 });
  arm(sim, s, gun);
  const log = runTicks(sim, ticks, (i) => new Map([[s.id, cmd({ aimAngle: -Math.PI / 2, buttons: i % period < holdTicks ? BUTTON.Fire : 0 })]]));
  return of(log, "shot").map((e) => e.at);
}

describe("semi-automatic and bolt triggers keep a click made during the cycle (CS-style)", () => {
  const cycle = (gun: "sidearm" | "longshot") => Math.round((60 / WEAPONS[gun].rpm) * 64);

  test("a Sidearm click during the cycle, still held when it ends, fires then", () => {
    // Press (tick 0), release (1), press again at tick 4 and hold: the second round goes as soon as the gun has cycled.
    const sim = rangeSim({ rules: { infiniteAmmo: true } });
    const s = addAt(sim, 5.5, 4.5);
    arm(sim, s, "sidearm");
    const log = runTicks(sim, 40, (i) => new Map([[s.id, cmd({ aimAngle: -Math.PI / 2, buttons: i === 0 || i >= 4 ? BUTTON.Fire : 0 })]]));
    const at = of(log, "shot").map((e) => e.at);
    expect(at).toHaveLength(2);
    expect(at[1]! - at[0]!).toBeLessThanOrEqual(cycle("sidearm") + 1);
  });

  test("clicking faster than the cycle never fires slower than clicking at it", () => {
    const rate = (period: number, holdTicks: number) => clicking("sidearm", period, holdTicks, 128).length;
    const atCycle = rate(11, 5);
    for (const [period, holdTicks] of [[8, 4], [8, 5], [9, 4], [10, 4], [10, 5]] as const) {
      expect(rate(period, holdTicks)).toBeGreaterThanOrEqual(atCycle);
    }
    // Never faster than 400 rpm, and still one round per click (holding never makes it automatic).
    for (const [period, holdTicks] of [[8, 4], [9, 4], [10, 5]] as const) {
      const shots = clicking("sidearm", period, holdTicks, 128);
      for (let i = 1; i < shots.length; i++) expect(shots[i]! - shots[i - 1]!).toBeGreaterThanOrEqual(cycle("sidearm") - 1);
      expect(shots.length).toBeLessThanOrEqual(Math.ceil(128 / period));
    }
    expect(clicking("sidearm", 1000, 128, 128)).toHaveLength(1);
  });

  test("the Longshot: a click while the bolt is worked fires once the bolt is home, if still held", () => {
    const shots = clicking("longshot", 90, 60, 180);
    // Clicks at 0 and 90 (held to 150): the second round waits for the 1.5 s bolt, then goes at once.
    expect(shots).toHaveLength(2);
    expect(shots[1]! - shots[0]!).toBeLessThanOrEqual(cycle("longshot") + 1);
    // A click let go with most of the bolt still to work is spent, as a released click is (CS)...
    const sim = rangeSim({ rules: { infiniteAmmo: true } });
    const s = addAt(sim, 5.5, 4.5);
    arm(sim, s, "longshot");
    const fire = (from: number, to: number) => (i: number) => i === 0 || (i >= from && i < to);
    const run = (on: (i: number) => boolean) =>
      of(runTicks(sim, 150, (i) => new Map([[s.id, cmd({ aimAngle: -Math.PI / 2, buttons: on(i) ? BUTTON.Fire : 0 })]])), "shot").length;
    expect(run(fire(40, 45))).toBe(1);
    // ...but a quick click in the bolt's last moment still goes (let go within TRIGGER_BUFFER of its end).
    arm(sim, s, "longshot");
    s.fireCooldown = 0;
    expect(run(fire(cycle("longshot") - 4, cycle("longshot") - 2))).toBe(2);
  });

  test("a press held through the draw is spent: no shot when the gun comes up", () => {
    const sim = rangeSim({ rules: { infiniteAmmo: true } });
    const s = addAt(sim, 5.5, 4.5);
    arm(sim, s, "sidearm");
    s.drawTimer = 0.3;
    expect(of(runTicks(sim, 60, () => new Map([[s.id, cmd({ aimAngle: -Math.PI / 2, buttons: BUTTON.Fire })]])), "shot")).toHaveLength(0);
  });
});

describe("recoil and switching", () => {
  test("a long Sidearm spam loops the pattern's tail, never the first shot's zero", () => {
    const def = WEAPONS.sidearm;
    expect(recoilAt(def, 0)).toBe(0);
    for (let k = 1; k < 40; k++) expect(recoilAt(def, k)).toBeGreaterThan(0);
    // Patterns longer than the tail loop their last RECOIL_TAIL entries, as before.
    const carbine = WEAPONS.carbine;
    const n = carbine.recoil.length;
    for (let k = n; k < n + 12; k++) expect(recoilAt(carbine, k)).toBe(carbine.recoil[n - RECOIL_TAIL + ((k - n) % RECOIL_TAIL)]!);
  });

  test("Q after dropping the primary with G toggles between the sidearm and the knife", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5, { primary: "carbine" });
    const tick = (buttons: number) => runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons })]]));
    tick(BUTTON.Drop);
    expect(slotItem(s, 0)).toBeNull();
    expect(handSlot(s)).toBe(1);
    tick(0);
    const q1 = of(tick(BUTTON.Last), "switch");
    expect(q1.map((e) => e.to)).toEqual(["knife"]);
    const q2 = of(tick(BUTTON.Last), "switch");
    expect(q2.map((e) => e.to)).toEqual(["sidearm"]);
  });

  test("with no grenades left, the slot left by a drop never becomes Q's target", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5, { primary: "carbine" });
    setBelt(s, { he: 0, flash: 0, smoke: 0 });
    setLastSlot(s, 3);
    runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: BUTTON.Drop })]]));
    expect(handSlot(s)).toBe(1);
    expect(lastSlot(s)).toBe(2);
  });
});
