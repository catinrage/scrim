/**
 * The quad in its riders' HUD (ui/vehicle-hull.ts, ui/vehicle-hud.ts), played behind the interest filter: both its
 * rider and its pillion are told its hull and see its block; the rider's arms block is the quad's (its speed), the
 * pillion's its own weapon's; the rider's hint drives and changes seats, the pillion's only gets out (its number keys
 * are its weapons').
 */
import { describe, expect, test } from "bun:test";
import { ownItemUp } from "../src/client/mounts";
import { QUAD } from "../src/sim/content/vehicles";
import { Sim } from "../src/sim/sim";
import { clonePlain } from "../src/sim/snapshot";
import { ownSoldier } from "../src/sim/view";
import type { HudModel } from "../src/ui/format";
import { vehicleHint, vehicleHud } from "../src/ui/vehicle-hud";
import { vehicleHullModel } from "../src/ui/vehicle-hull";
import { serve, type Served } from "./interest-fixtures";
import { quadScene } from "./quad-fixtures";

/** What player `id` holds after the last step: a replica loaded with what it was sent (as a client's is). */
function clientOf(served: Served, id: number): Sim {
  const sim = served.sim;
  const replica = new Sim(sim.map.data, { mode: sim.state.mode.id });
  replica.loadState({ ...sim.snapshot(), state: clonePlain(served.frame(id).state), queued: [], seq: 0 }, true);
  return replica;
}

describe("the quad in its riders' HUD", () => {
  test("rider and pillion both see its hull; the rider's arms block is the quad, the pillion's its own gun", () => {
    const { sim, q, rider, pillion } = quadScene();
    const served = serve(sim, [rider.id, pillion.id]);
    served.step();
    const m = { weaponName: "Carbine", heat: -1 } as unknown as HudModel;
    for (const [s, seat] of [
      [rider, "rider"],
      [pillion, "pillion"],
    ] as const) {
      const client = clientOf(served, s.id);
      const me = ownSoldier(client, s.id)!;
      // (The rider is at its bars: its switches — the lights by day left to themselves, the engine not yet started.)
      const switches = seat === "rider" ? { lights: false, engine: false } : null;
      expect(vehicleHullModel(client, me)).toEqual({ icon: "quad", name: QUAD.name, seat, hull: 1, state: "fine", switches });
      const e = client.world.get(q.id)!;
      if (seat === "rider") {
        expect(vehicleHud(client, me, m)).toMatchObject({ weaponName: QUAD.name, mode: "0 km/h" });
        expect(vehicleHint(client, me, e)).toContain("[1]–[2] Seat");
        expect(ownItemUp(client, me)).toBeNull();
      } else {
        expect(vehicleHud(client, me, m)).toBeNull();
        expect(vehicleHint(client, me, e)).toBe("[E] Get out");
        expect(ownItemUp(client, me)?.def).toBe("carbine");
      }
    }
  });
});
