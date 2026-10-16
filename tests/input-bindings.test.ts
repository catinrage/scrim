/**
 * The input devices' bindings (src/core/bindings.ts, core/input.ts
 * `setBindings`; shell.md SH.4 Controls): an action's keys are tokens in
 * three slots, a key rebound moves in the table the devices are read by, a
 * key already in use is a conflict that is shown and resolved, and what a
 * menu and the pause need is fixed.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { CommandSampler, firesPerPress } from "../src/client/controls";
import { FrameCap } from "../src/client/frame-cap";
import {
  BINDABLE,
  cleanBinding,
  compileBindings,
  conflictsOf,
  DEFAULT_BINDINGS,
  DEFAULT_TABLE,
  firstToken,
  fitsSlot,
  FIXED,
  RESERVED,
  slotsOf,
  textOf,
  tokenKind,
  tokenLabel,
  tokensOf,
  withoutToken,
  withSlot,
  type Bindings,
} from "../src/core/bindings";
import { Input, type Action } from "../src/core/input";
import { BUTTON } from "../src/sim/command";
import { ScriptedInput } from "./game-fixtures";
import { addAt, rangeSim } from "./sim-fixtures";

describe("tokens", () => {
  test("a token is a key's code, a mouse button (with Alt or not), a notch of the wheel or a gamepad's button", () => {
    expect(["KeyW", "ShiftLeft", "Digit4", "F1", "Backquote", "NumpadEnter"].map(tokenKind)).toEqual(["key", "key", "key", "key", "key", "key"]);
    expect(["Mouse1", "Mouse5", "Alt+Mouse1", "WheelUp", "WheelDown", "Pad0", "Pad16"].map(tokenKind)).toEqual(["mouse", "mouse", "mouse", "wheel", "wheel", "pad", "pad"]);
    expect(["Mouse0", "Mouse6", "Pad17", "Ctrl+KeyW", "w", "", "key w", "Alt+WheelUp"].map(tokenKind)).toEqual([null, null, null, null, null, null, null, null]);
  });

  test("each prints as a key cap", () => {
    expect(["KeyW", "Digit4", "ShiftLeft", "ShiftRight", "Space", "Tab", "Backquote", "ArrowUp", "F1", "Numpad5"].map(tokenLabel)).toEqual(["W", "4", "Shift", "R Shift", "Space", "Tab", "`", "↑", "F1", "Num 5"]);
    expect(["Mouse1", "Mouse2", "Mouse3", "Mouse4", "Alt+Mouse1", "WheelUp", "WheelDown"].map(tokenLabel)).toEqual(["LMB", "RMB", "MMB", "Mouse 4", "Alt+LMB", "Wheel ↑", "Wheel ↓"]);
    expect(["Pad0", "Pad1", "Pad7", "Pad6", "Pad9", "Pad12", "Pad14"].map(tokenLabel)).toEqual(["A", "B", "RT", "LT", "Start", "D-pad ↑", "D-pad ←"]);
    // Every default key has a short name: none prints as its raw code.
    for (const action of BINDABLE) for (const token of tokensOf(DEFAULT_BINDINGS[action])) expect({ token, short: tokenLabel(token).length <= 8 }).toEqual({ token, short: true });
  });
});

describe("an action's slots", () => {
  test("two of the keyboard's, the mouse's or the wheel's, and one of a gamepad's", () => {
    expect(slotsOf("KeyW ArrowUp")).toEqual(["KeyW", "ArrowUp", ""]);
    expect(slotsOf("Mouse1 Pad7")).toEqual(["Mouse1", "", "Pad7"]);
    expect(slotsOf("Pad14 Mouse3 Alt+Mouse1")).toEqual(["Mouse3", "Alt+Mouse1", "Pad14"]);
    expect(slotsOf("")).toEqual(["", "", ""]);
    expect(textOf(["", "KeyK", "Pad1"])).toBe("KeyK Pad1");
    // A third key, a second gamepad button, a reserved key and a word that is no token do not stay.
    expect(cleanBinding("KeyA KeyB KeyC Pad1 Pad2 Escape F5 hello KeyA")).toBe("KeyA KeyB Pad1");
    expect([fitsSlot("KeyK", 0), fitsSlot("Mouse4", 1), fitsSlot("WheelUp", 0), fitsSlot("Pad3", 2)]).toEqual([true, true, true, true]);
    expect([fitsSlot("Pad3", 0), fitsSlot("KeyK", 2), fitsSlot("Escape", 0), fitsSlot("F11", 1), fitsSlot("Pad9", 2), fitsSlot("nope", 0), fitsSlot("KeyK", 3)]).toEqual([false, false, false, false, false, false, false]);
    for (const token of RESERVED) expect(tokensOf(cleanBinding(token))).toEqual([]);
  });

  test("a slot is rebound, cleared, and never holds what its neighbour holds", () => {
    let b: Bindings = DEFAULT_BINDINGS;
    b = withSlot(b, "reload", 0, "KeyL");
    expect([b.reload, DEFAULT_BINDINGS.reload]).toEqual(["KeyL Pad2", "KeyR Pad2"]);
    b = withSlot(b, "reload", 1, "Mouse4");
    b = withSlot(b, "reload", 2, "Pad3");
    expect(b.reload).toBe("KeyL Mouse4 Pad3");
    // The key of its other slot moves; it is not held twice.
    expect(withSlot(b, "reload", 0, "Mouse4").reload).toBe("Mouse4 Pad3");
    expect(withSlot(b, "reload", 0, "").reload).toBe("Mouse4 Pad3");
    expect(withSlot(b, "reload", 2, "").reload).toBe("KeyL Mouse4");
    // What does not fit changes nothing: the same object comes back.
    for (const [slot, token] of [[0, "Pad1"], [2, "KeyK"], [0, "Escape"], [5, "KeyK"], [0, "KeyL"]] as const) expect(withSlot(b, "reload", slot, token)).toBe(b);
    expect(firstToken(b, "reload")).toBe("KeyL");
    expect([firstToken(b, "reload", "pad"), firstToken(withSlot(b, "reload", 0, ""), "reload"), firstToken(DEFAULT_BINDINGS, "prev", "pad")]).toEqual(["Pad3", "Mouse4", ""]);
  });

  test("a key another action holds is a conflict, shown — and resolved by taking it from the other", () => {
    expect(conflictsOf(DEFAULT_BINDINGS, "reload", "KeyE")).toEqual(["use"]);
    expect(conflictsOf(DEFAULT_BINDINGS, "use", "KeyE")).toEqual([]);
    expect(conflictsOf(DEFAULT_BINDINGS, "reload", "KeyL")).toEqual([]);
    expect(conflictsOf(DEFAULT_BINDINGS, "reload", "")).toEqual([]);
    expect(conflictsOf(DEFAULT_BINDINGS, "horn", "Pad7")).toEqual(["fire"]);
    const taken = withSlot(withoutToken(DEFAULT_BINDINGS, "reload", "KeyE"), "reload", 0, "KeyE");
    expect([taken.reload, taken.use]).toEqual(["KeyE Pad2", "Pad1"]);
    expect(conflictsOf(taken, "reload", "KeyE")).toEqual([]);
    // An action left with no key at all reads "" for the keyboard: the page says "Not bound".
    expect([firstToken(taken, "use"), firstToken(taken, "use", "pad")]).toEqual(["", "Pad1"]);
    // What a menu reads of a gamepad is fixed, and no conflict of a player's own action (A respawns and accepts).
    expect(conflictsOf(DEFAULT_BINDINGS, "horn", "Pad12")).toEqual(["flashlight"]);
  });
});

describe("the table the devices are read by", () => {
  test("the defaults give the keys, the buttons and the wheel what they always did", () => {
    const t = DEFAULT_TABLE;
    expect([t.keys.get("KeyW"), t.keys.get("ArrowUp"), t.keys.get("Space"), t.keys.get("Escape"), t.keys.get("Enter"), t.keys.get("F1"), t.keys.get("Backquote")]).toEqual([["up"], ["up"], ["respawn", "spectateMode", "confirm"], ["pause"], ["confirm"], ["panel"], undefined]);
    expect([t.mouse[1], t.mouse[2], t.mouse[3], t.mouse[4], t.mouseAlt[1], t.mouseAlt[2]]).toEqual([["fire", "spectateNext"], ["alt", "spectatePrev"], ["ping"], [], ["ping"], []]);
    expect([t.wheelUp, t.wheelDown]).toEqual([["prev"], ["next"]]);
    const pad = (button: number): Action[] => t.pad.filter(([b]) => b === button).map(([, a]) => a);
    expect([pad(7), pad(6), pad(9), pad(0), pad(1), pad(12), pad(14)]).toEqual([["fire", "spectateNext"], ["alt", "spectatePrev"], ["pause"], ["respawn", "confirm", "menuAccept"], ["use", "menuBack"], ["flashlight", "menuUp"], ["ping", "menuLeft"]]);
  });

  test("a rebound action moves; what is fixed stays whatever a player binds", () => {
    const t = compileBindings({ ...DEFAULT_BINDINGS, handsUp: "", fire: "KeyJ Mouse4 Pad2", respawn: "", next: "KeyX", prev: "", up: "Escape Pad9 KeyL" });
    expect([t.keys.get("KeyJ"), t.mouse[1], t.mouse[4], t.wheelUp, t.wheelDown, t.keys.get("Space"), t.keys.get("KeyL")]).toEqual([["fire"], ["spectateNext"], ["fire"], [], [], ["spectateMode", "confirm"], ["up"]]);
    // A reserved token in a binding (a hand-edited store) binds nothing.
    expect([t.keys.get("Escape"), t.pad.filter(([b]) => b === 9).map(([, a]) => a)]).toEqual([["pause"], ["pause"]]);
    for (const [token, actions] of Object.entries(FIXED)) {
      const got = token.startsWith("Pad") ? t.pad.filter(([b]) => b === Number(token.slice(3))).map(([, a]) => a) : (t.keys.get(token) ?? []);
      for (const a of actions) expect({ token, has: got.includes(a) }).toEqual({ token, has: true });
    }
  });
});

describe("the devices follow the table", () => {
  const win = globalThis as unknown as { window?: unknown };
  const before = win.window;
  const listeners = new Map<string, (e: unknown) => void>();
  win.window = { addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(`window:${type}`, fn) };
  const target = { addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn), getBoundingClientRect: () => ({ left: 0, top: 0 }), clientWidth: 800, clientHeight: 600 };
  const input = new Input(target as unknown as HTMLElement);
  afterAll(() => {
    if (before === undefined) delete win.window;
    else win.window = before;
  });
  const key = (type: "down" | "up", code: string): void => listeners.get(`window:key${type}`)!({ code, repeat: false, preventDefault() {} });
  const pointer = (buttons: number, altKey = false): void => listeners.get("pointermove")!({ clientX: 10, clientY: 20, buttons, altKey });
  const wheel = (deltaY: number): void => listeners.get("wheel")!({ deltaY, preventDefault() {} });

  test("a key rebound gives its action, and the old key no longer does; what was held is let go", () => {
    key("down", "KeyR");
    expect(input.isDown("reload")).toBe(true);
    input.setBindings(compileBindings({ ...DEFAULT_BINDINGS, handsUp: "", reload: "KeyL", fire: "KeyJ Mouse4", alt: "Mouse1", next: "", prev: "WheelDown" }));
    // The bindings changed under the key: it is up, though the finger is still on it.
    expect([input.isDown("reload"), input.released("reload")]).toEqual([false, true]);
    input.endFrame();
    key("up", "KeyR");
    key("down", "KeyR");
    expect(input.isDown("reload")).toBe(false);
    key("down", "KeyL");
    expect([input.isDown("reload"), input.pressed("reload")]).toEqual([true, true]);
    key("up", "KeyL");
    expect(input.isDown("reload")).toBe(false);
  });

  test("the mouse's buttons — the fourth and fifth too — and the wheel do what they are bound to", () => {
    pointer(1);
    expect([input.isDown("alt"), input.isDown("fire")]).toEqual([true, false]);
    pointer(1 | 8);
    expect([input.isDown("alt"), input.isDown("fire")]).toEqual([true, true]);
    pointer(8);
    expect([input.isDown("alt"), input.isDown("fire")]).toEqual([false, true]);
    // A key bound to the same action holds it while the button comes up.
    key("down", "KeyJ");
    pointer(0);
    expect(input.isDown("fire")).toBe(true);
    key("up", "KeyJ");
    expect(input.isDown("fire")).toBe(false);
    input.endFrame();
    wheel(120);
    expect([input.pressed("prev"), input.pressed("next")]).toEqual([true, false]);
    input.endFrame();
    wheel(-120);
    expect([input.pressed("prev"), input.pressed("next")]).toEqual([false, false]);
    // Alt + left click still pings: the ping's own binding was not touched.
    pointer(1, true);
    expect([input.isDown("ping"), input.isDown("alt")]).toEqual([true, false]);
    pointer(0);
    // Back to the defaults: the same table object changes nothing.
    input.setBindings(DEFAULT_TABLE);
    pointer(1);
    expect(input.isDown("fire")).toBe(true);
    pointer(0);
    input.setBindings(DEFAULT_TABLE);
    expect(input.bindings).toBe(DEFAULT_TABLE);
  });

  test("a key a menu claims is not the game's, however the event reached the page; let go of, the claim is gone", () => {
    input.setBindings(compileBindings(DEFAULT_BINDINGS));
    input.endFrame();
    let live = true;
    const off = input.claimKeys((e) => live && (e.code === "Escape" || e.code === "KeyW"));
    key("down", "Escape");
    key("down", "KeyW");
    key("down", "KeyR");
    expect([input.pressed("pause"), input.isDown("up"), input.pressed("reload")]).toEqual([false, false, true]);
    key("up", "Escape");
    key("up", "KeyW");
    key("up", "KeyR");
    input.endFrame();
    // The menu gone (its claim answers no): the keys are the game's again.
    live = false;
    key("down", "Escape");
    expect(input.pressed("pause")).toBe(true);
    key("up", "Escape");
    input.endFrame();
    // Taken back: nothing is claimed.
    live = true;
    off();
    key("down", "Escape");
    expect(input.pressed("pause")).toBe(true);
    key("up", "Escape");
    input.endFrame();
  });
});

describe("how the keys that hold a stance work, and hold to fire", () => {
  const AIM = { angle: 0, dist: 5 };
  const press = (input: ScriptedInput, action: Action): void => {
    input.pressedNow.add(action);
    input.down.add(action);
  };

  test("walk held walks while its key is down; toggled, each press switches it, and a death switches it off", () => {
    const c = new CommandSampler();
    const input = new ScriptedInput();
    input.down.add("walk");
    expect(c.next(input, AIM).buttons & BUTTON.Walk).toBe(BUTTON.Walk);
    input.down.delete("walk");
    expect(c.next(input, AIM).buttons & BUTTON.Walk).toBe(0);
    c.setWalkToggle(true);
    press(input, "walk");
    c.latch(input);
    input.endFrame();
    input.down.delete("walk");
    // The key is up, and the soldier walks on.
    for (let i = 0; i < 3; i++) expect(c.next(input, AIM).buttons & BUTTON.Walk).toBe(BUTTON.Walk);
    // Held down in toggle mode, the key itself gives nothing more.
    input.down.add("walk");
    expect(c.next(input, AIM).buttons & BUTTON.Walk).toBe(BUTTON.Walk);
    press(input, "walk");
    c.latch(input);
    input.endFrame();
    expect(c.next(input, AIM).buttons & BUTTON.Walk).toBe(0);
    input.down.delete("walk");
    press(input, "walk");
    c.latch(input);
    input.endFrame();
    input.down.delete("walk");
    expect(c.next(input, AIM).buttons & BUTTON.Walk).toBe(BUTTON.Walk);
    c.standUp();
    expect(c.next(input, AIM).buttons & BUTTON.Walk).toBe(0);
    // A change of mode starts from not walking; and a menu keeps a toggled walk, as it keeps a toggled crouch.
    press(input, "walk");
    c.latch(input);
    input.endFrame();
    input.down.delete("walk");
    c.enabled = false;
    expect(c.next(input, AIM).buttons & BUTTON.Walk).toBe(BUTTON.Walk);
    c.enabled = true;
    c.setWalkToggle(false);
    expect(c.next(input, AIM).buttons & BUTTON.Walk).toBe(0);
  });

  test("hold to fire presses Fire afresh every other tick for a weapon that fires once a press — and only for one", () => {
    const c = new CommandSampler();
    const input = new ScriptedInput();
    c.holdToFire = true;
    press(input, "fire");
    c.latch(input);
    input.endFrame();
    const fire = (perPress: boolean): boolean => (c.next(input, AIM, false, perPress).buttons & BUTTON.Fire) !== 0;
    expect([fire(true), fire(true), fire(true), fire(true), fire(true)]).toEqual([true, false, true, false, true]);
    // An automatic weapon is held, as ever.
    expect([fire(false), fire(false), fire(false)]).toEqual([true, true, true]);
    // Off, a held Fire is a held Fire whatever is in hand.
    c.holdToFire = false;
    expect([fire(true), fire(true), fire(true)]).toEqual([true, true, true]);
    // A click made on the tick the button would be up is never taken away.
    c.holdToFire = true;
    expect([fire(true), fire(true)]).toEqual([true, false]);
    input.down.delete("fire");
    expect(fire(true)).toBe(false);
    press(input, "fire");
    c.latch(input);
    expect(fire(true)).toBe(true);
  });

  test("the sim fires a pistol as fast as it cycles while Fire is held that way, and once without it", () => {
    const shots = (hold: boolean): number => {
      const sim = rangeSim();
      const me = addAt(sim, 5, 5, { name: "me" });
      sim.dispatch({ type: "give", id: me.id, item: "usp-s" });
      const c = new CommandSampler();
      c.holdToFire = hold;
      const input = new ScriptedInput();
      let fired = 0;
      sim.events.on("shot", (e) => {
        if (e.soldierId === me.id) fired++;
      });
      // Past the draw, then Fire held for two seconds.
      for (let i = 0; i < 64; i++) sim.step(new Map([[me.id, c.next(input, AIM, false, firesPerPress(me))]]));
      expect(firesPerPress(me)).toBe(true);
      press(input, "fire");
      c.latch(input);
      input.endFrame();
      for (let i = 0; i < 128; i++) sim.step(new Map([[me.id, c.next(input, AIM, false, firesPerPress(me))]]));
      return fired;
    };
    expect(shots(false)).toBe(1);
    expect(shots(true)).toBeGreaterThan(5);
  });
});

describe("the frame-rate cap", () => {
  test("without a cap every frame offered is drawn", () => {
    const cap = new FrameCap();
    expect([cap.fps, cap.take(0), cap.take(1), cap.take(1.5)]).toEqual([0, true, true, true]);
    cap.fps = Number.NaN;
    expect(cap.take(2)).toBe(true);
  });

  test("under a cap, frames are passed over until the next is due: 60 a second on a 165 Hz display", () => {
    const cap = new FrameCap();
    cap.fps = 60;
    const beat = 1000 / 165;
    let drawn = 0;
    const gaps: number[] = [];
    let last = 0;
    for (let i = 0; i < 165 * 4; i++) {
      const now = 1000 + i * beat;
      if (!cap.take(now)) continue;
      if (drawn > 0) gaps.push(now - last);
      last = now;
      drawn++;
    }
    expect(drawn).toBeGreaterThanOrEqual(238);
    expect(drawn).toBeLessThanOrEqual(241);
    // Each frame two or three beats after the last: never two in a row, never a long wait.
    expect(Math.min(...gaps)).toBeGreaterThan(beat * 1.9);
    expect(Math.max(...gaps)).toBeLessThan(beat * 3.1);
  });

  test("a hitch is not made up for with a burst", () => {
    const cap = new FrameCap();
    cap.fps = 100;
    expect(cap.take(0)).toBe(true);
    expect(cap.take(500)).toBe(true);
    // The next is due a gap after the late one, not after where it should have been.
    expect([cap.take(501), cap.take(505), cap.take(509.5)]).toEqual([false, false, true]);
  });
});
