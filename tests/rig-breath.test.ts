/**
 * Idle breathing (client/rig/breath.ts): a soldier standing still breathes —
 * millimetres of chest, well under a degree of gun sway, a weight shift or a
 * glance now and then — out of step with the others, slower and smaller
 * crouched, a little heavier after a run, fading in after 0.4 s of stillness
 * and out as soon as it moves. Cosmetic: the rig only.
 */
import { describe, expect, test } from "bun:test";
import { createActions } from "../src/client/rig/actions";
import { BREATH, breathPose, createBreath, handsBusy, stepBreath, type Breath, type BreathInput, type BreathPose } from "../src/client/rig/breath";
import { SoldierRig, type RigInput } from "../src/client/rig/rig";

const DT = 1 / 60;

/** Breathe for `seconds` with `inp`'s idle, run and crouch from `t0`; call `each` every frame. */
function breathe(b: Breath, seconds: number, o: Partial<BreathInput> & { t0?: number }, each?: (p: BreathPose, t: number) => void): number {
  const out = breathPose();
  const inp: BreathInput = { dt: DT, time: 0, idle: true, run: 0, crouch: 0, seed: 0.37, ...o };
  const n = Math.round(seconds / DT);
  let t = o.t0 ?? 0;
  for (let i = 0; i < n; i++) {
    t += DT;
    inp.time = t;
    stepBreath(b, inp, out);
    each?.(out, t);
  }
  return t;
}

/** Breaths a minute of a breathing soldier (upward zero crossings of the chest's lift over `seconds`). */
function rate(seed: number, o: Partial<BreathInput> = {}, seconds = 60): number {
  const b = createBreath();
  const t0 = breathe(b, 3, { seed, ...o });
  let last = 0;
  let ups = 0;
  breathe(b, seconds, { seed, t0, ...o }, (p) => {
    if (last < 0 && p.lift >= 0) ups++;
    last = p.lift;
  });
  return (ups * 60) / seconds;
}

describe("idle breathing: very minimal", () => {
  test("the chest rises a few millimetres, the gun sways well under a degree, a shift or a glance stays small", () => {
    for (const seed of [0.05, 0.37, 0.61, 0.93]) {
      const b = createBreath();
      const most = { lift: 0, shoulders: 0, yaw: 0, pitch: 0, shift: 0, glance: 0 };
      breathe(b, 120, { seed }, (p) => {
        most.lift = Math.max(most.lift, Math.abs(p.lift));
        most.shoulders = Math.max(most.shoulders, Math.abs(p.lift + p.shoulders));
        most.yaw = Math.max(most.yaw, Math.abs(p.gunYaw));
        most.pitch = Math.max(most.pitch, Math.abs(p.gunPitch));
        most.shift = Math.max(most.shift, Math.abs(p.hipShift));
        most.glance = Math.max(most.glance, Math.abs(p.glance));
      });
      // Millimetres: 3–5 mm of chest, under 1 cm at the shoulders.
      expect(most.lift).toBeGreaterThan(0.003);
      expect(most.lift).toBeLessThanOrEqual(BREATH.chest + 1e-9);
      expect(most.shoulders).toBeLessThan(0.01);
      // Well under a degree; a muzzle 0.7 m out drifts a few millimetres.
      expect(most.yaw).toBeLessThan((0.5 * Math.PI) / 180);
      expect(most.yaw * 0.7).toBeLessThan(0.006);
      expect(most.pitch).toBeLessThan((0.5 * Math.PI) / 180);
      // A weight shift of about a centimetre; a glance of about ten degrees, both there within two minutes.
      expect(most.shift).toBeGreaterThan(0.008);
      expect(most.shift).toBeLessThanOrEqual(BREATH.shift + 1e-9);
      expect(most.glance).toBeGreaterThan(0.1);
      expect(most.glance).toBeLessThanOrEqual(BREATH.glance + 1e-9);
    }
  });

  test("12 to 16 breaths a minute", () => {
    for (const seed of [0.05, 0.37, 0.61, 0.93]) {
      const r = rate(seed);
      expect(r).toBeGreaterThanOrEqual(11);
      expect(r).toBeLessThanOrEqual(17);
    }
  });

  test("out of step between soldiers: the phase (and the rate) come from each one's seed", () => {
    const seeds = [1, 2, 3, 4].map((id) => new SoldierRig(id, 0, 0, 0).seed);
    const series = seeds.map((seed) => {
      const b = createBreath();
      const lifts: number[] = [];
      breathe(b, 60, { seed }, (p) => lifts.push(p.lift));
      return lifts.slice(120);
    });
    // Never in step: two soldiers' chests are apart most of the time, by most of a breath at times.
    for (let i = 0; i < series.length; i++) {
      for (let j = i + 1; j < series.length; j++) {
        const apart = series[i]!.map((v, k) => Math.abs(v - series[j]![k]!));
        expect(Math.max(...apart)).toBeGreaterThan(0.004);
        expect(apart.filter((d) => d > 0.001).length / apart.length).toBeGreaterThan(0.5);
      }
    }
    // The first breath starts at each one's own phase.
    const firsts = seeds.map((seed) => {
      const b = createBreath();
      breathe(b, DT, { seed });
      return b.phase;
    });
    expect(new Set(firsts.map((p) => p.toFixed(3))).size).toBe(4);
    // The same soldier breathes the same way every time.
    const again = createBreath();
    const lifts: number[] = [];
    breathe(again, 60, { seed: seeds[0] }, (p) => lifts.push(p.lift));
    expect(lifts.slice(120)).toEqual(series[0]!);
  });

  test("it fades in after 0.4 s of standing still and out as soon as the soldier moves", () => {
    const b = createBreath();
    breathe(b, 0.35, {});
    expect(b.weight).toBe(0);
    breathe(b, 0.3, { t0: 0.35 });
    expect(b.weight).toBeGreaterThan(0);
    expect(b.weight).toBeLessThan(0.6);
    breathe(b, 2, { t0: 0.65 });
    expect(b.weight).toBeGreaterThan(0.95);
    // It moves: gone within a fifth of a second, nothing added to the pose.
    const out = breathPose();
    breathe(b, 0.2, { idle: false, t0: 2.65 }, (p) => Object.assign(out, p));
    expect(b.weight).toBeLessThan(0.05);
    breathe(b, 0.5, { idle: false, t0: 2.85 }, (p) => Object.assign(out, p));
    expect(b.weight).toBe(0);
    expect(out).toEqual(breathPose());
  });

  test("crouched: slower and smaller", () => {
    for (const seed of [0.2, 0.7]) {
      expect(rate(seed, { crouch: 1 })).toBeLessThan(rate(seed));
      let up = 0;
      let down = 0;
      breathe(createBreath(), 20, { seed }, (p) => (up = Math.max(up, Math.abs(p.lift))));
      breathe(createBreath(), 20, { seed, crouch: 1 }, (p) => (down = Math.max(down, Math.abs(p.lift))));
      expect(down).toBeLessThan(up * 0.7);
    }
  });

  test("a little heavier for a few seconds after a run, then back to calm", () => {
    const b = createBreath();
    breathe(b, 4, { idle: false, run: 1 });
    expect(b.exertion).toBe(1);
    let deep = 0;
    const t = breathe(b, 3, { t0: 4 }, (p) => (deep = Math.max(deep, Math.abs(p.lift))));
    expect(deep).toBeGreaterThan(BREATH.chest * 1.2);
    breathe(b, BREATH.recover, { t0: t });
    expect(b.exertion).toBe(0);
  });
});

describe("what keeps the hands busy (no idle breathing)", () => {
  test("a reload, a switch, a round just fired, a swing, a pinned or thrown grenade", () => {
    const a = createActions();
    expect(handsBusy(a, 10, 0)).toBe(false);
    expect(handsBusy({ ...a, reload: { stage: "magOut", stageStart: 9.5, weapon: "carbine" } }, 10, 0)).toBe(true);
    expect(handsBusy({ ...a, draw: { at: 9.5, dur: 1, from: null, to: "carbine" } }, 10, 0)).toBe(true);
    expect(handsBusy({ ...a, draw: { at: 8, dur: 1, from: null, to: "carbine" } }, 10, 0)).toBe(false);
    expect(handsBusy({ ...a, shot: { at: 9.95, weapon: "carbine" } }, 10, 0)).toBe(true);
    expect(handsBusy({ ...a, shot: { at: 9.5, weapon: "carbine" } }, 10, 0)).toBe(false);
    expect(handsBusy({ ...a, melee: { at: 9.8, heavy: false } }, 10, 0)).toBe(true);
    expect(handsBusy(a, 10, 1)).toBe(true);
    expect(handsBusy({ ...a, thrown: { at: 9.8, lob: false, kind: "he" } }, 10, 0)).toBe(true);
  });
});

describe("in the rig", () => {
  const input = (time: number, x = 0): RigInput => ({ x, y: 0, aim: 0, aimX: x + 5, aimY: 0, inHand: "carbine", grenadeHold: 0, time, dt: DT });

  test("a soldier standing still breathes: its chest moves millimetres, its gun barely; the aim does not move", () => {
    const rig = new SoldierRig(3, 0, 0, 0);
    let t = 0;
    for (let i = 0; i < 120; i++) rig.update(input((t += DT)));
    const z: number[] = [];
    const yaw: number[] = [];
    for (let i = 0; i < 600; i++) {
      const pose = rig.update(input((t += DT)));
      z.push(pose.chest.z);
      yaw.push(pose.weapon.yaw);
      expect(pose.aim).toBe(0);
    }
    const range = (v: number[]): number => Math.max(...v) - Math.min(...v);
    expect(range(z)).toBeGreaterThan(0.004);
    expect(range(z)).toBeLessThan(0.012);
    expect(range(yaw)).toBeGreaterThan(0.002);
    expect(range(yaw)).toBeLessThan((1 * Math.PI) / 180);
  });

  test("moving, firing or reloading, it does not breathe idly; standing still again, it does", () => {
    const rig = new SoldierRig(5, 0, 0, 0);
    let t = 0;
    let x = 0;
    const stand = (seconds: number): void => {
      for (let i = 0; i < Math.round(seconds / DT); i++) rig.update(input((t += DT), x));
    };
    stand(2);
    expect(rig.breathing).toBeGreaterThan(0.9);
    // It walks off: gone within a fifth of a second, and none while it walks.
    for (let i = 0; i < 60; i++) {
      x += 2 * DT;
      rig.update(input((t += DT), x));
      if (i >= 12) expect(rig.breathing).toBeLessThan(0.05);
    }
    stand(0.3);
    expect(rig.breathing).toBeLessThan(0.05);
    stand(2);
    expect(rig.breathing).toBeGreaterThan(0.9);
    // A burst: out while the rounds go, back after the last.
    for (let i = 0; i < 30; i++) {
      if (i % 6 === 0) rig.onShot(t, "carbine");
      rig.update(input((t += DT), x));
    }
    expect(rig.breathing).toBeLessThan(0.05);
    stand(2);
    expect(rig.breathing).toBeGreaterThan(0.9);
    rig.onReload(t, "carbine", "magOut");
    stand(0.4);
    expect(rig.breathing).toBeLessThan(0.05);
  });
});
