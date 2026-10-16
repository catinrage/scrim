/**
 * Big matches (sim/recipe.ts MAX_PLAYERS: 64 soldiers), real GPU:
 *
 * - `big-matches`: Team Deathmatch 32 v 32 on Dust Yard with no time limit (`?bots=31v32&minutes=0`), the bots
 *   fighting and the player spared: what a client's tick (the server's step and the replica's sync, `advance`) and a
 *   frame (drawn and finished by the GPU) take — then on Dust Valley; stills of the fight, of Tab's scoreboard of 64,
 *   and of the bar's clock with no time limit (∞).
 *
 * Every check logs `[big] ok: …` and fails the run otherwise.
 */
import type { Page } from "playwright-core";
import { fail, reopen, run, type Scenarios } from "./common";
import { hold } from "./effects-kit";
import { frameAt, stage } from "./signature-kit";
import { clip, settle } from "./ui-kit";

function check(ok: boolean, label: string): void {
  console.log(`[big] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

const get = async <T>(page: Page, expr: string): Promise<T> => JSON.parse((await run(page, `JSON.stringify(${expr})`)) as string) as T;

/** A client's tick (ms, median and 95th percentile over `ticks`): the match's server steps, the replica syncs. */
const tickMs = (page: Page, ticks = 192): Promise<{ median: number; p95: number }> =>
  get(
    page,
    `(() => { const g = __scrim.game; const t = [];
      for (let i = 0; i < ${ticks}; i++) { const t0 = performance.now(); g.advance(1 / 64, false); t.push(performance.now() - t0); }
      t.sort((a, b) => a - b); const r = (x) => Math.round(x * 100) / 100;
      return { median: r(t[t.length >> 1]), p95: r(t[Math.floor(t.length * 0.95)]) }; })()`,
  );

/** A frame drawn and finished by the GPU (ms, the median of `n`), with the camera where it is. */
const frameMs = (page: Page, n = 15): Promise<number> =>
  get(
    page,
    `(() => { const g = __scrim.game; const gl = g.renderer.gl; const px = new Uint8Array(4); const t = [];
      g.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      for (let i = 0; i < ${n}; i++) { const t0 = performance.now(); g.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); t.push(performance.now() - t0); }
      t.sort((a, b) => a - b); return Math.round(t[t.length >> 1] * 10) / 10; })()`,
  );

/** The fight: 64 soldiers, the bots' AI on, fog of war off (every body drawn), the player spared. */
async function bigFight(page: Page, map: string, bots = "31v32"): Promise<{ soldiers: number; alive: number; kills: number }> {
  await reopen(page, `mode=tdm&map=${map}&bots=${bots}&minutes=0&limit=0`);
  await stage(page, { time: "golden", ai: true, keepBots: 63, fog: false, god: true });
  await hold(page, 14);
  return get(page, `(() => { const s = __scrim.game.sim.state.soldiers; return { soldiers: s.length, alive: s.filter((x) => x.alive).length, kills: s.reduce((n, x) => n + x.kills, 0) }; })()`);
}

export const BIG_MATCH_SCENARIOS: Scenarios = {
  async "big-matches"(page, snap) {
    // The yardstick: five a side on Dust Yard.
    await bigFight(page, "dust-yard", "4v5");
    const small = await tickMs(page);
    await run(page, "__scrim.camera(null)");
    console.log(`[big] dust-yard 5v5 (the yardstick): client tick median ${small.median} ms, p95 ${small.p95} ms; frame ${await frameMs(page)} ms following the player`);
    for (const map of ["dust-valley", "dust-yard"]) {
      const fight = await bigFight(page, map);
      // (On the valley the sides take longer than the hold to meet: there, only that all 64 are in.)
      check(fight.soldiers === 64 && (map === "dust-valley" || fight.kills > 0), `${map}: 64 soldiers in the match (${JSON.stringify(fight)})`);
      const tick = await tickMs(page);
      await run(page, "__scrim.camera(null)");
      const follow = await frameMs(page);
      console.log(`[big] ${map} 32v32: client tick median ${tick.median} ms, p95 ${tick.p95} ms; frame ${follow} ms following the player`);
    }
    // Dust Yard (the last): the fight from above its middle, most of the yard in view.
    await frameAt(page, snap, "1-fight", [32, 24, 34]);
    console.log(`[big] dust-yard frame over the whole fight: ${await frameMs(page)} ms`);

    // Tab: the scoreboard of 64, dense, two sides of 32.
    await page.keyboard.down("Tab");
    await hold(page, 0.1);
    await settle(page);
    const board = await get<{ density: string; rows: number[] }>(
      page,
      `(() => { const s = document.querySelector('[data-ui="scoreboard"]'); return { density: s.dataset.density, rows: [...s.querySelectorAll("tbody")].map((b) => b.children.length) }; })()`,
    );
    check(board.density === "dense" && board.rows.join() === "32,32", `the scoreboard: 32 rows a side, dense (${JSON.stringify(board)})`);
    const fits = await get<boolean>(
      page,
      `(() => { const s = document.querySelector('[data-ui="scoreboard"]'); const b = s.getBoundingClientRect(); const f = s.querySelector(".score-foot").getBoundingClientRect();
        return b.top >= 0 && b.bottom <= innerHeight && f.bottom <= b.bottom; })()`,
    );
    check(fits, "the scoreboard fits the screen, its foot line too");
    await frameAt(page, snap, "2-scoreboard", null);
    await page.keyboard.up("Tab");
    await hold(page, 0.1);

    // The bar: no time limit, the clock ∞.
    const clock = await get<string>(page, `document.querySelector(".mode-clock")?.textContent ?? ""`);
    check(clock === "∞", `the clock with no time limit reads ∞ (${clock})`);
    await run(page, "__scrim.game.render()");
    await settle(page);
    const r = await get<number[]>(page, `(() => { const b = document.querySelector('[data-ui="mode-bar"]').getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; })()`);
    await clip(page, "3-clock", Math.floor(r[0]! - 24), Math.floor(r[1]! - 12), Math.ceil(r[2]! + 48), Math.ceil(r[3]! + 24));
  },
};
