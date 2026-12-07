/** Presentation/actions are bounded data; the server keeps decisions and cooldowns in replayed script storage. */
import { cleanBinding, RESERVED, tokensOf, tokenKind } from "../../../core/bindings";
import { textHash } from "../../../sim/random";
import type { NativeFn } from "../../engine/quickjs";
import { readWidgets, widgetId, widgetOf } from "../../widget-protocol";
import type { HostedScript } from "../script";
import { SCRIPT_SOUNDS, SCRIPT_EFFECTS } from "../../../sim/content/script-media";
import { VFX_ID_RE } from "../../../packages/vfx";
const finite=(n:unknown):n is number=>typeof n==="number"&&Number.isFinite(n);
export function presentationNatives(hs:HostedScript):Record<string,NativeFn>{
  const env=()=>hs.api.env;
  return {
    widget:(who,id,kind,json)=>{
      hs.must("Showing widgets");
      if(typeof who!=="number"||!hs.api.sim.state.soldiers.some(s=>s.id===who)||!widgetId(id))throw Error("Invalid widget player or id");
      const spec=JSON.parse(String(json)), widgets=readWidgets(env().soldierGet(who,"$widgets"));
      const rest=widgets.filter(w=>w.id!==id);
      if(spec!==null){const view=widgetOf(id,kind,spec);if(!view)throw Error("Invalid widget specification");if(rest.length>=8)throw Error("At most eight widgets per player");const previous=widgets.find(w=>w.id===id);
        if(kind==="panel"&&previous&&JSON.stringify({...previous,serial:0})===JSON.stringify(view))return;
        const serial=Number(env().soldierGet(who,"$widgetSequence")??0)+1;
        env().soldierSet(who,"$widgetSequence",serial);rest.push({...view,serial});}
      env().show("$widgets","owner");env().soldierSet(who,"$widgets",rest);
    },
    actionDef:(name,json)=>{
      hs.must("Registering an action");
      if(typeof name!=="string"||!widgetId(name)||name!==name.toLowerCase())throw Error("Invalid action name (use lower case)");
      const spec=JSON.parse(String(json));
      if(!spec||typeof spec.label!=="string"||!spec.label||spec.label.length>80)throw Error("Invalid action label");
      const key=spec.defaultKey??"",cooldown=spec.cooldown??.25,claim=spec.claim??false,listed=spec.listed??true;
      if(spec.defaultKey===null||spec.cooldown===null||typeof claim!=="boolean"||typeof listed!=="boolean"||claim&&!key)throw Error("Invalid action options");
      if(typeof key!=="string"||key!==""&&(RESERVED.has(key)||cleanBinding(key)!==key||tokensOf(key).length!==1||tokenKind(key)==="pad")||!finite(cooldown)||cooldown<.1||cooldown>3600)throw Error("Invalid action binding or cooldown");
      const actions=(env().get("$actions")??[]) as {name:string;label:string;key:string;command:string;cooldown:number;claim?:boolean;listed?:boolean}[];
      const command=`!act_${(textHash(hs.id)>>>0).toString(16)}_${String(name).toLowerCase()}`;
      const old=actions.find(a=>a.name===name);
      if(old){if(old.command===command&&old.key===key&&old.label===spec.label&&old.cooldown===Math.ceil(cooldown*64)&&(old.claim??false)===claim&&(old.listed??true)===listed)return command;throw Error("An action cannot change after registration");}
      if(actions.length>=16)throw Error("Action limit exceeded");
      env().show("$actions","public");env().set("$actions",[...actions,{name,label:spec.label,key,command,cooldown:Math.ceil(cooldown*64),...(claim?{claim}:{}),...(listed?{}:{listed})}]);
      return command;
    },
    actionUse:(name,who)=>{
      hs.must("Using an action");
      const s=hs.api.sim.state.soldiers.find(s=>s.id===who);
      if(!s?.alive)return false;
      const actions=(env().get("$actions")??[]) as {name:string;cooldown:number}[], def=actions.find(a=>a.name===name);
      if(!def)return false;
      const key=`$action.${String(name)}`, next=env().soldierGet(s.id,key);
      if(typeof next==="number"&&next>hs.api.sim.state.tick)return false;
      env().soldierSet(s.id,key,hs.api.sim.state.tick+def.cooldown);return true;
    },
    media:(kind,id,json)=>{
      hs.must("Playing scripted media");
      const validId=typeof id==="string"&&(kind==="sound"?SCRIPT_SOUNDS.has(id):kind==="effect"?SCRIPT_EFFECTS.has(id):kind==="vfx"&&VFX_ID_RE.test(id));
      if(!validId)return false;
      const p=JSON.parse(String(json)),c=hs.api.sim;
      if(p&&["z","volume","scale","to","team","tz","angle"].some(k=>Object.hasOwn(p,k)&&!finite(p[k])))return false;
      if(!p||![p.x,p.y,p.z??0,p.volume??1,p.scale??1].every(finite)||p.x<0||p.y<0||p.x>=c.map.w||p.y>=c.map.h||(p.z??0)<0||(p.z??0)>8||(p.volume??1)<0||(p.volume??1)>1||(p.scale??1)<.1||(p.scale??1)>12)return false;
      const to=p.to??-1,team=p.team??-1;
      if(!Number.isInteger(to)||!Number.isInteger(team)||to< -1||team< -1||to>=0&&team>=0||to>=0&&!c.state.soldiers.some(s=>s.id===to)||team>=c.state.teams.length)return false;
      if(p.color!==undefined&&(typeof p.color!=="string"||!/^#[0-9a-fA-F]{6}$/.test(p.color)))return false;
      if((p.tx===undefined)!==(p.ty===undefined)||p.tx!==undefined&&(!finite(p.tx)||!finite(p.ty)||p.tx<0||p.ty<0||p.tx>=c.map.w||p.ty>=c.map.h))return false;
      if(p.tz!==undefined&&(p.tz<0||p.tz>8))return false;
      const quota=env().get("$mediaQuota") as {tick:number;count:number}|undefined, count=quota?.tick===c.state.tick?quota.count:0;
      if(count>=32)return false;
      env().set("$mediaQuota",{tick:c.state.tick,count:count+1});
      c.emit("scriptMedia",{script:hs.id,kind:String(kind),id,x:p.x,y:p.y,z:p.z??0,volume:p.volume??1,scale:p.scale??1,to,team,...(p.color===undefined?{}:{color:parseInt(p.color.slice(1),16)}),...(p.tx===undefined?{}:{tx:p.tx,ty:p.ty}),...(p.tz===undefined?{}:{tz:p.tz}),...(p.angle===undefined?{}:{angle:p.angle})});
      return true;
    },
  };
}
