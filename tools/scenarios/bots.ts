/**
 * bots track scenarios (the playtest round: bot difficulty, solid soldiers):
 *
 * - `squad-door`: on the test yard, a squad of four bots (AI on, nobody to
 *   fight) walks from the yard through the one-tile doorway in the west wall
 *   of the walled room (tile 27, 6) to spots inside it, the camera pinned on
 *   the doorway, fog of war off: stills as they close on it, file through it
 *   and fan out inside. Fails when two ever come a centimetre closer than
 *   their personal spaces (0.8 m), or when one has not got in after 8 s.
 * - `bots-panel`: the sandbox drawer (F1) at its Rules and Bots groups:
 *   "Solid soldiers" switched off and the Difficulty set to Expert from the
 *   drawer, checked in the sim's rules and the HUD's rule badges.
 */
import type { Page } from "playwright-core";
import { fail, reopen, run, type Scenarios } from "./common";
import { control, get, press, shot, step } from "./ui-kit";

/** The squad's starts in the yard (west of the room) and their spots inside it (clear of its dummy at 30.5, 4.5). */
const STARTS = [
  [23.5, 5.5],
  [22.5, 7.5],
  [21.5, 6.5],
  [20.5, 5.5],
] as const;
const GOALS = [
  [32.5, 3.5],
  [32.5, 5.5],
  [28.5, 3.5],
  [29.5, 5.5],
] as const;

/** The squad on the page, their goals set, and a watch on the closest two of them after every tick (window.__squadClosest). */
const SETUP = `(() => {
  const g = __echo.game;
  const sim = g.sim;
  Object.assign(g.settings, { fogOfWar: false });
  g.applySettings();
  __echo.timeOfDay("noon");
  // The player out of the way, in the yard's east.
  __echo.teleport(38.5, 14.5);
  const starts = ${JSON.stringify(STARTS)};
  const goals = ${JSON.stringify(GOALS)};
  const squad = starts.map(([x, y], i) => sim.addSoldier({ name: "Squad " + (i + 1), team: 0, isBot: true, x, y, aim: 0 }));
  squad.forEach((s, i) => {
    const b = s.bot;
    b.goalX = goals[i][0];
    b.goalY = goals[i][1];
    b.path = [];
    b.pathIndex = 0;
    b.stuckCount = 0;
  });
  window.__squad = squad;
  window.__squadClosest = Infinity;
  const step = sim.step.bind(sim);
  sim.step = (commands) => {
    step(commands);
    for (let i = 0; i < squad.length; i++)
      for (let j = i + 1; j < squad.length; j++)
        window.__squadClosest = Math.min(window.__squadClosest, Math.hypot(squad[i].x - squad[j].x, squad[i].y - squad[j].y));
    // Each keeps its spot (there, a bot would head for a patrol point).
    squad.forEach((s, i) => { s.bot.goalX = goals[i][0]; s.bot.goalY = goals[i][1]; });
  };
  __echo.camera({ x: 26.5, y: 5.5, viewHeight: 11 });
  return squad.map((s) => s.id);
})()`;

const inside = (page: Page): Promise<number> => get(page, "window.__squad.filter((s) => s.x > 28 && s.x < 33 && s.y > 3 && s.y < 7).length");

export const BOTS_SCENARIOS: Scenarios = {
  async "squad-door"(page, snap) {
    await reopen(page, "map=test-yard&bots=0v0&ai=1");
    await run(page, SETUP);
    await step(page, 0.1);
    await shot(page, snap, "start");
    await step(page, 1.0);
    await shot(page, snap, "closing-on-the-door");
    await step(page, 0.7);
    await shot(page, snap, "in-the-door");
    await step(page, 0.8);
    await shot(page, snap, "through");
    for (let t = 0; t < 5.5 && (await inside(page)) < STARTS.length; t += 0.5) await step(page, 0.5);
    await shot(page, snap, "inside");
    const closest = await get<number>(page, "window.__squadClosest");
    const n = await inside(page);
    console.log(`[squad-door] closest two ever: ${closest.toFixed(3)} m; inside the room: ${n} of ${STARTS.length}`);
    // Their personal spaces (ActorDef.crowdRadius): 0.8 m centre to centre.
    if (closest < 0.79) fail(`two of the squad came closer than their personal spaces: ${closest.toFixed(3)} m apart`);
    if (n < STARTS.length) fail(`only ${n} of the squad got through the doorway`);
  },

  async "bots-panel"(page, snap) {
    await press(page, "F1");
    await run(page, `document.querySelector('[data-control="solid-soldiers"]').scrollIntoView({ block: "center" })`);
    await control(page, "sandbox", "solid-soldiers");
    await control(page, "sandbox", "difficulty-expert");
    await run(page, `document.querySelector('[data-control="difficulty-expert"]').scrollIntoView({ block: "center" })`);
    await step(page, 0.1);
    await shot(page, snap, "drawer");
    const rules = await get<{ botDifficulty: string; solidSoldiers: boolean }>(page, "__echo.game.sim.rules");
    const badges = await get<string>(page, `document.querySelector('[data-ui="status"]').textContent`);
    console.log(`[bots-panel] rules: difficulty ${rules.botDifficulty}, solid ${rules.solidSoldiers}; badges: ${badges}`);
    if (rules.botDifficulty !== "expert") fail("the drawer's Expert did not reach the sim's rules");
    if (rules.solidSoldiers !== false) fail("switching Solid soldiers off did not reach the sim's rules");
    if (!badges.includes("Expert bots") || !badges.includes("Soldiers pass through")) fail(`the HUD's badges lack the new rules: ${badges}`);
  },
};
