/** Results must own the pointer across the panel, then release it when the squad retries. */
import {run,type Scenarios} from './common';
export const DEADWATCH_SCENARIOS:Scenarios={
 async 'deadwatch-night'(page,snap){
  await run(page,`__scrim.debugStep(.5);__scrim.ext.scriptScreen.open(false);document.getElementById("ui").style.visibility="hidden";(()=>{const g=__scrim.game;if(g.authority.state.env.hour!==23||g.authority.state.env.moonlight!==.3)throw Error("Wrong Deadwatch night");})()`);
  await snap("brighter-night");
 },
 async 'deadwatch-results'(page,snap){
  await run(page,`__scrim.debugStep(.5);(()=>{const g=__scrim.game,r=g.authority.state.scripts.bags.deadwatch.data.run,p=g.authority.soldier(r.owner);p.hp=0;p.alive=false;p.respawnTimer=-1;for(let i=0;i<32;i++)g.authority.step(new Map());g.sync();})()`);
  await run(page,'__scrim.debugStep(.5)');
  await page.locator('.sg-summary').waitFor({state:'visible'});
  await run(page,`(()=>{const panel=document.querySelector('.sg-summary'),box=panel.getBoundingClientRect(),hit=document.elementFromPoint(box.x+15,box.y+15);if(getComputedStyle(hit).cursor==='none')throw Error('Results cursor hidden away from button');if(!document.body.classList.contains('ui-cursor'))throw Error('Results do not own the game cursor');})()`);
  await snap('run-ended');
  await page.getByRole('button',{name:'Start a new run',exact:true}).click();
  await run(page,'__scrim.debugStep(.5)');
  await page.locator('.sg-summary').waitFor({state:'hidden'});
  await run(page,`(()=>{if(document.body.classList.contains('ui-cursor'))throw Error('Results retained the cursor after retry');})()`);
  await run(page,'__scrim.ext.scriptScreen.open(true)');
  await snap('planner-after-retry');
 },
};
