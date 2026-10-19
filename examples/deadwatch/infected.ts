/** Specialist behavior is data-directed and tick-driven. Every dangerous proximity effect has a visible warning. */
import {dice,player,players,store,tick,world,type Player} from "scrim";
import {INFECTED,infectedById} from "../../src/sim/content/deadwatch-roster";
import {get,put,type Run,type Mob} from "./run-state";
import {wavePlan} from "./balance";
export {INFECTED,infectedById};
export function raise(r:Run,kind:string,x:number,y:number):Player|null{
 const d=infectedById(kind);if(!d)return null;
 store.set("spawning",true);const mob=players.spawn(1,kind,d.name,x,y);store.set("spawning",false);if(!mob)return null;
 const plan=wavePlan(r.wave),hp=Math.round(d.hp*plan.health);
 mob.tune({hpMax:hp,dealt:plan.damage*(d.dealt??1),...(d.hide?{hide:d.hide,stealth:d.stealth??.8}:{})});mob.hp=hp;mob.protection=0;
 mob.strip();for(const item of d.kit??["hollow-claws"])mob.give(item);
 mob.armour=d.armour??0;mob.status("rising",1,.65);
 r.mobs.push({id:mob.id,kind,at:tick(),x,y,moved:tick(),fuse:0,ability:tick()+64*3});return mob;
}
export function specialists(r:Run,p:Player):void{
 const alive=r.mobs.map(m=>({m,p:player(m.id),d:infectedById(m.kind)})).filter(v=>v.p?.alive&&v.d);
 const heralds=alive.filter(v=>v.d!.hasteAura);
 for(const {m,p:mob,d}of alive){
  if(!mob||!d)continue;
  const distance=(mob.x-p.x)*(mob.x-p.x)+(mob.y-p.y)*(mob.y-p.y);
  if(d.proximity&&!m.fuse&&distance<d.proximity*d.proximity){m.fuse=tick()+58;mob.freeze(.9);}
  if(d.shockAura&&!m.fuse&&tick()>=m.ability&&distance<49){m.fuse=tick()+64;mob.freeze(1);}
  if(m.fuse&&tick()>=m.fuse){
   if(d.proximity){m.fuse=0;mob.kill(p.id);}
   else{m.fuse=0;m.ability=tick()+6*64;if(distance<36&&world.lineOfSight(mob.x,mob.y,p.x,p.y)){p.damage(18,mob.id,"electric");p.status("stunned",1,.45);}}
  }
  if(tick()%64!==0)continue;
  if(d.regen)mob.heal(d.regen);
  const herald=heralds.find(h=>h.p&&((h.p.x-mob.x)*(h.p.x-mob.x)+(h.p.y-mob.y)*(h.p.y-mob.y)<64));
  mob.tune({speed:herald?1+(herald.d!.hasteAura??0):1});
  if(herald)mob.heal(herald.d!.healAura??0);
  if(d.gasAura&&distance<d.gasAura*d.gasAura&&world.lineOfSight(mob.x,mob.y,p.x,p.y))p.status("gassed",.7,1);
 }
}
export function fallen(r:Run,m:Mob):void{
 const d=infectedById(m.kind),dead=player(m.id);if(!d||!dead)return;
 // Host natives generate real blast damage, particles and positional sound, obeying solid walls.
 if(d.deathBlast)world.blast(dead.x,dead.y,d.blastRadius??4,d.deathBlast,m.id);
 const owner=player(r.owner);if(owner?.alive&&(r.effects.killHeal??0)>0)owner.heal(r.effects.killHeal??0);
 if((r.effects.chain??0)>0&&dice.chance(Math.min(.6,r.effects.chain??0)))world.blast(dead.x,dead.y,3.5,55,r.owner);
 if(d.split&&r.total<160){
  for(let i=0;i<d.split&&r.total<160&&r.mobs.filter(n=>player(n.id)?.alive).length<28;i++){
   const child=raise(r,"infected-crawler",dead.x,dead.y);if(child){r.total++;r.spawned++;}
  }
 }
}
