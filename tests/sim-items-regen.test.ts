/**
 * What refills by itself (foundation P3c.3; sim/items/regen.ts), proven with
 * test-only items: an energy cell that puts rounds back into its magazine
 * while it is not being fired, and night vision whose battery drains while it
 * is on, switches off flat and recharges while off.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import { newItem } from "../src/sim/items/inventory";
import { wornIn } from "../src/sim/items/toggle";
import type { HitscanAction, ItemDef } from "../src/sim/items/types";
import { TICK_DT } from "../src/sim/types";
import { addAt, arm, cmd, hold, of, rangeSim, runTicks } from "./sim-fixtures";
import { withTestDefs } from "./test-defs";

/** Ten rounds in its cell, two a second back while it is not fired, nothing to reload. */
const CELL: ItemDef = {
  ...ITEMS.get("carbine"),
  id: "test-regen-cell",
  name: "Test energy rifle",
  ammo: { types: ["556"], magazine: 10, reserve: 0, reload: { kind: "none" }, regen: 2 },
  fire: { ...(ITEMS.get("carbine").fire as HitscanAction), trigger: { press: "hold", rpm: 600 } },
};
/** Two seconds of battery, half a second back a second while off; on and off at once. */
const GOGGLES: ItemDef = {
  id: "test-regen-goggles",
  name: "Test night vision",
  category: "equipment",
  tags: [],
  weight: 0.6,
  runSpeed: 5,
  drawTime: 0,
  stack: 1,
  droppable: false,
  aim: "chest",
  worn: { slot: "eyes", toggle: 0, passive: { doses: { blinded: 1.6 }, battery: 2, recharge: 0.5 } },
};
withTestDefs(ITEMS, CELL, GOGGLES);

const EYES = 1;

describe("a magazine that refills by itself", () => {
  test("rounds come back at its rate while it is not fired — whole rounds — up to its size; none while it fires", () => {
    const sim = rangeSim();
    const s = addAt(sim, 3.5, 4.5);
    const cell = arm(sim, s, CELL.id);
    // 600 rpm: four rounds in 0.4 s; no round comes back meanwhile.
    const log = hold(sim, s.id, cmd({ buttons: BUTTON.Fire }), 0.4);
    expect(of(log, "shot")).toHaveLength(4);
    expect(cell.mag).toBe(6);
    // Two a second: one back every 32 ticks once the last round's cycle is over.
    hold(sim, s.id, cmd(), 1);
    expect(cell.mag).toBe(8);
    hold(sim, s.id, cmd(), 1.5);
    expect(cell).toMatchObject({ mag: 10, regen: 0, reserve: 0 });
  });

  test("run dry, it clicks; a moment later it has a round again; R does nothing (nothing to reload)", () => {
    const sim = rangeSim();
    const s = addAt(sim, 3.5, 4.5);
    const cell = arm(sim, s, CELL.id);
    cell.mag = 0;
    const dry = hold(sim, s.id, cmd({ buttons: BUTTON.Fire }), TICK_DT);
    expect(of(dry, "dryfire")).toHaveLength(1);
    expect(of(dry, "reload")).toHaveLength(0);
    hold(sim, s.id, cmd({ buttons: BUTTON.Reload }), 0.5);
    expect(cell.mag).toBe(1);
    expect(s.reloadStage).toBe("idle");
    expect(of(hold(sim, s.id, cmd({ buttons: BUTTON.Fire }), TICK_DT), "shot")).toHaveLength(1);
  });
});

describe("a battery", () => {
  test("a fresh one is full; on, it drains, and flat it switches off; off, it recharges; flat, it will not switch on", () => {
    expect(newItem({ nextItemUid: 1 }, GOGGLES.id).mag).toBe(2);
    const sim = rangeSim();
    const s = addAt(sim, 3.5, 4.5);
    sim.give(s.id, GOGGLES.id);
    const nv = wornIn(s, EYES)!;
    const on = runTicks(sim, Math.round(2.5 / TICK_DT), (i) => new Map([[s.id, cmd(i === 0 ? { equip: EYES } : {})]]));
    const toggles = of(on, "toggle");
    expect(toggles.map((e) => e.on)).toEqual([true, false]);
    // On for its two seconds of use: 128 ticks, the one it went on included.
    expect((toggles[1]!.at - toggles[0]!.at + 1) * TICK_DT).toBeCloseTo(2, 9);
    expect(nv.on).toBe(false);
    // Off, half a second back a second, from the tick after it went flat.
    expect(nv.mag).toBeCloseTo(0.5 * (sim.state.tick - toggles[1]!.at) * TICK_DT, 12);
    // Flat, it will not switch on until a tenth of it is back (0.2 s of charge: 0.4 s of recharging).
    nv.mag = 0;
    // It is asked every other tick until it goes on.
    const from = sim.state.tick;
    const tries = runTicks(sim, Math.round(0.5 / TICK_DT), (i) => new Map([[s.id, cmd({ equip: !nv.on && i % 2 === 0 ? EYES : -1 })]]));
    const back = of(tries, "toggle");
    expect(back.map((e) => e.on)).toEqual([true]);
    expect((back[0]!.at - from) * TICK_DT).toBeGreaterThanOrEqual(0.4);
  });
});
