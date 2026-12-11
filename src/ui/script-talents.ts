/** A scrollable dependency graph, reusable by any scripted game. Data never supplies HTML or drawing code. */
import type {ScreenTalent,ScreenTree} from "../script/guest/screen";
import {el,safeCssColor} from "./dom";
const NS="http://www.w3.org/2000/svg",WIDTH=300,STEP=94,TOP=72;
export class ScriptTalents {
 readonly root=el("div","sg-talents");
 private readonly nav=el("nav","sg-branches");
 private readonly scroll=el("div","sg-tree-scroll");
 private readonly canvas=el("div","sg-tree-canvas");
 private readonly stats=el("div","sg-build-stats");
 private model:ScreenTree|null=null;
 private selected="";
 private buttons:HTMLButtonElement[]=[];
 constructor(private readonly selectNode:(node:ScreenTalent)=>void,private readonly train:()=>void){
  this.scroll.setAttribute("aria-label","Talent graph. Scroll horizontally and vertically to explore all branches.");this.scroll.tabIndex=0;
  this.scroll.append(this.canvas);this.root.append(this.nav,this.scroll,this.stats);
  let drag:{x:number;y:number;left:number;top:number}|null=null;
  this.scroll.onpointerdown=e=>{if(e.button!==0||(e.target instanceof Element&&e.target.closest("button")))return;drag={x:e.clientX,y:e.clientY,left:this.scroll.scrollLeft,top:this.scroll.scrollTop};this.scroll.setPointerCapture(e.pointerId);this.scroll.classList.add("sg-dragging");};
  this.scroll.onpointermove=e=>{if(drag){this.scroll.scrollLeft=drag.left+drag.x-e.clientX;this.scroll.scrollTop=drag.top+drag.y-e.clientY;}};
  this.scroll.onpointerup=this.scroll.onpointercancel=()=>{drag=null;this.scroll.classList.remove("sg-dragging");};
 }
 private position(n:ScreenTalent):{x:number;y:number}{return {x:(this.model?.branches.findIndex(b=>b.id===n.branch)??0)*WIDTH+12+n.lane*74,y:TOP+n.tier*STEP};}
 render(model:ScreenTree):void{
  this.model=model;const nodes=model.nodes;
  const focus=this.root.contains(document.activeElement)?(document.activeElement as HTMLElement)?.dataset.id:undefined;
  if(!nodes.some(n=>n.id===this.selected))this.selected=nodes[0]?.id??"";
  this.nav.replaceChildren(...model.branches.map(b=>{
   const button=el("button","",b.name);const c=safeCssColor(b.color);if(c)button.style.setProperty("--branch",c);
   button.onclick=()=>{const node=nodes.find(n=>n.branch===b.id);if(node)this.jump(node.id);};return button;
  }));
  this.canvas.style.width=`${model.branches.length*WIDTH}px`;this.canvas.style.height=`${TOP+(Math.max(0,...nodes.map(n=>n.tier))+1)*STEP+40}px`;
  const lines=document.createElementNS(NS,"svg");lines.setAttribute("class","sg-tree-lines");lines.setAttribute("aria-hidden","true");
  for(const node of nodes)for(const parent of node.requires){
   const from=nodes.find(n=>n.id===parent);if(!from)continue;
   const a=this.position(from),b=this.position(node),path=document.createElementNS(NS,"path");
   const x0=a.x+64,y0=a.y+72,x1=b.x+64,y1=b.y;
   path.setAttribute("d",`M${x0} ${y0} C${x0} ${(y0+y1)/2},${x1} ${(y0+y1)/2},${x1} ${y1}`);
   path.setAttribute("class",`${from.rank?"sg-edge-earned":"sg-edge-locked"}${node.tier===6?" sg-edge-hybrid":""}`);lines.append(path);
  }
  const headings=model.branches.map((b,i)=>{
   const header=el("div","sg-branch-title");header.style.left=`${i*WIDTH+12}px`;const c=safeCssColor(b.color);if(c)header.style.setProperty("--branch",c);
   const spent=nodes.filter(n=>n.branch===b.id).reduce((n,t)=>n+t.rank,0);header.append(el("strong","",b.name),el("span","",`${spent} ranks · ${b.detail}`));return header;
  });
  this.buttons=nodes.map(node=>{
   const button=el("button","sg-tree-node");button.dataset.id=node.id;const pos=this.position(node);
   button.style.left=`${pos.x}px`;button.style.top=`${pos.y}px`;const bc=safeCssColor(model.branches.find(b=>b.id===node.branch)?.color);if(bc)button.style.setProperty("--branch",bc);
   button.classList.toggle("sg-trained",node.rank>0);button.classList.toggle("sg-available",!node.locked);button.classList.toggle("sg-hybrid",node.tier===6);
   const rank=el("span","sg-rank",`${node.rank}/${node.max}`),name=el("strong","",node.name),cost=el("span","sg-node-cost",node.rank===node.max?"Complete":`${node.price} ${model.currency??"insight"}`);
   button.append(rank,name,cost);button.setAttribute("aria-label",`${node.name}, rank ${node.rank} of ${node.max}. ${node.locked||`${node.price} ${model.currency??"insight"} to train`}`);
   button.onclick=()=>this.select(node.id);button.onfocus=()=>this.select(node.id);button.onkeydown=e=>{if(e.code==="Enter"){e.preventDefault();this.train();}};return button;
  });
  this.canvas.replaceChildren(lines,...headings,...this.buttons);
  this.stats.replaceChildren(...model.stats.map(s=>{const stat=el("span");stat.append(el("strong","",s.value),document.createTextNode(` ${s.label}`));return stat;}));
  this.select(this.selected);
  if(focus)this.buttons.find(b=>b.dataset.id===focus)?.focus({preventScroll:true});
 }
 select(id:string):void{
  const node=this.model?.nodes.find(n=>n.id===id);if(!node)return;this.selected=id;
  for(const b of this.buttons){const selected=b.dataset.id===id;b.classList.toggle("sg-selected",selected);b.setAttribute("aria-pressed",String(selected));}
  this.selectNode(node);
 }
 jump(id:string):void{
  this.select(id);const button=this.buttons.find(b=>b.dataset.id===id);
  if(button){this.scroll.scrollLeft=Math.max(0,button.offsetLeft-this.scroll.clientWidth/2+64);this.scroll.scrollTop=Math.max(0,button.offsetTop-this.scroll.clientHeight/2+30);button.focus({preventScroll:true});}
 }
 move(step:number):void{
  if(!this.buttons.length)return;const i=this.buttons.findIndex(b=>b.dataset.id===this.selected),button=this.buttons[(i+step+this.buttons.length)%this.buttons.length];
  if(button)this.jump(button.dataset.id!);
 }
 get current():ScreenTalent|undefined{return this.model?.nodes.find(n=>n.id===this.selected);}
}
