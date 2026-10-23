/** General script panels, menus, confirmations and custom-action bindings in the existing kit. */
import { el } from "./dom";
import { readWidgets, widgetCommand, type Widget } from "../script/widget-protocol";
import type { KnownState } from "../sim/known";
import { tokenLabel } from "../core/bindings";
/** A script's action: its label, key and command; `claim`: its key is taken from the game's own controls. */
export interface ScriptActionView { readonly label:string;readonly key:string;readonly command:string;readonly claim?:boolean;readonly listed?:false; }
export interface WidgetView { readonly key:string;readonly script:string;readonly widget:Widget; }
export function widgetsFor(state:Pick<KnownState,"scripts">,who:number):WidgetView[]{
  return Object.entries(state.scripts?.bags??{}).flatMap(([script,bag])=>readWidgets(bag.soldiers[String(who)]?.$widgets).map(widget=>({key:`${script}:${widget.id}`,script,widget})));
}
export function actionsFor(state:Pick<KnownState,"scripts">):ScriptActionView[]{
  const out:ScriptActionView[]=[];
  for(const bag of Object.values(state.scripts?.bags??{})){
    const raw=bag.data.$actions;
    if(!Array.isArray(raw)||raw.length>16)continue;
    for(const a of raw){if(!a||typeof a!=="object"||Array.isArray(a))continue;
      if(typeof a.label==="string"&&a.label.length<=80&&typeof a.key==="string"&&a.key.length<32&&widgetCommand(a.command))out.push({label:a.label,key:a.key,command:a.command,...(a.claim===true?{claim:true}:{}),...(a.listed===false?{listed:false as const}:{})});
    }
  }
  return out.slice(0,64);
}
interface Entry { node:HTMLElement; title:HTMLElement; text:HTMLElement; bars:HTMLElement; buttons:HTMLElement; shape:string; }
export class ScriptWidgets {
  readonly root=el("section","script-widgets kit");
  private readonly dismissed=new Map<string,number>();
  private readonly entries=new Map<string,Entry>();
  private readonly bindingSection=el("section","sw-panel sw-bindings");
  private readonly bindingRows=new Map<string,{node:HTMLElement;label:HTMLElement;button:HTMLButtonElement}>();
  private views:WidgetView[]=[];
  private actions:ScriptActionView[]=[];
  private bindings:ReadonlyMap<string,string>=new Map();
  private modalKey:string|null=null;
  private restoreFocus:HTMLElement|null=null;
  constructor(parent:HTMLElement,private readonly send:(command:string)=>void,private readonly bind:(action:ScriptActionView)=>void,private readonly focus:(held:boolean)=>void){
    this.bindingSection.append(el("h2","sw-title","Game actions"),el("p","sw-text","Scroll for more game controls."));
    this.root.append(this.bindingSection);parent.append(this.root);
    this.root.addEventListener("pointerover",()=>this.syncFocus());
    this.root.addEventListener("pointerout",()=>queueMicrotask(()=>this.syncFocus()));
    this.root.addEventListener("focusin",()=>this.syncFocus());
    this.root.addEventListener("focusout",()=>queueMicrotask(()=>this.syncFocus()));
  }
  private syncFocus():void{
    this.focus(this.modalKey!==null||this.root.contains(document.activeElement)||!!this.root.querySelector('.sw-panel:not([data-anchor="top"]):hover'));
  }
  private close(key:string,serial:number):void{
    this.dismissed.set(key,serial);this.render(this.views,this.actions,this.bindings);
  }
  private create(view:WidgetView):Entry{
    const node=el("section",`sw-panel sw-${view.widget.kind}`),head=el("header","sw-head"),title=el("h2","sw-title"),text=el("div",""),bars=el("div",""),buttons=el("div","sw-buttons");
    head.append(title);
    if(view.widget.kind!=="panel"){
      const close=el("button","sw-close","Close");close.type="button";
      close.onclick=()=>{const current=this.views.find(v=>v.key===view.key);if(current)this.close(view.key,current.widget.serial);};head.append(close);
    }
    node.append(head,text,bars,buttons);
    if(view.widget.kind==="dialog"){
      node.setAttribute("role","dialog");node.setAttribute("aria-modal","true");
      node.onkeydown=e=>{
        if(e.code==="Escape"){e.stopPropagation();const current=this.views.find(v=>v.key===view.key);if(current)this.close(view.key,current.widget.serial);}
        if(e.code==="Tab"){
          const targets=[...node.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')],at=targets.indexOf(document.activeElement as HTMLButtonElement),next=(at+(e.shiftKey?-1:1)+targets.length)%targets.length;
          e.preventDefault();targets[next]?.focus();
        }
      };
    }
    return {node,title,text,bars,buttons,shape:""};
  }
  render(views:WidgetView[],all:ScriptActionView[],bindings:ReadonlyMap<string,string>):void{
    // An action its game shows itself (`listed: false`: an ability bar) has no row here.
    const actions=all.filter(a=>a.listed!==false);
    this.views=views;this.actions=actions;this.bindings=bindings;
    for(const key of this.dismissed.keys())if(!views.some(v=>v.key===key))this.dismissed.delete(key);
    const shown=views.filter(v=>this.dismissed.get(v.key)!==v.widget.serial);
    const modal=shown.filter(v=>v.widget.kind==="dialog").at(-1);
    const modalKey=modal?`${modal.key}:${modal.widget.serial}`:null,oldModal=this.modalKey;
    if(!oldModal&&modalKey)this.restoreFocus=document.activeElement instanceof HTMLElement?document.activeElement:null;
    this.modalKey=modalKey;
    this.bindingSection.hidden=!actions.length;this.bindingSection.inert=!!modal;
    for(const [command,row] of this.bindingRows)if(!actions.some(a=>a.command===command)){row.node.remove();this.bindingRows.delete(command);}
    for(const action of actions){
      let row=this.bindingRows.get(action.command);
      if(!row){const node=el("div","sw-binding"),label=el("span",""),button=el("button","sw-key");button.type="button";button.onclick=()=>this.bind(this.actions.find(a=>a.command===action.command)??action);node.append(label,button);this.bindingSection.append(node);row={node,label,button};this.bindingRows.set(action.command,row);}
      row.label.textContent=action.label;row.button.textContent=tokenLabel(bindings.get(action.command)??action.key)||"Unbound";row.button.setAttribute("aria-label",`Bind ${action.label}`);
    }
    for(const [key,entry] of this.entries)if(!shown.some(v=>v.key===key)){entry.node.remove();this.entries.delete(key);}
    for(const view of shown){
      const w=view.widget;let entry=this.entries.get(view.key);
      if(entry&&!entry.node.classList.contains(`sw-${w.kind}`)){entry.node.remove();this.entries.delete(view.key);entry=undefined;}
      if(!entry){entry=this.create(view);this.entries.set(view.key,entry);this.root.append(entry.node);}
      entry.node.hidden=w.kind==="dialog"&&view!==modal;entry.node.inert=!!modal&&view!==modal;
      entry.node.setAttribute("aria-label",w.title);entry.title.textContent=w.title;
      entry.node.dataset.anchor=w.anchor??"right";
      const shape=JSON.stringify([(w.text??[]).length,(w.bars??[]).map(b=>b.label),(w.buttons??[]).map(b=>b.command)]);
      if(shape!==entry.shape){
        entry.shape=shape;entry.text.replaceChildren(...(w.text??[]).map(()=>el("p","sw-text")));
        entry.bars.replaceChildren(...(w.bars??[]).map(()=>{const row=el("label","sw-bar");row.append(el("span",""),el("progress",""));return row;}));
        entry.buttons.replaceChildren(...(w.buttons??[]).map(item=>{const b=el("button","sw-action");b.type="button";b.onclick=()=>{if(widgetCommand(item.command))this.send(item.command);};return b;}));
      }
      (w.text??[]).forEach((line,i)=>{entry!.text.children[i]!.textContent=line;});
      (w.bars??[]).forEach((bar,i)=>{const row=entry!.bars.children[i]!;row.firstElementChild!.textContent=`${bar.label} ${bar.value} / ${bar.max}`;const meter=row.lastElementChild as HTMLProgressElement;meter.max=bar.max;meter.value=bar.value;});
      (w.buttons??[]).forEach((item,i)=>{const button=entry!.buttons.children[i] as HTMLButtonElement;button.textContent=item.label;button.disabled=item.disabled===true;});
    }
    this.root.classList.toggle("sw-modal-open",!!modal);
    if(modalKey&&oldModal!==modalKey)this.entries.get(modal!.key)?.node.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    else if(oldModal&&!modalKey){if(this.restoreFocus?.isConnected)this.restoreFocus.focus();this.restoreFocus=null;}
    this.syncFocus();
  }
  status(message:string):void{let status=this.root.querySelector<HTMLElement>('.sw-status');if(!status){status=el("p","sw-status");status.setAttribute("role","status");this.root.append(status);}status.textContent=message;}
  dispose():void{this.focus(false);this.root.remove();}
}
