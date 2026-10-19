/** Salvage-funded module graph, separate from insight-funded talents. Each module supports five ranks. */
import type {Offer} from "./catalogue";
import type {Bonuses} from "./talents";
export const UPGRADE_BRANCHES=[
 {id:"arms",name:"Arms",color:"#e3ba68",detail:"Damage, penetration and lethal precision."},
 {id:"control",name:"Control",color:"#78c3d6",detail:"Handling, elements and blast chains."},
 {id:"vitals",name:"Vitals",color:"#8ec6a1",detail:"Health, mobility and sustainable defense."},
 {id:"systems",name:"Systems",color:"#b5a8d3",detail:"Salvage, ammunition and drone systems."},
];
export const UPGRADE_EFFECTS:Readonly<Record<string,Bonuses>>={
 vitality:{hp:25},handling:{reload:.14},damage:{damage:.12},critical:{crit:.02},impact:{stun:.02},mobility:{speed:.02},fortify:{taken:.02},siphoning:{leech:.01},recovery:{regen:.25},ordnance:{blast:.08},
 piercing:{pierce:.04},critforce:{critPower:.1},"headshot-module":{headshot:.06},"execution-module":{execute:.08},"chill-module":{chill:.025},"ignition-module":{ignite:.02},"chain-module":{chain:.025},"thorn-module":{thorns:.035},
 "salvage-module":{salvage:.03},"discount-module":{discount:.02},"ammo-module":{ammoSave:.025},"drone-module":{drone:.08},"fabrication-module":{resupply:.4},"armour-module":{armourRegen:.5},
};
const extras:readonly (readonly [string,string,string,string,number])[]=[
 ["piercing","Penetration liners","+4% post-armour bullet damage per rank.","penetrator",650],
 ["critforce","Critical amplifier","+10% critical-hit damage per rank.","lethal",750],
 ["headshot-module","Optical alignment","+6% headshot damage per rank.","deadeye",600],
 ["execution-module","Execution matrix","+8% damage against targets below 15% health per rank.","execution",900],
 ["chill-module","Cryogenic injector","+2.5% chill chance per rank.","frostbite",700],
 ["ignition-module","Incendiary injector","+2% ignition chance per rank.","dragon",700],
 ["chain-module","Volatile catalyst","+2.5% corpse explosion chance per rank.","volatile",950],
 ["thorn-module","Return-current lining","Reflect another 3.5% direct damage per rank.","thornskin",800],
 ["salvage-module","Salvage processor","+3% salvage income per rank.","salvager",500],
 ["discount-module","Vendor uplink","Armory prices fall by 2% per rank.","barter",650],
 ["ammo-module","Case recovery unit","+2.5% chance to recover a fired round into reserves per rank.","reclaimer",700],
 ["drone-module","Companion targeting","+8% companion attack damage per rank.","robotics",800],
 ["fabrication-module","Fabrication cycle","Improve reserve-ammunition fabrication by 0.4 cycles per rank.","fabricator",850],
 ["armour-module","Kevlar synthesizer","Regenerate 0.5 kevlar per second per rank, up to 50.","armorer",750],
];
export const EXTRA_UPGRADES:readonly Offer[]=extras.map(([id,name,detail,talent,price])=>({id,name,detail:`${detail} Five ranks.`,talent,price,wave:2,group:"Upgrades",upgrade:id}));
const tracks=[
 ["arms",["damage","critical","piercing","critforce","headshot-module","execution-module"]],
 ["control",["handling","impact","ordnance","chill-module","ignition-module","chain-module"]],
 ["vitals",["vitality","mobility","fortify","recovery","siphoning","thorn-module"]],
 ["systems",["salvage-module","discount-module","ammo-module","drone-module","fabrication-module","armour-module"]],
] as const;
export const UPGRADE_NODES=tracks.flatMap(([branch,ids])=>ids.map((id,i)=>({id,branch,tier:[0,1,1,2,2,3][i]!,lane:[1,0,2,0,2,1][i]!,requires:i===0?[]:i<3?[ids[0]]:i===5?[ids[3],ids[4]]:[ids[i-2]!]})));
