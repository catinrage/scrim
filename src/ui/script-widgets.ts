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
interface BarRow { label:HTMLElement; meter:HTMLProgressElement; text:string; max:number; value:number; }
interface Entry {
  node:HTMLElement; title:HTMLElement; text:HTMLElement; bars:HTMLElement; buttons:HTMLElement;
  textNodes:HTMLElement[]; barRows:BarRow[]; buttonNodes:HTMLButtonElement[];
  barLabels:string[]; buttonCommands:string[];
  lastTitle:string; lastAnchor:string; lastHidden:boolean; lastInert:boolean;
}
function sameShape(e:Entry,w:Widget):boolean{
  const textLen=w.text?.length??0,bars=w.bars??[],buttons=w.buttons??[];
  if(e.textNodes.length!==textLen||e.barLabels.length!==bars.length||e.buttonCommands.length!==buttons.length)return false;
  for(let i=0;i<bars.length;i++)if(e.barLabels[i]!==bars[i]!.label)return false;
  for(let i=0;i<buttons.length;i++)if(e.buttonCommands[i]!==buttons[i]!.command)return false;
  return true;
}
export class ScriptWidgets {
  readonly root=el("section","script-widgets kit");
  private readonly dismissed=new Map<string,number>();
  private readonly entries=new Map<string,Entry>();
  private readonly bindingSection=el("section","sw-panel sw-bindings");
  private readonly bindingRows=new Map<string,{node:HTMLElement;label:HTMLElement;button:HTMLButtonElement;labelText:string;keyText:string;aria:string}>();
  private views:WidgetView[]=[];
  private actions:ScriptActionView[]=[];
  private bindings:ReadonlyMap<string,string>=new Map();
  private modalKey:string|null=null;
  private restoreFocus:HTMLElement|null=null;
  private modalClass=false;
  private bindHidden=false;
  private bindInert=false;
  get hasModal():boolean{return this.modalKey!==null;}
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
    return {node,title,text,bars,buttons,textNodes:[],barRows:[],buttonNodes:[],barLabels:[],buttonCommands:[],lastTitle:"",lastAnchor:"",lastHidden:false,lastInert:false};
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
    const hideBind=!actions.length,inertBind=!!modal;
    if(hideBind!==this.bindHidden){this.bindHidden=hideBind;this.bindingSection.hidden=hideBind;}
    if(inertBind!==this.bindInert){this.bindInert=inertBind;this.bindingSection.inert=inertBind;}
    let focusChanged=modalKey!==oldModal;
    for(const [command,row] of this.bindingRows)if(!actions.some(a=>a.command===command)){row.node.remove();this.bindingRows.delete(command);focusChanged=true;}
    for(const action of actions){
      let row=this.bindingRows.get(action.command);
      if(!row){const node=el("div","sw-binding"),label=el("span",""),button=el("button","sw-key");button.type="button";button.onclick=()=>this.bind(this.actions.find(a=>a.command===action.command)??action);node.append(label,button);this.bindingSection.append(node);row={node,label,button,labelText:"",keyText:"",aria:""};this.bindingRows.set(action.command,row);focusChanged=true;}
      if(row.labelText!==action.label){row.labelText=action.label;row.label.textContent=action.label;}
      const keyText=tokenLabel(bindings.get(action.command)??action.key)||"Unbound";
      if(row.keyText!==keyText){row.keyText=keyText;row.button.textContent=keyText;}
      const aria=`Bind ${action.label}`;
      if(row.aria!==aria){row.aria=aria;row.button.setAttribute("aria-label",aria);}
    }
    for(const [key,entry] of this.entries)if(!shown.some(v=>v.key===key)){entry.node.remove();this.entries.delete(key);focusChanged=true;}
    for(const view of shown){
      const w=view.widget;let entry=this.entries.get(view.key);
      if(entry&&!entry.node.classList.contains(`sw-${w.kind}`)){entry.node.remove();this.entries.delete(view.key);entry=undefined;focusChanged=true;}
      if(!entry){entry=this.create(view);this.entries.set(view.key,entry);this.root.append(entry.node);focusChanged=true;}
      const hidden=w.kind==="dialog"&&view!==modal,inert=!!modal&&view!==modal,anchor=w.anchor??"right";
      if(entry.lastHidden!==hidden){entry.lastHidden=hidden;entry.node.hidden=hidden;}
      if(entry.lastInert!==inert){entry.lastInert=inert;entry.node.inert=inert;}
      if(entry.lastTitle!==w.title){entry.lastTitle=w.title;entry.node.setAttribute("aria-label",w.title);entry.title.textContent=w.title;}
      if(entry.lastAnchor!==anchor){entry.lastAnchor=anchor;entry.node.dataset.anchor=anchor;focusChanged=true;}
      if(!sameShape(entry,w)){
        const texts=w.text??[],bars=w.bars??[],buttons=w.buttons??[];
        entry.textNodes=texts.map(()=>el("p","sw-text"));
        entry.text.replaceChildren(...entry.textNodes);
        entry.barLabels=bars.map(b=>b.label);
        entry.barRows=[];
        const barEls=bars.map(()=>{const row=el("label","sw-bar"),label=el("span",""),meter=el("progress","");row.append(label,meter);entry!.barRows.push({label,meter,text:"",max:Number.NaN,value:Number.NaN});return row;});
        entry.bars.replaceChildren(...barEls);
        entry.buttonCommands=buttons.map(b=>b.command);
        entry.buttonNodes=buttons.map(item=>{const b=el("button","sw-action");b.type="button";b.onclick=()=>{if(widgetCommand(item.command))this.send(item.command);};return b;});
        entry.buttons.replaceChildren(...entry.buttonNodes);
      }
      const texts=w.text??[];
      for(let i=0;i<texts.length;i++){const n=entry.textNodes[i]!,line=texts[i]!;if(n.textContent!==line)n.textContent=line;}
      const bars=w.bars??[];
      for(let i=0;i<bars.length;i++){
        const bar=bars[i]!,row=entry.barRows[i]!,text=`${bar.label} ${bar.value} / ${bar.max}`;
        if(row.text!==text){row.text=text;row.label.textContent=text;}
        if(row.max!==bar.max){row.max=bar.max;row.meter.max=bar.max;}
        if(row.value!==bar.value){row.value=bar.value;row.meter.value=bar.value;}
      }
      const buttons=w.buttons??[];
      for(let i=0;i<buttons.length;i++){
        const item=buttons[i]!,button=entry.buttonNodes[i]!,dis=item.disabled===true;
        if(button.textContent!==item.label)button.textContent=item.label;
        if(button.disabled!==dis)button.disabled=dis;
      }
    }
    const modalOn=!!modal;
    if(modalOn!==this.modalClass){this.modalClass=modalOn;this.root.classList.toggle("sw-modal-open",modalOn);}
    if(modalKey&&oldModal!==modalKey)this.entries.get(modal!.key)?.node.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    else if(oldModal&&!modalKey){if(this.restoreFocus?.isConnected)this.restoreFocus.focus();this.restoreFocus=null;}
    if(focusChanged)this.syncFocus();
  }
  status(message:string):void{let status=this.root.querySelector<HTMLElement>('.sw-status');if(!status){status=el("p","sw-status");status.setAttribute("role","status");this.root.append(status);}status.textContent=message;}
  dispose():void{this.modalKey=null;this.focus(false);this.root.remove();}
}
