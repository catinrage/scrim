/**
 * Tyre tracks keep the fog of war (client/systems/vehicle-fx.ts): an enemy's vehicle the local eye cannot see presses
 * no tracks into the sand — a decal is for good, and a trail drawn behind a wall would tell where it drove; the same
 * drive in plain view leaves its tracks. Seen is the rule the hull is drawn by (client/renderers/fog.ts
 * `hullSeenByEye`): a vehicle with only its nose in sight is drawn, and leaves its tracks too.
 */
import { describe, expect, test } from "bun:test";
import { FrameBuilder } from "../src/client/frame-builder";
import { createPost } from "../src/client/post";
import { hullSeenByEye } from "../src/client/renderers/fog";
import { vehicleFxSystem } from "../src/client/systems/vehicle-fx";
import { DECAL_KIND } from "../src/render/decals";
import { VEHICLES } from "../src/sim/content";
import type { VehicleEntity } from "../src/sim/vehicles/types";
import { VEHICLE } from "../src/sim/vehicles/vehicle";
import { harness } from "./effects-fixtures";
import { drive, pressUse, YARD_DEF } from "./vehicle-fixtures";

/** The local player stands west of the yard's wall (x 80, y 4–14: it ends at y 15). */
const EYE = { x: 78.5, y: 9.5 } as const;
/** The pickup behind the wall, facing east; and further south facing south, where its nose pokes out past the wall's end. */
const BEHIND = { x: 84.5, y: 9.5, angle: 0 } as const;
const NOSE_OUT = { x: 84.5, y: 27.5, angle: Math.PI / 2 } as const;

interface Drive {
  /** Tyre marks stamped meanwhile, and how far it went (m). */
  marks: number;
  went: number;
  /** Whether the eye ever saw its middle, and whether its hull was drawn all along. */
  middleSeen: boolean;
  drawn: boolean;
}

/** An enemy drives the pickup forward from `car` for `ticks`, the fog of war on or off. */
function driven(fog: boolean, car: { x: number; y: number; angle: number }, ticks: number): Drive {
  const h = harness({ map: { ...YARD_DEF, entities: [{ kind: "pickup", ...car }] }, fog });
  const sim = h.ctx.sim;
  // A match with a screen that holds the whole yard: what is hidden here is hidden by the wall alone.
  sim.dispatch({ type: "setRules", rules: { botViewHalfWidth: 48, botViewHalfHeight: 48 } });
  const me = sim.soldier(h.ctx.localId)!;
  const them = sim.state.soldiers.find((s) => s.isBot)!;
  Object.assign(me, EYE);
  // By the driver's door: 1.8 m to the hull's left.
  Object.assign(them, { x: car.x + Math.sin(car.angle) * 1.8, y: car.y - Math.cos(car.angle) * 1.8 });
  pressUse(sim, them);
  const e = sim.world.all(VEHICLE)[0] as VehicleEntity;
  expect(e.seats[0]).toBe(them.id);
  const sys = vehicleFxSystem();
  sys.attach?.(h.ctx);
  const builder = new FrameBuilder(createPost());
  const out: Drive = { marks: 0, went: 0, middleSeen: false, drawn: true };
  for (let i = 0; i < ticks; i++) {
    h.step(new Map([[them.id, drive(1)]]));
    sys.update?.(h.ctx, h.frame(1 / 64));
    out.middleSeen ||= h.ctx.visibility.canSee(e.x, e.y, 1.2);
    out.drawn &&= hullSeenByEye(h.ctx, e.owner, e.team, e.x, e.y, e.angle, VEHICLES.get(e.def).hull);
    out.marks += builder.build(h.ctx, h.frame(0), [sys]).decals.filter((d) => d.kind === DECAL_KIND.TyreMark).length;
  }
  out.went = Math.hypot(e.x - car.x, e.y - car.y);
  return out;
}

describe("tyre tracks keep the fog of war", () => {
  test("an enemy's vehicle driving out of sight leaves no tracks; in plain view it does", () => {
    const hidden = driven(true, BEHIND, 96);
    expect(hidden.went).toBeGreaterThan(2);
    expect([hidden.middleSeen, hidden.drawn]).toEqual([false, false]);
    expect(hidden.marks).toBe(0);
    const open = driven(false, BEHIND, 96);
    expect(open.went).toBeCloseTo(hidden.went, 9);
    expect(open.marks).toBeGreaterThan(8);
  });

  test("with only its nose in sight it is drawn, and leaves its tracks", () => {
    const nose = driven(true, NOSE_OUT, 56);
    expect(nose.went).toBeGreaterThan(1);
    // Its middle stays behind the wall, yet a corner of its hull is in sight all along: the vehicle is drawn.
    expect([nose.middleSeen, nose.drawn]).toEqual([false, true]);
    expect(nose.marks).toBeGreaterThan(4);
  });
});
