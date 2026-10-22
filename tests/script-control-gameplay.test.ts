/** Actual gameplay paths, with real QuickJS bridge coverage and mutation/cancellation assertions. */
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { BUTTON } from "../src/sim/command";
import { BUILDINGS, ITEMS } from "../src/sim/content";
import { applyDamage } from "../src/sim/damage/damage";
import { DUMMY } from "../src/sim/dummies";
import { DROP_LIFETIME, PICKUP, spawnDrop } from "../src/sim/drops";
import { control } from "../src/sim/hooks/control";
import { ammoChange } from "../src/sim/hooks/control-values";
import { startChannel, stepChannel, RUNNING } from "../src/sim/items/channel";
import { held } from "../src/sim/items/inventory";
import { holdItem, holster, switchTo } from "../src/sim/items/switching";
import { toggleNow } from "../src/sim/items/toggle";
import { trySpawnProjectile } from "../src/sim/projectiles/projectile";
import { blast } from "../src/sim/projectiles/blast";
import { complete } from "../src/sim/build/labour";
import { leaveSeat, takeSeat } from "../src/sim/seats/seats";
import { score } from "../src/sim/teams/teams";
import { buildSim, builder, built, pressPlan, putUp } from "./build-fixtures";
import { blow } from "./damage-fixtures";
import { emplacement, emplacementSim } from "./emplacement-fixtures";
import { hostOn, source, NONE } from "./script-host-fixtures";
import { addAt, arm, cmd, DUMMY_RANGE, rangeSim, runTicks } from "./sim-fixtures";

const launch = { def: "he", item: "he", owner: -1, team: -1, x: 6, y: 4, z: 1, vx: 2, vy: 0, vz: 0 };

test("public control proposal types match the host boundary", () => {
  expect(readFileSync("src/script/guest/control-hooks.ts", "utf8")).toBe(readFileSync("src/sim/hooks/control-types.ts", "utf8"));
});

test("weaponSwitch is before effects, cancellable, redirectable, and covers holster", async () => {
  const sim = rangeSim(); const s = addAt(sim, 5, 4); const gun = arm(sim, s, "carbine");
  const knife = s.items.find(i => i.def === "knife")!;
  const h = await hostOn(sim, [source("switch-test", `import {hook} from 'scrim'; hook('beforeWeaponSwitch', () => null);`)]);
  try {
    sim.log.length = 0; s.fireCooldown = 0.4;
    switchTo(sim, s, 2); holster(sim, s);
    expect(s.hand).toBe(gun.uid); expect(s.fireCooldown).toBe(0.4);
    expect(sim.log.some(e => e.type === "switch")).toBe(false);
    h.host.close();
    const off = sim.hooks.weaponSwitch.add(() => ({ toUid: knife.uid }));
    holster(sim, s); expect(s.hand).toBe(knife.uid); off();
    const invalid = sim.hooks.weaponSwitch.add(() => ({ toUid: 999999 }));
    holdItem(sim, s, gun.uid); expect(s.hand).toBe(knife.uid); invalid();
  } finally { h.host.close(); }
});

test("movement/stance/secondary hooks intercept actual commands and tileChanged runs afterward", async () => {
  const sim = rangeSim(); const s = addAt(sim, 5.5, 4.5); arm(sim, s, "longshot");
  const h = await hostOn(sim, [source("control", `import {hook} from 'scrim';
    hook('beforeMove', () => null); hook('beforeStanceChange', () => null); hook('beforeSecondaryAction', () => null);`)]);
  try {
    runTicks(sim, 30, () => new Map([[s.id, cmd({ moveX: 1, buttons: BUTTON.Crouch | BUTTON.Alt })]]));
    expect([s.x, s.crouch, s.scope]).toEqual([5.5, 0, 0]);
    h.host.close(); const crossings: unknown[] = [];
    sim.hooks.tileChanged.add((_c, p) => { crossings.push(p); return null; });
    runTicks(sim, 40, () => new Map([[s.id, cmd({ moveX: 1 })]]));
    expect(s.x).toBeGreaterThan(6); expect(crossings.length).toBeGreaterThan(0);
  } finally { h.host.close(); }
});

test("weapon modes preserve state when cancelled and validate replacement indices", () => {
  const sim = rangeSim(); const s = addAt(sim, 5, 4);
  const def = ITEMS.all.find(i => (i.modes?.length ?? 0) > 1)!; const it = arm(sim, s, def.id);
  const old = it.mode; const off = sim.hooks.weaponModeChange.add(() => null);
  toggleNow(sim, s.id, it, def, "mode"); expect(it.mode).toBe(old); off();
  const bad = sim.hooks.weaponModeChange.add(() => ({ to: 10000 }));
  toggleNow(sim, s.id, it, def, "mode"); expect(it.mode).toBe(old); bad();
});

test("ammoChange cancels a real firing debit and can replace SDK counts", async () => {
  const sim = rangeSim(); const s = addAt(sim, 5, 4); const it = arm(sim, s, "carbine");
  const h = await hostOn(sim, [source("ammo", `import {hook} from 'scrim'; hook('beforeAmmoChange', p => p.reason === 'fire' ? null : {mag:7});`)]);
  try {
    const old = it.mag; sim.log.length = 0;
    runTicks(sim, 20, () => new Map([[s.id, cmd({ buttons: BUTTON.Fire })]]));
    expect(it.mag).toBe(old); expect(sim.log.some(e => e.type === "shot")).toBe(false);
    expect(ammoChange(sim, s.id, it, {mag:10}, "script")).toBe(true); expect(it.mag).toBe(7);
  } finally { h.host.close(); }
});

test("resolved hits and entity damage/destruction run before losing health", () => {
  const sim = rangeSim({ map: DUMMY_RANGE }); const s = addAt(sim, 5, 4); s.spawnGuard = 0;
  const off = sim.hooks.hitResolve.add(() => null);
  expect(applyDamage(sim, s.id, blow({damage:1000}))).toBe(0); expect(s.hp).toBe(100); off();
  const d = sim.world.all(DUMMY)[0]!;
  const cancel = sim.hooks.entityDamage.add(() => null);
  expect(applyDamage(sim, d.id, blow({damage:1000}))).toBe(0); cancel();
  sim.hooks.entityDestroy.add(() => null);
  applyDamage(sim, d.id, blow({damage:1000})); expect(d.hp).toBe(1); expect(d.resetTimer).toBe(0);
});

test("projectile launch cancellation creates nothing; changes precede launch fields", () => {
  const sim = rangeSim(); const off = sim.hooks.projectileLaunch.add(() => null);
  expect(trySpawnProjectile(sim, launch)).toBeNull(); expect(sim.state.entities.some(e => e.kind === "projectile")).toBe(false); off();
  sim.hooks.projectileLaunch.add(() => ({ vx: 8, fuse: 2 }));
  expect(trySpawnProjectile(sim, launch)).toMatchObject({ vx:8, fuse:2 });
});

test("projectileImpact cancellation prevents bounce events and sticking", () => {
  const sim = rangeSim(); const p = trySpawnProjectile(sim, {...launch, z:0.01, vz:-3})!;
  const seen: number[] = [];
  sim.hooks.projectileImpact.add((_ctx, q) => {seen.push(q.projectileId); return null;});
  sim.log.length = 0; sim.step(NONE);
  expect(seen).toContain(p.id); expect(p.bounces).toBe(0); expect(sim.log.some(e => e.type === "bounce")).toBe(false);
});

test("explode cancellation precedes the event, damage and blast effects", () => {
  const sim = rangeSim(); const s = addAt(sim, 6, 4); s.spawnGuard = 0;
  sim.hooks.explode.add(() => null); sim.log.length = 0;
  blast(sim, {id:100,owner:-1,team:-1,item:"he",x:6,y:4,z:0}, {kind:"blast",radius:8,damage:500,lift:0.3,bodyZ:1,penetration:0,tiles:0,push:false,carve:false});
  expect(s.hp).toBe(100); expect(sim.log).toHaveLength(0);
});

test("buildAttempt prevents a site and constructionComplete holds an existing one", () => {
  const sim = buildSim(); const s = builder(sim, 6, 6);
  const def = BUILDINGS.all[0]!; const off = sim.hooks.buildAttempt.add(() => null);
  pressPlan(sim, s, def.id); expect(built(sim)).toHaveLength(0); off();
  const e = putUp(sim, def.id, s, 12, 6, 0, 0.5);
  sim.hooks.constructionComplete.add(() => null); complete(sim, e, def, s.id);
  expect(e.progress).toBe(0.5);
});

test("voluntary seat change can be refused while forced ejection remains possible", () => {
  const sim = emplacementSim(); const e = emplacement(sim); const s = addAt(sim, 9, 6);
  const off = sim.hooks.seatChange.add(() => null);
  expect(takeSeat(sim, s, e, 0)).toBe(false); expect(s.seat).toBe(-1); off();
  expect(takeSeat(sim, s, e, 0)).toBe(true); sim.hooks.seatChange.add(() => null);
  expect(leaveSeat(sim, s, "left")).toBe(false); expect(leaveSeat(sim, s, "died")).toBe(true);
});

test("objective channel cancellation holds progress and prevents completion effects", () => {
  const sim = rangeSim(); const s = addAt(sim, 5, 4);
  const off = sim.hooks.objectiveStart.add(() => null);
  startChannel(sim, s, "defuse-bomb", null, 1, 0); expect(s.busy).toBeNull(); off();
  startChannel(sim, s, "defuse-bomb", null, 1, 0);
  const hold = sim.hooks.objectiveProgress.add(() => null);
  expect(stepChannel(sim, s, cmd())).toBe(RUNNING); expect(s.busy!.left).toBe(1); hold();
  s.busy!.left = 0.001; sim.hooks.objectiveComplete.add(() => null);
  expect(stepChannel(sim, s, cmd())).toBe(RUNNING); expect(s.busy).not.toBeNull();
});

test("scoreChange validates replacements and itemExpire retries without deleting early", () => {
  const sim = rangeSim(); const s = addAt(sim, 5, 4);
  sim.hooks.scoreChange.add(() => ({to:5})); score(sim.state, 0, 1, sim); expect(sim.state.teams[0]!.score).toBe(5);
  spawnDrop(sim, s, held(s)!, 0, {speed:0,up:0}); const d = sim.world.all(PICKUP).at(-1)!; d.age = DROP_LIFETIME;
  const off = sim.hooks.itemExpire.add(() => null); sim.step(NONE); expect(sim.world.all(PICKUP).some(e => e.id === d.id)).toBe(true);
  off(); sim.step(NONE); expect(sim.world.get(d.id)).toBeUndefined();
});

test("notification cancellation does not suppress subsequent listeners", () => {
  const sim=rangeSim(); const seen:number[]=[];
  sim.hooks.tileChanged.add(()=>{seen.push(1); return null;});
  sim.hooks.tileChanged.add(()=>{seen.push(2);});
  control(sim,"tileChanged",{soldierId:0,fromX:0,fromY:0,toX:1,toY:0}); expect(seen).toEqual([1,2]);
});

test("a cancelled stance change emits no completed stance event", async () => {
  const { stepStance }=await import("../src/sim/stance");
  const sim=rangeSim(); const s=addAt(sim,5,4);
  sim.hooks.stanceChange.add(()=>null);sim.log.length=0;
  stepStance(sim,s,cmd({buttons:BUTTON.Crouch}));
  expect(s.crouch).toBe(0);expect(sim.log.some(e=>e.type==="stance")).toBe(false);
});
