/**
 * The UI kit's parts a settings page needs (src/ui/kit: slider, toggle,
 * choice, tabs, key slots and key capture, field, confirm, toast, tooltip,
 * and the devices' helper), on the fake DOM: each shows what it is told and
 * reports what the pointer does; the capture hears a key before the page
 * does. Their looks are checked by eye (the `settings` shot scenario).
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { Action } from "../src/core/input";
import { KitChoice } from "../src/ui/kit/choice";
import { KitField } from "../src/ui/kit/field";
import { EMPTY_SLOT, KeyCapture, KitKeys, mouseToken, WAITING_SLOT } from "../src/ui/kit/keys";
import { KitModal } from "../src/ui/kit/modal";
import { holdNav, NavDevices, PadExtras, type NavAction, type NavDevice } from "../src/ui/kit/nav";
import { KitSlider } from "../src/ui/kit/slider";
import { KitTabs } from "../src/ui/kit/tabs";
import { KitToasts } from "../src/ui/kit/toast";
import { KitToggle } from "../src/ui/kit/toggle";
import { attachTooltips, tipPlace } from "../src/ui/kit/tooltip";
import { prefersReducedMotion } from "../src/ui/kit/transitions";
import { fakeEvent, FakeEventTarget, installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";

let dom: FakeDom;
beforeEach(() => {
  dom = installFakeDom();
});
afterEach(() => dom.restore());

const fake = (node: HTMLElement): FakeElement => node as unknown as FakeElement;
/** A custom property an element was given. */
const prop = (node: FakeElement, name: string): string => (node.style as unknown as { getPropertyValue(name: string): string }).getPropertyValue(name);
/** An event that counts how often it was stopped and kept from its default. */
type Counted = Record<string, unknown> & { type: string; stopped: number; prevented: number };
function counted(type: string, fields: Record<string, unknown> = {}): Counted {
  const e: Counted = { ...fakeEvent(type, fields), stopped: 0, prevented: 0 };
  e.stopImmediatePropagation = () => void e.stopped++;
  e.stopPropagation = () => void e.stopped++;
  e.preventDefault = () => void e.prevented++;
  return e;
}
/** Fire an event at `node` as a browser would: its listeners, then its ancestors'. */
const send = (node: HTMLElement | FakeElement, type: string, fields: Record<string, unknown> = {}): void => void (node as unknown as FakeElement).dispatchEvent(fakeEvent(type, fields));
const pad = (...down: number[]): Pick<Gamepad, "buttons"> => ({ buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i), touched: false, value: 0 })) });

describe("the slider", () => {
  test("shows how far along its track the value is, and says where the pointer pressed and dragged to", () => {
    const got: (number | "point")[] = [];
    const slider = new KitSlider({ point: () => got.push("point"), drag: (f) => got.push(f) });
    slider.render({ fraction: 0.4, label: "Master", text: "40 %" });
    const root = fake(slider.root);
    expect([prop(root, "--k-fill"), root.getAttribute("aria-valuenow"), root.getAttribute("aria-valuetext"), root.getAttribute("aria-label")]).toEqual(["0.4000", "40", "40 %", "Master"]);
    slider.render({ fraction: 7, label: "Master", text: "100 %" });
    expect(prop(root, "--k-fill")).toBe("1.0000");
    // (The fake's track is 1280 wide, from 0.)
    send(slider.root, "pointermove", { clientX: 320 });
    send(slider.root, "pointerdown", { button: 0, clientX: 320, pointerId: 1 });
    send(slider.root, "pointermove", { clientX: 960 });
    send(slider.root, "pointermove", { clientX: 5000 });
    send(slider.root, "pointerup", {});
    send(slider.root, "pointermove", { clientX: 100 });
    expect(got).toEqual(["point", 0.25, 0.75, 1, "point"]);
    // Another button, or a slider that is off, drags nothing.
    send(slider.root, "pointerdown", { button: 2, clientX: 320 });
    slider.render({ fraction: 0.5, label: "Master", text: "50 %", disabled: true });
    send(slider.root, "pointerdown", { button: 0, clientX: 320 });
    expect(got).toHaveLength(5);
    slider.setFocus(true);
    expect(root.classList.contains("is-focus")).toBe(true);
  });
});

describe("the switch and the choice", () => {
  test("a switch shows on or off and reports a click", () => {
    let presses = 0;
    const toggle = new KitToggle({ point: () => {}, press: () => presses++ });
    const outer = dom.document.createElement("div");
    let outerClicks = 0;
    outer.addEventListener("click", () => outerClicks++);
    outer.append(fake(toggle.root));
    toggle.render({ on: true, label: "Camera shake" });
    expect([fake(toggle.root).classList.contains("is-on"), fake(toggle.root).getAttribute("aria-checked"), fake(toggle.root).getAttribute("role")]).toEqual([true, "true", "switch"]);
    fake(toggle.root).click();
    expect([presses, outerClicks]).toEqual([1, 1]);
    toggle.render({ on: false, label: "Camera shake", disabled: true });
    fake(toggle.root).click();
    expect([presses, fake(toggle.root).classList.contains("is-on")]).toEqual([1, false]);
  });

  test("a choice shows its options side by side, the chosen one marked, and reports the one clicked", () => {
    const picked: number[] = [];
    const choice = new KitChoice({ point: () => {}, pick: (i) => picked.push(i) });
    choice.render({ options: ["Noon", "Golden", "Night"], at: 1, label: "Time of day" });
    expect(choice.options.map((b) => [b.textContent, b.classList.contains("is-on"), b.tabIndex])).toEqual([
      ["Noon", false, -1],
      ["Golden", true, 0],
      ["Night", false, -1],
    ]);
    fake(choice.options[2]!).click();
    choice.render({ options: ["Noon", "Golden", "Night"], at: 2, label: "Time of day" });
    expect([picked, choice.options[2]!.getAttribute("aria-checked"), choice.options[1]!.getAttribute("aria-checked")]).toEqual([[2], "true", "false"]);
    // None chosen (a value outside the options): the first is the Tab key's stop.
    choice.render({ options: ["Noon", "Golden", "Night"], at: -1, label: "Time of day" });
    expect(choice.options.map((b) => b.tabIndex)).toEqual([0, -1, -1]);
    // The same options again build nothing anew.
    const first = choice.options[0];
    choice.render({ options: ["Noon", "Golden", "Night"], at: 0, label: "Time of day" });
    expect(choice.options[0]).toBe(first!);
  });
});

describe("the tabs", () => {
  test("one is open, the keys that turn them stand at the row's ends, a click names its tab", () => {
    const pressed: number[] = [];
    const tabs = new KitTabs({ press: (t) => pressed.push(t) });
    tabs.setTabs([
      { index: "01", label: "Video" },
      { index: "02", label: "Audio" },
    ]);
    tabs.setActive(1, false);
    const buttons = fake(tabs.root).querySelectorAll<FakeElement>(".k-tab");
    expect(buttons.map((b) => [b.querySelector(".k-tab-label")?.textContent, b.classList.contains("is-on"), b.getAttribute("aria-selected")])).toEqual([
      ["Video", false, "false"],
      ["Audio", true, "true"],
    ]);
    expect(fake(tabs.root).classList.contains("is-focus")).toBe(false);
    tabs.setActive(1, true);
    expect(fake(tabs.root).classList.contains("is-focus")).toBe(true);
    buttons[0]!.click();
    expect(pressed).toEqual([0]);
    tabs.setKeys("Q", "E");
    expect(fake(tabs.root).querySelectorAll<FakeElement>(".k-tabs-key .k-key").map((k) => k.textContent)).toEqual(["Q", "E"]);
    tabs.setKeys("LB", "RB");
    expect(fake(tabs.root).querySelectorAll<FakeElement>(".k-tabs-key .k-key").map((k) => k.textContent)).toEqual(["LB", "RB"]);
    tabs.setKeys("", "");
    expect(fake(tabs.root).querySelectorAll<FakeElement>(".k-tabs-key .k-key")).toEqual([]);
  });
});

describe("the key slots", () => {
  test("show each slot's cap, a dash for an empty one, the one waited for, a clash; a click names its slot, a right click clears it", () => {
    const got: string[] = [];
    const keys = new KitKeys(3, { point: (i) => got.push(`point ${i}`), press: (i) => got.push(`press ${i}`), clear: (i) => got.push(`clear ${i}`) });
    keys.render([
      { label: "W", state: "focus", name: "Key 1" },
      { label: "", state: "rest", name: "Key 2" },
      { label: "RT", state: "rest", clash: true, name: "Gamepad" },
    ]);
    const slots = fake(keys.root).querySelectorAll<FakeElement>(".k-slot");
    expect(slots.map((s) => [s.textContent, s.classList.value, s.getAttribute("aria-label")])).toEqual([
      ["W", "k-slot is-focus", "Key 1: W"],
      [EMPTY_SLOT, "k-slot is-empty", "Key 2: not bound"],
      ["RT", "k-slot is-clash", "Gamepad: RT"],
    ]);
    keys.render([
      { label: "W", state: "capture", name: "Key 1" },
      { label: "", state: "rest", name: "Key 2" },
      { label: "RT", state: "rest", name: "Gamepad" },
    ]);
    expect([slots[0]!.textContent, slots[0]!.classList.contains("is-capture")]).toEqual([WAITING_SLOT, true]);
    slots[1]!.click();
    send(slots[2]!, "contextmenu");
    send(slots[0]!, "pointermove");
    expect(got).toEqual(["press 1", "clear 2", "point 0"]);
    expect(keys.slot(1)).toBe(slots[1] as unknown as HTMLElement);
  });

  test("a mouse button's token: left, right, middle, back and forward, with Alt or without", () => {
    expect([0, 1, 2, 3, 4, 5].map((b) => mouseToken(b, false))).toEqual(["Mouse1", "Mouse3", "Mouse2", "Mouse4", "Mouse5", ""]);
    expect(mouseToken(0, true)).toBe("Alt+Mouse1");
  });
});

describe("the capture of a key", () => {
  const made = (): { capture: KeyCapture; target: FakeEventTarget; got: string[]; clock: { now: number } } => {
    const target = new FakeEventTarget();
    const got: string[] = [];
    const clock = { now: 1000 };
    const capture = new KeyCapture({ token: (t) => got.push(t), cancel: () => got.push("cancelled") }, target, () => clock.now);
    return { capture, target, got, clock };
  };
  const event = counted;

  test("hears nothing until it waits; then the next key is its token, and nobody else's key", () => {
    const { capture, target, got } = made();
    const idle = event("keydown", { code: "KeyL", timeStamp: 1001 });
    target.fire(idle);
    expect([got, idle.stopped, capture.active]).toEqual([[], 0, false]);
    capture.start();
    // The key that began the wait is still on its way through the page: it is older than the wait.
    target.fire(event("keydown", { code: "Enter", timeStamp: 999 }));
    expect(got).toEqual([]);
    const key = event("keydown", { code: "KeyL", timeStamp: 1001 });
    target.fire(key);
    expect([got, key.stopped, key.prevented]).toEqual([["KeyL"], 1, 1]);
    // A key held down repeats: one token.
    target.fire(event("keydown", { code: "KeyL", timeStamp: 1002, repeat: true }));
    expect(got).toEqual(["KeyL"]);
    // Escape gives the wait up instead.
    target.fire(event("keydown", { code: "Escape", timeStamp: 1003 }));
    expect(got).toEqual(["KeyL", "cancelled"]);
    capture.stop();
    target.fire(event("keydown", { code: "KeyK", timeStamp: 1004 }));
    expect(got).toHaveLength(2);
  });

  test("a mouse button and a notch of the wheel are tokens too; the click that follows a button is swallowed", () => {
    const { capture, target, got, clock } = made();
    capture.start();
    target.fire(event("pointerdown", { button: 3, altKey: false, timeStamp: 1001 }));
    capture.stop();
    target.fire(event("pointerdown", { button: 0, altKey: false, timeStamp: 1002 }));
    expect(got).toEqual(["Mouse4"]);
    // The button's own click, a moment later, must not land on what lies under the pointer.
    const click = event("click", { timeStamp: 1003 });
    target.fire(click);
    expect(click.stopped).toBe(1);
    clock.now += 1000;
    const later = event("click", { timeStamp: 2003 });
    target.fire(later);
    expect(later.stopped).toBe(0);
    capture.start();
    target.fire(event("wheel", { deltaY: -120, timeStamp: clock.now + 1 }));
    target.fire(event("wheel", { deltaY: 0, timeStamp: clock.now + 1 }));
    target.fire(event("pointerdown", { button: 0, altKey: true, timeStamp: clock.now + 1 }));
    target.fire(event("wheel", { deltaY: 120, timeStamp: clock.now + 1 }));
    expect(got).toEqual(["Mouse4", "WheelUp", "Alt+Mouse1", "WheelDown"]);
  });

  test("a gamepad's button is a token when it is newly pressed: what was held as the wait began is not", () => {
    const { capture, got } = made();
    capture.start(pad(0));
    capture.poll(pad(0));
    expect(got).toEqual([]);
    capture.poll(pad(0, 7));
    capture.poll(pad(0, 7));
    expect(got).toEqual(["Pad7"]);
    capture.poll(pad());
    capture.poll(pad(0));
    expect(got).toEqual(["Pad7", "Pad0"]);
    capture.stop();
    capture.poll(pad(3));
    capture.poll(null);
    expect(got).toHaveLength(2);
  });

  test("while an overlay holds the screens' devices (the console is up) the wait hears nothing; the button that let it go is no press", () => {
    const { capture, target, got } = made();
    capture.start(pad());
    const release = holdNav();
    try {
      const click = event("pointerdown", { button: 0, altKey: false, timeStamp: 1001 });
      const notch = event("wheel", { deltaY: -120, timeStamp: 1001 });
      const down = event("mousedown", { timeStamp: 1001 });
      const key = event("keydown", { code: "KeyL", timeStamp: 1001 });
      for (const e of [click, notch, down, key]) target.fire(e);
      capture.poll(pad(3));
      capture.poll(pad());
      // (A click in the overlay lands, a notch scrolls it, a selection begins: none is taken, none is a token.)
      expect([got, click.stopped, notch.stopped, down.stopped, key.stopped, capture.active]).toEqual([[], 0, 0, 0, 0, true]);
    } finally {
      release();
    }
    // B closed the overlay in this very frame (its own tick ran first), and is still down in the next: the overlay's.
    capture.poll(pad(1));
    capture.poll(pad(1));
    expect(got).toEqual([]);
    // Let go and pressed again, it is the wait's — as a click is again.
    capture.poll(pad());
    capture.poll(pad(1));
    target.fire(event("pointerdown", { button: 0, altKey: false, timeStamp: 1002 }));
    expect(got).toEqual(["Pad1", "Mouse1"]);
  });

  test("disposed, it listens no more", () => {
    const { capture, target } = made();
    expect(target.listeners.length).toBe(7);
    capture.dispose();
    expect(target.listeners.length).toBe(0);
  });
});

describe("the field", () => {
  test("a stepped value: its arrows step back and on, a click on its value steps on, an arrow that cannot is off", () => {
    const got: string[] = [];
    const field = new KitField("step", { point: () => got.push("point"), step: (d) => got.push(`step ${d}`), press: () => got.push("press"), drag: () => {} });
    field.render({ label: "Preset", value: "Medium", less: true, more: true, changed: true, tag: "" });
    const root = fake(field.root);
    expect([root.querySelector(".k-field-value")?.textContent, root.getAttribute("aria-label"), root.classList.contains("is-changed")]).toEqual(["Medium", "Preset: Medium", true]);
    const [less, more] = root.querySelectorAll<FakeElement>(".k-chev");
    less!.click();
    more!.click();
    root.querySelector<FakeElement>(".k-field-value")!.click();
    expect(got).toEqual(["step -1", "step 1", "step 1"]);
    field.render({ label: "Preset", value: "High", less: true, more: false });
    expect([less!.disabled, more!.disabled, root.classList.contains("is-changed")]).toEqual([false, true, false]);
    more!.click();
    expect(got).toHaveLength(3);
  });

  test("a switch flips on a click anywhere on its line; a range is its slider's", () => {
    const got: string[] = [];
    const handlers = { point: () => {}, step: () => got.push("step"), press: () => got.push("press"), drag: (f: number) => got.push(`drag ${f}`) };
    const flag = new KitField("switch", handlers);
    flag.render({ label: "Fog of war", value: "On", on: true, tag: "Match rule" });
    const root = fake(flag.root);
    expect([root.querySelector(".k-toggle")?.classList.contains("is-on"), root.querySelector(".k-field-tag")?.textContent, root.querySelector(".k-field-tag")?.hidden]).toEqual([true, "Match rule", false]);
    root.querySelector<FakeElement>(".k-field-label")!.click();
    // (A click on the switch itself is reported once: by the switch, not by its line as well.)
    root.querySelector<FakeElement>(".k-toggle")!.click();
    expect(got).toEqual(["press", "press"]);
    const range = new KitField("range", handlers);
    range.render({ label: "Master", value: "80 %", fraction: 0.8 });
    const slider = fake(range.root).querySelector<FakeElement>(".k-slider")!;
    expect([prop(slider, "--k-fill"), fake(range.root).querySelector(".k-field-tag")?.hidden]).toEqual(["0.8000", true]);
    fake(range.root).click();
    send(slider, "pointerdown", { button: 0, clientX: 640, pointerId: 1 });
    expect(got).toEqual(["press", "press", "drag 0.5"]);
  });
});

describe("the confirm", () => {
  test("asks what it is told, the answer in focus lit; the pointer over an answer and a click on one are reported; null takes it away", () => {
    const got: string[] = [];
    const modal = new KitModal({ point: (i) => got.push(`point ${i}`), press: (i) => got.push(`press ${i}`) });
    dom.document.body.append(fake(modal.root));
    expect([modal.open, fake(modal.root).hidden]).toEqual([false, true]);
    modal.render({ note: "Key in use", title: "E is Use", text: "Give it to Reload instead?", answers: [{ id: "confirm", label: "Replace" }, { id: "cancel", label: "Cancel" }], focus: 1, alarm: true });
    const root = fake(modal.root);
    expect([modal.open, root.classList.contains("is-alarm"), root.querySelector(".k-modal-title")?.textContent, root.querySelector(".k-modal-text")?.textContent]).toEqual([true, true, "E is Use", "Give it to Reload instead?"]);
    const plates = root.querySelectorAll<FakeElement>(".k-plate");
    expect(plates.map((b) => [b.textContent, b.dataset.answer, b.classList.contains("is-focus")])).toEqual([
      ["Replace", "confirm", false],
      ["Cancel", "cancel", true],
    ]);
    // The answer in focus takes the keyboard's focus too.
    expect(dom.document.activeElement).toBe(plates[1]!);
    send(plates[0]!, "pointermove");
    plates[0]!.click();
    expect(got).toEqual(["point 0", "press 0"]);
    modal.render(null);
    expect(modal.open).toBe(false);
  });
});

describe("the toast", () => {
  test("a card comes with its words and its key, stays its time and goes; an older one makes room", async () => {
    const toasts = new KitToasts(dom.document.body as unknown as HTMLElement);
    toasts.show({ title: "An effect is off", text: "Heat haze", hint: "Its shader failed on this GPU. Details in the console", key: "F12", seconds: 0.02 });
    const root = fake(toasts.root);
    expect(root.classList.contains("kit")).toBe(true);
    const card = root.querySelector<FakeElement>(".k-toast")!;
    expect([card.querySelector(".k-toast-title")?.textContent, card.querySelector(".k-toast-text")?.textContent, card.querySelector(".k-key")?.textContent, toasts.shown, toasts.last?.title]).toEqual(["An effect is off", "Heat haze", "F12", 1, "An effect is off"]);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(card.classList.contains("is-leaving")).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect([toasts.shown, root.querySelectorAll(".k-toast").length]).toEqual([0, 0]);
    // Four in a row: three stand, the oldest gone.
    for (const n of ["one", "two", "three", "four"]) toasts.show({ title: n, text: n, alarm: n === "four" });
    expect(root.querySelectorAll<FakeElement>(".k-toast-title").map((t) => t.textContent)).toEqual(["two", "three", "four"]);
    expect(root.querySelectorAll<FakeElement>(".k-toast").at(-1)?.classList.contains("is-alarm")).toBe(true);
    toasts.dispose();
    expect([toasts.shown, dom.document.querySelector(".k-toasts")]).toEqual([0, null]);
  });
});

describe("the tooltip", () => {
  test("stands over what it names, or under it where there is no room, and inside the view", () => {
    expect(tipPlace({ left: 600, top: 300, bottom: 320, width: 80 }, { width: 200, height: 30 }, 1280)).toEqual({ x: 540, y: 260, under: false });
    expect(tipPlace({ left: 600, top: 20, bottom: 40, width: 80 }, { width: 200, height: 30 }, 1280)).toEqual({ x: 540, y: 50, under: true });
    expect(tipPlace({ left: 0, top: 300, bottom: 320, width: 40 }, { width: 200, height: 30 }, 1280).x).toBe(10);
    expect(tipPlace({ left: 1250, top: 300, bottom: 320, width: 40 }, { width: 200, height: 30 }, 1280).x).toBe(1070);
  });

  test("shows after the pointer has rested on something with a tip, and goes as it leaves", async () => {
    const root = dom.document.createElement("div");
    dom.document.body.append(root);
    const target = dom.document.createElement("button");
    target.dataset.tip = "Click to bind, right click to clear";
    root.append(target);
    const off = attachTooltips(root as unknown as HTMLElement);
    const tip = root.querySelector<FakeElement>(".k-tip")!;
    send(target, "pointerover");
    expect(tip.hidden).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 450));
    expect([tip.hidden, tip.textContent]).toEqual([false, "Click to bind, right click to clear"]);
    send(root, "pointerleave");
    expect(tip.hidden).toBe(true);
    off();
    expect([root.querySelector(".k-tip"), root.listeners.length]).toEqual([null, 0]);
  });
});

describe("a screen's devices", () => {
  const sink = (): { acts: NavAction[]; devices: NavDevice[]; act(a: NavAction): void; device(d: NavDevice): void } => {
    const acts: NavAction[] = [];
    const devices: NavDevice[] = [];
    return { acts, devices, act: (a) => void acts.push(a), device: (d) => void devices.push(d) };
  };
  const input = (...down: Action[]) => ({ pressed: (a: Action) => down.includes(a) });

  test("a key of the screen acts and goes no further; while the screen is not live it is left to whoever else listens", () => {
    const target = new FakeEventTarget();
    const s = sink();
    const state = { live: true };
    const nav = new NavDevices({ act: (a) => s.act(a), device: (d) => s.device(d), live: () => state.live }, target);
    const key = (code: string, fields: Record<string, unknown> = {}): Counted => {
      const e = counted("keydown", { code, ...fields });
      target.fire(e);
      return e;
    };
    expect([key("ArrowDown").stopped, key("KeyE").stopped, key("Enter").stopped, key("KeyF").stopped]).toEqual([1, 1, 1, 0]);
    expect(s.acts).toEqual(["down", "next", "accept"]);
    // A held key moves again; it never accepts or turns a tab again. A key with Ctrl is the browser's.
    key("ArrowDown", { repeat: true });
    key("Enter", { repeat: true });
    key("KeyQ", { repeat: true });
    key("KeyR", { ctrlKey: true });
    expect(s.acts).toEqual(["down", "next", "accept", "down"]);
    state.live = false;
    expect([key("ArrowDown").stopped, s.acts.length]).toEqual([0, 4]);
    nav.dispose();
    expect(target.listeners.length).toBe(0);
  });

  test("which keys are the screen's now can be asked without sending one (the game's input stands back from them)", () => {
    const target = new FakeEventTarget();
    const s = sink();
    const state = { live: true };
    const nav = new NavDevices({ act: (a) => s.act(a), device: (d) => s.device(d), live: () => state.live, takes: (action) => action !== "back" }, target);
    const key = (code: string, fields: Record<string, boolean> = {}) => ({ code, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...fields });
    expect([nav.claims(key("ArrowDown")), nav.claims(key("Enter")), nav.claims(key("KeyW")), nav.claims(key("Tab", { shiftKey: true }))]).toEqual([true, true, true, true]);
    // Not a menu's key; a key with Ctrl (the browser's); an action the screen leaves to the game; a screen that is not up.
    expect([nav.claims(key("KeyF")), nav.claims(key("KeyR", { ctrlKey: true })), nav.claims(key("Escape"))]).toEqual([false, false, false]);
    state.live = false;
    expect(nav.claims(key("ArrowDown"))).toBe(false);
    // Asking sends nothing.
    expect(s.acts).toEqual([]);
    nav.dispose();
  });

  test("a key held since before the screen came up is swallowed, never acted on: only a key that went down here repeats", () => {
    const target = new FakeEventTarget();
    const s = sink();
    const state = { live: false };
    const nav = new NavDevices({ act: (a) => s.act(a), device: (d) => s.device(d), live: () => state.live }, target);
    const key = (type: string, code: string, fields: Record<string, unknown> = {}): Counted => {
      const e = counted(type, { code, ...fields });
      target.fire(e);
      return e;
    };
    // In play: W goes down (the game's), and is still held as the pause menu opens.
    key("keydown", "KeyW");
    state.live = true;
    const repeats = [key("keydown", "KeyW", { repeat: true }), key("keydown", "KeyW", { repeat: true }), key("keydown", "KeyS", { repeat: true })];
    expect(s.acts).toEqual([]);
    // (Swallowed all the same: a menu's key is not the game's.)
    expect(repeats.map((e) => e.stopped)).toEqual([1, 1, 1]);
    // Let go and pressed again: now it is the screen's, and it repeats.
    key("keyup", "KeyW");
    key("keydown", "KeyW");
    key("keydown", "KeyW", { repeat: true });
    expect(s.acts).toEqual(["up", "up"]);
    // Let go, a repeat that arrives late does nothing; the window losing the keyboard forgets what was down.
    key("keyup", "KeyW");
    key("keydown", "KeyW", { repeat: true });
    key("keydown", "ArrowDown");
    target.fire(fakeEvent("blur"));
    key("keydown", "ArrowDown", { repeat: true });
    expect(s.acts).toEqual(["up", "up", "down"]);
    // The screen gone and back: a key that went down while it was live before is not down for it now.
    key("keydown", "ArrowDown");
    state.live = false;
    key("keydown", "ArrowDown", { repeat: true });
    state.live = true;
    key("keydown", "ArrowDown", { repeat: true });
    expect(s.acts).toEqual(["up", "up", "down", "down"]);
    nav.dispose();
    expect(target.listeners.length).toBe(0);
  });

  test("a stick pushed since before the screen came up does not act on its first frame: let back and pushed again, it does", () => {
    const nav0 = (globalThis as { navigator?: { getGamepads?: unknown } }).navigator;
    const had = nav0 ? Object.getOwnPropertyDescriptor(nav0, "getGamepads") : undefined;
    const stick = { x: 0, y: 0 };
    const gamepads = () => [{ connected: true, axes: [stick.x, stick.y], buttons: [] }];
    if (!nav0) throw new Error("no navigator in this runtime");
    Object.defineProperty(nav0, "getGamepads", { value: gamepads, configurable: true, writable: true });
    try {
      const target = new FakeEventTarget();
      const s = sink();
      const state = { live: false };
      const nav = new NavDevices({ act: (a) => s.act(a), device: (d) => s.device(d), live: () => state.live }, target);
      // Running with the stick pushed down, the match is paused (Start): the pause menu comes up under the push.
      stick.y = 1;
      nav.update(input(), 1 / 60);
      state.live = true;
      // Held there for two seconds: it neither acts nor starts to repeat.
      for (let i = 0; i < 120; i++) nav.update(input(), 1 / 60);
      expect(s.acts).toEqual([]);
      stick.y = 0;
      nav.update(input(), 1 / 60);
      stick.y = 1;
      nav.update(input(), 1 / 60);
      expect(s.acts).toEqual(["down"]);
      nav.dispose();
    } finally {
      if (had) Object.defineProperty(nav0, "getGamepads", had);
      else delete (nav0 as { getGamepads?: unknown }).getGamepads;
    }
  });

  test("the device in hand follows what was last used: the pointer as it moves, the keys, the gamepad", () => {
    const target = new FakeEventTarget();
    const s = sink();
    const nav = new NavDevices({ act: (a) => s.act(a), device: (d) => s.device(d), live: () => true }, target);
    expect(nav.device).toBe("keys");
    target.fire(fakeEvent("pointermove", { movementX: 0, movementY: 0 }));
    target.fire(fakeEvent("pointermove", { movementX: 3, movementY: 0 }));
    target.fire(fakeEvent("keydown", { code: "ArrowUp" }));
    target.fire(fakeEvent("pointerdown", {}));
    nav.update(input("menuDown", "menuAccept"), 1 / 60);
    nav.update(input(), 1 / 60);
    expect([s.devices, nav.device, s.acts]).toEqual([["pointer", "keys", "pointer", "pad"], "pad", ["up", "down", "accept"]]);
    nav.dispose();
  });

  test("a gamepad's shoulders, X and Y turn the tabs, clear and reset — each as it goes down, whatever it is bound to in play", () => {
    const extras = new PadExtras();
    expect(extras.poll(pad())).toEqual([]);
    expect(extras.poll(pad(5))).toEqual(["next"]);
    expect(extras.poll(pad(5))).toEqual([]);
    expect(extras.poll(pad(4, 3, 2))).toEqual(["prev", "reset", "clear"]);
    expect(extras.poll(null)).toEqual([]);
    expect(extras.poll(pad(4))).toEqual(["prev"]);
  });
});

describe("reduced motion", () => {
  test("the game's own switch counts as the system's does", () => {
    expect(prefersReducedMotion()).toBe(false);
    dom.document.documentElement.dataset.motion = "on";
    expect(prefersReducedMotion()).toBe(true);
  });
});
