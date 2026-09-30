/**
 * The vehicles' scenario (docs/tracks/vehicles.md), on Dust Valley:
 *
 * - `vehicles`: a pickup and a Humvee parked on the highway at noon (close, and at play zoom); driving the pickup down
 *   the highway and off it onto the sand (the dust plume, the tyre marks, the body leaning into a turn, the camera
 *   leading the way); the Humvee's gunner firing the M2 from its ring; both at night with their headlamps; a hull
 *   smoking, then burning; the explosion and the burning wreck; the motor pool with its real vehicles.
 *   `VEHICLES_ONLY` (comma-separated: look, drive, gunner, night, damage, wreck, pool) shoots a part of it.
 *
 * The page is Dust Valley's: the player is a raider (team 0).
 */
import type { Page } from "playwright-core";
import { fail, reopen, run, warmUp, type Scenarios } from "./common";

const js = (v: unknown): string => JSON.stringify(v);

/** Where on the highway (east of the checkpoint: open asphalt, 10 m wide, running east–west at y ≈ 66). */
const ROAD = { x: 84, y: 66.5 } as const;

/** Step `seconds` tick by tick with the local player's command forced (null: none), then render. */
const hold = (page: Page, seconds: number, cmd: Record<string, unknown> | null = null): Promise<unknown> =>
  run(page, `(() => { const g = __echo.game; const before = g.forced; ${cmd ? `g.forced = { ...before, ...${js(cmd)} };` : ""} try { for (let t = 0; t < ${seconds} - 1e-9; t += 1 / 64) g.advance(1 / 64, false); } finally { g.forced = before; } g.render(); })()`);

const USE = 8;
const FIRE = 1;
const HANDBRAKE = 1 << 9;

/** Press E for a tick, then let go. */
async function pressUse(page: Page): Promise<void> {
  await hold(page, 1 / 64, { buttons: USE });
  await hold(page, 1 / 64, { buttons: 0 });
}

/** A still world on Dust Valley: no bots, the player unhurt; the hour; the map's vehicles (else none). */
async function onValley(page: Page, time: string, mapVehicles = false): Promise<void> {
  const id = await run(page, `__echo.game.sim.map.data.def.id`);
  if (id !== "dust-valley") await reopen(page, "map=dust-valley");
  await run(page, `(() => { const g = __echo.game; g.restart(); for (const s of g.sim.state.soldiers.filter((s) => s.isBot)) g.sim.removeSoldier(s.id); Object.assign(g.settings, { botsAi: false, godMode: true, fogOfWar: false }); g.applySettings(); ${mapVehicles ? "" : "g.sim.removeVehicles();"} __echo.timeOfDay(${js(time)}); })()`);
}

/** Put a vehicle of `def` down at (x, y) facing `angle`: its id. */
const spawn = (page: Page, def: string, x: number, y: number, angle: number): Promise<unknown> => run(page, `__echo.game.sim.spawnVehicle(${js(def)}, ${x}, ${y}, ${angle}).id`);

/** The local player's seat: [entity, index] (-1s: none). */
const seat = (page: Page): Promise<unknown> => run(page, `(() => { const s = __echo.game.sim.soldier(__echo.game.localId); return [s.seat, s.seatIndex]; })()`);

/** Drive: throttle (+1 forward), steering (+1 right), the handbrake. */
const driveCmd = (throttle: number, steer = 0, handbrake = false): Record<string, unknown> => ({ moveX: steer, moveY: -throttle, buttons: handbrake ? HANDBRAKE : 0 });

async function look(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await onValley(page, "noon");
  await spawn(page, "pickup", ROAD.x - 3.5, ROAD.y - 1.5, 0.15);
  await spawn(page, "humvee", ROAD.x + 3.5, ROAD.y + 1.6, Math.PI - 0.1);
  await run(page, `__echo.teleport(${ROAD.x}, ${ROAD.y + 4.5})`);
  await run(page, `__echo.setAim(${ROAD.x + 3}, ${ROAD.y})`);
  await hold(page, 0.5);
  await warmUp(page);
  await snap("look-noon-play");
  await run(page, `__echo.camera(${js({ x: ROAD.x - 3.5, y: ROAD.y - 1.5, viewHeight: 7.5 })})`);
  await hold(page, 0.05);
  await snap("look-pickup-close");
  await run(page, `__echo.camera(${js({ x: ROAD.x + 3.5, y: ROAD.y + 1.6, viewHeight: 7.5 })})`);
  await hold(page, 0.05);
  await snap("look-humvee-close");
  await run(page, "__echo.camera(null)");
  await run(page, `__echo.timeOfDay("golden")`);
  await hold(page, 0.3);
  await snap("look-golden-play");
}

/** The open sand south of the base (the south track's desert): 50 m of it east–west at y ≈ 114. */
const SAND = { x: 12, y: 115.5 } as const;

async function drive(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await onValley(page, "noon");
  // Down the highway: pulling away, at speed.
  await spawn(page, "pickup", ROAD.x - 20, ROAD.y - 1, 0);
  await run(page, `__echo.teleport(${ROAD.x - 20}, ${ROAD.y - 2.6})`);
  await hold(page, 0.2);
  await pressUse(page);
  const at = await seat(page);
  console.log(`[vehicles] seated: ${js(at)}`);
  if (!Array.isArray(at) || at[1] !== 0) fail("E did not put the player at the pickup's wheel");
  await hold(page, 1.5, driveCmd(1));
  await snap("drive-pulling-away");
  await hold(page, 1.2, driveCmd(1));
  await snap("drive-speed");
  const speed = (await run(page, `(() => { const s = __echo.game.sim.soldier(__echo.game.localId); const e = __echo.game.sim.world.get(s.seat); return Math.hypot(e.vx, e.vy); })()`)) as number;
  console.log(`[vehicles] speed after 2.7 s: ${speed.toFixed(1)} m/s`);
  if (speed < 10) fail("the pickup is not up to speed");
  await pressUse(page);
  // On the sand: the dust plume, the tracks, a slide.
  await spawn(page, "pickup", SAND.x, SAND.y, 0);
  await run(page, `__echo.teleport(${SAND.x}, ${SAND.y - 1.6})`);
  await hold(page, 0.2);
  await pressUse(page);
  await hold(page, 2.2, driveCmd(1));
  await snap("drive-sand-dust");
  await hold(page, 0.7, driveCmd(0.6, 1, true));
  await snap("drive-sand-slide");
  await hold(page, 1.2, driveCmd(0.8, -0.4));
  await hold(page, 0.6, driveCmd(0));
  await snap("drive-sand-tracks");
}

/** Dust Valley's motor pool: the task force's Humvees and pickup in their bay, the tanks' apron. */
async function pool(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await onValley(page, "golden", true);
  await run(page, `__echo.teleport(15.5, 50.5)`);
  await run(page, `__echo.setAim(15.5, 44)`);
  await hold(page, 0.4);
  await warmUp(page);
  await snap("pool-golden");
  await run(page, `__echo.camera(${js({ x: 15.5, y: 44, viewHeight: 13 })})`);
  await hold(page, 0.05);
  await snap("pool-bay");
  await run(page, "__echo.camera(null)");
}

/** Which parts to shoot (VEHICLES_ONLY), all by default. */
const only = (process.env.VEHICLES_ONLY ?? "").split(",").filter(Boolean);
const wants = (part: string): boolean => only.length === 0 || only.includes(part);

export const VEHICLE_SCENARIOS: Scenarios = {
  async vehicles(page, snap) {
    if (wants("look")) await look(page, snap);
    if (wants("drive")) await drive(page, snap);
    if (wants("pool")) await pool(page, snap);
    void FIRE;
  },
};
