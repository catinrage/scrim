/**
 * The UI kit's logic (ui/kit): what each device's input means to a menu
 * (nav.ts) and the sounds (sounds.ts). Its looks are checked by eye (the
 * `shell` shot scenario).
 */
import { describe, expect, test } from "bun:test";
import type { AudioCore } from "../src/audio/engine";
import type { Action } from "../src/core/input";
import { keyAction, padActions, repeats, STICK, StickRepeat, type NavAction } from "../src/ui/kit/nav";
import { UI_RECIPES, UiSounds, type UiSound } from "../src/ui/kit/sounds";

describe("navigation", () => {
  test("the keyboard: arrows or WASD move, Enter and Space accept, Escape and Backspace go back, Tab moves on; Q and E turn the tabs, R resets, Delete clears", () => {
    const keys: Record<string, NavAction> = {
      ArrowUp: "up",
      KeyW: "up",
      ArrowDown: "down",
      KeyS: "down",
      ArrowLeft: "left",
      KeyA: "left",
      ArrowRight: "right",
      KeyD: "right",
      Enter: "accept",
      NumpadEnter: "accept",
      Space: "accept",
      Escape: "back",
      Backspace: "back",
      KeyQ: "prev",
      PageUp: "prev",
      KeyE: "next",
      PageDown: "next",
      KeyR: "reset",
      Delete: "clear",
    };
    for (const [code, action] of Object.entries(keys)) expect([code, keyAction(code)]).toEqual([code, action]);
    expect([keyAction("Tab"), keyAction("Tab", true)]).toEqual(["down", "up"]);
    expect(["KeyF", "F1", "Digit1", "ShiftLeft", ""].map((c) => keyAction(c))).toEqual([null, null, null, null, null]);
  });

  test("a held key may move and step again, never accept, go back, turn a tab or reset again", () => {
    expect((["up", "down", "left", "right", "accept", "back", "prev", "next", "reset", "clear"] as const).map(repeats)).toEqual([true, true, true, true, false, false, false, false, false, false]);
  });

  test("a gamepad: the d-pad moves and steps, A accepts, B goes back", () => {
    const pressed = (...down: Action[]) => ({ pressed: (a: Action) => down.includes(a) });
    expect(padActions(pressed())).toEqual([]);
    expect(padActions(pressed("menuDown"))).toEqual(["down"]);
    expect(padActions(pressed("menuAccept", "menuUp"))).toEqual(["up", "accept"]);
    expect(padActions(pressed("menuLeft", "menuRight", "menuBack"))).toEqual(["left", "right", "back"]);
    // Game actions are not a menu's.
    expect(padActions(pressed("fire", "pause", "up"))).toEqual([]);
  });

  test("the stick acts as it is pushed over, repeats while it is held, and rests when it is let go", () => {
    const stick = new StickRepeat();
    const frame = 1 / 60;
    const feed = (x: number, y: number, seconds: number): NavAction[] => {
      const out: NavAction[] = [];
      for (let t = 0; t < seconds - 1e-9; t += frame) stick.update(x, y, frame, out);
      return out;
    };
    // Not far enough: nothing.
    expect(feed(0, STICK.on - 0.1, 0.5)).toEqual([]);
    // Pushed down for a second: at once, again after the delay, then at the steady rate.
    const held = feed(0, 1, 1);
    expect(held.every((a) => a === "down")).toBe(true);
    expect(held.length).toBe(1 + 1 + Math.floor((1 - STICK.delay - 1e-6) / STICK.every));
    // Swung straight to the right: that side at once.
    expect(feed(1, 0.1, frame)).toEqual(["right"]);
    // Eased back between the two thresholds: still held, no new press; let go: at rest, and a new push acts again.
    expect(feed((STICK.on + STICK.off) / 2, 0, 0.1)).toEqual([]);
    expect(feed(0, 0, 0.1)).toEqual([]);
    expect(feed(0, -1, frame)).toEqual(["up"]);
    expect(feed(-1, 0.2, frame)).toEqual(["left"]);
  });
});

/** An engine that records what it is asked to play. */
function fakeCore(ready = true) {
  const calls: { kind: string; t: number; gain: number; out: unknown }[] = [];
  const core = {
    // The world's sound held still (a paused match): the interface's own goes on, on its own clock.
    ready: false,
    start: 99,
    uiReady: ready,
    uiStart: 12.5,
    // The match's own buses, and the engine's bus for the UI: a menu's sounds go to the last (it outlives a match).
    post: { bus: "post" },
    ui: { bus: "ui" },
    tone: (out: unknown, t: number, o: { gain: number }) => calls.push({ kind: "tone", t, gain: o.gain, out }),
    click: (out: unknown, t: number, _freq: number, gain: number) => calls.push({ kind: "click", t, gain, out }),
    burst: (out: unknown, t: number, o: { gain: number }) => calls.push({ kind: "burst", t, gain: o.gain, out }),
  };
  return { core: core as unknown as AudioCore, calls };
}

describe("the kit's sounds", () => {
  const ALL: readonly UiSound[] = ["move", "adjust", "confirm", "back", "deny", "start"];

  test("every sound is a few quiet sources through the engine's interface bus, on its clock — whether the world's sound runs or is held", () => {
    expect(Object.keys(UI_RECIPES).sort()).toEqual([...ALL].sort());
    for (const sound of ALL) {
      const { core, calls } = fakeCore();
      let now = 0;
      const sounds = new UiSounds(() => core, () => (now += 1000));
      expect(sounds.play(sound)).toBe(true);
      expect(calls.length).toBeGreaterThan(0);
      expect(calls.length).toBeLessThan(10);
      for (const c of calls) {
        expect(c.t).toBeGreaterThanOrEqual(12.5);
        expect(c.t).toBeLessThan(12.5 + 0.3);
        // Quiet: well under a hit marker's 0.16.
        expect(c.gain).toBeGreaterThan(0);
        expect(c.gain).toBeLessThanOrEqual(0.12);
        expect(c.out).toEqual({ bus: "ui" });
      }
    }
  });

  test("nothing plays without an engine, or while the interface's audio is not running", () => {
    expect(new UiSounds(() => null).play("confirm")).toBe(false);
    const { core, calls } = fakeCore(false);
    expect(new UiSounds(() => core).play("confirm")).toBe(false);
    expect(calls).toEqual([]);
  });

  test("a stream of ticks is thinned; the signals always play", () => {
    const { core, calls } = fakeCore();
    let now = 0;
    const sounds = new UiSounds(() => core, () => now);
    expect(sounds.play("move")).toBe(true);
    now += 10;
    expect(sounds.play("move")).toBe(false);
    expect(sounds.play("adjust")).toBe(false);
    expect(sounds.play("confirm")).toBe(true);
    expect(sounds.play("back")).toBe(true);
    now += 60;
    expect(sounds.play("adjust")).toBe(true);
    expect(calls.length).toBeGreaterThan(4);
  });
});
