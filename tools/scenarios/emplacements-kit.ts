/**
 * The emplacements' scenario helpers (tools/scenarios/emplacements.ts, emplacements-playtest.ts): Dust Valley's
 * raider nest at the town's gate and the mortar yard's pit, stepping the game tick by tick with the local player's
 * command forced, manning, a quiet valley at an hour, bots placed by hand.
 */
import type { Page } from "playwright-core";
import { reopen, run } from "./common";

export const js = (v: unknown): string => JSON.stringify(v);

/** The raiders' M2 nest at the town's gate, facing west (sim placement at 116.5, 56.5), and the mortar yard's pit. */
export const NEST = { x: 116.5, y: 56.5 } as const;
export const PIT = { x: 137.5, y: 112.5 } as const;

/** Step `seconds` tick by tick with the local player's command forced (null: none), then render. */
export const hold = (page: Page, seconds: number, cmd: Record<string, unknown> | null = null): Promise<unknown> =>
  run(page, `(() => { const g = __scrim.game; const before = g.forced; ${cmd ? `g.forced = { ...before, ...${js(cmd)} };` : ""} try { for (let t = 0; t < ${seconds} - 1e-9; t += 1 / 64) g.advance(1 / 64, false); } finally { g.forced = before; } g.render(); })()`);

/** Step until `cond` (page JS) holds, or `max` seconds; then render. */
export const until = (page: Page, cond: string, max: number): Promise<unknown> =>
  run(page, `(() => { const g = __scrim.game; let t = 0; while (t < ${max}) { g.advance(1 / 64, false); t += 1 / 64; if (${cond}) break; } g.render(); return t; })()`);

export const FIRE = 1;
export const USE = 8;

/** Press E for a tick, then let go. */
export async function pressUse(page: Page): Promise<void> {
  await hold(page, 1 / 64, { buttons: USE });
  await hold(page, 1 / 64, { buttons: 0 });
}

export async function seated(page: Page): Promise<{ def: string } | null> {
  return (await run(page, "__scrim.ext.seats.seated()")) as { def: string } | null;
}

/** A still world on Dust Valley: no bots, the AI off, the player unhurt; the hour. */
export async function onValley(page: Page, time: string): Promise<void> {
  const id = await run(page, `__scrim.game.sim.map.data.def.id`);
  if (id !== "dust-valley") await reopen(page, "map=dust-valley");
  await run(page, `(() => { const g = __scrim.game; for (const s of g.sim.state.soldiers.filter((s) => s.isBot)) g.sim.removeSoldier(s.id); Object.assign(g.settings, { botsAi: false, godMode: true, fogOfWar: true }); g.applySettings(); __scrim.timeOfDay(${js(time)}); })()`);
}

/** Add a bot of team `team` standing at (x, y), aiming along `aim`: its id. */
export const bot = (page: Page, name: string, team: number, x: number, y: number, aim: number): Promise<unknown> =>
  run(page, `__scrim.game.sim.addSoldier({ name: ${js(name)}, team: ${team}, isBot: true, x: ${x}, y: ${y}, aim: ${aim} }).id`);
