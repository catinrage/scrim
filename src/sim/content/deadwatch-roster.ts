/** Shared plain data: actor registries, wave director and field guide use the same infected definitions. */
export interface InfectedDef {
 id:string; name:string; wave:number; hp:number; speed:number; bounty:number; description:string;
 kit?:readonly string[]; brain?:"soldier"; radius?:number; height?:number; profile?:string; boss?:boolean;
 stealth?:number; hide?:number; armour?:number; dealt?:number;
 deathBlast?:number; proximity?:number; blastRadius?:number; regen?:number;
 healAura?:number; hasteAura?:number; gasAura?:number; split?:number; leech?:number; shockAura?:number;
 summons?:{kind:string;every:number;count:number;limit:number};
}
export const INFECTED:readonly InfectedDef[]=[
 {id:"infected-shambler",name:"Shambler",wave:1,hp:80,speed:.48,bounty:25,description:"Slow flesh. Keep a clear escape route."},
 {id:"infected-runner",name:"Runner",wave:2,hp:55,speed:.95,bounty:35,description:"Fast pursuit. Bursts, shotguns and slows stop the rush."},
 {id:"infected-brute",name:"Brute",wave:3,hp:320,speed:.38,bounty:85,radius:.46,description:"A broad, slow wall of flesh. Avoid spending an entire magazine into a crowd."},
 {id:"infected-plated",name:"Plated",wave:4,hp:180,speed:.52,bounty:65,profile:"infected-plated",description:"Ballistic plates resist bullets. Explosives beat its shell."},
 {id:"infected-crawler",name:"Crawler",wave:4,hp:45,speed:.8,bounty:30,radius:.23,height:.8,description:"Small, low and easy to miss below cover."},
 {id:"infected-bloater",name:"Bloater",wave:5,hp:180,speed:.4,bounty:95,radius:.5,deathBlast:85,blastRadius:4,description:"Swollen carrier. Explodes on death; shoot it away from yourself."},
 {id:"infected-stalker",name:"Stalker",wave:6,hp:95,speed:.83,bounty:100,kit:["hollow-claws","stealth-suit"],stealth:.8,hide:10,description:"Cloaked ambusher. Thermal optics and close-range awareness reveal it."},
 {id:"infected-gunner",name:"Gunner",wave:7,hp:135,speed:.52,bounty:115,kit:["cz75-auto"],brain:"soldier",dealt:.42,description:"Retains its sidearm and fires from range. Break its sightline."},
 {id:"infected-bomber",name:"Bomb carrier",wave:8,hp:110,speed:.82,bounty:125,deathBlast:120,blastRadius:4.8,proximity:2.6,description:"Arms when close. A red warning gives 0.9 seconds to get away."},
 {id:"infected-reaper",name:"Reaper",wave:10,hp:1100,speed:.6,bounty:450,radius:.56,boss:true,description:"Boss: relentless pursuit and enormous endurance."},
 {id:"infected-scorched",name:"Scorched",wave:11,hp:230,speed:.45,bounty:160,kit:["flamethrower"],brain:"soldier",dealt:.3,description:"An infected fire crew. Stay out of its short fire cone."},
 {id:"infected-herald",name:"Herald",wave:12,hp:250,speed:.47,bounty:180,hasteAura:.22,healAura:5,description:"Support carrier. Heals and hastens nearby infected; prioritize it."},
 {id:"infected-parasite",name:"Leech",wave:13,hp:190,speed:.8,bounty:175,leech:.65,description:"Heals from damage dealt. Stun it before it reaches you."},
 {id:"infected-marksman",name:"Deadeye husk",wave:14,hp:140,speed:.4,bounty:200,kit:["ssg08"],brain:"soldier",dealt:.3,description:"A slow rifle carrier. Cover and flanking routes matter."},
 {id:"infected-wraith",name:"Wraith",wave:15,hp:145,speed:1.05,bounty:210,kit:["hollow-claws","stealth-suit"],stealth:.94,hide:6,description:"Almost invisible until close. Faster and more elusive than a stalker."},
 {id:"infected-juggernaut",name:"Juggernaut",wave:16,hp:720,speed:.3,bounty:280,radius:.55,profile:"infected-plated",armour:100,kit:["m249","riot-gear"],brain:"soldier",dealt:.25,description:"Armoured heavy gunner. Use flanks, critical hits and blast builds."},
 {id:"infected-broodmother",name:"Broodmother",wave:18,hp:650,speed:.35,bounty:300,radius:.57,split:3,gasAura:5,description:"A toxic matriarch. Leaves three crawlers on death; do not fight beside it."},
 {id:"infected-revenant",name:"Storm revenant",wave:20,hp:1850,speed:.66,bounty:850,radius:.59,boss:true,regen:8,shockAura:1,description:"Boss: regenerates and warns before releasing a close electrical pulse."},
 {id:"infected-mother",name:"Crimson mother",wave:22,hp:900,speed:.32,bounty:420,radius:.6,summons:{kind:"infected-runner",every:8,count:2,limit:6},description:"Spawns two fast red runners every eight seconds while alive. Kill the mother to stop the brood."},
];
export const infectedById=(id:string):InfectedDef|undefined=>INFECTED.find(d=>d.id===id);
