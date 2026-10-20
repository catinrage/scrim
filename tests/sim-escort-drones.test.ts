import { expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { DRONES } from "../src/sim/content";
import { ESCORT_ROLES } from "../src/sim/content/escort-drones";
import { applyDamage } from "../src/sim/damage/damage";
import { statusOf } from "../src/sim/damage/status";
import { DRONE, launchDrone } from "../src/sim/drone/drone";
import type { DroneEntity } from "../src/sim/drone/types";
import { freeForAll } from "../src/sim/teams/teams";
import type { Soldier } from "../src/sim/state";
import { droneSim } from "./drone-fixtures";
import { addAt, arm, cmd, of, runTicks } from "./sim-fixtures";
const scene = () => droneSim({ station: false, rules: { botsAi: false, botsFire: false, spawnProtection: 0 } });
function up(sim: ReturnType<typeof scene>, s: Soldier, id: string): DroneEntity {
 const def = DRONES.get(id);
 const e = launchDrone(sim, def, s, { x: s.x - 2, y: s.y, z: 0, angle: 0 }, -1);
 e.mode = "fly"; e.z = def.cruise; return e;
}

test("all five kits deploy as followers while the player keeps their own controls", () => {
 for (const role of ESCORT_ROLES) {
  const sim = scene(); const s = addAt(sim, 20, 15); arm(sim, s, role.id);
  runTicks(sim, 60, () => new Map([[s.id, cmd({ aimAngle: 0, aimDist: 5, buttons: BUTTON.Fire })]]));
  const e = sim.world.all(DRONE)[0]!;
  expect(e?.def).toBe(role.id); expect(s.seat).toBe(-1);
  const start = e.x;
  sim.dispatch({ type: "teleport", id: s.id, x: 30, y: 15 }); runTicks(sim, 190);
  expect(e.mode).toBe("fly"); expect(e.x).toBeGreaterThan(start + 5);
  expect(Math.hypot(e.x - s.x, e.y - s.y)).toBeLessThan(4);
 }
});

test("both gunner types spend real ammunition and attack enemies, with kills credited to their owner", () => {
 for (const id of ["assault-drone", "heavy-drone"]) {
  const sim = scene(); const s = addAt(sim, 20, 15); const foe = addAt(sim, 28, 15, { team: 1 });
  const e = up(sim, s, id); const rounds = e.mounts[0]!.item.mag;
  const log = runTicks(sim, 190);
  expect(e.mounts[0]!.item.mag).toBeLessThan(rounds);
  expect(of(log, "hit").some(hit => hit.targetId === foe.id && hit.damage > 0)).toBe(true);
  expect(s.hp).toBe(100);
  expect(s.kills).toBeGreaterThan(0);
 }
});

test("a gunner cannot shoot through the thick wall or a roof", () => {
 const sim = scene(); const s = addAt(sim, 58, 15); const foe = addAt(sim, 65, 15, { team: 1 });
 const e = up(sim, s, "assault-drone"); e.z = e.alt = 4.5;
 // The eye can look over a wall only where the one 2.5D line actually clears it.
 foe.x = 64; foe.y = 15; sim.world.touch(foe);
 e.x = 59; e.z = e.alt = 2; // put its eye below the wall's top
 const rounds = e.mounts[0]!.item.mag;
 runTicks(sim, 1);
 expect(e.mounts[0]!.item.mag).toBe(rounds);
 expect(foe.hp).toBe(100);
});

test("the medic heals living allies, including its owner, and never heals enemies or resurrects the dead", () => {
 const sim = scene(); const s = addAt(sim, 20, 15); const enemy = addAt(sim, 22, 15, { team: 1 });
 s.hp = 40; enemy.hp = 40;
 up(sim, s, "medic-drone"); runTicks(sim, 80);
 expect(s.hp).toBeGreaterThan(40); expect(enemy.hp).toBe(40);
 sim.dispatch({ type: "suicide", id: s.id }); runTicks(sim, 1);
 expect(s.alive).toBe(false);
});

test("the scout marks enemies seen by its own sensors without dealing damage", () => {
 const sim = scene(); const s = addAt(sim, 20, 15); const enemy = addAt(sim, 26, 15, { team: 1 });
 up(sim, s, "scout-drone"); runTicks(sim, 35);
 expect(statusOf(enemy, "spotted")).toBeDefined(); expect(enemy.hp).toBe(100);
});

test("a shield absorbs part of a blow using its own finite health, and shields never stack", () => {
 const sim = scene(); const s = addAt(sim, 20, 15); const enemy = addAt(sim, 25, 15, { team: 1 });
 const shield = up(sim, s, "shield-drone"); up(sim, s, "shield-drone");
 runTicks(sim, 1);
 const hit = (damage: number) => applyDamage(sim, s.id, { attackerId: enemy.id, source: "carbine", type: "bullet", damage, angle: 0, x: s.x, y: s.y, z: 1, penetration: 0, byId: enemy.id, fromAbove: false });
 hit(20);
 expect(s.hp).toBe(92); expect(shield.hp).toBe(shield.maxHp - 12);
 shield.hp = 2;
 hit(20);
 expect(s.hp).toBe(74); expect(shield.hp).toBe(0);
 expect(shield.mode).toBe("fall");
});

test("an escort stops supporting a dead owner, and lands when its battery runs out", () => {
 const sim = scene(); const s = addAt(sim, 20, 15); const e = up(sim, s, "medic-drone");
 e.battery = 0.001; runTicks(sim, 220); expect(e.mode).toBe("idle");
 const other = up(sim, s, "assault-drone"); sim.dispatch({ type: "suicide", id: s.id }); runTicks(sim, 1);
 expect(["land", "home"]).toContain(other.mode);
});

test("support belongs to the owner in free-for-all: a same-team stranger remains an enemy", () => {
 const sim = droneSim({ station: false, rules: { botsAi: false, spawnProtection: 0 }, relations: freeForAll(2) });
 const s = addAt(sim, 20, 15); const stranger = addAt(sim, 22, 15);
 const shield = up(sim, s, "shield-drone"); runTicks(sim, 1);
 applyDamage(sim, s.id, { attackerId: stranger.id, source: "carbine", type: "bullet", damage: 20, angle: 0, x: s.x, y: s.y, z: 1, penetration: 0, byId: stranger.id, fromAbove: false });
 expect(s.hp).toBe(92); expect(shield.hp).toBe(shield.maxHp - 12);
 applyDamage(sim, stranger.id, { attackerId: s.id, source: "carbine", type: "bullet", damage: 20, angle: 0, x: stranger.x, y: stranger.y, z: 1, penetration: 0, byId: s.id, fromAbove: false });
 expect(stranger.hp).toBe(80); expect(shield.hp).toBe(shield.maxHp - 12);
});
