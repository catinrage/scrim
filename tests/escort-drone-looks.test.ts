import { expect, test } from "bun:test";
import { DRONE_LOOKS } from "../src/client/looks/drone-looks";
import { modelRow } from "../src/client/looks/models";
import { ENTITY_GROUP, entityGroup } from "../src/render/entity-list";
import { DRONES } from "../src/sim/content";
import { ESCORT_ROLES } from "../src/sim/content/escort-drones";
import { launchDrone } from "../src/sim/drone/drone";
import { harness } from "./effects-fixtures";
import { DRONE_FIELD_DEF } from "./drone-fixtures";

test("each escort draws its own powered airframe, lamp anchors and shadow payload; the quad keeps its original shadow", () => {
  const h = harness({ entities: true, fog: false, map: DRONE_FIELD_DEF });
  const sim = h.ctx.sim, me = sim.soldier(h.ctx.localId)!;
  me.x = 30; me.y = 20;
  const ids = [...ESCORT_ROLES.map(r => r.id), "quad"];
  const drones = ids.map(id => {
    const e = launchDrone(sim, DRONES.get(id), me, { x: 30, y: 20, z: 0, angle: 0 }, -1);
    e.mode = "fly"; e.z = e.alt = 4.5; return e;
  });
  h.ctx.camera.snap(30, 20);
  h.tick(1);
  const view = h.build();
  for (const id of ids) {
    const look = DRONE_LOOKS.get(id);
    expect(view.entities.filter(e => e.shader === "model" && e.params[4] === modelRow(look.model))).toHaveLength(1);
  }
  const shadows = view.entities.filter(e => e.shader === "drone" && e.params[4] === 0);
  expect(shadows).toHaveLength(6);
  ESCORT_ROLES.forEach((r, i) => {
    const frame = DRONE_LOOKS.get(r.id).airframe!, shadow = shadows[i]!;
    expect(shadow.params[11]).toBe(frame.shadow.length);
    expect([...shadow.extra!.slice(0, frame.shadow.length * 4)]).toEqual(frame.shadow.flat().map(Math.fround));
    expect(entityGroup(shadow)).toBe(ENTITY_GROUP.alpha);
  });
  expect(shadows[5]!.params[11]).toBe(0);
  expect(shadows[5]!.extra).toBeUndefined();
  const glowCount = view.entities.filter(e => e.shader === "drone" && e.params[4] === 1).length;
  expect(glowCount).toBeGreaterThanOrEqual(ESCORT_ROLES.reduce((n, r) => n + DRONE_LOOKS.get(r.id).airframe!.lamps.length, 0));
  expect(view.entities.filter(e => e.shader === "drone" && e.params[4] === 2)).toHaveLength(2);
  // Once powered down, the same renderer selects every role's stopped model and emits no powered fields.
  for (const e of drones) { e.mode = "idle"; e.z = 0.1; }
  h.tick(1);
  const stopped = h.build();
  for (const id of ids) expect(stopped.entities.some(e => e.shader === "model" && e.params[4] === modelRow(DRONE_LOOKS.get(id).still))).toBe(true);
  expect(stopped.entities.filter(e => e.shader === "drone")).toHaveLength(0);
});

test("an unseen enemy shield emits neither model, lamps, field nor shadow", () => {
  const h = harness({ entities: true, fog: true, map: DRONE_FIELD_DEF });
  const sim = h.ctx.sim, me = sim.soldier(h.ctx.localId)!, enemy = sim.state.soldiers.find(s => s.team === 1)!;
  me.x = 5.5; me.y = 20.5; enemy.x = 70.5; enemy.y = 20.5;
  const e = launchDrone(sim, DRONES.get("shield-drone"), enemy, { x: 70.5, y: 20.5, z: 0, angle: 0 }, -1);
  e.mode = "fly"; e.z = 4.5;
  h.ctx.camera.snap(e.x, e.y); h.tick(1);
  const view = h.build();
  expect(view.entities.filter(d => d.shader === "drone")).toHaveLength(0);
  expect(view.entities.some(d => d.shader === "model" && d.params[4] === modelRow("shield-drone"))).toBe(false);
});

test('a medic draws one curved, animated treatment channel and stops drawing when treatment ends',()=>{
 const h=harness({entities:true,fog:false,map:DRONE_FIELD_DEF}),sim=h.ctx.sim,me=sim.soldier(h.ctx.localId)!;
 me.x=30;me.y=20;me.hp=40;
 const e=launchDrone(sim,DRONES.get('medic-drone'),me,{x:27,y:20,z:0,angle:0},-1);
 e.mode='fly';e.z=4.5;e.healTarget=me.id;h.ctx.camera.snap(30,20);h.tick(.1);
 const links=()=>h.build().entities.filter(d=>d.order===6.42);
 const first=links();expect(first.length).toBeGreaterThan(80);expect(first.every(d=>d.additive&&d.params[9]!>d.params[8]!)).toBe(true);
 expect(first.filter(d=>d.params[4]===2)).toHaveLength(1);expect(first.some(d=>Math.abs(d.y-20)>.35)).toBe(true);
 const positions=first.map(d=>[d.x,d.y,d.z]);sim.state.time+=.3;h.tick(.3);expect(links().map(d=>[d.x,d.y,d.z])).not.toEqual(positions);
 delete e.healTarget;expect(links()).toHaveLength(0);
 e.healTarget=me.id;e.mode='home';expect(links()).toHaveLength(0);
});

test('a medic link does not expose a patient the local player cannot see',()=>{
 const h=harness({entities:true,fog:true,map:DRONE_FIELD_DEF}),sim=h.ctx.sim,me=sim.soldier(h.ctx.localId)!;
 const ally=sim.addSoldier({name:'Unseen patient',team:me.team,isBot:false,x:70.5,y:40.5});
 me.x=10.5;me.y=20.5;
 const e=launchDrone(sim,DRONES.get('medic-drone'),me,{x:10,y:20,z:0,angle:0},-1);
 e.mode='fly';e.z=4.5;e.healTarget=ally.id;h.ctx.camera.snap(10,20);h.tick(.1);
 expect(h.build().entities.filter(d=>d.order===6.42)).toHaveLength(0);
});
