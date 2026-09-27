import { describe, expect, test } from "bun:test";
import { SoldierRig } from "../src/client/rig/rig";
import { angleDiff } from "../src/core/math";
import { solveTwoBone } from "../src/client/rig/ik";
import { createGait, gaitPhase, GAIT, restSpot, stepGait, type Gait } from "../src/client/rig/gait";
import { hipTarget, limitTwist, TWIST } from "../src/client/rig/torso";
import { BODY } from "../src/client/rig/body";
import { dist3, v3 } from "../src/client/rig/vec";

const DT = 1 / 60;

describe("two-bone IK", () => {
  const root = v3(0, 0, 1.4);
  test("keeps both bone lengths and ends on a reachable target", () => {
    for (const target of [v3(0.4, 0.1, 1.2), v3(0.1, -0.3, 1.0), v3(0.5, 0.2, 1.5), v3(-0.2, 0.3, 1.1)]) {
      const r = solveTwoBone(root, target, 0.3, 0.3, v3(0, 1, -1));
      expect(r.reached).toBe(true);
      expect(dist3(root, r.mid)).toBeCloseTo(0.3, 6);
      expect(dist3(r.mid, r.end)).toBeCloseTo(0.3, 6);
      expect(dist3(r.end, target)).toBeLessThan(1e-6);
    }
  });

  test("bends the middle joint toward the pole", () => {
    const target = v3(0.4, 0, 1.4);
    const right = solveTwoBone(root, target, 0.3, 0.3, v3(0, 1, 0));
    const left = solveTwoBone(root, target, 0.3, 0.3, v3(0, -1, 0));
    const down = solveTwoBone(root, target, 0.3, 0.3, v3(0, 0, -1));
    expect(right.mid.y).toBeGreaterThan(0.1);
    expect(left.mid.y).toBeLessThan(-0.1);
    expect(down.mid.z).toBeLessThan(1.3);
  });

  test("stretches toward an unreachable target and never folds through the root", () => {
    const far = solveTwoBone(root, v3(2, 0, 1.4), 0.3, 0.3, v3(0, 1, 0));
    expect(far.reached).toBe(false);
    expect(dist3(root, far.end)).toBeLessThanOrEqual(0.6);
    expect(far.end.x).toBeGreaterThan(0.59);
    const near = solveTwoBone(root, root, 0.46, 0.46, v3(1, 0, 0));
    expect(Number.isFinite(near.mid.x + near.end.x)).toBe(true);
    expect(dist3(root, near.mid)).toBeCloseTo(0.46, 6);
  });
});

/** Walk a body along (vx, vy) for `seconds` with the hips at `hipYaw`; collect every foot's plant points. */
function walk(g: Gait, from: { x: number; y: number }, vx: number, vy: number, hipYaw: number, seconds: number) {
  let x = from.x;
  let y = from.y;
  let maxReach = 0;
  let bothSwinging = 0;
  const plants: { foot: number; x: number; y: number }[] = [];
  const wasSwinging = [false, false];
  // The body speeds up like the sim's soldiers (40 m/s²).
  let cvx = 0;
  let cvy = 0;
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    const dvx = vx - cvx;
    const dvy = vy - cvy;
    const dv = Math.hypot(dvx, dvy);
    const k = dv > 0 ? Math.min(1, (40 * DT) / dv) : 0;
    cvx += dvx * k;
    cvy += dvy * k;
    x += cvx * DT;
    y += cvy * DT;
    stepGait(g, { x, y, vx: cvx, vy: cvy, hipYaw, rest: BODY.feetSquare, dt: DT });
    g.feet.forEach((f, k) => {
      maxReach = Math.max(maxReach, Math.hypot(f.x - x, f.y - y));
      if (wasSwinging[k] && f.t < 0) plants.push({ foot: k, x: f.x, y: f.y });
      wasSwinging[k] = f.t >= 0;
    });
    // Past the first strides (a start may overlap two swings to catch up), one foot swings at a time.
    if (i * DT > 1 && g.feet[0].t >= 0 && g.feet[1].t >= 0) bothSwinging++;
  }
  return { x, y, maxReach, bothSwinging, plants };
}

describe("planted feet", () => {
  test("standing still, the feet stay put", () => {
    const g = createGait(5, 5, 0, BODY.feetSquare);
    const r = walk(g, { x: 5, y: 5 }, 0, 0, 0, 2);
    expect(g.steps).toBe(0);
    expect(r.plants).toHaveLength(0);
  });

  test("walking, the feet alternate, one swinging at a time, each landing ahead of the body", () => {
    const g = createGait(5, 5, 0, BODY.feetSquare);
    const r = walk(g, { x: 5, y: 5 }, 2.35, 0, 0, 3);
    expect(r.plants.length).toBeGreaterThan(6);
    for (let i = 2; i < r.plants.length; i++) expect(r.plants[i]!.foot).not.toBe(r.plants[i - 1]!.foot);
    expect(r.bothSwinging).toBe(0);
    // Steps close to the sim's footstep length once in stride.
    const left = r.plants.filter((p) => p.foot === 0).slice(1);
    for (let i = 1; i < left.length; i++) {
      const stride = left[i]!.x - left[i - 1]!.x;
      expect(stride).toBeGreaterThan(1.1);
      expect(stride).toBeLessThan(2 * GAIT.maxStep + 0.1);
    }
    expect(r.maxReach).toBeLessThan(0.75);
  });

  test("running keeps up: the feet never trail more than a leg's reach", () => {
    const g = createGait(5, 5, 0, BODY.feetSquare);
    const r = walk(g, { x: 5, y: 5 }, 4.7, 0, 0, 3);
    expect(r.plants.length).toBeGreaterThan(14);
    expect(r.maxReach).toBeLessThan(0.8);
  });

  test("starting off, the second foot goes after half a step: no leg stretched out behind, no dip", () => {
    for (const [vx, vy] of [
      [3.9, 0],
      [0, 3.9],
      [-3.9, 0],
    ] as const) {
      const g = createGait(5, 5, 0, BODY.feetSquare);
      let x = 5;
      let y = 5;
      let behind = 0;
      for (let i = 0; i < 36; i++) {
        const k = Math.min(1, ((i + 1) * 40) / 60 / 3.9);
        x += (vx * k) / 60;
        y += (vy * k) / 60;
        stepGait(g, { x, y, vx: vx * k, vy: vy * k, hipYaw: 0, rest: BODY.feetSquare, dt: 1 / 60 });
        for (const f of [0, 1] as const) {
          const spot = restSpot(f, x, y, 0, BODY.feetSquare);
          behind = Math.max(behind, -((g.feet[f].x - spot.x) * vx + (g.feet[f].y - spot.y) * vy) / 3.9);
        }
      }
      // A running foot lands ~0.38 m ahead of its spot and leaves about as far behind: never a split.
      expect(g.steps).toBeGreaterThan(2);
      expect(behind).toBeLessThan(GAIT.maxStep * GAIT.lead + 0.12);
    }
    const rig = new SoldierRig(1, 5, 5, 0);
    let low = 9;
    for (let i = 0, x = 5, v = 0; i < 60; i++) {
      v = Math.min(3.9, v + 40 / 60);
      x += v / 60;
      low = Math.min(low, rig.update({ x, y: 5, aim: 0, aimX: x + 8, aimY: 5, inHand: "carbine", grenadeHold: 0, time: i / 60, dt: 1 / 60 }).pelvis.z);
    }
    expect(low).toBeGreaterThan(BODY.pelvisHeight - BODY.runCrouch - 0.075);
  });

  test("strafing and backpedalling step with the same rule", () => {
    for (const [vx, vy, yaw] of [
      [0, 2.35, 0],
      [-2.35, 0, 0],
      [1.66, 1.66, Math.PI],
    ] as const) {
      const g = createGait(5, 5, yaw, BODY.feetSquare);
      const r = walk(g, { x: 5, y: 5 }, vx, vy, yaw, 2.5);
      expect(r.plants.length).toBeGreaterThan(5);
      expect(r.maxReach).toBeLessThan(0.8);
      // Every plant lands on the side of the body the movement heads to.
      const last = r.plants.at(-1)!;
      expect((last.x - 5) * vx + (last.y - 5) * vy).toBeGreaterThan(0);
    }
  });

  test("after a stop the feet shuffle back to their rest spots", () => {
    const g = createGait(5, 5, 0, BODY.feetSquare);
    const r = walk(g, { x: 5, y: 5 }, 2.35, 0, 0, 1.13);
    walk(g, { x: r.x, y: r.y }, 0, 0, 0, 1.2);
    for (const i of [0, 1] as const) {
      const spot = restSpot(i, r.x, r.y, 0, BODY.feetSquare);
      expect(Math.hypot(g.feet[i].x - spot.x, g.feet[i].y - spot.y)).toBeLessThan(GAIT.settleDist + 0.01);
      expect(g.feet[i].t).toBe(-1);
    }
  });

  test("turning on the spot, the feet step round with the hips", () => {
    const g = createGait(5, 5, 0, BODY.feetSquare);
    for (let k = 1; k <= 60; k++) {
      stepGait(g, { x: 5, y: 5, vx: 0, vy: 0, hipYaw: (k / 60) * (Math.PI / 2), rest: BODY.feetSquare, dt: DT });
    }
    walk(g, { x: 5, y: 5 }, 0, 0, Math.PI / 2, 1.5);
    expect(g.steps).toBeGreaterThanOrEqual(2);
    for (const i of [0, 1] as const) {
      const spot = restSpot(i, 5, 5, Math.PI / 2, BODY.feetSquare);
      expect(Math.hypot(g.feet[i].x - spot.x, g.feet[i].y - spot.y)).toBeLessThan(GAIT.settleDist + 0.01);
      expect(Math.abs(angleDiff(g.feet[i].yaw, spot.yaw))).toBeLessThan(GAIT.settleYaw);
    }
  });

  test("the gait phase reports the swinging foot", () => {
    const g = createGait(5, 5, 0, BODY.feetSquare);
    walk(g, { x: 5, y: 5 }, 2.35, 0, 0, 0.3);
    const ph = gaitPhase(g);
    const swinging = [0, 1].filter((i) => g.feet[i]!.t >= 0).sort((a, b) => g.feet[a]!.t - g.feet[b]!.t);
    expect(ph.foot).toBe((swinging[0] ?? -1) as -1 | 0 | 1);
    if (ph.foot !== -1) expect(ph.t).toBe(g.feet[ph.foot].t);
  });

  test("is deterministic", () => {
    const a = createGait(3, 4, 0.3, BODY.feetBladed);
    const b = createGait(3, 4, 0.3, BODY.feetBladed);
    walk(a, { x: 3, y: 4 }, 1.2, -2.1, 0.8, 2);
    walk(b, { x: 3, y: 4 }, 1.2, -2.1, 0.8, 2);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe("hips, shoulders and the spine's twist", () => {
  test("the spine never twists past its limit, whatever the aim and the movement", () => {
    for (let a = -Math.PI; a < Math.PI; a += 0.13) {
      for (let m = -Math.PI; m < Math.PI; m += 0.17) {
        for (const back of [false, true]) {
          const hip = hipTarget(a, 0.1, m, 4, back);
          expect(Math.abs(angleDiff(a, hip.yaw))).toBeLessThanOrEqual(TWIST.maxSpine + 1e-9);
        }
      }
    }
    expect(Math.abs(angleDiff(0, limitTwist(0, 3)))).toBeCloseTo(TWIST.maxSpine, 9);
  });

  test("hips follow a forward run, face the aim when backpedalling, and turn part way on a strafe", () => {
    expect(hipTarget(0, 0.1, 0.3, 4, false).yaw).toBeCloseTo(0.3, 9);
    const back = hipTarget(0, 0.1, Math.PI, 4, false);
    expect(back.backward).toBe(true);
    expect(Math.abs(angleDiff(0, back.yaw))).toBeLessThan(1e-9);
    const strafe = hipTarget(0, 0.1, Math.PI / 2, 4, false);
    expect(strafe.backward).toBe(false);
    expect(strafe.yaw).toBeCloseTo(TWIST.maxSpine, 9);
    // Just past 90° the choice holds (hysteresis), so a pure strafe does not flicker.
    expect(hipTarget(0, 0.1, Math.PI / 2 + 0.1, 4, false).backward).toBe(false);
    expect(hipTarget(0, 0.1, Math.PI / 2 - 0.1, 4, true).backward).toBe(true);
  });

  test("standing still, the hips settle into the stance", () => {
    expect(hipTarget(1, 0.2, 0, 0.1, false).yaw).toBeCloseTo(1.2, 9);
  });
});
