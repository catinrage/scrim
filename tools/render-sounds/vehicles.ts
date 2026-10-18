/** Idle → acceleration through gears → overrun → stop, rendered through the live vehicle loop and spatial chain. */
import { VehicleLoop, type VehicleSound } from "../../src/audio/vehicle-loops";
import { HUMVEE_LOOK, PICKUP_LOOK, QUAD_LOOK } from "../../src/client/looks/vehicles/looks";
import { emptyPlacement, place } from "../../src/audio/spatial";
import type { Job } from "./jobs";

export const VEHICLE_JOBS: readonly Job[] = [PICKUP_LOOK, HUMVEE_LOOK, QUAD_LOOK].map(look => ({
 name: `engine-${look.id}`, seconds: 13,
 schedule(core, when) {
  const p = emptyPlacement(); place(p, 3, -2, 0, 0, 30, { half: 10, max: 90 }, false);
  const state: VehicleSound = { id: 1, x: 3, y: -2, speed: 0, throttle: 0, slip: 0, horn: false, running: true, top: 20, surface: "stone" };
  let loop: VehicleLoop | null = null;
  for (let t = 0; t < 12; t += 0.02) {
   const time = t;
   when(time, now => {
    loop ??= new VehicleLoop(core, look, now);
    state.speed = time < 2 ? 0 : time < 8 ? (time - 2) * 3 : Math.max(0, 18 - (time - 8) * 6);
    state.throttle = time < 2 || time >= 8 ? 0 : 0.85;
    state.running = time < 11.5;
    loop.follow(now, state, p);
   });
  }
  when(12, now => loop?.stop(now));
 },
}));
