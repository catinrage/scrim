import { expect, test } from "bun:test";
import { QUAD } from "../src/sim/content/drones";
import { DRONE, launchDrone } from "../src/sim/drone/drone";
import { spawnProjectile } from "../src/sim/projectiles/projectile";
import { bodyOf } from "../src/sim/summons/remains";
import { addAt, of, rangeSim, runTicks } from "./sim-fixtures";
import { addPickup } from "./world-fixtures";
import { vehicle, vehicleSim, PICKUP_AT } from "./vehicle-fixtures";
import type { Sim } from "../src/sim/sim";
function pearl(sim: Sim, x: number, y: number) {
 const p = spawnProjectile(sim, { def: "void-pearl", item: "void-pearl", owner: -1, team: 0, x, y, z: 0, vx: 0, vy: 0, vz: 0, fuse: 3 });
 p.armed = true; p.resting = true; return p;
}
test("the core consumes guns, thrown grenades and satchels without detonating them", () => {
 const sim = rangeSim(); const center = pearl(sim, 15, 4);
 const gun = addPickup(sim, "carbine", 15.1, 4);
 const thrown = ["he", "satchel", "flare"].map(def => spawnProjectile(sim, { def, item: def, owner: -1, team: 0, x: 15.15, y: 4, z: 0.15, vx: 0, vy: 0, vz: 0, fuse: def === "satchel" ? -1 : 0.01 }));
 const log = runTicks(sim, 2);
 expect(gun.dead).toBe(true);
 expect(thrown.every(p => p.dead)).toBe(true);
 expect(center.dead).not.toBe(true);
 expect(of(log, "explode")).toHaveLength(0);
});
test("a pulled gun is destroyed when it reaches the core", () => {
 const sim = rangeSim(); pearl(sim, 15, 4);
 const gun = addPickup(sim, "carbine", 17, 4);
 runTicks(sim, 128);
 expect(gun.dead).toBe(true);
});
test("consuming fallen remains leaves their living owner intact and prevents raising the body", () => {
 const sim = rangeSim(); const s = addAt(sim, 15.1, 4);
 sim.dispatch({ type: "suicide", id: s.id });
 const deaths = s.deaths;
 s.alive = true; s.hp = 100;
 pearl(sim, 15, 4);
 runTicks(sim, 2);
 expect(s.fell?.consumed).toBe(true);
 expect(bodyOf(sim, s)).toBeNull();
 expect(s.deaths).toBe(deaths);
 expect(s.alive).toBe(true);
 expect(s.hp).toBe(100);
});
test("the core cannot consume a player, vehicle or flying drone", () => {
 const sim = vehicleSim(); const car = vehicle(sim, "pickup");
 const s = addAt(sim, PICKUP_AT.x, PICKUP_AT.y + 3);
 const drone = launchDrone(sim, QUAD, s, { x: s.x, y: s.y, z: 0, angle: 0 }, -1);
 drone.mode = "fly"; drone.z = 10;
 pearl(sim, car.x, car.y);
 pearl(sim, s.x, s.y);
 runTicks(sim, 2);
 expect(s.alive).toBe(true);
 expect(car.dead).not.toBe(true);
 expect(sim.world.all(DRONE)).toContain(drone);
});
