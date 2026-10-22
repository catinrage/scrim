/// <reference path="../../types/scrim.d.ts" />
/** Shared waves, private survivor builds; all input is authenticated by the script command hook. */
import {command,dice,every,hook,match,on,player,players,saved,store,tick,timer,world,type Player} from 'scrim';
import {BOUNTY,DEATH_DROP_CHANCE,DEATH_DROPS,infectedKind,LOOT_POOLS,PREP_SECONDS,START_SECONDS,wavePlan} from './balance';
import {get,put,credit,notify,passive,member,living,type Run} from './run-state';
import {announce,fresh,rally,syncCrew,MAX_SURVIVORS} from './crew';
import {publish} from './presentation';
import {purchase,invest} from './progression';
import {combatRules} from './combat';
import {raise,specialists,fallen,INFECTED} from './infected';
import {clearOperatives,operativeDied,operativePlayers,rallyOperatives,squadCommand,updateOperatives} from './operatives';
import {developmentTools} from './dev';
function clearActors(r:Run):void{clearOperatives(r);for(const m of r.mobs)players.remove(m.id);r.mobs=[];}
function loot(r:Run):void{
 for(const id of r.loot)world.entity(id)?.remove();r.loot=[];
 for(const region of world.map().regions.filter(z=>z.name.startsWith('Loot:'))){
  const name=region.name.slice(5) as keyof typeof LOOT_POOLS,pool=LOOT_POOLS[name]??LOOT_POOLS.Munitions;
  const id=world.spawnItem(dice.pick(pool)!,region.x,region.y);if(id>=0)r.loot.push(id);
 }
 for(const [item,dx]of[['ammo-box',-1.5],['medkit',1.5]]as const){const base=world.map().spawns[0]?.[0];if(base){const id=world.spawnItem(item,base.x+dx,base.y+3);if(id>=0)r.loot.push(id);}}
}
function begin():void{
 const humans=players.all({bots:false}),old=get();if(!humans.length)return;if(old)clearActors(old);match.cleanArena();
 const r:Run={owner:humans[0]!.id,phase:'prepare',wave:0,cleared:0,started:tick(),ended:0,deadline:tick()+START_SECONDS*64,
  total:wavePlan(1).total,spawned:0,nextSpawn:0,mobs:[],loot:[],survivors:{},lastCountdown:-1};
 for(const p of humans)r.survivors[String(p.id)]=fresh(p);
 loot(r);publish(r);
}
function startWave(r:Run):void{
 r.wave++;r.phase='active';r.deadline=0;r.spawned=0;
 r.total=Math.min(160,Math.round(wavePlan(r.wave).total*(1+.65*(living(r).length-1))));r.nextSpawn=tick();r.lastCountdown=-1;
 const introduced=INFECTED.filter(d=>d.wave===r.wave),boss=wavePlan(r.wave).boss;
 const message=introduced.length?`New threat: ${introduced.map(d=>d.name).join(' + ')} · ${introduced[0]!.description}`:boss?'Boss breach · keep an escape route open':'Breach in progress';
 announce(r,`Wave ${r.wave} · ${message}`,'danger',boss?'survival-boss':'survival-wave');publish(r);
}
function complete(r:Run):void{
 r.cleared=r.wave;r.phase='prepare';r.deadline=tick()+PREP_SECONDS*64;
 const bonus=150+Math.min(1000,r.wave*35),insight=r.wave%10===0?4:2;
 for(const s of Object.values(r.survivors)){credit(s,bonus);s.points+=insight;}
 if(r.cleared>Number(saved.get('best')??0))saved.set('best',r.cleared);
 rally(r);rallyOperatives(r);loot(r);announce(r,`Wave ${r.wave} cleared · +${bonus} salvage each · +${insight} insight each · Caches refreshed`,'good','survival-clear');publish(r);
}
function over(r:Run):void{
 r.phase='over';r.ended=tick();r.deadline=0;for(const m of r.mobs)player(m.id)?.freeze();
 for(const p of operativePlayers(r))p.freeze();
 announce(r,`Run ended · ${r.cleared} waves cleared`,'danger','survival-over');publish(r);
}
function spawn(r:Run,crew:Player[]):void{
 const plan=wavePlan(r.wave),active=r.mobs.filter(m=>player(m.id)?.alive).length;
 if(active>=plan.active||r.spawned>=r.total||tick()<r.nextSpawn)return;
 const gates=(world.map().spawns[1]??[]).filter(g=>crew.every(p=>(g.x-p.x)*(g.x-p.x)+(g.y-p.y)*(g.y-p.y)>100));if(!gates.length)return;
 const at=dice.pick(gates)!,kind=infectedKind(r.wave,r.spawned,dice.random());r.nextSpawn=tick()+Math.round(plan.interval*64);
 if(raise(r,kind,at.x,at.y))r.spawned++;
}
function tidy(r:Run,crew:Player[]):void{
 r.mobs=r.mobs.filter(m=>{
  const mob=player(m.id);if(!mob)return false;
  if(!mob.alive){if(tick()-m.at>4*64){players.remove(m.id);return false;}return true;}
  const moved=(mob.x-m.x)*(mob.x-m.x)+(mob.y-m.y)*(mob.y-m.y);
  if(moved>1){m.x=mob.x;m.y=mob.y;m.moved=tick();}
  else if(tick()-m.moved>20*64&&crew.every(p=>(mob.x-p.x)*(mob.x-p.x)+(mob.y-p.y)*(mob.y-p.y)>36)){
   const gate=(world.map().spawns[1]??[]).find(g=>crew.every(p=>(g.x-p.x)*(g.x-p.x)+(g.y-p.y)*(g.y-p.y)>225));
   if(gate)mob.teleport(gate.x,gate.y);m.x=mob.x;m.y=mob.y;m.moved=tick();
  }return true;
 });
}
if(match.mode!=='deadwatch')throw new Error('Deadwatch requires its deadwatch mode and survivor/infected spawns.');
developmentTools();
hook('beforeJoin',p=>p.isBot?(store.get('spawning')===true?undefined:null):players.all({bots:false}).length>=MAX_SURVIVORS?null:{team:0});
hook('beforeTeamChange',()=>null);hook('beforeRespawnDelay',()=>({delay:-1}));hook('beforeSuicide',()=>null);combatRules();
command('!deadwatch',(p,args)=>{
 if(!p)return;const r=get(),s=r&&member(r,p.id);if(!r||!s)return 'Waiting for the squad uplink.';
 if(args[0]==='retry'&&r.phase==='over'){begin();return;}
 if(!p.alive||s.waiting)return 'Your squad is still fighting. Return at the next planning phase.';
 if(args[0]==='buy'){purchase(r,s,p,args[1]??'');publish(r);}
 else if(args[0]==='squad'){squadCommand(r,s,p,args.slice(1));publish(r);}
 else if(args[0]==='talent'){invest(r,s,p,args[1]??'');publish(r);}
 else if(args[0]==='ready'&&r.phase==='prepare'){
  s.ready=!s.ready;
  if(living(r).every(p=>member(r,p.id)?.ready))startWave(r);else publish(r);
 }
},'Deadwatch: buy <item>, talent <id>, ready, retry');
on('death',e=>{
 const r=get();if(!r||r.phase==='over')return;
 if(member(r,e.victimId)){if(!living(r).length)over(r);else publish(r);return;}
 if(operativeDied(r,e.victimId)){publish(r);return;}
 const mob=r.mobs.find(m=>m.id===e.victimId);if(!mob)return;mob.at=tick();
 const killer=member(r,e.killerId)??member(r,r.operatives?.find(o=>o.id===e.killerId)?.owner??-1);if(killer){killer.kills++;credit(killer,(BOUNTY[mob.kind]??25)+(e.headshot?10:0));}
 r.loot=r.loot.filter(id=>world.entity(id));
 if(dice.chance(DEATH_DROP_CHANCE)&&r.loot.length<96){const dead=player(mob.id);if(dead){const id=world.spawnItem(dice.pick(DEATH_DROPS)!,dead.x,dead.y);if(id>=0)r.loot.push(id);}}
 put(r);fallen(r,mob,killer);publish(r);
});
on('reset',()=>store.set('run',undefined));
timer('director',()=>{
 const r=get();if(!players.all({bots:false}).length){if(r){clearActors(r);store.set('run',undefined);}return;}
 if(!r){begin();return;}syncCrew(r);if(r.phase==='over'){publish(r);return;}
 const crew=living(r);if(!crew.length){over(r);return;}
 for(const p of crew)passive(member(r,p.id)!,p);updateOperatives(r);tidy(r,crew);
 if(r.phase==='prepare'){
  if(tick()>=r.deadline||crew.every(p=>member(r,p.id)?.ready)){startWave(r);return;}
  const left=Math.ceil((r.deadline-tick())/64);if(left<=5&&left!==r.lastCountdown){r.lastCountdown=left;for(const s of Object.values(r.survivors))s.cue={serial:++s.serial,id:'survival-tick'};}
 }else{
  const allies=[...crew,...operativePlayers(r)];spawn(r,allies);specialists(r,allies);
  if(r.spawned>=r.total&&!r.mobs.some(m=>player(m.id)?.alive)){complete(r);return;}
 }
 if(Object.values(r.survivors).some(s=>tick()-s.lastHud>=16))publish(r);else put(r);
});
every(.25,'director');
