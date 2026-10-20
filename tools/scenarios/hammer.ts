/** The real Hammer in hand, damaging with Fire and stunning without damage with Alt. */
import { run, type Scenarios } from "./common";

export const HAMMER_SCENARIOS: Scenarios = {
  async hammer(page, snap) {
    await run(page, `(() => {
      const g=__scrim.game;Object.assign(g.settings,{fogOfWar:false,botsAi:false,botsFire:false,godMode:false});g.applySettings();
      g.renderer.renderScale=1;g.renderer.resize(true);document.getElementById('ui').style.visibility='hidden';
      __scrim.timeOfDay(15);__scrim.teleport(30,20);__scrim.arm('hammer');
      const foe=g.authority.addSoldier({name:'Hammer target',team:1,isBot:true,x:31.1,y:20,aim:Math.PI});
      foe.hp=200;foe.tune={hp:200};foe.spawnGuard=0;g.puppets.set(foe.id,{aimAngle:Math.PI,aimDist:1});
      g.sync();__scrim.setAim(34,20);__scrim.camera({x:30.55,y:20,viewHeight:2.8});
    })();__scrim.debugStep(.5)`);
    await snap("in-hand");
    await run(page, `__scrim.debugStep(1/64,64,{buttons:__scrim.BUTTON.Fire});__scrim.debugStep(.12);(() => {
      const s=__scrim.game.authority.state.soldiers.find(s=>s.name==='Hammer target');if(s.hp!==135)throw Error('Hammer Fire did not deal 65 damage');
    })()`);
    await snap("damage-swing");
    await run(page, `__scrim.debugStep(.75);__scrim.debugStep(1/64,64,{buttons:__scrim.BUTTON.Alt});__scrim.debugStep(.24);(() => {
      const s=__scrim.game.authority.state.soldiers.find(s=>s.name==='Hammer target');
      if(s.hp!==135||!s.status.some(s=>s.id==='concussed'))throw Error('Hammer Alt must stun without damage');
    })()`);
    await snap("stun-strike");
    await run(page, `__scrim.debugStep(1);(() => {
      const s=__scrim.game.authority.state.soldiers.find(s=>s.name==='Hammer target');if(s.status.some(s=>s.id==='concussed'))throw Error('Hammer stun did not expire');
    })()`);
  },
};
