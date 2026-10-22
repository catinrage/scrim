import {afterEach,expect,test} from 'bun:test';
import {MatchServer} from '../src/server/match-server';
import type {InputSource} from '../src/core/input';
import type {MatchOpener} from '../src/client/listen';
import {aimAtMine} from '../src/client/aim-deployed';
import {MINE} from '../src/sim/deployables/mine';
import {MINES} from '../src/sim/content';
import {WALL_Z} from '../src/sim/items/deploy';
import {gamesToEnd} from './game-fixtures';
import {join} from './server-fixtures';
import {arm} from './sim-fixtures';

const games=gamesToEnd();
afterEach(()=>games.end());

function scene(remote:boolean){
 let server:MatchServer|undefined;
 const open:MatchOpener|undefined=remote?(recipe)=>{
   server=new MatchServer(recipe);
   const {driver}=join(server,{remote:true,seat:{soldier:server.players[0]!,operator:false}});
   return {sim:driver.sim,driver,you:driver.you};
  }:undefined;
 const {game,input,renderer}=games.make({bots:[0,0],prefs:{},settings:{fogOfWar:false,timeOfDay:12},...(open?{open}:{})});
 const frame=()=>{game.advance(1/64);server?.step();};
 const facing=()=>renderer.frames.at(-1)!.entities.find(e=>e.shader==='soldier')!.rot;
 return {game,input,frame,facing,server};
}

for(const remote of [false,true])for(const device of ['mouse','gamepad'])test(`the pause menu holds ${device} aim and releases it on resume (${remote?'remote':'local'} match)`,()=>{
 const {game,input,frame,facing,server}=scene(remote);
 let stick={x:1,y:0};const controls:InputSource=input;controls.aimStick=()=>device==='gamepad'?stick:null;
 input.mouseInside=device==='mouse';input.mouseX=1100;input.mouseY=360;
 for(let i=0;i<32;i++)frame();
 game.setPaused(true);frame();
 const held=facing(),point={...game.aim},serverAim=server?.sim.soldier(game.localId)!.aim;
 expect(game.paused).toBe(true);expect(game.controlsLive).toBe(false);
 input.mouseX=180;input.mouseY=100;stick={x:-1,y:-1};
 frame();
 expect(game.controlsLive).toBe(false);
 expect(facing()).toBeCloseTo(held,10);
 expect(game.aim).toEqual(point);
 for(let i=0;i<16;i++)frame();
 expect(facing()).toBeCloseTo(held,10);
 if(server)expect(server.sim.soldier(game.localId)!.aim).toBe(serverAim!);
 game.setPaused(false);frame();
 expect(facing()).not.toBeCloseTo(held,4);
});

for(const remote of [false,true])test(`an input-owning panel holds facing without pausing the match (${remote?'remote':'local'})`,()=>{
 const {game,input,frame,facing}=scene(remote);input.mouseInside=true;input.mouseX=1100;
 for(let i=0;i<32;i++)frame();
 game.setControlsEnabled(false);frame();const held=facing(),tick=game.sim.state.tick;
 input.mouseX=180;input.mouseY=100;for(let i=0;i<16;i++)frame();
 expect(game.paused).toBe(false);expect(game.sim.state.tick).toBeGreaterThan(tick);
 expect(facing()).toBeCloseTo(held,10);
 game.setControlsEnabled(true);frame();expect(facing()).not.toBeCloseTo(held,4);
});

test('hovering a shootable tripwire in the pause menu cannot steer the server-side aim',()=>{
 const {game,input,frame,server}=scene(true),sim=server!.sim,me=sim.soldier(game.localId)!;
 arm(sim,me,'carbine');
 const mine=MINE.deploy!(sim,me,'tripwire',{x:me.x-3,y:me.y-2,z:WALL_Z,angle:0});
 input.mouseInside=true;input.mouseX=1100;
 for(let i=0;i<32;i++)frame();
 game.setPaused(true);frame();const held=me.aim;
 const body=MINES.get(mine.def).body,mid=mine.z+(body.z0+body.z1)/2;
 const hover=()=>{
  const p=game.camera.worldToScreen(mine.x,mine.y,game.aspect(),mid);
  input.mouseX=p.x*input.viewWidth;input.mouseY=p.y*input.viewHeight;
  return p;
 };
 const p=hover();expect(aimAtMine(game,game.camera,game.sim.soldier(game.localId)!,p.x,p.y,game.aspect())).not.toBeNull();
 for(let i=0;i<16;i++){hover();frame();}
 expect(me.aim).toBe(held);
});
