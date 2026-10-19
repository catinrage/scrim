import {expect,test} from 'bun:test';
import {DRONES,ITEMS} from '../src/sim/content';
import {ESCORT_ROLES} from '../src/sim/content/escort-drones';
import {ITEM_LOOKS} from '../src/client/looks';
import {applyDamage} from '../src/sim/damage/damage';
import {launchDrone,bringDown} from '../src/sim/drone/drone';
import {projectEntity,GROUPS} from '../src/sim/field-groups';
import {droneSim} from './drone-fixtures';
import {addAt,runTicks,of} from './sim-fixtures';
function scene(){
 const sim=droneSim({station:false,rules:{botsAi:false,botsFire:false,spawnProtection:0}}),owner=addAt(sim,20,15),ally=addAt(sim,22,15);
 const drone=launchDrone(sim,DRONES.get('medic-drone'),owner,{x:18,y:15,z:0,angle:0},-1);
 drone.mode='fly';drone.z=drone.alt=4.5;drone.spotIn=0;return {sim,owner,ally,drone};
}
test('the medic treats its wounded owner before a lower-health ally, with one target per pulse',()=>{
 const {sim,owner,ally,drone}=scene();owner.hp=90;ally.hp=5;
 const heals=of(runTicks(sim,1),'heal').filter(h=>h.source==='medic-drone');
 expect(heals.map(h=>h.targetId)).toEqual([owner.id]);expect(owner.hp).toBe(96);expect(ally.hp).toBe(5);expect(drone.healTarget).toBe(owner.id);
});
test('without an eligible owner, the lowest current HP wins rather than the most missing HP',()=>{
 const {sim,owner,ally,drone}=scene();ally.hp=40;ally.tune={hp:200};const lowest=addAt(sim,21,16);lowest.hp=20;
 runTicks(sim,1);expect(lowest.hp).toBe(26);expect(ally.hp).toBe(40);expect(drone.healTarget).toBe(lowest.id);expect(owner.hp).toBe(100);
});
for(const type of ['bullet','pellet','explosive','fire','gas','bleed','crush','melee','shock']as const){
 test(`a ${type} wound blocks medic healing for 1.5 seconds and repeated damage restarts the delay`,()=>{
  const {sim,owner,drone}=scene();owner.hp=40;
  const wound=()=>applyDamage(sim,owner.id,{attackerId:-1,source:'world',type,damage:1,angle:0,x:owner.x,y:owner.y,z:1,penetration:1,byId:-1,fromAbove:false});
  wound();expect(of(runTicks(sim,64),'heal').filter(e=>e.source==='medic-drone')).toHaveLength(0);
  wound();expect(of(runTicks(sim,95),'heal').filter(e=>e.source==='medic-drone')).toHaveLength(0);
  expect(drone.healTarget).toBeUndefined();
  const heals=of(runTicks(sim,1),'heal').filter(e=>e.source==='medic-drone');expect(heals.map(h=>h.targetId)).toEqual([owner.id]);expect(drone.healTarget).toBe(owner.id);
 });
}
test('while the owner is recovering from damage, the medic can treat an eligible ally',()=>{
 const {sim,owner,ally,drone}=scene();owner.hp=40;ally.hp=10;
 applyDamage(sim,owner.id,{attackerId:-1,source:'world',type:'bullet',damage:1,angle:0,x:20,y:15,z:1,penetration:1,byId:-1,fromAbove:false});
 runTicks(sim,1);expect(owner.hp).toBe(39);expect(ally.hp).toBe(16);expect(drone.healTarget).toBe(ally.id);
});
test('the treatment link clears when its patient leaves range, dies, fills up or the drone goes down',()=>{
 const {sim,owner,drone}=scene();owner.hp=40;runTicks(sim,1);expect(drone.healTarget).toBe(owner.id);
 owner.hp=100;runTicks(sim,1);expect(drone.healTarget).toBeUndefined();
 owner.hp=40;runTicks(sim,1);expect(drone.healTarget).toBe(owner.id);
 owner.x=35;sim.world.touch(owner);runTicks(sim,1);expect(drone.healTarget).toBeUndefined();
 owner.x=20;sim.world.touch(owner);runTicks(sim,1);expect(drone.healTarget).toBe(owner.id);
 bringDown(sim,drone,'down');expect(drone.healTarget).toBeUndefined();
});
test('the replicated drone names its healing patient, while its heal timer stays server-side',()=>{
 const {sim,owner,drone}=scene();owner.hp=40;runTicks(sim,1);
 const visible=projectEntity(drone,GROUPS.public|GROUPS.presence) as typeof drone;
 expect(visible.healTarget).toBe(owner.id);expect(visible.spotIn).toBeUndefined();
});
test('all autonomous HUD names include Drone, and the piloted kit is explicitly remote-controlled',()=>{
 for(const role of ESCORT_ROLES){expect(ITEMS.get(role.id).name).toContain('Drone');expect(ITEM_LOOKS.get(role.id).short).toBe(role.name);}
 expect(ITEMS.get('drone').name).toBe('Remote-Controlled Drone');expect(ITEM_LOOKS.get('drone').short).toBe('RC Drone');expect(DRONES.get('quad').name).toBe('Remote-Controlled Drone');
});
test('the server removes treatment references to unseen patients without mutating the real channel',async()=>{
 const {Interest}=await import('../src/sim/interest');
 const {sim,owner,ally,drone}=scene();owner.hp=100;ally.hp=40;runTicks(sim,1);
 const interest=new Interest(sim);
 const seen=interest.share(1,owner.id,[]).state.entities.find(e=>e.id===drone.id) as typeof drone;
 expect(seen.healTarget).toBe(ally.id);
 // Between filter passes, move the body without stepping the medic: this models a hidden referenced endpoint.
 ally.x=70;ally.y=40;sim.world.touch(ally);
 const hidden=interest.share(1,owner.id,[]).state.entities.find(e=>e.id===drone.id) as typeof drone;
 expect(hidden.healTarget).toBeUndefined();expect(drone.healTarget).toBe(ally.id);
});
test('the selected channel and damage-recovery clock survive a snapshot deterministically',()=>{
 const {sim,owner}=scene();owner.hp=40;runTicks(sim,10);
 const replay=droneSim({station:false});replay.loadState(sim.snapshot());
 for(let i=0;i<128;i++){runTicks(sim,1);runTicks(replay,1);expect(replay.stateHash()).toBe(sim.stateHash());}
});
test('ongoing burning and bleeding pulses repeatedly defer treatment until 1.5 seconds after the final wound',async()=>{
 const {applyStatus}=await import('../src/sim/damage/status');
 for(const status of ['burning','bleeding']as const){
  const {sim,owner,drone}=scene();owner.hp=80;
  applyDamage(sim,owner.id,{attackerId:-1,source:'world',type:'bullet',damage:1,angle:0,x:owner.x,y:owner.y,z:1,penetration:1,byId:-1,fromAbove:false});
  applyStatus(sim,owner,status,1,{source:status,by:-1,hold:2});
  expect(of(runTicks(sim,128),'heal').filter(e=>e.source==='medic-drone')).toHaveLength(0);
  const hit=owner.lastHit!.tick;
  while(sim.state.tick-hit<95)expect(of(runTicks(sim,1),'heal').filter(e=>e.source==='medic-drone')).toHaveLength(0);
  expect(drone.healTarget).toBeUndefined();runTicks(sim,2);expect(drone.healTarget).toBe(owner.id);
 }
});
