import {afterEach,expect,test} from 'bun:test';
import {customGameScripts} from '../src/custom-games/catalog';
import {hostedMatch,run,type Hosted} from './script-host-fixtures';
import {screenFor} from '../src/ui/script-screen-model';
import {killSoldier} from '../src/sim/death';
import type {Run} from '../examples/deadwatch/run-state';
const open:Hosted[]=[];
afterEach(()=>{for(const h of open.splice(0))h.host.close();});
async function make(){const h=await hostedMatch({map:'quarantine',mode:'deadwatch',seed:42,bots:[0,0],options:{players:[{name:'Ada',team:0}]}},customGameScripts('deadwatch'));open.push(h);run(h.sim,16);const second=h.sim.dispatch({type:'addSoldier',init:{name:'Bo',team:0,isBot:false}})!;run(h.sim,16);return {h,first:h.sim.state.soldiers[0]!.id,second};}
const state=(h:Hosted)=>h.sim.state.scripts!.bags.deadwatch!.data.run as unknown as Run;
function act(h:Hosted,id:number,...words:string[]){h.sim.dispatch({type:'script',op:'call',id:'deadwatch',name:'cmd:deadwatch',args:[id,...words]});}
function die(h:Hosted,id:number,by=id){const s=h.sim.soldier(id)!;killSoldier(h.sim,s,{attackerId:by,source:'p2000',damage:100000,type:'bullet',x:s.x,y:s.y,z:1,angle:0,penetration:1,byId:-1,fromAbove:false});run(h.sim,16);}
function clean(h:Hosted){expect(h.reports.filter(r=>r.level==='error')).toEqual([]);}
test('a friend joins with independent equipment, salvage, insight and talents',async()=>{
 const {h,first,second}=await make();expect(second).toBeGreaterThanOrEqual(0);expect(h.sim.soldier(second)!.team).toBe(0);
 const a=screenFor(h.sim.state,first)!,b=screenFor(h.sim.state,second)!;expect(a.balance).toBe(300);expect(b.balance).toBe(300);expect(b.tree!.points).toBe(3);
 act(h,first,'talent','constitution');act(h,second,'talent','steady');act(h,first,'buy','medkit');run(h.sim,16);
 const av=screenFor(h.sim.state,first)!,bv=screenFor(h.sim.state,second)!;
 expect(av.balance).toBe(190);expect(bv.balance).toBe(300);expect(av.tree!.points).toBe(2);expect(bv.tree!.points).toBe(2);
 expect(av.tree!.nodes.find(n=>n.id==='constitution')!.rank).toBe(1);expect(bv.tree!.nodes.find(n=>n.id==='constitution')!.rank).toBe(0);
 expect(h.sim.soldier(first)!.items.some(i=>i.def==='medkit')).toBe(true);expect(h.sim.soldier(second)!.items.some(i=>i.def==='medkit')).toBe(false);clean(h);
});
test('readiness belongs to each survivor; a death does not end a living teammate’s run',async()=>{
 const {h,first,second}=await make();act(h,first,'ready');expect(state(h).phase).toBe('prepare');act(h,second,'ready');run(h.sim,16);expect(state(h).phase).toBe('active');expect(state(h).total).toBeGreaterThan(9);
 die(h,first);expect(state(h).phase).toBe('active');expect(h.sim.soldier(second)!.alive).toBe(true);die(h,second);expect(state(h).phase).toBe('over');
 expect(screenFor(h.sim.state,first)!.summary).toBeDefined();expect(screenFor(h.sim.state,second)!.summary).toBeDefined();
 act(h,second,'retry');run(h.sim,16);for(const id of [first,second]){expect(h.sim.soldier(id)!.alive).toBe(true);const v=screenFor(h.sim.state,id)!;expect(v.balance).toBe(300);expect(v.tree!.points).toBe(3);expect(v.tree!.nodes.every(n=>n.rank===0)).toBe(true);}clean(h);
});
test('a teammate earns its own bounties and bonuses; fallen survivors rejoin at the next planning phase',async()=>{
 const {h,first,second}=await make();h.sim.soldier(first)!.god=true;h.sim.soldier(second)!.god=true;act(h,first,'ready');act(h,second,'ready');run(h.sim,16);
 const mob=state(h).mobs[0]!.id;die(h,mob,second);expect(state(h).survivors[String(first)]!.balance).toBe(300);expect(state(h).survivors[String(second)]!.balance).toBe(325);
 delete h.sim.soldier(first)!.god;die(h,first,second);
 for(let i=0;i<1200&&state(h).phase==='active';i+=16){run(h.sim,16);for(const m of [...state(h).mobs])if(h.sim.soldier(m.id)?.alive)die(h,m.id,second);}
 expect(state(h).phase).toBe('prepare');expect(h.sim.soldier(first)!.alive).toBe(true);for(const id of [first,second])expect(state(h).survivors[String(id)]!.points).toBe(5);clean(h);
});
test('combat bonuses and fatal-hit recovery are resolved for the player who owns them',async()=>{
 const {h,first,second}=await make();act(h,first,'ready');act(h,second,'ready');run(h.sim,128);
 const r=state(h),p=h.sim.soldier(second)!,mob=h.sim.soldier(r.mobs[0]!.id)!;
 r.survivors[String(first)]!.effects={};r.survivors[String(second)]!.effects={revive:1};
 h.sim.soldier(first)!.god=true;h.sim.soldier(first)!.x-=20;
 p.hp=1;p.spawnGuard=0;mob.x=p.x+1;mob.y=p.y;
 for(let i=0;i<64*5&&state(h).survivors[String(second)]!.revivesUsed===0;i++)run(h.sim,1);
 run(h.sim,16);expect(p.alive).toBe(true);expect(state(h).survivors[String(second)]!.revivesUsed).toBe(1);
 delete h.sim.soldier(first)!.god;die(h,first);expect(h.sim.soldier(first)!.alive).toBe(false);expect(state(h).phase).toBe('active');clean(h);
});
test('a survivor leaving does not reset the remaining player’s build or wave',async()=>{
 const {h,first,second}=await make();act(h,second,'talent','steady');h.sim.dispatch({type:'removeSoldier',id:first});run(h.sim,16);
 expect(screenFor(h.sim.state,second)!.tree!.points).toBe(2);expect(state(h).owner).toBe(second);clean(h);
});
test('a mid-wave arrival waits, then joins without replacing a teammate’s build',async()=>{
 const {h,first,second}=await make();h.sim.soldier(first)!.god=true;h.sim.soldier(second)!.god=true;
 act(h,first,'talent','constitution');act(h,first,'ready');act(h,second,'ready');run(h.sim,16);
 const third=h.sim.dispatch({type:'addSoldier',init:{name:'Cy',team:0,isBot:false}})!;run(h.sim,32);
 expect(state(h).survivors[String(third)]!.waiting).toBe(true);expect(h.sim.soldier(third)!.alive).toBe(false);
 expect(screenFor(h.sim.state,third)!.objective).toContain('next planning phase');
 const before=state(h).survivors[String(third)]!.points;act(h,third,'talent','steady');expect(state(h).survivors[String(third)]!.points).toBe(before);
 for(let i=0;i<1200&&state(h).phase==='active';i+=16){run(h.sim,16);for(const m of [...state(h).mobs])if(h.sim.soldier(m.id)?.alive)die(h,m.id,second);}
 expect(state(h).phase).toBe('prepare');expect(h.sim.soldier(third)!.alive).toBe(true);expect(state(h).survivors[String(third)]!.waiting).toBe(false);
 expect(state(h).survivors[String(first)]!.talents.constitution).toBe(1);clean(h);
});
test('the survivor cap admits four people and refuses a fifth',async()=>{
 const {h}=await make();for(const name of ['Cy','Di'])expect(h.sim.dispatch({type:'addSoldier',init:{name,team:0,isBot:false}})).toBeGreaterThanOrEqual(0);
 expect(h.sim.dispatch({type:'addSoldier',init:{name:'Extra',team:0,isBot:false}})).toBe(-1);clean(h);
});
test('a two-survivor snapshot retains private builds and deterministic director state',async()=>{
 const {h:a,first,second}=await make();act(a,first,'talent','constitution');act(a,second,'talent','steady');act(a,first,'ready');act(a,second,'ready');run(a.sim,96);
 const {h:b}=await make();b.sim.loadState(a.sim.snapshot());
 for(let i=0;i<192;i++){run(a.sim,1);run(b.sim,1);expect(a.sim.stateHash()).toBe(b.sim.stateHash());}clean(a);clean(b);
});
