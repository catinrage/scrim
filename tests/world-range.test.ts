/**
 * Dust Yard's firing range, re-laid in the fix round: every dummy (5, 10, 20
 * and 35 m) can be hit from the platform with no other dummy in the way, and
 * standing on the platform (a lookout) the camera reaches far enough that
 * each one can be put under the cursor.
 */
import { describe, expect, test } from "bun:test";
import { Camera, LOOK_AHEAD, LOOK_AHEAD_MAX } from "../src/client/camera";
import { leanAt, LOOKOUT, lookoutAt } from "../src/client/systems/lookout";
import { DUST_YARD, RANGE } from "../src/maps/dust-yard";
import { BUTTON } from "../src/sim/command";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import { fullItem } from "../src/sim/state";
import { AIM_HEIGHT } from "../src/sim/types";
import { cmd, of, runTicks } from "./sim-fixtures";
import { dummies } from "./world-fixtures";

const DUST = parseMap(DUST_YARD);
const byDistance = [...DUST.dummies].sort((a, b) => a.x - b.x);

/** Distance from (px, py) to the segment a–b. */
function segDist(ax: number, ay: number, bx: number, by: number, px: number, py: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy)));
  return Math.hypot(ax + vx * t - px, ay + vy * t - py);
}

/** A still carbine burst of `rounds` from (x, y) aimed at a point: the ids of the dummies it hit. */
function burst(x: number, y: number, tx: number, ty: number, rounds: number): number[] {
  const sim = new Sim(DUST, { rules: { botsAi: false } });
  const s = sim.addSoldier({ name: "p", team: 0, x, y });
  s.slots[0] = fullItem("carbine");
  s.activeSlot = 0;
  s.drawTimer = 0;
  const aim = Math.atan2(ty - y, tx - x);
  const ticks = Math.round((rounds * 64) / 10);
  const log = runTicks(sim, ticks, () => new Map([[s.id, cmd({ aimAngle: aim, aimDist: Math.hypot(tx - x, ty - y), buttons: BUTTON.Fire })]]));
  return of(log, "hit").filter((h) => h.targetKind === "dummy").map((h) => h.targetId);
}

describe("the firing range", () => {
  test("no dummy stands within a metre of the line to another: from the platform's middle, or along its own lane", () => {
    byDistance.forEach((d, i) => {
      for (const from of [{ x: RANGE.x, y: RANGE.y }, { x: RANGE.x, y: RANGE.lanes[i]! }]) {
        for (const o of byDistance) if (o !== d) expect(segDist(from.x, from.y, d.x, d.y, o.x, o.y)).toBeGreaterThanOrEqual(1);
      }
    });
  });

  test("a carbine burst from the platform's middle at any dummy hits that one, never one in front of it", () => {
    const sim = new Sim(DUST);
    const ids = dummies(sim).slice().sort((a, b) => a.x - b.x).map((d) => d.id);
    byDistance.forEach((d, i) => {
      const hits = burst(RANGE.x, RANGE.y, d.x, d.y, 4);
      expect(hits.length).toBeGreaterThan(0);
      expect(hits.every((id) => id === ids[i])).toBe(true);
    });
  });

  test("running across the plank platform plays wood footsteps (the map's only wood floor)", () => {
    const sim = new Sim(DUST, { rules: { botsAi: false } });
    const s = sim.addSoldier({ name: "p", team: 0, x: RANGE.platform.x0 + 0.5, y: 38.5 });
    const log = runTicks(sim, 64, () => new Map([[s.id, cmd({ moveY: 1 })]]));
    const steps = of(log, "step").filter((e) => e.y < RANGE.platform.y1);
    expect(steps.length).toBeGreaterThan(0);
    expect(steps.every((e) => e.surface === "wood")).toBe(true);
  });

  test("the plank platform is a lookout; a step past it is not", () => {
    const p = RANGE.platform;
    for (let y = p.y0; y < p.y1; y++) for (let x = p.x0; x < p.x1; x++) expect(lookoutAt(DUST_YARD.lookouts, x + 0.5, y + 0.5)).not.toBeNull();
    expect(lookoutAt(DUST_YARD.lookouts, RANGE.x + 3, RANGE.y)).toBeNull();
    expect(leanAt(DUST_YARD.lookouts, 24.5, 13.5)).toEqual({ lean: LOOK_AHEAD, max: LOOK_AHEAD_MAX });
    expect(leanAt(DUST_YARD.lookouts, RANGE.x, RANGE.y).lean).toBe(LOOKOUT.lean);
  });

  /** Where the aim point settles with the cursor held at screen x `u` (row of the soldier), the camera leaning as given. */
  function settle(aspect: number, u: number, lean: { lean: number; max: number }): { aimX: number; cam: Camera } {
    const cam = new Camera();
    cam.lookAhead = lean.lean;
    cam.lookAheadMax = lean.max;
    cam.snap(RANGE.x, RANGE.y);
    const me = { x: RANGE.x, y: RANGE.y };
    let aim: { x: number; y: number } = { x: RANGE.x, y: RANGE.y };
    for (let i = 0; i < 1200; i++) {
      aim = cam.screenToWorld(u, 0.5, aspect, AIM_HEIGHT);
      cam.update(1 / 60, me, aim);
    }
    return { aimX: aim.x, cam };
  }

  test("on the platform every dummy can be put under the cursor, at 16:9 and at 4:3; off a lookout the 35 m one cannot", () => {
    const far = byDistance[byDistance.length - 1]!;
    for (const aspect of [16 / 9, 4 / 3]) {
      const on = settle(aspect, 0.95, leanAt(DUST_YARD.lookouts, RANGE.x, RANGE.y));
      expect(on.aimX).toBeGreaterThan(far.x + 0.5);
      const s = on.cam.worldToScreen(far.x, far.y, aspect, AIM_HEIGHT);
      expect(s.x).toBeGreaterThan(0);
      expect(s.x).toBeLessThan(1);
      // With the cursor near the middle, the view comes back to the near dummies.
      const near = settle(aspect, 0.53, leanAt(DUST_YARD.lookouts, RANGE.x, RANGE.y));
      expect(near.aimX).toBeLessThan(byDistance[0]!.x);
    }
    const plain = settle(16 / 9, 0.999, { lean: LOOK_AHEAD, max: LOOK_AHEAD_MAX });
    expect(plain.aimX).toBeLessThan(far.x);
  });
});
