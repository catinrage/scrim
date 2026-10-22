/** Four first-pass views: the physical circuit, the readable rules, garden and a lit night stage. */
import { run, type Scenarios } from "./common";
const deal = (id: string, x: number, y: number, height = 22) => `(() => {
  const g=__scrim.game;
  for(const [name,args] of [["wc.next",["${id}"]],["wc.skip",[]]]) g.authority.dispatch({type:"script",op:"call",id:"wildcard",name:"cmd:"+name,args:[-1,...args]});
  __scrim.debugStep(4.25);__scrim.camera({x:${x},y:${y},viewHeight:${height}});__scrim.debugStep(.05);
})()`;
export const WILDCARD_SCENARIOS: Scenarios = {
  "wildcard-circuit": async (page, snap) => {
    await run(page, `__scrim.game.authority.dispatch({type:"setRules",rules:{botsAi:false}});__scrim.debugStep(.5)`);
    await run(page, deal("frag-factory", 20.5, 17.5));
    await page.locator(".mode-deal-card").waitFor({ state: "visible" });
    await snap("frag-factory-rules");
    await run(page, `document.getElementById("ui").style.visibility="hidden";__scrim.camera({x:75,y:51,viewHeight:106});__scrim.timeOfDay(15);__scrim.debugStep(.05)`);
    await snap("the-circuit");
    await run(page, `document.getElementById("ui").style.visibility=""`);
    await run(page, deal("blade-garden", 57.5, 17.5)); await snap("blade-garden");
    await run(page, deal("laserworks", 94.5, 83.5)); await snap("photon-night");
    await run(page, `(() => { const p=document.querySelector(".mode-deal");if(getComputedStyle(p).pointerEvents!=="none")throw Error("Match HUD takes gameplay input"); })()`);
  },
  "wildcard-compact": async (page, snap) => {
    const only = process.env.WILDCARD_SHOTS?.split(",");
    const capture = (name: string) => !only || only.includes(name) ? snap(name) : Promise.resolve();
    await page.setViewportSize({ width: 800, height: 450 });
    await run(page, `__scrim.game.authority.dispatch({type:"setRules",rules:{botsAi:false}});__scrim.debugStep(.5)`);
    await run(page, deal("frag-factory", 20.5, 17.5)); await capture("compact-rules");
    await run(page, `(() => { const p=document.querySelector(".mode-deal"),bar=document.querySelector(".mode-scores");if(p.getBoundingClientRect().top<bar.getBoundingClientRect().bottom)throw Error("The card obscures the team counters");if(p.getBoundingClientRect().bottom>innerHeight*.4)throw Error("The card reaches into the fight"); })()`);
    await page.setViewportSize({ width: 1280, height: 720 });
    await run(page, deal("laserworks", 94.5, 83.5)); await capture("compact-night");
  },
  "wildcard-hud": async (page, snap) => {
    await run(page, `__scrim.game.authority.dispatch({type:"setRules",rules:{botsAi:false}});__scrim.debugStep(.5)`);
    await run(page, deal("shield-clash", 20.5, 17.5));
    await page.locator(".mode-deal-card").waitFor({ state: "visible" }); await page.waitForTimeout(900); await snap("hud-ready");
    await run(page, `__scrim.debugStep(4.5)`); await snap("hud-live");
    await run(page, `(() => { const g=__scrim.game,me=g.authority.state.soldiers.find(s=>s.id===g.localId);me.hp=0;me.alive=false;__scrim.debugStep(1); })()`); await snap("hud-spectating");
  },
};
