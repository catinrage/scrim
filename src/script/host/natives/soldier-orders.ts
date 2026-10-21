/** Validated script orders for its own NPCs. Human seats and another script's bots stay untouched. */
import type {HostedScript} from "../script";
import type {Soldier} from "../../../sim/state";
import {friendly} from "../../../sim/teams/teams";
import {ownsActor} from "./actors";
export function scriptOrder(hs:HostedScript,s:Soldier,text:unknown):boolean{
 if(!s.alive||!s.bot||!ownsActor(hs,s.id))return false;
 if(text===null){s.bot.order=null;return true;}
 if(typeof text!=="string")return false;
 let o:Record<string,unknown>;try{o=JSON.parse(text);}catch{return false;}
 if(!o||!["follow","defend","hold"].includes(String(o.kind)))return false;
 const ctx=hs.api.sim;
 const leader=o.kind==="follow"?ctx.state.soldiers.find(p=>p.id===o.target&&p.alive&&friendly(ctx.state,s,p)):undefined;
 if(o.kind==="follow"&&!leader)return false;
 const x=leader?.x??o.x,y=leader?.y??o.y;
 if(typeof x!=="number"||typeof y!=="number"||!Number.isFinite(x)||!Number.isFinite(y)||!ctx.map.isWalkable(Math.floor(x),Math.floor(y)))return false;
 const radius=typeof o.radius==="number"&&Number.isFinite(o.radius)?Math.max(1,Math.min(20,o.radius)):o.kind==="hold"?1.5:8;
 const off=typeof o.offset==="number"&&Number.isFinite(o.offset)?Math.max(-3,Math.min(3,o.offset)):0;
 s.bot.order={ping:-2,what:"hold",x,y,ox:ctx.map.isWalkable(Math.floor(x+off),Math.floor(y))?off:0,oy:0,face:leader?.aim??s.aim,left:1e9,stay:1e9,there:false,leash:radius,...(leader?{follow:leader.id}:{})};
 return true;
}
