/// <reference path="../../types/scrim.d.ts" />
/** Paid, mortal squadmates; the human commander's build and authenticated commands own every change. */
import {items,player,players,store,tick,world,type Player,type ScreenSquad,type ScreenSquadItem} from 'scrim';
import {living,member,notify,type Run,type Survivor,type Operative} from './run-state';
export const OPERATIVE_COST=10000,OPERATIVE_LIMIT=5;
const names=['Rook','Vega','Flint','Echo','Sable','Kestrel','Mako','Warden'];
const carried=(p:Player):ScreenSquadItem[]=>p.items().map(i=>({...i,mag:Math.ceil(i.mag),reserve:Math.ceil(i.reserve),name:String(items.def(i.item)?.name??i.item)}));
const alive=(r:Run)=>(r.operatives??[]).filter(o=>player(o.id)?.alive);
export const operativePlayers=(r:Run):Player[]=>alive(r).map(o=>player(o.id)!);
export function rallyOperatives(r:Run):void{for(const p of operativePlayers(r)){p.heal(p.hpMax);for(const status of ['bleeding','burning','gassed'])p.clearStatus(status);}}
function refusal(r:Run,s:Survivor,p:Player):string{
 if(r.phase!=='prepare')return 'Recruit between waves';
 if(!p.alive||s.waiting)return 'Return at the next planning phase';
 if(alive(r).length>=OPERATIVE_LIMIT)return 'Squad limit reached';
 return s.balance<OPERATIVE_COST?'Need 10,000 salvage':'';
}
export function squadView(r:Run,s:Survivor,p:Player):ScreenSquad{
 const units=alive(r);
 return {title:'Operatives',command:'!deadwatch squad',cost:OPERATIVE_COST,limit:OPERATIVE_LIMIT,used:units.length,losses:r.operativeLosses??0,hireLocked:refusal(r,s,p),commandLocked:r.phase==='over'?'Run ended':!p.alive||s.waiting?'Return at the next planning phase':'',owner:p.id,x:p.x,y:p.y,inventory:carried(p),units:units.map(o=>{
  const unit=player(o.id)!;return {id:o.id,name:o.name,commander:player(o.owner)?.name??'Departed',owned:o.owner===p.id,hp:unit.hp,hpMax:unit.hpMax,x:unit.x,y:unit.y,order:o.order,targetX:o.x,targetY:o.y,items:carried(unit)};
 })};
}
export function hire(r:Run,s:Survivor,p:Player):void{
 const reason=refusal(r,s,p);if(reason){notify(s,reason,'danger','survival-denied');return;}
 const serial=(r.operativeSerial??0)+1,name=`${names[(serial-1)%names.length]} ${serial}`;
 let unit:Player|null=null;
 store.set('spawning',true);
 // Try actual open positions around the commander; no payment if the spawn cannot be placed.
 for(const [dx,dy]of [[1.5,0],[-1.5,0],[0,1.5],[0,-1.5],[2,2],[-2,-2]]){unit=players.spawn(0,'deadwatch-operative',name,p.x+dx!,p.y+dy!);if(unit)break;}
 store.set('spawning',false);
 if(!unit){notify(s,'No clear space nearby. Move into the open.','danger','survival-denied');return;}
 unit.strip();for(const id of ['knife','p2000','flashlight'])unit.give(id);unit.ammo('p2000',13,52);unit.protection=0;
 const o:Operative={id:unit.id,owner:p.id,name,order:'follow',x:p.x,y:p.y,healing:0,armourCarry:0,lastPassive:tick(),lastSupply:tick()};
 (r.operatives??=[]).push(o);r.operativeSerial=serial;s.balance-=OPERATIVE_COST;
 train(s,unit);unit.hp=unit.hpMax;unit.order({kind:'follow',target:p.id,radius:6});notify(s,`${name} recruited · −10,000 salvage`,'good','survival-purchase');
}
function train(s:Survivor,p:Player):void{
 const b=s.effects,old=p.hpMax;
 p.tune({hpMax:100+(b.squadHp??0),dealt:1+(b.squadDamage??0),taken:Math.max(.35,1-(b.squadTaken??0)),reload:1+(b.squadReload??0),accuracy:Math.max(.4,1-(b.squadAccuracy??0)),speed:1+(b.squadSpeed??0)});
 if(p.hpMax>old)p.heal(p.hpMax-old);
}
export function updateOperatives(r:Run):void{
 const units=r.operatives??=[];
 for(const o of [...units]){
  const p=player(o.id),s=member(r,o.owner);
  if(!p?.alive||!s){if(p)players.remove(p.id);r.operatives=r.operatives!.filter(n=>n.id!==o.id);continue;}
  train(s,p);
  const commander=player(o.owner),leader=commander?.alive?commander:living(r)[0];
  if(o.order==='follow'||o.order==='regroup'){
   if(leader){o.x=leader.x;o.y=leader.y;p.order({kind:'follow',target:leader.id,radius:o.order==='regroup'?3:6,offset:o.order==='regroup'?0:(o.id%3-1)*1.3});}
  }else p.order({kind:o.order,x:o.x,y:o.y,radius:o.order==='hold'?1.5:8});
  if(tick()-o.lastPassive>=64){
   o.lastPassive=tick();o.healing+=s.effects.squadRegen??0;if(o.healing>=1){const n=Math.floor(o.healing);p.heal(n);o.healing-=n;}
   o.armourCarry+=s.effects.squadArmour??0;if(o.armourCarry>=1){const n=Math.floor(o.armourCarry);p.armour=Math.min(75,p.armour+n);o.armourCarry-=n;}
  }
  if((s.effects.squadResupply??0)>0&&tick()-o.lastSupply>=8*64){
   o.lastSupply=tick();const held=p.items().find(i=>i.held),ammo=held?items.def(held.item)?.ammo as unknown as {reserve?:number}:undefined;
   if(held&&ammo?.reserve&&held.reserve<ammo.reserve)p.ammo(held.item,held.mag,held.reserve+1);
  }
 }
}
export function operativeDied(r:Run,id:number):boolean{
 const o=r.operatives?.find(o=>o.id===id);if(!o)return false;
 r.operatives=r.operatives!.filter(n=>n.id!==id);r.operativeLosses=(r.operativeLosses??0)+1;
 const owner=member(r,o.owner);if(owner)notify(owner,`${o.name} was lost. Operatives do not return next wave.`,'danger','survival-denied');
 players.remove(id);return true;
}
export function clearOperatives(r:Run):void{for(const o of r.operatives??[])players.remove(o.id);r.operatives=[];}
export function squadCommand(r:Run,s:Survivor,p:Player,args:readonly string[]):void{
 if(args[0]==='hire'){hire(r,s,p);return;}
 const units=alive(r).filter(o=>o.owner===p.id&&(args[1]==='all'||o.id===Number(args[1])));
 if(!units.length){notify(s,'Choose one of your living Operatives.','danger');return;}
 if(args[0]==='give'||args[0]==='take'){
  if(units.length!==1){notify(s,'Choose one Operative to exchange equipment.','danger');return;}
  const target=player(units[0]!.id)!,uid=Number(args[2]);
  const ok=Number.isSafeInteger(uid)&&(args[0]==='give'?p.transferTo(target,uid):target.transferTo(p,uid));
  notify(s,ok?'Equipment transferred.':'Move within 3 m, with a clear line and a free slot. Finish any item use first.',ok?'good':'danger',ok?'survival-purchase':'survival-denied');return;
 }
 if(!['follow','regroup','hold','defend'].includes(args[0]??''))return;
 const x=Number(args[2]),y=Number(args[3]),map=world.map();
 if(args[0]==='defend'&&(!Number.isFinite(x)||!Number.isFinite(y)||x<0||y<0||x>=map.width||y>=map.height)){notify(s,'Select a defence area on the map.','danger');return;}
 for(const o of units){
  const bot=player(o.id)!;
  const point=args[0]==='hold'?{x:bot.x,y:bot.y}:args[0]==='defend'?{x,y}:{x:p.x,y:p.y};
  const success=bot.order(args[0]==='follow'||args[0]==='regroup'?{kind:'follow',target:p.id,radius:args[0]==='regroup'?3:6}:{kind:args[0] as 'hold'|'defend',...point,radius:args[0]==='hold'?1.5:8});
  if(success){o.order=args[0] as Operative['order'];o.x=point.x;o.y=point.y;}
  else {notify(s,'That area is blocked. Select open ground.','danger');return;}
 }
 notify(s,`Orders sent · ${args[0]} · ${units.length} operative${units.length===1?'':'s'}`,'good');
}
