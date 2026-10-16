/**
 * A vehicle's lights and engine (sim/vehicles/switches.ts), on Dust Valley at night: the player at a pickup's wheel
 * on the highway, a raider ahead in the road — its headlamps lit (left to themselves after dark), then put out with
 * F; the driver's switches under the hull in the HUD (lights, engine) in both.
 */
import type { Page } from "playwright-core";
import { fail, run, warmUp, type Scenarios } from "./common";
import { hold, onValley, pressUse, ROAD, seat, spawn, bot } from "./vehicles";

const FLASHLIGHT = 1 << 5;
const ENGINE = 1 << 16;

/** Tap `bit` at the wheel (a tick down, a tick up). */
async function tap(page: Page, bit: number): Promise<void> {
  await hold(page, 1 / 64, { buttons: bit });
  await hold(page, 1 / 64, { buttons: 0 });
}

/** The switches of the vehicle the player sits in: [lights, engine]. */
const switches = (page: Page): Promise<unknown> => run(page, `(() => { const g = __scrim.game; const s = g.sim.soldier(g.localId); const e = g.sim.world.get(s.seat); return e ? [e.lights, e.engine] : ["no seat", s.seat, s.alive]; })()`);

export const VEHICLE_LIGHTS_SCENARIOS: Scenarios = {
  async "vehicle-lights"(page, snap) {
    await onValley(page, "night");
    await spawn(page, "pickup", ROAD.x - 20, ROAD.y - 1, 0);
    await bot(page, "Viper", 1, ROAD.x - 7, ROAD.y - 0.5, Math.PI);
    await run(page, `__scrim.teleport(${ROAD.x - 20}, ${ROAD.y - 2.6})`);
    await hold(page, 0.2);
    await pressUse(page);
    const at = (await seat(page)) as number[];
    if (at[1] !== 0) fail("the player is not at the pickup's wheel");
    await tap(page, ENGINE);
    await hold(page, 0.6);
    await warmUp(page);
    console.log(`[vehicle-lights] switches (lights, engine): ${JSON.stringify(await switches(page))}`);
    await snap("night-lights-on");
    await tap(page, FLASHLIGHT);
    await hold(page, 0.3);
    console.log(`[vehicle-lights] after F: ${JSON.stringify(await switches(page))}`);
    await snap("night-lights-off");
  },
};
