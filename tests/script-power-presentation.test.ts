import {expect,test} from 'bun:test';
import { ScriptHost } from '../src/script/host/host';
import { scriptHash } from '../src/sim/scripts/host';
import { scriptsFor,NOBODY_LOOKING } from '../src/sim/scripts/shown';
import { GROUPS } from '../src/sim/field-groups';
import { readWidgets,widgetOf } from '../src/script/widget-protocol';
import { actionsFor,widgetsFor } from '../src/ui/script-widgets';
import { ReplayRecorder,playReplay,type ReplayRecipe } from '../src/sim/replay';
import { mapById } from '../src/maps';
import { loopback } from '../src/net/loopback';
import { MatchServer } from '../src/server/match-server';
import type { ClientMessage,ServerMessage } from '../src/net/protocol';
import { hostOn,hostedMatch,source,NONE,run } from './script-host-fixtures';
import { rangeSim,addAt } from './sim-fixtures';

const code=`import {input,screen,players,store,command,audio,effects} from 'scrim';
  input.registerAction('dash',{label:'Dash',defaultKey:'KeyL',cooldown:1},p=>{store.set('uses',Number(store.get('uses')??0)+1);p.applyImpulse(2,0);});
  command('widgets',()=>{const p=players.all()[0];screen.panel(p,'health',{title:'Status',text:['<img src=x onerror=alert(1)>'],bars:[{label:'Health',value:50,max:100}]});
    screen.menu(p,'shop',{title:'Choose',options:[{label:'Accept',command:'!accept'}]});screen.dialog(p,'confirm',{title:'Leave?',message:'Leave the arena?',choices:[{label:'Stay',command:'!stay'}]});});
  command('media',()=>{const p=players.all()[0];audio.play('pickup',{x:p.x,y:p.y,to:p.id});effects.emit('ring',{x:p.x,y:p.y,team:p.team});});`;

test('widgets are validated, normalized, owner-only, and cannot carry executable markup or privileged commands',async()=>{
  const sim=rangeSim(),p=addAt(sim,5,4);const h=await hostOn(sim,[source('widgets',code)]);
  try{h.host.runCommand('widgets',[]);
    const owner=scriptsFor(sim.state.scripts!,{soldierGroups:id=>id===p.id?GROUPS.owner:0,knowsEntity:()=>false});
    expect(widgetsFor({scripts:owner},p.id)).toHaveLength(3);
    expect(widgetsFor({scripts:scriptsFor(sim.state.scripts!,NOBODY_LOOKING)},p.id)).toEqual([]);
    const raw=sim.state.scripts!.bags.widgets!.soldiers[String(p.id)]!.$widgets;
    expect(readWidgets(raw)[0]!.text![0]).toContain('<img');
    expect(widgetOf('bad','panel',{title:'Bad',buttons:[{label:'Root',command:'rcon quit'}]})).toBeNull();
    expect(widgetOf('bad','panel',{title:'Bad',buttons:[{label:'Root',command:'!ok; quit'}]})).toBeNull();
    expect(widgetOf('bad','panel',{title:'Bad',bars:[{label:'Invalid',value:Infinity,max:10}]})).toBeNull();
    expect(widgetOf('valid','panel',{title:'Safe',buttons:[{label:'Go',command:'!ok',html:'<script>'}]})).toMatchObject({buttons:[{label:'Go',command:'!ok'}]});
    expect(h.reports.filter(r=>r.level!=='info')).toEqual([]);
  }finally{h.host.close();}
});

test('custom action commands are recorded, require a live player, enforce cooldown and honor beforePlayerAction',async()=>{
  const sim=rangeSim(),p=addAt(sim,5,4);const h=await hostOn(sim,[source('actions',code)]);
  try{const action=actionsFor(sim.state)[0]!;expect(action).toMatchObject({label:'Dash',key:'KeyL'});
    const call=()=>sim.dispatch({type:'script',op:'call',id:'actions',name:`cmd:${action.command.slice(1)}`,args:[p.id]});
    call();call();expect(sim.state.scripts!.bags.actions!.data.uses).toBe(1);expect(p.vx).toBe(2);
    run(sim,64);call();expect(sim.state.scripts!.bags.actions!.data.uses).toBe(2);
    p.alive=false;p.hp=0;p.respawnTimer=-1;run(sim,64);call();expect(sim.state.scripts!.bags.actions!.data.uses).toBe(2);
    expect(sim.actionLog.some(a=>a.action.type==='script'&&a.action.op==='call')).toBe(true);
    expect(h.reports.filter(r=>r.level!=='info')).toEqual([]);
  }finally{h.host.close();}
});

test('custom action admission uses the authenticated client seat and cancellation prevents its callback',async()=>{
  const server=new MatchServer({mode:'tdm',map:mapById('dust-yard'),bots:[1,1],seed:54});
  const host=new ScriptHost([source('remote',code+`\nimport {hook} from 'scrim';hook('beforePlayerAction',()=>null);`)]);
  await host.attachTo(server);
  try{const p=server.sim.state.soldiers[0]!,link=loopback<ClientMessage,ServerMessage>();server.connect(link.server,{soldier:p.id,name:'Ada'});
    const action=actionsFor(server.sim.state)[0]!;link.client.send({t:'chat',text:action.command});server.step();
    expect(server.sim.state.scripts!.bags.remote!.data.uses).toBeUndefined();
  }finally{server.close();host.close();}
});

test('scripted media produces bounded replayed events with explicit recipients and rejects unknown recipes',async()=>{
  const sim=rangeSim(),p=addAt(sim,5,4);
  const h=await hostOn(sim,[source('media',code+`\ncommand('limits',()=>{const p=players.all()[0];store.set('unknown',audio.play('file:///secret',{x:5,y:4}));
    store.set('over',effects.emit('ring',{x:5,y:4,scale:Infinity}));let accepted=0;for(let i=0;i<40;i++)if(audio.play('pickup',{x:5,y:4}))accepted++;store.set('accepted',accepted);});`)]);
  try{h.host.runCommand('media',[]);expect(sim.log.filter(e=>e.type==='scriptMedia')).toMatchObject([{kind:'sound',to:p.id,team:-1},{kind:'effect',to:-1,team:p.team}]);
    sim.step(NONE);h.host.runCommand('limits',[]);expect(sim.state.scripts!.bags.media!.data).toMatchObject({unknown:false,over:false,accepted:32});
    expect(h.reports.filter(r=>r.level!=='info')).toEqual([]);
  }finally{h.host.close();}
});

test('action cooldowns, private widgets and media replay and restore with their normal script inputs',async()=>{
  const recipe:ReplayRecipe={mode:'tdm',map:'dust-yard',bots:[1,1],seed:924};
  const a=await hostedMatch(recipe,[source('replay-ui',code)]),b=await hostedMatch(recipe,[source('replay-ui',code)]);
  try{const recorder=new ReplayRecorder(a.sim,recipe),who=a.sim.state.soldiers[0]!.id,action=actionsFor(a.sim.state)[0]!;
    for(const word of ['widgets','media',action.command.slice(1)])a.sim.dispatch({type:'script',op:'call',id:'replay-ui',name:`cmd:${word}`,args:[who]});
    for(let i=0;i<32;i++){a.sim.step(NONE);recorder.record(NONE);}b.sim.loadState(a.sim.snapshot());
    for(let i=0;i<32;i++){a.sim.step(NONE);recorder.record(NONE);b.sim.step(NONE);}
    expect(b.sim.stateHash()).toBe(a.sim.stateHash());const replay=recorder.replay(),resolve=await ScriptHost.resolver(replay.scripts!);
    expect(playReplay(replay,mapById,undefined,resolve)).toMatchObject({ok:true,final:replay.final});expect(a.reports.filter(r=>r.level!=='info')).toEqual([]);
  }finally{a.host.close();b.host.close();}
});


test('repeated menu/dialog publication creates a new occurrence while unchanged panels stay stable',async()=>{
  const sim=rangeSim(),p=addAt(sim,5,4),h=await hostOn(sim,[source('occurrences',code)]);
  try{
    h.host.runCommand('widgets',[]);const first=widgetsFor(sim.state,p.id);
    h.host.runCommand('widgets',[]);const second=widgetsFor(sim.state,p.id);
    expect(second.find(v=>v.widget.id==='health')!.widget.serial).toBe(first.find(v=>v.widget.id==='health')!.widget.serial);
    expect(second.find(v=>v.widget.id==='confirm')!.widget.serial).toBeGreaterThan(first.find(v=>v.widget.id==='confirm')!.widget.serial);
    expect(readWidgets([{id:'bad',kind:'panel',title:'Bad',serial:-1}])).toEqual([]);
  }finally{h.host.close();}
});

test('unsupported action defaults fail cleanly instead of publishing unusable bindings',async()=>{
  for(const key of ['KeyL KeyO','Pad0','Escape']){
    const sim=rangeSim(),h=await hostOn(sim,[source('bad-key',`import {input} from 'scrim';input.registerAction('bad',{label:'Bad',defaultKey:${JSON.stringify(key)}},()=>{});`)]);
    try{expect(actionsFor(sim.state)).toEqual([]);expect(h.reports.some(r=>r.level==='error')).toBe(true);}finally{h.host.close();}
  }
});
