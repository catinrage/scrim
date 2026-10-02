/**
 * The thermal view keeps the fog of war (client/systems/thermal.ts): walls stop heat as they stop light. An enemy's
 * vehicle the local eye cannot see sends no heat — its engine, its exhaust — and an enemy's beam or stream only along
 * the stretch of it the eye sees; with the fog of war off, all of it shows.
 */
import { describe, expect, test } from "bun:test";
import { FrameBuilder } from "../src/client/frame-builder";
import { createPost } from "../src/client/post";
import type { ClientSystem } from "../src/client/system";
import { thermalSystem } from "../src/client/systems/thermal";
import type { HeatStamp } from "../src/render/frame";
import type { SimEventMap } from "../src/sim/events";
import { harness, type Harness } from "./effects-fixtures";
import { pressUse, YARD_DEF } from "./vehicle-fixtures";

/** The pickup, parked east of the yard's wall (x 80, y 4–14); the local player stands west of it. */
const CAR = { x: 84.5, y: 9.5 } as const;
const EYE = { x: 76.5, y: 9.5 } as const;

/** The thermal view full on (the goggles' own system eases it in: client/systems/kit-view.ts). */
const goggles: ClientSystem = { name: "goggles-on", draw: (_ctx, _frame, out) => void (out.post.thermal = 1) };

/** The yard, the local player west of the wall and an enemy at the wheel of the pickup behind it, its engine warm. */
function scene(fog: boolean): { h: Harness; enemy: number; heat(): HeatStamp[] } {
  const h = harness({ map: { ...YARD_DEF, entities: [{ kind: "pickup", x: CAR.x, y: CAR.y, angle: 0 }] }, fog });
  const sim = h.ctx.sim;
  // A match with a screen that holds the whole yard: what is hidden here is hidden by the wall alone.
  sim.dispatch({ type: "setRules", rules: { botViewHalfWidth: 48, botViewHalfHeight: 48 } });
  const me = sim.soldier(h.ctx.localId)!;
  const them = sim.state.soldiers.find((s) => s.isBot)!;
  Object.assign(me, EYE);
  // By the driver's door (north of a hull facing east).
  Object.assign(them, { x: CAR.x, y: CAR.y - 1.8 });
  pressUse(sim, them);
  expect(them.seat).toBeGreaterThanOrEqual(0);
  const thermal = thermalSystem();
  thermal.attach?.(h.ctx);
  // Two seconds of its engine running.
  for (let i = 0; i < 120; i++) {
    h.tick();
    thermal.update?.(h.ctx, h.frame());
  }
  const builder = new FrameBuilder(createPost());
  return { h, enemy: them.id, heat: () => [...(builder.build(h.ctx, h.frame(0), [goggles, thermal]).heat ?? [])] };
}

const near = (s: HeatStamp, x: number, y: number, r: number): boolean => Math.hypot((s.x + s.x2) / 2 - x, (s.y + s.y2) / 2 - y) < r;

const beam = (soldierId: number, x: number, y0: number, y1: number): SimEventMap["beam"] => ({
  soldierId,
  item: "laser-rifle",
  x0: x,
  y0,
  z0: 1.2,
  x1: x,
  y1,
  z1: 1.2,
  hop: 0,
  end: "wall",
  targetId: -1,
  nx: 0,
  ny: -1,
  nz: 0,
  surface: "stone",
  pulse: false,
  burning: false,
});

describe("the thermal view keeps the fog of war", () => {
  test("a hidden enemy's vehicle sends no heat, and its beam or stream only where the eye sees it", () => {
    const { h, enemy, heat } = scene(true);
    const vis = h.ctx.visibility;
    expect(vis.canSee(CAR.x, CAR.y, 1)).toBe(false);
    // Its warm engine and its exhaust, behind the wall: nothing.
    expect(heat().filter((s) => near(s, CAR.x, CAR.y, 5))).toHaveLength(0);

    // A beam fired behind the wall, never leaving its shadow: nothing.
    h.emit("beam", beam(enemy, 88.5, 5.5, 12.5));
    expect(vis.canSee(88.5, 5.5, 1.2) || vis.canSee(88.5, 12.5, 1.2)).toBe(false);
    expect(heat().filter((s) => Math.abs(s.x - 88.5) < 0.5)).toHaveLength(0);

    // One from behind the wall out into the open: only the stretch in sight, none of it back toward the shooter.
    h.emit("beam", beam(enemy, 90.5, 9.5, 38.5));
    expect(vis.canSee(90.5, 9.5, 1.2)).toBe(false);
    expect(vis.canSee(90.5, 38.5, 1.2)).toBe(true);
    const seen = heat().filter((s) => Math.abs(s.x - 90.5) < 0.5);
    expect(seen.length).toBeGreaterThan(0);
    for (const s of seen) {
      expect(vis.canSee(s.x, Math.min(s.y, s.y2) + 1, 1.2)).toBe(true);
      expect(Math.min(s.y, s.y2)).toBeGreaterThan(20);
    }
    expect(Math.max(...seen.map((s) => Math.max(s.y, s.y2)))).toBeCloseTo(38.5, 6);

    // A flamethrower's stream behind the wall: nothing.
    h.emit("stream", { soldierId: enemy, item: "flamethrower", x: 93.5, y: 6.5, z: 1.1, angle: Math.PI / 2, land: 4, reach: 4, end: "floor", ex: 93.5, ey: 10.5, ez: 0, nx: 0, ny: 0, nz: 1, fuel: 1, patch: false });
    expect(vis.canSee(93.5, 6.5, 1.1) || vis.canSee(93.5, 10.5, 0)).toBe(false);
    expect(heat().filter((s) => Math.abs(s.x - 93.5) < 0.5)).toHaveLength(0);
  });

  test("with the fog of war off, the engine, the exhaust and the whole beam show", () => {
    const { h, enemy, heat } = scene(false);
    expect(heat().filter((s) => near(s, CAR.x, CAR.y, 5)).length).toBeGreaterThanOrEqual(2);
    h.emit("beam", beam(enemy, 90.5, 9.5, 38.5));
    const line = heat().filter((s) => Math.abs(s.x - 90.5) < 0.5 && s.y !== s.y2);
    expect(line).toHaveLength(1);
    expect([line[0]!.y, line[0]!.y2]).toEqual([9.5, 38.5]);
  });
});
