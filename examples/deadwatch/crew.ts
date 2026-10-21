/// <reference path="../../types/scrim.d.ts" />
/** A survivor owns their build; the squad owns the encounter. */
import {dice,items,player,players,tick,world,type Player} from 'scrim';
import {STARTER_GUNS,START_SALVAGE} from './balance';
import {applyBuild,notify,type Run,type Survivor} from './run-state';
export const MAX_SURVIVORS=4;
export function fresh(p:Player):Survivor{
 const s:Survivor={owner:p.id,balance:START_SALVAGE,earned:0,kills:0,ready:false,waiting:false,
  levels:{},talents:{},points:3,effects:{},revivesUsed:0,revivePending:false,lastPassive:tick(),lastFabrication:tick(),healCarry:0,siphonCarry:0,armourCarry:0,
  serial:0,notice:{serial:0,text:'',tone:'neutral'},cue:{serial:0,id:'survival-ready'},lastBuy:-100,lastHud:0};
 equip(s,p,true);return s;
}
function equip(s:Survivor,p:Player,reset=false):void{
 p.tune({hpMax:null,speed:null,accuracy:null,fireRate:null,dealt:null,taken:null,reload:null,draw:null,hide:null,stealth:null});
 if(!p.alive)p.respawn();p.setTeam(0);p.strip();for(const id of ['knife','p2000','flashlight','bandage'])p.give(id);
 const starter=dice.pick(STARTER_GUNS)!;p.give(starter);p.ammo(starter,starter==='nova'?8:30,starter==='nova'?32:90);
 if(!reset)applyBuild(s,p);
 p.hp=p.hpMax;p.armour=0;p.protection=0;
 if(reset){p.kills=0;p.deaths=0;}
 const spawn=world.map().spawns[0]?.[0];if(spawn)p.teleport(spawn.x,spawn.y);
 p.unfreeze();s.waiting=false;s.ready=false;
 notify(s,`Starter: ${String(items.def(starter)?.name??starter)} · ${s.points} insight available. Press B to shape your build.`,'neutral','survival-ready');
}
export function rally(r:Run):void{
 for(const s of Object.values(r.survivors)){
  const p=player(s.owner);if(!p)continue;
  if(!p.alive||s.waiting)equip(s,p);
  else {p.heal(p.hpMax);p.clearStatus('bleeding');p.clearStatus('burning');p.clearStatus('gassed');p.give('bandage');}
  s.ready=false;
 }
}
/** Called on the director tick, so joins/leaves cannot reset someone else's run. */
export function syncCrew(r:Run):void{
 const humans=players.all({bots:false});
 for(const id of Object.keys(r.survivors))if(!humans.some(p=>String(p.id)===id))delete r.survivors[id];
 for(const p of humans)if(!r.survivors[String(p.id)]){
  const s=fresh(p);r.survivors[String(p.id)]=s;
  if(r.phase!=='prepare'){s.waiting=true;p.kill();notify(s,r.phase==='over'?'The squad has fallen. Start a new run together.':'Joining at the next planning phase.','neutral');}
 }
 if(!r.survivors[String(r.owner)])r.owner=humans[0]?.id??-1;
}
export function announce(r:Run,text:string,tone:'good'|'danger'|'neutral',cue=''):void{
 for(const s of Object.values(r.survivors))notify(s,text,tone,cue);
}
