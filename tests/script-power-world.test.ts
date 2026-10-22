import { expect,test } from "bun:test";
import { FLOOR, SOLID } from "../src/sim/map-types";
import { changeTile } from "../src/sim/damage/tiles";
import { PICKUP } from "../src/sim/drops";
import { addAt,arm,rangeSim } from "./sim-fixtures";
import { hostOn,source,NONE } from "./script-host-fixtures";
import {vehicleSim} from './vehicle-fixtures';
import {buildSim,builder} from './build-fixtures';

test("world queries use the current 2.5D grid, bound searches and reject invalid coordinates",async()=>{
  const sim=rangeSim(); addAt(sim,5,4);
  changeTile(sim,8,4,{solid:SOLID.Low,height:.95,wall:0,flags:0,hp:0});
  const h=await hostOn(sim,[source("queries",`import {world,store} from 'scrim';
    store.set('low',world.raycast({x:5,y:4.5,z:.5},{x:10,y:4.5,z:.5}));
    store.set('high',world.raycast({x:5,y:4.5,z:1.6},{x:10,y:4.5,z:1.6}));
    store.set('tile',world.tile(8,4));store.set('walk',world.isWalkable(8.5,4.5));
    store.set('path',world.findPath({x:5,y:4},{x:10,y:4}));
    store.set('bad',world.findPath({x:-1,y:4},{x:10,y:4}));
    store.set('budget',world.findPath({x:5,y:4},{x:10,y:4},1000000));`)]);
  try{const d=sim.state.scripts!.bags.queries!.data;
    expect(d.low).toMatchObject({tileX:8,tileY:4,z:.5});expect(d.high).toBeNull();
    expect(d.tile).toMatchObject({solid:"low",height:expect.any(Number)});expect(d.walk).toBe(false);
    expect(d.path).toBeArray();expect(d.bad).toBeNull();expect(d.budget).toBeNull();
    expect(h.reports.filter(r=>r.level!=="info")).toEqual([]);
  }finally{h.host.close();}
});

test("tile edits persist in snapshots, invalidate navigation and leave the authored map/other match untouched",async()=>{
  const a=rangeSim(),b=rangeSim();const s=addAt(a,5,4);
  const h=await hostOn(a,[source("tiles",`import {world,store,command} from 'scrim';
    store.set('edited',world.setTile(8,4,{solid:'wall',floor:'metal',wall:'metal',hp:90}));
    store.set('occupied',world.setTile(5,4,{solid:'wall'}));
    store.set('fraction',world.setTile(8.5,4,{solid:'wall'}));
    store.set('bad',world.setTile(9,4,{solid:'wall',height:100}));
    command('open',()=>world.setTile(8,4,{solid:'floor'}));`)]);
  try{expect(a.map.isWalkable(8,4)).toBe(false);expect(a.map.floorAt(8,4)).toBe(FLOOR.metal);
    expect(b.map.isWalkable(8,4)).toBe(true);expect(a.map.data.floor[a.map.index(8,4)]).not.toBe(FLOOR.metal);
    expect(a.state.scripts!.bags.tiles!.data).toMatchObject({edited:true,occupied:false,fraction:false,bad:false});
    const version=a.map.version;b.loadState(a.snapshot());expect(b.map.floorAt(8,4)).toBe(FLOOR.metal);
    h.host.runCommand('open',[]);expect(a.map.isWalkable(8,4)).toBe(true);expect(a.map.floorAt(8,4)).toBe(FLOOR.metal);expect(a.map.version).toBeGreaterThan(version);
    expect(a.state.soldiers.find(p=>p.id===s.id)!.hp).toBe(100);
  }finally{h.host.close();}
});

test("projectile launch and construction use real factories and cancellable hooks",async()=>{
  const sim=rangeSim();addAt(sim,5,4);
  const h=await hostOn(sim,[source("spawns",`import {hook,world,store} from 'scrim';
    hook('beforeProjectileLaunch',p=>p.vx===7?null:{vx:3});
    store.set('projectile',world.spawnProjectile('he',8,4,{vx:1}));
    store.set('cancelled',world.spawnProjectile('he',9,4,{vx:7}));
    store.set('invalid',world.spawnProjectile('missing',9,4));
    hook('beforeBuildAttempt',()=>null);
    store.set('building',world.spawnBuilding('supply-depot',12,8,{owner:1}));`)]);
  try{expect(sim.state.entities.find(e=>e.kind==="projectile")).toMatchObject({vx:3,def:"he"});
    expect(sim.state.entities.filter(e=>e.kind==="projectile")).toHaveLength(1);
    expect(sim.state.scripts!.bags.spawns!.data).toMatchObject({cancelled:null,invalid:null,building:null});
    expect(h.reports.filter(r=>r.level!=="info")).toEqual([]);
  }finally{h.host.close();}
});

test("exact-instance equipment, drop, reload and impulse preserve normal hook and ammo behavior",async()=>{
  const sim=rangeSim();const s=addAt(sim,5,4),gun=arm(sim,s,"carbine");gun.mag=0;
  const knife=s.items.find(i=>i.def==="knife")!;
  const h=await hostOn(sim,[source("equipment",`import {command,players,store,hook} from 'scrim';
    command('exercise',()=>{const p=players.all()[0];store.set('reload',p.reload());store.set('impulse',p.applyImpulse(4,2));
      store.set('bad',p.applyImpulse(Infinity,2));store.set('equip',p.equip(${knife.uid}));store.set('drop',p.drop(${gun.uid}));});
    hook('beforeWeaponSwitch',p=>p.toUid===-1?null:undefined);
    command('holster',()=>store.set('holster',players.all()[0].equip(-1)));`)]);
  try{h.host.runCommand('exercise',[]);expect(sim.state.scripts!.bags.equipment!.data).toMatchObject({reload:true,impulse:true,bad:false,equip:true,drop:true});
    expect([s.vx,s.vy,s.hand]).toEqual([4,2,knife.uid]);expect(s.items.some(i=>i.uid===gun.uid)).toBe(false);
    expect(sim.world.all(PICKUP).find(d=>d.item.uid===gun.uid)?.item.mag).toBe(0);
    h.host.runCommand('holster',[]);expect(s.hand).toBe(knife.uid);expect(sim.state.scripts!.bags.equipment!.data.holster).toBe(false);
    expect(h.reports.filter(r=>r.level!=="info")).toEqual([]);
  }finally{h.host.close();}
});

test('a scripted building site uses the placement validator and cancellation runs before creating a second site',async()=>{
  const sim=buildSim(),s=builder(sim,5,12);
  const h=await hostOn(sim,[source('build-api',`import {world,hook,store} from 'scrim';
    store.set('site',world.spawnBuilding('floodlight',12,6,{owner:${s.id}}));
    store.set('wall',world.spawnBuilding('floodlight',0,0,{owner:${s.id}}));
    hook('beforeBuildAttempt',()=>{store.set('called',true);return null;});
    store.set('cancel',world.spawnBuilding('floodlight',16,6,{owner:${s.id}}));`)]);
  try{const bag=sim.state.scripts!.bags['build-api']!.data;
    expect(bag.site).toBeNumber();expect(sim.state.entities.find(e=>e.id===bag.site)).toMatchObject({kind:'building',owner:s.id,def:'floodlight'});
    expect(bag).toMatchObject({wall:null,cancel:null,called:true});expect(sim.state.entities.filter(e=>e.kind==='building')).toHaveLength(1);
    expect(h.reports.filter(r=>r.level!=='info')).toEqual([]);
  }finally{h.host.close();}
});

test('native path work is bounded even when scripts catch errors and try repeated searches',async()=>{
  const sim=rangeSim();const h=await hostOn(sim,[source('query-limits',`import {world,store} from 'scrim';let refused=0;
    for(let i=0;i<10;i++){try{world.findPath({x:2,y:4},{x:7,y:4},4096);}catch{refused++;}}store.set('refused',refused);`)]);
  try{expect(sim.state.scripts!.bags['query-limits']!.data.refused).toBeGreaterThanOrEqual(8);expect(h.reports.filter(r=>r.level!=='info')).toEqual([]);}finally{h.host.close();}
});


test('terrain solids cannot intersect an existing vehicle hull',async()=>{
  const sim=vehicleSim(),h=await hostOn(sim,[source('terrain-hull',`import {world,store} from 'scrim';store.set('overlap',world.setTile(12,10,{solid:'wall'}));store.set('clear',world.setTile(20,10,{solid:'wall'}));`)]);
  try{expect(sim.state.scripts!.bags['terrain-hull']!.data).toMatchObject({overlap:false,clear:true});expect(sim.map.isWalkable(12,10)).toBe(true);expect(h.reports.filter(r=>r.level!=='info')).toEqual([]);}finally{h.host.close();}
});
