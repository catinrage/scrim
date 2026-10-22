/** Run on Sandbox/Dust Yard. This example uses SDK 1.11 without client code or extra dependencies. */
import { actors, audio, command, effects, every, hook, input, items, math, on, player, players, screen, store, timer, world } from "scrim";
import type { Player } from "scrim";

const rifle=items.define("field-rifle",{extends:"ak47",name:"Field Rifle",damage:42,magazine:12,reserve:72,reloadTime:1.3,look:"ak47"});
const runner=actors.define("field-runner",{extends:"deadwatch-operative",name:"Field Runner",hp:160,speed:1.25});
hook("beforeSpawnFinalize",()=>({kit:[rifle,"knife"]}));

function panel(p:Player):void{
  screen.panel(p,"field-kit",{title:"Field kit",text:["Dash with L, or change its binding above.",`Dashes: ${Number(store.get("dashes")??0)}. Pick an action to try the server APIs.`],bars:[{label:"Health",value:p.hp,max:p.hpMax}],buttons:[
    {label:"Reload",command:"!field_reload"},{label:"Launch grenade",command:"!field_grenade"},{label:"Place floodlight site",command:"!field_build"},
    {label:"Spawn runner",command:"!field_runner"},{label:"Inspect terrain",command:"!field_inspect"},{label:"Edit nearby tile",command:"!field_tile"},
    {label:"Open confirmation",command:"!field_confirm"},
  ]});
}
input.registerAction("dash",{label:"Dash",defaultKey:"KeyL",cooldown:1.5},p=>{
  p.applyImpulse(math.cos(p.aim)*7,math.sin(p.aim)*7);
  effects.emit("ring",{x:p.x,y:p.y,to:p.id});audio.play("pickup",{x:p.x,y:p.y,to:p.id,volume:.4});
  store.set("dashes",Number(store.get("dashes")??0)+1);
});
command("!field_reload",p=>{if(p)p.reload();});
command("!field_grenade",p=>{if(p)world.spawnProjectile("he",p.x,p.y,{owner:p.id,z:1,vx:math.cos(p.aim)*8,vy:math.sin(p.aim)*8,vz:3,fuse:2});});
command("!field_build",p=>{if(p&&world.spawnBuilding("floodlight",p.x+4,p.y,{owner:p.id})===null)p.tell("There is no room for a floodlight site there.");});
command("!field_runner",p=>{if(!p)return;const npc=players.spawn(p.team,runner,"Field Runner",p.x+3,p.y);if(npc){npc.strip();npc.give(rifle);npc.order({kind:"follow",target:p.id,radius:4});}});
command("!field_inspect",p=>{if(!p)return;const tile=world.tile(Math.floor(p.x),Math.floor(p.y));const path=world.findPath(p.position,{x:p.x+4,y:p.y});const hit=world.raycast({...p.position,z:1.2},{x:p.x+4,y:p.y,z:1.2});p.tell(`${tile?.floor??"Unknown floor"}; route ${path?.length??0} steps; ${hit?"wall ahead":"clear ahead"}.`);});
command("!field_tile",p=>{if(!p)return;const x=Math.floor(p.x)+3,y=Math.floor(p.y)+2;const tile=world.tile(x,y);if(tile)world.setTile(x,y,tile.solid==="floor"?{solid:"low",wall:"crate",floor:"metal",hp:100}:{solid:"floor",floor:"sand"});});
command("!field_confirm",p=>{if(p)screen.dialog(p,"confirmation",{title:"Refill your kit?",message:"This restores the magazines and reserves of your carried items.",choices:[{label:"Refill kit",command:"!field_refill"},{label:"Keep current ammo",command:"!field_close"}]});});
command("!field_refill",p=>{if(p){p.refill();screen.dialog(p,"confirmation",null);}});
command("!field_close",p=>{if(p)screen.dialog(p,"confirmation",null);});
command("!field_rifle",p=>{if(!p)return;p.give(rifle);const item=p.items().find(i=>i.item===rifle);if(item)p.equip(item.uid);});
command("!field_drop",p=>{if(!p)return;const item=p.items().find(i=>i.held);if(item)p.drop(item.uid);});
on("spawn",e=>{const p=player(e.soldierId);if(p&&!p.isBot){panel(p);screen.menu(p,"equipment",{title:"Equipment",options:[{label:"Equip Field Rifle",command:"!field_rifle"},{label:"Drop held item",command:"!field_drop"}]});}});
timer("field-status",()=>{for(const p of players.all({bots:false}))panel(p);});every(1,"field-status");
