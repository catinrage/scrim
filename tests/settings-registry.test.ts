/**
 * The registry of settings (src/client/config; docs/plan/milestones/shell.md
 * SH.4): every setting the game has is a definition in it — nothing is one
 * outside it — and every definition is well formed: its default is a value
 * of its own, its range and its choices are what the page can show, and what
 * is a rule of the match is said to be.
 */
import { describe, expect, test } from "bun:test";
import { RULE_SETTINGS } from "../src/client/match-settings";
import { QUALITY_PARTS } from "../src/client/quality";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import {
  bindId,
  CUSTOM,
  fieldSetting,
  formatSetting,
  parseSetting,
  QUALITY_SETTINGS,
  SETTING_TABS,
  SETTINGS,
  settingById,
  settingsOf,
  settingValue,
  shippedSettings,
  type SettingDef,
} from "../src/client/config";
import { BINDABLE, cleanBinding, CONTEXT, DEFAULT_BINDINGS, tokensOf } from "../src/core/bindings";
import { withTestDefs } from "./test-defs";

/** The fields of a match's environment and clock, which are the match's as its rules are. */
const MATCH_FIELDS = new Set<string>([...RULE_SETTINGS, "timeOfDay", "moonlight", "weather", "weatherIntensity", "windStrength", "windFrom", "slowMotion"]);

const get = (id: string): SettingDef => SETTINGS.get(id);

describe("nothing is a setting outside the registry", () => {
  test("every field of the world's settings has its definition, with the settings' own default", () => {
    const missing = Object.keys(DEFAULT_SETTINGS).filter((field) => !fieldSetting(field));
    // A field added to client/settings.ts needs a definition in src/client/config (defs-page.ts for a player's own,
    // defs-sandbox.ts for a match's): its id, label, help, tab, scope and range.
    expect(missing).toEqual([]);
    for (const [field, value] of Object.entries(DEFAULT_SETTINGS)) expect({ field, default: fieldSetting(field)?.default }).toEqual({ field, default: value });
  });

  test("every definition of a field names a field there is, and no field has two", () => {
    const fields = SETTINGS.all.filter((d) => d.apply === "field").map((d) => d.field ?? "");
    for (const field of fields) expect(Object.hasOwn(DEFAULT_SETTINGS, field)).toBe(true);
    expect(new Set(fields).size).toBe(fields.length);
  });

  test("every action a player may bind has its definition, bound by default as the input devices are", () => {
    for (const action of BINDABLE) {
      const def = get(bindId(action));
      expect([def.type, def.apply, def.action, def.tab, def.default]).toEqual(["key", "bind", action, "controls", DEFAULT_BINDINGS[action]]);
      expect(cleanBinding(String(def.default))).toBe(def.default as string);
    }
    // No key does two things by default — within the context its action is heard in (core/bindings.ts CONTEXT: the
    // spectator's keys, heard only while the player is down, are play's own keys).
    for (const context of [undefined, "spectate"]) {
      const tokens = BINDABLE.filter((a) => CONTEXT[a] === context).flatMap((a) => tokensOf(DEFAULT_BINDINGS[a]));
      expect({ context, twice: tokens.filter((t, i) => tokens.indexOf(t) !== i) }).toEqual({ context, twice: [] });
    }
  });
});

describe("every definition is well formed", () => {
  const all = shippedSettings();

  test("ids are dotted and lower case, and each says what it is", () => {
    expect(all.length).toBeGreaterThan(80);
    for (const d of all) {
      expect(d.id).toMatch(/^[a-z]+(\.[a-zA-Z0-9_]+)+$/);
      expect({ id: d.id, label: d.label.length > 0, help: d.help.length > 3 && /[.:)]$/.test(d.help) }).toEqual({ id: d.id, label: true, help: true });
    }
  });

  test("a default is a value of its own setting; a range has bounds and a step, a choice at least two values", () => {
    for (const d of all) {
      expect({ id: d.id, value: settingValue(d, d.default) }).toEqual({ id: d.id, value: d.default });
      if (d.type === "range") expect({ id: d.id, ok: d.min! < d.max! && d.step! > 0 && d.format !== undefined }).toEqual({ id: d.id, ok: true });
      if (d.type === "choice") expect({ id: d.id, ok: d.choices!.length >= 2 && new Set(d.choices!.map((c) => c.value)).size === d.choices!.length }).toEqual({ id: d.id, ok: true });
      if (d.type === "toggle") expect(typeof d.default).toBe("boolean");
    }
  });

  test("each is listed on a tab of the page or in the sandbox's panel (the match rules: the console's alone), and every tab of the page lists some", () => {
    const tabs = new Set<string>([...SETTING_TABS.map((t) => t.id), "sandbox", "debug", "match"]);
    for (const d of all) expect({ id: d.id, tab: tabs.has(d.tab) }).toEqual({ id: d.id, tab: true });
    for (const tab of SETTING_TABS) expect(settingsOf(tab.id).length).toBeGreaterThan(3);
    expect(SETTING_TABS.map((t) => t.title)).toEqual(["Video", "Audio", "Controls", "Game", "Accessibility"]);
  });

  test("what is a rule of the match says so, and nothing else does; a match's sandbox rules are not remembered", () => {
    for (const d of all) {
      if (d.apply !== "field") continue;
      expect({ id: d.id, scope: d.scope }).toEqual({ id: d.id, scope: MATCH_FIELDS.has(d.field!) ? "match" : "player" });
    }
    for (const id of ["rules.god", "rules.infinite_ammo", "rules.armour", "rules.friendly_fire", "bots.think", "bots.fire", "env.hour", "sandbox.slow_motion", "debug.hitboxes"]) expect(get(id).remembered).toBe(false);
    for (const id of ["rules.fog", "rules.sound_pings", "rules.no_reloads", "env.weather", "env.moonlight", "audio.master", "video.quality", "controls.crouch", bindId("fire")]) expect(get(id).remembered).toBe(true);
    // The window is the desktop app's own: the page keeps nothing of it.
    expect([get("video.window").desktop, get("video.window").remembered, get("video.window").apply]).toEqual([true, false, "window"]);
  });

  test("the quality's presets set its parts: each a setting, each value one it may hold", () => {
    const quality = get("video.quality");
    expect(quality.choices!.map((c) => c.value)).toEqual(["low", "medium", "high", CUSTOM]);
    expect(Object.keys(quality.presets!)).toEqual(["low", "medium", "high"]);
    for (const [name, parts] of Object.entries(quality.presets!)) {
      expect(Object.keys(parts).sort()).toEqual(Object.values(QUALITY_SETTINGS).sort());
      for (const [id, value] of Object.entries(parts)) expect({ name, id, value: settingValue(get(id), value) }).toEqual({ name, id, value });
    }
    for (const [field, id] of Object.entries(QUALITY_SETTINGS)) expect(get(id).field).toBe(field);
    expect(quality.presets!.high).toMatchObject({ "video.scale": QUALITY_PARTS.high.renderScale, "video.bloom": "high" });
  });
});

describe("a value is kept only as its definition allows it", () => {
  test("a range is brought within its bounds and onto its step; anything that is no number is refused", () => {
    const master = get("audio.master");
    expect([settingValue(master, 7), settingValue(master, -1), settingValue(master, 0.337), settingValue(master, 0.5)]).toEqual([1, 0, 0.34, 0.5]);
    expect([settingValue(master, "0.5"), settingValue(master, Number.NaN), settingValue(master, Infinity), settingValue(master, null)]).toEqual([undefined, undefined, undefined, undefined]);
    const view = get("game.view");
    expect([settingValue(view, 15.2), settingValue(view, 2), settingValue(view, 99)]).toEqual([15, 9, 26]);
    expect(settingValue(get("game.camera_height"), 20.4)).toBe(20.4);
  });

  test("a choice is one of its values, a toggle a boolean, a binding its clean tokens", () => {
    const quality = get("video.quality");
    expect([settingValue(quality, "low"), settingValue(quality, "ultra"), settingValue(quality, 2)]).toEqual(["low", undefined, undefined]);
    expect([settingValue(get("video.fps"), 60), settingValue(get("video.fps"), 61), settingValue(get("video.fps"), "60")]).toEqual([60, undefined, undefined]);
    const fog = get("rules.fog");
    expect([settingValue(fog, false), settingValue(fog, "yes"), settingValue(fog, 1)]).toEqual([false, undefined, undefined]);
    const fire = get(bindId("fire"));
    // Two of the keyboard's class and one of a gamepad; a reserved key and a word that is no key are dropped.
    expect(settingValue(fire, "KeyJ  Escape Mouse1 KeyK nonsense! Pad7 Pad6")).toBe("KeyJ Mouse1 Pad7");
    expect([settingValue(fire, ""), settingValue(fire, 7)]).toEqual(["", undefined]);
  });

  test("a line of text names a value (the console's), and a value prints as the page shows it", () => {
    expect([parseSetting(get("rules.fog"), "off"), parseSetting(get("rules.fog"), "1"), parseSetting(get("rules.fog"), "maybe")]).toEqual([false, true, undefined]);
    expect([parseSetting(get("audio.master"), "0.25"), parseSetting(get("audio.master"), "loud"), parseSetting(get("audio.master"), "")]).toEqual([0.25, undefined, undefined]);
    expect([parseSetting(get("video.quality"), "LOW"), parseSetting(get("video.fps"), "60"), parseSetting(get("video.fps"), "60 fps"), parseSetting(get("env.weather"), "Blizzard")]).toEqual(["low", 60, 60, "blizzard"]);
    expect(parseSetting(get(bindId("reload")), "KeyL")).toBe("KeyL");
    expect([formatSetting(get("rules.fog"), true), formatSetting(get("audio.master"), 0.8), formatSetting(get("video.quality"), "high"), formatSetting(get("video.fps"), 0)]).toEqual(["On", "80 %", "High", "Display"]);
    expect([formatSetting(get("game.view"), 15), formatSetting(get("game.camera_height"), 20.4), formatSetting(get("env.hour"), 18.5), formatSetting(get("env.wind_from"), 45), formatSetting(get("env.wind"), 3.5)]).toEqual(["15.0 tiles", "20.4 m", "18:30", "45°", "3.5 m/s"]);
    expect([formatSetting(get(bindId("up")), "KeyW ArrowUp"), formatSetting(get(bindId("fire")), "Mouse1 Pad7"), formatSetting(get(bindId("horn")), "")]).toEqual(["W · ↑", "LMB · RT", "Not bound"]);
  });
});

describe("a test's own setting", () => {
  const OWN: SettingDef = { id: "test-settings.volume", type: "range", tab: "audio", group: "", label: "Test", help: "A test's own.", scope: "player", default: 0.5, remembered: true, apply: "page", css: "--test-volume", min: 0, max: 1, step: 0.1, format: "percent" };

  describe("while its block runs", () => {
    withTestDefs(SETTINGS, OWN);

    test("is a setting like any other, and not among the game's own", () => {
      expect(settingById(OWN.id)).toEqual(OWN);
      expect(settingsOf("audio").map((d) => d.id)).toContain(OWN.id);
      expect(shippedSettings().map((d) => d.id)).not.toContain(OWN.id);
      expect(settingValue(SETTINGS.get(OWN.id), 0.84)).toBe(0.8);
    });
  });

  test("is gone after it", () => {
    expect(settingById(OWN.id)).toBeUndefined();
  });
});
