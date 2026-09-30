/**
 * The drone's scenario (docs/tracks/drone.md), on Dust Valley:
 *
 * - `launch`: the base's drone station at noon — the table with its quad charging on the pad; E, the soldier behind
 *   the table, the quad lifting off it, the camera gliding over as the feed comes up; the feed over the base at noon,
 *   golden hour and night; let go, the drone flying home to the pad.
 * `DRONE_ONLY` (comma-separated part names) shoots a part of it.
 *
 * The page is Dust Valley's: the player is a raider (team 0)... the task force (team 1) holds the west, where its
 * station is (42.5, 91.5, beside the ops hut by the helipad).
 */
import type { Page } from "playwright-core";
import { fail, reopen, run, warmUp, type Scenarios } from "./common";

const js = (v: unknown): string => JSON.stringify(v);

/** The task force's station (sim placement at 42.5, 91.5, facing north). */
const STATION = { x: 42.5, y: 91.5 } as const;

const USE = 8;
const FIRE = 1;
const NEXT = 1 << 6;
const PREV = 1 << 7;

/** Step `seconds` tick by tick with the local player's command forced (null: none), then render. */
const hold = (page: Page, seconds: number, cmd: Record<string, unknown> | null = null): Promise<unknown> =>
  run(page, `(() => { const g = __echo.game; const before = g.forced; ${cmd ? `g.forced = { ...before, ...${js(cmd)} };` : ""} try { for (let t = 0; t < ${seconds} - 1e-9; t += 1 / 64) g.advance(1 / 64, false); } finally { g.forced = before; } g.render(); })()`);

async function tap(page: Page, buttons: number): Promise<void> {
  await hold(page, 1 / 64, { buttons });
  await hold(page, 1 / 64, { buttons: 0 });
}

const feed = (page: Page): Promise<Record<string, number | string> | null> => run(page, "__echo.ext.drone.feed()") as Promise<Record<string, number | string> | null>;

/** A still world on Dust Valley: no bots, the AI off, the player unhurt, on the task force; the hour. */
async function onValley(page: Page, time: string): Promise<void> {
  const id = await run(page, `__echo.game.sim.map.data.def.id`);
  if (id !== "dust-valley") await reopen(page, "map=dust-valley");
  await run(page, `(() => { const g = __echo.game; for (const s of g.sim.state.soldiers.filter((s) => s.isBot)) g.sim.removeSoldier(s.id); Object.assign(g.settings, { botsAi: false, godMode: true, fogOfWar: true }); g.applySettings(); __echo.timeOfDay(${js(time)}); })()`);
}

async function launch(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await onValley(page, "noon");
  await run(page, `__echo.teleport(${STATION.x}, ${STATION.y + 1.6})`);
  await run(page, `__echo.setAim(${STATION.x}, ${STATION.y - 6})`);
  await hold(page, 0.3);
  await run(page, `__echo.camera(${js({ x: STATION.x, y: STATION.y + 0.4, viewHeight: 5 })})`);
  await hold(page, 0.05);
  await warmUp(page);
  await snap("station-noon");
  await tap(page, USE);
  const f = await feed(page);
  console.log(`[drone] launched: ${js(f)}`);
  if (!f) fail("E at the station did not launch its drone");
  await run(page, `__echo.camera(${js({ x: STATION.x, y: STATION.y + 0.3, viewHeight: 6 })})`);
  await hold(page, 0.7);
  await snap("station-liftoff");
  await run(page, "__echo.camera(null)");
  await hold(page, 1.2);
  await snap("feed-rising");
  await hold(page, 2.5);
  // Out over the base, north-west toward the square.
  await hold(page, 2.2, { moveX: -0.5, moveY: -0.85 });
  await hold(page, 1.2);
  await snap("feed-noon");
  await run(page, `__echo.timeOfDay("golden")`);
  await hold(page, 0.3);
  await snap("feed-golden");
  await run(page, `__echo.timeOfDay("night")`);
  await hold(page, 0.3);
  await snap("feed-night");
  await run(page, `__echo.timeOfDay("noon")`);
  console.log(`[drone] feed: ${js(await feed(page))}`);
  await tap(page, USE);
  await hold(page, 0.6);
  await snap("released");
}

async function probe(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await onValley(page, "noon");
  await run(page, `__echo.teleport(${STATION.x}, ${STATION.y + 1.6})`);
  await hold(page, 0.2);
  await tap(page, USE);
  await hold(page, 4);
  await hold(page, 1.5, { moveX: 1 });
  await hold(page, 2);
  const f = (await feed(page))!;
  const sun = await run(page, "JSON.stringify(__echo.game.renderer ? 1 : 0)");
  console.log(`[drone] probe feed ${js(f)} ${sun}`);
  await run(page, `__echo.camera(${js({ x: f.x as number, y: f.y as number, viewHeight: 5 })})`);
  await hold(page, 0.02);
  await snap("probe-shadow");
  console.log(`[drone] entities ${js(await run(page, "__echo.ext.entities.stats()"))}`);
  await run(page, `__echo.timeOfDay("golden")`);
  await hold(page, 0.02);
  await snap("probe-shadow-golden");
  await run(page, "__echo.camera(null)");
}

const PARTS: Readonly<Record<string, (page: Page, snap: (name: string) => Promise<void>) => Promise<void>>> = { launch, probe };

export const DRONE_SCENARIOS: Scenarios = {
  async drone(page, snap) {
    const only = (process.env.DRONE_ONLY ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    for (const [name, part] of Object.entries(PARTS)) if (only.length === 0 || only.includes(name)) await part(page, snap);
  },
};
