/**
 * The hull's health in the HUD (the owner's ask: "cars should have health like the drone has — where people inside
 * the vehicle can see it"; ui/vehicle-hull.ts): played behind the interest filter, each player's client holds only
 * what it may know — the driver, a passenger and the Humvee's gunner are told their vehicle's hit points (its crew's:
 * sim/field-groups.ts) and their block shows them, falling as the hull is hurt, smoking, then burning; a soldier
 * outside, friend or foe, is told none and is shown nothing.
 */
import { describe, expect, test } from "bun:test";
import { HUMVEE, PICKUP } from "../src/sim/content/vehicles";
import { applyDamage } from "../src/sim/damage/damage";
import { Sim } from "../src/sim/sim";
import { clonePlain } from "../src/sim/snapshot";
import type { VehicleEntity } from "../src/sim/vehicles/types";
import { VEHICLE } from "../src/sim/vehicles/vehicle";
import { ownSoldier } from "../src/sim/view";
import { vehicleHud } from "../src/ui/vehicle-hud";
import { vehicleHullModel } from "../src/ui/vehicle-hull";
import { serve, type Served } from "./interest-fixtures";
import { addAt, cmd, runTicks } from "./sim-fixtures";
import { HUMVEE_AT, PICKUP_AT, pressUse, vehicle, vehicleSim } from "./vehicle-fixtures";

/** What player `id` holds after the last step: a sim loaded with what it was sent and never stepped — as a client's replica is. */
function clientOf(served: Served, id: number): Sim {
  const sim = served.sim;
  const replica = new Sim(sim.map.data, { mode: sim.state.mode.id });
  replica.loadState({ ...sim.snapshot(), state: clonePlain(served.frame(id).state), queued: [], seq: 0 }, true);
  return replica;
}

/** The hull block player `id`'s client shows (null: none). */
const shown = (served: Served, id: number) => {
  const client = clientOf(served, id);
  return vehicleHullModel(client, ownSoldier(client, id)!);
};

/** A blow of `damage` explosive points on hull `e` (from nobody). */
function hurt(sim: Sim, e: VehicleEntity, damage: number): void {
  applyDamage(sim, e.id, { attackerId: -1, source: "test", damage, angle: 0, x: e.x, y: e.y, z: 1, distance: 0, type: "crush", penetration: 1, byId: -1, fromAbove: false });
}

describe("the hull's health, for whoever rides in it", () => {
  test("the pickup's driver and passenger see its hull; a friend and a foe outside see none", () => {
    const sim = vehicleSim({ rules: { botsAi: false } });
    const truck = vehicle(sim, "pickup");
    const driver = addAt(sim, PICKUP_AT.x, PICKUP_AT.y - 2.2, { aim: Math.PI / 2 });
    const rider = addAt(sim, PICKUP_AT.x, PICKUP_AT.y + 2.2, { aim: -Math.PI / 2 });
    const friend = addAt(sim, PICKUP_AT.x - 4, PICKUP_AT.y - 3);
    const foe = addAt(sim, PICKUP_AT.x + 5, PICKUP_AT.y + 3, { team: 1 });
    pressUse(sim, driver);
    pressUse(sim, rider);
    expect(truck.seats).toEqual([driver.id, rider.id]);
    const served = serve(sim, [driver.id, rider.id, friend.id, foe.id]);
    served.step();
    expect(shown(served, driver.id)).toEqual({ icon: "pickup", name: PICKUP.name, seat: "driver", hull: 1, state: "fine", switches: { lights: false, engine: false } });
    expect(shown(served, rider.id)).toMatchObject({ name: PICKUP.name, seat: "passenger", hull: 1, state: "fine", switches: null });
    for (const outside of [friend, foe]) {
      const client = clientOf(served, outside.id);
      expect(Object.keys(client.world.all(VEHICLE).find((v) => v.id === truck.id)!)).not.toContain("hp");
      expect(vehicleHullModel(client, ownSoldier(client, outside.id)!)).toBeNull();
    }
    // Hurt: both see it fall, then smoke, then burn.
    hurt(sim, truck, PICKUP.hp * 0.3);
    served.step();
    expect(shown(served, driver.id)).toMatchObject({ hull: truck.hp / PICKUP.hp, state: "fine" });
    expect(shown(served, rider.id)!.hull).toBeCloseTo(0.7, 2);
    hurt(sim, truck, PICKUP.hp * 0.3);
    served.step();
    expect(shown(served, rider.id)).toMatchObject({ state: "smoking" });
    hurt(sim, truck, PICKUP.hp * 0.2);
    served.step();
    expect(shown(served, driver.id)).toMatchObject({ state: "burning" });
    expect(shown(served, driver.id)!.hull).toBeLessThan(0.25);
    // The arms block keeps the vehicle and its speed; the hull is the block's alone (no heat bar for it).
    const client = clientOf(served, driver.id);
    expect(vehicleHud(client, ownSoldier(client, driver.id)!, { heat: 0.5 } as never)).toMatchObject({ weaponName: PICKUP.name, heat: -1, overheated: false });
  });

  test("the Humvee's gunner, up at the M2, sees its hull too; out of it, nobody's block", () => {
    const sim = vehicleSim({ rules: { botsAi: false } });
    const humvee = vehicle(sim, "humvee");
    const driver = addAt(sim, HUMVEE_AT.x, HUMVEE_AT.y - 2);
    pressUse(sim, driver);
    const gunner = addAt(sim, HUMVEE_AT.x - 0.85, HUMVEE_AT.y + 2);
    pressUse(sim, gunner);
    runTicks(sim, 2, (i) => new Map([[gunner.id, cmd({ slot: i === 0 ? 1 : -1 })]]));
    expect(HUMVEE.seats[gunner.seatIndex]!.name).toBe("gunner");
    hurt(sim, humvee, 250);
    const served = serve(sim, [driver.id, gunner.id]);
    served.step();
    expect(shown(served, gunner.id)).toMatchObject({ icon: "humvee", name: HUMVEE.name, seat: "gunner", hull: 0.75, state: "fine" });
    expect(shown(served, driver.id)).toMatchObject({ seat: "driver", hull: 0.75 });
    // Out again: no block.
    pressUse(sim, gunner);
    expect(gunner.seat).toBe(-1);
    served.step();
    expect(shown(served, gunner.id)).toBeNull();
  });
});
