/** Real incoming gunfire exercises authoritative absorption and the replicated client response. */
import { run, type Scenarios } from "./common";

export const DRONE_COMBAT_SCENARIOS: Scenarios = {
  async "drone-combat"(page, snap) {
    await run(page, `(() => {
      const g=__scrim.game;
      Object.assign(g.settings,{fogOfWar:false,botsAi:false,botsFire:false,godMode:false,infiniteAmmo:false});g.applySettings();
      g.authority.dispatch({type:'setRules',rules:{spawnProtection:0}});
      g.renderer.renderScale=1;g.renderer.resize(true);document.getElementById('ui').style.visibility='hidden';
      __scrim.teleport(30,20);__scrim.timeOfDay(15);
    })()`);
    await run(page, `__scrim.arm('shield-drone');__scrim.debugStep(.9,60,{buttons:__scrim.BUTTON.Fire});__scrim.debugStep(2.5)`);
    await run(page, `(() => {
      const g=__scrim.game,sim=g.authority,p=sim.soldier(g.localId),e=sim.state.entities.find(e=>e.kind==='drone');
      if(e?.def!=='shield-drone')throw Error('Shield did not deploy');
      p.spawnGuard=0;p.armour=0;p.hp=100;
      e.x=27;e.y=20;e.z=e.alt=4.5;e.mode='fly';e.vx=e.vy=e.ax=e.ay=0;sim.world.moved(e);
      const foe=sim.addSoldier({name:'Incoming fire',team:1,isBot:true,x:37,y:20,aim:Math.PI});
      foe.spawnGuard=0;g.puppets.set(foe.id,{aimAngle:Math.PI,aimDist:7});__scrim.arm('carbine',null,foe.id);
      g.sync();__scrim.camera({x:29,y:20,viewHeight:9});
    })()`);
    await run(page, `__scrim.debugStep(.5)`);
    for (const [name, hour] of [["absorbed-day",15],["absorbed-night",23]] as const) {
      await run(page, `__scrim.timeOfDay(${hour});(() => {
        const g=__scrim.game,sim=g.authority,p=sim.soldier(g.localId),foe=sim.state.soldiers.find(s=>s.name==='Incoming fire'),e=sim.state.entities.find(e=>e.kind==='drone');
        p.hp=100;e.hp=e.maxHp;e.x=27;e.y=20;sim.world.moved(e);
        g.puppets.set(foe.id,{aimAngle:Math.PI,aimDist:7,buttons:__scrim.BUTTON.Fire});
      })();__scrim.debugStep(.08);(() => {
        const g=__scrim.game,sim=g.authority,foe=sim.state.soldiers.find(s=>s.name==='Incoming fire'),e=sim.state.entities.find(e=>e.kind==='drone');
        g.puppets.set(foe.id,{aimAngle:Math.PI,aimDist:7});
        if(sim.soldier(g.localId).hp>=100||e.hp>=e.maxHp)throw Error('Incoming gunfire did not exercise absorption');
      })()`);
      await snap(name);
      await run(page, `__scrim.debugStep(.8)`);
    }
    await snap("quiet-after-hit");
  },
};
