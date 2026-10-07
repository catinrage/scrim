/**
 * The idle (client/rig/breath.ts): a soldier standing still breathes, sways a
 * centimetre and now and then shifts its weight or glances aside — seen from
 * overhead when looked for (a pixel or so at play zoom), never more — out of
 * step with the others, quieter crouched, heavier after a run, its bearing's
 * own way (the Hollow's slow heave), fading in after a moment of stillness and
 * out as soon as it moves, aims, fires or reloads. The gun keeps pointing
 * where it aims. Cosmetic: the rig only.
 */
import { describe, expect, test } from "bun:test";
import { createActions } from "../src/client/rig/actions";
import { BREATH, breathPose, createBreath, handsBusy, stepBreath, type Breath, type BreathInput, type BreathPose } from "../src/client/rig/breath";
import { SoldierRig, type RigInput } from "../src/client/rig/rig";
import { BEARINGS } from "../src/client/rig/bearing";
import { BASE_VIEW_HEIGHT } from "../src/client/camera";
import { angleDiff } from "../src/core/math";

const DT = 1 / 60;
/** Metres a pixel spans at play zoom (the camera's base view over a 1080-pixel screen). */
const PIXEL = BASE_VIEW_HEIGHT / 1080;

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
  test("very minimal: millimetres up, about a centimetre across the floor (a pixel or so at play zoom), never more than two", () => {
    for (const seed of [0.05, 0.37, 0.61, 0.93]) {
      const b = createBreath();
      const most = { lift: 0, shoulders: 0, swell: 0, spread: 0, pitch: 0, fwd: 0, side: 0, shift: 0, glance: 0, across: 0 };
      breathe(b, 120, { seed }, (p) => {
        most.lift = Math.max(most.lift, Math.abs(p.lift));
        most.shoulders = Math.max(most.shoulders, Math.abs(p.lift + p.shoulders));
        most.swell = Math.max(most.swell, Math.abs(p.swell));
        most.spread = Math.max(most.spread, Math.abs(p.spread));
        most.pitch = Math.max(most.pitch, Math.abs(p.gunPitch));
        most.fwd = Math.max(most.fwd, Math.abs(p.swayFwd));
        most.side = Math.max(most.side, Math.abs(p.swaySide));
        most.shift = Math.max(most.shift, Math.abs(p.hipShift));
        most.glance = Math.max(most.glance, Math.abs(p.glance));
        // How far the chest is off its rest across the floor: its heave, its sway, half the hips' shift.
        most.across = Math.max(most.across, Math.hypot(p.swell + p.swayFwd, p.swaySide + p.hipShift * 0.5));
      });
      // Up (unseen from above): millimetres.
      expect(most.lift).toBeGreaterThan(0.004);
      expect(most.lift).toBeLessThanOrEqual(BREATH.chest + 1e-9);
      expect(most.shoulders).toBeLessThan(0.012);
      // Across the floor: the heave and the shoulders' widening millimetres, the sway about a centimetre.
      expect(most.swell).toBeGreaterThan(0.005);
      expect(most.swell).toBeLessThanOrEqual(BREATH.swell + 1e-9);
      expect(most.spread).toBeLessThanOrEqual(BREATH.spread + 1e-9);
      expect(Math.max(most.fwd, most.side)).toBeGreaterThan(0.006);
      expect(Math.max(most.fwd, most.side)).toBeLessThanOrEqual(BREATH.sway + 1e-9);
      // The muzzle lifts a hair with a breath (it never turns: there is no yaw).
      expect(most.pitch).toBeLessThan((0.5 * Math.PI) / 180);
      // A weight shift of two or three centimetres at the hips; a glance of about ten degrees, both within two minutes.
      expect(most.shift).toBeGreaterThan(0.015);
      expect(most.shift).toBeLessThanOrEqual(BREATH.shift + 1e-9);
      expect(most.glance).toBeGreaterThan(0.1);
      expect(most.glance).toBeLessThanOrEqual(BREATH.glance + 1e-9);
      // Seen when looked for: the chest goes most of a pixel off its rest at play zoom, and never two.
      expect(most.across).toBeGreaterThan(0.8 * PIXEL);
      expect(most.across).toBeLessThan(2 * PIXEL);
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

  test("it fades in after a moment of standing still, over a couple of seconds, and out as soon as the soldier moves", () => {
    const b = createBreath();
    breathe(b, BREATH.after - 0.05, {});
    expect(b.weight).toBe(0);
    breathe(b, 0.35, { t0: BREATH.after - 0.05 });
    expect(b.weight).toBeGreaterThan(0);
    expect(b.weight).toBeLessThan(0.5);
    breathe(b, 2.5, { t0: BREATH.after + 0.3 });
    expect(b.weight).toBeGreaterThan(0.95);
    // It moves: gone within a fifth of a second, nothing added to the pose.
    const out = breathPose();
    const t = BREATH.after + 2.8;
    breathe(b, 0.2, { idle: false, t0: t }, (p) => Object.assign(out, p));
    expect(b.weight).toBeLessThan(0.05);
    breathe(b, 0.5, { idle: false, t0: t + 0.2 }, (p) => Object.assign(out, p));
    expect(b.weight).toBe(0);
    expect(out).toEqual(breathPose());
  });

  test("crouched: slower and quieter, but still breathing", () => {
    for (const seed of [0.2, 0.7]) {
      expect(rate(seed, { crouch: 1 })).toBeLessThan(rate(seed));
      const most = (crouch: number): { lift: number; sway: number } => {
        const m = { lift: 0, sway: 0 };
        breathe(createBreath(), 30, { seed, crouch }, (p) => {
          m.lift = Math.max(m.lift, Math.abs(p.lift));
          m.sway = Math.max(m.sway, Math.hypot(p.swayFwd, p.swaySide));
        });
        return m;
      };
      const up = most(0);
      const down = most(1);
      expect(down.lift).toBeLessThan(up.lift * 0.7);
      expect(down.sway).toBeLessThan(up.sway * 0.7);
      expect(down.lift).toBeGreaterThan(up.lift * 0.4);
    }
  });

  test("a bearing breathes its own way: the Hollow standing still heaves, slow and deep", () => {
    const hollow = BEARINGS.stalker.breath!;
    for (const seed of [0.2, 0.7]) {
      expect(rate(seed, { rate: hollow.rate })).toBeLessThan(rate(seed) * 0.8);
      let calm = 0;
      let heave = 0;
      breathe(createBreath(), 20, { seed }, (p) => (calm = Math.max(calm, Math.abs(p.lift))));
      breathe(createBreath(), 20, { seed, rate: hollow.rate, size: hollow.size }, (p) => (heave = Math.max(heave, Math.abs(p.lift))));
      expect(heave).toBeGreaterThan(calm * 1.3);
    }
    // A thief and a guard breathe as a soldier does.
    expect(BEARINGS.prowler.breath).toBeUndefined();
    expect(BEARINGS.watchman.breath).toBeUndefined();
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

  test("a soldier standing still breathes and sways: its chest moves across the floor, its gun with it, still pointing at the aim", () => {
    const rig = new SoldierRig(3, 0, 0, 0);
    let t = 0;
    for (let i = 0; i < 180; i++) rig.update(input((t += DT)));
    const cx: number[] = [];
    const cy: number[] = [];
    const cz: number[] = [];
    const gy: number[] = [];
    for (let i = 0; i < 20 * 60; i++) {
      const inp = input((t += DT));
      const pose = rig.update(inp);
      cx.push(pose.chest.x);
      cy.push(pose.chest.y);
      cz.push(pose.chest.z);
      gy.push(pose.weapon.origin.y);
      expect(pose.aim).toBe(0);
      // The gun's line goes through the aim point, wherever the sway has carried its grip.
      const w = pose.weapon;
      expect(Math.abs(angleDiff(w.yaw, Math.atan2(inp.aimY - w.origin.y, inp.aimX - w.origin.x)))).toBeLessThan(0.003);
    }
    const range = (v: number[]): number => Math.max(...v) - Math.min(...v);
    // Up: millimetres. Across the floor: about a centimetre or two — under three pixels end to end at play zoom.
    expect(range(cz)).toBeGreaterThan(0.006);
    expect(range(cz)).toBeLessThan(0.02);
    expect(Math.max(range(cx), range(cy))).toBeGreaterThan(0.012);
    expect(Math.max(range(cx), range(cy))).toBeLessThan(3 * PIXEL);
    // The gun rides it.
    expect(range(gy)).toBeGreaterThan(0.005);
    expect(range(gy)).toBeLessThan(3 * PIXEL);
  });

  test("turning its aim or looking through a scope, it is aiming: no idle; a slow drift of the aim keeps it", () => {
    const rig = new SoldierRig(6, 0, 0, 0);
    let t = 0;
    let aim = 0;
    const step = (seconds: number, turn: number, scope = 0): void => {
      for (let i = 0; i < Math.round(seconds / DT); i++) {
        aim += turn * DT;
        rig.update({ ...input((t += DT)), aim, aimX: Math.cos(aim) * 5, aimY: Math.sin(aim) * 5, scope });
      }
    };
    step(3, 0);
    expect(rig.breathing).toBeGreaterThan(0.9);
    step(0.4, 1.2);
    expect(rig.breathing).toBeLessThan(0.05);
    step(4, 0.15);
    expect(rig.breathing).toBeGreaterThan(0.9);
    step(0.4, 0, 1);
    expect(rig.breathing).toBeLessThan(0.05);
  });

  test("a Hollow standing still breathes too (a bearing's body)", () => {
    const rig = new SoldierRig(9, 0, 0, 0);
    let t = 0;
    for (let i = 0; i < 4 * 60; i++) rig.update({ ...input((t += DT)), inHand: null, bearing: BEARINGS.stalker });
    expect(rig.breathing).toBeGreaterThan(0.9);
  });

  test("moving, firing or reloading, it does not breathe idly; standing still again, it does", () => {
    const rig = new SoldierRig(5, 0, 0, 0);
    let t = 0;
    let x = 0;
    const stand = (seconds: number): void => {
      for (let i = 0; i < Math.round(seconds / DT); i++) rig.update(input((t += DT), x));
    };
    stand(3);
    expect(rig.breathing).toBeGreaterThan(0.9);
    // It walks off: gone within a fifth of a second, and none while it walks.
    for (let i = 0; i < 60; i++) {
      x += 2 * DT;
      rig.update(input((t += DT), x));
      if (i >= 12) expect(rig.breathing).toBeLessThan(0.05);
    }
    stand(0.3);
    expect(rig.breathing).toBeLessThan(0.05);
    stand(3);
    expect(rig.breathing).toBeGreaterThan(0.9);
    // A burst: out while the rounds go, back after the last.
    for (let i = 0; i < 30; i++) {
      if (i % 6 === 0) rig.onShot(t, "carbine");
      rig.update(input((t += DT), x));
    }
    expect(rig.breathing).toBeLessThan(0.05);
    stand(3);
    expect(rig.breathing).toBeGreaterThan(0.9);
    rig.onReload(t, "carbine", "magOut");
    stand(0.4);
    expect(rig.breathing).toBeLessThan(0.05);
  });
});
