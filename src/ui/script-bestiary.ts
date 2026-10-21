/** Roster, actual model turntable and field notes; no purchase action lives on this page. */
import type {GameScreen,ScreenCreature} from "../script/guest/screen";
import {ActorPreview} from "./actor-preview";
import {el} from "./dom";
export class ScriptBestiary{
 readonly root=el("section","sg-bestiary");
 private readonly roster=el("nav","sg-creature-roster");
 private readonly progress=el("p","sg-guide-progress");
 private readonly stage=el("div","sg-creature-stage");
 private readonly notes=el("article","sg-creature-notes");
 private readonly unknown=el("div","sg-unknown-model","?");
 private readonly preview=new ActorPreview();
 private entries:readonly ScreenCreature[]=[];private selected="";private signature="";private active=false;
 constructor(){
  const index=el("div","sg-creature-index");index.append(this.progress,this.roster);
  this.roster.setAttribute("aria-label","Infected field guide");this.stage.append(this.preview.root,this.unknown);
  this.unknown.setAttribute("aria-hidden","true");this.root.append(index,this.stage,this.notes);
 }
 render(model:NonNullable<GameScreen["bestiary"]>):void{
  const signature=JSON.stringify(model);if(signature===this.signature)return;this.signature=signature;
  this.entries=model.entries;
  if(!this.entries.some(e=>e.id===this.selected))this.selected=(this.entries.find(e=>e.unlocked)??this.entries[0])?.id??"";
  this.progress.textContent=`${this.entries.filter(e=>e.unlocked).length} / ${this.entries.length} discovered · Wave ${model.cleared} cleared`;
  this.roster.replaceChildren(...this.entries.map(e=>{
   const b=el("button","sg-creature-row");b.dataset.creature=e.id;
   b.append(el("strong","",e.unlocked?e.name:"?"),el("span","",e.unlocked?`Encountered · Wave ${e.firstWave}`:"Undiscovered"));
   b.onclick=()=>this.select(e.id);b.onfocus=()=>this.select(e.id);return b;
  }));this.select(this.selected);
 }
 private select(id:string):void{
  this.selected=id;const entry=this.entries.find(e=>e.id===id);
  for(const b of this.roster.querySelectorAll("button")){const selected=b.dataset.creature===id;b.classList.toggle("sg-selected",selected);b.setAttribute("aria-pressed",String(selected));}
  this.notes.replaceChildren();this.unknown.hidden=!!entry?.unlocked;
  if(!entry?.unlocked){
   this.preview.show(false);this.notes.append(el("h3","","Unknown infected"),el("p","sg-creature-description","Clear more waves to document this creature. Its appearance, traits and counterplay remain unknown."));return;
  }
  this.preview.set(entry.actor,entry.kit);this.preview.show(this.active);
  const stats=el("dl","sg-creature-stats");for(const s of entry.stats)stats.append(el("dt","",s.label),el("dd","",s.value));
  this.notes.append(el("h3","",entry.name),el("p","sg-creature-description",entry.description),stats);
  this.notes.append(el("p","sg-creature-traits",entry.traits.join(" · ")));
  for(const [title,lines]of [["Weaknesses & counterplay",entry.weaknesses],["Strengths",entry.strengths]]as const){
   const list=el("ul");list.append(...lines.map(line=>el("li","",line)));this.notes.append(el("h4","",title),list);
  }
 }
 show(active:boolean):void{this.active=active;this.root.hidden=!active;this.preview.show(active&&!!this.entries.find(e=>e.id===this.selected)?.unlocked);}
 move(step:number):void{
  const index=this.entries.findIndex(e=>e.id===this.selected),next=this.entries[(index+step+this.entries.length)%this.entries.length];
  if(!next)return;this.select(next.id);const button=this.roster.querySelector<HTMLButtonElement>(`button[data-creature="${next.id}"]`);button?.focus({preventScroll:true});button?.scrollIntoView({block:"nearest"});
 }
 dispose():void{this.preview.dispose();this.root.remove();}
}
