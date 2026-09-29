/**
 * How a thrown thing is turned (client/renderers/thrown.ts ThrownPose, on
 * client/renderers/orient.ts): quaternions in the model atlas's convention,
 * the tumble in the air, rolling across its path or lying flat on the floor,
 * and settling from one to the other.
 */
import { describe, expect, test } from "bun:test";
import { angleBetween, fromTurn, quat, rotate, slerp, toTurn, type Quat, type Turn } from "../src/client/renderers/orient";
import { ROLL_SPEED, SETTLE, THROWN_MODE, ThrownPose, type ThrownState } from "../src/client/renderers/thrown";

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const turnOf = (q: Readonly<Quat>): Turn => toTurn(q, { yaw: 0, pitch: 0, roll: 0 });
const state = (o: Partial<ThrownState>): ThrownState => ({ vx: 0, vy: 0, vz: 0, angle: 0, lying: false, ...o });

describe("orientations", () => {
  test("a turn's axes are the model atlas's (client/looks/model-draw.ts: F, R, U by yaw, pitch and roll)", () => {
    const v = { x: 0, y: 0, z: 0 };
    for (const [yaw, pitch, roll] of [
      [0.3, 0.2, 0.1],
      [-2.1, -0.9, 1.7],
      [1.2, 1.3, -2.8],
    ] as const) {
      const q = fromTurn(yaw, pitch, roll, quat());
      const [cy, sy, cp, sp, cr, sr] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch), Math.cos(roll), Math.sin(roll)];
      const axes = [
        [cy * cp, sy * cp, sp],
        [-sy * cr - cy * sp * sr, cy * cr - sy * sp * sr, cp * sr],
        [-cy * sp * cr + sy * sr, -sy * sp * cr - cy * sr, cp * cr],
      ];
      for (let i = 0; i < 3; i++) {
        rotate(q, i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0, v);
        expect(v.x).toBeCloseTo(axes[i]![0]!, 9);
        expect(v.y).toBeCloseTo(axes[i]![1]!, 9);
        expect(v.z).toBeCloseTo(axes[i]![2]!, 9);
      }
      const t = turnOf(q);
      expect([t.yaw, t.pitch, t.roll].map((a) => +a.toFixed(9))).toEqual([yaw, pitch, roll].map((a) => +a.toFixed(9)));
    }
  });

  test("slerp goes the shortest way: its ends, and halfway half the angle", () => {
    const a = fromTurn(0.2, 0.4, 0, quat());
    const b = fromTurn(1.9, 0, 1.1, quat());
    expect(angleBetween(slerp(a, b, 0, quat()), a)).toBeLessThan(1e-6);
    expect(angleBetween(slerp(a, b, 1, quat()), b)).toBeLessThan(1e-6);
    const mid = slerp(a, b, 0.5, quat());
    expect(angleBetween(a, mid)).toBeCloseTo(angleBetween(a, b) / 2, 6);
    // q and −q are the same turn: no long way round.
    const minus = b.map((x) => -x) as Quat;
    expect(angleBetween(slerp(a, minus, 0.5, quat()), mid)).toBeLessThan(1e-6);
  });
});

describe("a thrown thing's pose", () => {
  test("in the air it tumbles end over end along its heading", () => {
    const p = new ThrownPose();
    for (const angle of [0, 0.5, 1.2]) {
      const t = turnOf(p.update(0, state({ vx: 3, vy: 3, vz: 2, angle })));
      expect(t.yaw).toBeCloseTo(Math.PI / 4, 9);
      expect(t.pitch).toBeCloseTo(-angle, 9);
      expect(t.roll).toBeCloseTo(0, 9);
    }
    expect(p.mode).toBe(THROWN_MODE.Air);
  });

  test("landing fast it settles onto its side over SETTLE s and rolls across its path about its axis", () => {
    const p = new ThrownPose();
    p.update(0, state({ vx: 4, vz: -2, angle: 1 }));
    const air = [...p.q] as Quat;
    // Down: the sim rolls it (vz 0).
    const half = [...p.update(0.01, state({ vx: 3, angle: 1.1, lying: true }))] as Quat;
    expect(p.mode).toBe(THROWN_MODE.Rolling);
    // Settling: between the tumble and the roll.
    expect(angleBetween(half, air)).toBeLessThan(0.5);
    p.update(0.01 + SETTLE / 2, state({ vx: 3, angle: 1.2, lying: true }));
    const t0 = turnOf(p.update(0.01 + SETTLE + 0.01, state({ vx: 3, angle: 1.3, lying: true })));
    // Settled: its axis across its path, flat.
    expect(Math.abs(wrap(t0.yaw - Math.PI / 2)) < 1e-6 || Math.abs(wrap(t0.yaw + Math.PI / 2)) < 1e-6).toBe(true);
    expect(t0.pitch).toBeCloseTo(0, 6);
    // It rolls about it as the sim's angle goes on, its top toward its path.
    const t1 = turnOf(p.update(0.2, state({ vx: 3, angle: 1.5, lying: true })));
    const sign = Math.abs(wrap(t0.yaw - Math.PI / 2)) < 1e-6 ? 1 : -1;
    expect(wrap(t1.roll - t0.roll)).toBeCloseTo(sign * 0.2, 6);
    expect(t1.yaw).toBeCloseTo(t0.yaw, 9);
  });

  test("landing slow it lies flat the way it came down and slides to a stop without turning", () => {
    const p = new ThrownPose();
    p.update(0, state({ vx: 0.3, vy: 0, vz: -1, angle: 0.4 }));
    p.update(0.02, state({ vx: 0.3 * 0.9, angle: 0.45, lying: true }));
    expect(p.mode).toBe(THROWN_MODE.Flat);
    const t0 = turnOf(p.update(0.02 + SETTLE + 0.01, state({ vx: 0.2, angle: 0.6, lying: true })));
    expect(t0.yaw).toBeCloseTo(0, 6);
    expect(t0.pitch).toBeCloseTo(0, 6);
    const t1 = turnOf(p.update(0.5, state({ vx: 0.05, angle: 0.9, lying: true })));
    expect([t1.yaw, t1.pitch, t1.roll]).toEqual([t0.yaw, t0.pitch, t0.roll]);
    // Shoved fast along the floor, it starts to roll.
    p.update(0.6, state({ vx: ROLL_SPEED * 3, angle: 1, lying: true }));
    expect(p.mode).toBe(THROWN_MODE.Rolling);
  });

  test("a canister rolling back off a wall keeps its axis and rolls the other way, with no jump", () => {
    const p = new ThrownPose();
    p.update(0, state({ vx: 3, angle: 0, lying: true }));
    let t = 0;
    let angle = 0;
    let last = turnOf(p.update(t, state({ vx: 3, angle, lying: true })));
    for (let i = 0; i < 20; i++) {
      t += 1 / 60;
      angle += 0.08;
      // It meets the wall halfway: the heading turns right round, the sim's angle goes on growing.
      const vx = i < 10 ? 3 : -2;
      const now = turnOf(p.update(t, state({ vx, angle, lying: true })));
      expect(Math.abs(wrap(now.yaw - last.yaw))).toBeLessThan(1e-9);
      expect(Math.abs(wrap(now.roll - last.roll))).toBeLessThan(0.081);
      if (i === 5) expect(wrap(now.roll - last.roll)).toBeCloseTo(0.08 * (Math.abs(wrap(now.yaw - Math.PI / 2)) < 1e-6 ? 1 : -1), 6);
      if (i === 15) expect(wrap(now.roll - last.roll)).toBeCloseTo(-0.08 * (Math.abs(wrap(now.yaw - Math.PI / 2)) < 1e-6 ? 1 : -1), 6);
      last = now;
    }
  });

  test("a wall turning it in the air settles it into the new heading instead of snapping", () => {
    const p = new ThrownPose();
    p.update(0, state({ vx: 4, vz: 1, angle: 0.2 }));
    const before = [...p.q] as Quat;
    const after = p.update(1 / 60, state({ vx: -3, vz: 1, angle: 0.25 }));
    // Nowhere near the new heading yet (a half turn away).
    expect(angleBetween(after, before)).toBeLessThan(0.3);
    const settled = turnOf(p.update(1 / 60 + SETTLE + 0.01, state({ vx: -3, vz: 1, angle: 0.3 })));
    expect(Math.abs(wrap(settled.yaw - Math.PI))).toBeLessThan(1e-6);
  });
});
