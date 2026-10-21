/** A turntable of the real procedural actor: shared body rig, palette, weapon atlas and WebGL renderer. */
import {Renderer} from "../render/renderer";
import type {EntityDraw,FrameView} from "../render/frame";
import {FLOOR} from "../sim/map-types";
import {ACTORS,ITEMS} from "../sim/content";
import {createDrawLists} from "../client/frame-builder";
import {createPost} from "../client/post";
import {skyAt} from "../client/sky";
import {SoldierRig} from "../client/rig/rig";
import {bodyBuffers,drawSoldier,NO_PAINT} from "../client/rig/draw";
import {actorRow} from "../client/looks/team-looks";
import {actorLookOf} from "../client/looks/actor-looks";
import {toBody} from "../client/rig/space";
import {el} from "./dom";

const empty={count:0,data:new Float32Array(0)};
const SIZE=1024,MAP=16;
export class ActorPreview{
 readonly root=el("div","sg-actor-preview");
 private readonly canvas=el("canvas","sg-actor-canvas");
 private readonly source=el("canvas","sg-actor-source");
 private readonly status=el("span","sg-actor-status","Preparing model…");
 private readonly turn=el("button","sg-actor-turn","Rotate model");
 private readonly g=this.canvas.getContext("2d");
 private renderer:Renderer|null=null;private actor="";private kit:readonly string[]=[];
 private readonly out=createDrawLists(createPost());private readonly buf=bodyBuffers();
 private rig=new SoldierRig(-1,toBody(6),toBody(6),0);private yaw=-Math.PI/2;private pending=0;private last=0;private active=false;
 private drag:{x:number;yaw:number}|null=null;
 constructor(){
  this.source.style.cssText=`position:absolute;width:${SIZE}px;height:${SIZE}px;visibility:hidden;pointer-events:none`;
  this.canvas.setAttribute("aria-label","Three-dimensional creature model. Drag to rotate.");
  this.canvas.tabIndex=0;this.canvas.onpointerdown=e=>{this.drag={x:e.clientX,yaw:this.yaw};this.canvas.setPointerCapture(e.pointerId);};
  this.canvas.onpointermove=e=>{if(this.drag){this.yaw=this.drag.yaw+(e.clientX-this.drag.x)*.015;this.last=0;}};
  this.canvas.onpointerup=this.canvas.onpointercancel=()=>{this.drag=null;};
  this.canvas.onkeydown=e=>{if(e.code==="ArrowLeft"||e.code==="ArrowRight"){e.preventDefault();e.stopPropagation();this.yaw+=e.code==="ArrowLeft"?-.3:.3;this.last=0;}};
  this.turn.onclick=()=>{this.yaw+=Math.PI/4;this.last=0;};
  this.root.append(this.source,this.canvas,this.status,this.turn);
 }
 set(actor:string,kit:readonly string[]):void{
  if(this.actor===actor){this.kit=kit;return;}
  this.actor=actor;this.kit=kit;this.rig=new SoldierRig(-1,toBody(6),toBody(6),this.yaw);this.last=0;
  this.canvas.setAttribute("aria-label",`${ACTORS.find(actor)?.name??"Creature"}, 3D model. Drag or use left and right arrows to rotate.`);
 }
 show(active:boolean):void{
  this.active=active;this.root.hidden=!active;
  if(!active){cancelAnimationFrame(this.pending);this.pending=0;return;}
  if(!this.pending)this.pending=requestAnimationFrame(t=>this.frame(t));
 }
 private boot():Renderer{
  if(this.renderer)return this.renderer;
  const renderer=new Renderer(this.source,{probe:false,staged:true});
  const n=MAP*MAP;
  renderer.useLevel({w:MAP,h:MAP,solid:new Uint8Array(n),height:new Float32Array(n),floor:new Uint8Array(n).fill(FLOOR.asphalt),wall:new Uint8Array(n),flags:new Uint8Array(n),variant:new Uint8Array(n)});
  this.out.sky=skyAt(14);this.out.post.grain=0;this.out.post.chromatic=0;this.out.post.vignette=.15;
  this.renderer=renderer;return renderer;
 }
 private frame(at:number):void{
  this.pending=0;if(!this.active)return;
  if(at-this.last<50){this.pending=requestAnimationFrame(t=>this.frame(t));return;}
  const dt=Math.min(.05,(at-this.last)/1000||.05);this.last=at;
  try{
   const renderer=this.boot(),out=this.out;
   const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches,time=reduced?0:at/1000;
   const camera={x:6,y:5.2,height:4,viewHeight:6};
   const weapon=this.kit.find(id=>ITEMS.find(id)?.fire)??null;
   const pose=this.rig.update({x:toBody(6),y:toBody(6),aim:this.yaw,aimX:toBody(6)+Math.cos(this.yaw)*10,aimY:toBody(6)+Math.sin(this.yaw)*10,inHand:weapon,grenadeHold:0,time,dt});
   out.entities.clear();out.lights.clear();
   drawSoldier(out,camera,pose,{row:actorRow(this.actor),ring:NO_PAINT,local:false,seed:.4,alpha:1,rim:0,flashlight:false,lie:null,held:0,crouch:0,spin:0,heat:0,worn:0,kit:null,thin:actorLookOf(this.actor)?.skin.bones? .46:1},this.buf,time,6,false);
   const view:FrameView={time,dt,camera,sky:out.sky,fog:out.fog,lights:[],shocks:[],smokes:[],entities:out.entities.items,glow:empty,lit:empty,decals:[],clearDecals:false,post:out.post,weather:out.weather};
   renderer.pump();renderer.render(view);
   if(renderer.frameWhole){this.copy(out.entities.items,camera);this.status.hidden=true;this.root.dataset.ready="true";}
  }catch{
   this.status.textContent="Model preview unavailable. Tactical details remain available.";this.root.dataset.ready="failed";this.turn.disabled=true;return;
  }
  this.pending=requestAnimationFrame(t=>this.frame(t));
 }
 private copy(entities:readonly EntityDraw[],camera:{x:number;y:number;viewHeight:number}):void{
  if(!this.g)return;
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  for(const e of entities)for(const dx of [-e.hw,e.hw])for(const dy of [-e.hh,e.hh]){
   const x=e.x+Math.cos(e.rot)*dx-Math.sin(e.rot)*dy,y=e.y+Math.sin(e.rot)*dx+Math.cos(e.rot)*dy;
   x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
  }
  const bounds=this.root.getBoundingClientRect(),dpr=Math.min(2,devicePixelRatio||1),w=Math.max(1,Math.round(bounds.width*dpr)),h=Math.max(1,Math.round(bounds.height*dpr));
  if(this.canvas.width!==w)this.canvas.width=w;if(this.canvas.height!==h)this.canvas.height=h;
  const sourceW=this.source.width,sourceH=this.source.height;
  const sx=(.5+(x0-camera.x)/camera.viewHeight)*sourceW,sy=(.5+(y0-camera.y)/camera.viewHeight)*sourceH;
  const sw=(x1-x0)/camera.viewHeight*sourceW,sh=(y1-y0)/camera.viewHeight*sourceH,scale=Math.min(w/(sw*1.25),h/(sh*1.2));
  const cw=w/scale,ch=h/scale;
  this.g.clearRect(0,0,w,h);this.g.drawImage(this.source,sx+sw/2-cw/2,sy+sh/2-ch/2,cw,ch,0,0,w,h);
 }
 dispose():void{this.active=false;cancelAnimationFrame(this.pending);this.renderer?.gl.getExtension("WEBGL_lose_context")?.loseContext();this.renderer=null;this.root.remove();}
}
