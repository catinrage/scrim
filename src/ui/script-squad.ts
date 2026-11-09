/** A live squad roster, tactical map and inventory handovers. All buttons send authenticated script commands. */
import type {ScreenSquad,ScreenSquadItem} from '../script/guest/screen';
import type {GameMap} from '../sim/game-map';
import {drawPlan} from './radar-map';
import {el} from './dom';
const orderName=(s:string)=>({follow:'Following',regroup:'Regrouping',hold:'Holding',defend:'Defending'}[s]??s);
const ammo=(i:ScreenSquadItem)=>i.mag||i.reserve?`${Math.ceil(i.mag)} / ${Math.ceil(i.reserve)}`:i.count>1?`×${i.count}`:'';
export class ScriptSquad{
 readonly root=el('section','sg-squad');
 private readonly roster=el('nav','sg-squad-roster');private readonly stats=el('p','sg-squad-stats');
 private readonly hire=el('button','sg-squad-hire');private readonly refusal=el('p','sg-squad-refusal');
 private readonly mapCanvas=el('canvas','sg-squad-map');private readonly mapHint=el('p','sg-squad-map-hint');
 private readonly details=el('section','sg-squad-details');private readonly title=el('h3');
 private readonly orders=el('div','sg-squad-orders');private readonly equipment=el('div','sg-squad-equipment');
 private model:ScreenSquad|null=null;private selected='all';private placing=false;private point={x:0,y:0};private plan:HTMLCanvasElement|null=null;
 private rosterKey='';private equipmentKey='';
 constructor(private readonly send:(command:string)=>void,private readonly map?:GameMap){
  const index=el('div','sg-squad-index');this.roster.setAttribute('aria-label','Your squad');
  index.append(this.stats,this.hire,this.refusal,this.roster);
  const stage=el('section','sg-squad-map-stage');stage.append(this.mapCanvas,this.mapHint);
  this.details.append(this.title,this.orders,this.equipment);this.root.append(index,stage,this.details);
  this.orders.append(...(['follow','regroup','hold','defend'] as const).map(op=>{
   const b=el('button','',{follow:'Follow me',regroup:'Call close',hold:'Hold position',defend:'Defend area'}[op]);
   b.onclick=()=>{if(op==='defend'){
    const u=this.model?.units.find(u=>String(u.id)===this.selected);this.placing=true;this.point={x:u?.x??this.model?.x??0,y:u?.y??this.model?.y??0};this.mapCanvas.focus();this.draw();
   }else this.issue(`${op} ${this.selected}`);};return b;
  }));
  this.hire.onclick=()=>this.issue('hire');this.mapCanvas.tabIndex=0;
  this.mapCanvas.setAttribute('aria-label','Tactical map. Arrow keys move the defence marker; Enter issues the armed defence order.');
  this.mapCanvas.onclick=e=>{
   if(!this.map)return;const r=this.mapCanvas.getBoundingClientRect(),scale=Math.min(r.width/this.map.w,r.height/this.map.h),ox=(r.width-this.map.w*scale)/2,oy=(r.height-this.map.h*scale)/2;
   const x=(e.clientX-r.left-ox)/scale,y=(e.clientY-r.top-oy)/scale;if(x<0||y<0||x>=this.map.w||y>=this.map.h)return;
   this.point={x:Math.floor(x)+.5,y:Math.floor(y)+.5};if(this.placing)this.defend();this.draw();
  };
  this.mapCanvas.onkeydown=e=>{
   const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.code];
   if(delta&&this.map){e.preventDefault();e.stopPropagation();this.point={x:Math.max(.5,Math.min(this.map.w-.5,this.point.x+delta[0]!)),y:Math.max(.5,Math.min(this.map.h-.5,this.point.y+delta[1]!))};this.draw();}
   if(e.code==='Enter'&&this.placing){e.preventDefault();e.stopPropagation();this.defend();}
  };
 }
 render(model:ScreenSquad):void{
  this.model=model;if(this.selected!=='all'&&!model.units.some(u=>String(u.id)===this.selected))this.selected='all';
  this.stats.textContent=`${model.used} / ${model.limit} living · ${model.losses} lost this run`;
  this.hire.textContent=`Hire Operative · ${model.cost.toLocaleString('en-US')}`;this.hire.disabled=!!model.hireLocked;
  this.refusal.textContent=model.hireLocked||'Death is permanent for this run.';
  const rosterKey=model.units.map(u=>u.id).join(',');if(this.rosterKey!==rosterKey||!this.roster.children.length){this.rosterKey=rosterKey;
   const all=el('button','sg-squad-row','All my Operatives');all.dataset.unit='all';all.onclick=()=>this.select('all');
   this.roster.replaceChildren(all,...model.units.map(u=>{
   const b=el('button','sg-squad-row');b.dataset.unit=String(u.id);
   b.append(el('strong','',u.name),el('span','',`${Math.ceil(u.hp)} / ${u.hpMax} HP · ${orderName(u.order)}`),el('small','',u.owned?'Your Operative':`Commander: ${u.commander}`));
   b.onclick=()=>this.select(String(u.id));return b;
   }));}
  for(const u of model.units){const row=this.roster.querySelector(`[data-unit="${u.id}"] span`);if(row)row.textContent=`${Math.ceil(u.hp)} / ${u.hpMax} HP · ${orderName(u.order)}`;}
  this.select(this.selected,false);
 }
 private select(id:string,reset=true):void{
  this.selected=id;const model=this.model;if(!model)return;
  const u=model.units.find(u=>String(u.id)===id),mine=!model.commandLocked&&(u?.owned??model.units.some(u=>u.owned));
  if(reset){this.placing=false;this.point={x:u?.x??model.x,y:u?.y??model.y};}
  for(const b of this.roster.querySelectorAll('button')){const selected=b.dataset.unit===id;b.classList.toggle('sg-selected',selected);b.setAttribute('aria-pressed',String(selected));}
  this.title.textContent=u?.name??'All my Operatives';
  for(const b of this.orders.querySelectorAll('button'))b.disabled=!mine;
  const distance=u?Math.hypot(u.x-model.x,u.y-model.y):0,canTransfer=!model.commandLocked&&!!u?.owned&&distance<=3;
  const equipmentKey=JSON.stringify([u?.id,u?.owned,model.commandLocked,distance<=3,u?.items.map(i=>i.uid),model.inventory.map(i=>i.uid)]);
  if(equipmentKey!==this.equipmentKey){this.equipmentKey=equipmentKey;this.equipment.replaceChildren();
  if(!u){this.equipment.append(el('p','','Select one Operative to inspect or exchange equipment.'));}
  else{
   this.equipment.append(el('p','sg-squad-range',!u.owned?`Only ${u.commander} can issue its orders.`:distance>3?`${distance.toFixed(1)} m away · Call close to exchange gear.`:'Within handover range · weapons swap when a slot is occupied.'),el('h4','','Operative equipment'));
   this.equipment.append(...u.items.map(i=>this.item(i,'take',canTransfer)));
   this.equipment.append(el('h4','','Give from your inventory'),...model.inventory.map(i=>this.item(i,'give',canTransfer)));
  }
  }
  if(u){
   const range=this.equipment.querySelector('.sg-squad-range');if(range)range.textContent=model.commandLocked||(!u.owned?`Only ${u.commander} can issue its orders.`:distance>3?`${distance.toFixed(1)} m away · Call close to exchange gear.`:'Within handover range · weapons swap when a slot is occupied.');
   for(const b of this.equipment.querySelectorAll<HTMLButtonElement>('button[data-item]')){const list=b.dataset.action==='give'?model.inventory:u.items,i=list.find(i=>i.uid===Number(b.dataset.item));if(i)b.querySelector('small')!.textContent=ammo(i);}
  }
  this.draw();
 }
 private item(i:ScreenSquadItem,action:'give'|'take',enabled:boolean):HTMLElement{
  const b=el('button','sg-squad-item');b.disabled=!enabled;b.append(el('span','',`${action==='give'?'Give':'Take'} ${i.name}`),el('small','',ammo(i)));
  b.dataset.item=String(i.uid);b.dataset.action=action;
  b.onclick=()=>this.issue(`${action} ${this.selected} ${i.uid}`);return b;
 }
 private issue(words:string):void{if(this.model)this.send(`${this.model.command} ${words}`);}
 private defend():void{this.issue(`defend ${this.selected} ${this.point.x.toFixed(1)} ${this.point.y.toFixed(1)}`);this.placing=false;this.draw();}
 show(active:boolean):void{this.root.hidden=!active;if(active&&this.map){this.plan=drawPlan(this.map,6);this.draw();}}
 private draw():void{
  this.mapHint.textContent=this.placing?'Select open ground, or move the marker with arrow keys and press Enter.':'Select an Operative, then issue an order. Gold marks your selected unit; teal marks allies.';
  if(this.root.hidden||!this.map)return;this.plan??=drawPlan(this.map,6);const c=this.mapCanvas,g=c.getContext('2d');if(!g||!this.plan)return;
  if(c.width!==this.plan.width)c.width=this.plan.width;if(c.height!==this.plan.height)c.height=this.plan.height;
  g.fillStyle='#101619';g.fillRect(0,0,c.width,c.height);g.drawImage(this.plan,0,0);const scale=6,r=c.getBoundingClientRect(),fit=Math.max(.1,Math.min(r.width/c.width,r.height/c.height));g.font=`${12/fit}px Jost, sans-serif`;
  for(const u of this.model?.units??[]){
   if(u.order==='defend'){g.strokeStyle='#80c7bc';g.lineWidth=1;g.beginPath();g.arc(u.targetX*scale,u.targetY*scale,8*scale,0,Math.PI*2);g.stroke();}
   const selected=String(u.id)===this.selected||this.selected==='all'&&u.owned;
   g.fillStyle=selected?'#e3ba68':'#80c7bc';g.beginPath();g.arc(u.x*scale,u.y*scale,(selected?4:3)/fit,0,Math.PI*2);g.fill();
   if(String(u.id)===this.selected)g.fillText(u.name,Math.min(c.width-g.measureText(u.name).width-4,u.x*scale+8/fit),Math.max(15/fit,u.y*scale-9/fit));
  }
  if(this.model){g.fillStyle='#f0e7d2';g.beginPath();g.arc(this.model.x*scale,this.model.y*scale,3/fit,0,Math.PI*2);g.fill();g.fillText('You',this.model.x*scale+7/fit,this.model.y*scale+15/fit);}
  if(this.placing){const x=this.point.x*scale,y=this.point.y*scale;g.strokeStyle='#e3ba68';g.lineWidth=2;g.beginPath();g.arc(x,y,8*scale,0,Math.PI*2);g.moveTo(x-8,y);g.lineTo(x+8,y);g.moveTo(x,y-8);g.lineTo(x,y+8);g.stroke();}
 }
 move(step:number):void{const ids=['all',...(this.model?.units??[]).map(u=>String(u.id))],index=ids.indexOf(this.selected);this.select(ids[(index+step+ids.length)%ids.length]!);const row=this.roster.querySelector<HTMLButtonElement>(`[data-unit="${this.selected}"]`);row?.focus({preventScroll:true});row?.scrollIntoView({block:'nearest'});}
}
