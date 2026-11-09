import {afterEach,expect,test} from 'bun:test';
import {customGameScripts} from '../src/custom-games/catalog';
import {hostedMatch,run,type Hosted} from './script-host-fixtures';
import type {Run} from '../examples/deadwatch/run-state';
import {ITEMS} from '../src/sim/content';
import {killSoldier} from '../src/sim/death';
import {screenFor,parseScreen} from '../src/ui/script-screen-model';
const open:Hosted[]=[];afterEach(()=>{for(const h of open.splice(0))h.host.close();});
const state=(h:Hosted)=>h.sim.state.scripts!.bags.deadwatch!.data.run as unknown as Run;
const member=(h:Hosted,id=state(h).owner)=>state(h).survivors[String(id)]!;
const act=(h:Hosted,by:number,...args:string[])=>h.sim.dispatch({type:'script',op:'call',id:'deadwatch',name:'cmd:deadwatch',args:[by,...args]});
const command=(h:Hosted,...args:string[])=>act(h,state(h).owner,...args);
const clean=(h:Hosted)=>expect(h.reports.filter(r=>r.level==='error')).toEqual([]);
const kill=(h:Hosted,id:number,by=-1)=>killSoldier(h.sim,h.sim.soldier(id)!,{attackerId:by,source:'p2000',damage:100000,type:'bullet',x:0,y:0,z:1,angle:0,penetration:1,byId:-1,fromAbove:false});
async function make(){const h=await hostedMatch({map:'quarantine',mode:'deadwatch',seed:42,bots:[0,0],options:{players:[{name:'Ada',team:0}]}},customGameScripts('deadwatch'));open.push(h);run(h.sim,16);return h;}
function recruit(h:Hosted,by=state(h).owner){act(h,by,'squad','hire');return state(h).operatives!.at(-1)!;}
test('an operative costs a fixed 10000 and is a real friendly bot outside the survivor roster',async()=>{
 const h=await make(),id=state(h).owner;member(h).balance=9999;command(h,'squad','hire');expect(state(h).operatives??[]).toHaveLength(0);expect(member(h).balance).toBe(9999);
 member(h).balance=20000;member(h).effects.discount=.5;const o=recruit(h),bot=h.sim.soldier(o.id)!;
 expect(member(h).balance).toBe(10000);expect(bot.isBot).toBe(true);expect(bot.team).toBe(0);expect(bot.actor).toBe('deadwatch-operative');expect(bot.items.some(i=>i.def==='p2000')).toBe(true);
 expect(Object.keys(state(h).survivors)).toEqual([String(id)]);expect(bot.bot!.order!.follow).toBe(id);clean(h);
});
test('five living operatives is a shared co-op cap and only the hiring player pays',async()=>{
 const h=await make(),a=state(h).owner,b=h.sim.dispatch({type:'addSoldier',init:{name:'Bo',team:0,isBot:false}})!;run(h.sim,16);
 member(h,a).balance=100000;member(h,b).balance=100000;
 for(let i=0;i<3;i++)recruit(h,a);for(let i=0;i<2;i++)recruit(h,b);
 expect(state(h).operatives).toHaveLength(5);expect(member(h,a).balance).toBe(70000);expect(member(h,b).balance).toBe(80000);
 act(h,b,'squad','hire');expect(state(h).operatives).toHaveLength(5);expect(member(h,b).balance).toBe(80000);
 run(h.sim,16);expect(screenFor(h.sim.state,a)!.squad!.units.filter(u=>u.owned)).toHaveLength(3);expect(screenFor(h.sim.state,b)!.squad!.units.filter(u=>u.owned)).toHaveLength(2);clean(h);
});
test('orders and equipment transfers cannot control another commanders operative',async()=>{
 const h=await make(),a=state(h).owner,b=h.sim.dispatch({type:'addSoldier',init:{name:'Bo',team:0,isBot:false}})!;run(h.sim,16);member(h,a).balance=10000;
 const o=recruit(h,a);act(h,b,'squad','hold',String(o.id));expect(state(h).operatives![0]!.order).toBe('follow');
 const uid=h.sim.soldier(b)!.items.find(i=>i.def!=='knife')!.uid,inventory=JSON.stringify(h.sim.soldier(b)!.items);
 act(h,b,'squad','give',String(o.id),String(uid));expect(JSON.stringify(h.sim.soldier(b)!.items)).toBe(inventory);
 command(h,'squad','hold',String(o.id));expect(state(h).operatives![0]!.order).toBe('hold');
 command(h,'squad','defend',String(o.id),'NaN','12');expect(state(h).operatives![0]!.order).toBe('hold');clean(h);
});
test('donating a loaded weapon preserves its exact rounds and the recipient can return it',async()=>{
 const h=await make();member(h).balance=10000;const o=recruit(h),human=h.sim.soldier(state(h).owner)!,bot=h.sim.soldier(o.id)!;
 bot.x=human.x+1;bot.y=human.y;const weapon=human.items.find(i=>['primary','heavy'].includes(ITEMS.get(i.def).category))!;
 weapon.mag=3;weapon.reserve=7;const uid=weapon.uid;
 command(h,'squad','give',String(o.id),String(uid));expect(human.items.some(i=>i.uid===uid)).toBe(false);expect(bot.items.find(i=>i.uid===uid)?.mag).toBe(3);expect(bot.items.find(i=>i.uid===uid)?.reserve).toBe(7);
 command(h,'squad','take',String(o.id),String(uid));expect(human.items.find(i=>i.uid===uid)?.mag).toBe(3);expect(bot.items.some(i=>i.uid===uid)).toBe(false);clean(h);
});
test('Call close brings an outer formation unit into the three metre handover range',async()=>{
 const h=await make();member(h).balance=50000;let o=recruit(h);
 for(let i=0;i<2&&o.id%3!==2;i++)o=recruit(h);expect(o.id%3).toBe(2);
 const human=h.sim.soldier(state(h).owner)!,bot=h.sim.soldier(o.id)!;bot.x=human.x+4.5;bot.y=human.y;
 command(h,'squad','regroup',String(o.id));run(h.sim,64*5);
 const arrived=h.sim.soldier(o.id)!;expect(Math.hypot(arrived.x-human.x,arrived.y-human.y)).toBeLessThanOrEqual(3);clean(h);
});
test('operative deaths free a slot but never respawn next wave; new hires cost again',async()=>{
 const h=await make();member(h).balance=20000;const o=recruit(h);kill(h,o.id);run(h.sim,16);
 expect(state(h).operatives).toHaveLength(0);expect(state(h).operativeLosses).toBe(1);expect(h.sim.soldier(o.id)).toBeUndefined();
 const replacement=recruit(h);expect(replacement.id).not.toBe(o.id);expect(member(h).balance).toBe(0);
 command(h,'ready');run(h.sim,16);const r=state(h);r.spawned=r.total;for(const mob of r.mobs)if(h.sim.soldier(mob.id)?.alive)kill(h,mob.id,r.owner);
 run(h.sim,16);expect(state(h).phase).toBe('prepare');expect(state(h).operatives!.map(o=>o.id)).toEqual([replacement.id]);clean(h);
});
test('Command talents upgrade existing operatives and a wave clear heals them without reviving losses',async()=>{
 const h=await make();member(h).balance=10000;member(h).points=10;const o=recruit(h),human=h.sim.soldier(state(h).owner)!,bot=h.sim.soldier(o.id)!;
 command(h,'talent','cadre');command(h,'talent','cadre');command(h,'talent','drills');command(h,'talent','conditioning');run(h.sim,16);
 expect(bot.tune?.hp).toBe(140);expect(bot.tune?.dealt).toBe(1.1);expect(bot.tune?.taken).toBe(.95);expect(human.tune?.hp).toBe(100);
 human.god=true;bot.god=true;command(h,'ready');run(h.sim,16);bot.hp=1;state(h).spawned=state(h).total;for(const m of state(h).mobs)if(h.sim.soldier(m.id)?.alive)kill(h,m.id,human.id);run(h.sim,16);
 expect(state(h).phase).toBe('prepare');expect(bot.hp).toBe(140);clean(h);
});
test('living operatives cannot prevent a human squad wipe, and retry clears the old crew',async()=>{
 const h=await make();member(h).balance=10000;const o=recruit(h);kill(h,state(h).owner);run(h.sim,16);expect(state(h).phase).toBe('over');
 command(h,'retry');run(h.sim,16);expect(state(h).phase).toBe('prepare');expect(h.sim.soldier(o.id)).toBeUndefined();expect(state(h).operatives??[]).toHaveLength(0);clean(h);
});
test('recruiting is unavailable mid-wave and malformed squad widgets fail closed',async()=>{
 const h=await make();member(h).balance=20000;command(h,'ready');run(h.sim,16);command(h,'squad','hire');expect(state(h).operatives??[]).toHaveLength(0);expect(member(h).balance).toBe(20000);
 const view=screenFor(h.sim.state,state(h).owner)!;expect(view.squad!.hireLocked).toBe('Recruit between waves');expect(parseScreen({...view,squad:{...view.squad,used:6}})).toBeNull();
 expect(parseScreen({...view,squad:{...view.squad,command:'!deadwatch; quit'}})).toBeNull();clean(h);
});
test('toggling thermal goggles with N keeps the Deadwatch screen valid while the battery drains',async()=>{
 const h=await make(),id=state(h).owner;state(h).cleared=4;member(h).balance=2000;
 command(h,'buy','thermal');command(h,'ready');run(h.sim,1);
 const initial=screenFor(h.sim.state,id)!;expect(initial.cue?.id).toBe('survival-wave');
 h.sim.step(new Map([[id,{moveX:0,moveY:0,aimAngle:0,aimDist:1,buttons:0,slot:0,equip:1}]]));
 for(let i=0;i<64;i++){
  run(h.sim,1);
  const view=screenFor(h.sim.state,id);
  expect(view).not.toBeNull();
  expect(view!.notice?.serial).toBe(initial.notice?.serial);
  expect(view!.cue?.serial).toBe(initial.cue?.serial);
 }
 expect(h.sim.soldier(id)!.items.find(i=>i.def==='thermal')?.on).toBe(true);
 expect(Number.isInteger(h.sim.soldier(id)!.items.find(i=>i.def==='thermal')!.mag)).toBe(false);
 const rawView=screenFor(h.sim.state,id)!;
 expect(parseScreen({...rawView,squad:{...rawView.squad!,inventory:rawView.squad!.inventory.map(i=>i.item==='thermal'?{...i,mag:119.75}:i)}})).not.toBeNull();
 clean(h);
});
