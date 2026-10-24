/**
 * A game's brief (ui/mode-brief.ts — tools/shot.ts): the card over a match, opened by its key (F2), in a few games:
 *
 *   brief-heist     Heist on the Depot at night: the stealth game's notes, the sap, the police
 *   brief-strike    Strike on its yard: the bomb, the buy list
 *   brief-sandbox   the sandbox: no objective but play, the panel's key
 *
 * Each checks the card is up with the game's name, holds the clock, and goes again on its key.
 */
import type { Page } from "playwright-core";
import { fail, reopen, run, type Scenarios } from "./common";
import { hold, warmUp } from "./effects-kit";

type Snap = (n: string) => Promise<void>;

function check(ok: boolean, label: string): void {
  console.log(`[mode-brief] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

const get = async <T>(page: Page, expr: string): Promise<T> => JSON.parse((await run(page, `JSON.stringify(${expr})`)) as string) as T;

/** The brief's card as the page shows it: up or not, and its title. */
const card = (page: Page) => get<{ up: boolean; title: string }>(page, `(() => { const r = document.querySelector('[data-ui="brief"]'); return { up: !!r && !r.hidden, title: r?.querySelector(".brief-title")?.textContent ?? "" }; })()`);

async function brief(page: Page, snap: Snap, query: string, title: string, name: string): Promise<void> {
  await reopen(page, query);
  await hold(page, 1.2);
  await warmUp(page);
  await page.keyboard.press("F2");
  await hold(page, 0.3);
  // (Its card's motion, finished: the still is the card at rest.)
  await run(page, `document.getAnimations().forEach((a) => { try { if (a.effect?.getTiming().iterations !== Infinity) a.finish(); } catch {} })`);
  await hold(page, 0.1);
  const up = await card(page);
  check(up.up && up.title === title, `F2 brings up ${title}'s brief (${JSON.stringify(up)})`);
  check((await run(page, `__scrim.game.paused`)) === true, "the brief holds the clock");
  await snap(name);
  await page.keyboard.press("F2");
  await hold(page, 0.2);
  check(!(await card(page)).up, "F2 again puts it away");
}

export const MODE_BRIEF_SCENARIOS: Scenarios = {
  async "mode-brief"(page, snap: Snap) {
    await brief(page, snap, "mode=heist&map=depot", "Heist", "brief-heist");
    await brief(page, snap, "mode=strike&map=dust-strike", "Strike", "brief-strike");
    await brief(page, snap, "mode=sandbox", "Sandbox", "brief-sandbox");
  },
};
