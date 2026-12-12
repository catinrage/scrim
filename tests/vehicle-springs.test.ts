/**
 * A vehicle's body on its springs (client/renderers/vehicle.ts): it pitches back as it pulls away and forward as it
 * brakes, a few hundredths of a radian — at any frame rate. On long frames (a hitch, a slow machine: the game feeds
 * up to 0.25 s a frame) the spring is stepped in small sub-steps, so it settles instead of blowing up.
 */
import { describe, expect, test } from "bun:test";
import { VEHICLE_ORDER } from "../src/client/renderers/vehicle";
import type { VehicleEntity } from "../src/sim/vehicles/types";
import { VEHICLE } from "../src/sim/vehicles/vehicle";
import { TICK_DT } from "../src/sim/types";
import { harness } from "./effects-fixtures";
import { drive, pressUse, YARD_DEF } from "./vehicle-fixtures";

/** The pickup, parked in the open yard facing east, a long clear run ahead of it. */
const CAR = { x: 12.5, y: 30.5 } as const;
/** The furthest the springs' pull leans the body (rad: the renderer clamps what pulls it), and some overshoot. */
const LEAN = 0.08;
const OVERSHOOT = 1.35;

/**
 * The local player drives the pickup — flat out for 2 s, hard on the brakes for 1 s, flat out again for 1 s — the
 * client drawing a frame every `frameDt` seconds: the body's pitch and roll in each frame (rad).
 */
function leans(frameDt: number): { pitch: number; roll: number }[] {
  const h = harness({ map: { ...YARD_DEF, entities: [{ kind: "pickup", x: CAR.x, y: CAR.y, angle: 0 }] }, entities: true });
  const sim = h.ctx.sim;
  const me = sim.soldier(h.ctx.localId)!;
  // By the driver's door (north of a hull facing east).
  Object.assign(me, { x: CAR.x, y: CAR.y - 1.8 });
  pressUse(sim, me);
  const car = sim.world.all(VEHICLE)[0] as VehicleEntity;
  expect(car.seats[0]).toBe(me.id);
  const out: { pitch: number; roll: number }[] = [];
  const ticks = Math.round(frameDt / TICK_DT);
  let t = 0;
  for (let f = 0; f < Math.round(4 / frameDt); f++) {
    for (let i = 0; i < ticks; i++, t += TICK_DT) sim.step(new Map([[me.id, drive(t >= 2 && t < 3 ? -1 : 1, t >= 3 ? 0.6 : 0)]]));
    h.entities!.update?.(h.ctx, h.frame(ticks * TICK_DT));
    const { entities } = h.build();
    const body = entities.find((e) => e.order === VEHICLE_ORDER.body);
    const trim = entities.find((e) => e.order === VEHICLE_ORDER.trim);
    expect(body).toBeDefined();
    expect(trim).toBeDefined();
    expect(trim!.params[5]).toBe(body!.params[5]);
    expect(trim!.params[6]).toBe(body!.params[6]);
    out.push({ pitch: body!.params[5]!, roll: body!.params[6]! });
  }
  expect(car.x - CAR.x).toBeGreaterThan(10);
  return out;
}

describe("a vehicle's body on its springs", () => {
  test("leans a little as it pulls away, brakes and turns — and no further on long frames", () => {
    for (const frameDt of [1 / 64, 1 / 8, 1 / 4]) {
      const frames = leans(frameDt);
      const pitch = Math.max(...frames.map((f) => Math.abs(f.pitch)));
      const roll = Math.max(...frames.map((f) => Math.abs(f.roll)));
      expect({ frameDt, finite: frames.every((f) => Number.isFinite(f.pitch) && Number.isFinite(f.roll)) }).toEqual({ frameDt, finite: true });
      // It does lean (the springs work), and never past what pulls it plus a spring's overshoot.
      expect(pitch).toBeGreaterThan(0.01);
      expect({ frameDt, steady: pitch < LEAN * OVERSHOOT && roll < LEAN * OVERSHOOT }).toEqual({ frameDt, steady: true });
    }
  });
});
