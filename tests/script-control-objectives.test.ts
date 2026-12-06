import { expect, test } from "bun:test";
import { fit } from "../src/sim/build/labour";
import type { SentryState } from "../src/sim/build/sentry-brain";
import { SENTRY } from "../src/sim/build/sentry-types";
import { applyDamage } from "../src/sim/damage/damage";
import { damageTile } from "../src/sim/damage/tiles";
import { BOMB_STATE } from "../src/sim/strike/bomb-types";
import { buildSim, putUp } from "./build-fixtures";
import { blow } from "./damage-fixtures";
import { held } from "./holding-fixtures";
import { addAt, runTicks } from "./sim-fixtures";
import { plantedRound } from "./strike-bomb-fixtures";

test("sentry target selection can refuse or redirect only to another eligible target", () => {
  const sim=buildSim(); const owner=addAt(sim,4.5,21.5,{team:0});
  putUp(sim,"generator",owner,4.5,14.5);
  const turret=putUp(sim,"sentry-turret",owner,8.5,14.5);
  const near=addAt(sim,13.5,14.5,{team:1}); const far=addAt(sim,16.5,15.5,{team:1});
  const state=turret.work[0] as SentryState;
  const off=sim.hooks.targetSelect.add(()=>null); runTicks(sim,8); expect(state.target).toBe(-1); off();
  const redirect=sim.hooks.targetSelect.add(()=>({targetId:far.id})); runTicks(sim,8); expect(state.target).toBe(far.id); redirect();
  state.mode=SENTRY.rest;state.target=-1;
  sim.hooks.targetSelect.add(()=>({targetId:owner.id})); runTicks(sim,8); expect(state.target).toBe(-1);
  expect(near.alive).toBe(true);
});

test("buildingUpgrade refusal prevents fitting modules", () => {
  const sim=buildSim(); const owner=addAt(sim,4.5,21.5,{team:0});
  const turret=putUp(sim,"sentry-turret",owner,8.5,14.5); const state=turret.work[0] as SentryState;
  const off=sim.hooks.buildingUpgrade.add(()=>null); fit(sim,turret,owner.id); expect(state.mods).toBe(0); off();
  fit(sim,turret,owner.id); expect(state.mods).toBe(1);
});

test("lethal building tile damage is cancelled before tiles and wreck effects", () => {
  const sim=buildSim(); const owner=addAt(sim,4.5,21.5,{team:0});
  const wall=putUp(sim,"sandbags",owner,10.5,14.5);
  const tile=sim.state.owned.find(o=>o.owner===wall.id)!;
  const tx=tile.i%sim.map.data.w,ty=Math.floor(tile.i/sim.map.data.w);
  sim.hooks.entityDestroy.add(()=>null);
  damageTile(sim,tx,ty,blow({damage:10000,type:"explosive"}));
  expect(wall.hp).toBe(1); expect(wall.dead).toBe(false); expect(sim.world.get(wall.id)).toBe(wall);
});

test("assistCredit cancellation prevents assist assignment and its score", () => {
  const sim=buildSim(); const killer=addAt(sim,5,5,{team:0});const helper=addAt(sim,6,5,{team:0});const victim=addAt(sim,9,5,{team:1});
  victim.spawnGuard=0;victim.armour=0;
  applyDamage(sim,victim.id,blow({attackerId:helper.id,damage:50}));
  sim.hooks.assistCredit.add(()=>null);
  applyDamage(sim,victim.id,blow({attackerId:killer.id,damage:1000}));
  expect(killer.kills).toBe(1); expect(helper.assists).toBe(0);
});

test("objectiveProgress holds an actual planted bomb fuse and objectiveComplete blocks its explosion", () => {
  const {sim,bomb}=plantedRound();
  const old=bomb.until;const off=sim.hooks.objectiveProgress.add(()=>null);
  runTicks(sim,64);expect(bomb.until).toBe(old+1);expect(bomb.state).toBe(BOMB_STATE.Planted);off();
  bomb.until=sim.state.time+0.02;
  const stop=sim.hooks.objectiveComplete.add((_c,p)=>p.objective==="explode"?null:undefined);
  runTicks(sim,8);expect(sim.world.get(bomb.id)).toBe(bomb);expect(bomb.state).toBe(BOMB_STATE.Planted);stop();
  runTicks(sim,1);expect(sim.world.get(bomb.id)).toBeUndefined();
});

test("mapChange veto preserves the running dedicated match", () => {
  const h=held({bots:"1v1",maxPlayers:4}); const old=h.dedicated.match;
  old.sim.hooks.mapChange.add(()=>null);
  expect(h.dedicated.changeLevel("dust-yard","tdm")).toBe("Map change refused by game script.");
  expect(h.dedicated.match).toBe(old);expect(old.ended).toBe(false);
  h.dedicated.close({code:1000,reason:"test done"});
});
