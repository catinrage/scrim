/**
 * Modes, toggles, worn equipment and channels (foundation P3c.3, §3.5; the
 * `toggle` behaviour, sim/items/modes.ts, toggle.ts, passives.ts,
 * channel.ts), proven with test-only items: a fire selector (auto, burst,
 * semi) on Alt, a suppressor that takes 1.2 s to screw on (a channel: the
 * hands busy, a switch cancels it), a light on a gun, a gas mask and night
 * vision worn and toggled by `Command.equip` — a mask keeps `gassed` off, the
 * goggles scale a flash's `blinded` dose.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { CATEGORIES, ITEMS } from "../src/sim/content";
import { applyStatus, statusAmount } from "../src/sim/damage/status";
import { held } from "../src/sim/items/inventory";
import { fireOf, tagsOf } from "../src/sim/items/modes";
import { botPressOf } from "../src/sim/items/trigger";
import type { HitscanAction, ItemDef } from "../src/sim/items/types";
import { wornIn } from "../src/sim/items/toggle";
import { TICK_DT } from "../src/sim/types";
import { addAt, arm, cmd, hold, of, rangeSim, runTicks, SLOT } from "./sim-fixtures";
import { withTestDefs } from "./test-defs";

const carbine = ITEMS.get("carbine");
const carbineFire = carbine.fire as HitscanAction;

/** Automatic by default; Alt moves the selector: a three-round burst, then single shots, then back. */
const SELECTOR: ItemDef = {
  ...carbine,
  id: "test-toggle-selector",
  name: "Test rifle with a selector",
  modes: [
    { id: "auto", tags: [] },
    { id: "burst", fire: { trigger: { press: "burst", rpm: 300, burst: { count: 3, rpm: 900 } } }, tags: [] },
    { id: "semi", fire: { trigger: { press: "press", rpm: 400 } }, tags: [] },
  ],
  alt: { kind: "toggle", what: "mode", time: 0 },
};
/** Suppressed (less damage, "silenced") by default; Alt screws the suppressor off or on over 1.2 s. */
const SUPPRESSED: ItemDef = {
  ...ITEMS.get("sidearm"),
  id: "test-toggle-suppressed",
  name: "Test suppressed pistol",
  modes: [
    { id: "suppressed", fire: { damage: 22 }, tags: ["silenced"] },
    { id: "bare", tags: [] },
  ],
  alt: { kind: "toggle", what: "mode", time: 1.2 },
};
/** A rifle with a light under its barrel: Alt switches it. */
const LIT: ItemDef = { ...carbine, id: "test-toggle-light", name: "Test rifle with a light", alt: { kind: "toggle", what: "worn", time: 0 } };
const worn = (id: string, name: string, w: ItemDef["worn"]): ItemDef => ({
  id,
  name,
  category: "equipment",
  tags: [],
  weight: 0.8,
  runSpeed: 5,
  drawTime: 0,
  stack: 1,
  droppable: false,
  aim: "chest",
  worn: w,
});
const MASK = worn("test-toggle-mask", "Test gas mask", { slot: "face", toggle: 1, passive: { immune: ["gas-mask"] } });
const MASK_2 = worn("test-toggle-mask-2", "Test gas mask, another", { slot: "face", toggle: 1, passive: { immune: ["gas-mask"] } });
const GOGGLES = worn("test-toggle-goggles", "Test night vision", { slot: "eyes", toggle: 0.5, passive: { doses: { blinded: 1.6 } } });
/** A gun that fires as a 0.5 s charge fills. */
const CHARGER: ItemDef = { ...carbine, id: "test-toggle-charger", name: "Test charge gun", fire: { ...carbineFire, trigger: { press: "charge", rpm: 60, charge: { time: 0.5, fire: "full" } } } };
withTestDefs(ITEMS, SELECTOR, SUPPRESSED, LIT, MASK, MASK_2, GOGGLES, CHARGER);

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);
const FACE = 0;
const EYES = 1;

describe("modes", () => {
  test("Alt moves a fire selector round its modes, and Fire is what the mode makes it: automatic, a burst, one a press", () => {
    const sim = rangeSim();
    const s = addAt(sim, 3.5, 4.5);
    const gun = arm(sim, s, SELECTOR.id);
    const shotsHeld = (): number => of(hold(sim, s.id, cmd({ buttons: BUTTON.Fire }), 1), "shot").length;
    expect(shotsHeld()).toBe(10);
    hold(sim, s.id, cmd(), 0.5);
    const toggles: number[] = [];
    sim.events.on("toggle", (e) => toggles.push(e.mode));
    hold(sim, s.id, cmd({ buttons: BUTTON.Alt }), TICK_DT);
    expect(gun.mode).toBe(1);
    expect(shotsHeld()).toBe(3);
    hold(sim, s.id, cmd(), 0.5);
    hold(sim, s.id, cmd({ buttons: BUTTON.Alt }), TICK_DT);
    expect(shotsHeld()).toBe(1);
    hold(sim, s.id, cmd(), 0.5);
    hold(sim, s.id, cmd({ buttons: BUTTON.Alt }), TICK_DT);
    expect(toggles).toEqual([1, 2, 0]);
    expect(shotsHeld()).toBe(10);
  });

  test("a mode reshapes Fire from the definition (made once) and adds its tags; bots work the trigger the mode makes", () => {
    const burst = fireOf(SELECTOR, { mode: 1 }) as HitscanAction;
    expect(burst.trigger).toEqual({ press: "burst", rpm: 300, burst: { count: 3, rpm: 900 } });
    expect(burst.damage).toBe(carbineFire.damage);
    expect(fireOf(SELECTOR, { mode: 1 })).toBe(burst);
    expect(fireOf(SELECTOR, { mode: 0 })).toBe(SELECTOR.fire);
    expect(Object.isFrozen(burst)).toBe(true);
    expect([0, 1, 2].map((mode) => botPressOf((fireOf(SELECTOR, { mode }) as HitscanAction).trigger))).toEqual(["hold", "tap", "tap"]);
    expect(tagsOf(SUPPRESSED, { mode: 0 })).toEqual(["pistol", "silenced"]);
    expect(tagsOf(SUPPRESSED, { mode: 1 })).toEqual(["pistol"]);
    expect((fireOf(SUPPRESSED, { mode: 0 }) as HitscanAction).damage).toBe(22);
  });

  test("a toggle with a time is a channel: the hands are busy (no round), then the mode changes; a switch cancels it", () => {
    const sim = rangeSim();
    const s = addAt(sim, 3.5, 4.5);
    const pistol = arm(sim, s, SUPPRESSED.id);
    // A suppressed gun comes with its can off (sim/items/modes.ts startMode): screwed on first.
    expect(pistol.mode).toBe(1);
    pistol.mode = 0;
    const log = runTicks(sim, ticks(1.5), (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Alt : BUTTON.Fire })]]));
    const busy = of(log, "busy");
    expect(busy.map((e) => [e.what, e.state])).toEqual([
      ["toggle", "start"],
      ["toggle", "done"],
    ]);
    expect((busy[1]!.at - busy[0]!.at) * TICK_DT).toBeCloseTo(1.2, 1);
    expect(of(log, "shot").filter((e) => e.at <= busy[1]!.at)).toHaveLength(0);
    expect(of(log, "toggle")).toEqual([expect.objectContaining({ soldierId: s.id, item: SUPPRESSED.id, what: "mode", mode: 1 })]);
    expect(pistol.mode).toBe(1);
    expect(s.busy).toBeNull();

    // Again, but the primary's key half way: the channel is cancelled, the mode unchanged.
    hold(sim, s.id, cmd(), 0.5);
    const cut = runTicks(sim, ticks(1.5), (i) => new Map([[s.id, cmd(i === 0 ? { buttons: BUTTON.Alt } : i === 30 ? { slot: SLOT.primary } : {})]]));
    expect(of(cut, "busy").map((e) => e.state)).toEqual(["start", "cancel"]);
    expect(of(cut, "toggle")).toHaveLength(0);
    expect(pistol.mode).toBe(1);
  });

  test("a light on a gun: Alt switches it on and off at once", () => {
    const sim = rangeSim();
    const s = addAt(sim, 3.5, 4.5);
    const gun = arm(sim, s, LIT.id);
    const log = runTicks(sim, 4, (i) => new Map([[s.id, cmd({ buttons: i % 2 === 0 ? BUTTON.Alt : 0 })]]));
    expect(of(log, "toggle").map((e) => [e.what, e.on])).toEqual([
      ["worn", true],
      ["worn", false],
    ]);
    expect(gun.on).toBe(false);
  });
});

describe("worn equipment", () => {
  test("given, it is carried, never raised; Command.equip puts it on over its toggle time, and off again", () => {
    const sim = rangeSim();
    const s = addAt(sim, 3.5, 4.5);
    const switches: string[] = [];
    sim.events.on("switch", (e) => switches.push(e.to));
    sim.give(s.id, MASK.id);
    expect(switches).toEqual([]);
    expect(held(s)!.def).toBe("carbine");
    const mask = wornIn(s, FACE)!;
    expect(mask.def).toBe(MASK.id);
    expect(CATEGORIES.get(MASK.category).worn).toBe(true);
    // Nothing raises it: its category's key, Command.item.
    hold(sim, s.id, cmd({ slot: CATEGORIES.get("equipment").index, item: mask.uid }), 0.1);
    expect(held(s)!.def).toBe("carbine");

    const on = runTicks(sim, ticks(1.2), (i) => new Map([[s.id, cmd(i === 0 ? { equip: FACE } : {})]]));
    expect(of(on, "busy").map((e) => e.state)).toEqual(["start", "done"]);
    expect(of(on, "toggle")).toEqual([expect.objectContaining({ item: MASK.id, what: "worn", on: true })]);
    expect(mask.on).toBe(true);
    // The gun stayed in hand; it could not fire while the mask went on.
    expect(held(s)!.def).toBe("carbine");

    runTicks(sim, ticks(1.2), (i) => new Map([[s.id, cmd(i === 0 ? { equip: FACE } : {})]]));
    expect(mask.on).toBe(false);
  });

  test("on, a gas mask keeps `gassed` off; off, it takes", () => {
    const sim = rangeSim();
    const s = addAt(sim, 3.5, 4.5);
    sim.give(s.id, MASK.id);
    runTicks(sim, ticks(1.1), (i) => new Map([[s.id, cmd(i === 0 ? { equip: FACE } : {})]]));
    expect(applyStatus(sim, s, "gassed", 1, { source: "test", by: -1 })).toBeNull();
    expect(statusAmount(s, "gassed")).toBe(0);
    runTicks(sim, ticks(1.1), (i) => new Map([[s.id, cmd(i === 0 ? { equip: FACE } : {})]]));
    expect(applyStatus(sim, s, "gassed", 1, { source: "test", by: -1 })).not.toBeNull();
    expect(statusAmount(s, "gassed")).toBe(1);
  });

  test("on, night vision scales a flash's `blinded` dose by 1.6; nothing worn changes no dose", () => {
    const sim = rangeSim();
    const s = addAt(sim, 3.5, 4.5);
    const bare = addAt(sim, 5.5, 4.5);
    sim.give(s.id, GOGGLES.id);
    runTicks(sim, ticks(0.6), (i) => new Map([[s.id, cmd(i === 0 ? { equip: EYES } : {})]]));
    expect(wornIn(s, EYES)!.on).toBe(true);
    applyStatus(sim, s, "blinded", 0.5, { source: "test", by: -1 });
    applyStatus(sim, bare, "blinded", 0.5, { source: "test", by: -1 });
    expect(statusAmount(s, "blinded")).toBeCloseTo(0.8, 12);
    expect(statusAmount(bare, "blinded")).toBe(0.5);
  });

  test("putting it on lets go of the trigger: a charge building is lost, and nothing fires until the hands are free", () => {
    const sim = rangeSim();
    const s = addAt(sim, 3.5, 4.5);
    sim.give(s.id, MASK.id);
    arm(sim, s, CHARGER.id);
    const log = runTicks(sim, ticks(2), (i) => new Map([[s.id, cmd({ buttons: BUTTON.Fire, ...(i === ticks(0.25) ? { equip: FACE } : {}) })]]));
    expect(of(log, "charge").map((e) => e.stage).slice(0, 2)).toEqual(["start", "cancel"]);
    const done = of(log, "busy").find((e) => e.state === "done")!;
    // Held on, it charges afresh once the mask is on: its round 0.5 s after that.
    expect(of(log, "shot").every((e) => e.at > done.at)).toBe(true);
    expect(of(log, "shot")).toHaveLength(1);
  });

  test("an empty slot, or hands already busy, toggle nothing; a second face item takes the first one's place", () => {
    const sim = rangeSim();
    const s = addAt(sim, 3.5, 4.5);
    sim.give(s.id, MASK.id);
    expect(of(hold(sim, s.id, cmd({ equip: EYES }), 0.1), "busy")).toHaveLength(0);
    const busy = runTicks(sim, 3, (i) => new Map([[s.id, cmd({ equip: FACE, buttons: i === 1 ? BUTTON.Fire : 0 })]]));
    expect(of(busy, "busy").map((e) => e.state)).toEqual(["start"]);
    sim.give(s.id, MASK_2.id);
    expect(s.items.filter((it) => it.def === MASK.id || it.def === MASK_2.id).map((it) => it.def)).toEqual([MASK_2.id]);
  });
});
