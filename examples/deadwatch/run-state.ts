/// <reference path="../../types/scrim.d.ts" />
import {player,store,items,tick,type Player,type Json,type GameScreen} from "scrim";
import {bonuses,type Bonuses,type Stat} from "./talents";
import {UPGRADE_EFFECTS} from "./upgrades";
import {MAX_SALVAGE} from "./balance";
export interface Mob {id:number;kind:string;at:number;x:number;y:number;moved:number;fuse:number;ability:number;parent?:number}
export interface Operative{id:number;owner:number;name:string;order:"follow"|"regroup"|"hold"|"defend";x:number;y:number;healing:number;armourCarry:number;lastPassive:number;lastSupply:number}
export interface Survivor {
 devGod?:boolean;
 owner:number;balance:number;earned:number;kills:number;ready:boolean;waiting:boolean;
 levels:Record<string,number>;talents:Record<string,number>;points:number;effects:Bonuses;revivesUsed:number;revivePending:boolean;
 serial:number;notice:NonNullable<GameScreen["notice"]>;cue:NonNullable<GameScreen["cue"]>;
 lastBuy:number;lastHud:number;lastPassive:number;lastFabrication:number;
 healCarry:number;siphonCarry:number;armourCarry:number;
}
/** Encounter state is shared; builds and economies are keyed by the authenticated soldier. */
export interface Run {
 owner:number;phase:"prepare"|"active"|"over";wave:number;cleared:number;
 started:number;ended:number;deadline:number;total:number;spawned:number;nextSpawn:number;mobs:Mob[];loot:number[];
 lastCountdown:number;survivors:Record<string,Survivor>;
 operatives?:Operative[];operativeSerial?:number;operativeLosses?:number;
}
export const member=(r:Run,id:number):Survivor|undefined=>r.survivors[String(id)];
export const living=(r:Run):Player[]=>Object.values(r.survivors).filter(s=>!s.waiting).flatMap(s=>{const p=player(s.owner);return p?.alive?[p]:[];});
export const get=():Run|undefined=>store.get("run") as unknown as Run|undefined;
export const put=(r:Run):void=>store.set("run",r as unknown as Json);
export function notify(r:Survivor,text:string,tone:"good"|"danger"|"neutral",cue=""):void{
 r.notice={serial:++r.serial,text,tone};if(cue)r.cue={serial:r.serial,id:cue};
}
export function credit(r:Survivor,amount:number):void{const actual=Math.round(amount*(1+(r.effects.salvage??0)));r.balance=Math.min(MAX_SALVAGE,r.balance+actual);r.earned+=actual;}
export function applyBuild(r:Survivor,p:Player):void{
 const b=bonuses(r.talents);
 for(const [id,effects] of Object.entries(UPGRADE_EFFECTS))for(const [key,n] of Object.entries(effects))b[key as Stat]=(b[key as Stat]??0)+n*(r.levels[id]??0);
 const oldMax=p.hpMax;r.effects=b;
 p.tune({hpMax:100+(b.hp??0),speed:1+(b.speed??0),accuracy:Math.max(.4,1-(b.accuracy??0)),fireRate:Math.min(2,1+(b.fireRate??0)),
  reload:1+(b.reload??0),draw:1/(1+(b.reload??0)*.5),dealt:1+(b.damage??0),taken:Math.max(.25,1-(b.taken??0))});
 if(p.hpMax>oldMax)p.heal(p.hpMax-oldMax);
}
export function passive(r:Survivor,p:Player):void{
 if(r.revivePending){r.revivePending=false;p.heal(60);p.protection=2;notify(r,"Second wind · fatal blow survived","good","survival-ready");}
 if(tick()-r.lastPassive<64)return;
 r.lastPassive=tick();const b=r.effects;
 r.healCarry+=(b.regen??0)+(b.healAura??0);if(r.healCarry>=1){const heal=Math.floor(r.healCarry);p.heal(heal);r.healCarry-=heal;}
 r.armourCarry+=b.armourRegen??0;if(r.armourCarry>=1){const restore=Math.floor(r.armourCarry);p.armour=Math.min(50,p.armour+restore);r.armourCarry-=restore;}
 if((b.resupply??0)>0&&tick()-r.lastFabrication>=64*12/(b.resupply??1)){
  r.lastFabrication=tick();const held=p.items().find(i=>i.held),ammo=held?items.def(held.item)?.ammo as unknown as {reserve?:number}|undefined:undefined;
  if(held&&ammo?.reserve&&held.reserve<ammo.reserve)p.ammo(held.item,held.mag,held.reserve+1);
 }
}
export const owner=():Player|undefined=>{const r=get();return r?player(r.owner)??undefined:undefined;};
