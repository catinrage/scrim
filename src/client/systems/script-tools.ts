/** Authenticated action input and declarative UI. The replica is read only. */
import { BINDS_ID, readBinds, withBind, withoutBind } from "../config/command-binds";
import { BINDABLE, DEFAULT_BINDINGS, RESERVED, tokenKind, tokensOf } from "../../core/bindings";
import { ScriptWidgets, widgetsFor, actionsFor, type ScriptActionView } from "../../ui/script-widgets";
import { cursorClaimsFor } from "../../ui/cursor-claim";
import { matchLayer } from "../match-layer";
import type { ClientContext, ClientSystem } from "../system";
export function scriptToolsSystem():ClientSystem{
  let ctx:ClientContext,view:ScriptWidgets|null=null,waiting:ScriptActionView|null=null,release:(()=>void)|null=null;
  const claimOwner={};
  const focus=(held:boolean)=>{
    held=held||waiting!==null;
    if(held&&!release)release=ctx.input.hold?.()??null;
    else if(!held&&release){release();release=null;}
    if(view)view.root.classList.toggle("sw-controls-held",held);
    if(ctx){
      const claims=cursorClaimsFor(ctx);
      claims.setCursor(claimOwner,held);
      claims.setControls(claimOwner,held&&(waiting!==null||(view?.hasModal??false)));
    }
  };
  const send=(command:string)=>ctx.chat?.say(command,false);
  const binds=()=>ctx.profile?readBinds(String(ctx.profile.get(BINDS_ID))):[];
  /** A key a script's action claims (`ActionSpec.claim`), taken from the game's own controls: pressed, the action runs. */
  const claimed=(e:KeyboardEvent):boolean=>{
    if(e.type!=="keydown"||ctx.paused||ctx.controlsLive===false||e.ctrlKey||e.metaKey)return false;
    if(e.target instanceof HTMLElement&&(e.target.isContentEditable||e.target.closest("input,textarea,select")))return false;
    const custom=binds();
    if(custom.some(b=>b.token===e.code))return false;
    const action=actionsFor(ctx.sim.state).find(a=>a.claim&&a.key===e.code&&!custom.some(b=>b.line===`say ${a.command}`));
    if(!action)return false;
    if(!e.repeat)send(action.command);
    e.preventDefault();return true;
  };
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
          if(action.claim||custom.some(b=>b.line===`say ${action.command}`))continue;
          if(!action.key||!tokens.includes(action.key)||RESERVED.has(action.key)||custom.some(b=>b.token===action.key))continue;
          const binding=ctx.profile?.bindings()??DEFAULT_BINDINGS;
          if(BINDABLE.some(a=>tokensOf(binding[a]).includes(action.key)))continue;
          send(action.command);return true;
        }
        return false;
      })??(()=>{});
      const offClaim=ctx.input.claimKeys?.(e=>!!waiting||!!(e.target instanceof Element&&e.target.closest('.script-widgets'))||claimed(e))??(()=>{});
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
      return()=>{offPress();offClaim();if(typeof window!=="undefined")window.removeEventListener("keydown",key,true);view?.dispose();view=null;focus(false);};
    },
    update(context){ctx=context;if(ctx.backdrop)return;const parent=matchLayer();if(!parent)return;
      const customSurfaceOn = ctx.settings.customUi !== false && Boolean((ctx.pack?.uiEntry && ctx.pack.uiFiles?.size) || (ctx.packageUi && ctx.packageUi.files.size > 0 && ctx.packageUi.files.has(ctx.packageUi.entry)));
      const widgets=widgetsFor(ctx.sim.state,ctx.homeId??ctx.localId);
      const actions=actionsFor(ctx.sim.state);
      // When a custom game ships its own Surface UI (`ui/`), don't float the top-right "Game actions" box over it.
      const shownActions=customSurfaceOn?[]:actions;
      if(!widgets.length&&!shownActions.length){waiting=null;view?.dispose();view=null;return;}
      view??=new ScriptWidgets(parent,send,bind,focus);
      // An unlisted action has no row to rebind it: a binding a player once made of it (in the panel it had) goes.
      let currentBinds=binds();
      if(ctx.profile&&currentBinds.length&&actions.some(a=>a.listed===false)){
        const unlisted=new Set(actions.filter(a=>a.listed===false).map(a=>`say ${a.command}`));
        const stale=currentBinds.filter(b=>unlisted.has(b.line));
        if(stale.length){let text=String(ctx.profile.get(BINDS_ID));for(const b of stale)text=withoutBind(text,b.token);ctx.profile.set(BINDS_ID,text);currentBinds=binds();}
      }
      const bound=new Map<string,string>();for(const b of currentBinds)if(b.line.startsWith("say !"))bound.set(b.line.slice(4),b.token);
      view.render(widgets,shownActions,bound);
    },
    clearRound(){waiting=null;view?.dispose();view=null;focus(false);},
  };
}
