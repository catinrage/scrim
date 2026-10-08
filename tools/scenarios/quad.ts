/**
 * The quad's scenario (sim/content/vehicles.ts QUAD; client/looks/vehicles/models-quad.ts), on Dust Valley:
 *
 * - `quad`: parked on the highway at noon, close, and beside a pickup for scale, with two riders astride another;
 *   the player its pillion behind a raider at the bars, out on the sand (the dust, the tracks, the pop over bumps);
 *   firing sideways at task force soldiers abeam as it drives; at night with its headlamps; set on fire, going up, its
 *   wreck. `QUAD_ONLY` (comma-separated: look, ride, shoot, night, wreck) shoots a part of it.
 *
 * The page is Dust Valley's: the player is a raider (team 0).
 */
import type { Page } from "playwright-core";
import { fail, run, warmUp, type Scenarios } from "./common";
import { bot, driveCmd, hold, onValley, pressUse, puppetUse, ROAD, SAND, seat, seatOf, spawn } from "./vehicles";

const js = (v: unknown): string => JSON.stringify(v);
const FIRE = 1;

/** The camera on (x, y), `viewHeight` m of floor tall (null: back on the player). */
const camera = (page: Page, at: { x: number; y: number; viewHeight: number } | null): Promise<unknown> => run(page, `__scrim.camera(${js(at)})`);

/** Soldier `id` drives (a puppet: throttle +1 forward, steering +1 right), or lets go (null). */
const steer = (page: Page, id: number, cmd: Record<string, unknown> | null): Promise<unknown> =>
  run(page, cmd ? `__scrim.game.puppets.set(${id}, ${js(cmd)})` : `__scrim.game.puppets.delete(${id})`);

/** Two raiders astride a quad at (x, y) facing `angle`: its rider and its pillion (puppets). Their ids. */
async function crewed(page: Page, x: number, y: number, angle: number): Promise<[number, number]> {
  const q = (await spawn(page, "quad", x, y, angle)) as number;
  const c = Math.cos(angle);
  const n = Math.sin(angle);
  const rider = (await bot(page, "Jackal", 0, x + c * 0.12 + n * 1.2, y + n * 0.12 - c * 1.2, angle)) as number;
  await puppetUse(page, rider);
  const pillion = (await bot(page, "Viper", 0, x - c * 0.5 - n * 1.2, y - n * 0.5 + c * 1.2, angle)) as number;
  await puppetUse(page, pillion);
  console.log(`[quad] quad ${q}: rider ${js(await seatOf(page, rider))}, pillion ${js(await seatOf(page, pillion))}`);
  // (Their spawn protection's glow worn off.)
  await hold(page, 3.5);
  return [rider, pillion];
}

/** Parked, close; beside a pickup for scale; another with its two riders astride. */
async function look(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await onValley(page, "noon");
  await spawn(page, "quad", ROAD.x, ROAD.y - 2, 0.35);
  await spawn(page, "pickup", ROAD.x + 0.8, ROAD.y + 1.6, 0.05);
  const [rider, pillion] = await crewed(page, ROAD.x - 4.5, ROAD.y + 1.2, -0.4);
  await run(page, `__scrim.teleport(${ROAD.x - 2}, ${ROAD.y + 5})`);
  await run(page, `__scrim.setAim(${ROAD.x}, ${ROAD.y})`);
  // The pillion looks out to the right, its rider ahead.
  await steer(page, pillion, { aimAngle: -0.4 + Math.PI / 2, aimDist: 8 });
  await hold(page, 0.6);
  await warmUp(page);
  await camera(page, { x: ROAD.x, y: ROAD.y - 2, viewHeight: 4.2 });
  await hold(page, 0.05);
  await snap("quad-parked-close");
  await camera(page, { x: ROAD.x - 1.2, y: ROAD.y, viewHeight: 10 });
  await hold(page, 0.05);
  await snap("quad-beside-pickup");
  await camera(page, { x: ROAD.x - 4.5, y: ROAD.y + 1.2, viewHeight: Number(process.env.QUAD_CLOSE ?? 4.6) });
  await hold(page, 0.05);
  await snap("quad-riders-close");
  await camera(page, null);
  await steer(page, rider, null);
  await steer(page, pillion, null);
}

/** The player the pillion behind a raider driving out across the sand: the dust, the tracks, a slide, the pops. */
async function ride(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await onValley(page, "noon");
  await spawn(page, "quad", SAND.x, SAND.y, 0);
  const rider = (await bot(page, "Jackal", 0, SAND.x + 0.12, SAND.y - 1.2, 0)) as number;
  await puppetUse(page, rider);
  await run(page, `__scrim.teleport(${SAND.x - 0.5}, ${SAND.y + 1.2})`);
  await hold(page, 0.1);
  await pressUse(page);
  const at = await seat(page);
  console.log(`[quad] the pillion: ${js(at)}, the rider: ${js(await seatOf(page, rider))}`);
  if (!Array.isArray(at) || at[1] !== 1) fail("the player is not the quad's pillion");
  // (Their spawn protection's glow worn off.)
  await hold(page, 3.5);
  await run(page, `__scrim.setAim(${SAND.x + 30}, ${SAND.y - 3})`);
  await steer(page, rider, driveCmd(1));
  await hold(page, 1.7);
  await warmUp(page);
  await snap("ride-sand-dust");
  const me = await run(page, `(() => { const s = __scrim.game.sim.soldier(__scrim.game.localId); return [s.x, s.y]; })()`);
  const [x, y] = me as [number, number];
  await camera(page, { x: x + 1.5, y, viewHeight: 7 });
  await hold(page, 0.05);
  await snap("ride-close");
  await camera(page, null);
  await steer(page, rider, driveCmd(0.8, -0.9));
  await hold(page, 0.8);
  await snap("ride-sand-slide");
  await camera(page, null);
  await steer(page, rider, null);
}

/** The pillion firing sideways at task force soldiers abeam while the raider at the bars drives along the highway. */
async function shoot(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await onValley(page, "golden");
  await spawn(page, "quad", ROAD.x - 22, ROAD.y - 1, 0);
  const rider = (await bot(page, "Jackal", 0, ROAD.x - 22 + 0.12, ROAD.y - 2.2, 0)) as number;
  await puppetUse(page, rider);
  await run(page, `__scrim.teleport(${ROAD.x - 22.5}, ${ROAD.y + 0.2})`);
  await hold(page, 0.1);
  await pressUse(page);
  for (const [i, dx] of [-4, 1, 6].entries()) await bot(page, `T${i}`, 1, ROAD.x + dx, ROAD.y - 11, Math.PI / 2);
  // (Spawn protection's glow worn off.)
  await hold(page, 3.5);
  await steer(page, rider, driveCmd(0.45));
  await hold(page, 1.6);
  await run(page, `__scrim.setAim(${ROAD.x - 2}, ${ROAD.y - 11})`);
  await hold(page, 0.4);
  await warmUp(page);
  await hold(page, 0.25, { buttons: FIRE });
  await snap("shoot-sideways");
  const me = await run(page, `(() => { const s = __scrim.game.sim.soldier(__scrim.game.localId); return [s.x, s.y]; })()`);
  const [x, y] = me as [number, number];
  await camera(page, { x: x + 0.5, y: y - 2, viewHeight: 7.5 });
  await hold(page, 0.12, { buttons: FIRE });
  await snap("shoot-close");
  await camera(page, null);
  await steer(page, rider, null);
}

/** Night: two quads with their headlamps down the highway, one braking (its tail lamps). */
async function night(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await onValley(page, "night");
  const [rider] = await crewed(page, ROAD.x - 8, ROAD.y - 1.5, 0.08);
  await run(page, `__scrim.teleport(${ROAD.x - 4}, ${ROAD.y + 3})`);
  await run(page, `__scrim.setAim(${ROAD.x + 6}, ${ROAD.y})`);
  await steer(page, rider, driveCmd(0.5));
  await hold(page, 0.9);
  await steer(page, rider, driveCmd(-1));
  await hold(page, 0.2);
  await warmUp(page);
  await snap("night-headlamps");
  await camera(page, { x: ROAD.x - 2, y: ROAD.y - 1, viewHeight: 9 });
  await hold(page, 0.05);
  await snap("night-close");
  await camera(page, null);
  await steer(page, rider, null);
}

/** Set on fire, burning down, going up; its wreck. */
async function wreck(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await onValley(page, "noon");
  const q = (await spawn(page, "quad", ROAD.x, ROAD.y, 0.3)) as number;
  await run(page, `__scrim.teleport(${ROAD.x - 3}, ${ROAD.y + 6})`);
  await run(page, `__scrim.setAim(${ROAD.x}, ${ROAD.y})`);
  await run(page, `__scrim.ext.vehicles.hurt(${q}, 125)`);
  await hold(page, 2);
  await warmUp(page);
  await camera(page, { x: ROAD.x, y: ROAD.y, viewHeight: 6 });
  await hold(page, 0.05);
  await snap("wreck-burning-quad");
  const t = (await run(page, `(() => { const g = __scrim.game; let t = 0; while (t < 20 && g.sim.world.get(${q})) { g.advance(1 / 64, false); t += 1 / 64; } g.render(); return t; })()`)) as number;
  console.log(`[quad] it burnt down in ${t.toFixed(1)} s`);
  await hold(page, 0.12);
  await snap("wreck-explosion");
  await hold(page, 5);
  await snap("wreck-after");
  await camera(page, null);
}

/** Which parts to shoot (QUAD_ONLY), all by default. */
const only = (process.env.QUAD_ONLY ?? "").split(",").filter(Boolean);
const wants = (part: string): boolean => only.length === 0 || only.includes(part);

export const QUAD_SCENARIOS: Scenarios = {
  async quad(page, snap) {
    if (wants("look")) await look(page, snap);
    if (wants("ride")) await ride(page, snap);
    if (wants("shoot")) await shoot(page, snap);
    if (wants("night")) await night(page, snap);
    if (wants("wreck")) await wreck(page, snap);
  },
};
