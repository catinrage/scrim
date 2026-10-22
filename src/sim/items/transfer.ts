import { inventoryChange } from "../hooks/control-values";
/** A nearby handover conserves the actual item, ammo and battery; failure changes neither inventory. */
import * as smath from "../../core/smath";
import {ITEMS} from "../content";
import type {SimContext} from "../context";
import type {Soldier} from "../state";
import {friendly} from "../teams/teams";
import {mayCarry} from "../teams/actors";
import {soldiersSee} from "../los";
import {bestItem,mayDrop,NO_ITEM,unstow} from "./inventory";
import {letGoFor,stackRoom,takeItem} from "../pickup";
import {cancelReload} from "./reload";
import {equip} from "./switching";
import {noteWear} from "../armour/wear";
import {eyeHeight} from "../stance";

export function transferItem(ctx:SimContext,from:Soldier,to:Soldier,uid:number):boolean{
 const item=from.items.find(i=>i.uid===uid);
 if(!item||from.id===to.id||!from.alive||!to.alive||from.busy||to.busy||!friendly(ctx.state,from,to)||smath.hypot(from.x-to.x,from.y-to.y)>3)return false;
 if(!mayDrop(ITEMS.get(item.def))||!mayCarry(to,item.def)||stackRoom(to,item)<1||!soldiersSee(ctx.map,ctx.world.sightBlockers(),from.x,from.y,to.x,to.y,eyeHeight(from),eyeHeight(to)))return false;
 const swap=letGoFor(to,item.def);
 const after={...from,items:from.items.flatMap(i=>i.uid!==uid?[i]:i.count>1?[{...i,count:i.count-1}]:[])};
 if(swap&&(!mayDrop(ITEMS.get(swap.def))||!mayCarry(from,swap.def)||letGoFor(after,swap.def)||stackRoom(after,swap)<swap.count))return false;
 if(!inventoryChange(ctx,from,item.def,item.uid,"transfer",to.id)||!inventoryChange(ctx,to,item.def,item.uid,"receive",from.id))return false;
 const inHand=from.hand===item.uid;
 const moved=item.count>1?{...item,uid:ctx.state.nextItemUid++,count:1}:item;
 cancelReload(ctx,from);
 if(item.count>1)item.count--;else{unstow(from,item.uid);noteWear(ctx,from,item,false);}
 if(swap){cancelReload(ctx,to);unstow(to,swap.uid);noteWear(ctx,to,swap,false);takeItem(ctx,from,swap,false);}
 takeItem(ctx,to,moved,true);
 if(inHand&&!from.items.some(i=>i.uid===item.uid)){
  const next=bestItem(from,ctx.state.rules);if(next)equip(ctx,from,next,null);else from.hand=NO_ITEM;
 }
 ctx.emit("pickup",{soldierId:to.id,dropId:-1,weapon:item.def});return true;
}
