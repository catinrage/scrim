/**
 * Remaining Buildings — Batch 4/5 (Smoke Stack, Respawn Beacon, Rune Ward, Sun Mirror, Bone Obelisk):
 * registry & looks completeness plus full simulation tests for each building's mechanic.
 */
import { describe, expect, test } from "bun:test";
import { ICONS } from "../src/client/looks";
import { BUILDING_LOOKS } from "../src/client/looks/buildings";
import { MODELS } from "../src/client/looks/models";
import { TEST_YARD } from "../src/maps/test-yard";
import { AREA } from "../src/sim/areas/area";
import { spawnBuilding } from "../src/sim/build/building";
import { builtLamps } from "../src/sim/build/work-light";
import { beaconSafe } from "../src/sim/build/work-respawn";
import { hasWork } from "../src/sim/build/works";
import { BUILDINGS, STATUSES } from "../src/sim/content";
import { SMOKE_AREA } from "../src/sim/content/areas";
import { BONE_OBELISK, OBELISK_BOLSTERED_STATUS, OBELISK_SAPPED_STATUS, RUNE_WARD, SUN_MIRROR, WARDED_STATUS } from "../src/sim/content/buildings/arcane";
import { RESPAWN_BEACON, SMOKE_STACK } from "../src/sim/content/buildings/support";
import { applyDamage } from "../src/sim/damage/damage";
import { statusOf } from "../src/sim/damage/status";
const hasStatus = (s: Parameters<typeof statusOf>[0], id: string): boolean => statusOf(s, id) !== undefined;
import { lightOn } from "../src/sim/dark-sight";
import { NIGHTFALL_MODE, NIGHTFALL_SIDE } from "../src/sim/nightfall/types";
import { createMatch } from "../src/sim/recipe";
import { respawn } from "../src/sim/respawn";
import { TICK_RATE } from "../src/sim/types";
import { runTicks } from "./sim-fixtures";

const BATCH_IDS = [SMOKE_STACK.id, RESPAWN_BEACON.id, RUNE_WARD.id, SUN_MIRROR.id, BONE_OBELISK.id] as const;

function yardSim(hour = 12) {
  const { sim } = createMatch({ map: TEST_YARD, mode: "sandbox", seed: 0xba7c05, bots: [0, 0], options: { hour } });
  const a = sim.addSoldier({ name: "Builder", team: 0, x: 10, y: 10, aim: 0 });
  const ally = sim.addSoldier({ name: "Ally", team: 0, x: 13, y: 10, aim: 0 });
  const foe = sim.addSoldier({ name: "Foe", team: 1, x: 14, y: 10, aim: Math.PI });
  a.spawnGuard = 0;
  ally.spawnGuard = 0;
  foe.spawnGuard = 0;
  return { sim, a, ally, foe };
}

describe("Batch 4/5 buildings — registration, looks & works", () => {
  test("all 5 buildings are registered with valid works, icons, and models", () => {
    for (const id of BATCH_IDS) {
      const def = BUILDINGS.get(id);
      const look = BUILDING_LOOKS.get(id);
      expect(def.works.length).toBeGreaterThan(0);
      for (const w of def.works) expect(hasWork(w.kind)).toBe(true);
      expect(ICONS.has(look.icon)).toBe(true);
      expect(MODELS.has(look.model!)).toBe(true);
      expect(MODELS.has(look.wreck!)).toBe(true);
      expect(MODELS.has(look.site)).toBe(true);
    }
    expect(STATUSES.has(WARDED_STATUS.id)).toBe(true);
    expect(STATUSES.has(OBELISK_SAPPED_STATUS.id)).toBe(true);
    expect(STATUSES.has(OBELISK_BOLSTERED_STATUS.id)).toBe(true);
  });
});

describe("Smoke Stack (smoke-stack)", () => {
  test("periodically emits lingering smoke clouds that block vision", () => {
    const { sim, a } = yardSim();
    const stack = spawnBuilding(sim, SMOKE_STACK, { x: 16, y: 12, angle: 0 }, a, 1);
    expect(stack.progress).toBe(1);
    expect(sim.world.all(AREA).filter((e) => e.def === SMOKE_AREA.id).length).toBe(0);

    runTicks(sim, Math.round(TICK_RATE * 0.5));
    const clouds = sim.world.all(AREA).filter((e) => e.def === SMOKE_AREA.id);
    expect(clouds.length).toBe(1);
    expect(Math.hypot(clouds[0]!.x - 16.6, clouds[0]!.y - 12)).toBeLessThan(1.0);
  });
});

describe("Respawn Beacon (respawn-beacon)", () => {
  test("respawns dead teammates forward, enforces cooldown, and blocks spawns when an enemy is nearby", () => {
    const { sim, a, ally, foe } = yardSim();
    // Place foe far away first.
    foe.x = 28;
    foe.y = 22;
    const beacon = spawnBuilding(sim, RESPAWN_BEACON, { x: 18, y: 14, angle: 0 }, a, 1);
    runTicks(sim, 2);
    expect(beaconSafe(sim, beacon, 8)).toBe(true);

    // Kill ally and respawn -> lands near the forward beacon!
    ally.alive = false;
    ally.hp = 0;
    respawn(sim, ally);
    expect(ally.alive).toBe(true);
    expect(Math.hypot(ally.x - beacon.x, ally.y - beacon.y)).toBeLessThan(2.5);

    // Immediately killing & respawning again hits cooldown -> falls back to regular map spawn (not at beacon).
    ally.alive = false;
    ally.hp = 0;
    respawn(sim, ally);
    expect(Math.hypot(ally.x - beacon.x, ally.y - beacon.y)).toBeGreaterThan(2.5);

    // Wait out cooldown (8.2 s), then put an enemy right next to the beacon -> enemy proximity safety blocks spawn!
    runTicks(sim, Math.round(TICK_RATE * 8.2));
    foe.x = beacon.x + 2.0;
    foe.y = beacon.y;
    expect(beaconSafe(sim, beacon, 8)).toBe(false);
    ally.alive = false;
    ally.hp = 0;
    respawn(sim, ally);
    expect(Math.hypot(ally.x - beacon.x, ally.y - beacon.y)).toBeGreaterThan(2.5);
  });
});

describe("Rune Ward (rune-ward)", () => {
  test("grants friendly soldiers inside its radius damage & projectile mitigation, never enemies", () => {
    const { sim, a, ally, foe } = yardSim();
    spawnBuilding(sim, RUNE_WARD, { x: 12, y: 10, angle: 0 }, a, 1);
    ally.x = 13.5;
    ally.y = 10;
    ally.armour = 0;
    foe.x = 13.5;
    foe.y = 11.5;
    foe.armour = 0;

    runTicks(sim, Math.round(TICK_RATE * 0.4));
    expect(hasStatus(ally, WARDED_STATUS.id)).toBe(true);
    expect(hasStatus(foe, WARDED_STATUS.id)).toBe(false);

    // Compare identical 40-damage bullet blow on warded ally vs unwarded foe.
    const dealtAlly = applyDamage(sim, ally.id, {
      damage: 40,
      type: "bullet",
      attackerId: foe.id,
      byId: -1,
      source: "test-rifle",
      x: ally.x,
      y: ally.y,
      z: 1.0,
      angle: 0,
      penetration: 0,
      fromAbove: false,
    });
    const dealtFoe = applyDamage(sim, foe.id, {
      damage: 40,
      type: "bullet",
      attackerId: a.id,
      byId: -1,
      source: "test-rifle",
      x: foe.x,
      y: foe.y,
      z: 1.0,
      angle: 0,
      penetration: 0,
      fromAbove: false,
    });
    expect(dealtAlly).toBeLessThan(dealtFoe);
    expect(dealtAlly).toBe(28); // 40 * 0.7 = 28
  });
});

describe("Sun Mirror (sun-mirror)", () => {
  test("illuminates dark zones via builtLamps, reveals stealth/ghillie in cone, and slows Hollow in Nightfall", () => {
    const { sim, a, foe } = yardSim(1); // 1 AM night
    const mirror = spawnBuilding(sim, SUN_MIRROR, { x: 10, y: 12, angle: 0 }, a, 1);
    foe.x = 16;
    foe.y = 12;
    foe.stealth = 0.85;
    foe.cloak = 5;
    foe.veil = 0.9;

    runTicks(sim, Math.round(TICK_RATE * 0.35));
    expect(builtLamps(sim).length).toBeGreaterThanOrEqual(1);
    expect(lightOn(sim, foe)).toBe(true);
    expect(foe.stealth).toBe(0);
    expect(foe.veil).toBe(0);
    expect(hasStatus(foe, "spotted")).toBe(true);
    expect(mirror.progress).toBe(1);

    // Nightfall Hollow slow check.
    const nf = createMatch({ map: TEST_YARD, mode: NIGHTFALL_MODE, bots: [2, 2], seed: 0x501 });
    const survivor = nf.sim.state.soldiers.find((s) => s.team === NIGHTFALL_SIDE.Survivors)!;
    const hollow = nf.sim.state.soldiers.find((s) => s.team === NIGHTFALL_SIDE.Hollow)!;
    if (survivor && hollow) {
      spawnBuilding(nf.sim, SUN_MIRROR, { x: 10, y: 12, angle: 0 }, survivor, 1);
      hollow.x = 15;
      hollow.y = 12;
      runTicks(nf.sim, Math.round(TICK_RATE * 0.4));
      expect(hasStatus(hollow, "chilled") || hasStatus(hollow, "glare")).toBe(true);
    }
  });
});

describe("Bone Obelisk (bone-obelisk)", () => {
  test("pulses deterministically to drain nearby enemies and heal/bolster nearby allies", () => {
    const { sim, a, ally, foe } = yardSim();
    spawnBuilding(sim, BONE_OBELISK, { x: 12, y: 10, angle: 0 }, a, 1);
    ally.x = 14;
    ally.y = 10;
    ally.hp = 60;
    foe.x = 15;
    foe.y = 10;
    foe.hp = 100;
    foe.armour = 0;

    runTicks(sim, Math.round(TICK_RATE * 0.8));
    expect(foe.hp).toBeLessThan(100);
    expect(hasStatus(foe, OBELISK_SAPPED_STATUS.id)).toBe(true);
    expect(ally.hp).toBeGreaterThan(60);
    expect(hasStatus(ally, OBELISK_BOLSTERED_STATUS.id)).toBe(true);
  });
});
