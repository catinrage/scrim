/**
 * Consumables (foundation P3c.3; the `consume` behaviour, sim/items/consume.ts
 * over a channel, sim/items/channel.ts), proven with test-only items: a
 * bandage (2 s held; 10 hp over 3 s, the `mending` status; ends bleeding), a
 * medkit (3.5 s; 50 hp at once; ends burning and bleeding) and an ammo pack
 * (refills every gun's reserve). Letting go, switching away or dying cancels
 * one; used, the stack goes down and what comes next comes up.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import { applyDamage } from "../src/sim/damage/damage";
import { applyStatus, statusAmount, statusOf } from "../src/sim/damage/status";
import { held } from "../src/sim/items/inventory";
import type { ItemDef } from "../src/sim/items/types";
import { TICK_DT } from "../src/sim/types";
import { blow } from "./damage-fixtures";
import { addAt, cmd, hold, of, rangeSim, runTicks, slotItem, SLOT } from "./sim-fixtures";
import { withTestDefs } from "./test-defs";

const consumable = (id: string, name: string, stack: number, fire: ItemDef["fire"]): ItemDef => ({
  id,
  name,
  category: "consumable",
  tags: [],
  weight: 0.2,
  runSpeed: 5,
  drawTime: 0.4,
  stack,
  droppable: false,
  aim: "chest",
  fire,
});
const BANDAGE = consumable("test-consume-bandage", "Test bandage", 3, { kind: "consume", time: 2, heal: 10, healOver: 3, cleanse: ["bandage"], refill: false });
const MEDKIT = consumable("test-consume-medkit", "Test medkit", 1, { kind: "consume", time: 3.5, heal: 50, healOver: 0, cleanse: ["medkit"], refill: false });
const PACK = consumable("test-consume-pack", "Test ammo pack", 1, { kind: "consume", time: 1, heal: 0, healOver: 0, cleanse: [], refill: true });
withTestDefs(ITEMS, BANDAGE, MEDKIT, PACK);

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);
const from = { source: "world", by: -1 };

/** A soldier with three bandages in hand, hurt to 50 and bleeding. */
function bleeder() {
  const sim = rangeSim();
  const s = addAt(sim, 3.5, 4.5);
  for (let i = 0; i < 3; i++) sim.give(s.id, BANDAGE.id);
  s.drawTimer = 0;
  s.hp = 50;
  applyStatus(sim, s, "bleeding", 1, from);
  return { sim, s, bandages: held(s)! };
}

describe("consumables", () => {
  test("a bandage held for its 2 s is used: it stops the bleeding and gives 10 hp back over 3 s; the next one comes up", () => {
    const { sim, s, bandages } = bleeder();
    expect(bandages).toMatchObject({ def: BANDAGE.id, count: 3 });
    const log = hold(sim, s.id, cmd({ buttons: BUTTON.Fire }), 2.1);
    expect(of(log, "busy").map((e) => [e.what, e.state])).toEqual([
      ["consume", "start"],
      ["consume", "done"],
    ]);
    expect(of(log, "use")).toEqual([expect.objectContaining({ soldierId: s.id, item: BANDAGE.id })]);
    expect(of(log, "statusEnd")).toEqual([expect.objectContaining({ targetId: s.id, status: "bleeding", reason: "cleansed" })]);
    expect(statusAmount(s, "mending")).toBeCloseTo(10 / 3, 12);
    expect(bandages.count).toBe(2);
    expect(held(s)).toBe(bandages);
    // Over the next 3 s, the 10 points come back in whole points.
    const heals = of(runTicks(sim, ticks(3.2)), "heal");
    expect(heals.reduce((sum, h) => sum + h.amount, 0)).toBe(10);
    expect(heals.every((h) => h.source === BANDAGE.id)).toBe(true);
    expect(statusOf(s, "mending")).toBeUndefined();
  });

  test("let go before its time, switched away or killed, nothing is used", () => {
    const early = bleeder();
    const log = runTicks(early.sim, ticks(3), (i) => new Map([[early.s.id, cmd({ buttons: i < ticks(1) ? BUTTON.Fire : 0 })]]));
    expect(of(log, "busy").map((e) => e.state)).toEqual(["start", "cancel"]);
    expect(of(log, "use")).toHaveLength(0);
    expect(early.bandages.count).toBe(3);
    expect(statusAmount(early.s, "bleeding")).toBe(1);

    const away = bleeder();
    const cut = runTicks(away.sim, ticks(3), (i) => new Map([[away.s.id, cmd(i === ticks(1) ? { slot: SLOT.primary } : { buttons: BUTTON.Fire })]]));
    expect(of(cut, "busy").map((e) => e.state)).toEqual(["start", "cancel"]);
    expect(away.bandages.count).toBe(3);

    const dead = bleeder();
    runTicks(dead.sim, ticks(1), () => new Map([[dead.s.id, cmd({ buttons: BUTTON.Fire })]]));
    expect(dead.s.busy).not.toBeNull();
    const kill = dead.sim.log.length;
    applyDamage(dead.sim, dead.s.id, blow({ damage: 500 }));
    expect(dead.s.alive).toBe(false);
    expect(dead.s.busy).toBeNull();
    expect(dead.sim.log.slice(kill).find((e) => e.type === "busy")).toMatchObject({ state: "cancel" });
  });

  test("a medkit gives 50 hp at once and ends burning and bleeding; the last of it gone, what was held before comes up", () => {
    const sim = rangeSim();
    const s = addAt(sim, 3.5, 4.5);
    sim.give(s.id, MEDKIT.id);
    s.drawTimer = 0;
    s.hp = 30;
    applyStatus(sim, s, "burning", 1, from);
    applyStatus(sim, s, "bleeding", 1, from);
    const log = hold(sim, s.id, cmd({ buttons: BUTTON.Fire }), 3.6);
    expect(of(log, "heal").map((h) => h.amount)).toEqual([50]);
    expect(of(log, "statusEnd").map((e) => e.status).sort()).toEqual(["bleeding", "burning"]);
    // 30 less what burning and bleeding took in 3.5 s, plus 50.
    expect(s.hp).toBeGreaterThan(50);
    expect(held(s)!.def).toBe("carbine");
    expect(s.items.find((it) => it.def === MEDKIT.id)!.count).toBe(0);
  });

  test("an ammo pack puts every carried gun's reserve back", () => {
    const sim = rangeSim();
    const s = addAt(sim, 3.5, 4.5);
    slotItem(s, SLOT.primary)!.reserve = 0;
    slotItem(s, SLOT.sidearm)!.reserve = 5;
    sim.give(s.id, PACK.id);
    s.drawTimer = 0;
    hold(sim, s.id, cmd({ buttons: BUTTON.Fire }), 1.1);
    expect([slotItem(s, SLOT.primary)!.reserve, slotItem(s, SLOT.sidearm)!.reserve]).toEqual([90, 36]);
  });
});
