/** Real medic deployment and server-selected treatment channel, by day/night and during damage recovery. */
import {run,type Scenarios} from './common';
export const MEDIC_DRONE_SCENARIOS:Scenarios={
 async 'medic-drone'(page,snap){
  const only=process.env.MEDIC_ONLY?.split(',');
  const capture=async(name:string)=>{if(!only||only.includes(name))await snap(name);};
  await run(page,`(()=>{const g=__scrim.game;Object.assign(g.settings,{fogOfWar:false,botsAi:false,botsFire:false,godMode:true});g.applySettings();g.renderer.renderScale=1;g.renderer.resize(true);document.getElementById('ui').style.visibility='hidden';__scrim.teleport(30,20);__scrim.timeOfDay(23);})()`);
  await run(page,`__scrim.arm('medic-drone');__scrim.debugStep(.9,60,{buttons:__scrim.BUTTON.Fire});__scrim.debugStep(2.5)`);
  await run(page,`(()=>{const g=__scrim.game,sim=g.authority,p=sim.soldier(g.localId),e=sim.state.entities.find(e=>e.kind==='drone');if(!e||e.def!=='medic-drone')throw Error('Medic did not deploy');p.hp=35;p.lastHit=null;const ally=sim.addSoldier({name:'Wounded ally',team:p.team,isBot:false,x:32,y:21});ally.hp=10;ally.spawnGuard=0;e.x=27;e.y=20;e.z=e.alt=4.5;e.mode='fly';e.spotIn=0;sim.world.moved(e);g.sync();__scrim.camera({x:29,y:20,viewHeight:9});})()`);
  await run(page,`__scrim.debugStep(.05);(()=>{const g=__scrim.game,e=g.authority.state.entities.find(e=>e.kind==='drone');if(e.healTarget!==g.localId)throw Error('Wounded owner lost priority');})()`);
  await capture('owner-night');
  await run(page,`(()=>{const sim=__scrim.game.authority,p=sim.soldier(__scrim.game.localId);p.hp=100;const ally=sim.state.soldiers.find(s=>s.name==='Wounded ally');ally.hp=15;})()`);
  await run(page,`__scrim.timeOfDay(15);__scrim.debugStep(.15);(()=>{const sim=__scrim.game.authority,e=sim.state.entities.find(e=>e.kind==='drone'),ally=sim.state.soldiers.find(s=>s.name==='Wounded ally');if(e.healTarget!==ally.id)throw Error('Lowest-health ally not selected');})()`);
  await capture('ally-day');
  await run(page,`(()=>{const sim=__scrim.game.authority;for(const s of sim.state.soldiers){s.hp=40;s.lastHit={attackerId:-1,source:'world',angle:0,damage:1,tick:sim.state.tick,headshot:false};}})();__scrim.debugStep(.05);(()=>{const e=__scrim.game.authority.state.entities.find(e=>e.kind==='drone');if(e.healTarget!==undefined)throw Error('Treatment continued after damage');})()`);
  await capture('damage-pause');
  await run(page,`__scrim.debugStep(1.55);(()=>{const e=__scrim.game.authority.state.entities.find(e=>e.kind==='drone');if(e.healTarget!==__scrim.game.localId)throw Error('Owner treatment did not resume after 1.5 seconds');})()`);
 },
};
