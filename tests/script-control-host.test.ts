import { expect, test } from "bun:test";
import { mapById } from "../src/maps";
import { loopback } from "../src/net/loopback";
import type { ClientMessage, ServerMessage } from "../src/net/protocol";
import { ScriptHost } from "../src/script/host/host";
import { MatchServer } from "../src/server/match-server";
import { canSee } from "../src/sim/perception/sight";
import { viewSeesSoldier, playerView } from "../src/sim/perception/player";
import { playReplay, ReplayRecorder, type ReplayRecipe } from "../src/sim/replay";
import { openDoor, placeDoor, shutDoor } from "../src/sim/doors/door";
import { hostOn, hostedMatch, NONE, run, source } from "./script-host-fixtures";
import { addAt, arm, rangeSim } from "./sim-fixtures";

const recipe: ReplayRecipe = { mode:"tdm",map:"dust-yard",bots:[2,2],seed:941 };

test("registered commands pass playerAction; names, inventories, money and rules use validated proposals", async () => {
  const sim = rangeSim(); const s = addAt(sim, 5, 4); arm(sim, s, "carbine");
  const h = await hostOn(sim, [source("author", `import {command,hook,players,rules,store,defineRule} from 'scrim';
    const rate=defineRule('demo.rate',{value:1,min:0,max:10});
    hook('beforePlayerAction',p=>p.action==='blocked'?null:undefined);
    hook('beforeNameChange',()=>({to:'Renamed'}));
    hook('beforeInventoryChange',()=>null);
    hook('beforeMoneyChange',()=>({to:42}));
    hook('beforeRuleChange',p=>({value:JSON.stringify(p.name==='demo.rate'?3:8)}));
    command('exercise',()=>{ const p=players.all()[0]; p.rename('requested'); p.money=99;
      store.set('given',p.give('ak47')); p.strip(); rules.set('botRespawnDelay',4); rate.set(2); });
    command('blocked',()=>store.set('blocked',true));`)]);
  try {
    const items = s.items.map(i=>i.uid);
    expect(h.host.runCommand("exercise",[])).toBe(true);
    expect([s.name,s.money,sim.rules.botRespawnDelay]).toEqual(["Renamed",42,8]);
    const bag = sim.state.scripts!.bags.author!;
    expect(bag.data.given).toBe(false); expect(s.items.map(i=>i.uid)).toEqual(items);
    expect(bag.host!.rules["demo.rate"]).toBe(3);
    h.host.runCommand("blocked",[]); expect(bag.data.blocked).toBeUndefined(); expect(h.reports.filter(r=>r.level!=="info")).toEqual([]);
  } finally { h.host.close(); }
});

test("query hooks hide bodies for the server filter and cannot mutate state, draw dice or start I/O", async () => {
  const sim = rangeSim(); const a = addAt(sim, 5, 4); const b = addAt(sim, 7, 4,{team:1});
  const h = await hostOn(sim, [source("visibility", `import {hook,store,dice,players,database,fetch,onFetch} from 'scrim';
    onFetch('x',()=>{});
    hook('beforeVisibilityCheck',()=>{for(const f of [()=>store.set('bad',true),()=>dice.random(),()=>players.all()[0].hp=1,()=>database.query('select 1'),()=>fetch('https://example.com','x')]) {
      try{f();throw Error('write allowed');}catch(e){if(!String(e).includes('not allowed inside visibilityCheck'))throw e;}
    } return null; });`)]);
  try {
    const hash = sim.stateHash(); expect(canSee(sim,a,b)).toBe(false);
    // An actual player body filter goes through the same hook.
    const v = playerView(sim, a.id);
    expect(viewSeesSoldier(sim,v,b)).toBe(false);
    expect(sim.stateHash()).toBe(hash); expect(h.reports.filter(r=>r.level!=="info")).toEqual([]);
  } finally { h.host.close(); }
});

test("mapTrigger fires for authored/script zone crossings and ignores cancellation", async () => {
  const sim = rangeSim(); const s = addAt(sim,5,4);
  const h = await hostOn(sim, [source("zones", `import {hook,world,store} from 'scrim';
    world.zone('pad',{x:5,y:4,r:1});
    hook('afterMapTrigger',p=>{store.set(p.phase,p.trigger);return null;});`)]);
  try {
    sim.step(NONE); expect(sim.state.scripts!.bags.zones!.data.enter).toBe("script:pad");
    s.x=8; sim.world.touch(s); sim.step(NONE);
    expect(sim.state.scripts!.bags.zones!.data.leave).toBe("script:pad");
  } finally { h.host.close(); }
});

test("door changes are refused before tile/open changes", () => {
  const sim=rangeSim(); const s=addAt(sim,5,4);
  const d=placeDoor(sim,{kind:"door",x:8,y:4,angle:0,params:{locked:false}});
  const off=sim.hooks.doorStateChange.add(()=>null);
  openDoor(sim,s,d); expect(d.open).toBe(false); expect(sim.map.isSolid(d.tx,d.ty)).toBe(true); off();
  openDoor(sim,s,d); expect(d.open).toBe(true);
  sim.hooks.doorStateChange.add(()=>null); shutDoor(sim,s,d); expect(d.open).toBe(true);
});

test("new hook failures preserve the proposal and use the usual script failure budget", async () => {
  const sim=rangeSim(); const s=addAt(sim,5,4);
  const h=await hostOn(sim,[source("bad-control",`import {hook} from 'scrim'; hook('beforeMove',()=>{throw Error('broken move');});`)],{maxErrors:2});
  try {
    run(sim,3); expect(sim.state.scripts!.bags["bad-control"]!.host!.off).toBe("2 failures");
    expect(h.lines().filter(l=>l.includes("broken move"))).toHaveLength(2); expect(s.alive).toBe(true);
  } finally { h.host.close(); }
});

test("server hooks run at admission, ready, spectator request, and graceful close; refusal allocates no valid seat", async () => {
  const server=new MatchServer({mode:"tdm",map:mapById("dust-yard"),bots:[1,1],seed:7});
  const reports:string[]=[];
  const host=new ScriptHost([source("lifecycle",`import {hook,log} from 'scrim';
    hook('beforeConnectAttempt',p=>{log('attempt:'+p.name);return p.name==='blocked'?null:undefined;});
    hook('afterClientReady',p=>log('ready:'+p.seatId));
    hook('beforeSpectatorTargetChange',()=>null);
    hook('beforeServerStop',p=>log('stopping:'+p.reason));`)],{report:r=>reports.push(r.text)});
  await host.attachTo(server);
  try {
    const denied=loopback<ClientMessage,ServerMessage>();
    const bad=server.connect(denied.server,{name:"blocked",waiting:true});
    expect(bad.id).toBe(-1); expect(server.clients).toBe(0); expect(denied.client.open).toBe(false);
    const link=loopback<ClientMessage,ServerMessage>();
    const accepted=server.connect(link.server,{soldier:server.sim.state.soldiers[0]!.id,name:"Ada"});
    expect(server.clients).toBe(1);
    const before=accepted.watch!; link.client.send({t:"watch",follow:1,free:true});
    expect(accepted.watch).toEqual(before);
    server.close({code:1000,reason:"test done"});
    expect(reports.filter(r=>!r.startsWith("loaded ("))).toEqual(["attempt:blocked","attempt:Ada",`ready:${accepted.id}`,"stopping:test done"]);
  } finally {server.close();host.close();}
});

const code=`import {hook,players,store,timer,every} from 'scrim';
 hook('beforeBotAction',p=>({moveX:p.moveX*0.8}));
 hook('beforeMove',p=>({moveY:p.moveY*0.9}));
 hook('beforeHitApply',p=>({damage:p.damage*0.8}));
 hook('beforeAmmoChange',p=>p.reason==='fire'?{mag:p.mag+1}:undefined);
 hook('beforeScoreChange',p=>({to:p.to+1}));
 hook('afterTileChange',()=>store.set('tiles',(store.get('tiles')??0)+1));
 timer('name',()=>{const p=players.all()[0];if(p)p.rename('Persistent');}); every(1,'name');
 hook('beforeNameChange',p=>({to:p.to}));`;

test("new control hooks replay exactly and resume identically from a snapshot", async () => {
  const a=await hostedMatch(recipe,[source("new-hooks",code)]);
  const b=await hostedMatch(recipe,[source("new-hooks",code)]);
  try {
    const recorder=new ReplayRecorder(a.sim,recipe);
    for(let i=0;i<300;i++){a.sim.step(NONE);recorder.record(NONE);}
    b.sim.loadState(a.sim.snapshot());
    for(let i=0;i<200;i++){a.sim.step(NONE);recorder.record(NONE);b.sim.step(NONE);}
    expect(b.sim.stateHash()).toBe(a.sim.stateHash());
    const replay=recorder.replay(); const resolve=await ScriptHost.resolver(replay.scripts!);
    expect(playReplay(replay,mapById,undefined,resolve)).toMatchObject({ok:true,final:replay.final});
    expect(a.reports.filter(r=>r.level!=="info")).toEqual([]); expect(b.reports.filter(r=>r.level!=="info")).toEqual([]);
  } finally {a.host.close();b.host.close();}
});

test("client visibility queries cannot spend the simulation hooks' tick budget", async () => {
  const src=source("query-budget",`import {hook,store} from 'scrim';
    hook('beforeVisibilityCheck',p=>{let n=0;for(let i=0;i<300;i++)n+=i;return {visible:p.visible&&n>0};});
    hook('afterStep',()=>store.set('ticks',(store.get('ticks')??0)+1));`);
  const a=await hostedMatch(recipe,[src]),b=await hostedMatch(recipe,[src]);
  try {
    for(let t=0;t<5;t++){
      const [one,two]=a.sim.state.soldiers;
      for(let q=0;q<80;q++)canSee(a.sim,one!,two!);
      a.sim.step(NONE);b.sim.step(NONE);
      expect(a.sim.stateHash()).toBe(b.sim.stateHash());
    }
    expect(a.reports.filter(r=>r.level!=="info")).toEqual([]);
  } finally {a.host.close();b.host.close();}
});

test("clientReady fires once after a waiting client completes admission", async () => {
  const server=new MatchServer({mode:"tdm",map:mapById("dust-yard"),bots:[1,1],seed:8});
  const seen:number[]=[];server.sim.hooks.clientReady.add((_c,p)=>{seen.push(p.seatId);});
  const link=loopback<ClientMessage,ServerMessage>();const seat=server.connect(link.server,{waiting:true,name:"Loading"});
  expect(seen).toEqual([]);link.client.send({t:"ready",watch:true});expect(seen).toEqual([seat.id]);
  link.client.send({t:"ready",watch:true});expect(seen).toEqual([seat.id]);server.close();
});

test("the shipped control-hooks example loads, schedules its reminder and handles real movement", async () => {
  const { example }=await import("./script-host-fixtures");
  const h=await hostedMatch(recipe,[example("control-hooks.ts")]);
  try {
    run(h.sim,200);
    const bag=h.sim.state.scripts!.bags["control-hooks"]!;
    expect(bag.host!.timers[0]!.every).toBe(60*64);
    expect(bag.data.crossings).toBeGreaterThan(0);
    expect(h.reports.filter(r=>r.level!=="info")).toEqual([]);
  } finally {h.host.close();}
});
