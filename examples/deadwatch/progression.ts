import {items,type Player} from "scrim";
import {OFFERS,offerPrice,type Offer} from "./catalogue";
import {applyBuild,notify,type Survivor,type Run} from "./run-state";
import {talentById,talentLock} from "./talents";
import {tick} from "scrim";
import {UPGRADE_NODES} from "./upgrades";
export const levelOf=(r:Survivor,o:Offer):number=>o.upgrade?(r.levels[o.upgrade]??0):0;
export const priceOf=(r:Survivor,o:Offer):number=>Math.max(1,Math.round(offerPrice(o,levelOf(r,o))*Math.max(.5,1-(r.effects.discount??0))));
export function locked(run:Run,r:Survivor,p:Player,o:Offer):string{
 if(run.phase!=="prepare")return "Between waves only";
 if(o.talent&&!r.talents[o.talent])return `Requires ${talentById(o.talent)?.name??o.talent}`;
 if(run.cleared<o.wave)return `Clear wave ${o.wave}`;
 if(o.upgrade&&levelOf(r,o)>=5)return "Maximum level";
 if(o.upgrade){const previous=UPGRADE_NODES.find(n=>n.id===o.upgrade)?.requires.find(id=>!r.levels[id]);if(previous)return `Requires module: ${OFFERS.find(o=>o.id===previous)?.name??previous}`;}
 if(o.service==="heal"&&p.hp>=p.hpMax)return "Health full";
 if(o.item){const it=p.items().find(i=>i.item===o.item),stack=Number(items.def(o.item)?.stack??1);if(it&&it.count>=stack)return "Already carrying";}
 return r.balance<priceOf(r,o)?"Need more salvage":"";
}
export function purchase(run:Run,r:Survivor,p:Player,id:string):void{
 const offer=OFFERS.find(o=>o.id===id);
 if(!offer){notify(r,"Unknown supply. Choose an item in the armory.","danger","survival-denied");return;}
 const reason=locked(run,r,p,offer);if(reason){notify(r,reason,"danger","survival-denied");return;}
 if(tick()-r.lastBuy<16){notify(r,"Uplink busy. Try again in a moment.","neutral");return;}
 const level=levelOf(r,offer),cost=priceOf(r,offer);
 if(offer.item&&!p.give(offer.item)){notify(r,"This item could not be carried.","danger","survival-denied");return;}
 if(offer.service==="ammo")p.refill();
 if(offer.service==="heal"){p.heal(p.hpMax);p.clearStatus("bleeding");}
 if(offer.upgrade){r.levels[offer.upgrade]=level+1;applyBuild(r,p);}
 r.balance-=cost;r.lastBuy=tick();notify(r,`${offer.name} acquired · −${cost} salvage`,"good","survival-purchase");
}
export function invest(run:Run,r:Survivor,p:Player,id:string):void{
 const t=talentById(id);if(!t){notify(r,"Choose a talent in the build tree.","danger","survival-denied");return;}
 const reason=run.phase!=="prepare"?"Talents can be trained between waves":talentLock(t,r.talents,r.points);
 if(reason){notify(r,reason,"danger","survival-denied");return;}
 r.points-=t.cost;r.talents[t.id]=(r.talents[t.id]??0)+1;applyBuild(r,p);
 notify(r,`${t.name} · rank ${r.talents[t.id]}/${t.max}`,"good","survival-purchase");
}
