/**
 * Base war's units are all seen (the playtest: the Motor Pool's pickups were only a ring and an icon): every unit
 * that is not on foot — a vehicle, an airframe — has its look (client/looks/unit-looks.ts), and its look's parts are
 * there to draw.
 */
import { describe, expect, test } from "bun:test";
import { UNITS } from "../src/sim/content";
import { DRONE_LOOKS } from "../src/client/looks/drone-looks";
import { UNIT_LOOKS } from "../src/client/looks/unit-looks";
import { VEHICLE_LOOKS } from "../src/client/looks/vehicle-looks";

describe("the units' looks", () => {
  test("every vehicle and airframe among the units has one", () => {
    const unseen = UNITS.all.filter((d) => (d.tags.includes("vehicle") || d.tags.includes("air")) && !UNIT_LOOKS.find(d.id)).map((d) => d.id);
    expect(unseen).toEqual([]);
  });

  test("each look names a unit, and a vehicle's or an airframe's look that exists", () => {
    for (const l of UNIT_LOOKS.all) {
      expect(UNITS.find(l.id)).not.toBeNull();
      expect(Boolean(l.vehicle) !== Boolean(l.drone)).toBe(true);
      if (l.vehicle) expect(VEHICLE_LOOKS.find(l.vehicle.look)).not.toBeNull();
      if (l.drone) expect(DRONE_LOOKS.find(l.drone.look)).not.toBeNull();
    }
  });
});
