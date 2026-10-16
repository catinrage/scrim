/**
 * Chat (server/chat.ts, ui/chat/): the page joins a real server (server/dedicated.ts behind server/ws-host.ts) as Ada
 * on the first side, with Bo beside her, Cy on the other side and Dee spectating — headless clients. They talk: to
 * everyone, to a side, a spectator; the server's console says a line; the page opens team chat with its key (U),
 * types, and sends with Enter. What each one may read is checked against the rules (Cy never reads the first side's
 * team line; Ada never reads the spectator's while alive). A check that fails, fails the run.
 *
 *   SHOT_W=1920 SHOT_H=1080 bun tools/shot.ts chat [outDir]
 *
 * Stills: `typing` (the box open to the side, a line being typed, the history behind it), `lines` (the box shut, a few
 * lines over the match, the oldest on its way out).
 */
import type { Page } from "playwright-core";
import { HeadlessClient } from "../net-client";
import { fail, reopenLive, run, type Scenarios } from "./common";
import { serve } from "./served";
import { settle } from "./ui-kit";

const check = (ok: boolean, what: string): void => {
  if (ok) console.log(`[chat] ok: ${what}`);
  else fail(what);
};

const json = async <T>(page: Page, js: string): Promise<T> => JSON.parse((await run(page, `JSON.stringify(${js})`)) as string) as T;
const until = (page: Page, js: string, timeout = 60_000): Promise<unknown> => page.waitForFunction(js, null, { timeout, polling: 50 });

interface ChatView {
  mode: "all" | "team" | null;
  draft: string;
  shown: string[];
}

const view = (page: Page): Promise<ChatView> => json(page, "__scrim.ext.ui.chat()");
const read = (c: HeadlessClient): string[] => c.driver.chat?.lines.map((l) => `${l.name}: ${l.text}`) ?? [];

export const CHAT_SCENARIOS: Scenarios = {
  async chat(page, snap) {
    const real = serve({ bots: "3v3", maxPlayers: 8, name: "Chat night", idle: "run" }, true);
    const others: HeadlessClient[] = [];
    try {
      const join = async (name: string, side: number | null): Promise<HeadlessClient> => {
        const c = await HeadlessClient.join(real.address, name);
        others.push(c);
        if (side === null) c.driver.enter?.(undefined, true);
        else c.enter(side);
        return c;
      };
      const bo = await join("Bo", 0);
      const cy = await join("Cy", 1);
      const dee = await join("Dee", null);
      await reopenLive(page, `join=ws://${real.address}&name=Ada&side=0&menu=0`);
      await until(page, "__scrim.ready && __scrim.screen === 'playing' && __scrim.ext.server.status().you >= 0", 180_000);
      await page.waitForTimeout(1200);
      const say = (c: HeadlessClient, text: string, team = false): void => void c.driver.chat?.say(text, team);
      say(cy, "gl hf");
      await page.waitForTimeout(900);
      say(bo, "I'll take long, someone watch mid", true);
      await page.waitForTimeout(900);
      say(dee, "spectating, good luck both sides");
      real.dedicated.run("say Warmup ends in 30 seconds");
      await page.waitForTimeout(900);
      say(cy, "rush b no stop", true);
      say(cy, "bo you are going down");
      await until(page, "__scrim.ext.ui.chat().shown.some((l) => l.includes('bo you are going down'))", 20_000);
      const shut = await view(page);
      check(shut.shown.includes("Cy: gl hf") && shut.shown.includes("(Team) Bo: I'll take long, someone watch mid") && shut.shown.includes("Console: Warmup ends in 30 seconds"), "Ada reads everyone's lines, her side's team line, the console's");
      check(!shut.shown.some((l) => l.includes("rush b") || l.includes("spectating")), "Ada never reads the other side's team line, nor a spectator's while she lives");
      check(!read(cy).some((l) => l.includes("take long")) && read(dee).some((l) => l.includes("gl hf")), "Cy never reads the first side's team line; the spectator reads everyone's");
      await settle(page);
      await page.waitForTimeout(600);
      await snap("lines");
      // Team chat with its key, typed as a player types: the game's keys held, Enter sends.
      await page.keyboard.press("KeyU");
      await until(page, "__scrim.ext.ui.chat().mode === 'team'");
      await page.keyboard.type("smoke mid, then we go B together");
      const typing = await view(page);
      check(typing.draft === "smoke mid, then we go B together", "the key that opened the box typed nothing; the line is what was typed");
      await page.waitForTimeout(400);
      await snap("typing");
      await page.keyboard.press("Enter");
      await until(page, "__scrim.ext.ui.chat().mode === null");
      const t0 = Date.now();
      while (!read(bo).some((l) => l.includes("smoke mid")) && Date.now() - t0 < 10_000) await page.waitForTimeout(100);
      check(read(bo).some((l) => l === "Ada: smoke mid, then we go B together") && !read(cy).some((l) => l.includes("smoke mid")), "Enter sent Ada's team line: Bo reads it, Cy does not");
    } finally {
      for (const c of others) c.leave();
      real.stop();
    }
  },
};
