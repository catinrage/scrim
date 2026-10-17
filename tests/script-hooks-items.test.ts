/**
 * The hook points of harm and of what hands do (M10 SC2; sim/hooks/harm.ts, sim/hooks/items.ts): a blow after its
 * armour, a status dosed and fading, a round fired, a reload, a pickup, a drop, E on a thing — each changed and
 * cancelled.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { applyDamage } from "../src/sim/damage/damage";
import { applyStatus, statusOf } from "../src/sim/damage/status";
import { PICKUP, spawnDrop } from "../src/sim/drops";
import { held } from "../src/sim/items/inventory";
import { blow } from "./damage-fixtures";
import { addAt, arm, cmd, emptySlot, hold, of, rangeSim, runTicks, SLOT } from "./sim-fixtures";

/** A shooter facing a target 4 m off, on two sides; the shooter's carbine in hand. */
function range() {
  const sim = rangeSim({ rules: { infiniteAmmo: false } });
  const a = addAt(sim, 5.5, 4.5, { team: 0, name: "a" });
  const b = addAt(sim, 9.5, 4.5, { team: 1, name: "b", aim: Math.PI });
  arm(sim, a, "carbine");
  runTicks(sim, 64);
  return { sim, a, b };
}

describe("hurt: a blow after its armour", () => {
  test("its share of health and kevlar changed (whole points), or cancelled: nothing lands, nobody is told", () => {
    const { sim, b } = range();
    b.armour = 100;
    const seen: number[][] = [];
    const off = sim.hooks.hurt.add((_c, p) => (seen.push([p.hp, p.armour]), { hp: p.hp / 2, armour: 0 }));
    const dealt = applyDamage(sim, b.id, blow({ damage: 40, type: "bullet" }));
    // Kevlar took half of the 40 (20), the hook halved the health's 20 and spared the kevlar.
    expect(seen).toEqual([[20, 20]]);
    expect([dealt, b.hp, b.armour]).toEqual([10, 90, 100]);
    off();
    sim.hooks.hurt.add(() => null);
    sim.log.length = 0;
    expect(applyDamage(sim, b.id, blow({ damage: 40 }))).toBe(0);
    expect([b.hp, b.armour, sim.log.length]).toEqual([90, 100, 0]);
  });
});

describe("statuses", () => {
  test("a dose made stronger and longer, or kept off", () => {
    const { sim, b } = range();
    const off = sim.hooks.statusApply.add((_c, p) => (p.status === "burning" ? { amount: 1, hold: 9 } : undefined));
    applyStatus(sim, b, "burning", 0.2, { source: "test", by: -1 });
    expect([statusOf(b, "burning")?.amount, statusOf(b, "burning")?.hold]).toEqual([1, 9]);
    off();
    sim.hooks.statusApply.add(() => null);
    expect(applyStatus(sim, b, "bleeding", 1, { source: "test", by: -1 })).toBeNull();
    expect(statusOf(b, "bleeding")).toBeUndefined();
  });

  test("one that faded out held on: as long as the hook says — cancelled, a tick at a time", () => {
    const { sim, b } = range();
    let more = 2;
    sim.hooks.statusExpire.add((_c, p) => (p.status !== "dazed" ? undefined : more > 0 ? { hold: more-- } : undefined));
    applyStatus(sim, b, "dazed", 1, { source: "test", by: -1, hold: 0.1 });
    const ends = of(runTicks(sim, 64 * 8), "statusEnd").filter((e) => e.status === "dazed");
    expect(ends).toHaveLength(1);
    // It faded, was held 2 s, faded, was held 1 s, faded and ended.
    expect(ends[0]!.at).toBeGreaterThan(sim.state.tick - 64 * 8 + 64 * 3);
  });
});

describe("fire", () => {
  test("cancelled: nothing goes off — no shot, no round spent — and the trigger cycles all the same", () => {
    const { sim, a, b } = range();
    const mag = held(a)!.mag;
    sim.hooks.fire.add(() => null);
    const log = hold(sim, a.id, cmd({ buttons: BUTTON.Fire }), 1);
    expect([of(log, "shot").length, held(a)!.mag, b.hp]).toEqual([0, mag, 100]);
  });

  test("its damage changed (a gun's per bullet), and its spread: what the shot tells is the cone it left with", () => {
    const { sim, a, b } = range();
    const seen: unknown[] = [];
    sim.hooks.fire.add((_c, p) => (seen.push([p.item, p.damage > 0, p.spreadScale]), { damage: 1, spreadScale: 0 }));
    const log = hold(sim, a.id, cmd({ buttons: BUTTON.Fire }), 0.1);
    expect(seen[0]).toEqual(["carbine", true, 1]);
    const shots = of(log, "shot");
    const hits = of(log, "hit").filter((h) => h.targetId === b.id);
    expect(shots.length).toBeGreaterThan(0);
    expect(shots[0]!.spread).toBe(0);
    expect(hits.every((h) => h.damage === 1)).toBe(true);
    expect(b.hp).toBe(100 - hits.length);
  });
});

describe("reload, pickup, drop, E", () => {
  test("a reload cancelled does not start", () => {
    const { sim, a } = range();
    held(a)!.mag = 3;
    sim.hooks.reload.add(() => null);
    const log = hold(sim, a.id, cmd({ buttons: BUTTON.Reload }), 0.5);
    expect([of(log, "reload").length, held(a)!.mag]).toEqual([0, 3]);
  });

  test("a gun walked over: cancelled, it lies where it lay; let through with its magazine changed", () => {
    const { sim, a, b } = range();
    emptySlot(a, SLOT.primary);
    let take = false;
    sim.hooks.pickup.add((_c, p) => (take ? { mag: 1, reserve: 0 } : null));
    spawnDrop(sim, b, { ...held(b)!, uid: sim.state.nextItemUid++ }, 0, { speed: 0, up: 0 }, { x: a.x, y: a.y, z: 0 });
    runTicks(sim, 64);
    expect(sim.world.all(PICKUP).filter((d) => d.rack < 0)).toHaveLength(1);
    take = true;
    runTicks(sim, 2);
    expect(sim.world.all(PICKUP).filter((d) => d.rack < 0)).toHaveLength(0);
    const got = a.items.find((it) => it.def === held(b)!.def)!;
    expect([got.mag, got.reserve]).toEqual([1, 0]);
  });

  test("a drop flung harder, or cancelled: out of the hands, it lies nowhere", () => {
    const { sim, a } = range();
    sim.hooks.drop.add(() => null);
    const before = a.items.length;
    hold(sim, a.id, cmd({ buttons: BUTTON.Drop }), 0.2);
    expect(a.items.length).toBe(before - 1);
    expect(sim.world.all(PICKUP).filter((d) => d.rack < 0)).toHaveLength(0);
  });

  test("E on a thing: the hook is told what, and a cancel does nothing", () => {
    const sim = rangeSim();
    const a = addAt(sim, 3.3, 6.5, { team: 0, name: "a", aim: Math.PI });
    emptySlot(a, SLOT.primary);
    const seen: string[] = [];
    sim.hooks.interact.add((_c, p) => (seen.push(p.kind), null));
    runTicks(sim, 4);
    hold(sim, a.id, cmd({ buttons: BUTTON.Use, aimAngle: Math.PI }), 0.2);
    expect(seen.length).toBeGreaterThan(0);
    expect(a.items.some((it) => it.def === "longshot")).toBe(false);
  });
});
