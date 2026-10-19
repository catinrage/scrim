/**
 * The flashlight as an item (sim/content/items-equipment.ts FLASHLIGHT; its light: sim/lamp.ts): worn equipment on
 * the left shoulder's strap — the worn slot "shoulder" —, switched by F, taken off with K (or K held and F), picked up
 * with E, given by the sandbox panel; in every loadout that had a light before (the sandbox and the match modes' kit,
 * Strike's, Heist's thieves and guards, Nightfall's survivors), never the Hollow's. Without one F does nothing, and a
 * light whose lamp is taken off goes out.
 */
import { describe, expect, test } from "bun:test";
import { CommandSampler, SHOULDER_SLOT } from "../src/client/controls";
import type { Action, InputSource } from "../src/core/input";
import { CATEGORIES, ITEMS } from "../src/sim/content";
import { FLASHLIGHT, FLASHLIGHT_LAMP } from "../src/sim/content/items-equipment";
import { HEIST_KITS } from "../src/sim/content/heist";
import { SANDBOX_KIT } from "../src/sim/content/kits";
import { HOLLOW_KIT, SURVIVOR_KIT } from "../src/sim/content/nightfall";
import { STRIKE_KITS } from "../src/sim/content/strike";
import { BUTTON, DROP_GEAR_ANY } from "../src/sim/command";
import { wornIn } from "../src/sim/items/toggle";
import { WORN_SLOTS } from "../src/sim/items/types";
import { shiningLamp, wornLamp } from "../src/sim/lamp";
import { OWN_DROP_WAIT } from "../src/sim/pickup";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { addAt, cmd, of, rangeSim, runTicks } from "./sim-fixtures";
import { loose } from "./world-fixtures";

const tap = (sim: Sim, s: Soldier, part: Parameters<typeof cmd>[0]) => runTicks(sim, 2, (k) => new Map([[s.id, k === 0 ? cmd(part) : cmd()]]));
const lamp = (s: Soldier) => s.items.find((it) => it.def === FLASHLIGHT.id);
/** Take `s`'s flashlight away (a test's shortcut: no event, nothing dropped). */
const strip = (s: Soldier): void => {
  s.items = s.items.filter((it) => it.def !== FLASHLIGHT.id);
};

describe("the flashlight is an item", () => {
  test("worn equipment on the shoulder, a lamp: never held, its slot's key no switch, weightless, dropped by hand", () => {
    const def = ITEMS.get("flashlight");
    expect(def).toBe(FLASHLIGHT);
    expect([def.category, CATEGORIES.get(def.category).worn, def.worn?.slot, def.worn?.fixed, def.worn?.lamp, def.weight, def.droppable]).toEqual(["equipment", true, "shoulder", true, FLASHLIGHT_LAMP, 0, "hand"]);
    // The shoulder is a worn slot of its own, appended: the face, the eyes and the arm keep their indices.
    expect(WORN_SLOTS).toEqual(["face", "eyes", "arm", "shoulder"]);
    expect([SHOULDER_SLOT, DROP_GEAR_ANY]).toEqual([3, 4]);
    // One of each worn slot fits, including a category with no overall kind limit (0).
    const capacity = CATEGORIES.get("equipment").capacity;
    expect(capacity === 0 || capacity >= WORN_SLOTS.length).toBe(true);
  });

  test("in every kit that had a light: the sandbox's and the match modes', Strike's, Heist's both sides, Nightfall's survivors — not the Hollow's", () => {
    expect(SANDBOX_KIT.rest).toContain("flashlight");
    for (const kit of STRIKE_KITS) expect(kit.map((e) => e.item)).toContain("flashlight");
    // (A heist guard's is the duty flashlight: a stronger lamp, its beam for the thieves to read.)
    expect([HEIST_KITS.thieves.some((e) => e.item === "flashlight"), HEIST_KITS.guards.some((e) => e.item === "duty-flashlight")]).toEqual([true, true]);
    expect(SURVIVOR_KIT).toContain("flashlight");
    expect(HOLLOW_KIT.some((e) => e.item === "flashlight")).toBe(false);
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    expect(wornLamp(s)).toBe(FLASHLIGHT_LAMP);
    expect(wornIn(s, SHOULDER_SLOT)?.def).toBe("flashlight");
  });

  test("F switches its light while it is worn; without one F does nothing", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    let log = tap(sim, s, { buttons: BUTTON.Flashlight });
    expect([s.flashlight, of(log, "flashlight").map((e) => e.on)]).toEqual([true, [true]]);
    expect(shiningLamp(s)).toBe(FLASHLIGHT_LAMP);
    log = tap(sim, s, { buttons: BUTTON.Flashlight });
    expect([s.flashlight, of(log, "flashlight").map((e) => e.on)]).toEqual([false, [false]]);
    expect(shiningLamp(s)).toBeNull();
    // No lamp: nothing to switch.
    strip(s);
    log = tap(sim, s, { buttons: BUTTON.Flashlight });
    expect([s.flashlight, of(log, "flashlight")]).toEqual([false, []]);
    // Given one (the sandbox panel), F works again.
    sim.give(s.id, "flashlight");
    tap(sim, s, { buttons: BUTTON.Flashlight });
    expect(s.flashlight).toBe(true);
  });

  test("K drops it — the first piece carried, or the shoulder's by name — and its light goes out with it; E takes it up again", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    tap(sim, s, { buttons: BUTTON.Flashlight });
    expect(s.flashlight).toBe(true);
    const uid = lamp(s)!.uid;
    const log = tap(sim, s, { dropGear: SHOULDER_SLOT });
    expect(lamp(s)).toBeUndefined();
    expect([s.flashlight, of(log, "flashlight").map((e) => e.on)]).toEqual([false, [false]]);
    const lying = loose(sim).filter((d) => d.item.def === "flashlight");
    expect(lying.map((d) => d.item.uid)).toEqual([uid]);
    // On the floor its light is no light: F does nothing now.
    tap(sim, s, { buttons: BUTTON.Flashlight });
    expect(s.flashlight).toBe(false);
    // Picked up again (E, once the wait for one's own drop is over): worn, F's again.
    runTicks(sim, Math.ceil((OWN_DROP_WAIT + 0.5) * 64));
    s.x = lying[0]!.x;
    s.y = lying[0]!.y;
    tap(sim, s, { buttons: BUTTON.Use });
    expect(lamp(s)?.uid).toBe(uid);
    tap(sim, s, { buttons: BUTTON.Flashlight });
    expect(s.flashlight).toBe(true);
    // The drop-gear key alone takes off the first piece carried: here the flashlight.
    tap(sim, s, { dropGear: DROP_GEAR_ANY });
    expect([lamp(s), s.flashlight]).toEqual([undefined, false]);
  });

  test("a bot with no lamp never presses F; one with a lamp lights it at night", () => {
    const sim = rangeSim({ rules: { botsAi: false, botFlashlights: true } });
    const lit = addAt(sim, 5.5, 4.5, { isBot: true });
    const dark = addAt(sim, 7.5, 4.5, { isBot: true });
    strip(dark);
    const log = runTicks(sim, 8);
    expect([lit.flashlight, dark.flashlight]).toEqual([true, false]);
    expect(of(log, "flashlight").map((e) => e.soldierId)).toEqual([lit.id]);
  });
});

describe("the drop-gear key with F (client/controls.ts)", () => {
  /** An input with `down` held and `pressed` pressed this frame. */
  const input = (down: readonly Action[], pressed: readonly Action[]): InputSource =>
    ({ isDown: (a: Action) => down.includes(a), pressed: (a: Action) => pressed.includes(a), released: () => false, moveVector: () => ({ x: 0, y: 0 }) }) as unknown as InputSource;
  const aim = { angle: 0, dist: 1 };
  const sample = (c: CommandSampler, i: InputSource) => (c.latch(i), c.next(i, aim));

  test("F pressed alone switches the light; with K held it drops the lamp instead, and switches nothing while it is held", () => {
    const c = new CommandSampler();
    const alone = sample(c, input(["flashlight"], ["flashlight"]));
    expect([(alone.buttons & BUTTON.Flashlight) !== 0, alone.dropGear]).toEqual([true, undefined]);
    sample(c, input([], []));
    sample(c, input(["dropGear"], ["dropGear"]));
    const both = sample(c, input(["dropGear", "flashlight"], ["flashlight"]));
    expect([(both.buttons & BUTTON.Flashlight) !== 0, both.dropGear]).toEqual([false, SHOULDER_SLOT]);
    // K let go of, F still held: still no press of F's; let go of, the next press is one.
    expect(sample(c, input(["flashlight"], [])).buttons & BUTTON.Flashlight).toBe(0);
    sample(c, input([], []));
    expect(sample(c, input(["flashlight"], ["flashlight"])).buttons & BUTTON.Flashlight).toBe(BUTTON.Flashlight);
  });
});
