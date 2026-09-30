/**
 * Unscoped snipers are a gamble (docs/ROADMAP.md › Phase 0b): fired without
 * the scope, a sniper's standing spread is its base plus a share per metre of
 * the pointer's distance (`SpreadDef.hip`), capped — a close hip shot can land,
 * a far one rarely does. Scoped fire is unchanged; moving still adds its
 * penalty; it is seeded like every spread; and the crosshair rings the whole
 * of it at the pointer (ui/format.ts `hipRingPixels`).
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import { baseSpread } from "../src/sim/items/spread";
import type { HitscanAction, SpreadDef } from "../src/sim/items/types";
import { hipRingPixels, HIP_RING_MAX, HIP_RING_MIN, showsHipRing } from "../src/ui/format";
import { cycleTicks, fireOfDef, range } from "./arsenal-long-kit";
import { cmd, of, runTicks } from "./sim-fixtures";

const SNIPERS = ["ssg08", "awp", "g3sg1", "scar20", "longshot"] as const;
const spreadOf = (id: string): SpreadDef => fireOfDef(id).spread;

/** Fire once, still and rested, unscoped (or scoped at `level`), the pointer `aimDist` m out: the shot's cone and its bullet's line. */
function oneShot(id: string, aimDist: number, level = 0, moving = false): { cone: number; angle: number } {
  const r = range(id, 60, { scope: false });
  for (let i = 0; i < level; i++) runTicks(r.sim, 2, (k) => new Map([[r.shooter.id, cmd({ aimDist, buttons: k === 0 ? BUTTON.Alt : 0 })]]));
  // Moving: running down the range toward the target (the penalty cares for the speed, not the way).
  if (moving) runTicks(r.sim, 64, () => new Map([[r.shooter.id, cmd({ aimDist, moveX: 1 })]]));
  const log = runTicks(r.sim, 1, () => new Map([[r.shooter.id, cmd({ aimDist, moveX: moving ? 1 : 0, buttons: BUTTON.Fire })]]));
  const b = of(log, "bullet")[0]!;
  return { cone: of(log, "shot")[0]!.spread!, angle: Math.atan2(b.y1 - b.y0, b.x1 - b.x0) };
}

describe("the hip spread", () => {
  test("every sniper, and the Longshot, has one: its base, plus a share per metre of the pointer's distance, capped", () => {
    for (const id of SNIPERS) {
      const s = spreadOf(id);
      expect({ id, hip: s.hip !== undefined }).toEqual({ id, hip: true });
      expect(baseSpread(s, false, 0)).toBe(s.base);
      expect(baseSpread(s, false, 10)).toBeCloseTo(Math.min(s.hip!.max, s.base + 10 * s.hip!.perMetre), 12);
      // It grows with the distance until its cap, and stays there.
      let last = -1;
      for (const d of [0, 2, 5, 10, 15, 20, 30, 45]) {
        const now = baseSpread(s, false, d);
        expect(now).toBeGreaterThanOrEqual(last);
        last = now;
      }
      expect(baseSpread(s, false, 500)).toBe(s.hip!.max);
    }
  });

  test("the AWP is the wildest, the SSG 08 the most forgiving, the auto-snipers between (at every distance)", () => {
    for (const d of [3, 8, 15, 25, 40]) {
      const at = (id: string) => baseSpread(spreadOf(id), false, d);
      expect({ d, order: at("awp") > at("g3sg1") && at("g3sg1") > at("ssg08") }).toEqual({ d, order: true });
      expect(at("g3sg1")).toBe(at("scar20"));
    }
  });

  test("a close hip shot can land (its spread a body's width at 3 m), a far one rarely (metres wide at 25 m)", () => {
    for (const id of SNIPERS) {
      const lateral = (d: number) => d * Math.tan(baseSpread(spreadOf(id), false, d));
      expect({ id, near: lateral(3) < 0.35 }).toEqual({ id, near: true });
      expect({ id, far: lateral(25) > 1.4 }).toEqual({ id, far: true });
    }
  });

  test("the guns without a scope have none: their spread is the same at any distance", () => {
    for (const d of ITEMS.all.filter((i) => i.fire?.kind === "hitscan" && i.alt?.kind !== "zoom")) {
      const s = (d.fire as HitscanAction).spread;
      expect({ id: d.id, hip: s.hip }).toEqual({ id: d.id, hip: undefined });
      expect(baseSpread(s, false, 40)).toBe(s.base);
    }
  });
});

describe("in the sim", () => {
  test("an unscoped shot leaves with the hip spread at the pointer's distance; scoped, the scoped spread at any distance", () => {
    for (const id of SNIPERS) {
      const s = spreadOf(id);
      for (const d of [4, 12, 30]) expect({ id, d, cone: oneShot(id, d).cone }).toEqual({ id, d, cone: expect.closeTo(baseSpread(s, false, d), 12) });
      for (const level of [1, 2]) for (const d of [6, 30]) expect({ id, level, d, cone: oneShot(id, d, level).cone }).toEqual({ id, level, d, cone: expect.closeTo(s.scoped!, 12) });
    }
  });

  test("moving adds its penalty on top of the hip spread", () => {
    for (const id of ["awp", "ssg08"]) {
      const still = oneShot(id, 12).cone;
      const moving = oneShot(id, 12, 0, true).cone;
      expect(moving - still).toBeGreaterThan(spreadOf(id).moving * 0.8);
    }
  });

  test("it is seeded: the same shots fly the same lines, and a far pointer throws them wider", () => {
    for (const id of SNIPERS) {
      expect(oneShot(id, 25)).toEqual(oneShot(id, 25));
      // Twenty-four rounds a bolt apart (each its own draw, the bloom settled by the next): how far off the aim they fly.
      const offAim = (d: number) => {
        const r = range(id, 60, { scope: false });
        // A magazine deep enough for all of them (no reload in between).
        r.shooter.items.find((it) => it.uid === r.shooter.hand)!.mag = 24;
        const every = cycleTicks(ITEMS.get(id)) + 32;
        const log = runTicks(r.sim, every * 24, (i) => new Map([[r.shooter.id, cmd({ aimDist: d, buttons: i % every === 0 ? BUTTON.Fire : 0 })]]));
        const angles = of(log, "bullet").map((b) => Math.abs(Math.atan2(b.y1 - b.y0, b.x1 - b.x0)));
        expect(angles).toHaveLength(24);
        return angles.reduce((a, b) => a + b, 0) / angles.length;
      };
      expect({ id, wider: offAim(30) > offAim(3) * 1.5 }).toEqual({ id, wider: true });
    }
  });
});

describe("the crosshair's ring", () => {
  const VIEW = { viewHeight: 15, height: 20 };

  test("an unscoped sniper has one; scoped, or a gun without a hip spread, none", () => {
    expect(showsHipRing(spreadOf("awp"), 0)).toBe(true);
    expect(showsHipRing(spreadOf("awp"), 1)).toBe(false);
    expect(showsHipRing(fireOfDef("carbine").spread, 0)).toBe(false);
    expect(showsHipRing(undefined, 0)).toBe(false);
  });

  test("its radius is the spread's width at the pointer: wider the farther it is, none when that is tight, capped on screen", () => {
    const at = (d: number) => hipRingPixels(true, baseSpread(spreadOf("awp"), false, d), d, VIEW, 720, 1.2);
    expect(at(0.5)).toBe(0);
    let last = HIP_RING_MIN - 1;
    for (const d of [3, 6, 10, 15]) {
      expect(at(d)).toBeGreaterThan(last);
      last = at(d);
    }
    // At 3 m a body's width or so on screen; at 15 m metres across; the cap holds it on the screen.
    expect(at(3)).toBeGreaterThanOrEqual(HIP_RING_MIN);
    expect(at(40)).toBe(720 * HIP_RING_MAX);
    expect(hipRingPixels(false, 0.2, 20, VIEW, 720, 1.2)).toBe(0);
    // The SSG 08's ring stays tighter than the AWP's at the same distance.
    const ssg = (d: number) => hipRingPixels(true, baseSpread(spreadOf("ssg08"), false, d), d, VIEW, 720, 1.2);
    expect(ssg(10)).toBeLessThan(at(10));
  });
});
