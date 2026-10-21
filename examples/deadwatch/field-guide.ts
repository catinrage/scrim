/** Unencountered types reveal no names, model ids or tactical detail over the owner-scoped screen protocol. */
import type {ScreenCreature} from "scrim";
import {INFECTED} from "../../src/sim/content/deadwatch-roster";
import {INFECTED_GUIDE} from "../../src/sim/content/deadwatch-guide";
export function fieldGuide(cleared:number):ScreenCreature[]{
 return INFECTED.map((d,index)=>{
  const id=`specimen-${index+1}`;
  if(cleared<d.wave)return {id,unlocked:false};
  return {id,unlocked:true,name:d.name,actor:d.id,description:d.description,firstWave:d.wave,kit:d.kit??["hollow-claws"],
   ...INFECTED_GUIDE[d.id]!,stats:[{label:"Base health",value:String(d.hp)},{label:"Base bounty",value:`${d.bounty} salvage`},{label:"First encounter",value:`Wave ${d.wave}`} ]};
 });
}
