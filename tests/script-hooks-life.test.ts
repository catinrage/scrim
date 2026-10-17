/**
 * The hook layer (M10 SC2; sim/hooks/): how a proposal is put to a point's hooks — in order, change what the point
 * allows, cancel —, and the points of a soldier's life: join, spawn, death, respawn delay.
 */
import { describe, expect, test } from "bun:test";
import { applyDamage } from "../src/sim/damage/damage";
import { createHooks, HOOK_POINTS } from "../src/sim/hooks";
import { changed, HookList, propose, type Intervene } from "../src/sim/hooks/list";
import type { Sim } from "../src/sim/sim";
import { blow } from "./damage-fixtures";
import { addAt, rangeSim, runTicks } from "./sim-fixtures";

interface P {
  readonly n: number;
  readonly s: string;
  readonly fixed: number;
}

describe("a proposal put to a point's hooks", () => {
  test("in order — lower order first, then as they were added —, each seeing what the one before left; only what the point allows is changed", () => {
    const sim = rangeSim();
    const list = new HookList<Intervene<P>>();
    const seen: string[] = [];
    list.add((_c, p) => (seen.push(`late:${p.n}`), { n: p.n + 1 }), 5);
    list.add((_c, p) => (seen.push(`first:${p.n}`), { n: p.n * 10, fixed: 99 }));
    list.add((_c, p) => (seen.push(`second:${p.n}`), { s: "changed" }));
    const out = propose(sim, list, { n: 1, s: "x", fixed: 7 }, { n: "number", s: "string" });
    expect(seen).toEqual(["first:1", "second:10", "late:10"]);
    // (`fixed` is not the point's to change: the hook's 99 is not taken.)
    expect(out).toEqual({ n: 11, s: "changed", fixed: 7 });
  });

  test("a cancel (null) ends it: the hooks after are not asked; a value of the wrong kind is ignored; nothing answered, nothing changed", () => {
    const sim = rangeSim();
    const list = new HookList<Intervene<P>>();
    let asked = 0;
    list.add(() => ({ n: Number.NaN, s: 3 as unknown as string }));
    list.add(() => undefined);
    const p = { n: 1, s: "x", fixed: 0 };
    expect(propose(sim, list, p, { n: "number", s: "string" })).toBe(p);
    list.add(() => null);
    list.add(() => (asked++, undefined));
    expect(propose(sim, list, p, { n: "number" })).toBeNull();
    expect(asked).toBe(0);
    // A scale is a number not below 0; a whole number is whole; a kit is a list of strings.
    expect(changed({ a: 1, b: 1, c: [] as string[] }, { a: -1, b: 1.5, c: ["x", 2 as unknown as string] }, { a: "scale", b: "int", c: "strings" })).toEqual({ a: 1, b: 1, c: [] });
  });

  test("the proposal a hook is handed is frozen: it changes nothing by writing it", () => {
    const sim = rangeSim();
    const list = new HookList<Intervene<P>>();
    list.add((_c, p) => {
      expect(() => ((p as { n: number }).n = 5)).toThrow();
      return undefined;
    });
    expect(propose(sim, list, { n: 1, s: "", fixed: 0 }, { n: "number" })!.n).toBe(1);
  });

  test("with no hook the proposal itself comes back, unfrozen; removing a hook twice is harmless; every point is a list", () => {
    const sim = rangeSim();
    const list = new HookList<Intervene<P>>();
    const p = { n: 1, s: "", fixed: 0 };
    expect(propose(sim, list, p, {})).toBe(p);
    expect(Object.isFrozen(p)).toBe(false);
    const off = list.add(() => null);
    off();
    off();
    expect(list.size).toBe(0);
    const hooks = createHooks();
    expect(HOOK_POINTS.every((k) => hooks[k] instanceof HookList && hooks[k].size === 0)).toBe(true);
    expect(Object.keys(hooks).sort()).toEqual([...HOOK_POINTS].sort());
  });
});

/** A range sim with two soldiers facing each other, on two sides. */
function pair(): { sim: Sim; a: ReturnType<typeof addAt>; b: ReturnType<typeof addAt> } {
  const sim = rangeSim({ rules: { respawnDelay: 1 } });
  const a = addAt(sim, 5.5, 4.5, { team: 0, name: "a" });
  const b = addAt(sim, 9.5, 4.5, { team: 1, name: "b", aim: Math.PI });
  return { sim, a, b };
}

describe("join", () => {
  test("a hook sends a joiner to another team, or refuses it (the action answers -1)", () => {
    const sim = rangeSim();
    sim.hooks.join.add((_c, p) => (p.name === "spy" ? { team: 1 } : p.name === "nobody" ? null : undefined));
    expect(sim.addSoldier({ name: "spy", team: 0 }).team).toBe(1);
    expect(sim.dispatch({ type: "addSoldier", init: { name: "nobody", team: 0 } })).toBe(-1);
    expect(sim.state.soldiers.map((s) => s.name)).toEqual(["spy"]);
    // A team that is none is not taken: it joins where it asked.
    sim.hooks.join.add(() => ({ team: 7 }), 1);
    expect(sim.addSoldier({ name: "x", team: 0 }).team).toBe(0);
  });
});

describe("spawn", () => {
  test("a join's spawn: put elsewhere, facing elsewhere, protected longer, with another kit", () => {
    const sim = rangeSim();
    const seen: unknown[] = [];
    sim.hooks.spawn.add((_c, p) => (seen.push([p.why, p.kit.length > 0]), { x: 20.5, y: 3.5, angle: 1, protection: 4, kit: ["knife", "he", "he"] }));
    const s = sim.addSoldier({ name: "a", team: 0 });
    expect(seen).toEqual([["join", true]]);
    expect([s.x, s.y, s.aim, s.spawnGuard]).toEqual([20.5, 3.5, 1, 4]);
    expect(s.items.map((it) => `${it.def}×${it.count}`).sort()).toEqual(["he×2", "knife×1"]);
    // The spawn event tells where it was put.
    expect(sim.log.filter((e) => e.type === "spawn").map((e) => (e as { x: number }).x)).toEqual([20.5]);
  });

  test("a respawn: cancelled, the dead stay down until something brings them back; let be, they come back as ever", () => {
    const { sim, a } = pair();
    let keep = true;
    sim.hooks.spawn.add((_c, p) => (p.why === "respawn" && keep ? null : undefined));
    applyDamage(sim, a.id, blow({ damage: 500 }));
    runTicks(sim, 64 * 2);
    expect([a.alive, a.respawnTimer]).toEqual([false, -1]);
    keep = false;
    a.respawnTimer = 0.1;
    runTicks(sim, 10);
    expect(a.alive).toBe(true);
  });
});

describe("death", () => {
  test("cancelled, it survives at 1 hp: the blow landed (its hit told), nothing of a death — no event, no score, no drop", () => {
    const { sim, a, b } = pair();
    sim.hooks.death.add(() => null);
    const items = a.items.length;
    applyDamage(sim, a.id, blow({ damage: 500, attackerId: b.id }));
    expect([a.alive, a.hp, a.deaths, b.kills, a.items.length]).toEqual([true, 1, 0, 0, items]);
    expect(sim.log.map((e) => e.type)).toContain("hit");
    expect(sim.log.map((e) => e.type)).not.toContain("death");
  });

  test("its credit changed: another killer, another weapon, a headshot", () => {
    const { sim, a, b } = pair();
    const c = addAt(sim, 12.5, 4.5, { team: 1, name: "c" });
    sim.hooks.death.add(() => ({ killerId: c.id, source: "knife", headshot: true }));
    applyDamage(sim, a.id, blow({ damage: 500, attackerId: b.id, source: "carbine" }));
    const death = sim.log.find((e) => e.type === "death") as { killerId: number; source: string; headshot: boolean };
    expect([death.killerId, death.source, death.headshot, b.kills, c.kills]).toEqual([c.id, "knife", true, 0, 1]);
  });
});

describe("respawn delay", () => {
  test("a hook makes the wait longer; below 0, the dead stay down", () => {
    const { sim, a, b } = pair();
    sim.hooks.respawnDelay.add((_c, p) => (p.soldierId === a.id ? { delay: 3 } : { delay: -1 }));
    applyDamage(sim, a.id, blow({ damage: 500 }));
    applyDamage(sim, b.id, blow({ damage: 500 }));
    expect([a.respawnTimer, b.respawnTimer]).toEqual([3, -1]);
    runTicks(sim, 64 * 2);
    expect([a.alive, b.alive]).toEqual([false, false]);
    runTicks(sim, 64 * 2);
    expect([a.alive, b.alive]).toEqual([true, false]);
  });
});
