/**
 * Heist's guards on the heist test map at night (`mode=heist&map=test-heist`: src/maps/heist-test.ts), three stills:
 *
 *   patrol:     the yard's guard on his round, a few seconds in: walking, his beam ahead of him on the ground — seen
 *               by the thief, who stands in the dark eight metres off, to the side of the guard's view
 *   suspicious: the thief has shown his own light eight metres in front of that guard: the guard has stopped and
 *               turned, his beam on the thief (`Soldier.alert` 1: the HUD's "?")
 *   alarm:      the guard has seen him clearly: the alarm is up, both guards running in (`alert` 2: the "!")
 *
 * As it is played: the fog of war on (the thief's eyes), the HUD up. The run's log says what each still shows: where
 * the guards are, their alert and their notice, the heist's phase.
 * HEIST_DRY=1: the run and its log, no stills.
 */
import type { Page } from "playwright-core";
import { reopen, run, type Scenarios } from "./common";
import { hold, stepUntil, warmUp } from "./effects-kit";
import { frameAt } from "./signature-kit";

type Snap = (n: string) => Promise<void>;

/** The guards (the first two of the roster's bots: one at each post), as the page's JS names them. */
const GUARDS = `__scrim.game.sim.state.soldiers.filter((s) => s.isBot)`;

/** Where the guards are and what they are about (the run's log). */
async function logGuards(page: Page, label: string): Promise<void> {
  const s = await run(
    page,
    `(() => { const g = __scrim.game; const me = g.sim.soldier(g.localId); g.render();
      return JSON.stringify({ phase: g.sim.state.mode.state.phase, thief: { x: +me.x.toFixed(1), y: +me.y.toFixed(1), lit: me.lit, exposure: +me.exposure.toFixed(2) },
        guards: ${GUARDS}.map((s) => ({ name: s.name, x: +s.x.toFixed(1), y: +s.y.toFixed(1), aim: +s.aim.toFixed(2), alert: s.alert, notice: +s.notice.toFixed(2), task: s.bot.guard ? s.bot.guard.task : "", light: s.flashlight })) }); })()`,
  );
  console.log(`[heist-guards] ${label}: ${s}`);
}

/** The middle between the yard's guard and the thief (the stills look from over it). */
const between = (page: Page): Promise<[number, number]> =>
  run(page, `(() => { const g = __scrim.game; const me = g.sim.soldier(g.localId); const a = ${GUARDS}[0]; return [(a.x + me.x) / 2, (a.y + me.y) / 2]; })()`) as Promise<[number, number]>;

export const HEIST_GUARDS_SCENARIOS: Scenarios = {
  async "heist-guards"(page, shoot) {
    const snap: Snap = process.env.HEIST_DRY ? async () => {} : shoot;
    // (`ai=1`: the harness's pages open with the bots' AI off.)
    await reopen(page, "mode=heist&map=test-heist&ai=1");
    // The heist's two posted guards (the test map has two posts); the fog of war on, as it is played.
    await run(
      page,
      `(() => { const g = __scrim.game; for (const b of ${GUARDS}.slice(2)) g.sim.removeSoldier(b.id);
        Object.assign(g.settings, { botsAi: true, fogOfWar: true, godMode: false }); g.applySettings(); __scrim.camera(null); __scrim.setAim(null); })()`,
    );
    await warmUp(page);
    // A moment in: the yard's guard has left his post and walks north along the office's front. The thief watches from
    // the open yard to the west of him, in the dark and out of his view (the guard looks where he walks).
    await hold(page, 1.4);
    await run(
      page,
      `(() => { const g = __scrim.game; const me = g.sim.soldier(g.localId); const a = ${GUARDS}[0];
        __scrim.teleport(a.x - 7, a.y + 1, me.id); me.aim = 0; __scrim.setAim(a.x, a.y - 1.5); })()`,
    );
    await hold(page, 0.6);
    await logGuards(page, "on patrol");
    let mid = await between(page);
    await frameAt(page, snap, "patrol", [mid[0], mid[1] - 1, 13]);
    // He walks on to the yard's north end and turns back south along the office's front.
    await hold(page, 1.2);
    // The thief shows his own light eight metres in front of the guard (where the guard looks): half seen, then seen.
    await run(
      page,
      `(() => { const g = __scrim.game; const me = g.sim.soldier(g.localId); const a = ${GUARDS}[0];
        const x = Math.min(34, Math.max(2, a.x + Math.cos(a.aim) * 8)); const y = Math.min(22, Math.max(2, a.y + Math.sin(a.aim) * 8));
        __scrim.teleport(x, y, me.id); me.aim = Math.atan2(a.y - y, a.x - x); me.flashlight = true; __scrim.setAim(a.x, a.y); })()`,
    );
    await stepUntil(page, `${GUARDS}[0].alert >= 1`, 6);
    await hold(page, 0.3);
    await logGuards(page, "suspicious");
    mid = await between(page);
    await frameAt(page, snap, "suspicious", [mid[0], mid[1] - 1.2, 15]);
    // Clearly seen: the alarm, and both guards on their way.
    await stepUntil(page, `__scrim.game.sim.state.mode.state.phase === "alarm"`, 6);
    await hold(page, 0.55);
    await logGuards(page, "the alarm");
    mid = await between(page);
    await frameAt(page, snap, "alarm", [mid[0] + 2, mid[1], 17]);
  },
};
