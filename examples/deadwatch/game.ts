/// <reference path="../../types/scrim.d.ts" />
/** Deadwatch's director: progression, combat, presentation and specialist behavior are separate SDK modules. */
import {command,dice,every,hook,items,match,on,player,players,saved,store,tick,timer,world,type Player} from "scrim";
import {BOUNTY,infectedKind,LOOT_POOLS,PREP_SECONDS,STARTER_GUNS,START_SALVAGE,START_SECONDS,wavePlan} from "./balance";
import {get,put,credit,notify,passive,type Run} from "./run-state";
import {publish} from "./presentation";
import {purchase,invest} from "./progression";
import {combatRules} from "./combat";
import {raise,specialists,fallen,INFECTED} from "./infected";
const human=():Player|undefined=>players.all({bots:false})[0];
function clearActors(r:Run):void{for(const m of r.mobs)players.remove(m.id);r.mobs=[];}
function loot(r:Run):void{
 for(const id of r.loot)world.entity(id)?.remove();r.loot=[];
 for(const region of world.map().regions.filter(z=>z.name.startsWith("Loot:"))){
  const name=region.name.slice(5) as keyof typeof LOOT_POOLS,pool=LOOT_POOLS[name]??LOOT_POOLS.Munitions;
  const id=world.spawnItem(dice.pick(pool)!,region.x,region.y);if(id>=0)r.loot.push(id);
 }
 for(const [item,dx]of[["ammo-box",-1.5],["medkit",1.5]]as const){const base=world.map().spawns[0]?.[0];if(base){const id=world.spawnItem(item,base.x+dx,base.y+3);if(id>=0)r.loot.push(id);}}
}
function begin(p:Player):void{
 const old=get();if(old)clearActors(old);match.cleanArena();
 p.tune({hpMax:null,speed:null,accuracy:null,fireRate:null,dealt:null,taken:null,reload:null,draw:null,hide:null,stealth:null});
 if(!p.alive)p.respawn();p.setTeam(0);p.strip();for(const id of["knife","p2000","flashlight","bandage"])p.give(id);
 const starter=dice.pick(STARTER_GUNS)!;p.give(starter);p.ammo(starter,starter==="nova"?8:30,starter==="nova"?32:90);
 p.hp=p.hpMax;p.armour=0;p.protection=0;p.kills=0;p.deaths=0;
 const spawn=world.map().spawns[0]?.[0];if(spawn)p.teleport(spawn.x,spawn.y);
 const r:Run={owner:p.id,phase:"prepare",wave:0,cleared:0,balance:START_SALVAGE,earned:0,kills:0,started:tick(),ended:0,deadline:tick()+START_SECONDS*64,
  total:wavePlan(1).total,spawned:0,nextSpawn:0,mobs:[],loot:[],levels:{},talents:{},points:3,effects:{},revivesUsed:0,revivePending:false,lastPassive:tick(),lastFabrication:tick(),healCarry:0,siphonCarry:0,armourCarry:0,
  serial:1,notice:{serial:1,text:`Starter: ${String(items.def(starter)?.name??starter)} · 3 insight available. Press B to shape your build.`,tone:"neutral"},cue:{serial:1,id:"survival-ready"},lastBuy:-100,lastHud:0,lastCountdown:-1};
 loot(r);publish(r);
}
function startWave(r:Run):void{
 r.wave++;r.phase="active";r.deadline=0;r.spawned=0;r.total=wavePlan(r.wave).total;r.nextSpawn=tick();r.lastCountdown=-1;
 const introduced=INFECTED.filter(d=>d.wave===r.wave),boss=wavePlan(r.wave).boss;
 const message=introduced.length?`New threat: ${introduced.map(d=>d.name).join(" + ")} · ${introduced[0]!.description}`:boss?"Boss breach · keep an escape route open":"Breach in progress";
 notify(r,`Wave ${r.wave} · ${message}`,"danger",boss?"survival-boss":"survival-wave");publish(r);
}
function complete(r:Run):void{
 r.cleared=r.wave;r.phase="prepare";r.deadline=tick()+PREP_SECONDS*64;
 const bonus=150+Math.min(1000,r.wave*35),insight=r.wave%10===0?4:2;credit(r,bonus);r.points+=insight;
 if(r.cleared>Number(saved.get("best")??0))saved.set("best",r.cleared);
 const p=player(r.owner);if(p?.alive){p.heal(15);p.give("bandage");}
 loot(r);notify(r,`Wave ${r.wave} cleared · +${bonus} salvage · +${insight} insight · Caches refreshed`,"good","survival-clear");publish(r);
}
function over(r:Run):void{
 r.phase="over";r.ended=tick();r.deadline=0;for(const m of r.mobs)player(m.id)?.freeze();
 notify(r,`Run ended · ${r.cleared} waves cleared`,"danger","survival-over");publish(r);
}
function spawn(r:Run,p:Player):void{
 const plan=wavePlan(r.wave),active=r.mobs.filter(m=>player(m.id)?.alive).length;
 if(active>=plan.active||r.spawned>=r.total||tick()<r.nextSpawn)return;
 const gates=(world.map().spawns[1]??[]).filter(g=>(g.x-p.x)*(g.x-p.x)+(g.y-p.y)*(g.y-p.y)>100);if(!gates.length)return;
 const at=dice.pick(gates)!,kind=infectedKind(r.wave,r.spawned,dice.random());r.nextSpawn=tick()+Math.round(plan.interval*64);
 if(raise(r,kind,at.x,at.y))r.spawned++;
}
function tidy(r:Run,p:Player):void{
 r.mobs=r.mobs.filter(m=>{
  const mob=player(m.id);if(!mob)return false;
  if(!mob.alive){if(tick()-m.at>4*64){players.remove(m.id);return false;}return true;}
  const moved=(mob.x-m.x)*(mob.x-m.x)+(mob.y-m.y)*(mob.y-m.y);
  if(moved>1){m.x=mob.x;m.y=mob.y;m.moved=tick();}
  else if(tick()-m.moved>20*64&&(mob.x-p.x)*(mob.x-p.x)+(mob.y-p.y)*(mob.y-p.y)>36){
   const gate=(world.map().spawns[1]??[]).find(g=>(g.x-p.x)*(g.x-p.x)+(g.y-p.y)*(g.y-p.y)>225);
   if(gate)mob.teleport(gate.x,gate.y);m.x=mob.x;m.y=mob.y;m.moved=tick();
  }
  return true;
 });
}
if(match.mode!=="deadwatch")throw new Error("Deadwatch requires its deadwatch mode and survivor/infected spawns.");
hook("join",p=>p.isBot?(store.get("spawning")===true?undefined:null):players.all({bots:false}).length>0?null:{team:0});
hook("teamChange",()=>null);hook("respawnDelay",()=>({delay:-1}));hook("suicide",()=>null);combatRules();
command("!deadwatch",(p,args)=>{
 if(!p)return;const r=get();if(!r||r.owner!==p.id)return "This run belongs to another survivor.";
 if(args[0]==="retry"&&r.phase==="over"){begin(p);return;}if(!p.alive)return "Your run is over. Start a new run.";
 if(args[0]==="buy"){purchase(r,p,args[1]??"");publish(r);}
 else if(args[0]==="talent"){invest(r,p,args[1]??"");publish(r);}
 else if(args[0]==="ready"&&r.phase==="prepare")startWave(r);
 else if(args[0]==="extend"&&r.phase==="prepare"){r.deadline=Math.min(tick()+180*64,r.deadline+30*64);notify(r,"Planning extended by 30 seconds","neutral");publish(r);}
},"Deadwatch: buy <item>, talent <id>, ready, extend, retry");
on("death",e=>{
 const r=get();if(!r||r.phase==="over")return;if(e.victimId===r.owner){over(r);return;}
 const mob=r.mobs.find(m=>m.id===e.victimId);if(!mob)return;mob.at=tick();r.kills++;
 credit(r,(BOUNTY[mob.kind]??25)+(e.headshot?10:0));
 if(r.loot.length<22&&dice.chance(.18)){const dead=player(mob.id);if(dead){const id=world.spawnItem(dice.pick(["bandage","he","ammo-box"])!,dead.x,dead.y);if(id>=0)r.loot.push(id);}}
 put(r);fallen(r,mob);publish(r);
});
on("reset",()=>store.set("run",undefined));
timer("director",()=>{
 const p=human(),r=get();if(!p){if(r){clearActors(r);store.set("run",undefined);}return;}
 if(!r||r.owner!==p.id){begin(p);return;}if(r.phase==="over")return;if(!p.alive){over(r);return;}
 passive(r,p);tidy(r,p);
 if(r.phase==="prepare"){
  if(tick()>=r.deadline){startWave(r);return;}
  const left=Math.ceil((r.deadline-tick())/64);if(left<=5&&left!==r.lastCountdown){r.lastCountdown=left;r.cue={serial:++r.serial,id:"survival-tick"};}
 }else{
  spawn(r,p);specialists(r,p);
  if(r.spawned>=r.total&&!r.mobs.some(m=>player(m.id)?.alive)){complete(r);return;}
 }
 if(tick()-r.lastHud>=16)publish(r);else put(r);
});
every(.25,"director");
