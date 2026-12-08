/**
 * The settings page (src/ui/settings; docs/plan/milestones/shell.md SH.4):
 * what it lists comes off the registry, and its model — pure — says what
 * every input does: the tabs turned, a value stepped or dragged, an action's
 * key rebound by pressing the new one, a key in use asked about and taken, a
 * tab put back. Then the page itself on the fake DOM: a change goes to the
 * page's settings and is seen in the world behind at once.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { bindId, CUSTOM, SETTING_TABS, SETTINGS, type SettingDef, type SettingValue } from "../src/client/config";
import type { SettingsWorld } from "../src/client/config/apply";
import { SettingsHost } from "../src/client/config/host";
import { SettingsStore } from "../src/client/config/store";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import { BINDABLE, DEFAULT_BINDINGS, type Bindings } from "../src/core/bindings";
import { UiSounds } from "../src/ui/kit/sounds";
import { gpuFacts, gpuName } from "../src/ui/settings/gpu";
import { focusOf, helpOf, initialSettings, modalView, reduce, TABS, type SettingsAction, type SettingsData, type SettingsEffect, type SettingsState } from "../src/ui/settings/model";
import { draggedTo, fieldKind, fieldView, nudgeOf, pickable, resetIds, rowsOf, slotViews, stepped } from "../src/ui/settings/rows";
import { SettingsScreen } from "../src/ui/settings/screen";
import { fakeEvent, installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";

const def = (id: string): SettingDef => SETTINGS.get(id);
const tabAt = (id: string): number => SETTING_TABS.findIndex((t) => t.id === id);

/** The page's data over plain values: what a model's test sets is what it reads back. */
function page(desktop = false): { data: SettingsData; values: Map<string, SettingValue>; carry(effects: readonly SettingsEffect[]): void; bindings(): Bindings } {
  const values = new Map<string, SettingValue>();
  const get = (id: string): SettingValue => values.get(id) ?? def(id).default;
  const rows = SETTING_TABS.map((t) => rowsOf(t.id, { desktop }));
  const bindings = (): Bindings => Object.fromEntries(BINDABLE.map((a) => [a, String(get(bindId(a)))])) as Bindings;
  return {
    data: { tabs: SETTING_TABS, rows: (tab) => rows[tab]!, get, bindings },
    values,
    bindings,
    carry(effects) {
      for (const e of effects) {
        if (e.type === "set") values.set(e.id, e.value);
        if (e.type === "reset") for (const id of e.ids) values.delete(id);
      }
    },
  };
}

/** Run actions through the model, carrying every `set` and `reset` out. */
function run(p: ReturnType<typeof page>, state: SettingsState, actions: readonly SettingsAction[]): { state: SettingsState; effects: SettingsEffect[] } {
  const effects: SettingsEffect[] = [];
  for (const action of actions) {
    const step = reduce(state, action, p.data);
    state = step.state;
    p.carry(step.effects);
    effects.push(...step.effects);
  }
  return { state, effects };
}

const nav = (action: "up" | "down" | "left" | "right" | "accept" | "back" | "prev" | "next" | "reset" | "clear"): SettingsAction => ({ type: "nav", action });
const rowIndex = (p: ReturnType<typeof page>, tab: string, id: string): number => p.data.rows(tabAt(tab)).findIndex((r) => "def" in r && r.def.id === id);
const at = (p: ReturnType<typeof page>, tab: string, id: string): SettingsState => {
  const t = tabAt(tab);
  const s = initialSettings(SETTING_TABS.length);
  return { ...s, tab: t, focus: s.focus.map((f, i) => (i === t ? rowIndex(p, tab, id) : f)) };
};
const sounds = (effects: readonly SettingsEffect[]): string[] => effects.flatMap((e) => (e.type === "sound" ? [e.sound] : []));

describe("what the page lists", () => {
  test("a tab's rows are its settings in the registry's order, then its reset; the window's row only inside the desktop app", () => {
    const video = rowsOf("video", { desktop: false });
    expect(video.map((r) => ("def" in r ? r.def.id : r.label))).toEqual(["video.quality", "video.scale", "video.adaptive", "video.lights", "video.particles", "video.weather", "video.bloom", "video.grain", "video.custom_shaders", "video.fps", "video.viewport", "Reset video"]);
    expect(rowsOf("video", { desktop: true }).map((r) => ("def" in r ? r.def.id : ""))).toContain("video.window");
    expect(rowsOf("audio", { desktop: false }).map((r) => ("def" in r ? r.def.label : r.label))).toEqual(["Master", "Effects", "Ambience", "Interface", "Reset audio"]);
    // Controls: how the stance keys work, then every action a player may bind — each a row of keys.
    const controls = rowsOf("controls", { desktop: false });
    expect(controls.filter((r) => r.kind === "keys").map((r) => (r as { def: SettingDef }).def.action)).toEqual([...BINDABLE]);
    expect(controls.slice(0, 2).map((r) => (r.kind === "field" ? r.def.id : ""))).toEqual(["controls.crouch", "controls.walk"]);
    expect(controls.at(-1)).toEqual({ kind: "reset", label: "Reset all controls" });
    for (const tab of SETTING_TABS) expect(rowsOf(tab.id, { desktop: true }).length).toBeGreaterThan(4);
    // A tab's reset puts back its settings — and never the window, which is the app's to keep.
    expect(resetIds(rowsOf("video", { desktop: true }))).not.toContain("video.window");
    expect(resetIds(rowsOf("audio", { desktop: false }))).toEqual(["audio.master", "audio.effects", "audio.ambience", "audio.interface"]);
  });

  test("a row prints its setting: a switch, a slider with its place along the track, a value with its steps back and on", () => {
    expect([fieldKind(def("game.shake")), fieldKind(def("audio.master")), fieldKind(def("video.quality"))]).toEqual(["switch", "range", "step"]);
    expect(fieldView(def("game.shake"), true)).toEqual({ label: "Camera shake", value: "On", on: true, changed: false, tag: "" });
    expect(fieldView(def("audio.master"), 0.4)).toEqual({ label: "Master", value: "40 %", fraction: 0.4, changed: true, tag: "" });
    expect(fieldView(def("game.view"), 9)).toMatchObject({ value: "9.0 tiles", fraction: 0 });
    expect(fieldView(def("video.quality"), "high")).toEqual({ label: "Preset", value: "High", less: true, more: false, changed: false, tag: "", figure: "" });
    expect(fieldView(def("video.quality"), "low")).toMatchObject({ less: false, more: true, changed: true });
    // What is a rule of the match says so beside its name.
    expect(fieldView(def("rules.fog"), true).tag).toBe("Match rule");
  });

  test("a value steps within what it may be: a range by a twentieth on its step, a choice through its values, never onto Custom", () => {
    expect([nudgeOf(def("audio.master")), nudgeOf(def("video.scale")), nudgeOf(def("game.view")), nudgeOf(def("access.ui_scale"))]).toEqual([0.05, 0.05, 1, 0.05]);
    expect([stepped(def("audio.master"), 0.8, 1), stepped(def("audio.master"), 0.98, 1), stepped(def("audio.master"), 1, 1), stepped(def("audio.master"), 0.02, -1)]).toEqual([0.85, 1, 1, 0]);
    expect([stepped(def("video.fps"), 0, 1), stepped(def("video.fps"), 240, 1), stepped(def("video.fps"), 0, -1)]).toEqual([30, 240, 0]);
    expect([stepped(def("game.shake"), true, -1), stepped(def("game.shake"), false, 1)]).toEqual([false, true]);
    const quality = def("video.quality");
    expect(pickable(quality)).toEqual(["low", "medium", "high"]);
    expect([stepped(quality, "medium", 1), stepped(quality, "high", 1), stepped(quality, CUSTOM, -1), stepped(quality, CUSTOM, 1)]).toEqual(["high", "high", "high", CUSTOM]);
    expect([draggedTo(def("audio.master"), 0.337), draggedTo(def("game.view"), 0.5), draggedTo(def("audio.master"), 7), draggedTo(def("audio.master"), -1)]).toEqual([0.34, 17.5, 1, 0]);
  });

  test("an action's keys print as three slots: two keys and a gamepad button, the one in focus, the one waited for, a clash", () => {
    const fire = def(bindId("fire"));
    expect(slotViews(fire, DEFAULT_BINDINGS, 0, false)).toEqual([
      { label: "LMB", state: "focus", clash: false, name: "Key 1" },
      { label: "", state: "rest", clash: false, name: "Key 2" },
      { label: "RT", state: "rest", clash: false, name: "Gamepad" },
    ]);
    expect(slotViews(fire, DEFAULT_BINDINGS, 1, true).map((s) => s.state)).toEqual(["rest", "capture", "rest"]);
    expect(slotViews(fire, DEFAULT_BINDINGS, -1, false).map((s) => s.state)).toEqual(["rest", "rest", "rest"]);
    // Two actions on one key (a store edited by hand): both rows say so.
    const clash = { ...DEFAULT_BINDINGS, reload: "KeyE Pad2" };
    expect(slotViews(def(bindId("reload")), clash, -1, false).map((s) => s.clash)).toEqual([true, false, false]);
    expect(slotViews(def(bindId("use")), clash, -1, false).map((s) => s.clash)).toEqual([true, false, false]);
  });

  test("what draws the picture: the GPU's name and its backend, whatever the driver wraps them in", () => {
    expect(gpuName("ANGLE (NVIDIA, Vulkan 1.3.277 (NVIDIA NVIDIA GeForce RTX 3080 (0x00002206)), NVIDIA-555.99)")).toEqual({ gpu: "NVIDIA GeForce RTX 3080", backend: "Vulkan" });
    expect(gpuName("ANGLE (NVIDIA, NVIDIA GeForce RTX 3080 Direct3D11 vs_5_0 ps_5_0, D3D11)")).toEqual({ gpu: "NVIDIA GeForce RTX 3080", backend: "Direct3D 11" });
    expect(gpuName("ANGLE (Microsoft Corporation, D3D12 (NVIDIA GeForce RTX 3070 Laptop GPU), OpenGL 4.6)")).toEqual({ gpu: "NVIDIA GeForce RTX 3070 Laptop GPU", backend: "OpenGL on D3D12" });
    expect(gpuName("ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)")).toEqual({ gpu: "Apple M2", backend: "Metal" });
    expect(gpuName("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)")).toEqual({ gpu: "SwiftShader (software)", backend: "Vulkan" });
    expect(gpuName("ANGLE (Intel, Intel(R) UHD Graphics 630 (0x00003E9B) Direct3D11 vs_5_0 ps_5_0, D3D11)")).toEqual({ gpu: "Intel UHD Graphics 630", backend: "Direct3D 11" });
    expect(gpuName("NVIDIA GeForce RTX 3080/PCIe/SSE2")).toEqual({ gpu: "NVIDIA GeForce RTX 3080", backend: "WebGL" });
    expect(gpuName("")).toEqual({ gpu: "Unknown GPU", backend: "WebGL" });
    expect(gpuFacts({ gpu: "ANGLE (NVIDIA, Vulkan 1.3.277 (NVIDIA NVIDIA GeForce RTX 3080 (0x00002206)), NVIDIA-555.99)", width: 2560, height: 1440 })).toEqual(["NVIDIA GeForce RTX 3080", "Vulkan · 2560 × 1440"]);
  });
});

describe("the page's model", () => {
  test("opens on Video's first row; the focus is a ring of the tabs and the tab's rows", () => {
    const p = page();
    let s = initialSettings(SETTING_TABS.length);
    expect([s.tab, focusOf(s), helpOf(s, p.data)]).toEqual([0, 0, def("video.quality").help]);
    let step = run(p, s, [nav("down")]);
    expect([focusOf(step.state), sounds(step.effects)]).toEqual([1, ["move"]]);
    // Up from the first row: the tabs themselves; up again: the last row (the tab's reset).
    step = run(p, s, [nav("up")]);
    expect([focusOf(step.state), helpOf(step.state, p.data)]).toEqual([TABS, SETTING_TABS[0]!.blurb]);
    s = run(p, step.state, [nav("up")]).state;
    expect(p.data.rows(0)[focusOf(s)]).toEqual({ kind: "reset", label: "Reset video" });
    expect(focusOf(run(p, s, [nav("down")]).state)).toBe(TABS);
  });

  test("the tabs turn with Q and E from anywhere, and with left and right on the tabs; each keeps its own focus", () => {
    const p = page();
    let s = run(p, initialSettings(SETTING_TABS.length), [nav("down"), nav("down"), nav("next")]).state;
    expect([SETTING_TABS[s.tab]!.id, focusOf(s)]).toEqual(["audio", 0]);
    s = run(p, s, [nav("prev")]).state;
    expect([SETTING_TABS[s.tab]!.id, focusOf(s)]).toEqual(["video", 2]);
    // Round the ends.
    expect(SETTING_TABS[run(p, s, [nav("prev")]).state.tab]!.id).toBe("access");
    expect(SETTING_TABS[run(p, { ...s, tab: 4 }, [nav("next")]).state.tab]!.id).toBe("video");
    // On the tabs, left and right turn them and the focus stays there; accept (or down) goes into the rows.
    s = run(p, initialSettings(SETTING_TABS.length), [nav("up"), nav("right"), nav("right")]).state;
    expect([SETTING_TABS[s.tab]!.id, focusOf(s)]).toEqual(["controls", TABS]);
    expect(focusOf(run(p, s, [nav("accept")]).state)).toBe(0);
    // A click on a tab opens it where it was left.
    s = run(p, s, [{ type: "tab", tab: 0 }]).state;
    expect([s.tab, focusOf(s)]).toEqual([0, TABS]);
    expect(run(p, s, [{ type: "tab", tab: 0 }]).effects).toEqual([]);
  });

  test("left and right change the row in focus; at its end a value says no; Enter flips a switch and steps a choice round", () => {
    const p = page();
    // A choice: stepped back, and back again; at its first value nothing more.
    let step = run(p, at(p, "video", "video.quality"), [nav("left"), nav("left"), nav("left")]);
    expect([p.values.get("video.quality"), sounds(step.effects)]).toEqual(["low", ["adjust", "adjust", "deny"]]);
    step = run(p, step.state, [nav("accept"), nav("accept"), nav("accept")]);
    expect(p.values.get("video.quality")).toBe("low");
    expect(step.effects.filter((e) => e.type === "set").map((e) => (e as { value: SettingValue }).value)).toEqual(["medium", "high", "low"]);
    // A switch: left is off, right is on, Enter the other.
    step = run(p, at(p, "game", "game.shake"), [nav("left"), nav("left")]);
    expect([p.values.get("game.shake"), sounds(step.effects)]).toEqual([false, ["adjust", "deny"]]);
    run(p, step.state, [nav("accept")]);
    expect(p.values.get("game.shake")).toBe(true);
    // A range: a twentieth a press; Enter does nothing to it.
    step = run(p, at(p, "game", "game.view"), [nav("right"), nav("right"), nav("accept")]);
    expect(p.values.get("game.view")).toBe(17);
    expect(step.effects.filter((e) => e.type === "set")).toHaveLength(2);
  });

  test("an audio level is heard as it changes: its own preview, not a tick", () => {
    const p = page();
    const step = run(p, at(p, "audio", "audio.effects"), [nav("left")]);
    expect(step.effects).toEqual([
      { type: "set", id: "audio.effects", value: 0.95 },
      { type: "preview", bus: "sfx" },
    ]);
    // A slider dragged with the pointer: its row takes the focus, the value follows the pointer on its step.
    const dragged = run(p, at(p, "audio", "audio.master"), [{ type: "drag", row: rowIndex(p, "audio", "audio.ambience"), fraction: 0.253 }]);
    expect([focusOf(dragged.state), p.values.get("audio.ambience")]).toEqual([2, 0.25]);
    expect(dragged.effects).toEqual([
      { type: "set", id: "audio.ambience", value: 0.25 },
      { type: "preview", bus: "ambience" },
    ]);
    // The same place again changes nothing, and says nothing.
    expect(run(p, dragged.state, [{ type: "drag", row: 2, fraction: 0.25 }]).effects).toEqual([]);
  });

  test("R puts the row in focus back to its default; the pointer's click steps, flips and points", () => {
    const p = page();
    p.values.set("audio.master", 0.2);
    let step = run(p, at(p, "audio", "audio.master"), [nav("reset"), nav("reset")]);
    expect([p.values.get("audio.master"), step.effects.map((e) => e.type)]).toEqual([DEFAULT_SETTINGS.volumeMaster, ["set", "preview", "sound"]]);
    expect(sounds(step.effects)).toEqual(["deny"]);
    const s = at(p, "video", "video.quality");
    step = run(p, s, [{ type: "point", row: 2 }, { type: "point", row: 2 }, { type: "point", row: 99 }]);
    expect([focusOf(step.state), sounds(step.effects)]).toEqual([2, ["move"]]);
    step = run(p, s, [{ type: "press", row: rowIndex(p, "video", "video.adaptive") }, { type: "step", row: rowIndex(p, "video", "video.lights"), dir: -1 }]);
    expect([p.values.get("video.adaptive"), p.values.get("video.lights"), focusOf(step.state)]).toEqual([false, "medium", rowIndex(p, "video", "video.lights")]);
  });

  test("Escape closes the page", () => {
    const p = page();
    expect(run(p, initialSettings(SETTING_TABS.length), [nav("back")]).effects).toEqual([{ type: "sound", sound: "back" }, { type: "close" }]);
  });
});

describe("rebinding", () => {
  test("left and right move between an action's slots; Enter waits for a key, and the key pressed is the action's", () => {
    const p = page();
    let step = run(p, at(p, "controls", bindId("reload")), [nav("right"), nav("right"), nav("right")]);
    expect([step.state.slot, sounds(step.effects)]).toEqual([2, ["move", "move", "deny"]]);
    step = run(p, at(p, "controls", bindId("reload")), [nav("accept")]);
    expect([step.state.capture, step.effects]).toEqual([{ row: rowIndex(p, "controls", bindId("reload")), slot: 0 }, [{ type: "sound", sound: "confirm" }, { type: "capture", on: true }]]);
    // While it waits nothing else acts: no row moves, no tab turns.
    expect(run(p, step.state, [nav("down"), nav("next"), { type: "point", row: 0 }]).state).toBe(step.state);
    step = run(p, step.state, [{ type: "captured", token: "KeyL" }]);
    expect([step.state.capture, p.values.get(bindId("reload")), step.effects.map((e) => e.type)]).toEqual([null, "KeyL Pad2", ["capture", "set", "sound"]]);
    // A second key for the action: its second slot.
    step = run(p, step.state, [nav("right"), nav("accept"), { type: "captured", token: "Mouse4" }]);
    expect(p.values.get(bindId("reload"))).toBe("KeyL Mouse4 Pad2");
  });

  test("a key goes to the slot of its kind whichever slot waited: a gamepad's button to the third, a key to a free one", () => {
    const p = page();
    // (Every button of a gamepad does something by default: one is freed first.)
    p.values.set(bindId("last"), "KeyQ");
    let step = run(p, at(p, "controls", bindId("mask")), [nav("accept"), { type: "captured", token: "Pad3" }]);
    expect([p.values.get(bindId("mask")), step.state.slot]).toEqual(["KeyX Pad3", 2]);
    // A key pressed while the gamepad's slot waits: the first key slot that is empty.
    step = run(p, step.state, [nav("accept"), { type: "captured", token: "KeyL" }]);
    expect([p.values.get(bindId("mask")), step.state.slot]).toEqual(["KeyX KeyL Pad3", 1]);
    // The wheel and a mouse button with Alt are keys like any other.
    run(p, at(p, "controls", bindId("horn")), [nav("accept"), { type: "captured", token: "Alt+Mouse2" }]);
    expect(p.values.get(bindId("horn"))).toBe("Alt+Mouse2");
  });

  test("a key nobody may bind is refused and the wait goes on; Escape gives the wait up", () => {
    const p = page();
    const waiting = run(p, at(p, "controls", bindId("reload")), [nav("accept")]).state;
    for (const token of ["F5", "F11", "F12", "MetaLeft", "Pad9", "nonsense!"]) {
      const step = run(p, waiting, [{ type: "captured", token }]);
      expect([step.state.capture !== null, sounds(step.effects), p.values.has(bindId("reload"))]).toEqual([true, ["deny"], false]);
    }
    const step = run(p, waiting, [{ type: "capture-cancel" }]);
    expect([step.state.capture, step.effects]).toEqual([null, [{ type: "capture", on: false }, { type: "sound", sound: "back" }]]);
    expect(p.values.has(bindId("reload"))).toBe(false);
  });

  test("a key another action holds is asked about: Replace takes it from the other, Cancel leaves both as they were", () => {
    const p = page();
    const waiting = run(p, at(p, "controls", bindId("reload")), [nav("accept")]).state;
    const asked = run(p, waiting, [{ type: "captured", token: "KeyE" }]);
    expect(asked.state.modal).toEqual({ kind: "clash", row: rowIndex(p, "controls", bindId("reload")), slot: 0, token: "KeyE", others: ["use"], focus: 0 });
    expect([asked.state.capture, p.values.size, sounds(asked.effects)]).toEqual([null, 0, ["deny"]]);
    expect(modalView(asked.state, p.data)).toEqual({
      note: "Key in use",
      title: "E is Use",
      text: "Give it to Reload instead? Use loses that key.",
      answers: [
        { id: "confirm", label: "Replace" },
        { id: "cancel", label: "Cancel" },
      ],
      focus: 0,
      alarm: true,
    });
    // Cancel (right, Enter — or Escape): nothing changes.
    for (const keys of [[nav("right"), nav("accept")], [nav("back")]]) {
      const step = run(p, asked.state, keys);
      expect([step.state.modal, p.values.size]).toEqual([null, 0]);
    }
    // Replace: the other loses the key, this one has it.
    const done = run(p, asked.state, [nav("accept")]);
    expect([done.state.modal, p.values.get(bindId("reload")), p.values.get(bindId("use"))]).toEqual([null, "KeyE Pad2", "Pad1"]);
    expect(done.effects.filter((e) => e.type === "set")).toHaveLength(2);
    // The pointer answers too.
    const q = page();
    const again = run(q, run(q, at(q, "controls", bindId("horn")), [nav("accept")]).state, [{ type: "captured", token: "Pad7" }, { type: "answer-point", answer: 1 }, { type: "answer-press", answer: 0 }]);
    expect([again.state.modal, q.values.get(bindId("horn")), q.values.get(bindId("fire"))]).toEqual([null, "KeyH Pad7", "Mouse1"]);
  });

  test("Delete empties the slot in focus, a right click any slot; R gives the action its first keys back", () => {
    const p = page();
    let step = run(p, at(p, "controls", bindId("up")), [nav("clear")]);
    expect(p.values.get(bindId("up"))).toBe("ArrowUp");
    step = run(p, step.state, [{ type: "clear", row: rowIndex(p, "controls", bindId("fire")), slot: 2 }]);
    expect([p.values.get(bindId("fire")), focusOf(step.state), step.state.slot]).toEqual(["Mouse1", rowIndex(p, "controls", bindId("fire")), 2]);
    // An empty slot has nothing to clear.
    expect(sounds(run(p, step.state, [nav("clear")]).effects)).toEqual(["deny"]);
    run(p, at(p, "controls", bindId("up")), [nav("reset")]);
    expect(p.values.get(bindId("up"))).toBe("KeyW ArrowUp");
  });

  test("the tab's reset asks first — the focus on keeping them — and then puts every row back", () => {
    const p = page();
    run(p, at(p, "controls", bindId("reload")), [nav("accept"), { type: "captured", token: "KeyL" }]);
    p.values.set("controls.crouch", "toggle");
    const controls = tabAt("controls");
    const last = p.data.rows(controls).length - 1;
    const s: SettingsState = { ...initialSettings(SETTING_TABS.length), tab: controls, focus: SETTING_TABS.map((_, i) => (i === controls ? last : 0)) };
    const asked = run(p, s, [nav("accept")]);
    expect(asked.state.modal).toEqual({ kind: "reset", focus: 1 });
    expect(modalView(asked.state, p.data)).toMatchObject({ note: "Controls", title: "Reset controls?", answers: [{ label: "Reset" }, { label: "Keep them" }], focus: 1 });
    expect(helpOf(s, p.data)).toBe("Every action back to the keys it had at first.");
    // Enter on "Keep them": nothing.
    expect([run(p, asked.state, [nav("accept")]).state.modal, p.values.get(bindId("reload"))]).toEqual([null, "KeyL Pad2"]);
    const done = run(p, asked.state, [nav("left"), nav("accept")]);
    expect([done.state.modal, p.values.size]).toEqual([null, 0]);
    expect(done.effects.find((e) => e.type === "reset")).toEqual({ type: "reset", ids: resetIds(p.data.rows(controls)) });
  });
});

describe("the page, over a world", () => {
  let dom: FakeDom | null = null;
  afterEach(() => {
    dom?.restore();
    dom = null;
  });

  function open(): { screen: SettingsScreen; host: SettingsHost; world: SettingsWorld & { applied: number }; closed: number[]; previews: string[]; d: FakeDom } {
    const d = (dom = installFakeDom());
    const world = {
      settings: { ...DEFAULT_SETTINGS },
      applied: 0,
      applySettings() {
        this.applied++;
      },
    };
    const tables: unknown[] = [];
    const host = new SettingsHost(new SettingsStore(null), { input: { setBindings: (t) => void tables.push(t) }, root: d.document.documentElement as never });
    host.attach(world);
    const closed: number[] = [];
    const previews: string[] = [];
    const screen = new SettingsScreen(d.document.body as unknown as HTMLElement, {
      profile: host,
      sounds: new UiSounds(() => null),
      back: "Main",
      mark: "§ 02",
      desktop: false,
      still: true,
      close: () => void closed.push(1),
      preview: (id) => void previews.push(id),
      facts: () => ["Test GPU", "Vulkan · 1280 × 720"],
    });
    screen.show();
    return { screen, host, world, closed, previews, d };
  }

  const rows = (d: FakeDom): FakeElement[] => d.document.querySelectorAll<FakeElement>(".settings-rows [data-setting]");
  const valueOf = (d: FakeDom, id: string): string => d.document.querySelector<FakeElement>(`[data-setting="${id}"] .k-field-value`)?.textContent ?? "";

  test("prints the open tab's rows at the settings' values, and a change is the world's at once", () => {
    const { screen, host, world, d } = open();
    expect(d.document.querySelectorAll<FakeElement>(".k-tab-label").map((n) => n.textContent)).toEqual(["Video", "Audio", "Controls", "Game", "Accessibility"]);
    expect(rows(d).map((r) => r.dataset.setting)).toEqual(["video.quality", "video.scale", "video.adaptive", "video.lights", "video.particles", "video.weather", "video.bloom", "video.grain", "video.custom_shaders", "video.fps", "video.viewport"]);
    expect([valueOf(d, "video.quality"), valueOf(d, "video.scale"), valueOf(d, "video.adaptive"), valueOf(d, "video.fps")]).toEqual(["High", "100 %", "On", "Display"]);
    expect(d.document.querySelectorAll<FakeElement>(".settings-group").map((n) => n.textContent)).toEqual(["Quality", "Display"]);
    expect(d.document.querySelectorAll<FakeElement>(".settings-facts span").map((n) => n.textContent)).toEqual(["Test GPU", "Vulkan · 1280 × 720"]);
    expect(d.document.querySelector<FakeElement>(".settings-help")?.textContent).toBe(SETTINGS.get("video.quality").help);
    // Down to Resolution and two steps back: the world's settings have it, and the preset reads Custom.
    screen.act("down");
    screen.act("left");
    screen.act("left");
    expect([world.settings.renderScale, host.get("video.quality"), valueOf(d, "video.scale"), valueOf(d, "video.quality")]).toEqual([0.9, CUSTOM, "90 %", "Custom"]);
    expect(world.applied).toBeGreaterThan(0);
    expect(d.document.querySelector<FakeElement>('[data-setting="video.scale"]')?.classList.contains("is-focus")).toBe(true);
    expect(d.document.querySelector<FakeElement>('[data-setting="video.scale"]')?.classList.contains("is-changed")).toBe(true);
    screen.dispose();
  });

  test("a volume's change asks for its preview; the page closes on back; the pointer's click on a row acts on it", () => {
    const { screen, world, closed, previews, d } = open();
    screen.act("next");
    expect(screen.debug.tab).toBe("audio");
    expect(rows(d).map((r) => r.dataset.setting)).toEqual(["audio.master", "audio.effects", "audio.ambience", "audio.interface"]);
    screen.act("left");
    // (Its preview is asked for by the bus the level is: the master's.)
    expect([world.settings.volumeMaster, previews]).toEqual([0.75, ["master"]]);
    screen.act("down");
    screen.act("left");
    expect([world.settings.volumeSfx, previews]).toEqual([0.95, ["master", "sfx"]]);
    // The pointer: a click on a switch's row flips it.
    screen.go("game");
    d.document.querySelector<FakeElement>('[data-setting="game.shake"]')!.click();
    expect([world.settings.screenShake, screen.debug.focus]).toEqual([false, rows(d).findIndex((r) => r.dataset.setting === "game.shake")]);
    screen.act("back");
    expect(closed).toEqual([1]);
    screen.dispose();
  });

  test("an action is rebound by pressing the new key: the page hears it before anything else, and the devices read it", () => {
    const { screen, host, d } = open();
    const reload = rows(d).length;
    screen.go("controls");
    const row = rows(d).findIndex((r) => r.dataset.setting === "bind.reload");
    expect(reload).toBeGreaterThan(0);
    screen.go("controls", row);
    const slots = (): string[] => d.document.querySelectorAll<FakeElement>('[data-setting="bind.reload"] .k-slot').map((n) => n.textContent);
    expect(slots()).toEqual(["R", "—", "X"]);
    screen.act("accept");
    expect([screen.capturing, slots()]).toEqual([true, ["Press", "—", "X"]]);
    // The key that began the wait is not the key waited for (it is still on its way through the page).
    d.window.fire(fakeEvent("keydown", { code: "Enter", timeStamp: -1 }));
    expect(screen.capturing).toBe(true);
    d.window.fire(fakeEvent("keydown", { code: "KeyL", timeStamp: performance.now() + 5 }));
    expect([screen.capturing, host.get(bindId("reload")), slots()]).toEqual([false, "KeyL Pad2", ["L", "—", "X"]]);
    // A key in use: the question is up, in the page.
    screen.act("accept");
    d.window.fire(fakeEvent("keydown", { code: "KeyE", timeStamp: performance.now() + 5 }));
    expect([screen.debug.asking, d.document.querySelector<FakeElement>(".k-modal")?.hidden, d.document.querySelector<FakeElement>(".k-modal-title")?.textContent]).toEqual(["clash", false, "E is Use"]);
    d.document.querySelector<FakeElement>('.k-plate[data-answer="confirm"]')!.click();
    expect([host.get(bindId("reload")), host.get(bindId("use")), d.document.querySelector<FakeElement>(".k-modal")?.hidden]).toEqual(["KeyE Pad2", "Pad1", true]);
    // Hidden, the page gives a wait up; disposed, it listens no more.
    screen.act("accept");
    screen.hide();
    expect([screen.capturing, screen.open]).toEqual([false, false]);
    const listeners = d.window.listeners.length;
    screen.dispose();
    expect(d.window.listeners.length).toBeLessThan(listeners);
    expect(d.document.querySelector(".settings")).toBeNull();
  });

  test("what another hand changes shows at once: the window's mode by its own key", () => {
    const { screen, host, d } = open();
    host.set("video.quality", "low");
    expect(valueOf(d, "video.quality")).toBe("Low");
    expect(valueOf(d, "video.lights")).toBe("Low");
    screen.dispose();
  });
});
