/**
 * The HUD's channel dial and status row (foundation P7d; ui/channel-bar.ts,
 * ui/status-row.ts): what they show of the sim's generic channel
 * (`Soldier.busy`), of the statuses a soldier carries and of what it wears.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { applyStatus } from "../src/sim/damage/status";
import { TICK_DT } from "../src/sim/types";
import { BREAK_LABELS, ChannelBar, channelOf } from "../src/ui/channel-bar";
import { statusChips, statusLeft, wornChips } from "../src/ui/status-row";
import { installFakeDom, type FakeDom } from "./fake-dom";
import { addAt, cmd, hold, rangeSim, runTicks } from "./sim-fixtures";

const from = { source: "world", by: -1 };

describe("the channel dial", () => {
  test("names a bandage's channel by its look, fills with it, and says how long is left; free hands show nothing", () => {
    const sim = rangeSim();
    const s = addAt(sim, 3.5, 4.5);
    sim.give(s.id, "bandage");
    s.drawTimer = 0;
    expect(channelOf(s)).toBeNull();
    hold(sim, s.id, cmd({ buttons: BUTTON.Fire }), 0.5);
    const m = channelOf(s)!;
    expect(m).toMatchObject({ what: "consume", item: "bandage", label: "Bandaging", icon: "bandage" });
    expect(m.progress).toBeCloseTo((0.5 - TICK_DT) / 2, 2);
    expect(m.left).toBeCloseTo(2 - 0.5 + TICK_DT, 2);
    // Between ticks it fills on: a frame half a tick before the state shows half a tick less done.
    expect(channelOf(s, 0.5)!.progress).toBeLessThan(m.progress);
  });

  test("a worn toggle says which way it goes; an item with no channel look is \"Placing …\" or \"Using …\"", () => {
    const sim = rangeSim();
    const s = addAt(sim, 3.5, 4.5);
    sim.give(s.id, "gas-mask");
    runTicks(sim, 2, (i) => new Map([[s.id, cmd(i === 0 ? { equip: 0 } : {})]]));
    expect(channelOf(s)!.label).toBe("Mask on");
    runTicks(sim, Math.round(1 / TICK_DT));
    runTicks(sim, 2, (i) => new Map([[s.id, cmd(i === 0 ? { equip: 0 } : {})]]));
    expect(channelOf(s)!.label).toBe("Mask off");
    expect(BREAK_LABELS.hurt).toMatch(/Hit/);
  });
});

describe("the channel dial on the page", () => {
  let dom: FakeDom;
  beforeAll(() => {
    dom = installFakeDom();
  });
  afterAll(() => dom.restore());

  test("a dial that does not change writes nothing: its phase goes to the DOM when it changes (an attribute written is a restyle, whatever it says)", () => {
    const sim = rangeSim();
    const s = addAt(sim, 3.5, 4.5);
    sim.give(s.id, "bandage");
    s.drawTimer = 0;
    const bar = new ChannelBar(document.body, (type, fn) => sim.events.on(type, fn), () => s.id);
    // Every write of a data-* attribute of the dial, as the page would see it (a MutationObserver counts each).
    const writes: string[] = [];
    const data = bar.root.dataset;
    Object.defineProperty(bar.root, "dataset", { value: new Proxy(data, { set: (t, key, value) => (writes.push(`${String(key)}=${String(value)}`), Reflect.set(t, key, value)) }) });
    for (let frame = 0; frame < 5; frame++) bar.render(s, 1);
    expect(writes).toEqual(["phase=idle"]);
    hold(sim, s.id, cmd({ buttons: BUTTON.Fire }), 0.5);
    for (let frame = 0; frame < 5; frame++) bar.render(s, 1);
    expect(writes).toEqual(["phase=idle", "phase=running"]);
    bar.dispose();
  });
});

describe("the status row", () => {
  test("a chip per status its look shows, with the seconds left (hold, then its fade) and a wound's stacks", () => {
    const sim = rangeSim();
    const s = addAt(sim, 3.5, 4.5);
    applyStatus(sim, s, "bleeding", 2, from);
    applyStatus(sim, s, "gassed", 1, from);
    applyStatus(sim, s, "spotted", 1, from);
    const chips = statusChips(s);
    expect(chips.map((c) => [c.id, c.label, c.stacks])).toEqual([
      ["bleeding", "Bleeding", 2],
      ["gassed", "Gassed", 0],
    ]);
    // A heal over time's amount is a rate, not stacks.
    applyStatus(sim, s, "mending", 6, { ...from, hold: 3 });
    expect(statusChips(s).find((c) => c.id === "mending")!.stacks).toBe(0);
    expect(chips[0]!.left).toBeCloseTo(20, 9);
    expect(chips[1]!.left).toBeCloseTo(statusLeft("gassed", 1, 1), 9);
    expect(statusLeft("gassed", 1, 1)).toBeCloseTo(3, 9);
    s.alive = false;
    expect(statusChips(s)).toEqual([]);
  });

  test("the worn kit: the mask and the goggles, their keys, on or off, the goggles' battery", () => {
    const sim = rangeSim();
    const s = addAt(sim, 3.5, 4.5);
    sim.give(s.id, "night-vision");
    sim.give(s.id, "gas-mask");
    const nv = s.items.find((it) => it.def === "night-vision")!;
    nv.mag = 75;
    expect(wornChips(s).map((c) => [c.slot, c.key, c.label, c.on, c.battery])).toEqual([
      [0, "X", "Mask", false, -1],
      [1, "N", "NV", false, 0.5],
      // The flashlight on its shoulder: F's, lit while its light is on.
      [3, "F", "Light", false, -1],
    ]);
    s.flashlight = true;
    expect(wornChips(s)[2]!.on).toBe(true);
    nv.mag = 1;
    expect(wornChips(s)[1]!.flat).toBe(true);
  });
});
