/** Timed public names share the original bridge point, preserving order, cancellation and removal. */
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { HOOK_POINTS } from "../src/sim/hooks";
import { applyDamage } from "../src/sim/damage/damage";
import { switchTo, holster } from "../src/sim/items/switching";
import { respawn } from "../src/sim/respawn";
import { blow } from "./damage-fixtures";
import { hostOn, NONE, source } from "./script-host-fixtures";
import { addAt, arm, rangeSim } from "./sim-fixtures";

const exceptions: Record<string, string> = {
  preStep: "beforeStep", postStep: "afterStep", spawn: "beforeSpawnFinalize",
  zoneEnter: "afterZoneEnter", zoneLeave: "afterZoneLeave", tileChanged: "afterTileChange",
  mapTrigger: "afterMapTrigger", clientReady: "afterClientReady", serverStopping: "beforeServerStop",
  hitResolve: "beforeHitApply",
};
const names = [...HOOK_POINTS, "chat", "teamChange"].map(old => [old, exceptions[old] ?? `before${old[0]!.toUpperCase()}${old.slice(1)}`] as const);

test("all 64 public hooks have a timed name declared by the SDK and accepted by QuickJS", async () => {
  const sim = rangeSim();
  const h = await hostOn(sim, [source("names", `import {hook} from 'scrim';
    for (const name of ${JSON.stringify(names.map(([, name]) => name))}) hook(name, () => {});`)]);
  try {
    expect(names).toHaveLength(64);
    expect(h.reports.filter(r => r.level !== "info")).toEqual([]);
    for (const [old] of names) {
      if (old !== "chat" && old !== "teamChange") expect(sim.hooks[old as typeof HOOK_POINTS[number]].size).toBeGreaterThan(0);
    }
    const dts = readFileSync("types/scrim.d.ts", "utf8");
    const declared = /export interface TimedHooks \{([^}]*)\}/.exec(dts)?.[1] ?? "";
    expect([...declared.matchAll(/^\s+(\w+):/gm)].map(m => m[1]!).sort()).toEqual(names.map(([, name]) => name).sort());
    for (const [old, name] of names) expect(dts).toContain(`@deprecated Use ${name}.`);
  } finally { h.host.close(); }
});

test("mixed old/new names compose once in registration order; removal and cancellation share the same point", async () => {
  const sim = rangeSim(); const s = addAt(sim, 5, 4); s.spawnGuard = 0;
  const gun = arm(sim, s, "carbine");
  const h = await hostOn(sim, [source("mixed", `import {hook,log,command} from 'scrim';
    hook('beforeDamage', p=>{log('damage:'+p.damage);return {damage:p.damage+1};});
    const off=hook('damage', p=>{log('damage:'+p.damage);return {damage:p.damage*2};});
    hook('beforeDamage', p=>{log('damage:'+p.damage);return {damage:3};});
    command('remove',()=>off());
    hook('beforeWeaponSwitch',()=>null);`)]);
  try {
    expect(applyDamage(sim, s.id, blow({damage:10}))).toBe(3);
    expect(h.reports.filter(r => r.text.startsWith("damage:")).map(r => r.text)).toEqual(["damage:10","damage:11","damage:22"]);
    h.host.runCommand("remove", []);
    expect(applyDamage(sim, s.id, blow({damage:10}))).toBe(3);
    expect(h.reports.filter(r => r.text.startsWith("damage:")).map(r => r.text)).toEqual(["damage:10","damage:11","damage:22","damage:10","damage:11"]);
    sim.log.length = 0; switchTo(sim, s, 2); holster(sim, s);
    expect(s.hand).toBe(gun.uid); expect(sim.log.some(e => e.type === "switch")).toBe(false);
    expect(h.reports.filter(r => r.level !== "info")).toEqual([]);
  } finally { h.host.close(); }
});

test("after notifications ignore cancellation and run every alias listener, with steps surrounding movement", async () => {
  const sim = rangeSim(); const s = addAt(sim, 5, 4);
  const h = await hostOn(sim, [source("phases", `import {hook,world,store,player} from 'scrim';
    world.zone('pad',{x:8,y:4,r:1});
    hook('beforeStep',()=>{store.set('before',player(${s.id}).x);player(${s.id}).teleport(8,4);});
    hook('afterTileChange',()=>{store.set('new',true);return null;});
    hook('tileChanged',()=>store.set('old',true));
    hook('afterMapTrigger',p=>{store.set('trigger',p.phase);return null;});
    hook('afterZoneEnter',()=>null);
    hook('zoneEnter',p=>store.set('zone',p.zone));
    hook('afterStep',()=>null);
    hook('afterStep',()=>store.set('after',player(${s.id}).x));`)]);
  try {
    sim.step(NONE);
    expect(sim.state.scripts!.bags.phases!.data).toMatchObject({before:5,after:8,new:true,old:true,trigger:"enter",zone:"script:pad"});
    expect(h.reports.filter(r => r.level !== "info")).toEqual([]);
  } finally { h.host.close(); }
});

test("beforeSpawnFinalize edits an initial spawn before its event and can refuse a dead player's respawn", async () => {
  const sim = rangeSim();
  const h = await hostOn(sim, [source("spawn-name", `import {hook,log} from 'scrim';
    hook('beforeSpawnFinalize',p=>{log('why:'+p.why);return p.why==='respawn'?null:{x:8,y:4};});`)]);
  try {
    sim.dispatch({type:"addSoldier",init:{name:"New",team:0}});
    const s = sim.state.soldiers.find(p => p.name === "New")!;
    expect(s.x).toBe(8);
    expect(sim.log.find(e => e.type === "spawn" && e.soldierId === s.id)).toMatchObject({x:8,y:4});
    s.alive = false; s.hp = 0; respawn(sim, s);
    expect(s.alive).toBe(false); expect(s.respawnTimer).toBe(-1);
    expect(h.reports.filter(r => r.text.startsWith("why:")).map(r => r.text)).toEqual(["why:join","why:respawn"]);
    expect(h.reports.filter(r => r.level !== "info")).toEqual([]);
  } finally { h.host.close(); }
});
