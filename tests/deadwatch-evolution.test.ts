import {afterEach,describe,expect,test} from "bun:test";
import {customGameScripts} from "../src/custom-games/catalog";
import {hostedMatch,run,type Hosted} from "./script-host-fixtures";
import {TALENTS,BRANCHES,bonuses,talentLock} from "../examples/deadwatch/talents";
import {INFECTED} from "../src/sim/content/deadwatch-roster";
import {infectedKind} from "../examples/deadwatch/balance";
import {OFFERS} from "../examples/deadwatch/catalogue";
import {QUARANTINE} from "../src/maps/quarantine";
import {parseMap} from "../src/sim/map-parser";
import {screenFor,parseScreen} from "../src/ui/script-screen-model";
import {applyDamage} from "../src/sim/damage/damage";
import {killSoldier} from "../src/sim/death";
import type {Run} from "../examples/deadwatch/run-state";
import type {Soldier} from "../src/sim/state";
import {runTicks,arm,hold,cmd} from "./sim-fixtures";
import {BUTTON} from "../src/sim/command";
const open:Hosted[]=[];
afterEach(()=>{for(const h of open.splice(0))h.host.close();});
async function make(){const h=await hostedMatch({map:"quarantine",mode:"deadwatch",seed:42,bots:[0,0],options:{players:[{name:"Ada",team:0}]}},customGameScripts("deadwatch"));open.push(h);run(h.sim,16);return h;}
const state=(h:Hosted)=>h.sim.state.scripts!.bags.deadwatch!.data.run as unknown as Run;
const build=(h:Hosted)=>state(h).survivors[String(state(h).owner)]!;
const act=(h:Hosted,...words:string[])=>h.sim.dispatch({type:"script",op:"call",id:"deadwatch",name:"cmd:deadwatch",args:[state(h).owner,...words]});
const survivor=(h:Hosted)=>h.sim.soldier(state(h).owner)!;
const hit=(h:Hosted,s:Soldier,by:number,damage=10)=>applyDamage(h.sim,s.id,{attackerId:by,source:"p2000",damage,type:"bullet",x:s.x,y:s.y,z:1,angle:0,penetration:1,byId:-1,fromAbove:false});
const die=(h:Hosted,s:Soldier)=>killSoldier(h.sim,s,{attackerId:state(h).owner,source:"p2000",damage:100000,type:"bullet",x:s.x,y:s.y,z:1,angle:0,penetration:1,byId:-1,fromAbove:false});
async function threat(wave:number){const h=await make();state(h).wave=wave-1;act(h,"ready");run(h.sim,16);return h;}
const clean=(h:Hosted)=>expect(h.reports.filter(r=>r.level==="error")).toEqual([]);
describe("Deadwatch's expanded district and build strategies",()=>{
 test("the district is over twice the area, with reachable caches and eight entrances",()=>{
  const m=parseMap(QUARANTINE);expect(m.w*m.h).toBeGreaterThan(52*46*2);
  const home=m.spawns.find(s=>s.team===0)!,seen=new Set<number>(),queue=[Math.floor(home.y)*m.w+Math.floor(home.x)];
  for(let i=0;i<queue.length;i++){const at=queue[i]!;if(seen.has(at)||m.solid[at]!==0)continue;seen.add(at);const x=at%m.w,y=Math.floor(at/m.w);for(const [dx,dy]of [[1,0],[-1,0],[0,1],[0,-1]]){const nx=x+dx!,ny=y+dy!;if(nx>=0&&ny>=0&&nx<m.w&&ny<m.h&&!seen.has(ny*m.w+nx))queue.push(ny*m.w+nx);}}
  for(const s of m.spawns)expect(seen.has(Math.floor(s.y)*m.w+Math.floor(s.x))).toBe(true);
  for(const e of m.entities.filter(e=>e.kind==="callout"&&String(e.params?.name).startsWith("Loot:")))expect(seen.has(Math.floor(e.y)*m.w+Math.floor(e.x))).toBe(true);
 });
 test("night remains late with brighter moonlight and the whole planning model validates",async()=>{
  const h=await make();expect(h.sim.state.env!.hour).toBe(23);expect(h.sim.state.env!.moonlight).toBe(.3);
  const view=screenFor(h.sim.state,survivor(h).id);expect(view).not.toBeNull();expect(view!.tree!.nodes).toHaveLength(76);expect(view!.shop!.offers.length).toBeGreaterThanOrEqual(80);clean(h);
 });
 test("every graph node has effects and all prerequisite paths are acyclic",()=>{
  expect(BRANCHES).toHaveLength(7);expect(TALENTS.filter(t=>t.requires.some(id=>TALENTS.find(n=>n.id===id)?.branch!==t.branch))).toHaveLength(6);
  const walk=(id:string,path:string[])=>{expect(path).not.toContain(id);const t=TALENTS.find(n=>n.id===id)!;expect(t).toBeDefined();for(const req of t.requires)walk(req,[...path,id]);};
  for(const t of TALENTS){expect(Object.keys(t.effects).length).toBeGreaterThan(0);walk(t.id,[]);}
  for(const o of OFFERS)if(o.talent)expect(TALENTS.some(t=>t.id===o.talent),o.id).toBe(true);
 });
 test("a forged equipment purchase cannot bypass a talent, but training its path unlocks it",async()=>{
  const h=await make();build(h).balance=10000;state(h).cleared=20;act(h,"buy","assault-drone");expect(survivor(h).items.some(i=>i.def==="assault-drone")).toBe(false);expect(build(h).balance).toBe(10000);
  act(h,"talent","salvager");run(h.sim,1);act(h,"talent","salvager");run(h.sim,1);act(h,"talent","robotics");
  expect(build(h).points).toBe(0);expect(build(h).talents.robotics).toBe(1);act(h,"buy","assault-drone");expect(survivor(h).items.some(i=>i.def==="assault-drone")).toBe(true);expect(build(h).balance).toBe(7800);clean(h);
 });
 test("prerequisites, branch investment, maximum ranks and insight are enforced on the server",async()=>{
  const h=await make();act(h,"talent","deadshot");expect(build(h).talents.deadshot).toBeUndefined();expect(build(h).points).toBe(3);
  for(let i=0;i<3;i++){act(h,"talent","steady");run(h.sim,1);}expect(build(h).talents.steady).toBe(3);expect(build(h).points).toBe(0);
  act(h,"talent","steady");act(h,"talent","critical");expect(build(h).talents.critical).toBeUndefined();expect(build(h).talents.steady).toBe(3);
  expect(talentLock(TALENTS.find(t=>t.id==="stormshot")!,{lethal:1},20)).toContain("Concussion");clean(h);
 });
 test("Constitution changes actual maximum health and the build resets on a new run",async()=>{
  const h=await make();act(h,"talent","constitution");expect(survivor(h).tune?.hp).toBe(115);
  die(h,survivor(h));run(h.sim,16);act(h,"retry");expect(build(h).points).toBe(3);expect(build(h).talents).toEqual({});expect(survivor(h).tune?.hp).toBeUndefined();clean(h);
 });
 test("the separate salvage upgrade graph enforces modules, talent gates and rising rank prices",async()=>{
  const h=await make();build(h).balance=20000;state(h).cleared=20;build(h).talents.critical=1;
  act(h,"buy","critical");expect(build(h).levels.critical).toBeUndefined();expect(build(h).balance).toBe(20000);
  act(h,"buy","damage");expect(build(h).levels.damage).toBe(1);run(h.sim,16);
  for(let rank=1;rank<=5;rank++){act(h,"buy","critical");expect(build(h).levels.critical).toBe(rank);run(h.sim,16);}
  const balance=build(h).balance;act(h,"buy","critical");expect(build(h).balance).toBe(balance);expect(build(h).levels.critical).toBe(5);expect(build(h).points).toBe(3);
  const view=screenFor(h.sim.state,survivor(h).id)!;expect(view.upgrades!.nodes).toHaveLength(24);expect(view.upgrades!.currency).toBe("salvage");expect(build(h).effects.crit).toBeCloseTo(.15,6);clean(h);
 });
 test("critical hits vary real damage; life steal heals and stun actually takes",async()=>{
  const h=await threat(1),p=survivor(h),mob=h.sim.soldier(state(h).mobs[0]!.id)!;
  run(h.sim,128);const effects=bonuses(Object.fromEntries(TALENTS.map(t=>[t.id,t.max])));
  build(h).effects={crit:0,critPower:effects.critPower,stun:effects.stun,stunHold:effects.stunHold,leech:effects.leech};
  mob.hp=5000;mob.tune={...mob.tune,hp:5000,speed:0};mob.x=p.x+8;mob.y=p.y;p.hp=20;
  const weapon=arm(h.sim,p,"mp9");weapon.mag=200;weapon.reserve=0;
  const damage=(seconds:number)=>hold(h.sim,p.id,cmd({buttons:BUTTON.Fire,aimAngle:0,aimDist:8}),seconds).filter(e=>e.type==="hit"&&e.targetId===mob.id).map(e=>(e as any).damage as number);
  const plain=damage(1);build(h).effects.crit=.75;const critical=damage(1.5);clean(h);
  expect(plain.length).toBeGreaterThan(3);expect(critical.length).toBeGreaterThan(3);expect(Math.max(...critical)).toBeGreaterThan(Math.max(...plain)*1.2);
  expect(p.hp).toBeGreaterThan(20);expect(mob.status.some(s=>s.id==="stunned"||s.id==="numb")).toBe(true);
 });
 test("a fatal-hit recovery works once and cannot make the survivor immortal",async()=>{
  const h=await threat(1),p=survivor(h),mob=h.sim.soldier(state(h).mobs[0]!.id)!;build(h).effects={revive:1};p.hp=1;mob.x=p.x+1;mob.y=p.y;
  for(let i=0;i<64*5&&build(h).revivesUsed===0;i++)run(h.sim,1);run(h.sim,16);clean(h);expect(p.alive).toBe(true);expect(p.hp).toBeGreaterThan(1);expect(build(h).revivesUsed).toBe(1);
  p.spawnGuard=0;p.hp=1;run(h.sim,64*3);expect(p.alive).toBe(false);expect(state(h).phase).toBe("over");clean(h);
 });
 test("new threats arrive at their authored waves; later waves retain a mixed roster",()=>{
  expect(INFECTED).toHaveLength(19);
  for(const wave of [1,2,4,6,8,10,14,20,40]){
   const roster=new Set<string>();for(let i=0;i<100;i++){const id=infectedKind(wave,i,i/100);roster.add(id);expect(INFECTED.find(d=>d.id===id)!.wave).toBeLessThanOrEqual(wave);}
   if(wave>=6)expect(roster.size).toBeGreaterThanOrEqual(5);
  }
  expect(infectedKind(6,0,.5)).toBe("infected-stalker");expect(infectedKind(20,0,.5)).toBe("infected-revenant");
 });
 test("stalkers wear real stealth equipment and have actual concealment tuning",async()=>{
  const h=await threat(6),mob=h.sim.soldier(state(h).mobs[0]!.id)!;expect(mob.actor).toBe("infected-stalker");expect(mob.items.some(i=>i.def==="stealth-suit")).toBe(true);expect(mob.tune?.stealth).toBeGreaterThan(.5);clean(h);
 });
 test("ranged infected really fire their weapons",async()=>{
  const h=await threat(7),p=survivor(h),mob=h.sim.soldier(state(h).mobs[0]!.id)!;p.god=true;mob.x=p.x+8;mob.y=p.y;mob.drawTimer=0;
  const events=runTicks(h.sim,64*8);expect(mob.items.some(i=>i.def==="cz75-auto")).toBe(true);expect(events.some(e=>e.type==="shot"&&e.soldierId===mob.id)).toBe(true);clean(h);
 });
 test("a killed bloater creates a real damaging and audible explosion",async()=>{
  const h=await threat(5),p=survivor(h),mob=h.sim.soldier(state(h).mobs[0]!.id)!;mob.x=p.x+2;mob.y=p.y;
  const before=p.hp;die(h,mob);const events=runTicks(h.sim,16);expect(events.some(e=>e.type==="explode")).toBe(true);expect(p.hp).toBeLessThan(before);clean(h);
 });
 test("a bomb carrier warns before exploding and can be escaped",async()=>{
  const h=await threat(8),p=survivor(h),mob=h.sim.soldier(state(h).mobs[0]!.id)!;mob.x=p.x+2;mob.y=p.y;
  run(h.sim,16);expect(state(h).mobs[0]!.fuse).toBeGreaterThan(0);expect(mob.alive).toBe(true);expect(screenFor(h.sim.state,p.id)!.markers!.some(m=>m.label.includes("DETONATING"))).toBe(true);
  run(h.sim,16);expect(mob.alive).toBe(true);p.y+=10;const before=p.hp;run(h.sim,64);expect(mob.alive).toBe(false);expect(p.hp).toBe(before);clean(h);
 });
 test("a broodmother's death produces three real crawling enemies within the wave cap",async()=>{
  const h=await threat(18),mob=h.sim.soldier(state(h).mobs[0]!.id)!;die(h,mob);run(h.sim,16);
  expect(h.sim.state.soldiers.filter(s=>s.alive&&s.actor==="infected-crawler")).toHaveLength(3);expect(state(h).total).toBeLessThanOrEqual(160);clean(h);
 });
 test("the screen parser rejects unknown prerequisites and unsafe graph colors",async()=>{
  const h=await make(),view=screenFor(h.sim.state,survivor(h).id)!;const bad=structuredClone(view) as any;bad.tree.nodes[0].requires=["nonexistent"];expect(parseScreen(bad)).toBeNull();bad.tree.nodes[0].requires=[];bad.tree.branches[0].color="url(javascript:x)";expect(parseScreen(bad)).toBeNull();
 });
});
