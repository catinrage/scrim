import { expect, test } from "bun:test";
import { angleDiff } from "../src/core/math";
import { DRONES, ITEMS } from "../src/sim/content";
import { applyDamage } from "../src/sim/damage/damage";
import { launchDrone } from "../src/sim/drone/drone";
import { GROUPS, projectEntity } from "../src/sim/field-groups";
import type { DamageInfo } from "../src/sim/damage/types";
import type { DroneEntity } from "../src/sim/drone/types";
import { droneSim } from "./drone-fixtures";
import { serve } from "./interest-fixtures";
import { addAt, of, runTicks } from "./sim-fixtures";

function scene(id: string, infiniteAmmo = false) {
  const sim = droneSim({ station: false, rules: { botsAi: false, botsFire: false, spawnProtection: 0, infiniteAmmo } });
  const owner = addAt(sim, 20, 15), foe = addAt(sim, 29, 15, { team: 1 });
  const def = DRONES.get(id), drone = launchDrone(sim, def, owner, { x: 18, y: 15, z: 0, angle: 0 }, -1);
  drone.mode = "fly"; drone.z = drone.alt = def.cruise;
  return { sim, owner, foe, drone, def };
}

for (const id of ["assault-drone", "heavy-drone"]) {
  test(`${id} acquires a target before firing and turns at its defined speed without snapping`, () => {
    const { sim, drone, def } = scene(id), m = drone.mounts[0]!, rounds = m.item.mag;
    m.yaw = -1.5;
    runTicks(sim, 1);
    expect(Math.abs(angleDiff(-1.5, m.yaw))).toBeLessThanOrEqual(def.mounts[0]!.turn / 64 + 1e-9);
    const delayTicks = Math.ceil(def.escort!.aimDelay! * 64);
    runTicks(sim, delayTicks - 1);
    expect(m.item.mag).toBe(rounds);
    runTicks(sim, 64);
    expect(m.item.mag).toBeLessThan(rounds);
  });

  test(`${id} loses its lock when a target disappears and delays again on a new target`, () => {
    const { sim, foe, drone } = scene(id), m = drone.mounts[0]!;
    runTicks(sim, 35);
    expect(drone.aimTarget).toBe(foe.id);
    foe.x = 80; sim.world.touch(foe); runTicks(sim, 1);
    expect(drone.aimTarget).toBeUndefined();
    const next = addAt(sim, 27, 15, { team: 1 });
    const rounds = m.item.mag;
    runTicks(sim, 10);
    expect(drone.aimTarget).toBe(next.id); expect(m.item.mag).toBe(rounds);
    const sent = projectEntity(drone, GROUPS.public | GROUPS.presence | GROUPS.owner) as DroneEntity;
    expect(sent.aimTarget).toBeUndefined(); expect(sent.aimFor).toBeUndefined();
  });

  for (const infinite of [false, true]) test(`${id} reloads an empty magazine with ${infinite ? "infinite" : "finite"} reserves, then resumes fire`, () => {
    const { sim, drone, foe } = scene(id, infinite), m = drone.mounts[0]!, ammo = ITEMS.get(m.item.def).ammo!;
    m.item.mag = 1; const reserve = m.item.reserve;
    // Let its final real shot empty the magazine, then keep the target out of view during the reload.
    let shots = 0;
    for (let i = 0; i < 128 && m.item.mag > 0; i++) shots += of(runTicks(sim, 1), "shot").filter(e => e.mountId === drone.id).length;
    expect(shots).toBe(1); expect(m.item.mag).toBe(0);
    foe.x = 80; sim.world.touch(foe);
    const start = of(runTicks(sim, 1), "reload").filter(e => e.mountId === drone.id);
    expect(start.map(e => e.stage)).toEqual(["start"]);
    const duration = ammo.reload.kind === "mag" ? ammo.reload.time : 0;
    const during = runTicks(sim, Math.floor(duration * 64) - 2);
    expect(of(during, "shot").filter(e => e.mountId === drone.id)).toHaveLength(0);
    expect(m.item.mag).toBe(0); expect(m.reloadStage).not.toBe("idle");
    const end = of(runTicks(sim, 3), "reload").filter(e => e.mountId === drone.id);
    expect(end.some(e => e.stage === "done")).toBe(true); expect(m.item.mag).toBe(ammo.magazine);
    expect(m.item.reserve).toBe(infinite ? reserve : reserve - ammo.magazine);
    foe.x = 29; foe.hp = 100; sim.world.touch(foe);
    expect(of(runTicks(sim, 64), "shot").some(e => e.mountId === drone.id)).toBe(true);
  });

  test(`${id} stays silent once its finite reserves are exhausted`, () => {
    const { sim, drone } = scene(id), m = drone.mounts[0]!;
    m.item.mag = m.item.reserve = 0;
    const log = runTicks(sim, 128);
    expect(of(log, "shot").filter(e => e.mountId === drone.id)).toHaveLength(0);
    expect(of(log, "reload").filter(e => e.mountId === drone.id)).toHaveLength(0);
  });
}

const blow = (x = 20, y = 15, type: DamageInfo["type"] = "bullet"): DamageInfo => ({ attackerId: -1, source: "world", type, damage: 20, angle: 0.4, x, y, z: 1, penetration: 0, byId: -1, fromAbove: false });
test("absorption announces only health actually spent, including the shield's final partial hit", () => {
  const { sim, owner, drone } = scene("shield-drone");
  runTicks(sim, 1);
  const got: number[] = []; sim.events.on("shieldAbsorb", e => { expect(e.soldierId).toBe(owner.id); expect(e.droneId).toBe(drone.id); got.push(e.damage); });
  applyDamage(sim, owner.id, blow()); runTicks(sim, 1);
  expect(got).toEqual([12]); expect(owner.hp).toBe(92);
  drone.hp = 2; applyDamage(sim, owner.id, blow()); runTicks(sim, 1);
  expect(got).toEqual([12, 2]); expect(owner.hp).toBe(74); expect(drone.mode).toBe("fall");
  applyDamage(sim, owner.id, blow()); runTicks(sim, 1); expect(got).toEqual([12, 2]);
});

test("direct drone hits, fire, out-of-range blows and spawn protection do not announce absorption", () => {
  const { sim, owner, drone } = scene("shield-drone"); let count = 0;
  runTicks(sim, 1);
  sim.events.on("shieldAbsorb", () => count++);
  applyDamage(sim, drone.id, blow(drone.x, drone.y));
  applyDamage(sim, owner.id, blow(20, 15, "fire"));
  owner.spawnGuard = 1; applyDamage(sim, owner.id, blow()); owner.spawnGuard = 0;
  owner.x = 35; sim.world.touch(owner); applyDamage(sim, owner.id, blow(35));
  runTicks(sim, 1); expect(count).toBe(0);
});

test("absorption feedback reaches the protected co-op player and visible observers, but no unseen enemy", () => {
  const { sim, owner, drone } = scene("shield-drone");
  const ally = addAt(sim, 21, 15), hidden = addAt(sim, 72, 15, { team: 1 });
  runTicks(sim, 1);
  const served = serve(sim, [owner.id, ally.id, hidden.id]);
  applyDamage(sim, ally.id, blow(21)); served.step();
  for (const id of [owner.id, ally.id]) {
    const events = served.frame(id).events.filter(e => e.type === "shieldAbsorb");
    expect(events).toHaveLength(1);
    expect(events[0]!.payload).toMatchObject({ droneId: drone.id, soldierId: ally.id, damage: 12 });
  }
  expect(served.frame(hidden.id).events.filter(e => e.type === "shieldAbsorb")).toHaveLength(0);
});

test("a partially acquired gun target survives snapshot/replay with the same shot timing", () => {
  const { sim } = scene("heavy-drone"); runTicks(sim, 12);
  const copy = droneSim({ station: false }); copy.loadState(sim.snapshot());
  for (let i = 0; i < 128; i++) { runTicks(sim, 1); runTicks(copy, 1); expect(copy.stateHash()).toBe(sim.stateHash()); }
});
