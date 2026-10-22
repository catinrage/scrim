/** Authenticated action input and declarative UI. The replica is read only. */
import { BINDS_ID, readBinds, withBind } from "../config/command-binds";
import { BINDABLE, DEFAULT_BINDINGS, RESERVED, tokenKind, tokensOf } from "../../core/bindings";
import { SCRIPT_EFFECT_LOOKS } from "../looks/script-media";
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
        const look=SCRIPT_EFFECT_LOOKS.find(e.id);if(!look)return;
        for(let i=0;i<look.count;i++){
          const angle=i*Math.PI*2/look.count;
          const particle={x:e.x,y:e.y,z:e.z,vx:smath.cos(angle)*look.speed*scale,vy:smath.sin(angle)*look.speed*scale,vz:look.vz,life:look.life,size:look.size*scale,sizeEnd:look.sizeEnd*scale,color:look.color,kind:look.kind,gravity:look.gravity,alpha:look.alpha};
          if(look.layer==="glow")ctx.glow.spawn(particle);else ctx.lit.spawn(particle);
        }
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
