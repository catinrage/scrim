import { describe, expect, test } from "bun:test";
import type { LightInput } from "../src/client/frame-builder";
import { HOLD, LightBudget } from "../src/client/light-budget";
import type { LightView } from "../src/render/frame";

/** Lamps about every 4 m over 120 × 80 m, each a little off the grid: far more than a wide view has room for. */
const lamps = (): LightInput[] => {
  const out: LightInput[] = [];
  let seed = 7;
  const jitter = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2.4;
  for (let x = 2; x < 120; x += 4) for (let y = 2; y < 80; y += 4) out.push({ x: x + jitter(), y: y + jitter(), z: 2.5, color: [2, 2, 2], radius: 5, shadows: true });
  return out;
};

/** Each lamp's brightness in a pick (0: not drawn), by its place. */
const shown = (views: readonly LightView[]): Map<string, number> => new Map(views.map((v) => [`${v.x},${v.y}`, v.color[0] / 2]));

/** The most any lamp's brightness changes from one pick to the next. */
function jump(a: Map<string, number>, b: Map<string, number>): number {
  let most = 0;
  for (const k of new Set([...a.keys(), ...b.keys()])) most = Math.max(most, Math.abs((a.get(k) ?? 0) - (b.get(k) ?? 0)));
  return most;
}

const W = 44 * (16 / 9);
const H = 44;

describe("the light budget", () => {
  test("a view whose lights all fit draws them all, whole", () => {
    const few = lamps().filter((l) => l.x < 14 && l.y < 14);
    const views = new LightBudget().pick(few, 6, 6, 30, 17, 16, 1 / 60, []);
    expect(views).toHaveLength(few.length);
    expect(views.every((v) => v.color[0] === 2)).toBe(true);
  });

  test("zoomed out over more lamps than slots, panning fades lamps in and out instead of popping them", () => {
    const all = lamps();
    const budget = new LightBudget();
    let last = shown(budget.pick(all, 50, 40, W, H, 16, 1 / 60, []));
    let most = 0;
    // Pan 12 m across in 1 cm steps: every lamp's light changes a little a frame, none jumps.
    for (let i = 1; i <= 1200; i++) {
      const views = budget.pick(all, 50 + i * 0.01, 40 + i * 0.004, W, H, 16, 1 / 60, []);
      expect(views.length).toBeLessThanOrEqual(16);
      const now = shown(views);
      most = Math.max(most, jump(last, now));
      last = now;
    }
    expect(most).toBeLessThan(0.05);
  });

  test("muzzle flashes in a firefight do not knock the lamps out shot by shot", () => {
    const all = lamps();
    const budget = new LightBudget();
    const flash: LightInput = { x: 52, y: 41, z: 1.2, color: [8, 6, 3], radius: 6, shadows: true, priority: 2 };
    let last = shown(budget.pick(all, 50, 40, W, H, 16, 1 / 60, []));
    let most = 0;
    // A shot every 0.2 s for 3 s, its flash two frames long; the lamps measured from the second shot on.
    for (let f = 1; f <= 180; f++) {
      const firing = f % 12 < 2;
      const now = shown(budget.pick(firing ? [...all, flash] : all, 50, 40, W, H, 16, 1 / 60, []).filter((v) => v.color[0] !== 8));
      if (f > 12) most = Math.max(most, jump(last, now));
      last = now;
    }
    expect(most).toBe(0);
  });

  test("once the flashes are over, the room they held goes back to the lamps gradually", () => {
    const all = lamps();
    const budget = new LightBudget();
    const flashes: LightInput[] = [0, 1, 2, 3].map((i) => ({ x: 50 + i, y: 40, z: 1, color: [8, 6, 3], radius: 6, priority: 2 }));
    const before = budget.pick(all, 50, 40, W, H, 16, 1 / 60, []).length;
    budget.pick([...all, ...flashes], 50, 40, W, H, 16, 1 / 60, []);
    let last = shown(budget.pick(all, 50, 40, W, H, 16, 1 / 60, []));
    let most = 0;
    for (let t = 0; t < HOLD + 4; t += 1 / 60) {
      const now = shown(budget.pick(all, 50, 40, W, H, 16, 1 / 60, []));
      most = Math.max(most, jump(last, now));
      last = now;
    }
    expect(most).toBeLessThan(0.1);
    expect(last.size).toBe(before);
  });
});
