/** Authenticated action input and declarative UI. The replica is read only. */
import { BINDS_ID, readBinds, withBind } from "../config/command-binds";
import { BINDABLE, DEFAULT_BINDINGS, RESERVED, tokenKind, tokensOf } from "../../core/bindings";
import { GLOW_KIND, LIT_KIND } from "../particles";
import { ScriptWidgets, widgetsFor, actionsFor, type ScriptActionView } from "../../ui/script-widgets";
import { matchLayer } from "../match-layer";
import type { ClientContext, ClientSystem } from "../system";
import * as smath from "../../core/smath";
export function scriptToolsSystem():ClientSystem{
  let ctx:ClientContext,view:ScriptWidgets|null=null,waiting:ScriptActionView|null=null,release:(()=>void)|null=null;
  const focus=(held:boolean)=>{held=held||waiting!==null;if(held&&!release)release=ctx.input.hold?.()??null;else if(!held&&release){release();release=null;}if(view)view.root.classList.toggle("sw-controls-held",held);};
  const send=(command:string)=>ctx.chat?.say(command,false);
  const binds=()=>ctx.profile?readBinds(String(ctx.profile.get(BINDS_ID))):[];
  const bind=(action:ScriptActionView)=>{waiting=action;focus(true);view?.status(`Press a key for ${action.label}. Escape cancels.`);};
  return {
    name:"script-tools",
    attach(context){
      ctx=context;
      const offPress=ctx.input.onPress?.(tokens=>{
        if(ctx.paused||ctx.controlsLive===false||waiting)return false;
        const custom=binds();
        for(const action of actionsFor(ctx.sim.state)){
          // Explicit console bindings are handled once by the existing bound-key system.
          if(custom.some(b=>b.line===`say ${action.command}`))continue;
          if(!action.key||!tokens.includes(action.key)||RESERVED.has(action.key)||custom.some(b=>b.token===action.key))continue;
          const binding=ctx.profile?.bindings()??DEFAULT_BINDINGS;
          if(BINDABLE.some(a=>tokensOf(binding[a]).includes(action.key)))continue;
          send(action.command);return true;
        }
        return false;
      })??(()=>{});
      const offClaim=ctx.input.claimKeys?.(e=>!!waiting||!!(e.target instanceof Element&&e.target.closest('.script-widgets')))??(()=>{});
      const key=(e:KeyboardEvent)=>{
        if(!waiting)return;
        e.preventDefault();e.stopPropagation();
        if(e.code==="Escape"){waiting=null;focus(false);view?.status("Binding cancelled.");return;}
        if(RESERVED.has(e.code)||tokenKind(e.code)!=="key"){view?.status("Choose a different key.");return;}
        if(!ctx.profile){view?.status("Bindings are unavailable in this client.");waiting=null;focus(false);return;}
        const current=String(ctx.profile.get(BINDS_ID));
        ctx.profile.set(BINDS_ID,withBind(current,e.code,`say ${waiting.command}`));
        waiting=null;focus(false);view?.status("Binding saved.");
      };
      if(typeof window!=="undefined")window.addEventListener("keydown",key,true);
      const offMedia=ctx.sim.events.on("scriptMedia",e=>{
        if(e.kind!=="effect"||!ctx.visibility.canSee(e.x,e.y))return;
        const scale=Math.max(.1,Math.min(4,e.scale));
        if(e.id==="ring")ctx.glow.spawn({x:e.x,y:e.y,z:e.z,life:.6,size:.15*scale,sizeEnd:2*scale,color:[1,.72,.2],kind:GLOW_KIND.Ring});
        else if(e.id==="smoke")ctx.lit.spawn({x:e.x,y:e.y,z:e.z,vz:.4,life:1.4,size:.2*scale,sizeEnd:.9*scale,color:[.5,.48,.43],alpha:.4,kind:LIT_KIND.Smoke});
        else if(e.id==="sparks")for(let i=0;i<12;i++){const a=i*Math.PI*2/12;ctx.glow.spawn({x:e.x,y:e.y,z:e.z,vx:smath.cos(a)*2*scale,vy:smath.sin(a)*2*scale,vz:1,life:.45,size:.025*scale,color:[1,.65,.15],kind:GLOW_KIND.Spark,gravity:5});}
      });
      return()=>{offPress();offClaim();offMedia();if(typeof window!=="undefined")window.removeEventListener("keydown",key,true);view?.dispose();view=null;focus(false);};
    },
    update(context){ctx=context;if(ctx.backdrop)return;const parent=matchLayer();if(!parent)return;
      const widgets=widgetsFor(ctx.sim.state,ctx.homeId??ctx.localId),actions=actionsFor(ctx.sim.state);
      if(!widgets.length&&!actions.length){waiting=null;view?.dispose();view=null;return;}
      view??=new ScriptWidgets(parent,send,bind,focus);
      const bound=new Map<string,string>();for(const b of binds())if(b.line.startsWith("say !"))bound.set(b.line.slice(4),b.token);
      view.render(widgets,actions,bound);
    },
    clearRound(){waiting=null;view?.dispose();view=null;focus(false);},
  };
}
