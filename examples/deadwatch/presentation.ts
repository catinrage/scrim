import {items,player,saved,screen,tick,world,type ScreenOffer} from "scrim";
import {OFFERS} from "./catalogue";
import {BRANCHES,TALENTS,talentLock} from "./talents";
import {levelOf,locked,priceOf} from "./progression";
import {put,type Run,type Survivor,living} from "./run-state";
import {UPGRADE_BRANCHES,UPGRADE_NODES} from "./upgrades";
import {fieldGuide} from "./field-guide";
import {squadView} from "./operatives";
function publishMember(run:Run,r:Survivor):void{
 const p=player(r.owner);if(!p)return;
 const alive=run.mobs.filter(m=>player(m.id)?.alive).length;
 const offers:ScreenOffer[]=OFFERS.map(o=>({id:o.id,name:o.upgrade?`${o.name} · ${levelOf(r,o)}/5`:o.name,detail:o.detail,group:o.group,price:priceOf(r,o),...(o.item?{item:o.item}:{}),...(o.talent?{talent:o.talent}:{}),locked:locked(run,r,p,o)}));
 const elapsed=Math.floor(((run.ended||tick())-run.started)/64),b=r.effects;
 const markers=run.phase==="prepare"?run.loot.flatMap(id=>{const e=world.entity(id);return e?[{x:e.x,y:e.y,label:String(items.def(e.def)?.name??"Supply"),kind:"supply" as const}]:[];}):run.phase==="active"?[
  ...(world.map().spawns[1]??[]).map(g=>({...g,label:"Breach",kind:"breach" as const})),
  ...run.mobs.filter(m=>m.fuse>0).flatMap(m=>{const a=player(m.id);return a?[{x:a.x,y:a.y,label:m.kind==="infected-bomber"?"DETONATING · MOVE":"ELECTRICAL PULSE",kind:"breach" as const}]:[];})].slice(0,32):[];
 screen.set(p,{
  title:"DEADWATCH",phase:run.phase,stage:run.phase==="prepare"?run.wave+1:run.wave,stageLabel:"Wave",remaining:Math.max(0,run.total-run.spawned+alive),total:run.total,deadline:run.deadline,
  balance:r.balance,currency:"Salvage",objective:r.waiting?"Joining at the next planning phase.":!p.alive&&run.phase!=="over"?"Your squad is still fighting. Return at the next planning phase.":run.phase==="prepare"?"Spend insight, shape your build and resupply.":run.phase==="over"?"The squad has fallen. Start a new run together.":"Keep moving. Clear every infected to reopen the uplink.",
  notice:r.notice,cue:r.cue,markers,
  shop:{title:"Quartermaster",command:"!deadwatch buy",offers},
  bestiary:{cleared:run.cleared,entries:fieldGuide(run.cleared)},
  squad:squadView(run,r,p),
  upgrades:{points:r.balance,currency:"salvage",command:"!deadwatch buy",branches:UPGRADE_BRANCHES,nodes:UPGRADE_NODES.map(n=>{const o=OFFERS.find(o=>o.id===n.id)!;return {...n,name:o.name,detail:o.detail,rank:r.levels[n.id]??0,max:5,price:priceOf(r,o),locked:locked(run,r,p,o),...(o.talent?{talent:o.talent}:{})};}),stats:[{label:"Health capacity",value:String(p.hpMax)},{label:"Damage",value:`+${Math.round((b.damage??0)*100)}%`},{label:"Reload",value:`+${Math.round((b.reload??0)*100)}%`}]},
  tree:{points:r.points,command:"!deadwatch talent",branches:BRANCHES,nodes:TALENTS.map(t=>({id:t.id,name:t.name,detail:t.detail,branch:t.branch,tier:t.tier,lane:t.lane,rank:r.talents[t.id]??0,max:t.max,price:t.cost,requires:t.requires,...(t.any?{any:true}:{}),locked:talentLock(t,r.talents,r.points)})),
   stats:[{label:"Critical",value:`${Math.round(Math.min(.75,b.crit??0)*100)}%`},{label:"Stun",value:`${Math.round(Math.min(.6,b.stun??0)*100)}%`},{label:"Life steal",value:`${Math.round(Math.min(.3,b.leech??0)*100)}%`},{label:"Damage",value:`+${(r.levels.damage??0)*12}%`},{label:"Move speed",value:`+${Math.round((b.speed??0)*100)}%`}]},
  actions:run.phase==="prepare"?[{label:r.ready?"Ready · click to cancel":Object.keys(run.survivors).length>1?`Ready · ${Object.values(run.survivors).filter(s=>s.ready).length}/${Object.keys(run.survivors).length}`:"Start next wave",command:"!deadwatch ready"}]:run.phase==="over"?[{label:"Start a new run",command:"!deadwatch retry"}]:[],
  ...(run.phase==="over"?{summary:[{label:"Waves cleared",value:String(run.cleared)},{label:"Infected killed",value:String(r.kills)},{label:"Time survived",value:`${Math.floor(elapsed/60)}:${String(elapsed%60).padStart(2,"0")}`},{label:"Salvage earned",value:String(r.earned)},{label:"Server best",value:`Wave ${Number(saved.get("best")??0)}` }]}:{}),
 });r.lastHud=tick();
}
export function publish(run:Run):void{
 for(const survivor of Object.values(run.survivors))publishMember(run,survivor);
 put(run);
}
