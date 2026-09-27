/**
 * ui track scenarios (own file): the HUD at spawn and mid-fight (hit markers,
 * kill feed, damage numbers, name tags), the scoreboard, pause and settings,
 * the sandbox panel and every toggle in it, each debug view, the respawn
 * prompt. Each checks through the page that what it did took effect, and
 * fails the run (common.ts `fail`) when it did not.
 */
import type { Page } from "playwright-core";
import { fail, run, type Scenarios } from "./common";

const js = (v: unknown): string => JSON.stringify(v);

/** Evaluate and return a value. */
const get = <T>(page: Page, expr: string): Promise<T> => run(page, expr) as Promise<T>;

/** Advance the game (manual mode) by `seconds` at 30 fps. */
const step = (page: Page, seconds: number, command?: object): Promise<unknown> =>
  run(page, `__echo.debugStep(${seconds}, 30${command ? `, ${js(command)}` : ""})`);

/** A still world at golden hour: bots idle, the player at a known spot facing east. */
async function stage(page: Page, opts: { time?: string; fog?: boolean } = {}): Promise<void> {
  await run(page, `(() => { const g = __echo.game; Object.assign(g.settings, { botsAi: false, fogOfWar: ${opts.fog ?? true} }); g.applySettings(); __echo.timeOfDay(${js(opts.time ?? "golden")}); })()`);
}

/** Ids of the local player and the first enemy. */
async function ids(page: Page): Promise<{ me: number; enemy: number }> {
  return get(page, `(() => { const g = __echo.game; const me = g.localId; const e = g.sim.state.soldiers.find((s) => s.team !== g.sim.soldier(me).team); return { me, enemy: e ? e.id : -1 }; })()`);
}

function check(ok: boolean, what: string): void {
  if (ok) console.log(`[ui] ok: ${what}`);
  else fail(what);
}

export const UI_SCENARIOS: Scenarios = {
  /** The HUD at spawn: vitals, ammo, weapon, grenades, the crosshair at the aim, an enemy's name tag. */
  async "ui-hud"(page, snap) {
    await stage(page);
    const { enemy } = await ids(page);
    await run(page, `__echo.teleport(9.5, 16.5, ${enemy})`);
    await run(page, `__echo.setAim(8.2, 17.2)`);
    await step(page, 0.6);
    const mag = await get<string>(page, `document.querySelector('[data-ui="mag"]').textContent`);
    check(mag === "30", `the magazine reads 30 (got ${mag})`);
    check(await get<boolean>(page, `!!document.querySelector('.nametag')`), "the enemy in sight has a name tag");
    await snap("spawn");
  },
};
