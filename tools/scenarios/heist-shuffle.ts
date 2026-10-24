/**
 * Heist's runs (each its own: sim/heist/shuffle.ts — tools/shot.ts), stills on the Depot at night as the mode has it,
 * the page opened on a run's key (`?shuffle=`) as a match from the menu draws one, the thief's flashlight on:
 *
 *   shuffle-warehouse   run 1: the safe against the warehouse's back wall by its east door
 *   shuffle-strip       run 1: the jewel case on a spare spot, behind a skip on the back strip
 *   shuffle-store       run 4: the safe in the second office, the store, against its east wall
 */
import type { Page } from "playwright-core";
import { fail, reopen, run, type Scenarios } from "./common";
import { hold, warmUp } from "./effects-kit";
import { hud } from "./looks-kit";
import { frameAt, js } from "./signature-kit";

type Snap = (n: string) => Promise<void>;

/** Button bits (sim/command.ts BUTTON): the flashlight, toggled by a press. */
const FLASHLIGHT = 1 << 5;

function check(ok: boolean, label: string): void {
  console.log(`[heist-shuffle] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

const get = async <T>(page: Page, expr: string): Promise<T> => JSON.parse((await run(page, `JSON.stringify(${expr})`)) as string) as T;

/** Where the safe stands and what lies where, as the page's sim has them. */
const layout = (page: Page) =>
  get<{ safe: number[][]; loot: (string | number)[][] }>(
    page,
    `(() => { const es = __scrim.game.sim.state.entities; return { safe: es.filter((e) => e.kind === "safe").map((e) => [e.x, e.y]), loot: es.filter((e) => e.kind === "loot").map((e) => [e.def, e.x, e.y]) }; })()`,
  );

async function open(page: Page, key: number): Promise<void> {
  await reopen(page, `mode=heist&map=depot&shuffle=${key}`);
  // Its night as the mode has it; the guards kept at their posts.
  await run(page, `(() => { const g = __scrim.game; Object.assign(g.settings, { godMode: true, fogOfWar: true, botsAi: false }); g.applySettings(); __scrim.camera(null); })()`);
  await hud(page, false);
  await hold(page, 2);
  await warmUp(page);
  // His flashlight on: a safe in the dark is found by it.
  await hold(page, 1 / 64, { buttons: FLASHLIGHT });
  await hold(page, 0.2, { buttons: 0 });
}

export const HEIST_SHUFFLE_SCENARIOS: Scenarios = {
  async "heist-shuffle"(page, snap: Snap) {
    await open(page, 1);
    let l = await layout(page);
    console.log(`[heist-shuffle] run 1: ${js(l)}`);
    check(js(l.safe) === js([[24.5, 10.55]]), "run 1 keeps the warehouse's safe");
    check(l.loot.some(([d, x, y]) => d === "jewel-case" && x === 36.5 && y === 6.2), "run 1 lays the jewel case behind the skip on the back strip");
    await run(page, `(() => { __scrim.teleport(22.6, 12.4); __scrim.setAim(24.5, 10.6); })()`);
    await hold(page, 2.5, { buttons: 0 });
    await frameAt(page, snap, "shuffle-warehouse", [24.2, 12.2, 6.5]);
    await run(page, `(() => { __scrim.teleport(35.2, 7.2); __scrim.setAim(36.5, 6.2); })()`);
    await hold(page, 2.5, { buttons: 0 });
    await frameAt(page, snap, "shuffle-strip", [36.2, 6.6, 6]);

    await open(page, 4);
    l = await layout(page);
    console.log(`[heist-shuffle] run 4: ${js(l)}`);
    check(js(l.safe) === js([[52.45, 15]]), "run 4 keeps the store's safe");
    await run(page, `(() => { __scrim.teleport(50.2, 14.2); __scrim.setAim(52.45, 15); })()`);
    await hold(page, 2.5, { buttons: 0 });
    await frameAt(page, snap, "shuffle-store", [51, 14.8, 6.5]);
  },
};
