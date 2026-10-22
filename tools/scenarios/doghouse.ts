/** Doghouse's bomb apron and cell, plus the free camera's own pointer. Four bounded visual checks. */
import { run, type Scenarios } from "./common";

export const DOGHOUSE_SCENARIOS: Scenarios = {
  "doghouse-objective": async (page, snap) => {
    const only = process.env.DOGHOUSE_SHOTS?.split(",");
    const capture = (name: string) => !only || only.includes(name) ? snap(name) : Promise.resolve();
    await run(page, `(() => {
      const g = __scrim.game;
      Object.assign(g.settings, { fogOfWar: false, botsAi: false, godMode: false });
      g.applySettings();
      g.authority.dispatch({type:"setRules", rules:{spectate:0, freeCamera:true, respawnDelay:999}});
      __scrim.timeOfDay(15);
      __scrim.teleport(48.5, 36.5);
      __scrim.arm("c4");
      __scrim.setAim(50, 36.5);
      __scrim.camera({ x:48.5, y:36.5, viewHeight:14 });
      __scrim.debugStep(.1);
    })()`);
    await page.mouse.move(750, 330);
    await capture("site-day");
    await run(page, `__scrim.timeOfDay(1); __scrim.debugStep(.1)`);
    await capture("site-night");
    await run(page, `__scrim.timeOfDay(17); __scrim.teleport(8.5, 2.5); __scrim.camera({x:9.5,y:2.5,viewHeight:5}); __scrim.debugStep(.1)`);
    await capture("bomb-cell");
    await run(page, `(() => {
      const g = __scrim.game;
      __scrim.debugStep(3);
      const me = g.authority.soldier(g.localId);
      for(let i=0;i<6 && me.alive;i++) __scrim.ext.areas.blast(me.x,me.y,"rpg-rocket",.6);
      __scrim.debugStep(.1);
      __scrim.ext.spectate.watch(-1,true);
      __scrim.debugStep(.1);
      __scrim.camera({x:48.5,y:36.5,viewHeight:14});
      __scrim.timeOfDay(15);
      __scrim.debugStep(.1);
    })()`);
    await page.mouse.move(700, 300);
    await run(page, `__scrim.debugStep(.05); __scrim.game.render()`);
    const cursor = await page.locator('[data-ui="free-camera-cursor"]').isVisible();
    if (!cursor) throw new Error("The free camera has no visible pointer");
    await capture("free-camera-pointer");
    await page.keyboard.press("Escape");
    await run(page, `__scrim.game.advance(.02); __scrim.game.render()`);
    if (await page.locator('[data-ui="free-camera-cursor"]').isVisible()) throw new Error("The free-camera pointer stayed over the pause menu");
  },
};
