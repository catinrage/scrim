/**
 * Seats on a server, from a joined player's screen (docs/plan M8.8; CS the yardstick): a real server on a port of
 * this machine playing Strike on Dust Strike — server/dedicated.ts behind server/ws-host.ts, on its own 64 Hz loop —
 * and the page joining it as Ada while a round is played (`?join=…&side=0`).
 *
 *   watching:      come late, she watches with the Raiders — the camera on a living Raider, the bar saying she plays
 *                  when the next round begins — and no bot left its body for her
 *   reconnecting:  her link is cut under the server's end and the line stays down: "Connection lost · reconnecting N s"
 *                  at the top; the line back up, she is in her seat again and the notice goes
 *
 * SEATS_SHOTS=watching: only those. Every check logs `[seats] ok: …` and fails the run otherwise.
 *
 *   bun tools/shot.ts seats [outDir]
 */
import type { Page } from "playwright-core";
import type { Sim } from "../../src/sim/sim";
import { strikeOf } from "../../src/sim/strike/state";
import { fail, reopenLive, run, type Scenarios } from "./common";
import { serve } from "./served";
import { settle } from "./ui-kit";

function check(ok: boolean, label: string): void {
  console.log(`[seats] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

const get = async <T>(page: Page, expr: string): Promise<T> => JSON.parse((await run(page, `JSON.stringify(${expr})`)) as string) as T;
const until = (page: Page, js: string, timeout = 60_000): Promise<unknown> => page.waitForFunction(js, null, { timeout, polling: 50 });

/**
 * Wait until the page keeps up with `sim`'s server: its replica within a few ticks of the server's, a second on end (a
 * page that has drawn no frame for a while is far behind — on this backend it may even have dropped its link and come
 * back — and catches up). Fails after `seconds`.
 */
async function inStep(page: Page, sim: Sim, seconds = 120): Promise<void> {
  let steady = 0;
  for (let waited = 0; waited < seconds * 1000; waited += 250) {
    const behind = sim.state.tick - ((await run(page, "__scrim.game.driver.view.state.tick")) as number);
    const up = (await run(page, "__scrim.game.trouble() === null")) as boolean;
    steady = up && behind >= 0 && behind < 12 ? steady + 1 : 0;
    if (steady >= 4) return;
    await page.waitForTimeout(250);
  }
  fail(`the page never kept up with its server for a second in ${seconds} s`);
}

/** What the page shows of its place: who it is, whether it watches and with whom, the bar's and the notice's lines. */
interface Shown {
  you: number;
  watcher: { side: number; waits: boolean } | null;
  watched: number;
  bar: string;
  notice: string;
}
const shown = (page: Page): Promise<Shown> =>
  get<Shown>(
    page,
    `(() => { const g = __scrim.game; const q = (x) => document.querySelector(x); const up = (x) => { const n = q(x); return !!n && !n.hidden; };
      return { you: g.localId, watcher: g.watcher, watched: __scrim.ext.spectate.state().watched,
        bar: up('[data-ui="spectate"]') ? (q('[data-ui="spectate"]')?.textContent ?? "").trim() : "",
        notice: up('[data-ui="link-notice"]') ? (q('[data-ui="link-notice"]')?.textContent ?? "").trim() : "" }; })()`,
  );

export const SEATS_SCENARIOS: Scenarios = {
  async seats(page, snap) {
    const wanted = (process.env.SEATS_SHOTS ?? "watching,reconnecting").split(",");
    const still = async (name: string): Promise<void> => {
      if (!wanted.includes(name)) return;
      await settle(page);
      await page.waitForTimeout(300);
      await snap(`seats-${name}`);
    };
    // Three a side, the round under way and long; the bots stand (a page on this backend draws its frames slowly).
    const server = serve({ mode: "strike", map: "dust-strike", bots: "3v3", maxPlayers: 4, idle: "run", name: "Friday night", rules: { botsAi: false }, modeOptions: { freezeTime: 2, roundTime: 175, overTime: 3, buyTime: 2 } }, true);
    const sim = server.dedicated.match.sim;
    try {
      // The page joins and is asked its side (no side in its address): it has loaded the match, and waits.
      await reopenLive(page, `join=${encodeURIComponent(`ws://${server.address}`)}&name=Ada&netgraph=0`);
      await until(page, "__scrim.screen === 'playing' && __scrim.ext.server.status().pick !== null", 180_000);
      // The match starts over now (a page on this backend loads for long: the round it came in has run out), and its
      // first round is under way when Ada picks the Raiders.
      server.dedicated.match.restart();
      for (let waited = 0; strikeOf(sim.state)!.phase !== "live" && waited < 30_000; waited += 100) await Bun.sleep(100);
      check(strikeOf(sim.state)!.phase === "live", "the round is under way before Ada picks her side");
      const bots = sim.state.soldiers.filter((s) => s.isBot).length;
      await run(page, "__scrim.ext.server.pick(0)");
      await until(page, "__scrim.game?.watcher?.side === 0 && __scrim.ext.spectate.state().watched >= 0", 120_000);
      await inStep(page, sim, 60);
      await page.waitForTimeout(500);
      const watching = await shown(page);
      console.log(`[seats] watching: ${JSON.stringify(watching)}`);
      const followed = sim.soldier(watching.watched);
      check(watching.you < 0 && watching.watcher?.waits === true && followed?.team === 0 && watching.notice === "", `come late, she watches a Raider (${followed?.name}), with no soldier of her own`);
      check(/next round/i.test(watching.bar) && sim.state.soldiers.filter((s) => s.isBot).length === bots, `the bar says when she plays (${watching.bar}); no bot left its body for her`);
      await still("watching");

      // The line goes down under the server's end, and stays down: the page says so, and counts the seat's time.
      server.down = true;
      server.cut(server.links.at(-1)!);
      await until(page, `document.querySelector('[data-ui="link-notice"]')?.dataset.phase === "lost"`, 30_000);
      await page.waitForTimeout(2200);
      const lost = await shown(page);
      console.log(`[seats] reconnecting: ${JSON.stringify(lost)}`);
      check(/Connection lost/i.test(lost.notice) && /reconnecting \d+ s/i.test(lost.notice), `the notice says the link is lost and counts down (${lost.notice})`);
      check(server.log.some((l) => l.startsWith('away: "Ada"')), "the server holds her seat");
      await still("reconnecting");
      // Up again: she is back in her seat — still watching with the Raiders — and the notice goes.
      server.down = false;
      await until(page, `!document.querySelector('[data-ui="link-notice"]') || document.querySelector('[data-ui="link-notice"]').hidden`, 60_000);
      const back = await shown(page);
      check(back.watcher?.side === 0 && server.log.some((l) => l.startsWith('back: "Ada"')), `back in her seat, watching with the Raiders (${JSON.stringify(back.watcher)})`);
    } finally {
      if (process.env.SEATS_LOG) console.log(server.log.join("\n"));
      server.stop();
    }
  },
};
