/** Talent combat rules use the same damage/status hooks as every other custom game. */
import {dice,hook,on,player,players,tick,items,type Player} from "scrim";
import {get,put} from "./run-state";
import {infectedById} from "../../src/sim/content/deadwatch-roster";
const direct=(source:string,type="")=>!source.startsWith("script:")&&["bullet","pellet","melee","blade","electric","fire","energy"].includes(type)&&
 (type!=="fire"||((items.def(source)?.fire as unknown as {kind?:string}|undefined)?.kind!=="throw"&&!!items.def(source)));
const arcane=(source:string):boolean=>{const d=items.def(source);return !!d&&JSON.stringify(d.tags??[]).includes("arcana");};
export function combatRules():void{
 hook("damage",e=>{
  const r=get();if(!r||r.phase==="over"||e.attackerId!==r.owner||e.targetId===r.owner)return;
  const b=r.effects;let scale=1;
  if(e.damageType==="explosive")scale+=b.blast??0;
  if(e.damageType==="fire")scale+=b.fire??0;
  if(["ap-mine","at-mine","tripwire","satchel"].includes(e.source))scale+=b.mine??0;
  if(e.source.includes("drone")||e.source.includes("escort"))scale+=b.drone??0;
  if(arcane(e.source))scale+=b.arcane??0;
  if(direct(e.source,e.damageType)){
   if(e.headshot)scale+=b.headshot??0;
   const target=player(e.targetId);if(target&&target.hp<target.hpMax*.15)scale+=b.execute??0;
   if((b.crit??0)>0&&dice.chance(Math.min(.75,b.crit??0)))scale*=1.5+(b.critPower??0);
  }
  if(scale!==1)return {damage:e.damage*scale};
 });
 hook("hurt",e=>{
  const r=get();if(!r||r.phase==="over")return;
  if(e.targetId===r.owner){
   if(direct(e.source,e.damageType)&&(r.effects.dodge??0)>0&&dice.chance(Math.min(.5,r.effects.dodge??0)))return null;
   if(e.damageType==="explosive")return {hp:e.hp*Math.max(.1,1-(r.effects.blastResist??0))};
  }else if(e.attackerId===r.owner&&["bullet","pellet"].includes(e.damageType))return {hp:e.hp*(1+(r.effects.pierce??0))};
 });
 hook("statusApply",e=>{
  const r=get();if(!r||e.targetId!==r.owner||!["burning","bleeding","gassed","stunned","chilled","frozen","blinded"].includes(e.status))return;
  return {hold:e.hold*Math.max(.3,1-(r.effects.resistance??0))};
 });
 hook("death",e=>{
  const r=get();if(!r||e.victimId!==r.owner||r.revivesUsed>=(r.effects.revive??0))return;
  r.revivesUsed++;r.revivePending=true;put(r);return null;
 });
 on("hit",e=>{
  const r=get();if(!r||r.phase==="over"||e.targetKind!=="soldier")return;
  const attacker=player(e.attackerId),target=player(e.targetId);if(!attacker||!target)return;
  if(e.targetId===r.owner){
   const d=infectedById(r.mobs.find(m=>m.id===attacker.id)?.kind??"");if(d?.leech&&attacker.alive)attacker.heal(e.damage*d.leech);
   if(attacker.alive&&direct(e.source,e.damageType)&&(r.effects.thorns??0)>0)attacker.damage(e.damage*(r.effects.thorns??0),r.owner,"melee");
   return;
  }
  if(e.attackerId!==r.owner||!target.isBot||!direct(e.source,e.damageType))return;
  const b=r.effects,p=player(r.owner);if(p?.alive&&(b.leech??0)>0){r.siphonCarry+=e.damage*Math.min(.3,b.leech??0);if(r.siphonCarry>=1){const heal=Math.floor(r.siphonCarry);p.heal(heal);r.siphonCarry-=heal;}put(r);}
  if(!target.alive)return;
  const near=()=>players.near(target.x,target.y,3,{bots:true,alive:true}).filter(n=>n.id!==target.id&&n.team!==p?.team);
  if((b.stun??0)>0&&dice.chance(Math.min(.6,b.stun??0))){
   target.status("stunned",1,.4+(b.stunHold??0));
   if(b.shockwave)near()[0]?.status("stunned",1,.4+(b.stunHold??0));
  }
  if((b.chill??0)>0&&dice.chance(Math.min(.65,b.chill??0)))target.status("chilled",1,2);
  if((b.hex??0)>0&&dice.chance(Math.min(.6,b.hex??0)))target.status("laden",1,2.5);
  if((b.ignite??0)>0&&dice.chance(Math.min(.6,b.ignite??0)))target.status("burning",1,2);
  if((b.ricochet??0)>0)near()[0]?.damage(e.damage*Math.min(.6,b.ricochet??0),r.owner,"bullet");
 });
 on("hit",e=>{
  const r=get();if(r&&r.phase!=="over"&&e.attackerId===r.owner&&e.damageType==="explosive"&&(r.effects.bleed??0)>0&&dice.chance(Math.min(.75,r.effects.bleed??0)))player(e.targetId)?.status("bleeding",1,4);
 });
 on("shot",e=>{
  const r=get();if(!r||e.soldierId!==r.owner||!(r.effects.ammoSave??0)||!dice.chance(Math.min(.65,r.effects.ammoSave??0)))return;
  const p=player(r.owner),it=p?.items().find(i=>i.item===e.weapon);const ammo=items.def(e.weapon)?.ammo as unknown as {reserve?:number}|undefined;
  if(p&&it&&ammo?.reserve&&it.reserve<ammo.reserve)p.ammo(e.weapon,it.mag,it.reserve+1);
 });
}
