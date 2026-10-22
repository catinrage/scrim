import { expect,test } from "bun:test";
import { ACTORS,ITEMS,contentHash } from "../src/sim/content";
import { lookOf } from "../src/client/looks";
import { actorLookOf } from "../src/client/looks/actor-looks";
import { ScriptHost } from "../src/script/host/host";
import { playReplay,ReplayRecorder,type ReplayRecipe } from "../src/sim/replay";
import { mapById } from "../src/maps";
import { scriptsFor,NOBODY_LOOKING } from "../src/sim/scripts/shown";
import { hostOn,hostedMatch,source,NONE,run } from "./script-host-fixtures";
import { rangeSim,addAt } from "./sim-fixtures";
const code=(damage=81)=>`import {items,actors,players,store,timer,every,hook,world} from 'scrim';
  const gun=items.define('rifle',{extends:'ak47',name:'Custom Rifle',damage:${damage},rpm:400,magazine:7,reserve:14,reloadTime:1.2});
  const monster=actors.define('runner',{extends:'deadwatch-operative',name:'Runner',hp:240,speed:1.4});
  store.set('gun',gun);store.set('actor',monster);
  const spot=world.map().spawns[0][0];const bot=players.spawn(0,monster,'Custom actor',spot.x,spot.y);if(bot){bot.strip();bot.give(gun);}
  hook('beforeSpawnFinalize',()=>({kit:[gun]}));
  timer('pulse',()=>{store.set('pulses',Number(store.get('pulses')??0)+1);});every(.25,'pulse');`;

test("data definitions create real ammo/weapons/actors with inherited looks and leave base registries unchanged",async()=>{
  const before=contentHash(),count=ITEMS.size;
  const sim=rangeSim();const h=await hostOn(sim,[source('definitions',code())]);
  try{const d=sim.state.scripts!.bags.definitions!.data,gun=String(d.gun),actor=String(d.actor);
    expect(ITEMS.get(gun)).toMatchObject({name:'Custom Rifle',fire:{damage:81,trigger:{rpm:400}},ammo:{magazine:7,reserve:14,reload:{time:1.2}}});
    expect(ACTORS.get(actor)).toMatchObject({hp:240,speed:1.4});
    const bot=sim.state.soldiers.find(s=>s.name==='Custom actor')!;expect(bot.actor).toBe(actor);expect(bot.hp).toBe(240);expect(bot.items.find(i=>i.def===gun)).toMatchObject({mag:7,reserve:14});
    expect(lookOf(gun)).toBe(lookOf('ak47'));expect(actorLookOf(actor)).toBe(actorLookOf('deadwatch-operative'));
    expect(contentHash()).toBe(before);expect(ITEMS.size).toBe(count);expect(ITEMS.all.some(i=>i.id===gun)).toBe(false);
    expect(h.reports.filter(r=>r.level!=='info')).toEqual([]);
  }finally{h.host.close();}
});

test("the same script/name can have different definitions in concurrent matches; foreign cached ids stay unavailable",async()=>{
  const a=await hostOn(rangeSim(),[source('isolation',code(15))]),b=await hostOn(rangeSim(),[source('isolation',code(90))]);
  try{const first=String(a.sim.state.scripts!.bags.isolation!.data.gun),second=String(b.sim.state.scripts!.bags.isolation!.data.gun);
    expect(first).not.toBe(second);expect(ITEMS.get(first).fire).toMatchObject({damage:15});expect(ITEMS.get(second).fire).toMatchObject({damage:90});
    const c=rangeSim();addAt(c,5,4);
    const other=await hostOn(c,[source('foreign',`import {items,players,store} from 'scrim';store.set('read',items.def(${JSON.stringify(first)}));store.set('listed',items.list().includes(${JSON.stringify(first)}));store.set('given',players.all()[0].give(${JSON.stringify(first)}));`)]);
    try{expect(c.state.scripts!.bags.foreign!.data).toMatchObject({read:null,listed:false,given:false});}finally{other.host.close();}
  }finally{a.host.close();b.host.close();}
});

test("invalid definitions and attempts to overwrite API manifests fail without changing built-ins",async()=>{
  const sim=rangeSim();const h=await hostOn(sim,[source('invalid-content',`import {items,actors,store} from 'scrim';let count=0;
    for(const fn of [()=>items.define('bad',{extends:'ak47',name:'Bad',magazine:-1}),()=>actors.define('bad',{extends:'soldier',name:'Bad',radius:100}),()=>items.define('bad',{extends:'ak47',name:'Bad',fire:{kind:'code'}}),()=>store.set('$content',[])]){try{fn();}catch{count++;}}store.set('refused',count);`)]);
  try{expect(sim.state.scripts!.bags['invalid-content']!.data.refused).toBe(4);expect(sim.state.scripts!.bags['invalid-content']!.data.$content).toBeUndefined();
    expect(ITEMS.get('ak47').name).toBe('AK-47');expect(h.reports.filter(r=>r.level!=='info')).toEqual([]);
  }finally{h.host.close();}
});

test("fresh client processes install public definitions before rebuilding snapshots and replica patches",async()=>{
  const h=await hostedMatch({mode:'tdm',map:'dust-yard',bots:[0,0],seed:42},[source('late-join',code())]);
  try{const snapshot=h.sim.snapshot();snapshot.state.scripts=scriptsFor(snapshot.state.scripts!,NOBODY_LOOKING);
    for(const mode of ['snapshot','patch']){
    const child=Bun.spawn([process.execPath,'-e',`import {applyState} from './src/net/replica';import {Sim} from './src/sim/sim';import {mapById} from './src/maps';import {ITEMS,ACTORS} from './src/sim/content';import {parseMap} from './src/sim/map-parser';
      const s=JSON.parse(await Bun.stdin.text());const sim=new Sim(parseMap(mapById(s.map)));if(${JSON.stringify(mode)}==='snapshot')sim.loadState(s);else applyState(sim,{o:{scripts:{s:s.state.scripts},soldiers:{s:s.state.soldiers},entities:{s:s.state.entities}}},s.state.tick);const entries=sim.state.scripts.bags['late-join'].data.$content;process.stdout.write(JSON.stringify({damage:ITEMS.get(entries.find(e=>e.kind==='item').id).fire.damage,hp:ACTORS.get(entries.find(e=>e.kind==='actor').id).hp}));`],{cwd:process.cwd(),stdin:'pipe',stdout:'pipe',stderr:'pipe'});
    child.stdin.write(JSON.stringify(snapshot));child.stdin.end();const output=await new Response(child.stdout).text(),error=await new Response(child.stderr).text();
    expect({exit:await child.exited,error}).toEqual({exit:0,error:''});expect(JSON.parse(output)).toEqual({damage:81,hp:240});
    }
  }finally{h.host.close();}
});

test("custom definitions and altered floors replay exactly and survive snapshot restoration",async()=>{
  const recipe:ReplayRecipe={mode:'tdm',map:'dust-yard',bots:[1,1],seed:756};
  const src=source('replay-content',code()+`\nworld.setTile(12,10,{floor:'metal'});`);
  const a=await hostedMatch(recipe,[src]),b=await hostedMatch(recipe,[src]);
  try{const recorder=new ReplayRecorder(a.sim,recipe);for(let i=0;i<64;i++){a.sim.step(NONE);recorder.record(NONE);}
    b.sim.loadState(a.sim.snapshot());for(let i=0;i<64;i++){a.sim.step(NONE);recorder.record(NONE);b.sim.step(NONE);}
    expect(b.sim.stateHash()).toBe(a.sim.stateHash());const replay=recorder.replay(),resolve=await ScriptHost.resolver(replay.scripts!);
    expect(playReplay(replay,mapById,undefined,resolve)).toMatchObject({ok:true,final:replay.final});expect(a.reports.filter(r=>r.level!=='info')).toEqual([]);
  }finally{a.host.close();b.host.close();}
});

test('script ids with a shared prefix retain separate definition manifests',async()=>{
  const sim=rangeSim();
  const h=await hostOn(sim,[source('prefix.child',`import {items} from 'scrim';items.define('rifle',{extends:'ak47',name:'Child'});`),source('prefix',`import {items} from 'scrim';items.define('rifle',{extends:'ak47',name:'Parent'});`)]);
  try{
    const child=sim.state.scripts!.bags['prefix.child']!.data.$content as unknown[];
    const parent=sim.state.scripts!.bags.prefix!.data.$content as unknown[];
    expect(child).toHaveLength(1);expect(parent).toHaveLength(1);expect(child).not.toEqual(parent);
    expect(h.reports.filter(r=>r.level!=='info')).toEqual([]);
  }finally{h.host.close();}
});
