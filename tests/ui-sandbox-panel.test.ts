/**
 * The old form controls on the kit, and the sandbox panel on the registry (src/ui/form.ts, src/ui/sandbox-panel.ts;
 * docs/plan/milestones/shell.md SH.1, SH.4): a panel's row is one of the kit's parts — its slider, its switch, its
 * choice, its chevrons — bound to a value, named for the scenarios, and able to take the DOM's focus; the panel
 * takes its rows from the registry of settings, and every one is read and set through the page's settings — set, a
 * rule of the match reaches the sim as an action, and what is remembered is kept.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { SETTINGS, settingsOf } from "../src/client/config";
import { SettingsHost } from "../src/client/config/host";
import { SETTINGS_KEY, SettingsStore, type SettingStorage } from "../src/client/config/store";
import { PRESET_WIND } from "../src/client/weather";
import { mapById } from "../src/maps";
import { focusables, nudge, STEP_EVENT } from "../src/ui/focus";
import { choice, group, nudgeBy, slider, slug, snapped, stepper, toggle } from "../src/ui/form";
import { SandboxPanel } from "../src/ui/sandbox-panel";
import { fakeEvent, installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";
import { gamesToEnd } from "./game-fixtures";

let dom: FakeDom | null = null;
const games = gamesToEnd();
afterEach(() => {
  games.end();
  dom?.restore();
  dom = null;
});

const fake = (node: unknown): FakeElement => node as FakeElement;
const send = (node: unknown, type: string, fields: Record<string, unknown> = {}): void => void fake(node).dispatchEvent(fakeEvent(type, fields));

describe("the form's rows are the kit's parts", () => {
  test("a slider: the kit's, on its step — a press on its track, a step of the keyboard — with its value in print", () => {
    dom = installFakeDom();
    let hour = 18;
    const row = slider({ label: "Wind from", min: 0, max: 24, step: 0.25, format: (v) => `${v} h`, get: () => hour, set: (v) => (hour = v) });
    const part = fake(row.node).querySelector(".k-slider")!;
    expect([row.key, part.dataset.control, part.dataset.min, part.dataset.max, part.tabIndex]).toEqual(["wind-from", "wind-from", "0", "24", 0]);
    expect([fake(row.node).querySelector(".field-label")!.textContent, fake(row.node).querySelector(".field-value")!.textContent]).toEqual(["Wind from", "18 h"]);
    expect(part.getAttribute("aria-valuetext")).toBe("18 h");
    // (The fake's track is 1280 wide, from 0.) A press a third of the way along: 8 h, on the quarter hour.
    send(part, "pointerdown", { button: 0, clientX: 1280 / 3 + 3, pointerId: 1 });
    send(part, "pointerup", {});
    expect([hour, fake(row.node).querySelector(".field-value")!.textContent]).toEqual([8, "8 h"]);
    // ← / → on it (ui/focus.ts): a twenty-fourth of its range, on its step.
    expect(nudge(part as unknown as HTMLElement, 1)).toBe(true);
    expect(hour).toBe(9);
    send(part, STEP_EVENT, { detail: -1 });
    send(part, STEP_EVENT, { detail: -1 });
    expect(hour).toBe(7);
    // It never leaves its range.
    hour = 23.75;
    send(part, STEP_EVENT, { detail: 1 });
    expect(hour).toBe(24);
    // Changed elsewhere: `sync` prints it.
    hour = 3;
    row.sync();
    expect(fake(row.node).querySelector(".field-value")!.textContent).toBe("3 h");
  });

  test("a value snaps to the range and its step; a key's step is at least one of them", () => {
    const hour = { min: 0, max: 24, step: 0.25 };
    expect([snapped(8.1, hour), snapped(-3, hour), snapped(99, hour), snapped(8.13, hour)]).toEqual([8, 0, 24, 8.25]);
    expect(snapped(0.337, { min: 0, max: 1, step: 0.05 })).toBe(0.35);
    expect([nudgeBy(hour), nudgeBy({ min: 0, max: 1, step: 0.05 }), nudgeBy({ min: 0, max: 359, step: 1 }), nudgeBy({ min: 0, max: 2, step: 1 })]).toEqual([1, 0.05, 15, 1]);
  });

  test("a switch: the kit's, flipped by a click on it or anywhere on its row; its note under its name", () => {
    dom = installFakeDom();
    let on = false;
    const row = toggle({ label: "God mode", note: "Nothing hurts you", get: () => on, set: (v) => (on = v) });
    const part = fake(row.node).querySelector(".k-toggle")!;
    expect([part.dataset.control, part.tabIndex, part.getAttribute("role"), part.getAttribute("aria-checked")]).toEqual(["god-mode", 0, "switch", "false"]);
    expect(fake(row.node).querySelector(".field-note")!.textContent).toBe("Nothing hurts you");
    part.click();
    expect([on, part.getAttribute("aria-checked"), fake(row.node).classList.contains("is-on")]).toEqual([true, "true", true]);
    // The row: once, not twice.
    fake(row.node).querySelector(".field-label")!.click();
    expect(on).toBe(false);
    part.click();
    expect(on).toBe(true);
  });

  test("a choice: the kit's options, each named by its own word; the chosen one is the stop; ← → moves along it", () => {
    dom = installFakeDom();
    let speed = 1;
    const row = choice<number>({
      label: "Slow motion",
      options: [
        { value: 1, label: "1×", key: "full" },
        { value: 0.5, label: "½×", key: "half" },
        { value: 0.25, label: "¼×", key: "quarter" },
      ],
      get: () => speed,
      set: (v) => (speed = v),
    });
    const options = fake(row.node).querySelectorAll(".k-seg");
    expect(options.map((o) => o.dataset.control)).toEqual(["slow-motion-full", "slow-motion-half", "slow-motion-quarter"]);
    expect(options.map((o) => [o.textContent, o.classList.contains("is-on"), o.tabIndex])).toEqual([
      ["1×", true, 0],
      ["½×", false, -1],
      ["¼×", false, -1],
    ]);
    options[2]!.click();
    expect([speed, options.map((o) => o.classList.contains("is-on"))]).toEqual([0.25, [false, false, true]]);
    // → from the first: the next is focused and chosen.
    expect(nudge(options[0] as unknown as HTMLElement, 1)).toBe(true);
    expect(speed).toBe(0.5);
    // An option whose label is a word is named by it.
    const weather = choice<string>({ label: "Weather", options: [{ value: "storm", label: "Storm" }], get: () => "storm", set: () => {} });
    expect(fake(weather.node).querySelector(".k-seg")!.dataset.control).toBe("weather-storm");
    expect(slug("Wind from")).toBe("wind-from");
  });

  test("a choice whose pick acts at once is only moved through: Space, Enter or a click picks", () => {
    dom = installFakeDom();
    const picked: string[] = [];
    const row = choice<string>({ label: "Play", options: [{ value: "tdm", label: "Team Deathmatch", key: "tdm" }, { value: "dm", label: "Deathmatch", key: "dm" }], get: () => "tdm", set: (v) => picked.push(v) });
    fake(row.node).dataset.noNudge = "";
    dom.document.body.append(fake(row.node));
    const options = fake(row.node).querySelectorAll(".k-seg");
    expect(nudge(options[0] as unknown as HTMLElement, 1)).toBe(true);
    expect(picked).toEqual([]);
    expect(dom.document.activeElement).toBe(options[1]!);
    options[1]!.click();
    expect(picked).toEqual(["dm"]);
  });

  test("a stepper: the kit's chevrons either side of the count, off at its ends", () => {
    dom = installFakeDom();
    let bots = 1;
    const row = stepper({ label: "Task Force", color: "#7eaaff", min: 0, max: 2, get: () => bots, add: () => bots++, remove: () => bots-- });
    const [less, more] = fake(row.node).querySelectorAll(".k-chev") as [FakeElement, FakeElement];
    expect([less.dataset.control, more.dataset.control, less.getAttribute("aria-label")]).toEqual(["task-force-remove", "task-force-add", "Remove from Task Force"]);
    const count = (): string => fake(row.node).querySelector(".step-count")!.textContent;
    more.click();
    expect([bots, count(), more.disabled, less.disabled]).toEqual([2, "2", true, false]);
    more.click();
    less.click();
    less.click();
    expect([bots, count(), less.disabled]).toEqual([0, "0", true]);
  });

  test("a group: its rows under its title, in the kit's small gold print", () => {
    dom = installFakeDom();
    const box = fake(group("Rules", [toggle({ label: "Armour", get: () => true, set: () => {} })], "group--rules"));
    expect([box.tagName, box.className]).toEqual(["FIELDSET", "group group--rules"]);
    const title = box.querySelector(".group-title")!;
    expect([title.textContent, title.classList.contains("k-label--gold")]).toEqual(["Rules", true]);
    expect(box.querySelectorAll(".field").length).toBe(1);
  });
});

class Memory implements SettingStorage {
  readonly data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
  get kept(): Record<string, unknown> {
    return JSON.parse(this.data.get(SETTINGS_KEY) ?? "{}") as Record<string, unknown>;
  }
}

/** A match with its panel, on the page's settings. */
function panel(): { panel: SandboxPanel; root: FakeElement; game: ReturnType<typeof games.make>["game"]; host: SettingsHost; storage: Memory; named(name: string): FakeElement } {
  dom = installFakeDom("?manual");
  const storage = new Memory();
  const host = new SettingsHost(new SettingsStore(storage));
  const { game } = games.make({ map: mapById("test-yard"), bots: [1, 2], profile: host });
  host.attach(game);
  const mount = dom.document.createElement("div");
  dom.document.body.append(mount);
  const made = new SandboxPanel(mount as unknown as HTMLElement, host, () => game.sim, { dispatch: (a) => game.dispatch(a), close() {}, restart() {}, localId: () => game.localId });
  const root = fake(made.root);
  made.show(true);
  return { panel: made, root, game, host, storage, named: (name) => root.querySelector(`[data-control="${name}"]`)! };
}

describe("the sandbox panel", () => {
  test("it is a page of the kit, and lists every setting of the registry's sandbox and debug tabs, group by group", () => {
    const p = panel();
    expect(p.root.className).toBe("kit sandbox");
    expect(p.root.querySelectorAll(".group-title").map((t) => t.textContent)).toEqual(["Light", "Weather", "World", "Rules", "Mode", "Map", "Bots", "Give", "Vehicles", "Debug views"]);
    for (const def of [...settingsOf("sandbox"), ...settingsOf("debug")]) {
      const name = slug(def.label);
      const part = def.type === "choice" ? p.root.querySelectorAll(".k-seg").find((o) => (o.dataset.control ?? "").startsWith(`${name}-`)) : p.named(name);
      expect({ id: def.id, listed: part !== null && part !== undefined }).toEqual({ id: def.id, listed: true });
    }
    // The two rules of the match the settings page lists too stand with the world's.
    expect([p.named("fog-of-war"), p.named("sound-pings")].every((n) => n?.classList.contains("k-toggle"))).toBe(true);
    // Every part of it is the kit's: no native range, no checkbox.
    expect(p.root.querySelectorAll("input").length).toBe(0);
  });

  test("a switch sets its setting through the page's settings: a rule of the match reaches the sim, and nothing of it is kept", () => {
    const p = panel();
    expect(p.game.sim.rules.godMode).toBe(false);
    p.named("god-mode").click();
    expect([p.host.get("rules.god"), p.game.settings.godMode, p.game.sim.rules.godMode]).toEqual([true, true, true]);
    expect(p.storage.kept).toEqual({});
    // One that is remembered is kept for the next match.
    p.named("sound-pings").click();
    expect([p.game.sim.rules.soundPings, p.storage.kept]).toEqual([false, { "rules.sound_pings": false }]);
  });

  test("the hour: its presets and its slider are one setting; the slider prints the part of the day", () => {
    const p = panel();
    p.named("time-of-day-noon").click();
    expect([p.host.get("env.hour"), p.named("time-of-day-noon").classList.contains("is-on")]).toEqual([12, true]);
    const hour = p.named("hour");
    expect(hour.classList.contains("k-slider")).toBe(true);
    expect(hour.getAttribute("aria-valuetext")).toBe("12:00 · Noon");
    send(hour, STEP_EVENT, { detail: 1 });
    expect([p.host.get("env.hour"), p.named("time-of-day-noon").classList.contains("is-on")]).toEqual([13, false]);
    expect(p.game.settings.timeOfDay).toBe(13);
  });

  test("the weather brings its wind, and its measure is printed in its words", () => {
    const p = panel();
    p.named("weather-storm").click();
    expect([p.game.settings.weather, p.game.settings.windStrength]).toEqual(["storm", PRESET_WIND.storm]);
    expect(p.named("wind").getAttribute("aria-valuetext")).toContain("m/s ·");
    p.named("weather-rain").click();
    expect(p.named("intensity").getAttribute("aria-valuetext")).toMatch(/% · (light|moderate|heavy)$/);
    expect(p.named("wind-from").getAttribute("aria-valuetext")).toMatch(/^[NESW]+ · \d+°$/);
    // The weather is remembered, with its wind.
    expect(p.storage.kept).toMatchObject({ "env.weather": "rain", "env.wind": PRESET_WIND.rain });
  });

  test("the clock's speed and the bots' difficulty are named by their words", () => {
    const p = panel();
    p.named("slow-motion-quarter").click();
    expect(p.game.settings.slowMotion).toBe(0.25);
    p.named("slow-motion-full").click();
    p.named("difficulty-expert").click();
    expect([p.game.settings.slowMotion, p.game.settings.botDifficulty]).toEqual([1, "expert"]);
  });

  test("a setting changed elsewhere — the settings page, the console — shows when the panel opens", () => {
    const p = panel();
    p.panel.show(false);
    p.host.set("rules.friendly_fire", true);
    p.host.set("env.moonlight", 0.4);
    p.panel.show(true);
    expect([p.named("friendly-fire").getAttribute("aria-checked"), p.named("moonlight").getAttribute("aria-valuetext")]).toEqual(["true", "40 %"]);
  });

  test("its controls take the DOM's focus in order: a switch, a slider, a choice's chosen option, a chevron, a button", () => {
    const p = panel();
    const stops = focusables(p.root as unknown as HTMLElement).map((n) => fake(n));
    expect(stops.length).toBeGreaterThan(30);
    // One stop a choice: the chosen option (the hour's presets have none chosen at the golden hour's 18:00? — they do).
    const presets = stops.filter((n) => (n.dataset.control ?? "").startsWith("time-of-day-"));
    expect(presets.map((n) => n.dataset.control)).toEqual(["time-of-day-golden"]);
    expect(stops.some((n) => n.dataset.control === "hour" && n.classList.contains("k-slider"))).toBe(true);
    expect(stops.some((n) => n.dataset.control === "god-mode")).toBe(true);
    expect(stops.some((n) => n.dataset.control === "raiders-add" || n.dataset.control === "task-force-add")).toBe(true);
    expect(stops.some((n) => n.dataset.action === "restart")).toBe(true);
  });

  test("no setting of the panel is outside the registry", () => {
    const p = panel();
    const ids = new Set(SETTINGS.all.map((d) => slug(d.label)));
    const rows = p.root.querySelectorAll(".field--toggle .k-toggle, .field--slider .k-slider").map((n) => n.dataset.control ?? "");
    expect(rows.length).toBeGreaterThan(15);
    for (const name of rows) expect({ name, known: ids.has(name) }).toEqual({ name, known: true });
  });
});
