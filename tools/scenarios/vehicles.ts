/**
 * The vehicles' scenario (docs/tracks/vehicles.md), on Dust Valley:
 *
 * - `vehicles`: a pickup and a Humvee parked on the highway at noon (close, and at play zoom); driving the pickup down
 *   the highway and off it onto the sand (the dust plume, the tyre marks, the body leaning into a turn, the camera
 *   leading the way); the Humvee's gunner firing the M2 from its ring; both at night with their headlamps; a hull
 *   smoking, then burning; the explosion and the burning wreck; the motor pool with its real vehicles.
 *   The hull's health in the HUD for whoever rides, and a soldier crouched behind a pickup's low bonnet (`hull`).
 *   `VEHICLES_ONLY` (comma-separated: look, drive, gunner, night, damage, wreck, pool, hull) shoots a part of it.
 *
 * The page is Dust Valley's: the player is a raider (team 0).
 */
import type { Page } from "playwright-core";
import { fail, reopen, run, warmUp, type Scenarios } from "./common";

const js = (v: unknown): string => JSON.stringify(v);

/** Where on the highway (east of the checkpoint: open asphalt, 10 m wide, running east–west at y ≈ 66). */
export const ROAD = { x: 84, y: 66.5 } as const;

/** Step `seconds` tick by tick with the local player's command forced (null: none), then render. */
export const hold = (page: Page, seconds: number, cmd: Record<string, unknown> | null = null): Promise<unknown> =>
  run(page, `(() => { const g = __scrim.game; const before = g.forced; ${cmd ? `g.forced = { ...before, ...${js(cmd)} };` : ""} try { for (let t = 0; t < ${seconds} - 1e-9; t += 1 / 64) g.advance(1 / 64, false); } finally { g.forced = before; } g.render(); })()`);

const USE = 8;
const FIRE = 1;
const HANDBRAKE = 1 << 9;

/** Press E for a tick, then let go. */
export async function pressUse(page: Page): Promise<void> {
  await hold(page, 1 / 64, { buttons: USE });
  await hold(page, 1 / 64, { buttons: 0 });
}

/** A still world on Dust Valley: no bots, the player unhurt; the hour; the map's vehicles (else none). */
export async function onValley(page: Page, time: string, mapVehicles = false): Promise<void> {
  const id = await run(page, `__scrim.game.sim.map.data.def.id`);
  if (id !== "dust-valley") await reopen(page, "map=dust-valley");
  await run(page, `(() => { const g = __scrim.game; g.restart(); for (const s of g.sim.state.soldiers.filter((s) => s.isBot)) g.sim.removeSoldier(s.id); Object.assign(g.settings, { botsAi: false, godMode: true, fogOfWar: false }); g.applySettings(); ${mapVehicles ? "" : "g.sim.removeVehicles();"} __scrim.timeOfDay(${js(time)}); })()`);
}

/** Put a vehicle of `def` down at (x, y) facing `angle`: its id. */
export const spawn = (page: Page, def: string, x: number, y: number, angle: number): Promise<unknown> => run(page, `__scrim.game.sim.spawnVehicle(${js(def)}, ${x}, ${y}, ${angle}).id`);

/** The local player's seat: [entity, index] (-1s: none). */
export const seat = (page: Page): Promise<unknown> => run(page, `(() => { const s = __scrim.game.sim.soldier(__scrim.game.localId); return [s.seat, s.seatIndex]; })()`);

/** Drive: throttle (+1 forward), steering (+1 right), the handbrake. */
export const driveCmd = (throttle: number, steer = 0, handbrake = false): Record<string, unknown> => ({ moveX: steer, moveY: -throttle, buttons: handbrake ? HANDBRAKE : 0 });

async function look(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await onValley(page, "noon");
  await spawn(page, "pickup", ROAD.x - 3.5, ROAD.y - 1.5, 0.15);
  await spawn(page, "humvee", ROAD.x + 3.5, ROAD.y + 1.6, Math.PI - 0.1);
  await run(page, `__scrim.teleport(${ROAD.x}, ${ROAD.y + 4.5})`);
  await run(page, `__scrim.setAim(${ROAD.x + 3}, ${ROAD.y})`);
  await hold(page, 0.5);
  await warmUp(page);
  await snap("look-noon-play");
  await run(page, `__scrim.camera(${js({ x: ROAD.x - 3.5, y: ROAD.y - 1.5, viewHeight: 7.5 })})`);
  await hold(page, 0.05);
  await snap("look-pickup-close");
  await run(page, `__scrim.camera(${js({ x: ROAD.x + 3.5, y: ROAD.y + 1.6, viewHeight: 7.5 })})`);
  await hold(page, 0.05);
  await snap("look-humvee-close");
  await run(page, "__scrim.camera(null)");
  await run(page, `__scrim.timeOfDay("golden")`);
  await hold(page, 0.3);
  await snap("look-golden-play");
}

/** The open sand south of the base (the south track's desert): 50 m of it east–west at y ≈ 114. */
export const SAND = { x: 12, y: 115.5 } as const;

async function drive(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await onValley(page, "noon");
  // Down the highway: pulling away, at speed.
  await spawn(page, "pickup", ROAD.x - 20, ROAD.y - 1, 0);
  await run(page, `__scrim.teleport(${ROAD.x - 20}, ${ROAD.y - 2.6})`);
  await hold(page, 0.2);
  await pressUse(page);
  const at = await seat(page);
  console.log(`[vehicles] seated: ${js(at)}`);
  if (!Array.isArray(at) || at[1] !== 0) fail("E did not put the player at the pickup's wheel");
  await hold(page, 1.5, driveCmd(1));
  await snap("drive-pulling-away");
  await hold(page, 1.2, driveCmd(1));
  await snap("drive-speed");
  const speed = (await run(page, `(() => { const s = __scrim.game.sim.soldier(__scrim.game.localId); const e = __scrim.game.sim.world.get(s.seat); return Math.hypot(e.vx, e.vy); })()`)) as number;
  console.log(`[vehicles] speed after 2.7 s: ${speed.toFixed(1)} m/s`);
  if (speed < 10) fail("the pickup is not up to speed");
  await pressUse(page);
  // On the sand: the dust plume, the tracks, a slide.
  await spawn(page, "pickup", SAND.x, SAND.y, 0);
  await run(page, `__scrim.teleport(${SAND.x}, ${SAND.y - 1.6})`);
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
  await run(page, `__scrim.teleport(15.5, 50.5)`);
  await run(page, `__scrim.setAim(15.5, 44)`);
  await hold(page, 0.4);
  await warmUp(page);
  await snap("pool-golden");
  await run(page, `__scrim.camera(${js({ x: 15.5, y: 44, viewHeight: 13 })})`);
  await hold(page, 0.05);
  await snap("pool-bay");
  await run(page, "__scrim.camera(null)");
}

/** Add a bot of team `team` at (x, y) facing `aim`: its id. */
export const bot = (page: Page, name: string, team: number, x: number, y: number, aim: number): Promise<unknown> =>
  run(page, `__scrim.game.sim.addSoldier({ name: ${js(name)}, team: ${team}, isBot: true, x: ${x}, y: ${y}, aim: ${aim} }).id`);

/** Soldier `id` presses E for a tick (a puppet: the bots' AI is off), then lets go. */
export async function puppetUse(page: Page, id: number): Promise<void> {
  await run(page, `__scrim.game.puppets.set(${id}, { buttons: ${USE} })`);
  await hold(page, 1 / 64);
  await run(page, `__scrim.game.puppets.set(${id}, { buttons: 0 })`);
  await hold(page, 1 / 64);
}

/** Soldier `id`'s seat: [entity, index]. */
export const seatOf = (page: Page, id: number): Promise<unknown> => run(page, `(() => { const s = __scrim.game.sim.soldier(${id}); return [s.seat, s.seatIndex]; })()`);

/** The Humvee's gunner firing the M2 from its ring at raiders down the road, a bot at the wheel. */
async function gunner(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await onValley(page, "golden");
  const hv = (await spawn(page, "humvee", ROAD.x, ROAD.y, 0)) as number;
  // A task force driver: the player gets in behind it and climbs up into the ring (key 2).
  await run(page, `(() => { const s = __scrim.game.sim.soldier(__scrim.game.localId); s.team = 1; })()`);
  const driver = (await bot(page, "Hawk", 1, ROAD.x + 0.35, ROAD.y - 1.7, 0)) as number;
  await puppetUse(page, driver);
  await run(page, `__scrim.teleport(${ROAD.x - 0.85}, ${ROAD.y + 1.8})`);
  await hold(page, 0.1);
  await pressUse(page);
  await hold(page, 1 / 64, { slot: 1 });
  await hold(page, 1 / 64, { slot: -1 });
  const at = await seat(page);
  console.log(`[vehicles] the gunner: ${js(at)}, the driver: ${js(await seatOf(page, driver))}, humvee ${hv}`);
  if (!Array.isArray(at) || at[1] !== 1) fail("the player is not in the Humvee's ring");
  // Raiders up the road to the east.
  for (const [i, dy] of [-2.5, 1, 3.5].entries()) await bot(page, `R${i}`, 0, ROAD.x + 22 + i * 2, ROAD.y + dy, Math.PI);
  await run(page, `__scrim.setAim(${ROAD.x + 23}, ${ROAD.y})`);
  await hold(page, 1.2);
  await snap("gunner-ring");
  await hold(page, 0.45, { buttons: FIRE });
  await snap("gunner-firing");
  await run(page, `__scrim.camera(${js({ x: ROAD.x - 0.3, y: ROAD.y, viewHeight: 7 })})`);
  await hold(page, 0.3, { buttons: FIRE });
  await snap("gunner-close");
  await run(page, "__scrim.camera(null)");
  // Driving off with the gun held on the target (the driver's puppet at the throttle).
  await run(page, `__scrim.game.puppets.set(${driver}, { moveY: -0.6, moveX: -0.35 })`);
  await hold(page, 1.6, { buttons: FIRE });
  await snap("gunner-moving");
  await run(page, `__scrim.game.puppets.delete(${driver})`);
}

/** Night: a pickup and a Humvee with their headlamps' beams down the highway, a tail lamp braking. */
async function night(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await onValley(page, "night");
  await spawn(page, "pickup", ROAD.x - 6, ROAD.y - 2, 0.05);
  const hv = (await spawn(page, "humvee", ROAD.x + 4, ROAD.y + 2.2, Math.PI)) as number;
  const other = (await bot(page, "Kite", 0, ROAD.x + 4.35, ROAD.y + 2.2 + 1.7, Math.PI)) as number;
  await puppetUse(page, other);
  console.log(`[vehicles] the Humvee's driver: ${js(await seatOf(page, other))} (humvee ${hv})`);
  await run(page, `__scrim.teleport(${ROAD.x - 5.75}, ${ROAD.y - 3.8})`);
  await hold(page, 0.1);
  await pressUse(page);
  await run(page, `__scrim.setAim(${ROAD.x + 10}, ${ROAD.y - 2})`);
  await hold(page, 0.4, driveCmd(0.35));
  await hold(page, 0.4, driveCmd(-1));
  await warmUp(page);
  await snap("night-lights");
  await run(page, `__scrim.camera(${js({ x: ROAD.x - 1, y: ROAD.y, viewHeight: 13 })})`);
  await hold(page, 0.05, driveCmd(-1));
  await snap("night-close");
  // Pulling away down the road, then braking hard: the tail lamps blaze, their red glow on the road behind.
  await run(page, "__scrim.camera(null)");
  await hold(page, 1.6, driveCmd(0.7));
  await hold(page, 0.25, driveCmd(-1));
  await snap("night-braking");
}

/** A hull hurt: smoking at half its hit points, then burning; the explosion; the burning wreck, its column of smoke. */
async function damage(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await onValley(page, "noon");
  const hv = (await spawn(page, "humvee", ROAD.x, ROAD.y, 0.2)) as number;
  const pk = (await spawn(page, "pickup", ROAD.x - 9, ROAD.y - 1, -0.1)) as number;
  await run(page, `__scrim.teleport(${ROAD.x - 3}, ${ROAD.y + 5})`);
  await run(page, `__scrim.setAim(${ROAD.x}, ${ROAD.y})`);
  // Hurt them (a blow straight onto each hull: __scrim.ext.vehicles.hurt): the Humvee to 40 %, smoking; the pickup to
  // 20 %, burning.
  await run(page, `__scrim.ext.vehicles.hurt(${hv}, 600)`);
  await run(page, `__scrim.ext.vehicles.hurt(${pk}, 360)`);
  await hold(page, 2.5);
  await snap("damage-smoke-fire");
  await run(page, `__scrim.camera(${js({ x: ROAD.x - 9, y: ROAD.y - 1, viewHeight: 8 })})`);
  await hold(page, 0.05);
  await snap("damage-burning-close");
  await run(page, "__scrim.camera(null)");
  // The pickup burns down and goes up.
  const t = (await run(page, `(() => { const g = __scrim.game; let t = 0; while (t < 20 && g.sim.world.get(${pk})) { g.advance(1 / 64, false); t += 1 / 64; } g.render(); return t; })()`)) as number;
  console.log(`[vehicles] the pickup burnt down in ${t.toFixed(1)} s`);
  await hold(page, 0.08);
  await snap("wreck-explosion");
  await hold(page, 0.5);
  await snap("wreck-fireball");
  await hold(page, 4);
  await snap("wreck-burning");
  await run(page, `__scrim.camera(${js({ x: ROAD.x - 9, y: ROAD.y - 1, viewHeight: 9 })})`);
  await hold(page, 0.05);
  await snap("wreck-close");
  await run(page, `__scrim.timeOfDay("night")`);
  await hold(page, 0.2);
  await snap("wreck-night");
  await run(page, "__scrim.camera(null)");
}

const CROUCH = 1 << 11;

/** A moment of real time: the HUD's flash and its bar's trail (CSS, on the clock) settle before a still. */
const settle = (page: Page): Promise<void> => page.waitForTimeout(700);

/**
 * The hull's health in the HUD (ui/vehicle-hull.ts) for whoever rides: at the pickup's wheel (hurt, fine), its
 * passenger (burning), the Humvee's gunner (smoking); then cover — a raider crouched behind the pickup's bonnet, a
 * standing shooter's burst across it striking the bonnet, not him (sim/world/steps.ts).
 */
async function hull(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await onValley(page, "noon");
  let pk = (await spawn(page, "pickup", ROAD.x, ROAD.y, 0)) as number;
  await run(page, `__scrim.teleport(${ROAD.x + 0.25}, ${ROAD.y - 1.7})`);
  await hold(page, 0.1);
  await pressUse(page);
  await run(page, `__scrim.ext.vehicles.hurt(${pk}, 170)`);
  await hold(page, 0.6, driveCmd(0.5));
  console.log(`[vehicles] the driver: ${js(await seat(page))}`);
  await settle(page);
  await snap("hull-driver");
  // Its passenger, a bot at the wheel, the hull on fire.
  await onValley(page, "noon");
  pk = (await spawn(page, "pickup", ROAD.x, ROAD.y, 0)) as number;
  const driver = (await bot(page, "Jackal", 0, ROAD.x + 0.25, ROAD.y - 1.7, 0)) as number;
  await puppetUse(page, driver);
  await run(page, `__scrim.teleport(${ROAD.x + 0.25}, ${ROAD.y + 1.7})`);
  await hold(page, 0.1);
  await pressUse(page);
  await run(page, `__scrim.ext.vehicles.hurt(${pk}, 360)`);
  await hold(page, 1);
  console.log(`[vehicles] the passenger: ${js(await seat(page))}, the driver: ${js(await seatOf(page, driver))}`);
  await settle(page);
  await snap("hull-passenger-burning");
  // The Humvee's gunner, its hull smoking.
  await onValley(page, "golden");
  const hv = (await spawn(page, "humvee", ROAD.x, ROAD.y, 0)) as number;
  await run(page, `(() => { const s = __scrim.game.sim.soldier(__scrim.game.localId); s.team = 1; })()`);
  const hd = (await bot(page, "Hawk", 1, ROAD.x + 0.35, ROAD.y - 1.7, 0)) as number;
  await puppetUse(page, hd);
  await run(page, `__scrim.teleport(${ROAD.x - 0.85}, ${ROAD.y + 1.8})`);
  await hold(page, 0.1);
  await pressUse(page);
  await hold(page, 1 / 64, { slot: 1 });
  await hold(page, 1 / 64, { slot: -1 });
  await run(page, `__scrim.ext.vehicles.hurt(${hv}, 600)`);
  await run(page, `__scrim.setAim(${ROAD.x + 15}, ${ROAD.y - 3})`);
  await hold(page, 1.2);
  console.log(`[vehicles] the gunner: ${js(await seat(page))}`);
  await settle(page);
  await snap("hull-gunner-smoking");
  // Cover: a raider crouched behind the pickup's bonnet; the player, standing across it, fires a burst at him.
  await onValley(page, "noon");
  await run(page, `(() => { const s = __scrim.game.sim.soldier(__scrim.game.localId); s.team = 1; })()`);
  pk = (await spawn(page, "pickup", ROAD.x, ROAD.y, 0)) as number;
  const hid = (await bot(page, "Viper", 0, ROAD.x + 1.9, ROAD.y + 1.6, -Math.PI / 2)) as number;
  await run(page, `__scrim.game.puppets.set(${hid}, { buttons: ${CROUCH}, aimAngle: ${-Math.PI / 2} })`);
  await run(page, `__scrim.teleport(${ROAD.x + 1.9}, ${ROAD.y - 6})`);
  await run(page, `__scrim.setAim(${ROAD.x + 1.9}, ${ROAD.y + 1.6})`);
  await run(page, `__scrim.camera(${js({ x: ROAD.x + 1.2, y: ROAD.y - 1.2, viewHeight: 11 })})`);
  await hold(page, 0.4);
  const before = await run(page, `__scrim.game.sim.world.get(${pk}).hp`);
  // Mid-burst: the tracers ending on the bonnet, its sparks.
  await hold(page, 0.2, { buttons: FIRE });
  const after = await run(page, `[__scrim.game.sim.world.get(${pk}).hp, __scrim.game.sim.soldier(${hid}).hp, __scrim.game.sim.soldier(${hid}).crouch]`);
  console.log(`[vehicles] cover: the pickup ${js(before)} → ${js(after)} (its hp, the crouched raider's hp and crouch)`);
  await snap("hull-cover");
  await run(page, "__scrim.camera(null)");
  await run(page, `__scrim.game.puppets.delete(${hid})`);
}

/** Which parts to shoot (VEHICLES_ONLY), all by default. */
const only = (process.env.VEHICLES_ONLY ?? "").split(",").filter(Boolean);
const wants = (part: string): boolean => only.length === 0 || only.includes(part);

export const VEHICLE_SCENARIOS: Scenarios = {
  async vehicles(page, snap) {
    if (wants("look")) await look(page, snap);
    if (wants("drive")) await drive(page, snap);
    if (wants("gunner")) await gunner(page, snap);
    if (wants("night")) await night(page, snap);
    if (wants("damage")) await damage(page, snap);
    if (wants("pool")) await pool(page, snap);
    if (wants("hull")) await hull(page, snap);
  },
};
