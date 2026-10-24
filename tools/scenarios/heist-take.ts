/**
 * Heist's take (the loot about the Depot; sim/heist/score.ts — tools/shot.ts), stills on the Depot by day so the
 * pieces read, each with what the sim says of it:
 *
 *   take-crate    the thief beside the crate of gold in the warehouse's middle aisle: the hint names it and its worth
 *                 (the HUD shown)
 *   take-carry    the crate on his back, slow under it
 *   take-office   the jewel case on the first office's floor
 *   take-leave    in the way out, the crate secured: the objective's eyebrow says what is out, the hint the clock to
 *                 leave (the HUD shown)
 */
import type { Page } from "playwright-core";
import { fail, reopen, run, type Scenarios } from "./common";
import { hold, warmUp } from "./effects-kit";
import { hud } from "./looks-kit";
import { frameAt, js, stage } from "./signature-kit";

type Snap = (n: string) => Promise<void>;

/** Button bits (sim/command.ts BUTTON). */
const USE = 1 << 3;

function check(ok: boolean, label: string): void {
  console.log(`[heist-take] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

const get = async <T>(page: Page, expr: string): Promise<T> => JSON.parse((await run(page, `JSON.stringify(${expr})`)) as string) as T;

const heist = (page: Page) => get<{ money: number; secured: number; leaveAt: number; result: string }>(page, `(() => { const s = __scrim.game.sim.state.mode.state; return { money: s.money, secured: s.secured, leaveAt: s.leaveAt, result: s.result }; })()`);

export const HEIST_TAKE_SCENARIOS: Scenarios = {
  async "heist-take"(page, snap: Snap) {
    await reopen(page, "mode=heist&map=depot");
    const [me] = (await stage(page, { time: "noon", ai: false, keepBots: 0, fog: false, god: true })) as [number];
    await run(page, `(() => { __scrim.teleport(16.6, 13.5); __scrim.setAim(17.5, 13.5); })()`);
    await hud(page, false);
    await hold(page, 3);
    await warmUp(page);
    await hold(page, 0.4, { buttons: 0 });
    await hud(page, true);
    await frameAt(page, snap, "take-crate", [17.2, 13.6, 2.4]);
    await hud(page, false);

    await hold(page, 1 / 64, { buttons: USE });
    await hold(page, 0.8, { buttons: 0 });
    const carrying = await get<string[]>(page, `__scrim.game.sim.soldier(${me}).status.map((s) => s.id)`);
    console.log(`[heist-take] carrying: ${js(carrying)}`);
    check(carrying.includes("laden-heavy"), "the crate weighs him down");
    await hold(page, 0.6, { moveY: 1 });
    await frameAt(page, snap, "take-carry", [17.5, 14.6, 2.4]);

    await run(page, `(() => { __scrim.teleport(43.4, 15.4); __scrim.setAim(43, 16.3); })()`);
    await hold(page, 0.6, { buttons: 0 });
    await frameAt(page, snap, "take-office", [43.1, 16, 2.2]);

    await run(page, `(() => { __scrim.teleport(58.5, 4.5); })()`);
    await hold(page, 1.2, { buttons: 0 });
    const out = await heist(page);
    console.log(`[heist-take] out: ${js(out)}`);
    check(out.money === 12000 && out.secured === 1 && out.leaveAt >= 0, "the crate is secured, and the clock to leave runs");
    await hud(page, true);
    await frameAt(page, snap, "take-leave", [58.5, 4.8, 3.0]);
  },
};
