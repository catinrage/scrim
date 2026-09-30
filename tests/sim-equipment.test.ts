/**
 * Phase 6's equipment and consumables in the sim (content/items-equipment.ts,
 * sim/supply/): the bandage's channel — broken by a run or a blow, never by
 * the bleeding's own pulses — stopping the bleeding; the medkit's heal over
 * time; the ammo box's crate topping friends up within its budget; the gas
 * mask keeping `gassed` off; night vision on and off, its battery, and a
 * flashbang popping in front of it; all of it deterministic.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { FLASHBANG_POP } from "../src/sim/content/projectiles";
import { AMMO_CRATE, BANDAGE, MEDKIT } from "../src/sim/content/items-equipment";
import { applyDamage } from "../src/sim/damage/damage";
import { applyStatus, blindness, statusAmount, statusOf } from "../src/sim/damage/status";
import { hashValue } from "../src/sim/hash";
import { held } from "../src/sim/items/inventory";
import { wornIn } from "../src/sim/items/toggle";
import { popFlash } from "../src/sim/projectiles/flash";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { roundsShort, SUPPLY } from "../src/sim/supply/supply";
import { TICK_DT } from "../src/sim/types";
import { blow } from "./damage-fixtures";
import { addAt, cmd, hold, of, rangeSim, runTicks, SLOT, slotItem } from "./sim-fixtures";
import { addGrenade } from "./world-fixtures";

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);
const from = { source: "world", by: -1 };
const FACE = 0;
const EYES = 1;

/** A soldier at (x, 4.5) with `id` given and raised, ready. */
function kitted(id: string, x = 3.5, n = 1): { sim: Sim; s: Soldier } {
  const sim = rangeSim();
  const s = addAt(sim, x, 4.5);
  for (let i = 0; i < n; i++) sim.give(s.id, id);
  s.drawTimer = 0;
  return { sim, s };
}

/** Toggle worn slot `slot` and wait `seconds` for its channel. */
const toggle = (sim: Sim, s: Soldier, slot: number, seconds: number) =>
  runTicks(sim, ticks(seconds), (i) => new Map([[s.id, cmd({ aimAngle: s.aim, ...(i === 0 ? { equip: slot } : {}) })]]));

describe("the bandage", () => {
  test("Fire held 2 s stops the bleeding and gives 10 hp back over 2 s; the bleeding's own pulses never break it", () => {
    const { sim, s } = kitted(BANDAGE.id, 3.5, 3);
    s.hp = 60;
    applyStatus(sim, s, "bleeding", 2, from);
    const log = hold(sim, s.id, cmd({ buttons: BUTTON.Fire }), 2.05);
    expect(of(log, "busy").map((e) => [e.what, e.state])).toEqual([
      ["consume", "start"],
      ["consume", "done"],
    ]);
    // It bled meanwhile (whole points every half second), and that did not stop the wrap.
    expect(of(log, "hit").filter((h) => h.damageType === "bleed").length).toBeGreaterThan(2);
    expect(statusOf(s, "bleeding")).toBeUndefined();
    expect(of(log, "statusEnd")).toEqual([expect.objectContaining({ status: "bleeding", reason: "cleansed" })]);
    const hp = s.hp;
    const heals = of(runTicks(sim, ticks(2.2)), "heal");
    expect(heals.reduce((sum, h) => sum + h.amount, 0)).toBe(10);
    expect(s.hp).toBe(hp + 10);
    expect(held(s)).toMatchObject({ def: BANDAGE.id, count: 2 });
  });

  test("a run breaks it (\"moved\"); a walk does not", () => {
    const run = kitted(BANDAGE.id);
    const log = hold(run.sim, run.s.id, cmd({ buttons: BUTTON.Fire, moveX: 1 }), 2.1);
    expect(of(log, "busy").map((e) => [e.state, e.reason])).toEqual([
      ["start", undefined],
      ["cancel", "moved"],
    ]);
    expect(of(log, "use")).toHaveLength(0);

    const walk = kitted(BANDAGE.id);
    const walked = hold(walk.sim, walk.s.id, cmd({ buttons: BUTTON.Fire | BUTTON.Walk, moveX: 1 }), 2.1);
    expect(of(walked, "busy").map((e) => e.state)).toEqual(["start", "done"]);
    expect(walk.s.x).toBeGreaterThan(5);
  });

  test("a blow landing breaks it (\"hurt\"); the next press starts afresh", () => {
    const { sim, s } = kitted(BANDAGE.id);
    hold(sim, s.id, cmd({ buttons: BUTTON.Fire }), 1);
    expect(s.busy).toMatchObject({ what: "consume", hurt: true, speed: 2.8 });
    const at = sim.log.length;
    applyDamage(sim, s.id, blow({ damage: 5 }));
    expect(s.busy).toBeNull();
    expect(sim.log.slice(at).find((e) => e.type === "busy")).toMatchObject({ state: "cancel", reason: "hurt" });
    const again = runTicks(sim, ticks(2.2), (i) => new Map([[s.id, cmd({ buttons: i === 0 ? 0 : BUTTON.Fire })]]));
    expect(of(again, "busy").map((e) => e.state)).toEqual(["start", "done"]);
  });
});

describe("the medkit", () => {
  test("Fire held 4 s: 50 hp over 6 s as `mending`, burning and bleeding end; the last one used, the gun comes back", () => {
    const { sim, s } = kitted(MEDKIT.id);
    s.hp = 40;
    applyStatus(sim, s, "bleeding", 1, from);
    const log = hold(sim, s.id, cmd({ buttons: BUTTON.Fire }), 3.5);
    // Set alight half a second before it is done: burning's pulses do not break it either.
    applyStatus(sim, s, "burning", 1, from);
    log.push(...hold(sim, s.id, cmd({ buttons: BUTTON.Fire }), 0.55));
    expect(of(log, "busy").map((e) => e.state)).toEqual(["start", "done"]);
    expect(of(log, "statusEnd").map((e) => [e.status, e.reason]).sort()).toEqual([
      ["bleeding", "cleansed"],
      ["burning", "cleansed"],
    ]);
    expect(statusAmount(s, "mending")).toBeCloseTo(50 / 6, 9);
    const hp = s.hp;
    const heals = of(runTicks(sim, ticks(6.2)), "heal");
    expect(heals.reduce((sum, h) => sum + h.amount, 0)).toBe(50);
    expect(s.hp).toBe(hp + 50);
    expect(held(s)!.def).toBe("carbine");
  });
});

describe("the ammo box", () => {
  /** A sapper with an ammo box in hand at (x, 4.5), and a friend and an enemy beside where it goes. */
  function crate(x = 5.5) {
    const { sim, s } = kitted("ammo-box", x);
    const friend = addAt(sim, x + 4, 4.5, { team: 0 });
    const enemy = addAt(sim, x + 4, 6.5, { team: 1 });
    for (const o of [friend, enemy]) {
      slotItem(o, SLOT.primary)!.mag = 0;
      slotItem(o, SLOT.primary)!.reserve = 0;
    }
    return { sim, s, friend, enemy };
  }
  const boxes = (sim: Sim) => sim.world.all(SUPPLY);

  test("held 1.2 s, a crate goes down at the sapper's feet, a little ahead (not at the cursor): the sapper's, six uses; the hands go back to the gun", () => {
    const { sim, s } = crate();
    const log = hold(sim, s.id, cmd({ aimAngle: 0, aimDist: 1.5, buttons: BUTTON.Fire }), 1.25);
    expect(of(log, "busy").map((e) => [e.what, e.state])).toEqual([
      ["deploy", "start"],
      ["deploy", "done"],
    ]);
    const [box] = boxes(sim);
    expect(box).toMatchObject({ kind: "supply", def: "ammo-box", x: 6.1, y: 4.5, owner: s.id, team: 0, left: AMMO_CRATE.uses });
    expect(of(log, "deploy")).toEqual([expect.objectContaining({ item: "ammo-box", entityId: box!.id, kind: "supply" })]);
    expect(held(s)!.def).toBe("carbine");
  });

  test("a friend walking up is topped up — magazine and spare rounds —, an enemy is not, one a little short is not", () => {
    const { sim, s, friend, enemy } = crate();
    hold(sim, s.id, cmd({ aimAngle: 0, aimDist: 1.5, buttons: BUTTON.Fire }), 1.25);
    const box = boxes(sim)[0]!;
    // The sapper itself fired nothing: nothing to hand it.
    expect(box.left).toBe(AMMO_CRATE.uses);
    const walk = (who: Soldier, dx: number, dy: number, seconds: number) => hold(sim, who.id, cmd({ moveX: dx, moveY: dy }), seconds);
    const log = [...walk(friend, -1, 0, 0.8), ...walk(enemy, -1, -0.5, 0.8)];
    expect(of(log, "supply")).toEqual([expect.objectContaining({ entityId: box.id, to: friend.id, stock: "rounds", left: AMMO_CRATE.uses - 1 })]);
    expect(slotItem(friend, SLOT.primary)).toMatchObject({ mag: 30, reserve: 90 });
    expect(slotItem(enemy, SLOT.primary)).toMatchObject({ mag: 0, reserve: 0 });
    // A few rounds short (under a fifth of a full load): it walks past without spending a use.
    slotItem(friend, SLOT.primary)!.mag = 25;
    expect(roundsShort(friend).short).toBe(5);
    expect(of(hold(sim, friend.id, cmd(), 0.5), "supply")).toHaveLength(0);
  });

  test("six top-ups, then it is empty: it lies open 8 s and goes", () => {
    const { sim, s, friend } = crate();
    hold(sim, s.id, cmd({ aimAngle: 0, aimDist: 1.5, buttons: BUTTON.Fire }), 1.25);
    const box = boxes(sim)[0]!;
    friend.x = box.x + 0.6;
    friend.y = box.y;
    const given: number[] = [];
    for (let i = 0; i < AMMO_CRATE.uses + 2; i++) {
      slotItem(friend, SLOT.primary)!.reserve = 0;
      given.push(...of(hold(sim, friend.id, cmd(), 0.1), "supply").map((e) => e.left));
    }
    expect(given).toEqual([5, 4, 3, 2, 1, 0]);
    expect(box.left).toBe(0);
    expect(slotItem(friend, SLOT.primary)!.reserve).toBe(0);
    const ends = of(runTicks(sim, ticks(AMMO_CRATE.linger + 0.2)), "entityEnd");
    expect(ends).toEqual([expect.objectContaining({ entityId: box.id, reason: "empty" })]);
    expect(boxes(sim)).toHaveLength(0);
  });
});

describe("the gas mask", () => {
  test("N/A to the hands: 0.9 s to pull on (the gun stays in hand), then `gassed` does not take; off again, it does", () => {
    const { sim, s } = kitted("gas-mask");
    expect(held(s)!.def).toBe("carbine");
    const on = toggle(sim, s, FACE, 1);
    expect(of(on, "busy").map((e) => [e.what, e.state, e.time])).toEqual([
      ["toggle", "start", 0.9],
      ["toggle", "done", 0.9],
    ]);
    expect(wornIn(s, FACE)).toMatchObject({ def: "gas-mask", on: true });
    expect(applyStatus(sim, s, "gassed", 1, from)).toBeNull();
    expect(statusAmount(s, "gassed")).toBe(0);
    toggle(sim, s, FACE, 1);
    expect(wornIn(s, FACE)!.on).toBe(false);
    expect(applyStatus(sim, s, "gassed", 1, from)).not.toBeNull();
  });
});

describe("night vision", () => {
  test("0.5 s to flip down; the battery drains while on and switches it off flat; off, it recharges and flips down again", () => {
    const { sim, s } = kitted("night-vision");
    const nv = wornIn(s, EYES)!;
    expect(nv.mag).toBe(150);
    toggle(sim, s, EYES, 0.55);
    expect(nv.on).toBe(true);
    runTicks(sim, ticks(10));
    expect(nv.mag).toBeCloseTo(150 - 10, 0);
    nv.mag = 0.05;
    const flat = runTicks(sim, ticks(0.2));
    expect(of(flat, "toggle")).toEqual([expect.objectContaining({ item: "night-vision", on: false })]);
    // Flat, it will not switch on until a tenth of it is back (15 s at a third of a second a second: 45 s).
    expect(of(toggle(sim, s, EYES, 0.6), "toggle")).toHaveLength(0);
    runTicks(sim, ticks(46));
    toggle(sim, s, EYES, 0.55);
    expect(nv.on).toBe(true);
  });

  test("a flashbang popping in front of goggles on whites out deeper and longer than the same flash without", () => {
    const sim = rangeSim();
    // Facing away from it, 6 m off: a partial whiteout, which the goggles make deeper.
    const nv = addAt(sim, 10.5, 3.5, { aim: Math.PI });
    const bare = addAt(sim, 10.5, 5.5, { aim: Math.PI });
    sim.give(nv.id, "night-vision");
    toggle(sim, nv, EYES, 0.55);
    const g = addGrenade(sim, "flash", 16.5, 4.5);
    popFlash(sim, g, FLASHBANG_POP);
    expect(blindness(bare)).toBeGreaterThan(0.2);
    expect(blindness(bare)).toBeLessThan(0.62);
    expect(blindness(nv)).toBeCloseTo(Math.min(1, blindness(bare) * 1.6), 9);
    // Deeper, and as much longer: a second on, the bare eyes see again, the goggles are still white.
    runTicks(sim, ticks(1));
    expect(blindness(bare)).toBe(0);
    expect(blindness(nv)).toBeGreaterThan(0.1);
  });
});

describe("determinism", () => {
  test("the same commands give the same state hash on every tick: bandage, medkit, crate, mask and goggles in use", () => {
    const script = (): number[] => {
      const sim = rangeSim();
      const a = addAt(sim, 3.5, 4.5);
      const b = addAt(sim, 9.5, 4.5);
      for (const id of ["bandage", "bandage", "medkit", "ammo-box", "gas-mask", "night-vision"]) sim.give(a.id, id);
      a.hp = 40;
      applyStatus(sim, a, "bleeding", 2, from);
      slotItem(b, SLOT.primary)!.reserve = 0;
      const hashes: number[] = [];
      const plan = (i: number) => {
        const t = i * TICK_DT;
        if (t < 2.2) return cmd({ slot: 6, buttons: t > 0.5 ? BUTTON.Fire : 0 });
        if (t < 2.3) return cmd({ equip: FACE });
        if (t < 3.4) return cmd({ equip: t < 2.32 ? EYES : -1 });
        if (t < 5.2) return cmd({ slot: 5, aimAngle: 0, aimDist: 1.5, buttons: t > 4 ? BUTTON.Fire : 0 });
        return cmd({ slot: 6, buttons: t > 6 ? BUTTON.Fire : 0 });
      };
      for (let i = 0; i < ticks(12); i++) {
        sim.step(new Map([[a.id, plan(i)], [b.id, cmd({ moveX: i * TICK_DT > 6 ? -1 : 0 })]]));
        hashes.push(hashValue(sim.state));
      }
      return hashes;
    };
    const first = script();
    expect(script()).toEqual(first);
    expect(new Set(first).size).toBeGreaterThan(100);
  });
});
