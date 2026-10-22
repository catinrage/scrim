/** Cosmetic script recipes use the same bounded particle emitters as existing gameplay looks. */
import { GLOW_KIND, LIT_KIND } from "../particles";
import { Registry } from "../../sim/registry";
import type { Rgb } from "../rig/skins";
interface EffectLook {
  readonly id:string;readonly layer:"glow"|"lit";readonly kind:number;readonly count:number;
  readonly life:number;readonly size:number;readonly sizeEnd:number;readonly speed:number;readonly vz:number;
  readonly color:Rgb;readonly gravity:number;readonly alpha:number;
}
export const SCRIPT_EFFECT_LOOKS=new Registry<EffectLook>("script effect look").add(
  {id:"ring",layer:"glow",kind:GLOW_KIND.Ring,count:1,life:.6,size:.15,sizeEnd:2,speed:0,vz:0,color:[1,.72,.2],gravity:0,alpha:1},
  {id:"smokePuff",layer:"lit",kind:LIT_KIND.Smoke,count:1,life:1.4,size:.2,sizeEnd:.9,speed:0,vz:.4,color:[.5,.48,.43],gravity:0,alpha:.4},
  {id:"sparks",layer:"glow",kind:GLOW_KIND.Spark,count:12,life:.45,size:.025,sizeEnd:.025,speed:2,vz:1,color:[1,.65,.15],gravity:5,alpha:1},
);
