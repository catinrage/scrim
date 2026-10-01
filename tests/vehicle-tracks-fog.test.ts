/**
 * Tyre tracks keep the fog of war (client/systems/vehicle-fx.ts): an enemy's vehicle the local eye cannot see presses
 * no tracks into the sand — a decal is for good, and a trail drawn behind a wall would tell where it drove; the same
 * drive in plain view leaves its tracks.
 */
import { describe, expect, test } from "bun:test";
import { FrameBuilder } from "../src/client/frame-builder";
import { createPost } from "../src/client/post";
import { vehicleFxSystem } from "../src/client/systems/vehicle-fx";
import { DECAL_KIND } from "../src/render/decals";
import type { VehicleEntity } from "../src/sim/vehicles/types";
import { VEHICLE } from "../src/sim/vehicles/vehicle";
import { harness } from "./effects-fixtures";
import { drive, pressUse, YARD_DEF } from "./vehicle-fixtures";

/** The pickup, parked east of the yard's wall (x 80, y 4–14) facing east; the local player stands west of the wall. */
const CAR = { x: 84.5, y: 9.5 } as const;
const EYE = { x: 78.5, y: 9.5 } as const;

/** An enemy drives the pickup east for a second and a half; the tyre marks stamped meanwhile, and how far it went. */
function driven(fog: boolean): { marks: number; went: number; seen: boolean } {
  const h = harness({ map: { ...YARD_DEF, entities: [{ kind: "pickup", x: CAR.x, y: CAR.y, angle: 0 }] }, fog });
  const sim = h.ctx.sim;
  const me = sim.soldier(h.ctx.localId)!;
  const them = sim.state.soldiers.find((s) => s.isBot)!;
  Object.assign(me, EYE);
  // By the driver's door (north of a hull facing east).
  Object.assign(them, { x: CAR.x, y: CAR.y - 1.8 });
  pressUse(sim, them);
  const car = sim.world.all(VEHICLE)[0] as VehicleEntity;
  expect(car.seats[0]).toBe(them.id);
  const sys = vehicleFxSystem();
  sys.attach?.(h.ctx);
  const builder = new FrameBuilder(createPost());
  let marks = 0;
  let seen = false;
  for (let i = 0; i < 96; i++) {
    h.step(new Map([[them.id, drive(1)]]));
    sys.update?.(h.ctx, h.frame(1 / 64));
    seen ||= fog && h.ctx.visibility.canSee(car.x, car.y, 1.2);
    marks += builder.build(h.ctx, h.frame(0), [sys]).decals.filter((d) => d.kind === DECAL_KIND.TyreMark).length;
  }
  return { marks, went: car.x - CAR.x, seen };
}

describe("tyre tracks keep the fog of war", () => {
  test("an enemy's vehicle driving out of sight leaves no tracks; in plain view it does", () => {
    const hidden = driven(true);
    expect(hidden.went).toBeGreaterThan(2);
    expect(hidden.seen).toBe(false);
    expect(hidden.marks).toBe(0);
    const open = driven(false);
    expect(open.went).toBeCloseTo(hidden.went, 9);
    expect(open.marks).toBeGreaterThan(8);
  });
});
