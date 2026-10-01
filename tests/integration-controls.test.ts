/**
 * Integration (lead): the local player's input reaches every sim feature.
 * A scripted InputSource goes through the real CommandSampler, one latch per
 * rendered frame and one command per tick (as Game.advance does), into a Sim
 * on Dust Yard; each binding must produce its sim event: fire, alt (scope;
 * nothing with a grenade), reload, use (pickup), drop (G), the slots 1–4,
 * the wheel, Q, walk, the flashlight, grenade hold / throw, and Space to
 * respawn.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON_ACTIONS, CommandSampler, SLOT_ACTIONS, pinOut } from "../src/client/controls";
import { KEY_BINDINGS, type Action, type InputSource } from "../src/core/input";
import { DUST_YARD, SPOTS } from "../src/maps/dust-yard";
import { BUTTON } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import { applyDamage } from "../src/sim/damage/damage";
import type { ItemDef } from "../src/sim/items/types";
import type { SimEvent } from "../src/sim/events";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import { TICK_DT } from "../src/sim/types";
import { arm, handSlot, slotItem } from "./sim-fixtures";
import { withTestDefs } from "./test-defs";

/** A heavy weapon that is only data (category "heavy": key 5). */
const HEAVY: ItemDef = { ...ITEMS.get("carbine"), id: "test-controls-heavy", name: "Test heavy gun", category: "heavy" };
withTestDefs(ITEMS, HEAVY);

/** Actions the mouse gives: its buttons (fire, alt) and the wheel (next, prev). */
const MOUSE_ACTIONS: readonly Action[] = ["fire", "alt", "next", "prev"];

class ScriptedInput implements InputSource {
  readonly down = new Set<Action>();
  readonly pressedNow = new Set<Action>();
  mouseX = 0;
  mouseY = 0;
  mouseInside = false;
  viewWidth = 100;
  viewHeight = 100;
  move = { x: 0, y: 0 };
  isDown = (a: Action) => this.down.has(a);
  pressed = (a: Action) => this.pressedNow.has(a);
  released = () => false;
  moveVector = () => this.move;
  aimStick = () => null;
}

/** The player's side of Game.advance: latch presses once per frame, one command per tick. */
class Player {
  readonly input = new ScriptedInput();
  readonly sampler = new CommandSampler();
  readonly sim: Sim;
  readonly id: number;
  readonly events: SimEvent[] = [];
  aim = 0;

  constructor() {
    this.sim = new Sim(parseMap(DUST_YARD), { seed: 11, rules: { botsAi: false } });
    this.id = this.sim.addSoldier({ name: "Player", team: 0 }).id;
    const me = this.me;
    me.x = SPOTS.courtyard.x;
    me.y = SPOTS.courtyard.y;
  }

  get me() {
    return this.sim.soldier(this.id)!;
  }

  /** One rendered frame running `ticks` ticks. */
  frame(ticks = 1): void {
    this.sampler.latch(this.input);
    this.input.pressedNow.clear();
    for (let i = 0; i < ticks; i++) {
      const cmd = this.sampler.next(this.input, { angle: this.aim, dist: 6 }, pinOut(this.me));
      this.sim.step(new Map([[this.id, cmd]]));
      this.events.push(...this.sim.log);
    }
  }

  /** Frames of one tick each for `seconds`. */
  wait(seconds: number): void {
    for (let t = 0; t < seconds; t += TICK_DT) this.frame(1);
  }

  /** A key or button goes down (a wheel notch is only a press: pass held = false). */
  press(a: Action, held = true): void {
    if (held) this.input.down.add(a);
    this.input.pressedNow.add(a);
  }

  release(a: Action): void {
    this.input.down.delete(a);
  }

  /** Press, one frame, release, then let `seconds` pass. */
  tap(a: Action, seconds = 0.1, held = true): void {
    this.press(a, held);
    this.frame(1);
    this.release(a);
    this.wait(seconds);
  }

  /** Events of a type since `from` (an index into `events`). */
  of<T extends SimEvent["type"]>(type: T, from = 0): Extract<SimEvent, { type: T }>[] {
    return this.events.slice(from).filter((e): e is Extract<SimEvent, { type: T }> => e.type === type && ("soldierId" in e ? e.soldierId === this.id : true));
  }
}

describe("bindings", () => {
  test("every Command button has an input action, and every keyboard action has a key (G drops)", () => {
    const bits = new Set(BUTTON_ACTIONS.map(([, bit]) => bit));
    for (const bit of Object.values(BUTTON)) expect(bits.has(bit)).toBe(true);
    const keyed = new Set(Object.values(KEY_BINDINGS).flat());
    for (const [action] of [...BUTTON_ACTIONS, ...SLOT_ACTIONS]) {
      if (!MOUSE_ACTIONS.includes(action)) expect({ action, keyed: keyed.has(action) }).toEqual({ action, keyed: true });
    }
    expect(KEY_BINDINGS.KeyG).toContain("drop");
    expect(KEY_BINDINGS.KeyE).toContain("use");
    expect(KEY_BINDINGS.KeyQ).toContain("last");
  });
});

describe("the local player's input reaches the sim", () => {
  test("slots 1–4, the wheel and Q switch weapons", () => {
    const p = new Player();
    const n = p.events.length;
    p.tap("slot2", 0.5);
    expect(handSlot(p.me)).toBe(1);
    p.tap("slot3", 0.4);
    expect(handSlot(p.me)).toBe(2);
    p.tap("slot1", 1.0);
    expect(handSlot(p.me)).toBe(0);
    p.tap("next", 0.5, false);
    expect(handSlot(p.me)).toBe(1);
    p.tap("prev", 1.0, false);
    expect(handSlot(p.me)).toBe(0);
    p.tap("last", 0.5);
    expect(handSlot(p.me)).toBe(1);
    p.tap("slot4", 0.6);
    expect(handSlot(p.me)).toBe(3);
    expect(p.of("switch", n).map((e) => e.slot)).toEqual([1, 2, 0, 1, 0, 1, 3]);
  });

  test("keys 5–7 select nothing while those categories are empty; a heavy weapon given answers 5, and the wheel finds it", () => {
    const p = new Player();
    const n = p.events.length;
    for (const key of ["slot5", "slot6", "slot7"] as const) p.tap(key, 0.2);
    expect(p.of("switch", n)).toHaveLength(0);
    expect(handSlot(p.me)).toBe(0);
    // A sandbox action: it raises the gun at once (its events reach handlers then, outside any step's log).
    p.sim.give(p.id, HEAVY.id);
    expect(handSlot(p.me)).toBe(4);
    p.tap("slot1", 1.0);
    p.tap("slot5", 1.0);
    expect(handSlot(p.me)).toBe(4);
    p.tap("prev", 0.5, false);
    expect(handSlot(p.me)).toBe(3);
    p.tap("next", 0.5, false);
    expect(p.of("switch", n).map((e) => e.slot)).toEqual([0, 4, 3, 4]);
  });

  test("fire shoots, R reloads, alt scopes the Longshot, walk slows the soldier", () => {
    const p = new Player();
    p.press("fire");
    p.wait(0.5);
    p.release("fire");
    p.wait(0.3);
    expect(p.of("shot").length).toBeGreaterThanOrEqual(4);
    p.tap("reload", 2.6);
    expect(p.of("reload").map((e) => e.stage)).toContain("done");
    arm(p.sim, p.me, "longshot");
    p.tap("slot2", 0.5);
    p.tap("slot1", 1.2);
    p.tap("alt", 0.1);
    expect(p.of("scope").at(-1)?.level).toBe(1);
    p.input.move = { x: 1, y: 0 };
    p.press("walk");
    p.wait(0.5);
    expect(p.me.walking).toBe(true);
    expect(Math.hypot(p.me.vx, p.me.vy)).toBeLessThan(2.5);
    p.release("walk");
    p.input.move = { x: 0, y: 0 };
  });

  test("G drops the gun in hand and E picks it up again", () => {
    const p = new Player();
    p.tap("drop", 1.5);
    const drop = p.of("drop")[0];
    expect(drop?.weapon).toBe("carbine");
    expect(slotItem(p.me, 0)).toBeNull();
    const loose = p.sim.world.get(drop!.dropId)!;
    p.me.x = loose.x - 0.5;
    p.me.y = loose.y;
    p.tap("use", 1.0);
    expect(p.of("pickup")[0]?.weapon).toBe("carbine");
    expect(slotItem(p.me, 0)?.def).toBe("carbine");
  });

  test("holding fire with a grenade pulls the pin, releasing throws it at the aim point; alt does nothing; HE goes off", () => {
    const p = new Player();
    p.tap("slot4", 0.6);
    p.press("fire");
    p.wait(0.4);
    expect(p.of("pin")).toHaveLength(1);
    expect(p.me.grenadeHold).toBe(1);
    p.release("fire");
    p.wait(0.1);
    const full = p.of("throw")[0];
    expect(full).toMatchObject({ kind: "he", lob: false });
    p.wait(2.0);
    expect(p.events.some((e) => e.type === "explode")).toBe(true);
    p.press("alt");
    p.wait(0.4);
    expect(p.me.grenadeHold).toBe(0);
    p.release("alt");
    p.wait(0.1);
    expect(p.of("throw")).toHaveLength(1);
    expect(p.of("pin")).toHaveLength(1);
  });

  test("a menu opened with the pin out never throws: the hand stays cocked until the player lets go in play", () => {
    // Regression: F1 with the button held sent buttons 0 on the next tick, which the sim read as a
    // release, and the grenade left the hand toward wherever the cursor was.
    const p = new Player();
    p.tap("slot4", 0.6);
    p.press("fire");
    p.wait(0.4);
    expect(p.me.grenadeHold).toBe(1);
    // The panel takes the controls (the world keeps running); the player lets go over it.
    p.sampler.enabled = false;
    p.wait(0.3);
    p.release("fire");
    p.wait(1.0);
    expect(p.of("throw")).toHaveLength(0);
    expect(p.me.grenadeHold).toBe(1);
    // Back in play with the button up: still cocked, nothing thrown.
    p.sampler.enabled = true;
    p.wait(0.5);
    expect(p.of("throw")).toHaveLength(0);
    expect(p.me.grenadeHold).toBe(1);
    // A click (press, release) in play throws it.
    p.press("fire");
    p.wait(0.2);
    expect(p.of("throw")).toHaveLength(0);
    p.release("fire");
    p.wait(0.1);
    expect(p.of("throw")).toHaveLength(1);
    expect(p.me.grenadeHold).toBe(0);
  });

  test("a menu closed with the button still held carries on the aim; switching weapons puts the pin back", () => {
    const p = new Player();
    p.tap("slot4", 0.6);
    p.press("fire");
    p.wait(0.4);
    p.sampler.enabled = false;
    p.wait(0.5);
    p.sampler.enabled = true;
    p.wait(0.3);
    expect(p.of("throw")).toHaveLength(0);
    p.release("fire");
    p.wait(0.1);
    expect(p.of("throw")).toHaveLength(1);
    // Pin out, into the panel, button let go, back, then 1: the pin goes back in and no gun fires.
    p.wait(0.8);
    p.press("fire");
    p.wait(0.4);
    expect(p.of("pin")).toHaveLength(2);
    p.sampler.enabled = false;
    p.release("fire");
    p.wait(0.3);
    p.sampler.enabled = true;
    p.tap("slot1", 1.0);
    expect(handSlot(p.me)).toBe(0);
    expect(p.me.grenadeHold).toBe(0);
    expect(p.of("throw")).toHaveLength(1);
    expect(p.of("shot")).toHaveLength(0);
  });

  test("X pulls the gas mask on and off, N flips night vision down and up; 7 raises a bandage and held Fire wraps it", () => {
    const p = new Player();
    for (const id of ["gas-mask", "night-vision", "bandage"]) p.sim.give(p.id, id);
    p.tap("slot1", 1.0);
    const worn = (id: string): boolean => p.me.items.find((it) => it.def === id)!.on;
    p.tap("mask", 1.1);
    expect(worn("gas-mask")).toBe(true);
    p.tap("nightVision", 0.7);
    expect(worn("night-vision")).toBe(true);
    p.tap("mask", 1.1);
    p.tap("nightVision", 0.7);
    expect([worn("gas-mask"), worn("night-vision")]).toEqual([false, false]);
    expect(p.of("toggle").map((e) => [e.item, e.on])).toEqual([
      ["gas-mask", true],
      ["night-vision", true],
      ["gas-mask", false],
      ["night-vision", false],
    ]);
    p.tap("slot7", 0.6);
    const n = p.events.length;
    p.press("fire");
    p.wait(2.2);
    p.release("fire");
    expect(p.of("use", n).map((e) => e.item)).toEqual(["bandage"]);
  });

  test("F toggles the flashlight; Space respawns a dead player early", () => {
    const p = new Player();
    p.tap("flashlight", 0.1);
    expect(p.of("flashlight")[0]?.on).toBe(true);
    applyDamage(p.sim, p.me.id, { attackerId: -1, source: "he", damage: 500, angle: 0, x: p.me.x, y: p.me.y, z: 1, type: "explosive", penetration: 0, byId: -1, fromAbove: false });
    expect(p.me.alive).toBe(false);
    p.wait(0.6);
    const n = p.events.length;
    p.tap("respawn", 0.1);
    expect(p.me.alive).toBe(true);
    expect(p.of("spawn", n)).toHaveLength(1);
  });
});
