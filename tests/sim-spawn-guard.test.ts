/**
 * Spawn protection (sim/spawn-guard.ts): for `rules.spawnProtection` seconds after each spawn no blow hurts a soldier
 * (a `deflect` says where one struck), statuses that hurt or hold take no dose, bots hold their fire; it ends at once
 * when the soldier fires, throws or uses an item. A bare sim has none.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { DAMAGE_TYPES } from "../src/sim/content";
import { applyDamage, type DamageInfo } from "../src/sim/damage/damage";
import { applyStatus, BLINDED, STUNNED } from "../src/sim/damage/status";
import type { SimEvent } from "../src/sim/events";
import { respawn } from "../src/sim/respawn";
import { endGuardOn, ENDS_GUARD, guarded, SPAWN_PROTECTION } from "../src/sim/spawn-guard";
import { TICK_DT } from "../src/sim/types";
import { addAt, cmd, of, rangeSim, runTicks } from "./sim-fixtures";

/** Ticks it lasts (3 s at 64 Hz: 192). */
const TICKS = Math.round(SPAWN_PROTECTION / TICK_DT);

const guardedSim = () => rangeSim({ rules: { spawnProtection: SPAWN_PROTECTION, infiniteAmmo: true } });

const blow = (attackerId: number, type: string): DamageInfo => ({ attackerId, source: "carbine", damage: 30, angle: 0, x: 20, y: 4.5, z: 1.1, type, penetration: 0, byId: -1, fromAbove: false });

describe("spawn protection", () => {
  test("a bare sim has none", () => {
    const sim = rangeSim();
    const s = addAt(sim, 20, 4.5);
    expect(guarded(s)).toBe(false);
    expect(applyDamage(sim, s.id, blow(-1, "bullet"))).toBe(30);
  });

  test("every kind of damage is turned away whole, and says so with a deflect, never a hit", () => {
    const sim = guardedSim();
    const a = addAt(sim, 10, 4.5);
    const b = addAt(sim, 20, 4.5, { team: 1 });
    const hp = b.hp;
    sim.log.length = 0;
    for (const t of DAMAGE_TYPES.all) expect(applyDamage(sim, b.id, blow(a.id, t.id))).toBe(0);
    expect(b.hp).toBe(hp);
    expect(b.alive).toBe(true);
    expect(b.punch).toBe(0);
    expect(of(sim.log.map((e) => ({ ...e, at: 0 })), "hit")).toHaveLength(0);
    const deflects = of(sim.log.map((e) => ({ ...e, at: 0 })), "deflect");
    expect(deflects.map((e) => e.damageType)).toEqual(DAMAGE_TYPES.all.map((t) => t.id));
    expect(deflects[0]).toMatchObject({ soldierId: b.id, attackerId: a.id, source: "carbine", x: 20, y: 4.5, z: 1.1 });
    // A status's own pulse is not a blow that lands: turned away silently.
    expect(applyDamage(sim, b.id, { ...blow(a.id, "fire"), pulse: true })).toBe(0);
    expect(sim.log.filter((e) => e.type === "deflect")).toHaveLength(DAMAGE_TYPES.all.length);
    // What hurts or holds takes no dose; a flash still whites it out.
    expect(applyStatus(sim, b, "burning", 1, { source: "molotov", by: a.id })).toBeNull();
    expect(applyStatus(sim, b, STUNNED, 1, { source: "taser", by: a.id })).toBeNull();
    expect(applyStatus(sim, b, BLINDED, 1, { source: "flash", by: a.id })).not.toBeNull();
  });

  test("it lasts its time exactly, counted in ticks; then blows land. A respawn gives it again", () => {
    const sim = guardedSim();
    const s = addAt(sim, 20, 4.5, { team: 1 });
    expect(s.spawnGuard).toBe(SPAWN_PROTECTION);
    runTicks(sim, TICKS - 1);
    expect(guarded(s)).toBe(true);
    runTicks(sim, 1);
    expect(guarded(s)).toBe(false);
    expect(applyDamage(sim, s.id, blow(-1, "bullet"))).toBeGreaterThan(0);
    applyDamage(sim, s.id, { ...blow(-1, "bullet"), damage: 1000 });
    expect(s.alive).toBe(false);
    respawn(sim, s);
    expect(s.alive).toBe(true);
    expect(s.spawnGuard).toBe(SPAWN_PROTECTION);
  });

  test("firing ends it at once — the round it fires glances off a protected foe; moving and a flashlight do not end it", () => {
    const sim = guardedSim();
    const a = addAt(sim, 10, 4.5, { primary: "carbine" });
    const b = addAt(sim, 16, 4.5, { team: 1 });
    runTicks(sim, 20, () => new Map([[a.id, cmd({ moveY: 1, buttons: BUTTON.Flashlight })]]));
    expect(guarded(a)).toBe(true);
    const log = runTicks(sim, 1, () => new Map([[a.id, cmd({ aimAngle: Math.atan2(b.y - a.y, b.x - a.x), aimDist: 6, buttons: BUTTON.Fire })]]));
    expect(of(log, "shot")).toHaveLength(1);
    expect(guarded(a)).toBe(false);
    expect(guarded(b)).toBe(true);
    expect(of(log, "deflect")).toMatchObject([{ soldierId: b.id, attackerId: a.id, damageType: "bullet" }]);
    expect(of(log, "hit")).toHaveLength(0);
    expect(b.hp).toBe(100);
  });

  test("each of a soldier's own attacks and uses ends it (a throw, a swing, a launch, an item used …); another's does not", () => {
    const sim = guardedSim();
    const a = addAt(sim, 10, 4.5);
    const b = addAt(sim, 20, 4.5, { team: 1 });
    for (const type of ENDS_GUARD) {
      a.spawnGuard = b.spawnGuard = SPAWN_PROTECTION;
      endGuardOn(sim, { type, soldierId: a.id } as SimEvent);
      expect({ type, a: guarded(a), b: guarded(b) }).toEqual({ type, a: false, b: true });
    }
    for (const type of ["switch", "reload", "scope", "flashlight", "pin", "toggle", "step"] as const) {
      endGuardOn(sim, { type, soldierId: b.id } as SimEvent);
      expect({ type, b: guarded(b) }).toEqual({ type, b: true });
    }
  });

  test("a bot holds its fire at a protected foe in plain sight, then fights once it ends — the same way every run", () => {
    const run = () => {
      const sim = guardedSim();
      const bot = addAt(sim, 10, 4.5, { isBot: true, aim: 0 });
      const foe = addAt(sim, 17, 4.5, { team: 1, aim: Math.PI });
      const during = runTicks(sim, TICKS - 1).filter((e) => e.type === "shot" && e.soldierId === bot.id);
      const after = runTicks(sim, 160).filter((e) => e.type === "shot" && e.soldierId === bot.id);
      return { during: during.length, after: after.length, hurt: foe.hp < 100 || !foe.alive, hash: sim.stateHash() };
    };
    const first = run();
    expect(first.during).toBe(0);
    expect(first.after).toBeGreaterThan(0);
    expect(first.hurt).toBe(true);
    expect(run()).toEqual(first);
  });
});
