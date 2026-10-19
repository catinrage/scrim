/** Material transitions, ward furniture and warm navigation lights in a dark district. */
import {rect,type MapBuilder} from "./builder";
export function quarantineDetails(b:MapBuilder):void{
  for(const [x,y,w,h] of [[10,12,2,45],[69,12,2,45],[31,13,3,16],[46,43,3,14]]){
    b.ground(rect(x!,y!,w!,h!),"grass");for(let i=0;i<3;i++)b.prop("palm",x!+.7,y!+2+i*5,{scale:.55});
  }
  for(const [x,y]of[[10,29],[69,41],[32,57],[46,12],[30,43],[50,28]])b.ground(rect(x!,y!,3,3),"mud");
  for(let y=14;y<58;y+=8)for(const x of [10,70])b.ground(rect(x,y,1,4),"metal");
  for(const [x,y]of[[17,18],[23,18],[17,24],[55,18],[61,24],[17,47],[25,51],[55,47],[63,51]]){
    b.prop("rack",x!,y!,{scale:.65,rot:Math.PI/2});b.prop("barrel",x!+1,y!+.3,{scale:.55});
  }
  for(const [label,x,y]of[["SECTOR 09",40,28],["ST LUCIA / TRIAGE",21,14],["FREIGHT / EAST",59,14],["UTILITY WORKS",21,43],["TRANSMISSION",59,43],["MEMORIAL GARDEN",60,28],["EVACUATION CANCELLED",40,60]] as const)b.prop("sign",x,y,{label,scale:1});
  for(const [x,y]of[[35,33],[46,33],[21,22],[59,22],[21,50],[59,50],[21,37],[60,37],[40,16],[40,54]])b.prop("lantern",x!,y!,{scale:.6});
  for(const [x,y]of[[7,9],[40,6],[75,9],[7,61],[40,63],[75,61],[6,35],[76,35]]){
    b.prop("sign",x!,y!-2,{label:"CONTAINMENT LOST",scale:.65});b.prop("lantern",x!,y!,{scale:.8});b.prop("barrel",x!-1.5,y!,{scale:.75});b.prop("barrel",x!+1.5,y!,{scale:.65});
  }
  for(const [x,y]of[[15,30],[29,39],[51,30],[68,39],[34,19],[46,51]]){
    b.block(rect(x!,y!,2,1),"low",{wall:"crate",roof:"planks"});b.prop("barrel",x!+.8,y!+1.4,{scale:.6});
  }
  for(const [x,y]of[[32,24],[48,46]])b.prop("lantern",x!,y!,{scale:.55});
  for(const [x,y]of[[19,38],[23,38],[56,40],[64,40]])b.prop("rack",x!,y!,{rot:0,scale:.65});
}
