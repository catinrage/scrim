/**
 * Heist's characters on its test map at night (`?mode=heist`: src/maps/heist-test.ts), the thief and the guard:
 *
 *   pair:  side by side in the pool of the yard's floodlight
 *
 * HEIST_LOOKS (a comma list of the stills' names; default: all of them) picks which are shot.
 */
import type { Page } from "playwright-core";
import { reopen, run, type Scenarios } from "./common";
import { hold, warmUp } from "./effects-kit";
import { hud } from "./looks-kit";
import { frameAt, stage } from "./signature-kit";

type Snap = (n: string) => Promise<void>;

const wanted = (name: string): boolean => {
  const list = (process.env.HEIST_LOOKS ?? "").split(",").filter(Boolean);
  return list.length === 0 || list.includes(name);
};

/** Soldier `id` to (x, y) facing `aim`, at rest. */
const stand = (page: Page, id: number, x: number, y: number, aim: number): Promise<unknown> =>
  run(page, `(() => { const s = __scrim.game.sim.soldier(${id}); s.aim = ${aim}; s.vx = 0; s.vy = 0; __scrim.teleport(${x}, ${y}, ${id}); })()`);

export const HEIST_LOOKS_SCENARIOS: Scenarios = {
  async "heist-looks"(page, snap: Snap) {
    // The harness opens the page in the mode (index.ts pageOptionsFor); a page opened otherwise is reopened in it.
    if ((await run(page, `__scrim.game.sim.state.mode.id`)) !== "heist") await reopen(page, "mode=heist&map=test-heist");
    // The mode's own night (one in the morning, a sliver of moon); one guard kept, standing where he is put.
    const [thief, guard] = await stage(page, { time: 1, ai: false, keepBots: 1, fog: true, god: true });
    await hud(page, false);
    await warmUp(page);
    if (wanted("pair")) {
      await stand(page, thief!, 15.9, 11.6, -0.5);
      await stand(page, guard!, 17.3, 11.4, Math.PI + 0.4);
      await run(page, `__scrim.setAim(19, 10)`);
      await hold(page, 0.8);
      await frameAt(page, snap, "pair-wide", [16.6, 11.4, 9]);
      await frameAt(page, snap, "pair", [16.6, 11.5, 4]);
    }
  },
};
