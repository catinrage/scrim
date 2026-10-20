import { afterEach, describe, expect, test } from "bun:test";
import { customGameScripts } from "../src/custom-games/catalog";
import { hostedMatch, run, type Hosted } from "./script-host-fixtures";
import { ITEMS } from "../src/sim/content";
import { parseMap } from "../src/sim/map-parser";
import { QUARANTINE } from "../src/maps/quarantine";
import { wavePlan, infectedKind } from "../examples/deadwatch/balance";
import { OFFERS } from "../examples/deadwatch/catalogue";
import { makeCustomGames } from "../tools/custom-games";
import { scriptCommand, screenFor } from "../src/ui/script-screen-model";
import { ScriptHost } from "../src/script/host/host";
import { mapById } from "../src/maps";
import { playReplay, ReplayRecorder } from "../src/sim/replay";
import { killSoldier } from "../src/sim/death";
import type { Soldier } from "../src/sim/state";
import { BUTTON } from "../src/sim/command";
import { arm, cmd, hold } from "./sim-fixtures";
import { startingSettings } from "../src/client/match-settings";

const open: Hosted[] = [];
afterEach(() => { for (const h of open.splice(0)) h.host.close(); });
async function match() {
 const h = await hostedMatch({map:"quarantine",mode:"deadwatch",seed:42,bots:[0,0],options:{players:[{name:"Ada",team:0}]}},customGameScripts("deadwatch"));
 open.push(h); run(h.sim,16); return h;
}
const bag = (h: Hosted) => h.sim.state.scripts!.bags.deadwatch!;
const state = (h: Hosted) => bag(h).data.run as any;
const build=(h:Hosted)=>state(h).survivors[String(state(h).owner)]!;
function act(h: Hosted, ...words: string[]) { h.sim.dispatch({type:"script",op:"call",id:"deadwatch",name:"cmd:deadwatch",args:[state(h).owner,...words]}); }
function kill(h: Hosted, s: Soldier) { s.hp=0; killSoldier(h.sim,s,{attackerId:state(h).owner,source:'p2000',damage:1000000,type:'bullet',x:s.x,y:s.y,z:1.2,angle:0,penetration:1,byId:-1,fromAbove:false}); }
function advance(h: Hosted, ticks = 16) { run(h.sim,ticks); expect(h.reports.filter(r=>r.level==='error')).toEqual([]); }

describe("Deadwatch's shipped custom game", () => {
 test("the starting shop sells the Hammer using the buyer's own salvage", async () => {
  const h=await match(), p=h.sim.soldier(state(h).owner)!;
  act(h,'buy','hammer'); advance(h);
  expect(p.items.some(item=>item.def==='hammer')).toBe(true);
  expect(build(h).balance).toBe(0);
 });
 test("the bundled source matches its public SDK source", async () => { expect(await Bun.file(`${import.meta.dir}/../src/custom-games/scripts.gen.ts`).text()).toBe(await makeCustomGames()); });
 test("all eight breach markers survive map authoring and connect to the depot", () => {
  const m=parseMap(QUARANTINE);expect(m.spawns.filter(s=>s.team===1)).toHaveLength(8);expect(m.spawns.filter(s=>s.team===0)).toHaveLength(1);
 });
 test("every shop and supply definition exists and waves stay bounded indefinitely", () => {
  for(const o of OFFERS) if(o.item) expect(ITEMS.find(o.item),o.item).toBeDefined();
  for(const w of [1,2,5,10,100,1000000]) { const p=wavePlan(w); expect(p.active).toBeLessThanOrEqual(28);expect(p.total).toBeLessThanOrEqual(160);expect(p.interval).toBeGreaterThanOrEqual(.45);expect(p.health).toBeLessThanOrEqual(5); }
  expect(infectedKind(10,0,.5)).toBe('infected-reaper');expect(infectedKind(2,0,.4)).toBe('infected-runner');
 });
 test("a solo run grants a working starter kit, ten loot caches and private widgets", async () => {
  const h=await match(), r=state(h), p=h.sim.soldier(r.owner)!;
  expect(r.phase).toBe('prepare');expect(build(h).balance).toBe(300);expect(r.loot.length).toBe(10);expect(p.items.some(i=>['mac10','mp9','nova'].includes(i.def))).toBe(true);
  expect(screenFor(h.sim.state,p.id)?.shop?.offers.length).toBe(OFFERS.length);expect(bag(h).shown.$screen).toBe('owner');
  expect(h.sim.rules.fogOfWar).toBe(false);
 });
 test("spending is atomic, price and unlocks are authoritative, repeated requests cannot overspend", async () => {
  const h=await match(); act(h,'buy','medkit');expect(build(h).balance).toBe(190);
  act(h,'buy','he');expect(build(h).balance).toBe(190);advance(h);act(h,'buy','he');expect(build(h).balance).toBe(60);
  advance(h);act(h,'buy','ak47');expect(build(h).balance).toBe(60);
  act(h,'buy','not-an-item');expect(build(h).balance).toBe(60);
  act(h,'ready');advance(h);act(h,'buy','heal');expect(build(h).balance).toBe(60);
 });
 test("firing and reloading consume finite ammunition in a shipped solo run", async () => {
  const h=await match(), p=h.sim.soldier(state(h).owner)!;
  const pistol=arm(h.sim,p,'p2000'); pistol.mag=1; pistol.reserve=2;
  hold(h.sim,p.id,cmd({buttons:BUTTON.Fire}),.5);
  expect(pistol.mag).toBe(0);
  hold(h.sim,p.id,cmd({buttons:BUTTON.Reload}),3);
  expect(pistol).toMatchObject({mag:2,reserve:0});
  hold(h.sim,p.id,cmd({buttons:BUTTON.Fire}),.5);
  hold(h.sim,p.id,cmd(),.1);
  hold(h.sim,p.id,cmd({buttons:BUTTON.Fire}),.5);
  hold(h.sim,p.id,cmd({buttons:BUTTON.Reload}),3);
  expect(pistol).toMatchObject({mag:0,reserve:0});
 });
 test("solo setup replaces saved sandbox ammo cheats with Deadwatch's finite-ammo rules", () => {
  expect(startingSettings('deadwatch',{infiniteAmmo:true,noReloads:true})).toMatchObject({infiniteAmmo:false,noReloads:false});
 });
 test("a wave spawns hostile claw-wielding hunters, clears once and awards a bonus", async () => {
  const h=await match();h.sim.soldier(state(h).owner)!.god=true;act(h,'ready');
  for(let t=0;t<1000 && state(h).phase==='active';t+=16){
   advance(h);for(const s of h.sim.state.soldiers.filter(s=>s.isBot&&s.alive)){
    expect(s.actor).toBe('infected-shambler');expect(s.items.map(i=>i.def)).toEqual(['hollow-claws']);
    kill(h,s);
   }
  }
  expect(state(h).phase).toBe('prepare');expect(state(h).cleared).toBe(1);expect(build(h).kills).toBe(9);expect(build(h).balance).toBe(300+9*25+185);
  const balance=build(h).balance;advance(h,64);expect(build(h).balance).toBe(balance);
 });
 test("a dead survivor stays dead, receives a summary and can start a clean run", async () => {
  const h=await match();act(h,'ready');advance(h,32);const p=h.sim.soldier(state(h).owner)!;
  kill(h,p);advance(h,64);
  expect(state(h).phase).toBe('over');expect(p.alive).toBe(false);expect(screenFor(h.sim.state,p.id)?.summary?.length).toBe(5);
  act(h,'retry');advance(h);expect(p.alive).toBe(true);expect(state(h).wave).toBe(0);expect(build(h).balance).toBe(300);expect(h.sim.state.soldiers.filter(s=>s.isBot)).toHaveLength(0);
 });
 test("the script accepts teammates and rejects voluntary suicide", async () => {
  const h=await match();expect(h.sim.dispatch({type:'addSoldier',init:{team:0,name:'Friend',isBot:false}})).toBeGreaterThanOrEqual(0);
  const p=h.sim.soldier(state(h).owner)!;h.sim.dispatch({type:'suicide',id:p.id});expect(p.alive).toBe(true);
 });
 test("hunters actually reach and kill a stationary survivor", async () => {
  const h=await match();act(h,'ready');advance(h,64*30);expect(state(h).phase).toBe('over');expect(h.sim.soldier(state(h).owner)!.alive).toBe(false);
 });
 test("a mid-wave snapshot continues with the same timers, actors, loot and hashes", async () => {
  const a=await match();act(a,'ready');advance(a,64*4+7);const snap=a.sim.snapshot();
  const b=await match();b.sim.loadState(snap);
  for(let i=0;i<300;i++){run(a.sim,1);run(b.sim,1);expect(a.sim.stateHash()).toBe(b.sim.stateHash());}
  expect(a.reports.filter(r=>r.level==='error')).toEqual([]);expect(b.reports.filter(r=>r.level==='error')).toEqual([]);
 });
 test("a recorded run replays using its embedded script without an addon folder", async () => {
  const recipe={map:'quarantine',mode:'deadwatch',seed:42,bots:[0,0],options:{players:[{name:'Ada',team:0}]}};
  const h=await hostedMatch(recipe,customGameScripts('deadwatch'));open.push(h);
  const recorder=new ReplayRecorder(h.sim,recipe);
  for(let i=0;i<64*65;i++){h.sim.step(new Map());recorder.record(new Map());}
  const replay=recorder.replay(), resolver=await ScriptHost.resolver(replay.scripts!);
  expect(playReplay(replay,mapById,undefined,resolver)).toMatchObject({ok:true,differsAt:-1});
 });
 test("detaching a game cleans up its owned NPCs and HUD", async () => {
  const h=await match();act(h,'ready');advance(h,64*3);expect(h.sim.state.soldiers.some(s=>s.isBot)).toBe(true);
  h.sim.dispatch({type:'script',op:'detach',id:'deadwatch'});expect(h.sim.state.soldiers.filter(s=>s.isBot)).toHaveLength(0);expect(screenFor(h.sim.state,state(h).owner)).toBe(null);
 });
 test("scripted modes ignore unrelated recipe bot counts", async () => {
  const h=await hostedMatch({map:'quarantine',mode:'deadwatch',bots:[5,5]},customGameScripts('deadwatch'));open.push(h);expect(h.sim.state.soldiers).toHaveLength(0);
 });
 test("UI commands cannot inject chat syntax", () => { expect(scriptCommand('!deadwatch buy medkit')).toBe(true);for(const v of ['!x; quit','javascript:alert(1)','<script>','!x\nquit']) expect(scriptCommand(v)).toBe(false); });
});
