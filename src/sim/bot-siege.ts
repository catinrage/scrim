/** Actor capability, not game identity: visible hostile structures can be a hunter's or gunner's quarry. */
import * as smath from "../core/smath";
import { buildings } from "./build/building";
import { nearestOn, boxOf } from "./build/geometry";
import type { BuildingEntity } from "./build/types";
import { BUILDINGS } from "./content";
import type { SimContext } from "./context";
import { canSeePoint } from "./perception/sight";
import type { Soldier } from "./state";
import { actorOf } from "./teams/actors";
import { hostile } from "./teams/teams";
import { obb, rayObb } from "./world/obb";
export interface SiegeTarget {entity:BuildingEntity;x:number;y:number;z:number;distance:number}
const box=obb(),point={x:0,y:0};
const span={enter:0,exit:0};
export function siegeTarget(ctx:SimContext,s:Soldier,quarry:Readonly<{x:number;y:number}>|null):SiegeTarget|null{
 if(!actorOf(s).attacksBuildings)return null;
 const quarryDistance=quarry?smath.hypot(quarry.x-s.x,quarry.y-s.y):Infinity;
 // A living enemy already in striking distance takes priority over installations.
 if(quarryDistance<2.3)return null;
 let best:SiegeTarget|null=null,score=Infinity;
 for(const e of buildings(ctx)){
  if(e.dead||e.progress<=0||!hostile(ctx.state,s,{id:e.owner,team:e.team}))continue;
  const def=BUILDINGS.get(e.def);if(def.geometry.kind!=="object")continue;
  nearestOn(def,e,s.x,s.y,point);
  const distance=smath.hypot(point.x-s.x,point.y-s.y);
  if(distance>12)continue;
  const z=Math.max(.15,Math.min(1,def.geometry.height*e.progress*.5));
  if(!canSeePoint(ctx,s,e.x,e.y,z))continue;
  const retaliating=s.bot?.structure===e.id;
  let blocks=false;
  if(quarry&&quarryDistance>0){
   boxOf(def,e,box);
   const hit=rayObb(box,s.x,s.y,(quarry.x-s.x)/quarryDistance,(quarry.y-s.y)/quarryDistance,span);
   blocks=hit&&span.enter<Math.min(quarryDistance,5)&&span.exit>0&&def.geometry.open!==true;
  }
  const armed=def.works.some(w=>w.kind==="sentry");
  if(!retaliating&&!blocks&&distance>(armed?10:4))continue;
  const value=distance-(retaliating?8:0)-(blocks?6:0)-(armed?3:0);
  if(value>=score)continue;
  score=value;best={entity:e,x:point.x,y:point.y,z,distance};
 }
 return best;
}
