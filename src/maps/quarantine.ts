/** Sector 09: hospital, freight yard, gardens and utility works joined by several survival circuits. */
import { building, connectPockets, encodeMap, MapBuilder, rect } from "./builder";
import type { MapDef } from "../sim/map-types";
import { quarantineDetails } from "./quarantine-details";
export const QUARANTINE_BREACHES = [[7,9],[40,6],[75,9],[7,61],[40,63],[75,61],[6,35],[76,35]] as const;
export function buildQuarantine(): MapDef {
  const b=new MapBuilder(82,70,0xdead09,"gravel");
  b.ring(rect(0,0,82,70),"tall",{wall:"concrete",trim:true});
  for(const r of [rect(3,4,76,8),rect(3,58,76,8),rect(3,4,7,62),rect(72,4,7,62),rect(6,30,70,10)])b.ground(r,"asphalt",{cracks:true});
  b.ground(rect(36,6,9,58),"paving",{cracks:true});
  // Every district has two exits. Interior cover leaves flanking circuits open.
  for(const [x,y,w,h,wall,floor] of [[13,15,17,12,"plaster","paving"],[51,15,17,12,"concrete","concrete"],[13,44,17,11,"metal","metal"],[51,44,17,11,"concrete","concrete"]] as const){
    building(b,rect(x,y,w,h),{height:"wall",wall,roof:"concrete",hollow:floor,doors:[{x:x+7,y,w:3},{x:x+7,y:y+h-1,w:3},{x,y:y+4,w:3},{x:x+w-1,y:y+4,w:3}]});
    b.block(rect(x+3,y+3,3,2),"low",{wall:wall==="plaster"?"crate":"metal",roof:"metal"});
    b.block(rect(x+w-6,y+h-4,3,1),"low",{wall:"crate",roof:"planks"});
    b.prop("rack",x+2.3,y+h-3,{scale:.8,rot:Math.PI/2});
  }
  b.ground(rect(12,28,19,14),"paving",{cracks:true});b.ground(rect(52,28,18,14),"grass");
  for(const [x,y] of [[54,29],[64,29],[54,38],[64,38]]){
    b.ring(rect(x!,y!,4,3),"low",{wall:"concrete"});b.ground(rect(x!+1,y!+1,2,1),"mud");b.prop("palm",x!+2,y!+1.5,{scale:.7});
  }
  b.ground(rect(58,28,4,14),"paving");b.ground(rect(52,33,18,3),"paving");
  b.ground(rect(59,29,3,3),"stone");b.prop("well",60.5,30.5,{scale:.65});
  // Staggered freight containers leave broad cross aisles.
  for(const [x,y,w,h] of [[13,7,7,3],[24,8,7,3],[51,7,7,3],[62,8,6,3],[13,60,7,3],[25,61,6,3],[51,60,7,3],[63,61,6,3]]){
    b.block(rect(x!,y!,w!,h!),"wall",{wall:"metal",roof:"metal",trim:true});b.prop("vent",x!+2,y!+1,{scale:.6});
  }
  b.ground(rect(33,27,15,16),"concrete",{cracks:true});b.ground(rect(37,29,7,4),"metal");
  b.ground(rect(36,33,1,7),"metal");b.ground(rect(38,32,6,1),"brick");
  b.block(rect(33,33,2,2),"low",{wall:"metal",roof:"metal"});
  b.block(rect(46,36,2,2),"low",{wall:"crate",roof:"planks"});
  b.block(rect(36,40,2,1),"low",{wall:"crate",roof:"planks"});
  b.prop("rack",38.8,30.5,{scale:1});b.prop("awning",40,30.7,{scale:.85});
  b.prop("bulkhead",34.2,33.4,{scale:.8});b.prop("sign",38.5,32.5,{label:"SUPPLY UPLINK",scale:.85});
  b.prop("barrel",43.6,32,{scale:.6});b.prop("barrel",36.7,37.8,{scale:.75});
  b.ring(rect(33,36,2,3),"low",{wall:"concrete"});b.prop("palm",34,37.5,{scale:.65});
  for(const [x,y,w,h] of [[33,28,3,2],[45,28,3,2],[33,40,3,1],[45,40,3,1]])b.block(rect(x!,y!,w!,h!),"low",{wall:"sandbag"});
  b.entity("buy-zone",40,31,0,{name:"Quartermaster",team:0,radius:5});
  const caches=[["Medical",21,21],["Munitions",59,21],["Workshop",21,49],["Checkpoint",59,49],["Medical",21,35],["Munitions",40,15],["Workshop",40,53],["Checkpoint",60,35]] as const;
  for(const [name,x,y] of caches){b.entity("callout",x,y,0,{name:`Loot:${name}`,radius:2});b.ground(rect(x-1,y-1,3,3),"metal");}
  quarantineDetails(b);connectPockets(b,40,35,rect(2,2,78,66),"gravel");
  for(const x of [7,21,40,59,75])for(const y of [9,21,35,49,61])if(!b.isSolid(x,y))b.waypoint(x,y);
  b.spawn(0,40,35,-Math.PI/2);for(const [x,y] of QUARANTINE_BREACHES)b.spawn(1,x,y,0);
  return encodeMap(b,{id:"quarantine",name:"Quarantine · Sector 09",radarRange:52,modes:["deadwatch"]});
}
export const QUARANTINE=buildQuarantine();
