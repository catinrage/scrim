/**
 * Spin and heat (foundation P3c.3, §3.5; sim/items/spin.ts, heat.ts,
 * carry.ts), proven with a test-only minigun: it spins up before it fires
 * (held Fire spins it and fires as it gets there; Alt spins it without
 * firing), keeps spinning while held and runs down when let go or put away;
 * every round heats it, at its limit it overheats — no round goes off, held
 * or not — until it has cooled enough (a forced cooldown), and anything not
 * being fired cools, in hand or not.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { CATEGORIES, ITEMS } from "../src/sim/content";
import type { HitscanAction, ItemDef } from "../src/sim/items/types";
import { TICK_DT } from "../src/sim/types";
import { addAt, arm, cmd, hold, of, rangeSim, runTicks, SLOT, slotItem } from "./sim-fixtures";
import { withTestDefs } from "./test-defs";

const HEAVY = CATEGORIES.get("heavy").index;
const carbineFire = ITEMS.get("carbine").fire as HitscanAction;

/** Spins up in 0.9 s (on Fire or Alt), down in 1.4 s; 3000 rpm once spun; 1/16 of heat a round, locked at 1 until 0.5. */
const MINIGUN: ItemDef = {
  ...ITEMS.get("carbine"),
  id: "test-spin-minigun",
  name: "Test minigun",
  category: "heavy",
  weight: 18,
  runSpeed: 4.4,
  ammo: { types: ["556"], magazine: 500, reserve: 500, reload: { kind: "mag", time: 6 } },
  spin: { up: 0.9, down: 1.4, by: "either" },
  heat: { perShot: 1 / 16, coolPerSecond: 0.25, lockAt: 1, unlockAt: 0.5 },
  fire: { ...carbineFire, trigger: { press: "hold", rpm: 3000, needsSpin: true } },
};
/** The same gun that never overheats, and spins only on Alt. */
const { heat: _heat, ...unheated } = MINIGUN;
const COOL_MINIGUN: ItemDef = { ...unheated, id: "test-spin-cool", name: "Test cool minigun", spin: { up: 0.9, down: 1.4, by: "alt" } };
withTestDefs(ITEMS, MINIGUN, COOL_MINIGUN);

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

function gunner(id = MINIGUN.id) {
  const sim = rangeSim();
  const s = addAt(sim, 3.5, 4.5, { primary: null });
  const gun = arm(sim, s, id);
  return { sim, s, gun };
}

describe("spin", () => {
  test("held Fire spins it up over its `up` time, the first round goes off as it gets there, and it keeps spinning while held", () => {
    const { sim, s, gun } = gunner();
    const log = hold(sim, s.id, cmd({ buttons: BUTTON.Fire }), 1.2);
    const shots = of(log, "shot");
    // 0.9 s of spin-up: full on the 58th tick (57.6 ticks), and the first round with it.
    expect(shots[0]!.at).toBe(Math.ceil(0.9 / TICK_DT));
    expect(gun.spin).toBe(1);
    // 3000 rpm from there: 50 a second, the remainder carried.
    expect(shots.length).toBe(1 + Math.floor((ticks(1.2) - shots[0]!.at) * TICK_DT * 50 + 1e-9));
  });

  test("Alt spins it up without firing; then Fire fires at once", () => {
    const { sim, s, gun } = gunner();
    const log = hold(sim, s.id, cmd({ buttons: BUTTON.Alt }), 1);
    expect(gun.spin).toBe(1);
    expect(of(log, "shot")).toHaveLength(0);
    const fire = hold(sim, s.id, cmd({ buttons: BUTTON.Alt | BUTTON.Fire }), TICK_DT);
    expect(of(fire, "shot")).toHaveLength(1);
  });

  test("let go, it runs down over its `down` time; put away, too; a gun that spins on Alt only does not spin on Fire", () => {
    const { sim, s, gun } = gunner();
    hold(sim, s.id, cmd({ buttons: BUTTON.Alt }), 1);
    hold(sim, s.id, cmd(), 0.7);
    expect(gun.spin).toBeCloseTo(1 - (ticks(0.7) * TICK_DT) / 1.4, 9);
    hold(sim, s.id, cmd({ buttons: BUTTON.Alt }), 1);
    hold(sim, s.id, cmd({ slot: SLOT.sidearm }), 1.4);
    expect(gun.spin).toBe(0);

    const alt = gunner(COOL_MINIGUN.id);
    const log = hold(alt.sim, alt.s.id, cmd({ buttons: BUTTON.Fire }), 1.5);
    expect(alt.gun.spin).toBe(0);
    expect(of(log, "shot")).toHaveLength(0);
  });

  test("it does not spin while it is being drawn or reloaded", () => {
    const { sim, s, gun } = gunner();
    s.drawTimer = 0.5;
    hold(sim, s.id, cmd({ buttons: BUTTON.Alt }), 0.25);
    expect(gun.spin).toBe(0);
  });
});

describe("heat", () => {
  test("every round heats it; at its limit it overheats: no round goes off, held or not, until it has cooled to unlockAt", () => {
    const { sim, s, gun } = gunner();
    // Spun up in 0.9 s, sixteen rounds in 0.32 s, 2 s cooling, then a few more rounds.
    const log = hold(sim, s.id, cmd({ buttons: BUTTON.Fire }), 3.3);
    const shots = of(log, "shot");
    const locks = of(log, "overheat");
    expect(locks.map((e) => e.locked)).toEqual([true, false]);
    expect(locks[0]).toMatchObject({ soldierId: s.id, item: MINIGUN.id });
    // Sixteen rounds of 1/16: locked on the sixteenth.
    const before = shots.filter((e) => e.at <= locks[0]!.at);
    expect(before).toHaveLength(16);
    // Held all along, nothing fires while locked; from 1 to 0.5 at 0.25 a second is 2 s (the last round's cycle first).
    expect(shots.some((e) => e.at > locks[0]!.at && e.at < locks[1]!.at)).toBe(false);
    expect((locks[1]!.at - locks[0]!.at) * TICK_DT).toBeGreaterThanOrEqual(2);
    expect((locks[1]!.at - locks[0]!.at) * TICK_DT).toBeLessThan(2 + 3 * TICK_DT);
    // Free again and still held (and spun): it fires on.
    expect(shots.some((e) => e.at > locks[1]!.at)).toBe(true);
    expect(gun.locked).toBe(false);
  });

  test("what is not being fired cools, in hand or put away; the heat stays with the item", () => {
    const { sim, s, gun } = gunner();
    gun.heat = 0.5;
    hold(sim, s.id, cmd(), 1);
    expect(gun.heat).toBe(0.25);
    hold(sim, s.id, cmd({ slot: SLOT.sidearm }), 0.5);
    expect(gun.heat).toBe(0.125);
    // Today's guns neither heat nor spin.
    const other = rangeSim();
    const o = addAt(other, 3.5, 4.5);
    runTicks(other, ticks(1), () => new Map([[o.id, cmd({ buttons: BUTTON.Fire })]]));
    expect(slotItem(o, SLOT.primary)).toMatchObject({ heat: 0, spin: 0, locked: false });
    expect(slotItem(s, HEAVY)).toBe(gun);
  });
});
