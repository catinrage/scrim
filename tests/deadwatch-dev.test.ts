import {afterEach,describe,expect,test} from 'bun:test';
import {customGameScripts} from '../src/custom-games/catalog';
import {ScriptHost} from '../src/script/host/host';
import {applyDamage} from '../src/sim/damage/damage';
import type {DamageInfo,DamageTypeId} from '../src/sim/damage/types';
import {killSoldier} from '../src/sim/death';
import {hpMax} from '../src/sim/scripts/tune';
import {playReplay,ReplayRecorder} from '../src/sim/replay';
import {mapById} from '../src/maps';
import {screenFor} from '../src/ui/script-screen-model';
import {TALENTS} from '../examples/deadwatch/talents';
import {UPGRADE_NODES} from '../examples/deadwatch/upgrades';
import {consoleServer} from './server-console-fixtures';
import {hostedMatch,run,type Hosted} from './script-host-fixtures';

const hosts:ScriptHost[]=[];
afterEach(()=>{for(const host of hosts.splice(0))host.close();});
const recipe={map:'quarantine',mode:'deadwatch',seed:42,bots:[0,0],options:{players:[{name:'Ada',team:0}]}};
const state=(h:Hosted)=>h.sim.state.scripts!.bags.deadwatch!.data.run as any;
const survivor=(h:Hosted,id=state(h).owner)=>state(h).survivors[String(id)];
async function match(){const h=await hostedMatch(recipe,customGameScripts('deadwatch'));hosts.push(h.host);run(h.sim,16);return h;}
function cheat(h:Hosted,args:string[],id=state(h).owner){h.sim.dispatch({type:'script',op:'call',id:'deadwatch',name:'cmd:dwdev',args:[id,...args]});expect(h.reports.filter(r=>r.level==='error')).toEqual([]);}
function act(h:Hosted,...args:string[]){h.sim.dispatch({type:'script',op:'call',id:'deadwatch',name:'cmd:deadwatch',args:[state(h).owner,...args]});}
function info(h:Hosted,id:number,type:DamageTypeId='bullet'):DamageInfo{
 const s=h.sim.soldier(id)!;
 return {attackerId:-1,source:'script:dev-test',damage:10,type,x:s.x,y:s.y,z:1,angle:0,penetration:1,byId:-1,fromAbove:false};
}
function hurt(h:Hosted,id:number,type:DamageTypeId='bullet'){const p=h.sim.soldier(id)!;p.spawnGuard=0;applyDamage(h.sim,id,info(h,id,type));}

describe('Deadwatch server development mode',()=>{
 test('normal runs reject cheats and chat cannot enable development mode',async()=>{
  const h=await match(),id=state(h).owner;
  expect(h.host.ruleNow('deadwatch.dev')).toBe(false);
  for(const args of [['salvage','100000'],['insight','100'],['god','on'],['talents'],['upgrades'],['build'],['on']])cheat(h,args);
  expect(survivor(h)).toMatchObject({balance:300,points:3,earned:0});expect(survivor(h).devGod).toBeUndefined();
  expect(survivor(h).talents).toEqual({});expect(survivor(h).levels).toEqual({});
  expect(h.host.ruleNow('deadwatch.dev')).toBe(false);hurt(h,id);expect(h.sim.soldier(id)!.hp).toBeLessThan(100);
 });
 test('the full talent grant unlocks every rank and trains actual Operatives without charging or stacking',async()=>{
  const h=await match(),id=state(h).owner,p=h.sim.soldier(id)!;h.host.setRule('deadwatch.dev',true);
  cheat(h,['salvage','10000']);act(h,'squad','hire');run(h.sim,16);
  const unit=h.sim.soldier(state(h).operatives[0].id)!;expect(hpMax(unit)).toBe(100);
  cheat(h,['talents',String(id)]);expect(survivor(h).talents).toEqual({});
  cheat(h,['talents']);
  expect(survivor(h).talents).toEqual(Object.fromEntries(TALENTS.map(t=>[t.id,t.max])));
  expect(survivor(h)).toMatchObject({balance:300,points:3,levels:{},earned:0});
  expect(hpMax(p)).toBeGreaterThan(100);expect(p.hp).toBe(hpMax(p));
  const view=screenFor(h.sim.state,id)!;expect(view.tree!.nodes.every(n=>n.rank===n.max)).toBe(true);
  expect(view.shop!.offers.find(o=>o.id==='builder-kit')!.locked).not.toContain('Requires');
  const max=hpMax(p),effects={...survivor(h).effects};p.hp=50;cheat(h,['talents']);
  expect(hpMax(p)).toBe(max);expect(p.hp).toBe(50);expect(survivor(h).effects).toEqual(effects);
  run(h.sim,16);expect(hpMax(unit)).toBe(200);expect(unit.hp).toBe(200);expect(unit.tune!.dealt).toBeCloseTo(1.65);
 });
 test('the full upgrade grant applies all modules at rank five without spending or changing ammunition',async()=>{
  const h=await match(),id=state(h).owner,p=h.sim.soldier(id)!;h.host.setRule('deadwatch.dev',true);
  const ammo=p.items.map(i=>[i.uid,i.mag,i.reserve]);cheat(h,['upgrades','all']);expect(survivor(h).levels).toEqual({});
  cheat(h,['upgrades']);
  expect(survivor(h).levels).toEqual(Object.fromEntries(UPGRADE_NODES.map(n=>[n.id,5])));
  expect(survivor(h)).toMatchObject({balance:300,points:3,talents:{},earned:0});
  expect(hpMax(p)).toBe(225);expect(p.hp).toBe(225);expect(p.tune!.dealt).toBeCloseTo(1.6);
  expect(p.items.map(i=>[i.uid,i.mag,i.reserve])).toEqual(ammo);
  expect(screenFor(h.sim.state,id)!.upgrades!.nodes.every(n=>n.rank===5)).toBe(true);
  const effects={...survivor(h).effects};p.hp=150;cheat(h,['upgrades']);
  expect(hpMax(p)).toBe(225);expect(p.hp).toBe(150);expect(survivor(h).effects).toEqual(effects);
 });
 test('grants stay private, preserve prerequisites, and reject malformed or targeted amounts',async()=>{
  const h=await match(),id=state(h).owner,other=h.sim.dispatch({type:'addSoldier',init:{name:'Cy',team:0,isBot:false}}) as number;
  run(h.sim,16);expect(h.host.setRule('deadwatch.dev',true)).toBe(true);
  survivor(h).effects.salvage=.5;
  cheat(h,['salvage','100000']);cheat(h,['insight','100']);
  expect(survivor(h)).toMatchObject({balance:100300,points:103,earned:0});
  expect(survivor(h,other)).toMatchObject({balance:300,points:3});
  expect(screenFor(h.sim.state,id)).toMatchObject({balance:100300,tree:{points:103}});
  act(h,'buy','builder-kit');expect(h.sim.soldier(id)!.items.some(i=>i.def==='builder-kit')).toBe(false);
  act(h,'talent','constitution');expect(survivor(h).talents.constitution).toBe(1);expect(survivor(h).points).toBe(102);
  const before=survivor(h).balance,points=survivor(h).points;
  for(const value of ['-1','0','1.5','NaN','Infinity','1e5','9007199254740992','1000001']){
   cheat(h,['salvage',value]);cheat(h,['insight',value]);
  }
  cheat(h,['salvage','10',String(other)]);cheat(h,['insight','10',String(other)]);cheat(h,['god','on',String(other)]);
  expect(survivor(h).balance).toBe(before);expect(survivor(h).points).toBe(points);expect(survivor(h).devGod).toBeUndefined();
  cheat(h,['salvage','999999']);cheat(h,['insight','1000000']);
  expect(survivor(h)).toMatchObject({balance:999999,points:1000000,earned:0});
 });
 test('invincibility heals and stops real damage and death for its caller alone; off revokes it immediately',async()=>{
  const h=await match(),id=state(h).owner,p=h.sim.soldier(id)!,other=h.sim.dispatch({type:'addSoldier',init:{name:'Cy',team:0,isBot:false}}) as number;
  run(h.sim,16);h.host.setRule('deadwatch.dev',true);p.hp=25;p.armour=50;
  cheat(h,['god','on']);expect(p.hp).toBe(100);
  for(const type of ['bullet','melee','explosive','fire','electric'] as const)hurt(h,id,type);
  expect([p.hp,p.armour,p.alive]).toEqual([100,50,true]);
  killSoldier(h.sim,p,info(h,id));expect(p.alive).toBe(true);hurt(h,other);expect(h.sim.soldier(other)!.hp).toBeLessThan(100);
  cheat(h,['god','off']);hurt(h,id);expect(p.hp).toBeLessThan(100);
  cheat(h,['god']);expect(survivor(h).devGod).toBe(true);expect(p.hp).toBe(100);
  h.host.setRule('deadwatch.dev',false);expect(survivor(h).devGod).toBeUndefined();hurt(h,id);expect(p.hp).toBeLessThan(100);
  const before=p.hp;h.host.setRule('deadwatch.dev',true);hurt(h,id);expect(p.hp).toBeLessThan(before);
 });
 test('retry resets gifts and invincibility while waiting or dead players cannot use cheats',async()=>{
  const h=await match(),id=state(h).owner,p=h.sim.soldier(id)!;h.host.setRule('deadwatch.dev',true);
  cheat(h,['salvage','100000']);cheat(h,['insight','100']);cheat(h,['god','on']);
  survivor(h).waiting=true;cheat(h,['salvage','100']);expect(survivor(h).balance).toBe(100300);survivor(h).waiting=false;
  cheat(h,['build']);survivor(h).revivesUsed=survivor(h).effects.revive??0;
  cheat(h,['god','off']);p.hp=0;killSoldier(h.sim,p,info(h,id));run(h.sim,16);expect(state(h).phase).toBe('over');
  const before=survivor(h).points;cheat(h,['insight','1']);cheat(h,['god','on']);expect(survivor(h).points).toBe(before);expect(p.alive).toBe(false);
  act(h,'retry');run(h.sim,16);expect(survivor(h)).toMatchObject({balance:300,points:3});expect(survivor(h).devGod).toBeUndefined();
  expect(survivor(h).talents).toEqual({});expect(survivor(h).levels).toEqual({});expect(hpMax(p)).toBe(100);
  survivor(h).waiting=true;cheat(h,['build']);expect(survivor(h).talents).toEqual({});expect(survivor(h).levels).toEqual({});survivor(h).waiting=false;
  hurt(h,id);expect(p.hp).toBeLessThan(100);
 });
 test('the actual server rejects guest activation and authenticates each private chat cheat',async()=>{
  const host=new ScriptHost(customGameScripts('deadwatch'));hosts.push(host);await host.ready();
  const w=consoleServer({mode:'deadwatch',map:'quarantine',bots:'0v0',maxPlayers:4},{scripts:host});
  const a=w.join('Ada'),b=w.join('Cy');w.pass(.25);
  expect(a.console('deadwatch.dev on').map(l=>l.text).join(' ')).toContain('only the server');
  expect(host.ruleNow('deadwatch.dev')).toBe(false);
  a.send({t:'act',tick:w.dedicated.match.sim.state.tick,seq:100,action:{type:'script',op:'call',id:'deadwatch',name:'rule:deadwatch.dev',args:[true]}});
  w.pass(.25);expect(host.ruleNow('deadwatch.dev')).toBe(false);
  a.send({t:'chat',text:'!dwdev on'});w.pass(.25);expect(host.ruleNow('deadwatch.dev')).toBe(false);
  expect(a.console('deadwatch.dev on','sesame').map(l=>l.text).join(' ')).toContain('true');
  b.send({t:'chat',text:'!dwdev salvage 12345'});w.pass(.25);
  const r=w.dedicated.match.sim.state.scripts!.bags.deadwatch!.data.run as any;
  const ada=w.dedicated.match.sim.state.soldiers.find(s=>s.name==='Ada')!,cy=w.dedicated.match.sim.state.soldiers.find(s=>s.name==='Cy')!;
  expect(r.survivors[String(ada.id)].balance).toBe(300);expect(r.survivors[String(cy.id)].balance).toBe(12645);
  b.send({t:'chat',text:'!dwdev build'});w.pass(.25);
  const maxed=w.dedicated.match.sim.state.scripts!.bags.deadwatch!.data.run as any;
  expect(maxed.survivors[String(ada.id)]).toMatchObject({talents:{},levels:{}});
  expect(maxed.survivors[String(cy.id)].talents).toEqual(Object.fromEntries(TALENTS.map(t=>[t.id,t.max])));
  expect(maxed.survivors[String(cy.id)].levels).toEqual(Object.fromEntries(UPGRADE_NODES.map(n=>[n.id,5])));
  expect(maxed.survivors[String(cy.id)]).toMatchObject({balance:12645,points:3});
  expect(a.closed()).toBeNull();expect(b.closed()).toBeNull();
 });
 test('cheat activation, grants and invincibility replay from recorded script actions',async()=>{
  const h=await hostedMatch(recipe,customGameScripts('deadwatch'));hosts.push(h.host);const recorder=new ReplayRecorder(h.sim,recipe);
  for(let i=0;i<192;i++){
   if(i===16){h.host.setRule('deadwatch.dev',true);cheat(h,['salvage','100000']);cheat(h,['insight','100']);cheat(h,['build']);cheat(h,['god','on']);act(h,'ready');}
   if(i===128)h.host.setRule('deadwatch.dev',false);
   h.sim.step(new Map());recorder.record(new Map());
  }
  const replay=recorder.replay(),resolver=await ScriptHost.resolver(replay.scripts!);
  expect(playReplay(replay,mapById,undefined,resolver)).toMatchObject({ok:true,differsAt:-1});
 });
});
