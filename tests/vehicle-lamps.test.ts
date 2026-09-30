/**
 * A vehicle's lamps (client/looks/vehicles/looks.ts `lamps`, client/renderers/vehicle.ts `lampLights`): each bulb
 * its own light — every headlamp a warm, shadowed cone from its lens, toed in a little; every tail lamp a red glow
 * behind it, dim with the lights on and bright under the brakes. Data only: no vehicle's id in the code.
 */
import { describe, expect, test } from "bun:test";
import type { DrawLists, LightInput } from "../src/client/frame-builder";
import { modelAt, modelRow } from "../src/client/looks/models";
import { VEHICLE_LOOK_DEFS, type VehicleLook } from "../src/client/looks/vehicles/looks";
import { lampLight, lampLights } from "../src/client/renderers/vehicle";

const X = 10;
const Y = 20;

/** The lights `look`'s lamps throw at (X, Y) facing `yaw` (copies: the renderer keeps its own). */
function lightsOf(look: VehicleLook, yaw: number, lit: boolean, tail: number): LightInput[] {
  const got: LightInput[] = [];
  const out = { lights: { add: (l: LightInput) => got.push({ ...l, color: [...l.color], ...(l.cone ? { cone: { ...l.cone } } : {}) }) } } as unknown as DrawLists;
  lampLights(look, { lamps: look.lamps.map(lampLight) }, X, Y, yaw, lit, tail, out);
  return got;
}

/** A world point back in the vehicle's frame (at (X, Y), facing `yaw`). */
const local = (l: LightInput, yaw: number) => ({ x: Math.cos(yaw) * (l.x - X) + Math.sin(yaw) * (l.y - Y), y: -Math.sin(yaw) * (l.x - X) + Math.cos(yaw) * (l.y - Y) });

describe("a vehicle's lamps: one light from each bulb", () => {
  for (const look of VEHICLE_LOOK_DEFS) {
    const heads = look.lamps.filter((l) => l.kind === "head");
    const tails = look.lamps.filter((l) => l.kind === "tail");

    test(`${look.id}: two headlamps and two tail lamps, each at its lamp on the body`, () => {
      expect(heads).toHaveLength(2);
      expect(tails).toHaveLength(2);
      const parts = modelAt(modelRow(look.body))!.parts;
      for (const lamp of look.lamps) {
        const anim = lamp.kind === "head" ? "light" : "brake";
        const on = parts.some((p) => p.anim === anim && Math.abs(p.at.x - lamp.at.x) <= p.len + 0.05 && Math.abs(p.at.y - lamp.at.y) < 0.08 && Math.abs(p.at.z - lamp.at.z) < 0.08);
        expect({ lamp, on }).toEqual({ lamp, on: true });
      }
    });

    test(`${look.id}: lit, each headlamp throws its own warm, shadowed cone from its lens, toed in; unlit, none`, () => {
      const yaw = 0.7;
      const beams = lightsOf(look, yaw, true, 0);
      expect(beams).toHaveLength(2);
      heads.forEach((lamp, i) => {
        const b = beams[i]!;
        const at = local(b, yaw);
        expect(at.y).toBeCloseTo(lamp.at.y, 6);
        expect(at.x - lamp.at.x).toBeGreaterThanOrEqual(0);
        expect(at.x - lamp.at.x).toBeLessThan(0.1);
        expect(b.z).toBe(lamp.at.z);
        expect(b.shadows).toBe(true);
        expect(b.color[0]).toBeGreaterThan(b.color[1]);
        expect(b.color[1]).toBeGreaterThan(b.color[2]);
        expect(b.cone!.inner).toBeGreaterThan(b.cone!.outer);
        // Turned in toward the middle line, a little: the lamp on one side aims across to the other.
        const aim = Math.atan2(b.cone!.y, b.cone!.x) - yaw;
        expect(Math.sign(aim)).toBe(-Math.sign(lamp.at.y));
        expect(Math.abs(aim)).toBeLessThan(0.1);
      });
      expect(Math.abs(beams[0]!.x - beams[1]!.x) + Math.abs(beams[0]!.y - beams[1]!.y)).toBeGreaterThan(1);
      expect(lightsOf(look, yaw, false, 0)).toHaveLength(0);
    });

    test(`${look.id}: the tail lamps glow red behind their bulbs — dim with the lights on, bright under the brakes`, () => {
      const dim = lightsOf(look, 0, true, 0.28).filter((l) => !l.cone);
      const bright = lightsOf(look, 0, false, 1);
      expect(dim).toHaveLength(2);
      expect(bright).toHaveLength(2);
      tails.forEach((lamp, i) => {
        const l = bright[i]!;
        expect(l.shadows ?? false).toBe(false);
        expect(l.color[0]).toBeGreaterThan(10 * l.color[1]);
        expect(l.color[0]).toBeGreaterThan(3 * dim[i]!.color[0]);
        expect(l.x - X).toBeLessThan(lamp.at.x);
        expect(l.y - Y).toBeCloseTo(lamp.at.y, 6);
      });
      expect(lightsOf(look, 0, false, 0)).toHaveLength(0);
    });
  }
});
