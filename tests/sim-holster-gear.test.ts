/**
 * The owner's asks of 2026-10-07: 0 puts the hands away (`BUTTON.Holster`, sim/items/switching.ts `holster`), and
 * worn equipment — never held — is dropped with the drop-gear key (`Command.dropGear`, sim/drop-hand.ts): tapped, the
 * first piece; held with a worn slot's key, that slot's. The client's sampler turns the keys into the command.
 */
import { describe, expect, test } from "bun:test";
import { CommandSampler } from "../src/client/controls";
import type { Action, InputSource } from "../src/core/input";
import { DEFAULT_BINDINGS } from "../src/core/bindings";
import { BUTTON, DROP_GEAR_ANY, sanitizeCommand } from "../src/sim/command";
import { HANDS, held, NO_ITEM } from "../src/sim/items/inventory";
import { WORN_SLOTS } from "../src/sim/items/types";
import { putIn } from "../src/sim/loadout";
import { OWN_DROP_WAIT } from "../src/sim/pickup";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { addAt, arm, cmd, of, rangeSim, runTicks } from "./sim-fixtures";
import { loose } from "./world-fixtures";

const EYES = WORN_SLOTS.indexOf("eyes");

/** One tick of `part` for `s`, then a tick of nothing: the log. */
const tap = (sim: Sim, s: Soldier, part: Parameters<typeof cmd>[0]) => runTicks(sim, 2, (k) => new Map([[s.id, k === 0 ? cmd(part) : cmd()]]));

describe("holster (0)", () => {
  test("the hands hold nothing: the switch says so, Fire does nothing, a key or Q takes a weapon up again", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    const gun = held(s)!;
    const log = tap(sim, s, { buttons: BUTTON.Holster });
    expect(s.hand).toBe(NO_ITEM);
    expect(of(log, "switch").map((e) => [e.from, e.to, e.slot])).toEqual([["carbine", HANDS.id, NO_ITEM]]);
    const mag = gun.mag;
    const fire = runTicks(sim, 30, () => new Map([[s.id, cmd({ buttons: BUTTON.Fire })]]));
    expect([of(fire, "shot").length, gun.mag]).toEqual([0, mag]);
    // Q goes back to what was put away; holstered again, the sidearm's key takes the sidearm up.
    tap(sim, s, { buttons: BUTTON.Last });
    expect(held(s)).toBe(gun);
    tap(sim, s, { buttons: BUTTON.Holster });
    tap(sim, s, { slot: 1 });
    expect(held(s)!.def).toBe("sidearm");
    // Nothing in hand already: a press does nothing more.
    tap(sim, s, { buttons: BUTTON.Holster });
    expect(of(tap(sim, s, { buttons: BUTTON.Holster }), "switch")).toEqual([]);
  });

  test("what the hands were doing stops: a reload is cancelled, a pulled pin goes back in", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    held(s)!.mag = 3;
    tap(sim, s, { buttons: BUTTON.Reload });
    expect(s.reloadStage).not.toBe("idle");
    tap(sim, s, { buttons: BUTTON.Holster });
    expect([s.reloadStage, s.hand]).toEqual(["idle", NO_ITEM]);
    arm(sim, s, "he");
    runTicks(sim, 40, () => new Map([[s.id, cmd({ buttons: BUTTON.Fire })]]));
    expect(s.grenadeHold).toBeGreaterThan(0);
    runTicks(sim, 1, () => new Map([[s.id, cmd({ buttons: BUTTON.Fire | BUTTON.Holster })]]));
    expect([s.grenadeHold, s.hand]).toEqual([0, NO_ITEM]);
  });
});

describe("drop gear", () => {
  test("night vision comes off with its battery, switched off; another takes it with E, worn, not in hand", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    const other = addAt(sim, 14.5, 4.5, { aim: Math.PI });
    const nv = putIn(sim.state, s, "night-vision");
    nv.on = true;
    nv.mag = 77;
    tap(sim, s, { dropGear: EYES });
    expect(s.items.includes(nv)).toBe(false);
    const [d] = loose(sim);
    expect(d!.item).toMatchObject({ uid: nv.uid, def: "night-vision", mag: 77, on: false });
    runTicks(sim, Math.ceil((OWN_DROP_WAIT + 0.5) * 64));
    other.x = d!.x + 0.4;
    other.y = d!.y;
    tap(sim, other, { buttons: BUTTON.Use, aimAngle: Math.PI });
    // (Carried and off, its battery comes back a third of a second a second: a tick's worth since.)
    const worn = other.items.find((it) => it.def === "night-vision")!;
    expect([worn.uid, worn.on]).toEqual([nv.uid, false]);
    expect(worn.mag).toBeCloseTo(77, 1);
    expect(held(other)!.def).toBe("carbine");
  });

  test("the key tapped drops the first piece carried, worn in a slot or not; a slot with nothing worn drops nothing", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    putIn(sim.state, s, "lockpick");
    putIn(sim.state, s, "gas-mask");
    tap(sim, s, { dropGear: EYES });
    expect(loose(sim)).toEqual([]);
    // (The flashlight on its shoulder came with its kit: it is the first piece.)
    tap(sim, s, { dropGear: DROP_GEAR_ANY });
    tap(sim, s, { dropGear: DROP_GEAR_ANY });
    tap(sim, s, { dropGear: DROP_GEAR_ANY });
    expect(loose(sim).map((d) => d.item.def)).toEqual(["flashlight", "lockpick", "gas-mask"]);
    expect(s.items.some((it) => it.def === "flashlight" || it.def === "lockpick" || it.def === "gas-mask")).toBe(false);
  });

  test("a cloak (never switched) is on wherever it is; a command's drop-gear is checked", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    putIn(sim.state, s, "nightveil");
    tap(sim, s, { dropGear: WORN_SLOTS.indexOf("arm") });
    expect(loose(sim)[0]!.item).toMatchObject({ def: "nightveil", on: true });
    expect([sanitizeCommand(cmd({ dropGear: 9 })).dropGear, sanitizeCommand(cmd({ dropGear: 1.5 })).dropGear, sanitizeCommand(cmd({ dropGear: DROP_GEAR_ANY })).dropGear]).toEqual([undefined, undefined, DROP_GEAR_ANY]);
  });
});

/** Keys held and pressed this frame (a test's devices). */
class Keys implements InputSource {
  readonly down = new Set<Action>();
  readonly now = new Set<Action>();
  readonly up = new Set<Action>();
  mouseX = 0;
  mouseY = 0;
  mouseInside = false;
  viewWidth = 100;
  viewHeight = 100;
  isDown = (a: Action) => this.down.has(a);
  pressed = (a: Action) => this.now.has(a);
  released = (a: Action) => this.up.has(a);
  moveVector = () => ({ x: 0, y: 0 });
  aimStick = () => null;
  /** One frame: `press` go down (and stay), `release` come up. */
  frame(press: Action[], release: Action[] = []): this {
    this.now.clear();
    this.up.clear();
    for (const a of press) (this.now.add(a), this.down.add(a));
    for (const a of release) (this.up.add(a), this.down.delete(a));
    return this;
  }
}

describe("the keys", () => {
  const aim = { angle: 0, dist: 4 };
  const sample = (c: CommandSampler, k: Keys) => (c.latch(k), c.next(k, aim));

  test("0 holsters and K drops gear by default", () => {
    expect([DEFAULT_BINDINGS.holster, DEFAULT_BINDINGS.dropGear]).toEqual(["Digit0", "KeyK"]);
  });

  test("the holster key is a button; the drop-gear key tapped drops the first piece, held with a worn key that slot's", () => {
    const c = new CommandSampler();
    const k = new Keys();
    expect(sample(c, k.frame(["holster"])).buttons & BUTTON.Holster).toBe(BUTTON.Holster);
    k.frame([], ["holster"]);
    // Tapped: on its release, the first piece.
    expect(sample(c, k.frame(["dropGear"])).dropGear).toBeUndefined();
    expect(sample(c, k.frame([], ["dropGear"])).dropGear).toBe(DROP_GEAR_ANY);
    // Held with the goggles' key: the goggles, not toggled — and its release drops nothing more.
    sample(c, k.frame(["dropGear"]));
    const withN = sample(c, k.frame(["nightVision"]));
    expect([withN.dropGear, withN.equip]).toEqual([EYES, -1]);
    expect(sample(c, k.frame([], ["dropGear", "nightVision"])).dropGear).toBeUndefined();
    // The goggles' key alone toggles them, as ever.
    const alone = sample(c, k.frame(["nightVision"]));
    expect([alone.equip, alone.dropGear]).toEqual([EYES, undefined]);
  });
});
