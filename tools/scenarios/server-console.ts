/**
 * The server's console from the app (docs/plan M9; server/admin/): the page joins a real server (server/dedicated.ts
 * behind server/ws-host.ts, on its own loop) as its operator — the admin token in its address, as the host of a game
 * from the app is —, opens its console and types `status`: the server runs it and its lines come back; then the
 * server speaks to everyone (`say`) and the line is in everyone's chat, as Console. A check that fails, fails the run.
 *
 *   SHOT_W=1920 SHOT_H=1080 bun tools/shot.ts server-console [outDir]
 *
 * Stills: `status` (the console over the match, the server's status in it), `say` (the chat box with the server's line).
 */
import type { Page } from "playwright-core";
import { HeadlessClient } from "../net-client";
import { fail, reopenLive, run, type Scenarios } from "./common";
import { serve } from "./served";
import { settle } from "./ui-kit";

const check = (ok: boolean, what: string): void => {
  if (ok) console.log(`[server-console] ok: ${what}`);
  else fail(what);
};

const json = async <T>(page: Page, js: string): Promise<T> => JSON.parse((await run(page, `JSON.stringify(${js})`)) as string) as T;
const until = (page: Page, js: string, timeout = 60_000): Promise<unknown> => page.waitForFunction(js, null, { timeout, polling: 50 });

export const SERVER_CONSOLE_SCENARIOS: Scenarios = {
  async "server-console"(page, snap) {
    const real = serve({ bots: "3v3", maxPlayers: 6, name: "Friday night", adminToken: "sesame", idle: "run" }, true);
    const others: HeadlessClient[] = [];
    try {
      const bo = await HeadlessClient.join(real.address, "Bo");
      others.push(bo);
      bo.enter();
      await reopenLive(page, `join=ws://${real.address}&admin=sesame&name=Ada&side=0&menu=0`);
      await until(page, "__scrim.ready && __scrim.screen === 'playing' && __scrim.ext.server.status().you >= 0", 180_000);
      check(real.log.some((l) => l.includes('"Ada"') && l.includes("the match's operator")), "the page joined as the server's operator");
      await page.waitForTimeout(1500);
      // The console: `status` goes to the server, and its lines come back.
      await page.keyboard.press("Backquote");
      await until(page, "__scrim.ext.console.state().open");
      await page.keyboard.type("status");
      await page.keyboard.press("Enter");
      await until(page, `__scrim.ext.console.lines().some((l) => l.includes('"Ada" (operator) (you)'))`, 20_000);
      const lines = await json<string[]>(page, "__scrim.ext.console.lines()");
      check(lines.some((l) => l.includes("Friday night")) && lines.some((l) => l.includes('"Bo"') && l.includes("127.0.0.1")), "status came back from the server: its name, its players with their addresses");
      await settle(page);
      await page.waitForTimeout(500);
      await snap("status");
      await page.keyboard.press("Backquote");
      await until(page, "!__scrim.ext.console.state().open");
      // The server speaks to everyone: a line of the chat, as Console.
      real.dedicated.run("say Round two in a minute — gg so far");
      await until(page, `__scrim.ext.ui.chat().shown.includes("Console: Round two in a minute — gg so far")`, 20_000);
      check(true, "the server's say is a line of the chat");
      await page.waitForTimeout(700);
      await snap("say");
    } finally {
      for (const c of others) c.leave();
      real.stop();
    }
  },
};
