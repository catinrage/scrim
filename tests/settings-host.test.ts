/**
 * The settings, live (src/client/config/host.ts, apply.ts; shell.md SH.4):
 * one way to change a setting — validated, kept when it is remembered, and
 * applied at once where its definition says: the world that runs, the page,
 * the input devices, the desktop app's window. A rule of the match travels
 * as an action; a backdrop takes the player's own settings alone.
 */
import { describe, expect, test } from "bun:test";
import { applySetting, type ApplyTargets, type PageRoot, type SettingsWorld } from "../src/client/config/apply";
import { bindId, CUSTOM, SETTINGS } from "../src/client/config";
import { SettingsHost, standaloneHost } from "../src/client/config/host";
import { SETTINGS_KEY, SettingsStore, type SettingStorage } from "../src/client/config/store";
import { QUALITY, QUALITY_PARTS } from "../src/client/quality";
import { DEFAULT_SETTINGS, type SandboxSettings } from "../src/client/settings";
import { PRESET_WIND } from "../src/client/weather";
import { DEFAULT_BINDINGS, type BindingTable } from "../src/core/bindings";
import { DUST_YARD } from "../src/maps/dust-yard";
import { headlessGame } from "./game-fixtures";

class Memory implements SettingStorage {
  readonly data = new Map<string, string>();
  getItem = (key: string): string | null => this.data.get(key) ?? null;
  setItem = (key: string, value: string): void => void this.data.set(key, value);
  get kept(): Record<string, unknown> {
    return JSON.parse(this.data.get(SETTINGS_KEY) ?? "{}") as Record<string, unknown>;
  }
}

/** A world that counts how often it was told its settings changed. */
function world(backdrop = false, settings: Partial<SandboxSettings> = {}): SettingsWorld & { applied: number } {
  return {
    settings: { ...DEFAULT_SETTINGS, ...settings },
    backdrop,
    applied: 0,
    applySettings() {
      this.applied++;
    },
  };
}

/** The page's root: its custom properties and its flags. */
function root(): PageRoot & { props: Map<string, string> } {
  const props = new Map<string, string>();
  return { props, dataset: {}, style: { setProperty: (n, v) => void props.set(n, v), removeProperty: (n) => props.delete(n) } };
}

function input(): { tables: BindingTable[]; setBindings(t: BindingTable): void } {
  return {
    tables: [],
    setBindings(t) {
      this.tables.push(t);
    },
  };
}

describe("a setting of the world", () => {
  test("is written into the world's settings, the world is told, and it is kept when it is remembered", () => {
    const storage = new Memory();
    const host = new SettingsHost(new SettingsStore(storage));
    const w = world();
    host.attach(w);
    expect(host.set("audio.master", 0.25)).toBe(0.25);
    expect([w.settings.volumeMaster, w.applied, host.get("audio.master"), storage.kept]).toEqual([0.25, 1, 0.25, { "audio.master": 0.25 }]);
    // A sandbox rule: applied to this match, kept nowhere.
    expect(host.set("rules.god", true)).toBe(true);
    expect([w.settings.godMode, w.applied, host.get("rules.god"), storage.kept]).toEqual([true, 2, true, { "audio.master": 0.25 }]);
    // What is no value of the setting changes nothing.
    expect([host.set("audio.master", "loud"), host.set("video.quality", "ultra"), host.set("no.such", 1)]).toEqual([undefined, undefined, undefined]);
    expect([w.settings.volumeMaster, w.applied]).toEqual([0.25, 2]);
    // A number comes within its range on the way in.
    expect([host.set("audio.effects", 3), w.settings.volumeSfx]).toEqual([1, 1]);
  });

  test("reads as the world holds it: a match's hour is the match's, whatever the player keeps", () => {
    const host = new SettingsHost(new SettingsStore(null));
    expect(host.get("env.hour")).toBe(DEFAULT_SETTINGS.timeOfDay);
    const w = world(false, { timeOfDay: 2, weather: "storm", volumeMaster: 0.5 });
    host.attach(w);
    expect([host.get("env.hour"), host.get("env.weather"), host.get("audio.master"), host.isDefault("env.hour")]).toEqual([2, "storm", 0.5, false]);
    // The sim's word, read back into the settings (client/match-settings.ts), shows at once.
    w.settings.timeOfDay = 9;
    expect(host.get("env.hour")).toBe(9);
    host.attach(null);
    expect(host.get("env.hour")).toBe(DEFAULT_SETTINGS.timeOfDay);
  });

  test("a rule of the match goes to the sim as an action, never as a write", () => {
    const { game } = headlessGame({ map: DUST_YARD, prefs: {} });
    const host = standaloneHost(game, null);
    game.advance(1 / 60, false);
    // (The log of what was asked is the stepped sim's — the match's server's —: the game's own sim is its replica.)
    const log = game.authority.actionLog;
    const before = log.length;
    expect(host.set("rules.fog", false)).toBe(false);
    expect(log.slice(before).map((l) => l.action)).toEqual([{ type: "setRules", rules: { fogOfWar: false } }]);
    expect(game.sim.rules.fogOfWar).toBe(false);
    host.set("rules.friendly_fire", true);
    host.set("env.hour", 3);
    expect(log.slice(before + 1).map((l) => l.action.type)).toEqual(["setRules", "setTimeOfDay"]);
    expect([game.sim.rules.friendlyFire, game.sim.state.env?.hour]).toEqual([true, 3]);
    game.dispose();
  });

  test("a backdrop takes the player's own and none of a match's: its hour and weather are its stage's", () => {
    const storage = new Memory();
    const host = new SettingsHost(new SettingsStore(storage));
    const stage = world(true, { timeOfDay: 1, weather: "mist", fogOfWar: true });
    host.attach(stage);
    host.set("audio.master", 0.1);
    host.set("rules.fog", false);
    host.set("env.weather", "snow");
    host.set("rules.god", true);
    expect([stage.settings.volumeMaster, stage.settings.fogOfWar, stage.settings.weather, stage.settings.godMode, stage.applied]).toEqual([0.1, true, "mist", false, 1]);
    // The remembered ones are the player's for the next match; they read as the player keeps them, not as the stage is.
    // (The weather brings its wind with it.)
    expect(storage.kept).toEqual({ "audio.master": 0.1, "rules.fog": false, "env.weather": "snow", "env.wind": PRESET_WIND.snow });
    expect([host.get("rules.fog"), host.get("env.weather"), host.get("env.hour"), host.get("rules.god")]).toEqual([false, "snow", DEFAULT_SETTINGS.timeOfDay, false]);
    expect(host.fields(true)).toEqual({ volumeMaster: 0.1 });
    expect(host.fields()).toEqual({ volumeMaster: 0.1, fogOfWar: false, weather: "snow", windStrength: PRESET_WIND.snow });
  });

  test("a pick that brings other settings with it sets them once, one way: the weather its wind, which may then be changed", () => {
    const host = new SettingsHost(new SettingsStore(new Memory()));
    const w = world();
    host.attach(w);
    host.set("env.weather", "storm");
    expect([w.settings.weather, w.settings.windStrength]).toEqual(["storm", PRESET_WIND.storm]);
    // The wind changed by itself: the weather stays what it is (it is no preset of its parts).
    host.set("env.wind", 2);
    expect([host.get("env.weather"), host.get("env.wind")]).toEqual(["storm", 2]);
    // Picked again, it brings its wind again.
    host.set("env.weather", "storm");
    expect(host.get("env.wind")).toBe(PRESET_WIND.storm);
    host.set("env.weather", "clear");
    expect(host.get("env.wind")).toBe(PRESET_WIND.clear);
  });
});

describe("a preset and its parts", () => {
  test("picking a preset sets its parts; a part changed, and the preset reads custom; back in line, it reads the preset again", () => {
    const storage = new Memory();
    const host = new SettingsHost(new SettingsStore(storage));
    const w = world();
    host.attach(w);
    expect(host.set("video.quality", "low")).toBe("low");
    expect([host.get("video.scale"), host.get("video.lights"), host.get("video.particles"), host.get("video.bloom"), host.get("video.weather")]).toEqual([QUALITY.low.maxScale, "low", "low", "low", "low"]);
    expect(w.settings).toMatchObject({ graphicsQuality: "low", ...QUALITY_PARTS.low });
    expect(storage.kept).toMatchObject({ "video.quality": "low", "video.scale": 0.7, "video.lights": "low" });
    host.set("video.lights", "high");
    expect([host.get("video.quality"), w.settings.graphicsQuality, storage.kept["video.quality"]]).toEqual([CUSTOM, CUSTOM, CUSTOM]);
    host.set("video.lights", "low");
    expect(host.get("video.quality")).toBe("low");
    host.set("video.quality", "high");
    // (Every part back at its default: nothing of the quality is left in storage.)
    expect(Object.keys(storage.kept).filter((k) => k.startsWith("video."))).toEqual([]);
    // Custom is what the parts are, not something to pick: picking it changes none of them.
    host.set("video.scale", 0.8);
    host.set("video.quality", CUSTOM);
    expect([host.get("video.scale"), host.get("video.quality")]).toEqual([0.8, CUSTOM]);
  });

  test("the game applies the quality from its parts: each its own budget", () => {
    const { game, renderer } = headlessGame({ map: DUST_YARD, prefs: {} });
    const host = standaloneHost(game, null);
    const parts = game as unknown as { perf: { maxScale: number; adaptive: boolean }; builder: { lightBudget: number }; glow: { budget: number }; lit: { budget: number }; post: { grain: number } };
    const read = (): unknown[] => [parts.perf.maxScale, parts.perf.adaptive, parts.builder.lightBudget, parts.glow.budget, parts.lit.budget, renderer.bloomLevels, parts.post.grain > 0];
    expect(read()).toEqual([1, true, QUALITY.high.lights, QUALITY.high.glowParticles, QUALITY.high.litParticles, 6, true]);
    host.set("video.quality", "low");
    expect(read()).toEqual([0.7, true, 8, 2500, 1200, 4, true]);
    host.set("video.lights", "high");
    host.set("video.bloom", "off");
    host.set("video.grain", false);
    host.set("video.adaptive", false);
    host.set("video.scale", 0.9);
    expect(read()).toEqual([0.9, false, QUALITY.high.lights, 2500, 1200, 0, false]);
    expect([game.settings.graphicsQuality, renderer.renderScale]).toEqual([CUSTOM, 0.9]);
    // Whoever writes the preset alone — a scenario, an old saved preference — gets the whole preset.
    game.settings.graphicsQuality = "medium";
    game.applySettings();
    expect(read()).toEqual([0.85, true, 12, 4000, 2000, 5, true]);
    expect(game.settings).toMatchObject(QUALITY_PARTS.medium);
    game.dispose();
  });

  test("a game starts from the preset it is given alone, and from the parts it is given", () => {
    const parts = (g: object): { perf: { maxScale: number }; builder: { lightBudget: number } } => g as never;
    // An old saved preference names the preset alone: it sets its parts.
    const low = headlessGame({ map: DUST_YARD, prefs: { graphicsQuality: "low" } }).game;
    expect([low.settings.graphicsQuality, parts(low).perf.maxScale, parts(low).builder.lightBudget, low.settings.weatherDetail]).toEqual(["low", 0.7, 8, "low"]);
    // Parts given without a preset speak for themselves: the quality is custom.
    const own = headlessGame({ map: DUST_YARD, prefs: {}, settings: { renderScale: 0.8, lightQuality: "medium" } }).game;
    expect([own.settings.graphicsQuality, parts(own).perf.maxScale, parts(own).builder.lightBudget]).toEqual([CUSTOM, 0.8, 12]);
    // What the store keeps of a custom quality comes back as it was.
    const kept = headlessGame({ map: DUST_YARD, prefs: { graphicsQuality: "custom", ...QUALITY_PARTS.low, particleQuality: "high" } }).game;
    expect([kept.settings.graphicsQuality, kept.settings.particleQuality, parts(kept).perf.maxScale]).toEqual([CUSTOM, "high", 0.7]);
    for (const g of [low, own, kept]) g.dispose();
  });
});

describe("a setting of the page, of the devices, of the window", () => {
  test("the page takes a custom property or a flag on its root, and loses it at the default", () => {
    const r = root();
    const host = new SettingsHost(new SettingsStore(null), { root: r });
    host.set("access.ui_scale", 1.1);
    host.set("game.hud_scale", 0.9);
    host.set("access.reduce_motion", true);
    expect([r.props.get("--ui-scale"), r.props.get("--hud-scale"), r.dataset.motion]).toEqual(["1.1", "0.9", "on"]);
    host.reset("access.ui_scale");
    host.set("access.reduce_motion", false);
    expect([r.props.has("--ui-scale"), "motion" in r.dataset, host.get("game.hud_scale")]).toEqual([false, false, 0.9]);
  });

  test("a binding rebuilds the devices' table from every action's keys", () => {
    const devices = input();
    const host = new SettingsHost(new SettingsStore(null), { input: devices });
    host.set(bindId("reload"), "KeyL");
    const table = devices.tables.at(-1)!;
    expect([table.keys.get("KeyL"), table.keys.get("KeyR"), table.keys.get("KeyW"), table.keys.get("Escape")]).toEqual([["reload"], undefined, ["up"], ["pause"]]);
    expect(host.bindings()).toEqual({ ...DEFAULT_BINDINGS, reload: "KeyL" });
    host.reset(bindId("reload"));
    expect(devices.tables.at(-1)!.keys.get("KeyR")).toEqual(["reload"]);
  });

  test("at the page's start, what the store holds of the page and of the bindings is applied", () => {
    const storage = new Memory();
    storage.setItem(SETTINGS_KEY, JSON.stringify({ "access.ui_scale": 1.15, "access.reduce_motion": true, "bind.fire": "KeyL" }));
    const r = root();
    const devices = input();
    const host = new SettingsHost(new SettingsStore(storage), { root: r, input: devices });
    host.start();
    expect([r.props.get("--ui-scale"), r.dataset.motion, r.props.has("--hud-scale")]).toEqual(["1.15", "on", false]);
    expect(devices.tables).toHaveLength(1);
    expect([devices.tables[0]!.keys.get("KeyL"), devices.tables[0]!.mouse[1]]).toEqual([["fire"], ["spectateNext"]]);
  });

  test("the window's mode is the desktop app's: asked for through its bridge, read from what it last said, kept nowhere", () => {
    const asked: string[] = [];
    const port = { mode: "windowed" as string | null, setMode: (m: string) => void asked.push(m) };
    const storage = new Memory();
    const host = new SettingsHost(new SettingsStore(storage), { window: port });
    expect(host.get("video.window")).toBe("windowed");
    expect(host.set("video.window", "fullscreen")).toBe("fullscreen");
    expect([asked, storage.kept]).toEqual([["fullscreen"], {}]);
    // The app answers by its change event (the host hears it from the bridge): the row shows what the window is.
    port.mode = "fullscreen";
    expect(host.get("video.window")).toBe("fullscreen");
    expect(host.set("video.window", "maximised")).toBeUndefined();
    // A reset of the Video tab leaves the window as it is.
    host.reset("video.window");
    expect(asked).toEqual(["fullscreen"]);
    // In a browser there is no bridge: nothing to ask, the default to show.
    const web = new SettingsHost(new SettingsStore(null));
    expect([web.set("video.window", "fullscreen"), web.get("video.window")]).toEqual(["fullscreen", "windowed"]);
  });

  test("one function applies a change: where what it applies to is missing, it says so", () => {
    const none: ApplyTargets = { world: null, input: null, root: null, window: null, bindings: () => DEFAULT_BINDINGS };
    for (const id of ["audio.master", "access.ui_scale", bindId("fire"), "video.window"]) expect(applySetting(SETTINGS.get(id), SETTINGS.get(id).default, none)).toBe(false);
    const w = world();
    expect(applySetting(SETTINGS.get("audio.master"), 0.2, { ...none, world: w })).toBe(true);
    expect([w.settings.volumeMaster, w.applied]).toEqual([0.2, 1]);
  });
});

describe("resets and listeners", () => {
  test("a reset puts a setting back; a list of them, each; whoever listens hears each change once", () => {
    const host = new SettingsHost(new SettingsStore(null));
    const w = world();
    host.attach(w);
    const heard: string[] = [];
    const off = host.on((def, value, before) => heard.push(`${def.id}: ${String(before)} → ${String(value)}`));
    host.set("audio.master", 0.5);
    host.set("audio.master", 0.5);
    host.set("game.shake", false);
    host.resetAll(["audio.master", "game.shake", "audio.effects"]);
    expect(heard).toEqual(["audio.master: 0.8 → 0.5", "game.shake: true → false", "audio.master: 0.5 → 0.8", "game.shake: false → true"]);
    expect([w.settings.volumeMaster, w.settings.screenShake, host.isDefault("audio.master")]).toEqual([0.8, true, true]);
    off();
    host.set("audio.master", 0.1);
    expect(heard).toHaveLength(4);
    // The window's mode changed outside the page (F11): those who show it hear of it.
    const seen: string[] = [];
    host.on((def, value) => seen.push(`${def.id}=${String(value)}`));
    host.windowChanged("fullscreen", "windowed");
    host.windowChanged("fullscreen", "fullscreen");
    expect(seen).toEqual(["video.window=fullscreen"]);
  });
});
